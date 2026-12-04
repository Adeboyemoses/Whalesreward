-- P-31: Multi-campaign rollover after finalization, with immutable archived campaigns.
ALTER TABLE campaign ADD COLUMN archived_at TIMESTAMPTZ(6);
ALTER TABLE campaign ADD CONSTRAINT campaign_archived_requires_snapshot CHECK (archived_at IS NULL OR latest_snapshot_id IS NOT NULL);

ALTER TABLE campaign DROP CONSTRAINT uq_campaign_station;
CREATE UNIQUE INDEX uq_campaign_station_active ON campaign(station_id) WHERE archived_at IS NULL;

DROP TRIGGER guard_campaign_immutable ON campaign;
CREATE TRIGGER guard_campaign_immutable BEFORE UPDATE OR DELETE ON campaign FOR EACH ROW EXECUTE FUNCTION guard_immutable_columns('name','version','reconciliation_required','current_timing_version_id','latest_snapshot_id','reconciled_data_version','manager_designation_id','phone_census_id','phone_check_id','reconciliation_id','archived_at');

CREATE FUNCTION guard_campaign_archive_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.archived_at IS NOT NULL THEN
  RAISE EXCEPTION 'archived campaign is immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.archived_at IS NOT NULL AND (NEW.latest_snapshot_id IS NULL OR NEW.latest_snapshot_id IS DISTINCT FROM OLD.latest_snapshot_id) THEN
  RAISE EXCEPTION 'only finalized campaign may be archived' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_campaign_archive_immutable BEFORE UPDATE ON campaign FOR EACH ROW EXECUTE FUNCTION guard_campaign_archive_immutable();

CREATE OR REPLACE FUNCTION advance_report_generation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid uuid; payload jsonb; changed uuid[];
BEGIN
 payload:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 IF TG_TABLE_NAME IN ('purchase','settings_version','station_reporting_state','photo_receipt_observation') THEN sid:=(payload->>'station_id')::uuid;
 ELSIF TG_TABLE_NAME='customer' THEN sid:=(payload->>'registered_station_id')::uuid;
 ELSE SELECT station_id INTO sid FROM purchase WHERE id=(payload->>'purchase_id')::uuid;
 END IF;
 WITH bumped AS (
  INSERT INTO station_reporting_state(station_id,data_version,last_writer_transaction)
  SELECT id,1,pg_current_xact_id() FROM station WHERE sid IS NULL OR id=sid
  ON CONFLICT(station_id) DO UPDATE SET data_version=station_reporting_state.data_version+1,last_writer_transaction=pg_current_xact_id()
  WHERE station_reporting_state.last_writer_transaction IS DISTINCT FROM pg_current_xact_id()
  RETURNING station_id)
 SELECT array_agg(station_id) INTO changed FROM bumped;
 IF TG_TABLE_NAME NOT IN ('settings_version','station_reporting_state') THEN
  UPDATE campaign SET version=version+1,reconciliation_required=true WHERE station_id=ANY(changed) AND archived_at IS NULL;
 END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION supersede_phone_exclusions() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e record; aid uuid; tid uuid; at timestamptz; changes jsonb; generation text; triggering uuid;
BEGIN
 IF EXISTS(SELECT 1 FROM person_identity_invalidation i WHERE i.campaign_id=NEW.id
   AND i.transaction_id=pg_current_xact_id() AND i.old_version=OLD.version AND i.new_version=NEW.version)
 AND (to_jsonb(NEW)-ARRAY['version','reconciliation_required','phone_check_id','manager_designation_id'])
 IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['version','reconciliation_required','phone_check_id','manager_designation_id']) THEN
   RETURN NULL;
 END IF;
 SELECT * INTO NEW FROM campaign WHERE id=NEW.id;
 SELECT data_version::text INTO generation FROM station_reporting_state WHERE station_id=NEW.station_id;
 FOR e IN SELECT x.id,x.content,t.version FROM giveaway_phone_exclusion x
 JOIN LATERAL(SELECT state,version FROM giveaway_phone_exclusion_transition WHERE exclusion_id=x.id ORDER BY version DESC LIMIT 1)t ON true
 WHERE x.campaign_id=NEW.id AND t.state='pending' AND (
 NEW.archived_at IS NOT NULL OR
 x.content->>'censusId' IS DISTINCT FROM NEW.phone_census_id::text OR
 x.content->>'designationId' IS DISTINCT FROM NEW.manager_designation_id::text OR
 x.content->>'settingsVersionId' IS DISTINCT FROM NEW.current_timing_version_id::text OR
 x.content->>'previousSnapshotId' IS DISTINCT FROM NEW.latest_snapshot_id::text OR
 EXISTS(SELECT 1 FROM jsonb_array_elements(x.content->'partialSources') s
 JOIN purchase p ON p.id=(s->>'purchaseId')::uuid WHERE
 p.version<>(s->>'purchaseVersion')::integer OR p.current_revision_id IS NOT NULL OR EXISTS(SELECT 1 FROM photo_receipt_observation o WHERE o.purchase_id=p.id)))
 LOOP
 aid:=whr_uuid_v7();tid:=whr_uuid_v7();at:=clock_timestamp();
 SELECT a.id INTO triggering FROM audit_event a WHERE a.xmin::text=pg_current_xact_id()::text
 AND a.action<>'giveaway_phone_unavailable_superseded' AND a.id<>(e.content->>'auditEventId')::uuid
 AND (a.target_id=NEW.id OR a.target_id IN(SELECT (s->>'purchaseId')::uuid FROM jsonb_array_elements(e.content->'partialSources') s))
 ORDER BY a.occurred_at DESC,a.id DESC LIMIT 1;
 SELECT jsonb_agg(jsonb_build_object('field',key,'before',null,'after',value)) INTO changes FROM jsonb_each(jsonb_build_object(
 'phoneExclusionId',e.id,'phoneId',e.content->>'phoneId','exclusionVersion',(e.version+1)::text,'phoneExclusionState','superseded',
 'proposerAdminId',e.content#>>'{proposedBy,id}','campaignVersion',NEW.version::text,'sourceDataVersion',generation,'actionKind',e.content->>'kind'));
 INSERT INTO audit_event(id,actor_user_id,actor_kind,action,target_type,target_id,operation_id,actor_snapshot,originating_seller_snapshot,"before","after",reason,occurred_at,schema_version,station_id,event_code,area,target_snapshot,correlation_id,changes,related_event_ids)
 VALUES(aid,null,'system','giveaway_phone_unavailable_superseded','campaign',NEW.id,null,
 jsonb_build_object('kind','system','service','reconciliation','nameAtEvent','Giveaway reconciliation'),'null'::jsonb,'{}','{}','Phone unavailable superseded',at,2,NEW.station_id,'AUD-'||aid::text,'giveaway',jsonb_build_object('kind','campaign','id',NEW.id,'code','CAMPAIGN-'||NEW.id::text,'subjectAtEvent',null),aid,changes,array_remove(ARRAY[(e.content->>'auditEventId')::uuid,triggering],NULL));
 INSERT INTO giveaway_phone_exclusion_transition(id,exclusion_id,version,state,content) VALUES(tid,e.id,e.version+1,'superseded',jsonb_build_object('auditEventId',aid));
 END LOOP;
 RETURN NULL;
END $$;
