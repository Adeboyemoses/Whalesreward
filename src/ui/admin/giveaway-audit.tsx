"use client";
import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AdminSession } from "@/client/admin-session";
import { adminTime } from "@/client/admin-display";
import { reconciliationHistorySelection } from "@/client/admin-checklist-state";
import { Button, Notice, StatusPill } from "@/ui";
import { useAdminSession } from "./session";
import { PageHead, SelectField, Sheet } from "./station-common";
import {
  GiveawayReadState,
  TimingFacts,
  handleTabListKeyDown,
  useGiveawayApi,
  useGiveawayRead,
} from "./giveaway-common";
import {
  CustomerChanges,
  EvidenceFacts,
  ExcludedValues,
  PurchaseChanges,
  SnapshotSources,
} from "./giveaway-results";
import {
  ChecklistPending,
  useChecklistApi,
  useChecklistMutation,
} from "./checklist-common";
import { StoredChecks } from "./checklist-outcomes";

type AuditTab = "reconciliation" | "changes" | "sources";

type StoredDraft = {
  draftCampaignId?: string | null;
  savedId?: string | null;
  savedCampaignId?: string | null;
  reconciliationId?: string | null;
  message?: string;
};

function parseAuditTab(raw: string | null, sales: boolean): AuditTab {
  if (raw === "changes") return "changes";
  if (raw === "sources" && sales) return "sources";
  return "reconciliation";
}

export function GiveawayAuditPage({ session }: { session: AdminSession }) {
  const api = useGiveawayApi();
  const checklistApi = useChecklistApi();
  const checklistMutation = useChecklistMutation();
  const { store } = useAdminSession();
  const router = useRouter();
  const search = useSearchParams();

  const sales = !!session.permissions?.includes("sales");
  const draft = store.lists.get("giveaway:draft") as StoredDraft | undefined;
  const requestedCampaignId = search.get("campaignId") ?? undefined;

  const [selectedSnapshot, setSelectedSnapshot] = useState<{
    campaignId: string | null;
    id: string | null;
  }>(() => {
    const querySnapshotId = search.get("snapshotId");
    return {
      campaignId: querySnapshotId
        ? (requestedCampaignId ?? null)
        : (requestedCampaignId ?? draft?.savedCampaignId ?? null),
      id:
        querySnapshotId ??
        (!requestedCampaignId ? draft?.savedId : null) ??
        null,
    };
  });
  const [auditTab, setAuditTab] = useState<AuditTab>(() =>
    parseAuditTab(search.get("tab"), sales),
  );

  const load = useCallback(async () => {
    const { campaigns } = await api.campaigns();
    const campaign =
      (requestedCampaignId
        ? campaigns.find((c) => c.id === requestedCampaignId)
        : undefined) ??
      campaigns.find((c) => !c.archivedAt) ??
      campaigns[0] ??
      null;
    const projection = campaign
      ? await checklistApi.checklist(campaign.id)
      : null;
    return {
      campaigns,
      campaign,
      ready: projection?.readiness ?? null,
      projection,
    };
  }, [api, checklistApi, requestedCampaignId]);

  const result = useGiveawayRead(
    `audit:current:${requestedCampaignId ?? "active"}:${checklistMutation.serial}`,
    load,
  );
  const campaigns = result.data?.campaigns ?? [];
  const campaign =
    result.data?.ready?.campaign ?? result.data?.campaign ?? null;
  const activeSnapshotId =
    (campaign &&
    (!selectedSnapshot.campaignId || selectedSnapshot.campaignId === campaign.id)
      ? selectedSnapshot.id
      : null) ??
    campaign?.latestSnapshotId ??
    null;

  const loadSnapshots = useCallback(
    async () => (campaign ? api.snapshots(campaign.id) : null),
    [api, campaign],
  );
  const snapshotsResult = useGiveawayRead(
    `audit:snapshots:${campaign?.id ?? "none"}:${campaign?.latestSnapshotId ?? "none"}`,
    loadSnapshots,
  );

  const loadSnapshot = useCallback(
    async () =>
      campaign && activeSnapshotId
        ? api.snapshot(campaign.id, activeSnapshotId)
        : null,
    [api, campaign, activeSnapshotId],
  );
  const snapshotResult = useGiveawayRead(
    `audit:snapshot:${campaign?.id ?? "none"}:${activeSnapshotId ?? "none"}`,
    loadSnapshot,
  );
  const snapshot = snapshotResult.data;

  const matchingDraftReconciliation =
    !draft?.savedCampaignId || draft.savedCampaignId === campaign?.id
      ? draft?.reconciliationId
      : null;
  const historicalIds = reconciliationHistorySelection(
    search.get("reconciliationId") ?? matchingDraftReconciliation ?? null,
    result.data?.projection?.latestStoredResultId,
  );
  const effectiveTab: AuditTab =
    !sales && auditTab === "sources" ? "reconciliation" : auditTab;
  const backParams = new URLSearchParams({
    ...(campaign ? { campaignId: campaign.id } : {}),
    tab: "results",
  }).toString();

  return (
    <div className="wr-giveaway-page">
      <PageHead
        title="Immutable audit trail"
        eyebrow="Leaderboards / Finalize / Audit"
        subtitle={
          campaign
            ? `${campaign.name} · Read-only compliance evidence, historical reconciliation receipts, exclusions, and source purchase lineage.`
            : "Read-only compliance evidence, historical reconciliation receipts, exclusions, and source purchase lineage."
        }
        back={{
          href: `/admin/leaderboards/finalize?${backParams}`,
          label: "Back to certified winners",
        }}
      />
      <ChecklistPending />
      <GiveawayReadState {...result} />
      {campaigns.length > 1 && campaign && (
        <div className="wr-giveaway-toolbar">
          <SelectField
            label="Campaign"
            value={campaign.id}
            onChange={(nextId) => {
              setSelectedSnapshot({ campaignId: nextId, id: null });
              router.push(
                `/admin/leaderboards/finalize/audit?campaignId=${encodeURIComponent(nextId)}`,
              );
            }}
          >
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} {c.archivedAt ? "(Archived)" : "(Active)"}
              </option>
            ))}
          </SelectField>
        </div>
      )}
      {campaign?.archivedAt && (
        <Notice tone="info">
          Viewing archived campaign <strong>{campaign.name}</strong>{" "}
          (read-only).
        </Notice>
      )}
      {(() => {
        const draftOwnerId = draft?.savedCampaignId ?? draft?.draftCampaignId;
        return (
          draft?.message &&
          (!draftOwnerId || draftOwnerId === campaign?.id) && (
            <Notice role="status">{draft.message}</Notice>
          )
        );
      })()}

      {!result.busy && !result.error && !campaign && (
        <Notice tone="warning">
          <b>Not configured.</b> Campaign values are not configured. No
          campaign audit records exist yet.
        </Notice>
      )}

      {campaign && (
        <>
          <Sheet
            title="Snapshot evidence & lineage"
            badge={
              snapshot ? (
                <StatusPill small tone="synced">
                  Revision {snapshot.number}
                </StatusPill>
              ) : undefined
            }
          >
            <GiveawayReadState
              busy={snapshotsResult.busy && !activeSnapshotId}
              error={snapshotsResult.error}
              reload={snapshotsResult.reload}
            />
            {snapshotsResult.data && snapshotsResult.data.items.length > 0 && (
              <div className="wr-giveaway-toolbar">
                <SelectField
                  label="Audit snapshot"
                  value={activeSnapshotId ?? ""}
                  onChange={(id) =>
                    setSelectedSnapshot({
                      campaignId: campaign?.id ?? null,
                      id: id || null,
                    })
                  }
                >
                  {activeSnapshotId &&
                    !snapshotsResult.data.items.some(
                      (s) => s.id === activeSnapshotId,
                    ) && (
                      <option value={activeSnapshotId}>
                        Selected snapshot · {activeSnapshotId}
                      </option>
                    )}
                  {snapshotsResult.data.items.map((s) => (
                    <option key={s.id} value={s.id}>
                      Revision {s.number} · {adminTime(s.finalizedAt)}
                    </option>
                  ))}
                </SelectField>
              </div>
            )}

            {activeSnapshotId ? (
              <>
                <GiveawayReadState {...snapshotResult} />
                {snapshot && (
                  <>
                    <p className="wr-sub">
                      Finalized {adminTime(snapshot.finalizedAt)} ·{" "}
                      {snapshot.actor.name} /{" "}
                      <span className="wr-mono">{snapshot.actor.code}</span>
                    </p>
                    <div className="wr-audit-reason-box">
                      <span className="wr-audit-reason-label">
                        {snapshot.previousSnapshotId
                          ? "Revision reason"
                          : "Reconciliation reason"}
                      </span>
                      <p className="wr-audit-reason-text">{snapshot.reason}</p>
                    </div>
                    <div className="wr-audit-overview-grid">
                      <div className="wr-audit-overview-pane">
                        <h3>Saved campaign timing</h3>
                        <TimingFacts timing={snapshot.timing} />
                      </div>
                      <div className="wr-audit-overview-pane">
                        <h3>Saved evidence and lineage</h3>
                        <EvidenceFacts value={snapshot} />
                      </div>
                    </div>
                  </>
                )}
              </>
            ) : (
              <p className="wr-help">
                No finalized snapshot exists yet. Snapshot reason, timing, and
                lineage will appear here after the first snapshot is published.
              </p>
            )}
          </Sheet>

          <section
            className="wr-audit-trail"
            aria-label="Immutable audit trail records"
          >
            <div className="wr-audit-trail-head">
              <div>
                <h2>Compliance &amp; source records</h2>
                <p className="wr-help">
                  Read-only records permanently bound to this campaign and
                  selected snapshot. These records do not require action.
                </p>
              </div>
            </div>
            <div
              role="tablist"
              aria-label="Audit trail sections"
              className="wr-subtabs"
              onKeyDown={handleTabListKeyDown}
            >
              <button
                type="button"
                role="tab"
                id="tab-audit-reconciliation"
                aria-selected={effectiveTab === "reconciliation"}
                tabIndex={effectiveTab === "reconciliation" ? 0 : -1}
                className="wr-subtab"
                onClick={() => setAuditTab("reconciliation")}
              >
                Reconciliation &amp; checklist
              </button>
              <button
                type="button"
                role="tab"
                id="tab-audit-changes"
                aria-selected={effectiveTab === "changes"}
                tabIndex={effectiveTab === "changes" ? 0 : -1}
                className="wr-subtab"
                onClick={() => setAuditTab("changes")}
              >
                Exclusions &amp; ranking changes
              </button>
              {sales && (
                <button
                  type="button"
                  role="tab"
                  id="tab-audit-sources"
                  aria-selected={effectiveTab === "sources"}
                  tabIndex={effectiveTab === "sources" ? 0 : -1}
                  className="wr-subtab"
                  onClick={() => setAuditTab("sources")}
                >
                  Source purchases
                </button>
              )}
            </div>

            {effectiveTab === "reconciliation" && (
              <div
                role="tabpanel"
                id="panel-audit-reconciliation"
                aria-labelledby="tab-audit-reconciliation"
                className="wr-audit-trail-panel"
              >
                {sales && historicalIds.latest && (
                  <section aria-label="Latest historical reconciliation">
                    <h2>Latest historical reconciliation</h2>
                    <StoredChecks
                      campaignId={campaign.id}
                      id={historicalIds.latest}
                    />
                  </section>
                )}
                {sales && historicalIds.own && (
                  <section aria-label="Your recorded reconciliation receipt">
                    <h2>Your recorded reconciliation receipt</h2>
                    <p className="wr-help">
                      This is your recorded historical receipt; the latest
                      reconciliation is reported separately by the server.
                    </p>
                    <StoredChecks
                      campaignId={campaign.id}
                      id={historicalIds.own}
                    />
                  </section>
                )}
                {sales &&
                  snapshot &&
                  snapshot.reconciliationId !== historicalIds.latest &&
                  snapshot.reconciliationId !== historicalIds.own && (
                    <section aria-label="Selected snapshot reconciliation">
                      <h2>Selected snapshot reconciliation</h2>
                      <StoredChecks
                        campaignId={campaign.id}
                        id={snapshot.reconciliationId}
                      />
                    </section>
                  )}
                {!sales && (
                  <p className="wr-help">
                    Your current permissions do not include sales reconciliation
                    checklist details.
                  </p>
                )}
                {sales &&
                  !historicalIds.latest &&
                  !historicalIds.own &&
                  !snapshot && (
                    <p className="wr-help">
                      No historical reconciliation receipts recorded yet.
                    </p>
                  )}
              </div>
            )}

            {effectiveTab === "changes" && (
              <div
                role="tabpanel"
                id="panel-audit-changes"
                aria-labelledby="tab-audit-changes"
                className="wr-audit-trail-panel"
              >
                {snapshot && activeSnapshotId ? (
                  <>
                    <ExcludedValues exclusions={snapshot.exclusions} />
                    <CustomerChanges
                      key={activeSnapshotId}
                      campaignId={campaign.id}
                      collection="snapshots"
                      id={activeSnapshotId}
                    />
                  </>
                ) : (
                  <p className="wr-help">
                    Exclusions and customer ranking changes become available
                    once a final snapshot is published.
                  </p>
                )}
              </div>
            )}

            {effectiveTab === "sources" && sales && (
              <div
                role="tabpanel"
                id="panel-audit-sources"
                aria-labelledby="tab-audit-sources"
                className="wr-audit-trail-panel"
              >
                {activeSnapshotId ? (
                  <>
                    <SnapshotSources
                      key={activeSnapshotId}
                      campaignId={campaign.id}
                      id={activeSnapshotId}
                    />
                    <PurchaseChanges
                      key={activeSnapshotId}
                      campaignId={campaign.id}
                      collection="snapshots"
                      id={activeSnapshotId}
                      audit={!!session.permissions?.includes("audit")}
                    />
                  </>
                ) : (
                  <p className="wr-help">
                    Immutable snapshot purchase sources become available once a
                    final snapshot is published.
                  </p>
                )}
              </div>
            )}
          </section>
        </>
      )}

      <div className="wr-row wr-giveaway-actions wr-giveaway-utility">
        <Button
          variant="secondary"
          disabled={checklistMutation.locked}
          onClick={() => {
            result.reload();
            snapshotResult.reload();
            snapshotsResult.reload();
          }}
        >
          Refresh current readiness
        </Button>
        {session.permissions?.includes("audit") && (
          <Link className="wr-btn wr-btn-ghost" href="/admin/audit">
            View audit history
          </Link>
        )}
      </div>
    </div>
  );
}
