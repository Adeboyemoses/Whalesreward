"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Check, Clock, ShieldCheck } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import type { AdminSession } from "@/client/admin-session";
import {
  giveawayMessage,
  giveawayUncertain,
  matchingPreview,
  type FrozenPreparation,
  type FrozenConfirmation,
} from "@/client/admin-giveaway-api";
import type {
  Campaign,
  Preview,
  Readiness,
} from "@/client/admin-giveaway-schemas";
import { categorySchema } from "@/shared/contracts/customers-cards";
import { adminAction, adminTime } from "@/client/admin-display";
import { Button, KeyValueList, Notice, StatusPill } from "@/ui";
import { PageHead, Reason, SelectField, Sheet } from "./station-common";
import {
  CategoryField,
  GiveawayReadState,
  Pager,
  SnapshotKpis,
  TimingFacts,
  handleTabListKeyDown,
  useGiveawayApi,
  useGiveawayRead,
  usePageCursor,
} from "./giveaway-common";
import {
  CustomerChanges,
  EvidenceFacts,
  ExcludedValues,
  FrozenRanking,
  PurchaseChanges,
} from "./giveaway-results";
import { GiveawayAuditPage } from "./giveaway-audit";
import { LeaderboardsPage } from "./leaderboards";
import { useAdminSession } from "./session";
import { ManagerPage } from "./checklist-manager";
import { PhonesPage } from "./checklist-phones";
import { UnavailablePage, ExclusionPage } from "./checklist-exclusions";
import {
  ChecklistPending,
  useChecklistApi,
  useChecklistMutation,
} from "./checklist-common";
import { LiveChecks, StoredChecks } from "./checklist-outcomes";
import type { z } from "zod";
import type { checklistProjectionSchema } from "@/shared/contracts/giveaway-projections";
type Draft = {
  reason: string;
  preview: Preview | null;
  pending:
    | { kind: "prepare"; value: FrozenPreparation }
    | { kind: "confirm"; value: FrozenConfirmation }
    | null;
  error: string;
  message: string;
  stopped: boolean;
  draftCampaignId: string | null;
  savedId: string | null;
  savedCampaignId: string | null;
  reconciliationId: string | null;
};
const emptyDraft: Draft = {
  reason: "",
  preview: null,
  pending: null,
  error: "",
  message: "",
  stopped: false,
  draftCampaignId: null,
  savedId: null,
  savedCampaignId: null,
  reconciliationId: null,
};
export function LeaderboardsPortal({
  path,
  session,
}: {
  path: string[];
  session: AdminSession;
}) {
  if (path[1] === "finalize" && path[2] === "manager")
    return <ManagerPage session={session} />;
  if (!session.permissions?.includes("leaderboards"))
    return (
      <Notice tone="danger" role="alert">
        Your current permissions do not allow leaderboard access.
      </Notice>
    );
  if (!path[1]) return <LeaderboardsPage session={session} />;
  if (path[1] === "finalize" && path[2] === "phones") {
    if (!session.permissions?.includes("sales"))
      return (
        <Notice tone="warning">
          Your current permissions do not allow this action.
        </Notice>
      );
    if (path[3] && path[4] === "unavailable")
      return (
        <UnavailablePage key={path[3]} session={session} phoneId={path[3]} />
      );
    return <PhonesPage session={session} />;
  }
  if (path[1] === "finalize" && path[2] === "exclusions" && path[3]) {
    if (!session.permissions?.includes("sales"))
      return (
        <Notice tone="warning">
          Your current permissions do not allow this action.
        </Notice>
      );
    return (
      <ExclusionPage key={path[3]} session={session} exclusionId={path[3]} />
    );
  }
  if (path[1] === "finalize" && path[2] === "audit")
    return <GiveawayAuditPage session={session} />;
  if (path[1] !== "finalize" || (path[2] && path[2] !== "confirm"))
    return (
      <Notice>
        This record is unavailable.{" "}
        <Link href="/admin/leaderboards/finalize">
          Back to finalization checks
        </Link>
      </Notice>
    );
  return <GiveawayPage session={session} confirming={path[2] === "confirm"} />;
}
const blockerCopy: Record<string, string> = {
  campaign_unconfigured: "Campaign values are not configured.",
  timing_policy_unconfigured: "Campaign timing policy is not configured.",
  before_cutoff: "Purchase cutoff has not passed.",
  grace_open: "Upload grace period is still open.",
  reviews_unresolved:
    "Unresolved holds and pending two-person release proposals block saving giveaway results, revisions and unchanged reconciliation.",
  uploads_unresolved:
    "Server-known sales need upload or complete-photo evidence resolution.",
  eligibility_unresolved: "Campaign eligibility remains unresolved.",
  reconciliation_policy_unconfigured:
    "Finalization checklist policy is not configured. An Owner must arrange configuration; no check can be certified.",
  reconciliation_required:
    "Server reconciliation must be run for the current records. Preparation reruns the checks; a reason alone cannot pass them.",
  phone_check_required:
    "A current complete phone check is required. Missing or stale phone evidence blocks finalization.",
  phone_exclusion_pending:
    "An unavailable-phone proposal is awaiting a decision.",
  campaign_archived:
    "This campaign is archived because a newer campaign was started.",
};
type WorkspaceMode = "finalize" | "results";
type WizardStepId = "reviews" | "phones" | "prepare" | "confirm";
type ConfirmAuditTab = "checks" | "changes" | "evidence";
type WizardStepState = "done" | "current" | "blocked" | "pending";
type WizardStep = {
  id: WizardStepId;
  number: string;
  title: string;
  detail: string;
  state: WizardStepState;
};
function WizardStepper({
  projection,
  canPrepare,
  confirmView,
  hasPreview,
  hasSavedSnapshot,
  justSaved,
  activeStep,
  onSelectStep,
}: {
  projection: z.infer<typeof checklistProjectionSchema>;
  canPrepare: boolean;
  confirmView: boolean;
  hasPreview: boolean;
  hasSavedSnapshot: boolean;
  justSaved: boolean;
  activeStep: WizardStepId;
  onSelectStep: (step: WizardStepId) => void;
}) {
  const serverChecks = projection.checks.filter(
    (c) => c.name !== "phone_census",
  );
  const serverClearedCount = serverChecks.filter(
    (c) => c.outcome === "resolved" || c.outcome === "not_applicable",
  ).length;
  const stage1Done =
    serverChecks.length > 0 && serverClearedCount === serverChecks.length;
  const stage1Blocked = serverChecks.some((c) => c.outcome === "unresolved");
  const phoneCheck = projection.checks.find((c) => c.name === "phone_census");
  const stage2Done =
    phoneCheck?.outcome === "resolved" && phoneCheck.checked !== null;
  const stage2State: WizardStepState = stage2Done
    ? "done"
    : stage1Done
      ? "current"
      : phoneCheck?.outcome === "unresolved"
        ? "blocked"
        : "pending";
  const stage3Done = confirmView || hasPreview || justSaved;
  const stage3State: WizardStepState = stage3Done
    ? "done"
    : canPrepare
      ? "current"
      : "pending";
  const stage4State: WizardStepState = confirmView
    ? "current"
    : justSaved
      ? "done"
      : "pending";
  const steps: WizardStep[] = [
    {
      id: "reviews",
      number: "1",
      title: "Timing & server reviews",
      detail: stage1Done
        ? `All ${serverChecks.length} checks cleared`
        : `${serverClearedCount} of ${serverChecks.length} checks cleared`,
      state: stage1Done ? "done" : stage1Blocked ? "blocked" : "current",
    },
    {
      id: "phones",
      number: "2",
      title: "Phone census & checks",
      detail: stage2Done
        ? "Phone census verified"
        : phoneCheck?.outcome === "unresolved"
          ? "Action needed"
          : "Pending inspection",
      state: stage2State,
    },
    {
      id: "prepare",
      number: "3",
      title: hasSavedSnapshot ? "Prepare revision" : "Prepare preview",
      detail: confirmView
        ? "Preview ready"
        : justSaved
          ? "Snapshot saved"
          : hasPreview
            ? "Prepared in session"
            : canPrepare
              ? "Enter reason to prepare"
              : "Unlocks after Steps 1 & 2",
      state: stage3State,
    },
    {
      id: "confirm",
      number: "4",
      title: hasSavedSnapshot ? "Confirm & save revision" : "Confirm & save",
      detail: confirmView
        ? "Save immutable snapshot"
        : justSaved
          ? "Snapshot recorded"
          : hasPreview
            ? "Ready to review & confirm"
            : hasSavedSnapshot
              ? "Review & save revision"
              : "Review & confirm snapshot",
      state: stage4State,
    },
  ];
  const stepLabel = (s: WizardStepState) =>
    s === "done"
      ? "Done"
      : s === "blocked"
        ? "Blocked"
        : s === "current"
          ? "Current"
          : "Pending";
  return (
    <div
      role="tablist"
      aria-label="Finalization steps"
      className="wr-wizard-stepper"
      onKeyDown={handleTabListKeyDown}
    >
      <ol className="wr-wizard-steps" role="presentation">
        {steps.map((step) => {
          const selected = activeStep === step.id;
          return (
            <li
              key={step.id}
              className="wr-wizard-step"
              data-state={step.state}
              role="presentation"
            >
              <button
                type="button"
                role="tab"
                id={`tab-step-${step.id}`}
                aria-selected={selected}
                aria-controls={`panel-step-${step.id}`}
                tabIndex={selected ? 0 : -1}
                disabled={confirmView && step.id !== "confirm"}
                className="wr-wizard-step-link wr-wizard-step-btn"
                onClick={() => onSelectStep(step.id)}
              >
                <span className="wr-wizard-step-badge" aria-hidden="true">
                  {step.state === "done" ? (
                    <Check size={16} strokeWidth={2.25} />
                  ) : step.state === "blocked" ? (
                    <AlertCircle size={16} strokeWidth={2} />
                  ) : step.state === "pending" ? (
                    <Clock size={15} strokeWidth={2} />
                  ) : (
                    step.number
                  )}
                </span>
                <span className="wr-wizard-step-body">
                  <span className="wr-wizard-step-title">{step.title}</span>
                  <span className="wr-wizard-step-detail">{step.detail}</span>
                </span>
                <span className="wr-wizard-step-status">
                  {stepLabel(step.state)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
function ReadinessSheet({
  ready,
  session,
  projection,
  stage = "all",
}: {
  projection: z.infer<typeof checklistProjectionSchema>;
  ready: Readiness;
  session: AdminSession;
  stage?: "all" | "reviews" | "phones";
}) {
  const sales = !!session.permissions?.includes("sales");
  const showReviews = stage === "all" || stage === "reviews";
  const showPhones = stage === "all" || stage === "phones";
  const phoneCheck = projection.checks.find((c) => c.name === "phone_census");
  const serverChecks = projection.checks.filter(
    (c) => c.name !== "phone_census",
  );
  const reviewsBlocked = serverChecks.some((c) => c.outcome === "unresolved");
  const sheetTitle =
    stage === "phones" ? "Phone census & checks" : "Finalization checks";
  const badgeTone =
    stage === "phones"
      ? phoneCheck?.outcome === "resolved"
        ? "synced"
        : "held"
      : stage === "reviews"
        ? reviewsBlocked
          ? "held"
          : "synced"
        : ready.canPrepare
          ? "synced"
          : "held";
  const badgeText =
    stage === "phones"
      ? phoneCheck?.outcome === "resolved"
        ? "Verified"
        : "Blocked"
      : stage === "reviews"
        ? reviewsBlocked
          ? "Blocked"
          : "Cleared"
        : ready.canPrepare
          ? "Ready to prepare"
          : "Blocked";
  return (
    <Sheet
      title={sheetTitle}
      badge={
        <StatusPill small tone={badgeTone}>
          {badgeText}
        </StatusPill>
      }
    >
      {showReviews && (
        <>
          <TimingFacts timing={ready.campaign.timing} asOf={ready.asOf} />
          <h3>Reported readiness groups</h3>
          <KeyValueList
            items={[
              {
                label: "Sales with holds or pending hold releases",
                value: ready.counts.holds,
              },
              {
                label: "Unresolved corrections",
                value: ready.counts.corrections,
              },
              {
                label: "Unresolved duplicate flags",
                value: ready.counts.duplicateFlags,
              },
              {
                label: "Incomplete uploads and complete-photo evidence",
                value: ready.counts.uploads,
              },
              {
                label: "Sales with policy checks or pending capture releases",
                value: ready.counts.policyBlocks,
              },
            ]}
          />
          <p className="wr-help">
            These groups overlap. Do not add the counts. Per-check outcomes
            below use the same server snapshot.
          </p>
          {ready.blockers.length > 0 && (
            <ul className="wr-giveaway-blockers">
              {ready.blockers.map((b) => (
                <li key={b}>
                  {b === "reviews_unresolved" && (
                    <>
                      <b>Reviews still need decisions</b>
                      <br />
                    </>
                  )}
                  {blockerCopy[b]}
                  {(b === "campaign_unconfigured" ||
                    b === "timing_policy_unconfigured") &&
                    session.permissions?.includes("settings") && (
                      <>
                        {" "}
                        <Link href="/admin/settings/giveaway">
                          Set campaign values
                        </Link>
                      </>
                    )}
                  {[
                    "reviews_unresolved",
                    "uploads_unresolved",
                    "eligibility_unresolved",
                  ].includes(b) &&
                    sales && (
                      <>
                        {" "}
                        <Link href="/admin/sales">View sales</Link>
                      </>
                    )}
                </li>
              ))}
            </ul>
          )}
          {sales && (
            <div className="wr-row wr-giveaway-actions">
              <Link
                className="wr-btn wr-btn-secondary"
                href="/admin/sales/reviews?view=pending_release"
              >
                Open review queue
              </Link>
              <Link className="wr-btn wr-btn-ghost" href="/admin/sales">
                Review uploads and sales
              </Link>
            </div>
          )}
        </>
      )}
      <LiveChecks projection={projection} stage={stage} />
      {showPhones && (
        <section
          className="wr-wizard-phone-box"
          aria-label="Phone census controls"
        >
          <div className="wr-row wr-giveaway-actions">
            {session.role?.isOwner &&
              session.permissions?.includes("settings") &&
              sales && (
                <Link
                  className="wr-btn wr-btn-secondary"
                  href="/admin/leaderboards/finalize/manager"
                >
                  Campaign station manager
                </Link>
              )}
            {sales && (
              <Link
                className="wr-btn wr-btn-secondary"
                href="/admin/leaderboards/finalize/phones"
              >
                Phone census
              </Link>
            )}
          </div>
          <KeyValueList
            items={[
              {
                label: "Phone evidence",
                value: adminAction(ready.phoneCheck.state),
              },
              {
                label: "Designated manager ID",
                value: ready.phoneCheck.managerAdminId ?? "Not designated",
                mono: true,
              },
              {
                label: "Census version",
                value: String(ready.phoneCheck.censusVersion),
              },
              {
                label: "Phone check ID",
                value: ready.phoneCheck.phoneCheckId ?? "None",
                mono: true,
              },
              {
                label: "Pending unavailable-phone proposals",
                value: ready.phoneCheck.pendingExclusions,
              },
            ]}
          />
          <p className="wr-help">
            Unsent sales still only on phones are unknown until inspected.
            Server counts do not prove a phone is empty.
          </p>
        </section>
      )}
    </Sheet>
  );
}
export function GiveawayPage({
  session,
  confirming = false,
}: {
  session: AdminSession;
  confirming?: boolean;
}) {
  const checklistApi = useChecklistApi();
  const checklistMutation = useChecklistMutation();
  const api = useGiveawayApi(),
    { store, epoch } = useAdminSession(),
    router = useRouter(),
    search = useSearchParams();
  const categoryResult = categorySchema.safeParse(search.get("category")),
    category = categoryResult.success ? categoryResult.data : undefined;
  const requestedCampaignId = search.get("campaignId") ?? undefined;
  const [draft, setDraft] = useState<Draft>(
    () =>
      (store.lists.get("giveaway:draft") as Draft | undefined) ?? {
        ...emptyDraft,
      },
  );
  const [mode, setMode] = useState<WorkspaceMode>(() =>
    search.get("tab") === "results" ? "results" : "finalize",
  );
  const [step, setStep] = useState<WizardStepId>(() =>
    confirming && !!draft.preview ? "confirm" : "reviews",
  );
  const [acceptedPreviewId, setAcceptedPreviewId] = useState<string | null>(
    null,
  );
  const [confirmAuditTab, setConfirmAuditTab] =
    useState<ConfirmAuditTab>("checks");
  const [busy, setBusy] = useState(false),
    flight = useRef(false),
    mounted = useRef(false),
    errorRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (draft.error) errorRef.current?.focus();
  }, [draft.error]);
  const valid = () => store.getSnapshot().epoch === epoch;
  function update(value: Draft) {
    if (!valid()) return;
    store.lists.set("giveaway:draft", value);
    if (mounted.current) setDraft(value);
  }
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
      `giveaway:current:${requestedCampaignId ?? "active"}:${checklistMutation.serial}`,
      load,
    ),
    campaigns = result.data?.campaigns ?? [],
    ready = result.data?.ready ?? null,
    campaign = ready?.campaign ?? result.data?.campaign ?? null;
  const urlCampaignId =
    requestedCampaignId ?? (campaign?.archivedAt ? campaign.id : undefined);
  const suffixParams = new URLSearchParams();
  if (urlCampaignId) suffixParams.set("campaignId", urlCampaignId);
  if (category) suffixParams.set("category", category);
  const suffix = suffixParams.toString() ? `?${suffixParams.toString()}` : "";
  const activePreview =
    campaign && draft.preview?.campaignId === campaign.id
      ? draft.preview
      : null;
  const sameCampaignDraft =
    !!campaign &&
    (draft.draftCampaignId === campaign.id ||
      draft.savedCampaignId === campaign.id ||
      draft.preview?.campaignId === campaign.id);
  const sameSavedCampaign =
    !!campaign && draft.savedCampaignId === campaign.id;
  const activeSavedId = sameSavedCampaign ? draft.savedId : null;
  const activeReconciliationId = sameSavedCampaign
    ? draft.reconciliationId
    : null;
  const activeDraftMessage = sameCampaignDraft ? draft.message : "";
  const activeDraftError = !campaign || sameCampaignDraft ? draft.error : "";
  const activeDraftStopped = sameCampaignDraft && draft.stopped;
  const previewLoad = useCallback(
    async () =>
      activePreview
        ? api.preview(activePreview.campaignId, activePreview.id)
        : null,
    [api, activePreview],
  );
  const previewRead = useGiveawayRead(
    `preview:${activePreview?.id ?? "none"}`,
    previewLoad,
  );
  const currentPreview = previewRead.data;
  const canConfirm = !!(
    activePreview &&
    currentPreview &&
    ready &&
    !previewRead.busy &&
    !previewRead.error &&
    !result.busy &&
    !result.error &&
    matchingPreview(
      currentPreview,
      ready,
      session.account.adminId ?? session.account.id,
    ) &&
    currentPreview.contentDigest === activePreview.contentDigest
  );
  const dataAccepted = Boolean(
    activePreview?.id &&
      acceptedPreviewId === activePreview.id &&
      canConfirm &&
      !activeDraftStopped,
  );
  const action = campaign?.latestSnapshotId
      ? "giveawayRevise"
      : "giveawayFinalize",
    allowed = !!session.permissions?.includes(action);
  const locked = busy || !!draft.pending || checklistMutation.locked;
  const fresh = () => {
    if (draft.pending) return;
    setAcceptedPreviewId(null);
    update({ ...emptyDraft });
    result.reload();
    previewRead.reload();
    router.push("/admin/leaderboards/finalize" + suffix);
  };
  async function prepare() {
    if (
      flight.current ||
      !valid() ||
      (!draft.pending && (!campaign || !ready?.canPrepare || !allowed))
    )
      return;
    if (draft.pending?.kind === "confirm") return;
    if (
      draft.pending?.kind === "prepare" &&
      !session.permissions?.includes(
        draft.pending.value.body.kind === "revision"
          ? "giveawayRevise"
          : "giveawayFinalize",
      )
    )
      return;
    flight.current = true;
    setBusy(true);
    let pending =
      draft.pending?.kind === "prepare" ? draft.pending.value : null;
    try {
      pending ??= api.freezePreparation(
        campaign!,
        campaign!.latestSnapshotId ? "revision" : "initial",
        draft.reason,
      );
      update({
        ...draft,
        pending: { kind: "prepare", value: pending },
        draftCampaignId: pending.campaignId,
        error: "",
        message: "",
        stopped: false,
      });
      const receipt = await api.prepare(pending);
      if (!valid()) return;
      if ("state" in receipt) {
        update({
          ...emptyDraft,
          message:
            "Reconciliation recorded. The saved result is unchanged; no new snapshot was created.",
          savedId: receipt.currentSnapshotId,
          savedCampaignId: receipt.campaign.id,
          draftCampaignId: receipt.campaign.id,
          reconciliationId: receipt.reconciliationId,
        });
        if (mounted.current) {
          setAcceptedPreviewId(null);
          result.reload();
          router.push(
            `/admin/leaderboards/finalize/audit?${new URLSearchParams({
              campaignId: receipt.campaign.id,
              snapshotId: receipt.currentSnapshotId,
              reconciliationId: receipt.reconciliationId,
            }).toString()}`,
          );
        }
      } else {
        update({
          ...draft,
          pending: null,
          preview: receipt,
          draftCampaignId: receipt.campaignId,
          error: "",
          message: "Snapshot preview · not saved",
          stopped: false,
        });
        if (mounted.current) {
          setAcceptedPreviewId(null);
          setStep("prepare");
          result.reload();
        }
      }
    } catch (e) {
      if (!valid()) return;
      update({
        ...draft,
        draftCampaignId: pending?.campaignId ?? campaign?.id ?? null,
        pending:
          pending && giveawayUncertain(e)
            ? { kind: "prepare", value: pending }
            : null,
        error: giveawayUncertain(e)
          ? "The result of this request is uncertain. Retry the same request before starting another change."
          : giveawayMessage(e),
        stopped: !giveawayUncertain(e),
      });
    } finally {
      flight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function confirm() {
    const targetPreview =
      activePreview ??
      (draft.pending?.kind === "confirm" ? draft.pending.value.preview : null);
    if (
      flight.current ||
      !valid() ||
      !targetPreview ||
      (!draft.pending && !canConfirm)
    )
      return;
    if (draft.pending?.kind === "prepare") return;
    const grant =
      targetPreview.kind === "revision" ? "giveawayRevise" : "giveawayFinalize";
    if (!session.permissions?.includes(grant)) return;
    flight.current = true;
    setBusy(true);
    const pending =
      draft.pending?.kind === "confirm"
        ? draft.pending.value
        : api.freezeConfirmation(targetPreview);
    update({
      ...draft,
      pending: { kind: "confirm", value: pending },
      draftCampaignId: pending.campaignId,
      error: "",
      message: "",
    });
    try {
      const saved = await api.confirm(pending);
      if (!valid()) return;
      update({
        ...emptyDraft,
        savedId: saved.id,
        savedCampaignId: saved.campaignId,
        draftCampaignId: saved.campaignId,
        message: `Snapshot ${saved.number} saved. This is the recorded receipt; current readiness is shown separately.`,
      });
      if (mounted.current) {
        setAcceptedPreviewId(null);
        setMode("results");
        setStep("reviews");
        result.reload();
        router.push(
          `/admin/leaderboards/finalize?${new URLSearchParams({
            campaignId: saved.campaignId,
            tab: "results",
            ...(category ? { category } : {}),
          }).toString()}`,
        );
      }
    } catch (e) {
      if (!valid()) return;
      update({
        ...draft,
        draftCampaignId: pending.campaignId,
        pending: giveawayUncertain(e)
          ? { kind: "confirm", value: pending }
          : null,
        error: giveawayUncertain(e)
          ? "The result of this request is uncertain. Retry the same request before starting another change."
          : giveawayMessage(e),
        stopped: !giveawayUncertain(e),
      });
    } finally {
      flight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const confirmView =
    confirming &&
    !!activePreview &&
    !campaign?.archivedAt;
  const isArchived = !!campaign?.archivedAt;
  return (
    <div className="wr-giveaway-page">
      <PageHead
        title="Finalize leaderboard"
        eyebrow="Leaderboards / Giveaway"
        subtitle={
          campaign
            ? `${campaign.name} · ${isArchived ? "Archived campaign (read-only certified winners & audit)." : "Save a dated result for manual prize distribution."}`
            : "Save a dated result for manual prize distribution."
        }
        back={{
          href: "/admin/leaderboards" + suffix,
          label: "Back to leaderboards",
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
              const target = campaigns.find((c) => c.id === nextId);
              if (!draft.pending) update({ ...emptyDraft });
              setMode(target?.archivedAt ? "results" : "finalize");
              setStep("reviews");
              router.push(
                `/admin/leaderboards/finalize?${new URLSearchParams({
                  campaignId: nextId,
                  ...(target?.archivedAt ? { tab: "results" } : {}),
                  ...(category ? { category } : {}),
                }).toString()}`,
              );
            }}
          >
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}{" "}
                {c.archivedAt
                  ? "(Archived)"
                  : c.latestSnapshotId
                    ? "(Finalized)"
                    : "(Active)"}
              </option>
            ))}
          </SelectField>
        </div>
      )}
      {isArchived && campaign && (
        <Notice tone="info">
          Viewing archived campaign <strong>{campaign.name}</strong>.
          Finalization is disabled because a newer campaign was started.
        </Notice>
      )}
      {activeDraftMessage && (
        <Notice role="status">{activeDraftMessage}</Notice>
      )}
      {activeDraftError && (
        <div ref={errorRef} tabIndex={-1}>
          <Notice tone="danger" role="alert">
            {activeDraftError}
          </Notice>
        </div>
      )}
      {draft.pending && (
        <Sheet title="Request awaiting a confirmed result">
          <p>
            The request is retained in this signed-in session. Retry it before
            starting another change.
          </p>
          <Button
            loading={busy}
            onClick={() =>
              void (draft.pending?.kind === "prepare" ? prepare() : confirm())
            }
          >
            Retry same request
          </Button>
        </Sheet>
      )}
      {!result.busy && !result.error && !campaign && (
        <Notice tone="warning">
          <b>Not configured.</b> Campaign values are not configured. No final
          snapshot can be prepared.
          {session.permissions?.includes("settings") && (
            <>
              {" "}
              <Link href="/admin/settings/giveaway">Set campaign values</Link>
            </>
          )}
        </Notice>
      )}
      {confirming && !activePreview && !draft.pending && (
        <Notice>
          There is no reviewed change to confirm.{" "}
          <Link href={"/admin/leaderboards/finalize" + suffix}>
            Back to finalization checks
          </Link>
        </Notice>
      )}
      {(() => {
        const activeMode: WorkspaceMode = isArchived
          ? "results"
          : confirmView
            ? "finalize"
            : mode;
        const activeStep: WizardStepId = confirmView ? "confirm" : step;
        const justSaved =
          !activePreview &&
          !!activeSavedId &&
          /^Snapshot \d+ saved\./.test(activeDraftMessage);
        const serverChecks =
          result.data?.projection?.checks.filter(
            (c) => c.name !== "phone_census",
          ) ?? [];
        const reviewsBlocked = serverChecks.some(
          (c) => c.outcome === "unresolved",
        );
        const phoneCheck = result.data?.projection?.checks.find(
          (c) => c.name === "phone_census",
        );
        const phoneBlocked =
          !phoneCheck ||
          phoneCheck.outcome !== "resolved" ||
          phoneCheck.checked === null;
        const hasResults = !!(
          campaign?.latestSnapshotId ||
          activeSavedId ||
          result.data?.projection?.latestStoredResultId ||
          activeReconciliationId
        );
        const canShowWorkspace = !!(campaign || (ready && result.data?.projection));
        if (!canShowWorkspace) return null;
        return (
          <>
            <div
              role="tablist"
              aria-label="Finalize leaderboard views"
              className="wr-workspace-tabs"
              onKeyDown={handleTabListKeyDown}
            >
              {!isArchived && (
                <button
                  type="button"
                  role="tab"
                  id="tab-mode-finalize"
                  aria-selected={activeMode === "finalize"}
                  aria-controls="panel-mode-finalize"
                  tabIndex={activeMode === "finalize" ? 0 : -1}
                  className="wr-workspace-tab"
                  onClick={() => setMode("finalize")}
                >
                  <span>Finalize campaign</span>
                </button>
              )}
              <button
                type="button"
                role="tab"
                id="tab-mode-results"
                aria-selected={activeMode === "results"}
                aria-controls="panel-mode-results"
                tabIndex={activeMode === "results" ? 0 : -1}
                className="wr-workspace-tab"
                onClick={() => {
                  if (!confirmView) setMode("results");
                }}
                disabled={confirmView}
              >
                <span>Certified winners &amp; audit trail</span>
                <StatusPill small tone={hasResults ? "synced" : "neutral"}>
                  {hasResults ? "Available" : "None yet"}
                </StatusPill>
              </button>
            </div>
            {activeMode === "finalize" && (
              <div
                role="tabpanel"
                id="panel-mode-finalize"
                aria-labelledby="tab-mode-finalize"
                className="wr-wizard-space"
              >
                {!confirmView && ready && (
                  <Notice tone={ready.canPrepare ? "info" : "warning"}>
                    {ready.canPrepare
                      ? "The server allows preparation. Review the current evidence and enter a reason before preparing a frozen preview."
                      : "Finalization blocked. Resolve the reported readiness blockers before preparing a result."}
                  </Notice>
                )}
                {confirmView && activePreview && (
                  <Notice>
                    Snapshot preview · not saved. Preparation recorded
                    reconciliation; confirmation saves the frozen result.
                    Preparation outcomes are historical and bound to this
                    preview.
                  </Notice>
                )}
                {ready && result.data?.projection && (
                  <WizardStepper
                    projection={result.data.projection}
                    canPrepare={ready.canPrepare}
                    confirmView={confirmView}
                    hasPreview={!!activePreview}
                    hasSavedSnapshot={!!campaign?.latestSnapshotId}
                    justSaved={justSaved}
                    activeStep={activeStep}
                    onSelectStep={(next) => {
                      if (confirmView) return;
                      if (next === "confirm" && activePreview) {
                        router.push("/admin/leaderboards/finalize/confirm" + suffix);
                        return;
                      }
                      setStep(next);
                    }}
                  />
                )}
                {activeStep === "reviews" &&
                  ready &&
                  result.data?.projection && (
                    <div
                      role="tabpanel"
                      id="panel-step-reviews"
                      aria-labelledby="tab-step-reviews"
                      className="wr-wizard-step-panel"
                    >
                      <ReadinessSheet
                        ready={ready}
                        session={session}
                        projection={result.data.projection}
                        stage="reviews"
                      />
                      <div className="wr-wizard-step-nav">
                        <span className="wr-help">
                          Step 1 of 4 · Timing &amp; server reviews
                        </span>
                        <Button
                          variant="primary"
                          onClick={() => setStep("phones")}
                        >
                          Next: Phone census &amp; checks
                        </Button>
                      </div>
                    </div>
                  )}
                {activeStep === "phones" &&
                  ready &&
                  result.data?.projection && (
                    <div
                      role="tabpanel"
                      id="panel-step-phones"
                      aria-labelledby="tab-step-phones"
                      className="wr-wizard-step-panel"
                    >
                      <ReadinessSheet
                        ready={ready}
                        session={session}
                        projection={result.data.projection}
                        stage="phones"
                      />
                      <div className="wr-wizard-step-nav">
                        <Button
                          variant="secondary"
                          onClick={() => setStep("reviews")}
                        >
                          Back: Timing &amp; server reviews
                        </Button>
                        <Button
                          variant="primary"
                          onClick={() => setStep("prepare")}
                        >
                          {campaign?.latestSnapshotId
                            ? "Next: Prepare revision"
                            : "Next: Prepare preview"}
                        </Button>
                      </div>
                    </div>
                  )}
                {activeStep === "prepare" && campaign && (
                  <div
                    role="tabpanel"
                    id="panel-step-prepare"
                    aria-labelledby="tab-step-prepare"
                    className="wr-wizard-step-panel"
                  >
                    {ready && !ready.canPrepare && !activePreview && (
                      <Notice tone="warning">
                        Preparation unlocks after Steps 1 and 2 clear all
                        blockers.{" "}
                        {reviewsBlocked && (
                          <Button
                            variant="link"
                            onClick={() => setStep("reviews")}
                          >
                            Review Step 1: Timing &amp; server reviews
                          </Button>
                        )}
                        {reviewsBlocked && phoneBlocked && " · "}
                        {phoneBlocked && (
                          <Button
                            variant="link"
                            onClick={() => setStep("phones")}
                          >
                            Review Step 2: Phone census &amp; checks
                          </Button>
                        )}
                      </Notice>
                    )}
                    {activeDraftStopped && !draft.pending && (
                      <Sheet title="Refresh checks required">
                        <p>
                          Check states changed before preparation finished.
                          Reload live checks before preparing another preview.
                        </p>
                        <Button variant="secondary" onClick={fresh}>
                          Refresh checks and review again
                        </Button>
                      </Sheet>
                    )}
                    {!activePreview && ready && !activeDraftStopped && (
                      <Sheet
                        title={
                          campaign.latestSnapshotId
                            ? "Prepare audited revision"
                            : "Prepare snapshot preview"
                        }
                        badge={
                          <StatusPill
                            small
                            tone={ready.canPrepare ? "synced" : "neutral"}
                          >
                            {ready.canPrepare
                              ? "Step 3 · Ready"
                              : "Step 3 · Locked"}
                          </StatusPill>
                        }
                      >
                        <p>
                          Preparation records reconciliation and loads the
                          provisional live ranking for review. It does not save a
                          final snapshot or change any purchase. A reason alone
                          cannot certify unresolved work.
                        </p>
                        {allowed ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void prepare();
                            }}
                          >
                            <Reason
                              label={
                                campaign.latestSnapshotId
                                  ? "Revision reason"
                                  : "Reconciliation reason"
                              }
                              value={draft.reason}
                              onChange={(reason) =>
                                update({ ...draft, reason })
                              }
                              disabled={locked}
                            />
                            {!ready.canPrepare && (
                              <p className="wr-help">
                                Resolve blockers in Steps 1 and 2 to unlock
                                preview preparation.
                              </p>
                            )}
                            <Button
                              type="submit"
                              loading={busy}
                              disabled={
                                locked ||
                                !ready.canPrepare ||
                                !draft.reason.trim()
                              }
                            >
                              {campaign.latestSnapshotId
                                ? "Prepare detailed revision"
                                : "Prepare snapshot preview"}
                            </Button>
                          </form>
                        ) : (
                          <p>
                            Your current permissions do not allow{" "}
                            {campaign.latestSnapshotId
                              ? "giveaway revisions"
                              : "giveaway finalization"}
                            . These permissions are granted separately.
                          </p>
                        )}
                      </Sheet>
                    )}
                    {activePreview && (
                      <>
                        <Sheet
                          title="Prepared preview summary"
                          badge={
                            <StatusPill small tone="held">
                              Preview · not saved
                            </StatusPill>
                          }
                        >
                          <GiveawayReadState {...previewRead} />
                          <SnapshotKpis
                            totals={activePreview.totals}
                            customers={activePreview.customers}
                          />
                          <p className="wr-sub">
                            <b>
                              {activePreview.kind === "revision"
                                ? "Revision reason"
                                : "Reconciliation reason"}
                              :
                            </b>{" "}
                            {activePreview.reason}
                          </p>
                        </Sheet>
                        <Sheet
                          title="Provisional live ranking"
                          badge={
                            <StatusPill small tone="held">
                              Preview · not saved
                            </StatusPill>
                          }
                        >
                          <div className="wr-winners-toolbar">
                            <p className="wr-help">
                              Inspect the full candidate customer rankings below,
                              then click Accept ranking to advance to Step 4.
                            </p>
                            <CategoryField
                              value={category}
                              onChange={(value) => {
                                const q = new URLSearchParams({
                                  ...(urlCampaignId
                                    ? { campaignId: urlCampaignId }
                                    : {}),
                                  ...(value ? { category: value } : {}),
                                }).toString();
                                router.push(
                                  `/admin/leaderboards/finalize${q ? `?${q}` : ""}`,
                                );
                              }}
                            />
                          </div>
                          <FrozenRanking
                            key={activePreview.id + category}
                            campaignId={activePreview.campaignId}
                            collection="previews"
                            id={activePreview.id}
                            category={category}
                            featured
                          />
                        </Sheet>
                      </>
                    )}
                    <div className="wr-wizard-step-nav">
                      <div className="wr-row wr-giveaway-actions">
                        <Button
                          variant="secondary"
                          disabled={locked}
                          onClick={() => setStep("phones")}
                        >
                          Back: Phone census &amp; checks
                        </Button>
                        {activePreview && (
                          <Button
                            variant="ghost"
                            disabled={locked}
                            onClick={() => {
                              setAcceptedPreviewId(null);
                              update({
                                ...draft,
                                preview: null,
                                error: "",
                                message: "",
                                stopped: false,
                              });
                            }}
                          >
                            Discard &amp; re-prepare
                          </Button>
                        )}
                      </div>
                      {activePreview && (
                        <Button
                          variant="primary"
                          disabled={locked}
                          onClick={() => {
                            setStep("confirm");
                            router.push(
                              "/admin/leaderboards/finalize/confirm" + suffix,
                            );
                          }}
                        >
                          Accept ranking
                        </Button>
                      )}
                    </div>
                  </div>
                )}
                {activeStep === "confirm" && (
                  <div
                    role="tabpanel"
                    id="panel-step-confirm"
                    aria-labelledby="tab-step-confirm"
                    className="wr-wizard-step-panel"
                  >
                    {confirmView && activePreview ? (
                      <>
                        <Sheet
                          title="Review & confirm summary"
                          badge={
                            <StatusPill
                              small
                              tone={dataAccepted ? "synced" : "held"}
                            >
                              {dataAccepted
                                ? "Accepted · ready to publish"
                                : "Awaiting acceptance"}
                            </StatusPill>
                          }
                        >
                          <ol
                            className="wr-process-summary"
                            aria-label="Finalization workflow review"
                          >
                            <li>
                              <span className="wr-process-step-name">
                                1. Timing &amp; server reviews
                              </span>
                              <StatusPill small tone="synced">
                                Cleared
                              </StatusPill>
                            </li>
                            <li>
                              <span className="wr-process-step-name">
                                2. Phone census &amp; checks
                              </span>
                              <StatusPill small tone="synced">
                                Verified
                              </StatusPill>
                            </li>
                            <li>
                              <span className="wr-process-step-name">
                                3. Preview ranking
                              </span>
                              <StatusPill small tone="synced">
                                Accepted
                              </StatusPill>
                            </li>
                          </ol>
                          <GiveawayReadState {...previewRead} />
                          <p>
                            This permanently publishes a dated immutable
                            snapshot of the ranking below. Later accepted
                            changes require a new audited revision; earlier
                            snapshots are never overwritten.
                          </p>
                          <SnapshotKpis
                            totals={activePreview.totals}
                            customers={activePreview.customers}
                          />
                          <KeyValueList
                            items={[
                              {
                                label:
                                  activePreview.kind === "revision"
                                    ? "Revision reason"
                                    : "Reconciliation reason",
                                value: activePreview.reason,
                              },
                              {
                                label: "Prepared by",
                                value: `${activePreview.createdBy.name} / ${activePreview.createdBy.code}`,
                              },
                              {
                                label: "Prepared at",
                                value: adminTime(activePreview.preparedAt),
                              },
                              {
                                label: "Preview expires",
                                value: activePreview.expiresAt,
                              },
                              {
                                label: "Preview ID",
                                value: activePreview.id,
                                mono: true,
                              },
                            ]}
                          />
                          {!canConfirm &&
                            !draft.pending &&
                            !result.busy &&
                            !previewRead.busy && (
                              <Notice tone="warning">
                                This preview cannot currently be confirmed.
                                Refresh the checks and prepare a new preview if
                                the review is stale, expired, consumed or
                                belongs to another admin.
                              </Notice>
                            )}
                          <div className="wr-confirm-gate">
                            <div className="wr-confirm-gate-head">
                              <p className="wr-help">
                                {dataAccepted
                                  ? "Data accepted. Click Publish data to permanently save this immutable snapshot."
                                  : "Review the process summary and winner ranking below, then click Accept data to unlock publishing."}
                              </p>
                              {dataAccepted && (
                                <StatusPill small tone="synced">
                                  Data accepted
                                </StatusPill>
                              )}
                            </div>
                            <div className="wr-row wr-giveaway-actions">
                              <Button
                                variant={dataAccepted ? "secondary" : "primary"}
                                aria-pressed={dataAccepted}
                                disabled={
                                  locked || !canConfirm || activeDraftStopped
                                }
                                onClick={() =>
                                  setAcceptedPreviewId(
                                    dataAccepted ? null : activePreview.id,
                                  )
                                }
                              >
                                Accept data
                              </Button>
                              <Button
                                variant="primary"
                                loading={busy}
                                disabled={
                                  locked ||
                                  !canConfirm ||
                                  !dataAccepted ||
                                  activeDraftStopped
                                }
                                onClick={() => void confirm()}
                              >
                                Publish data
                              </Button>
                              <Button
                                variant="secondary"
                                disabled={locked}
                                onClick={() => {
                                  setStep("prepare");
                                  router.push(
                                    "/admin/leaderboards/finalize" + suffix,
                                  );
                                }}
                              >
                                Back to ranking
                              </Button>
                              <Button
                                variant="ghost"
                                disabled={locked}
                                onClick={() => {
                                  setAcceptedPreviewId(null);
                                  update({
                                    ...draft,
                                    preview: null,
                                    error: "",
                                    message: "",
                                    stopped: false,
                                  });
                                  setMode("finalize");
                                  setStep("reviews");
                                  router.push(
                                    "/admin/leaderboards/finalize" + suffix,
                                  );
                                }}
                              >
                                Keep reviewing
                              </Button>
                            </div>
                          </div>
                        </Sheet>
                        <Sheet title="Preview winner ranking">
                          <div className="wr-winners-toolbar">
                            <p className="wr-help">
                              Live ranking locked into this prepared preview.
                            </p>
                            <CategoryField
                              value={category}
                              onChange={(value) => {
                                const q = new URLSearchParams({
                                  ...(urlCampaignId
                                    ? { campaignId: urlCampaignId }
                                    : {}),
                                  ...(value ? { category: value } : {}),
                                }).toString();
                                router.push(
                                  `/admin/leaderboards/finalize/confirm${q ? `?${q}` : ""}`,
                                );
                              }}
                            />
                          </div>
                          <FrozenRanking
                            key={activePreview.id + category}
                            campaignId={activePreview.campaignId}
                            collection="previews"
                            id={activePreview.id}
                            category={category}
                            featured
                          />
                        </Sheet>
                        <section
                          className="wr-audit-trail"
                          aria-label="Preparation audit details"
                        >
                          <div className="wr-audit-trail-head">
                            <div>
                              <h3>Preparation audit details</h3>
                              <p className="wr-help">
                                Inspect live vs. prepared checklist outcomes,
                                exclusions, and frozen lineage before saving.
                              </p>
                            </div>
                          </div>
                          <div
                            role="tablist"
                            aria-label="Preview audit details"
                            className="wr-subtabs"
                            onKeyDown={handleTabListKeyDown}
                          >
                            <button
                              type="button"
                              role="tab"
                              id="tab-confirm-checks"
                              aria-selected={confirmAuditTab === "checks"}
                              aria-controls="panel-confirm-checks"
                              tabIndex={confirmAuditTab === "checks" ? 0 : -1}
                              className="wr-subtab"
                              onClick={() => setConfirmAuditTab("checks")}
                            >
                              Live checks vs. prepared
                            </button>
                            <button
                              type="button"
                              role="tab"
                              id="tab-confirm-changes"
                              aria-selected={confirmAuditTab === "changes"}
                              aria-controls="panel-confirm-changes"
                              tabIndex={confirmAuditTab === "changes" ? 0 : -1}
                              className="wr-subtab"
                              onClick={() => setConfirmAuditTab("changes")}
                            >
                              Exclusions &amp; ranking changes
                            </button>
                            <button
                              type="button"
                              role="tab"
                              id="tab-confirm-evidence"
                              aria-selected={confirmAuditTab === "evidence"}
                              aria-controls="panel-confirm-evidence"
                              tabIndex={
                                confirmAuditTab === "evidence" ? 0 : -1
                              }
                              className="wr-subtab"
                              onClick={() => setConfirmAuditTab("evidence")}
                            >
                              Frozen timing &amp; evidence
                            </button>
                          </div>
                          {confirmAuditTab === "checks" && (
                            <div
                              role="tabpanel"
                              id="panel-confirm-checks"
                              aria-labelledby="tab-confirm-checks"
                              className="wr-two-col wr-audit-trail-panel"
                            >
                              {ready && result.data?.projection && (
                                <ReadinessSheet
                                  ready={ready}
                                  session={session}
                                  projection={result.data.projection}
                                  stage="all"
                                />
                              )}
                              {session.permissions?.includes("sales") && (
                                <StoredChecks
                                  campaignId={activePreview.campaignId}
                                  id={activePreview.reconciliationId}
                                />
                              )}
                            </div>
                          )}
                          {confirmAuditTab === "changes" && (
                            <div
                              role="tabpanel"
                              id="panel-confirm-changes"
                              aria-labelledby="tab-confirm-changes"
                              className="wr-audit-trail-panel"
                            >
                              <ExcludedValues
                                exclusions={activePreview.exclusions}
                              />
                              <CustomerChanges
                                key={activePreview.id}
                                campaignId={activePreview.campaignId}
                                collection="previews"
                                id={activePreview.id}
                              />
                              {session.permissions?.includes("sales") && (
                                <PurchaseChanges
                                  key={activePreview.id}
                                  campaignId={activePreview.campaignId}
                                  collection="previews"
                                  id={activePreview.id}
                                  audit={
                                    !!session.permissions?.includes("audit")
                                  }
                                />
                              )}
                            </div>
                          )}
                          {confirmAuditTab === "evidence" && (
                            <div
                              role="tabpanel"
                              id="panel-confirm-evidence"
                              aria-labelledby="tab-confirm-evidence"
                              className="wr-audit-trail-panel"
                            >
                              <Sheet title="Frozen campaign timing and evidence">
                                <TimingFacts timing={activePreview.timing} />
                                <EvidenceFacts value={activePreview} />
                              </Sheet>
                            </div>
                          )}
                        </section>
                      </>
                    ) : activePreview ? (
                      <Sheet title="Prepared preview">
                        <p>
                          A frozen preview is ready in this signed-in session.
                          Open Step 4 to review the summary, accept data, and
                          publish the immutable snapshot.
                        </p>
                        <div className="wr-row wr-giveaway-actions">
                          <Link
                            className="wr-btn wr-btn-primary"
                            href={
                              "/admin/leaderboards/finalize/confirm" + suffix
                            }
                          >
                            Open Confirm &amp; save
                          </Link>
                          <Button
                            variant="secondary"
                            onClick={() => setStep("prepare")}
                          >
                            Back to Step 3
                          </Button>
                        </div>
                      </Sheet>
                    ) : (
                      <Sheet title="Confirm and save snapshot">
                        <p>
                          No snapshot preview has been prepared yet. Complete
                          Steps 1–3 to prepare and accept a ranking before
                          confirming.
                        </p>
                        <div className="wr-wizard-step-nav">
                          <Button
                            variant="secondary"
                            onClick={() => setStep("prepare")}
                          >
                            Go to Step 3: Prepare preview
                          </Button>
                        </div>
                      </Sheet>
                    )}
                  </div>
                )}
              </div>
            )}
            {activeMode === "results" && campaign && (
              <div
                role="tabpanel"
                id="panel-mode-results"
                aria-labelledby="tab-mode-results"
                className="wr-wizard-space"
              >
                <CertifiedResultsWorkspace
                  campaign={campaign}
                  session={session}
                  selectedId={activeSavedId}
                  onSelect={(id) =>
                    update({
                      ...draft,
                      savedId: id,
                      savedCampaignId: campaign.id,
                      draftCampaignId: campaign.id,
                    })
                  }
                  onGoFinalize={() => {
                    if (isArchived) return;
                    setMode("finalize");
                    setStep("reviews");
                  }}
                />
              </div>
            )}
          </>
        );
      })()}
      <div className="wr-row wr-giveaway-actions wr-giveaway-utility">
        <Button
          variant="secondary"
          disabled={locked}
          onClick={() => {
            result.reload();
            previewRead.reload();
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
function History({
  campaign,
  selectedId,
  onSelect,
}: {
  campaign: Campaign;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const api = useGiveawayApi(),
    pages = usePageCursor();
  const load = useCallback(
    () => api.snapshots(campaign.id, pages.cursor),
    [api, campaign.id, pages.cursor],
  );
  const result = useGiveawayRead(
    `history:${campaign.id}:${campaign.latestSnapshotId}:${pages.cursor}`,
    load,
  );
  const selected = selectedId ?? campaign.latestSnapshotId;
  return (
    <Sheet title="Snapshot and revision history">
      <GiveawayReadState
        {...result}
        reload={() => {
          pages.reset();
          result.reload();
        }}
      />
      {result.data && (
        <>
          {!result.data.items.length && (
            <p className="wr-help">
              No final snapshot saved. Current figures are not yet certified.
            </p>
          )}
          {result.data.items.length > 0 && (
            <SelectField
              label="Saved snapshot"
              value={selected ?? ""}
              onChange={onSelect}
            >
              <option value="" disabled>
                Select a saved snapshot
              </option>
              {selected &&
                !result.data.items.some((s) => s.id === selected) && (
                  <option value={selected}>
                    Selected snapshot · {selected}
                  </option>
                )}
              {result.data.items.map((s) => (
                <option value={s.id} key={s.id}>
                  Revision {s.number} · {adminTime(s.finalizedAt)}
                </option>
              ))}
            </SelectField>
          )}
          <div className="wr-history-list">
            {result.data.items.map((s) => (
              <article
                className="wr-history-card"
                data-selected={s.id === selected ? "true" : "false"}
                key={s.id}
              >
                <div className="wr-history-card-head">
                  <Button variant="link" onClick={() => onSelect(s.id)}>
                    Revision {s.number}
                  </Button>
                  <span className="wr-sub">{adminTime(s.finalizedAt)}</span>
                </div>
                <p className="wr-history-meta">
                  {s.actor.name} /{" "}
                  <span className="wr-mono">{s.actor.code}</span> ·{" "}
                  {s.previousSnapshotId
                    ? `Revises ${s.previousSnapshotId}; original retained.`
                    : "Initial snapshot."}
                </p>
                <p className="wr-history-reason">Reason: {s.reason}</p>
              </article>
            ))}
          </div>
          <Pager
            previous={pages.previous}
            next={!!result.data.nextCursor}
            busy={result.busy}
            onPrevious={pages.back}
            onNext={() => pages.next(result.data!.nextCursor)}
          />
        </>
      )}
      <p className="wr-help">
        Each revision keeps the earlier snapshot selectable. Nothing here
        assigns or sends prizes.
      </p>
    </Sheet>
  );
}
function CertifiedResultsWorkspace({
  campaign,
  session,
  selectedId,
  onSelect,
  onGoFinalize,
}: {
  campaign: Campaign;
  session: AdminSession;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onGoFinalize: () => void;
}) {
  const activeSnapshotId = selectedId ?? campaign.latestSnapshotId;
  const api = useGiveawayApi(),
    search = useSearchParams(),
    router = useRouter();
  const loadSnapshot = useCallback(
    async () =>
      activeSnapshotId ? api.snapshot(campaign.id, activeSnapshotId) : null,
    [api, campaign.id, activeSnapshotId],
  );
  const snapshotResult = useGiveawayRead(
    `snapshot:${activeSnapshotId ?? "none"}`,
    loadSnapshot,
  );
  const snapshot = snapshotResult.data;
  const c = categorySchema.safeParse(search.get("category")),
    category = c.success ? c.data : undefined;
  const auditHref = `/admin/leaderboards/finalize/audit?${new URLSearchParams({
    ...(campaign.archivedAt ? { campaignId: campaign.id } : {}),
    ...(activeSnapshotId ? { snapshotId: activeSnapshotId } : {}),
  }).toString()}`;
  const canStartNewCampaign =
    !campaign.archivedAt &&
    !!campaign.latestSnapshotId &&
    !!session.role?.isOwner &&
    !!session.permissions?.includes("settings");

  return (
    <div className="wr-giveaway-saved">
      {activeSnapshotId ? (
        <>
          <Sheet
            title="Rankings snapshot"
            badge={
              snapshot ? (
                <StatusPill small tone="synced">
                  Revision {snapshot.number}
                </StatusPill>
              ) : undefined
            }
          >
            <GiveawayReadState {...snapshotResult} />
            {snapshot && (
              <>
                <p className="wr-sub">
                  Finalized {adminTime(snapshot.finalizedAt)} ·{" "}
                  {snapshot.actor.name} /{" "}
                  <span className="wr-mono">{snapshot.actor.code}</span>
                </p>
                <SnapshotKpis
                  totals={snapshot.totals}
                  customers={snapshot.customers}
                />
                <Notice>
                  Viewing saved revision {snapshot.number}. Saved snapshots do
                  not change when later corrections occur.
                </Notice>
              </>
            )}
          </Sheet>

          <Sheet
            title="Certified winners"
            badge={
              snapshot ? (
                <StatusPill small tone="synced">
                  Revision {snapshot.number}
                </StatusPill>
              ) : undefined
            }
          >
            <GiveawayReadState {...snapshotResult} />
            {snapshot && (
              <>
                <div className="wr-winners-toolbar">
                  <p className="wr-help">
                    Customer rankings certified for revision {snapshot.number}.
                  </p>
                  <div className="wr-row">
                    <CategoryField
                      value={category}
                      onChange={(value) =>
                        router.push(
                          "/admin/leaderboards/finalize?" +
                            new URLSearchParams({
                              campaignId: campaign.id,
                              tab: "results",
                              ...(value ? { category: value } : {}),
                            }).toString(),
                        )
                      }
                    />
                    {canStartNewCampaign && (
                      <Link
                        className="wr-btn wr-btn-primary"
                        href="/admin/settings/giveaway?mode=new"
                      >
                        Start new campaign
                      </Link>
                    )}
                  </div>
                </div>
                <FrozenRanking
                  key={activeSnapshotId + category}
                  campaignId={campaign.id}
                  collection="snapshots"
                  id={activeSnapshotId}
                  category={category}
                  featured
                />
              </>
            )}
          </Sheet>
        </>
      ) : (
        <Sheet title="Rankings snapshot">
          <p>
            No final snapshot has been published yet. Complete Steps 1–4 under{" "}
            <b>Finalize campaign</b> to accept and publish the certified
            winners.
          </p>
          <div className="wr-row wr-giveaway-actions">
            <Button variant="secondary" onClick={onGoFinalize}>
              Go to Finalize campaign
            </Button>
          </div>
        </Sheet>
      )}

      <History
        key={campaign.id + ":" + campaign.latestSnapshotId}
        campaign={campaign}
        selectedId={selectedId}
        onSelect={onSelect}
      />

      <Sheet title="Immutable audit trail">
        <div className="wr-audit-callout">
          <div className="wr-audit-callout-body">
            <span className="wr-audit-callout-icon" aria-hidden="true">
              <ShieldCheck size={20} strokeWidth={2} />
            </span>
            <div>
              <h3>Compliance evidence &amp; source lineage</h3>
              <p className="wr-help">
                Inspect revision reasons, historical reconciliation receipts,
                exclusions, customer ranking diffs, and snapshot source
                purchases on the dedicated audit page.
              </p>
            </div>
          </div>
          <Link className="wr-btn wr-btn-secondary" href={auditHref}>
            Open immutable audit trail
          </Link>
        </div>
      </Sheet>
    </div>
  );
}
