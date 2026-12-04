import pg from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cardsFixture,
  config,
  fixtureId as id,
} from "../helpers/cards-adversarial-fixture";
import { newId } from "../../src/server/lib/ids";
import {
  readSettings,
  reviewSettings,
  confirmSettings,
} from "../../src/server/modules/settings/service";
import { settingsSchema } from "../../src/shared/contracts/settings";
import {
  readCampaign,
  readCampaigns,
  readReadiness,
  prepareGiveaway,
  confirmGiveaway,
} from "../../src/server/modules/giveaway/service";
import { readGiveawayHistory } from "../../src/server/modules/giveaway/history";
import { readLeaderboards } from "../../src/server/modules/leaderboards/service";
import { createPhoneService } from "../../src/server/modules/giveaway/phones";
import { phoneAudit } from "../../src/server/modules/giveaway/phone-audit";
import {
  campaignData,
  campaignView,
} from "../../src/server/modules/giveaway/data";
import { readPhones } from "../../src/server/modules/giveaway/phone-reads";
import { readProjection } from "../../src/server/modules/giveaway/projections";
import { invalidatePersonDependants } from "../../src/server/modules/giveaway/person-invalidation";
import { readAudit } from "../../src/server/modules/audit/service";
import { auditEventSchema } from "../../src/shared/contracts/audit";
import { COOKIE } from "../../src/server/modules/admin-access/http";
import { GET as campaignsRoute } from "../../src/app/api/admin/giveaway/campaigns/route";
import * as databaseModule from "../../src/server/lib/db";

vi.setConfig({ testTimeout: 30000, hookTimeout: 30000 });

let f: Awaited<ReturnType<typeof cardsFixture>>;
let token: string;
let clockPool: pg.Pool | undefined;

beforeEach(async () => {
  f = await cardsFixture();
  token = await f.owner();
  // Bind canonical person identity for Owner admin fixture so P-30 manager designation works.
  const person = newId();
  await f.pool.query(
    "INSERT INTO held_release_person(id,station_id) VALUES($1,$2)",
    [person, id(8)],
  );
  await f.pool.query(
    "INSERT INTO held_release_person_binding(id,station_id,user_id,person_id,version,verified) VALUES($1,$2,$3,$4,1,true)",
    [newId(), id(8), id(2), person],
  );
});

afterEach(async () => {
  await clockPool?.end();
  clockPool = undefined;
  await f?.close();
});

const db = () => clockPool ?? f.pool;

async function freeze(at: string) {
  if (!clockPool) {
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set(
      "options",
      `-c search_path=${f.schema},pg_catalog,public`,
    );
    clockPool = new pg.Pool({ connectionString: url.toString(), max: 8 });
  }
  await f.pool.query("ALTER TABLE auth_session DISABLE TRIGGER USER");
  try {
    await f.pool.query(
      "UPDATE auth_session SET expires_at=$1::timestamptz+interval '1 day',last_activity_at=$1",
      [at],
    );
  } finally {
    await f.pool.query("ALTER TABLE auth_session ENABLE TRIGGER USER");
  }
  await f.pool.query(
    `CREATE OR REPLACE FUNCTION clock_timestamp() RETURNS timestamptz LANGUAGE sql AS $clock$ SELECT '${at}'::timestamptz $clock$`,
  );
}

const settings = async () =>
  settingsSchema.parse(await readSettings(db(), config, token, "get"));

async function recordQualifiedSale(customerId: string, amountKobo: string) {
  const ctxId = newId(),
    priceId = newId(),
    purchaseId = newId(),
    photoId = newId(),
    revId = newId(),
    obsId = newId(),
    digest = "a".repeat(64);
  const qty = `${BigInt(amountKobo) / 1000000n}.${(BigInt(amountKobo) % 1000000n).toString().padStart(6, "0")}`;
  const client = await db().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO capture_context(id,attendant_id,assignment_id,signed_in_at,offline_expires_at,seller_name,seller_username,device_binding_digest) VALUES($1,$2,$3,clock_timestamp(),clock_timestamp()+interval '24 hours','Grace Okon','grace.okon','fictional-device')",
      [ctxId, id(6), id(18)],
    );
    await client.query(
      "INSERT INTO product_price_version(id,station_id,product_id,version,rate_kobo,currency,quantity_precision,effective_from,actor_id,reason) SELECT $1,$2,$3,coalesce(max(version),0)+1,1000000,'NGN',6,clock_timestamp(),$4,'Fictional campaign sale price' FROM product_price_version WHERE station_id=$2 AND product_id=$3",
      [priceId, id(8), id(9), id(5)],
    );
    await client.query(
      `INSERT INTO purchase(id,originating_attendant_id,operation_id,payload_digest,sale_code,capture_context_id,assignment_id,station_id,pump_id,product_id,seller_name,seller_username,card_code,app_captured_at,server_received_at,price_version_id,basis,entered_amount_kobo,amount_kobo,quantity,rate_kobo,currency,unit,quantity_precision,medium,expected_photo_digest,expected_photo_bytes,customer_id,card_id,status,version)
       VALUES($1,$2,$3,'fictional rollover sale',$4,$5,$6,$7,$8,$9,'Grace Okon','grace.okon','A7K3M9Q',clock_timestamp(),clock_timestamp(),$10,'amount',$11,$11,$12,1000000,'NGN','litre',6,'vehicle',$13,100,$14,$15,'received',1)`,
      [
        purchaseId,
        id(6),
        newId(),
        `ROL-${purchaseId}`,
        ctxId,
        id(18),
        id(8),
        id(14),
        id(9),
        priceId,
        amountKobo,
        qty,
        digest,
        customerId,
        id(29),
      ],
    );
    await client.query(
      "UPDATE purchase SET status='photo_pending',version=version+1 WHERE id=$1",
      [purchaseId],
    );
    await client.query(
      "UPDATE purchase SET status='finalizing',version=version+1 WHERE id=$1",
      [purchaseId],
    );
    await client.query(
      "INSERT INTO photo_asset(id,purchase_id,upload_operation_id,state,staging_key,staging_expires_at,expected_digest,expected_bytes) VALUES($1,$2,$3,'staged',$4,clock_timestamp()+interval '1 hour',$5,100)",
      [photoId, purchaseId, newId(), `fictional/${photoId}`, digest],
    );
    await client.query(
      "UPDATE photo_asset SET state='validated',final_key=$2,validated_digest=expected_digest,validated_bytes=100,width=10,height=10,media_type='image/jpeg',validated_at=clock_timestamp() WHERE id=$1",
      [photoId, `fictional/final/${photoId}`],
    );
    await client.query(
      "INSERT INTO photo_receipt_observation(id,station_id,purchase_id,asset_id,declared_digest,observed_digest,observed_bytes,sealed_key,receipt_at) VALUES($1,$2,$3,$4,$5,$5,100,$6,clock_timestamp())",
      [obsId, id(8), purchaseId, photoId, digest, `fictional/sealed/${obsId}`],
    );
    await client.query(
      "INSERT INTO photo_receipt_fact(asset_id,observation_id,purchase_id,receipt_at) SELECT id,$2,purchase_id,clock_timestamp() FROM photo_asset WHERE id=$1",
      [photoId, obsId],
    );
    await client.query(
      `INSERT INTO purchase_revision(id,purchase_id,revision_number,operation_id,actor_user_id,payload_digest,kind,state,server_received_at,amount_kobo,quantity,currency,unit,quantity_precision,basis,entered_amount_kobo,rate_kobo,price_version_id,medium,evidence_asset_id,decision_actor_id,decision_reason,decided_at)
       SELECT $1,id,1,$2,$3,'fictional rev','original','accepted',clock_timestamp(),amount_kobo,quantity,currency,unit,6,'amount',entered_amount_kobo,rate_kobo,price_version_id,medium,$4,$5,'Accepted original',clock_timestamp() FROM purchase WHERE id=$6`,
      [revId, newId(), id(3), photoId, id(3), purchaseId],
    );
    await client.query(
      "INSERT INTO sync_validation(purchase_id,policy_version,reasons,campaign_eligible,capture_evidence) VALUES($1,3,'[]',true,'{}')",
      [purchaseId],
    );
    await client.query(
      "UPDATE purchase SET status='credited',current_revision_id=$2,version=version+1 WHERE id=$1",
      [purchaseId, revId],
    );
    await client.query("COMMIT");
    return purchaseId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function createCampaign(params: {
  name?: string;
  launchAt: string;
  purchaseStart: string;
  purchaseCutoff: string;
  graceHours?: number;
  reason?: string;
}) {
  const current = await settings();
  const proposal = {
    kind: "create" as const,
    campaignId: null,
    expectedVersion: current.version,
    expectedCampaignVersion: null,
    ...(params.name !== undefined ? { name: params.name } : {}),
    launchAt: params.launchAt,
    purchaseStart: params.purchaseStart,
    purchaseCutoff: params.purchaseCutoff,
    timezone: "Africa/Lagos",
    graceHours: params.graceHours ?? 0,
    reason: params.reason ?? "Create giveaway campaign",
  };
  const review = await reviewSettings(db(), config, token, "giveaway", proposal);
  const confirmation = {
    ...proposal,
    operationId: newId(),
    reviewDigest: review.reviewDigest,
  };
  const saved = await confirmSettings(
    db(),
    config,
    token,
    "giveaway",
    confirmation,
  );
  if (saved.data.section !== "giveaway")
    throw new Error("Expected giveaway receipt");
  return { proposal, review, confirmation, saved: saved.data, result: saved };
}

function phonesService() {
  return createPhoneService(
    db(),
    config,
    phoneAudit,
    async (client, cid) => campaignView((await campaignData(client, id(8), cid))!),
  );
}

async function designateAndCheckEmpty(campaignId: string) {
  const svc = phonesService();
  const c0 = (await readCampaigns(db(), token)).campaigns.find(
    (c) => c.id === campaignId,
  )!;
  if (!c0) throw new Error("Missing campaign");
  const r0 = await readReadiness(db(), token, campaignId);
  if (!r0.phoneCheck.managerAdminId) {
    await svc.designate(token, campaignId, {
      operationId: newId(),
      expectedVersion: c0.version,
      managerAdminId: id(5),
      reason: "Designate station manager for phone check",
    });
  }
  const r1 = await readReadiness(db(), token, campaignId);
  const attendants = (
    await db().query<{ attendant_id: string }>(
      "SELECT DISTINCT attendant_id FROM assignment",
    )
  ).rows.map((r) => r.attendant_id);
  const guard1 = {
    expectedVersion: r1.campaign.version,
    expectedSettingsVersionId: r1.campaign.settingsVersionId,
    expectedDataVersion: r1.campaign.dataVersion,
    expectedPreviousSnapshotId: r1.campaign.latestSnapshotId,
  };
  await svc.census(token, campaignId, {
    operationId: newId(),
    kind: r1.campaign.latestSnapshotId ? "revision" : "initial",
    reason: "Record handset census",
    ...guard1,
    expectedCensusVersion: r1.phoneCheck.censusVersion,
    phones: [{ label: "Handset 1", attendantIds: attendants }],
  });
  const censusRow = (
    await db().query(
      "SELECT content FROM giveaway_phone_census WHERE campaign_id=$1 ORDER BY version DESC LIMIT 1",
      [campaignId],
    )
  ).rows[0].content;
  const r2 = await readReadiness(db(), token, campaignId);
  const guard2 = {
    expectedVersion: r2.campaign.version,
    expectedSettingsVersionId: r2.campaign.settingsVersionId,
    expectedDataVersion: r2.campaign.dataVersion,
    expectedPreviousSnapshotId: r2.campaign.latestSnapshotId,
  };
  await svc.check(token, campaignId, {
    operationId: newId(),
    kind: r2.campaign.latestSnapshotId ? "revision" : "initial",
    reason: "Confirm all handsets uploaded",
    ...guard2,
    expectedCensusVersion: r2.phoneCheck.censusVersion,
    entries: censusRow.phones.map((p: { id: string; version: number }) => ({
      phoneId: p.id,
      expectedPhoneVersion: p.version,
      result: "empty" as const,
      exclusionId: null,
    })),
  });
  return censusRow.phones as { id: string; version: number }[];
}

async function finalizeInitial(campaignId: string) {
  await designateAndCheckEmpty(campaignId);
  const r = await readReadiness(db(), token, campaignId);
  expect(r.canPrepare).toBe(true);
  const guard = {
    expectedVersion: r.campaign.version,
    expectedSettingsVersionId: r.campaign.settingsVersionId,
    expectedDataVersion: r.campaign.dataVersion,
    expectedPreviousSnapshotId: r.campaign.latestSnapshotId,
  };
  const prep = await prepareGiveaway(
    db(),
    token,
    campaignId,
    {
      operationId: newId(),
      kind: "initial",
      reason: "Prepare certified campaign results",
      ...guard,
    },
    config,
  );
  const preview = prep.data as {
    id: string;
    contentDigest: string;
    guard: typeof guard;
  };
  const confirmed = await confirmGiveaway(
    db(),
    token,
    campaignId,
    {
      operationId: newId(),
      previewId: preview.id,
      contentDigest: preview.contentDigest,
      ...preview.guard,
    },
    undefined,
    config,
  );
  return confirmed.data as {
    id: string;
    reconciliationId: string;
    totals: { purchases: string; spend: { currency: string; amountKobo: string }[] };
  };
}

describe("P-31 multi-campaign rollover", () => {
  it("blocks kind=create (including racing creates) while active Campaign 1 is unfinalized", async () => {
    await freeze("2035-01-01T00:00:00.000000Z");
    const c1 = await createCampaign({
      name: "January 2035 Campaign",
      launchAt: "2035-01-02T00:00:00.000000Z",
      purchaseStart: "2035-01-03T00:00:00.000000Z",
      purchaseCutoff: "2035-01-10T00:00:00.000000Z",
    });
    expect(c1.review.after.campaign?.name).toBe("January 2035 Campaign");

    const current = await settings();
    const secondProposal = {
      kind: "create" as const,
      campaignId: null,
      expectedVersion: current.version,
      expectedCampaignVersion: null,
      name: "Should Be Blocked",
      launchAt: "2035-02-01T00:00:00.000000Z",
      purchaseStart: "2035-02-02T00:00:00.000000Z",
      purchaseCutoff: "2035-02-10T00:00:00.000000Z",
      timezone: "Africa/Lagos",
      graceHours: 0,
      reason: "Attempt rollover before finalization",
    };
    await expect(
      reviewSettings(db(), config, token, "giveaway", secondProposal),
    ).rejects.toMatchObject({ code: "campaign_exists", status: 409 });
    await expect(
      confirmSettings(db(), config, token, "giveaway", {
        ...secondProposal,
        operationId: newId(),
        reviewDigest: "a".repeat(64),
      }),
    ).rejects.toMatchObject({ code: "campaign_exists", status: 409 });
  });

  it("rejects rollover whose launchAt or purchaseStart overlaps previous purchaseCutoff with 422 campaign_window_overlap", async () => {
    await freeze("2035-01-01T00:00:00.000000Z");
    const c1 = await createCampaign({
      launchAt: "2035-01-02T00:00:00.000000Z",
      purchaseStart: "2035-01-03T00:00:00.000000Z",
      purchaseCutoff: "2035-01-10T00:00:00.000000Z",
    });
    await freeze("2035-01-11T00:00:00.000000Z");
    await finalizeInitial(c1.saved.campaignId);

    const current = await settings();
    for (const [launchAt, purchaseStart] of [
      ["2035-01-10T00:00:00.000000Z", "2035-01-12T00:00:00.000000Z"],
      ["2035-01-09T12:00:00.000000Z", "2035-01-12T00:00:00.000000Z"],
    ]) {
      await expect(
        reviewSettings(db(), config, token, "giveaway", {
          kind: "create",
          campaignId: null,
          expectedVersion: current.version,
          expectedCampaignVersion: null,
          name: "Overlapping Campaign",
          launchAt,
          purchaseStart,
          purchaseCutoff: "2035-01-20T00:00:00.000000Z",
          timezone: "Africa/Lagos",
          graceHours: 0,
          reason: "Attempt overlapping launch",
        }),
      ).rejects.toMatchObject({ code: "campaign_window_overlap", status: 422 });
    }
    expect(
      (await db().query("SELECT count(*)::int AS n FROM campaign")).rows[0].n,
    ).toBe(1);
  });

  it("archives finalized Campaign 1 atomically, enforces DB immutability, supersedes pending exclusions, preserves launch_at, and isolates Campaign 2", async () => {
    await freeze("2035-01-01T00:00:00.000000Z");
    const c1 = await createCampaign({
      name: "Campaign One",
      launchAt: "2035-01-02T00:00:00.000000Z",
      purchaseStart: "2035-01-03T00:00:00.000000Z",
      purchaseCutoff: "2035-01-10T00:00:00.000000Z",
    });
    const c1Id = c1.saved.campaignId;

    // DB check: unfinalized campaign cannot be archived even via raw SQL.
    await expect(
      f.pool.query(
        "UPDATE campaign SET archived_at=clock_timestamp() WHERE id=$1",
        [c1Id],
      ),
    ).rejects.toMatchObject({ code: "23514" });

    // Record a qualifying sale inside Campaign 1.
    await freeze("2035-01-05T12:00:00.000000Z");
    await recordQualifiedSale(id(26), "500000");

    await freeze("2035-01-11T00:00:00.000000Z");
    const snap1 = await finalizeInitial(c1Id);
    expect(snap1.totals.purchases).toBe("1");
    expect(snap1.totals.spend).toEqual([
      { currency: "NGN", amountKobo: "500000" },
    ]);

    // Leave a pending phone unavailability proposal on Campaign 1 before archiving it.
    const phones1 = await designateAndCheckEmpty(c1Id);
    const svc = phonesService();
    const c1AfterCheck = (await readCampaigns(db(), token)).campaigns.find(
      (c) => c.id === c1Id,
    )!;
    const c1Ready = await readReadiness(db(), token, c1Id);
    await svc.propose(token, c1Id, phones1[0]!.id, {
      operationId: newId(),
      kind: "revision",
      reason: "Pending phone unavailability before rollover",
      expectedVersion: c1AfterCheck.version,
      expectedSettingsVersionId: c1AfterCheck.settingsVersionId,
      expectedDataVersion: c1AfterCheck.dataVersion,
      expectedPreviousSnapshotId: c1AfterCheck.latestSnapshotId,
      expectedCensusVersion: c1Ready.phoneCheck.censusVersion,
      expectedPhoneVersion: phones1[0]!.version,
      partialSources: [],
    });

    // Non-Owner cannot roll over even with settings permission.
    const nonOwner = await f.actor(["settings", "leaderboards", "giveawayFinalize"]);
    await freeze("2035-01-11T00:00:00.000000Z");
    const preRoll = await settings();
    await expect(
      reviewSettings(db(), config, nonOwner.token, "giveaway", {
        kind: "create",
        campaignId: null,
        expectedVersion: preRoll.version,
        expectedCampaignVersion: null,
        name: "Unauthorized Campaign",
        launchAt: "2035-02-01T00:00:00.000000Z",
        purchaseStart: "2035-02-02T00:00:00.000000Z",
        purchaseCutoff: "2035-02-10T00:00:00.000000Z",
        timezone: "Africa/Lagos",
        graceHours: 0,
        reason: "Non-owner attempt",
      }),
    ).rejects.toMatchObject({ code: "owner_required", status: 403 });

    // Owner rolls over to Campaign 2 with a custom name.
    const launchBefore = (
      await db().query(
        "SELECT launch_at FROM station_reporting_state WHERE station_id=$1",
        [id(8)],
      )
    ).rows[0].launch_at;

    const c2Review = await reviewSettings(db(), config, token, "giveaway", {
      kind: "create",
      campaignId: null,
      expectedVersion: preRoll.version,
      expectedCampaignVersion: null,
      name: "Q1 2027 Fuel Loyalty",
      launchAt: "2035-02-01T00:00:00.000000Z",
      purchaseStart: "2035-02-02T00:00:00.000000Z",
      purchaseCutoff: "2035-02-10T00:00:00.000000Z",
      timezone: "Africa/Lagos",
      graceHours: 0,
      reason: "Start Q1 2027 campaign after Campaign One finalization",
    });
    const c2Confirm = {
      ...c2Review.proposal,
      expectedVersion: c2Review.expectedVersion,
      expectedCampaignVersion: null,
      operationId: newId(),
      reviewDigest: c2Review.reviewDigest,
    };

    // Race two distinct create operations on rollover: only 1 succeeds.
    const race = await Promise.allSettled([
      confirmSettings(db(), config, token, "giveaway", c2Confirm),
      confirmSettings(db(), config, token, "giveaway", {
        ...c2Confirm,
        operationId: newId(),
      }),
    ]);
    expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(race.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "campaign_exists", status: 409 },
    });
    const won = (
      race.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<
        Awaited<ReturnType<typeof confirmSettings>>
      >
    ).value;
    if (won.data.section !== "giveaway") throw new Error("Expected giveaway");
    const c2Id = won.data.campaignId;
    expect(c2Id).not.toBe(c1Id);

    // Same-key replay returns replayed: true with exact receipt.
    expect(
      await confirmSettings(db(), config, token, "giveaway", c2Confirm),
    ).toEqual({ ...won, replayed: true });

    // Audit event has campaign_created + campaignName and null before values.
    const createdEvent = auditEventSchema.parse(
      await readAudit(db(), config, token, "detail", {}, won.data.auditEventId),
    );
    expect(createdEvent.action).toBe("campaign_created");
    expect(createdEvent.changes.find((c) => c.field === "campaignName")).toEqual({
      field: "campaignName",
      before: null,
      after: "Q1 2027 Fuel Loyalty",
    });

    // station_reporting_state.launch_at is preserved from Campaign 1.
    const launchAfter = (
      await db().query(
        "SELECT launch_at FROM station_reporting_state WHERE station_id=$1",
        [id(8)],
      )
    ).rows[0].launch_at;
    expect(launchAfter).toEqual(launchBefore);

    // Settings reflects Campaign 2 as active and Campaign 1 in archivedCampaigns.
    const afterSettings = await settings();
    expect(afterSettings.campaign?.id).toBe(c2Id);
    expect(afterSettings.campaign?.name).toBe("Q1 2027 Fuel Loyalty");
    expect(afterSettings.campaign?.archivedAt).toBeNull();
    expect(afterSettings.archivedCampaigns).toHaveLength(1);
    expect(afterSettings.archivedCampaigns[0]!.id).toBe(c1Id);
    expect(afterSettings.archivedCampaigns[0]!.archivedAt).not.toBeNull();

    // readCampaign returns active Campaign 2; readCampaigns returns [C2, C1].
    expect((await readCampaign(db(), token)).campaign?.id).toBe(c2Id);
    const list = (await readCampaigns(db(), token)).campaigns;
    expect(list.map((c) => [c.id, c.archivedAt !== null])).toEqual([
      [c2Id, false],
      [c1Id, true],
    ]);

    // Pending phone exclusion on Campaign 1 was superseded atomically on archival.
    const superseded = (
      await db().query(
        `SELECT t.state FROM giveaway_phone_exclusion e
         JOIN LATERAL(SELECT state FROM giveaway_phone_exclusion_transition WHERE exclusion_id=e.id ORDER BY version DESC LIMIT 1)t ON true
         WHERE e.campaign_id=$1`,
        [c1Id],
      )
    ).rows[0];
    expect(superseded.state).toBe("superseded");

    // DB trigger blocks any further UPDATE on archived Campaign 1 or unarchived duplicate.
    await expect(
      db().query("UPDATE campaign SET name='Tamper' WHERE id=$1", [c1Id]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db().query(
        "INSERT INTO campaign(id,station_id,name,version,reconciliation_required) VALUES($1,$2,'Dup Active',1,true)",
        [newId(), id(8)],
      ),
    ).rejects.toMatchObject({ code: "23505" });

    // Archived Campaign 1 blocks readiness mutations, prepare, confirm, phone writes, and selections.
    const c1ArchivedReady = await readReadiness(db(), token, c1Id);
    expect(c1ArchivedReady.canPrepare).toBe(false);
    expect(c1ArchivedReady.canConfirm).toBe(false);
    expect(c1ArchivedReady.blockers).toContain("campaign_archived");

    const c1ArchivedGuard = {
      expectedVersion: c1ArchivedReady.campaign.version,
      expectedSettingsVersionId: c1ArchivedReady.campaign.settingsVersionId,
      expectedDataVersion: c1ArchivedReady.campaign.dataVersion,
      expectedPreviousSnapshotId: c1ArchivedReady.campaign.latestSnapshotId,
    };
    await expect(
      prepareGiveaway(
        db(),
        token,
        c1Id,
        {
          operationId: newId(),
          kind: "revision",
          reason: "Should fail archived",
          ...c1ArchivedGuard,
        },
        config,
      ),
    ).rejects.toMatchObject({ code: "campaign_archived", status: 409 });

    await expect(
      confirmGiveaway(
        db(),
        token,
        c1Id,
        {
          operationId: newId(),
          previewId: newId(),
          contentDigest: "a".repeat(64),
          ...c1ArchivedGuard,
        },
        c1ArchivedGuard.expectedPreviousSnapshotId ?? undefined,
        config,
      ),
    ).rejects.toMatchObject({ code: "campaign_archived", status: 409 });

    await expect(
      svc.designate(token, c1Id, {
        operationId: newId(),
        expectedVersion: c1ArchivedReady.campaign.version,
        managerAdminId: id(5),
        reason: "Should fail archived",
      }),
    ).rejects.toMatchObject({ code: "campaign_archived", status: 409 });

    await expect(
      readProjection(db(), config.secret, token, c1Id, "managers"),
    ).rejects.toMatchObject({ code: "campaign_archived", status: 409 });

    // All Campaign 1 read endpoints stay fully accessible!
    expect(
      (
        (await readGiveawayHistory(
          db(),
          config,
          token,
          c1Id,
          "snapshots",
          undefined,
          undefined,
        )) as { items: unknown[] }
      ).items,
    ).toHaveLength(1);
    expect(
      (
        (await readGiveawayHistory(
          db(),
          config,
          token,
          c1Id,
          "snapshots",
          snap1.id,
          "rows",
        )) as { items: { customerId: string }[] }
      ).items[0]!.customerId,
    ).toBe(id(26));
    await readProjection(db(), config.secret, token, c1Id, "checklist");
    await readProjection(
      db(),
      config.secret,
      token,
      c1Id,
      "results",
      snap1.reconciliationId,
    );
    await readPhones(db(), config.secret, token, c1Id, "phones");
    const lbC1 = await readLeaderboards(db(), config, token, {
      basis: "campaign_qualifying",
      campaignId: c1Id,
    });
    expect(lbC1.items).toHaveLength(1);

    // Record a sale in Campaign 2 and verify Campaign 1 is completely isolated (version unchanged, sale excluded from C1).
    const c1VersionBeforeSale2 = c1ArchivedReady.campaign.version;
    await freeze("2035-02-05T12:00:00.000000Z");
    await recordQualifiedSale(id(27), "800000");

    const c1AfterSale2 = (await readCampaigns(db(), token)).campaigns.find(
      (c) => c.id === c1Id,
    )!;
    expect(c1AfterSale2.version).toBe(c1VersionBeforeSale2);

    // Person invalidation helper only touches active Campaign 2, not archived Campaign 1.
    const txClient = await db().connect();
    try {
      await txClient.query("BEGIN");
      await txClient.query("SELECT id FROM security_state WHERE id=true FOR UPDATE");
      const inv = await invalidatePersonDependants(txClient, id(8), [id(2)]);
      expect(inv.campaigns.map((c) => c.id)).toEqual([c2Id]);
      await txClient.query("ROLLBACK");
    } finally {
      txClient.release();
    }

    // Leaderboards for Campaign 2 include ONLY customer 27 (800000), while Campaign 1 keeps ONLY customer 26 (500000).
    const lbC2 = await readLeaderboards(db(), config, token, {
      basis: "campaign_qualifying",
      campaignId: c2Id,
    });
    expect(lbC2.items.map((r) => r.customerId)).toEqual([id(27)]);
    expect(lbC2.summary?.spend).toEqual([
      { currency: "NGN", amountKobo: "800000" },
    ]);

    await freeze("2035-02-11T00:00:00.000000Z");
    const snap2 = await finalizeInitial(c2Id);
    expect(snap2.totals.purchases).toBe("1");
    expect(snap2.totals.spend).toEqual([
      { currency: "NGN", amountKobo: "800000" },
    ]);
    // Verify Campaign 1's snapshot remained completely untouched.
    const snap1Reloaded = await readGiveawayHistory(
      db(),
      config,
      token,
      c1Id,
      "snapshots",
      snap1.id,
      undefined,
    );
    expect(snap1Reloaded).toEqual(snap1);
  });

  it("derives default Campaign N name when omitted and serves GET /api/admin/giveaway/campaigns strictly", async () => {
    await freeze("2035-01-01T00:00:00.000000Z");
    const c1 = await createCampaign({
      launchAt: "2035-01-02T00:00:00.000000Z",
      purchaseStart: "2035-01-03T00:00:00.000000Z",
      purchaseCutoff: "2035-01-10T00:00:00.000000Z",
    });
    expect(c1.review.after.campaign?.name).toBe("Station 01 campaign");

    await freeze("2035-01-11T00:00:00.000000Z");
    await finalizeInitial(c1.saved.campaignId);

    const c2 = await createCampaign({
      launchAt: "2035-02-01T00:00:00.000000Z",
      purchaseStart: "2035-02-02T00:00:00.000000Z",
      purchaseCutoff: "2035-02-10T00:00:00.000000Z",
    });
    expect(c2.review.after.campaign?.name).toBe("Station 01 · Campaign 2");

    vi.spyOn(databaseModule, "database").mockReturnValue(db());
    try {
      const res = await campaignsRoute(
        new Request(`${config.origin}/api/admin/giveaway/campaigns`, {
          method: "GET",
          headers: { cookie: `${COOKIE}=${token}`, "x-test-ip": "127.0.0.10" },
        }),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as {
        data: { campaigns: { id: string; name: string; archivedAt: string | null }[] };
      };
      expect(body.data.campaigns.map((c) => [c.id, c.name, c.archivedAt !== null])).toEqual([
        [c2.saved.campaignId, "Station 01 · Campaign 2", false],
        [c1.saved.campaignId, "Station 01 campaign", true],
      ]);

      const badQuery = await campaignsRoute(
        new Request(`${config.origin}/api/admin/giveaway/campaigns?extra=1`, {
          method: "GET",
          headers: { cookie: `${COOKIE}=${token}`, "x-test-ip": "127.0.0.11" },
        }),
      );
      expect(badQuery.status).toBe(400);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
