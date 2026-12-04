import { ZodError } from "zod";
import { isSupportedIanaTimezone } from "../../../shared/contracts/timezone";
import { m4SettingsAuditSchema } from "../../../shared/contracts/audit";
import { createHash } from "node:crypto";
import type pg from "pg";
import {
  settingsSchema,
  timingSchema,
  reviewedSettingsSchema,
  settingsChangeSchema,
  settingsHistorySchema,
  retentionReviewSchema,
  retentionConfirmSchema,
  timingReviewSchema,
  timingConfirmSchema,
  type Settings,
  type SettingsSection,
} from "../../../shared/contracts/settings";
import {
  requireAdminSession,
  requirePermission,
  securityLock,
} from "../../lib/authz";
import { newId } from "../../lib/ids";
import { transaction, receipt } from "../admin-access/repo";
import type { AdminConfig } from "../admin-access/config";
import { AuthError } from "../auth/errors";
import { auditActor } from "../audit/write";
import { writeSettingsAudit } from "../audit/write-settings";
import { requireTimingPolicy, recordedTimingPolicy } from "./policy";
import { decodeCursor, encodeCursor } from "../sales/cursor";
import { timingHistoryCte } from "./timing-history";
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => [k, canonical(v)]),
        )
      : value;
const hash = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(v)))
    .digest("hex");
async function authority(
  db: pg.PoolClient,
  token: string | undefined,
  write = false,
) {
  if (write) await securityLock(db);
  else await db.query("SELECT id FROM security_state WHERE id=true FOR SHARE");
  const actor = await requireAdminSession(db, token);
  requirePermission(actor, "settings");
  const stations = (
    await db.query("SELECT * FROM station ORDER BY id LIMIT 2 FOR SHARE")
  ).rows;
  if (stations.length !== 1)
    throw new AuthError("temporarily_unavailable", 503);
  return { actor, station: stations[0]! };
}
async function loadCampaignPin(
  db: pg.PoolClient,
  station: { id: string; timezone: string },
  c: {
    id: string;
    name: string;
    version: number;
    current_timing_version_id: string | null;
    latest_snapshot_id: string | null;
    reconciliation_required: boolean;
    reconciled_data_version: string | null;
    archived_text?: string | null;
  },
  dataVersion: string,
  checkComplete: boolean,
) {
  const pin = c.current_timing_version_id
    ? (
        await db.query(
          `SELECT *,to_char(launch_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') launch_text,
    to_char(purchase_start AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') start_text,
    to_char(purchase_cutoff AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') cutoff_text,
    to_char(upload_deadline AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') deadline_text
    FROM settings_version WHERE id=$1 AND station_id=$2 AND campaign_id=$3`,
          [c.current_timing_version_id, station.id, c.id],
        )
      ).rows[0]
    : null;
  if (c.current_timing_version_id && !pin)
    throw new AuthError("temporarily_unavailable", 503);
  if (
    !pin &&
    (
      await db.query(
        "SELECT 1 FROM settings_version WHERE station_id=$1 AND campaign_id=$2 AND section IS DISTINCT FROM 'retention' LIMIT 1",
        [station.id, c.id],
      )
    ).rowCount
  )
    throw new AuthError("temporarily_unavailable", 503);
  if (pin && checkComplete) {
    const history = (
      await db.query(
        `${timingHistoryCte} SELECT bool_and(timing_history_complete) AS complete FROM timing_history`,
        [station.id],
      )
    ).rows[0];
    if (
      pin.section === "retention" ||
      (pin.purchase_start === null && history?.complete !== true)
    )
      throw new AuthError("temporarily_unavailable", 503);
  }
  const timing = timingSchema.parse({
    launchAt: pin?.launch_text ?? null,
    purchaseStart: pin?.start_text ?? null,
    purchaseCutoff: pin?.cutoff_text ?? null,
    graceHours:
      pin?.grace_hours ??
      (pin?.upload_deadline && pin?.purchase_cutoff
        ? (pin.upload_deadline.getTime() - pin.purchase_cutoff.getTime()) /
          3600000
        : null),
    uploadDeadline: pin?.deadline_text ?? null,
    timezone: pin?.timezone ?? station.timezone,
    policyVersion: pin?.timing_policy_version ?? null,
  });
  return {
    campaign: {
      id: c.id,
      name: c.name,
      version: c.version,
      settingsVersionId: c.current_timing_version_id ?? null,
      timing,
      dataVersion,
      latestSnapshotId: c.latest_snapshot_id ?? null,
      reconciliationRequired: c.reconciliation_required,
      reconciledDataVersion: c.reconciled_data_version ?? null,
      archivedAt: c.archived_text ?? null,
    },
    timing,
  };
}
async function snapshot(
  db: pg.PoolClient,
  station: { id: string; name: string; timezone: string },
): Promise<Settings> {
  const state = (
    await db.query(
      "SELECT * FROM station_reporting_state WHERE station_id=$1 FOR SHARE",
      [station.id],
    )
  ).rows[0];
  const saved = state?.current_settings_version_id
    ? (
        await db.query(
          `SELECT *,to_char(purchase_start AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS purchase_start_text,to_char(purchase_cutoff AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS purchase_cutoff_text,to_char(upload_deadline AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS upload_deadline_text,COALESCE(grace_hours, CASE WHEN mod(extract(epoch FROM upload_deadline-purchase_cutoff),3600)=0 THEN (extract(epoch FROM upload_deadline-purchase_cutoff)/3600)::integer END) AS effective_grace_hours FROM settings_version WHERE id=$1 AND station_id=$2`,
          [state.current_settings_version_id, station.id],
        )
      ).rows[0]
    : null;
  // An untracked legacy settings row cannot silently become approved current state.
  if (state?.current_settings_version_id && !saved)
    throw new AuthError("temporarily_unavailable", 503);
  if (
    !state?.current_settings_version_id &&
    (
      await db.query(
        "SELECT 1 FROM settings_version WHERE station_id=$1 LIMIT 1",
        [station.id],
      )
    ).rowCount
  )
    throw new AuthError("temporarily_unavailable", 503);
  const products = (
    await db.query(
      `SELECT p.code AS product,(SELECT quantity_precision FROM product_price_version v WHERE v.product_id=p.id AND v.station_id=$1 ORDER BY v.effective_from DESC,v.id DESC LIMIT 1) AS "quantityPrecision" FROM product p ORDER BY p.code`,
      [station.id],
    )
  ).rows;
  const campaigns = (
    await db.query(
      `SELECT *,to_char(archived_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS archived_text FROM campaign WHERE station_id=$1 ORDER BY (archived_at IS NULL) DESC,created_at DESC,id DESC`,
      [station.id],
    )
  ).rows;
  const active = campaigns.filter((row) => row.archived_at === null);
  if (active.length > 1) throw new AuthError("temporarily_unavailable", 503);
  const c = active[0];
  const archivedRows = campaigns.filter((row) => row.archived_at !== null);
  const dataVersion = state?.data_version ?? "0";
  const current = c
    ? await loadCampaignPin(db, station, c, dataVersion, true)
    : null;
  const archivedCampaigns = await Promise.all(
    archivedRows.map(async (row) =>
      (await loadCampaignPin(db, station, row, dataVersion, false)).campaign,
    ),
  );
  const timingLocked = c
    ? (
        await db.query(
          `SELECT EXISTS(SELECT 1 FROM giveaway_snapshot WHERE campaign_id=$1) OR ($2::timestamptz IS NOT NULL AND clock_timestamp()>=$2::timestamptz) AS locked`,
          [c.id, current?.timing.purchaseStart ?? null],
        )
      ).rows[0].locked
    : false;
  return settingsSchema.parse({
    version: state?.settings_version ?? 1,
    settingsVersionId: saved?.id ?? null,
    timingPolicyVersion: await recordedTimingPolicy(db, station.id),
    timingLocked,
    campaign: current?.campaign ?? null,
    archivedCampaigns,
    retention: saved?.full_snapshot
      ? settingsSchema.shape.retention.parse(saved.full_snapshot.retention)
      : {
          days: saved?.retention_days ?? null,
          deletionEnabled: false,
          policyVersion: null,
          storedCopyPolicy: "unconfigured",
        },
    station: {
      id: station.id,
      name: station.name,
      timezone: station.timezone,
      moneyDecimals: 2,
      products,
    },
  });
}
/** Legacy giveaway snapshots predate explicit kind/target fields. Add only the
 * campaign identity retained on that same immutable settings version. */
async function changeProjection(
  db: pg.PoolClient,
  stationId: string,
  value: unknown,
) {
  const parsed = settingsChangeSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  if (
    value &&
    typeof value === "object" &&
    "section" in value &&
    value.section === "giveaway" &&
    "id" in value &&
    typeof value.id === "string"
  ) {
    const row = (
      await db.query(
        `SELECT v.campaign_id FROM settings_change c JOIN settings_version v ON v.id=c.settings_version_id AND v.station_id=c.station_id WHERE c.id=$1 AND c.station_id=$2`,
        [value.id, stationId],
      )
    ).rows[0];
    if (row?.campaign_id && !("kind" in value) && !("campaignId" in value)) {
      return settingsChangeSchema.parse({
        ...value,
        kind: "update",
        campaignId: row.campaign_id,
      });
    }
  }
  throw new AuthError("temporarily_unavailable", 503);
}
const now = async (db: pg.PoolClient) =>
  (
    await db.query<{ at: string }>(
      `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at`,
    )
  ).rows[0]!.at;
export async function readSettings(
  pool: pg.Pool,
  config: AdminConfig,
  token: string | undefined,
  action: "get" | "history",
  input: unknown = {},
) {
  const query =
    action === "history" ? settingsHistorySchema.parse(input) : null;
  return transaction(pool, async (db) => {
    const { station } = await authority(db, token);
    if (!query) return snapshot(db, station);
    const scope = JSON.stringify([
      "settings-history-v1",
      station.id,
      query.section ?? null,
    ]);
    const cursor = decodeCursor(config.secret, scope, query.cursor);
    let beforeVersion: number | null = null;
    if (cursor) {
      const r = (
        await db.query(
          "SELECT version FROM settings_change WHERE id=$1 AND station_id=$2 AND ($3::text IS NULL OR section=$3)",
          [cursor.id, station.id, query.section ?? null],
        )
      ).rows[0];
      if (!r) throw new AuthError("invalid_request", 400);
      beforeVersion = r.version;
    }
    const rows = (
      await db.query(
        "SELECT id,snapshot FROM settings_change WHERE station_id=$1 AND ($2::text IS NULL OR section=$2) AND ($3::integer IS NULL OR version<$3) ORDER BY version DESC LIMIT $4",
        [station.id, query.section ?? null, beforeVersion, query.limit + 1],
      )
    ).rows;
    const items = await Promise.all(
      rows
        .slice(0, query.limit)
        .map((r) => changeProjection(db, station.id, r.snapshot)),
    );
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? encodeCursor(config.secret, scope, last.appliedAt, last.id)
          : null,
    };
  });
}
function retentionReview(
  before: Settings,
  input: unknown,
  actorId: string,
  asOf: string,
) {
  const p = retentionReviewSchema.parse(input);
  if (p.expectedVersion !== before.version)
    throw new AuthError("version_conflict", 409);
  if (
    p.days !== null &&
    (!Number.isInteger(p.days) || p.days < 1 || p.days > 36500)
  )
    throw new AuthError("retention_invalid", 422);
  if (p.days === before.retention.days) throw new AuthError("no_change", 409);
  const proposal = { days: p.days, reason: p.reason };
  const after: Settings = {
    ...before,
    retention: {
      ...before.retention,
      days: p.days,
      policyVersion: null,
      deletionEnabled: false,
    },
  };
  const comparison = {
    section: "retention" as const,
    expectedVersion: p.expectedVersion,
    expectedCampaignVersion: null,
    before,
    after,
    proposal,
    policyVersions: {
      timing: before.timingPolicyVersion,
      retention: before.retention.policyVersion,
    },
  };
  return {
    ...comparison,
    reviewDigest: hash({ ...comparison, actorId }),
    asOf,
  };
}
type TimingInstants = {
  launchAt: string;
  purchaseStart: string;
  purchaseCutoff: string;
};
/** Validate before casting: unsupported input must not abort the receipt's
 * transaction, round a digit, or lose a BC/AD marker during UTC formatting. */
async function canonicalTimingInstants(
  db: pg.PoolClient,
  p: TimingInstants,
): Promise<TimingInstants | null> {
  if (
    [p.launchAt, p.purchaseStart, p.purchaseCutoff].some((value) =>
      /\.\d{7,}/.test(value),
    )
  )
    return null;
  const row = (
    await db.query<{
      launchAt: string | null;
      purchaseStart: string | null;
      purchaseCutoff: string | null;
    }>(
      `
    WITH parsed AS (
      SELECT CASE WHEN pg_catalog.pg_input_is_valid($1,'pg_catalog.timestamptz') THEN $1::timestamptz END AS launch,
        CASE WHEN pg_catalog.pg_input_is_valid($2,'pg_catalog.timestamptz') THEN $2::timestamptz END AS start,
        CASE WHEN pg_catalog.pg_input_is_valid($3,'pg_catalog.timestamptz') THEN $3::timestamptz END AS cutoff
    ) SELECT
      CASE WHEN EXTRACT(YEAR FROM launch AT TIME ZONE 'UTC') BETWEEN 1 AND 9999 THEN to_char(launch AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS "launchAt",
      CASE WHEN EXTRACT(YEAR FROM start AT TIME ZONE 'UTC') BETWEEN 1 AND 9999 THEN to_char(start AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS "purchaseStart",
      CASE WHEN EXTRACT(YEAR FROM cutoff AT TIME ZONE 'UTC') BETWEEN 1 AND 9999 THEN to_char(cutoff AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS "purchaseCutoff"
    FROM parsed`,
      [p.launchAt, p.purchaseStart, p.purchaseCutoff],
    )
  ).rows[0]!;
  if (
    row.launchAt === null ||
    row.purchaseStart === null ||
    row.purchaseCutoff === null
  )
    return null;
  return {
    launchAt: row.launchAt,
    purchaseStart: row.purchaseStart,
    purchaseCutoff: row.purchaseCutoff,
  };
}
async function normalizeTimingRequest<T extends TimingInstants>(
  db: pg.PoolClient,
  p: T,
): Promise<T> {
  const normalized = await canonicalTimingInstants(db, p);
  // An unsupported value has no successful canonical representation. Retain its
  // exact content so a changed retained operation key still conflicts first.
  return normalized ? { ...p, ...normalized } : p;
}
type TimingInput = ReturnType<typeof timingReviewSchema.parse>;
async function timingReview(
  db: pg.PoolClient,
  before: Settings,
  p: TimingInput,
  actorId: string,
  asOf: string,
) {
  if (
    p.kind === "create" &&
    before.campaign &&
    !before.campaign.latestSnapshotId
  )
    throw new AuthError("campaign_exists", 409);
  if (p.kind === "update" && p.campaignId !== before.campaign?.id)
    throw new AuthError("not_found", 404);
  if (
    p.expectedVersion !== before.version ||
    (p.kind === "update" &&
      p.expectedCampaignVersion !== before.campaign?.version)
  )
    throw new AuthError("version_conflict", 409);
  if (
    before.campaign?.settingsVersionId ||
    before.archivedCampaigns.length > 0
  ) {
    const history = (
      await db.query(
        `${timingHistoryCte} SELECT bool_and(timing_history_complete) AS complete FROM timing_history`,
        [before.station.id],
      )
    ).rows[0];
    if (history?.complete !== true)
      throw new AuthError("temporarily_unavailable", 503);
  }
  const policy = await requireTimingPolicy(db, before.station.id);
  if (
    !Number.isSafeInteger(p.graceHours) ||
    p.graceHours < 0 ||
    p.graceHours > 2147483647
  )
    throw new AuthError("timing_invalid", 422);
  if (!isSupportedIanaTimezone(p.timezone))
    throw new AuthError("timing_invalid", 422);
  const normalized = await canonicalTimingInstants(db, p);
  if (!normalized) throw new AuthError("timing_invalid", 422);
  let timing: ReturnType<typeof timingSchema.parse>;
  try {
    const row = (
      await db.query(
        `SELECT
      to_char($1::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "launchAt",
      to_char($2::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "purchaseStart",
      to_char($3::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "purchaseCutoff",
      to_char(($3::timestamptz+$4::integer*interval '1 hour') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "uploadDeadline",
      $1::timestamptz<=$2::timestamptz AND $2::timestamptz<$3::timestamptz AS valid`,
        [
          normalized.launchAt,
          normalized.purchaseStart,
          normalized.purchaseCutoff,
          p.graceHours,
        ],
      )
    ).rows[0];
    if (!row.valid) throw new AuthError("timing_invalid", 422);
    timing = timingSchema.parse({
      launchAt: row.launchAt,
      purchaseStart: row.purchaseStart,
      purchaseCutoff: row.purchaseCutoff,
      uploadDeadline: row.uploadDeadline,
      graceHours: p.graceHours,
      timezone: p.timezone,
      policyVersion: policy,
    });
  } catch (error) {
    if (error instanceof ZodError) throw new AuthError("timing_invalid", 422);
    throw error;
  }
  if (
    (p.kind === "update" && before.timingLocked) ||
    !(
      await db.query("SELECT clock_timestamp()<$1::timestamptz AS allowed", [
        timing.purchaseStart,
      ])
    ).rows[0].allowed
  )
    throw new AuthError("timing_locked", 409);
  if (
    p.kind === "create" &&
    (before.campaign !== null || before.archivedCampaigns.length > 0)
  ) {
    const priorOk = (
      await db.query<{ ok: boolean }>(
        `SELECT NOT EXISTS(
          SELECT 1 FROM campaign c
          LEFT JOIN settings_version v ON v.id=c.current_timing_version_id AND v.campaign_id=c.id AND v.station_id=c.station_id
          WHERE c.station_id=$1 AND (v.purchase_cutoff IS NULL OR $2::timestamptz<=v.purchase_cutoff OR $3::timestamptz<=v.purchase_cutoff)
        ) AS ok`,
        [before.station.id, timing.launchAt, timing.purchaseStart],
      )
    ).rows[0]!.ok;
    if (!priorOk) throw new AuthError("campaign_window_overlap", 422);
  }
  if (p.kind === "update" && hash(before.campaign!.timing) === hash(timing))
    throw new AuthError("no_change", 409);
  const nextNumber = before.archivedCampaigns.length + (before.campaign ? 2 : 1);
  const defaultName =
    nextNumber === 1
      ? `${before.station.name} campaign`
      : `${before.station.name} · Campaign ${nextNumber}`;
  const after = reviewedSettingsSchema.parse({
    ...before,
    campaign:
      p.kind === "update"
        ? { ...before.campaign!, timing }
        : {
            id: null,
            name: p.name ?? defaultName,
            version: 1,
            settingsVersionId: null,
            timing,
            dataVersion:
              (
                await db.query(
                  "SELECT data_version::text FROM station_reporting_state WHERE station_id=$1",
                  [before.station.id],
                )
              ).rows[0]?.data_version ?? "0",
            latestSnapshotId: null,
            reconciliationRequired: true,
            reconciledDataVersion: null,
            archivedAt: null,
          },
  });
  const proposal = {
    kind: p.kind,
    campaignId: p.campaignId,
    ...(p.kind === "create" && p.name !== undefined ? { name: p.name } : {}),
    launchAt: timing.launchAt,
    purchaseStart: timing.purchaseStart,
    purchaseCutoff: timing.purchaseCutoff,
    timezone: timing.timezone,
    graceHours: timing.graceHours,
    reason: p.reason,
  };
  const comparison = {
    section: "giveaway" as const,
    expectedVersion: p.expectedVersion,
    expectedCampaignVersion: p.expectedCampaignVersion,
    before,
    after,
    proposal,
    policyVersions: {
      timing: policy,
      retention: before.retention.policyVersion,
    },
  };
  return {
    ...comparison,
    reviewDigest: hash({ ...comparison, actorId }),
    asOf,
  };
}
async function commitTiming(
  db: pg.PoolClient,
  station: { id: string; name: string; timezone: string },
  actor: Awaited<ReturnType<typeof requireAdminSession>>,
  p: ReturnType<typeof timingConfirmSchema.parse>,
) {
  await db.query(
    "INSERT INTO station_reporting_state(station_id) VALUES($1) ON CONFLICT DO NOTHING",
    [station.id],
  );
  await db.query(
    "SELECT station_id FROM station_reporting_state WHERE station_id=$1 FOR UPDATE",
    [station.id],
  );
  await db.query(
    "SELECT id FROM campaign WHERE station_id=$1 ORDER BY id FOR UPDATE",
    [station.id],
  );
  const before = await snapshot(db, station);
  const review = await timingReview(
    db,
    before,
    p,
    actor.user_id,
    await now(db),
  );
  if (review.reviewDigest !== p.reviewDigest)
    throw new AuthError("review_stale", 409);
  if (
    before.version === 2147483647 ||
    before.campaign?.version === 2147483647
  )
    throw new AuthError("version_conflict", 409);
  const id = newId(),
    campaignId = p.kind === "create" ? newId() : before.campaign!.id,
    auditId = newId(),
    changeId = newId(),
    version = before.version + 1,
    campaignVersion = p.kind === "create" ? 1 : before.campaign!.version + 1;
  const timing = review.after.campaign!.timing;
  const actorSnapshot = await auditActor(db, actor.user_id);
  if (actorSnapshot.kind !== "admin")
    throw new AuthError("permission_denied", 403);
  // Final fresh clock after every lock and comparison, immediately before writes.
  const final = (
    await db.query(
      `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') at,
    clock_timestamp()<$1::timestamptz AND ($2::timestamptz IS NULL OR clock_timestamp()<$2::timestamptz)
    AND NOT EXISTS(SELECT 1 FROM giveaway_snapshot WHERE campaign_id=$3) allowed`,
      [
        timing.purchaseStart,
        p.kind === "update"
          ? (before.campaign?.timing.purchaseStart ?? null)
          : null,
        campaignId,
      ],
    )
  ).rows[0];
  if (!final.allowed) throw new AuthError("timing_locked", 409);
  const at = final.at;
  if (p.kind === "create" && before.campaign) {
    const archivedResult = await db.query(
      "UPDATE campaign SET archived_at=$2::timestamptz,version=version+1 WHERE id=$1 AND station_id=$3 AND archived_at IS NULL AND latest_snapshot_id IS NOT NULL",
      [before.campaign.id, at, station.id],
    );
    if (archivedResult.rowCount !== 1)
      throw new AuthError("version_conflict", 409);
  }
  if (p.kind === "create")
    await db.query(
      "INSERT INTO campaign(id,station_id,name,version,reconciliation_required,current_timing_version_id) VALUES($1,$2,$3,1,true,$4)",
      [campaignId, station.id, review.after.campaign!.name, id],
    );
  const archivedAfter =
    p.kind === "create" && before.campaign
      ? [
          {
            ...before.campaign,
            version: before.campaign.version + 1,
            archivedAt: at,
          },
          ...before.archivedCampaigns,
        ]
      : before.archivedCampaigns;
  const after = settingsSchema.parse({
    ...review.after,
    version,
    settingsVersionId: id,
    archivedCampaigns: archivedAfter,
    campaign: {
      ...review.after.campaign,
      id: campaignId,
      version: campaignVersion,
      settingsVersionId: id,
      dataVersion: (BigInt(review.after.campaign!.dataVersion) + 1n).toString(),
      reconciliationRequired: true,
      reconciledDataVersion: null,
      archivedAt: null,
    },
  });
  await db.query(
    `INSERT INTO settings_version(id,station_id,campaign_id,version,purchase_start,purchase_cutoff,upload_deadline,timezone,retention_days,effective_from,actor_id,reason,full_snapshot,previous_version_id,section,grace_hours,launch_at,timing_policy_version,retention_policy_version,stored_copy_policy,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,'giveaway',$15,$16,$17,$18,$19,$20)`,
    [
      id,
      station.id,
      campaignId,
      version,
      timing.purchaseStart,
      timing.purchaseCutoff,
      timing.uploadDeadline,
      timing.timezone,
      after.retention.days,
      at,
      actor.admin_id,
      p.reason,
      JSON.stringify(after),
      before.settingsVersionId,
      timing.graceHours,
      timing.launchAt,
      timing.policyVersion,
      after.retention.policyVersion,
      after.retention.storedCopyPolicy,
      p.operationId,
    ],
  );
  const preserveStationLaunch =
    before.archivedCampaigns.length > 0 ||
    (p.kind === "create" && before.campaign !== null);
  const result = await db.query(
    "UPDATE station_reporting_state SET settings_version=$2,current_settings_version_id=$3,launch_at=CASE WHEN $7 THEN COALESCE(launch_at,$6) ELSE $6 END WHERE station_id=$1 AND settings_version=$4 AND current_settings_version_id IS NOT DISTINCT FROM $5::uuid",
    [
      station.id,
      version,
      id,
      p.expectedVersion,
      before.settingsVersionId,
      timing.launchAt,
      preserveStationLaunch,
    ],
  );
  if (result.rowCount !== 1) throw new AuthError("version_conflict", 409);
  const campaignResult =
    p.kind === "create"
      ? { rowCount: 1 }
      : await db.query(
          "UPDATE campaign SET current_timing_version_id=$2,version=$3,reconciliation_required=true,reconciled_data_version=NULL WHERE id=$1 AND station_id=$4 AND version=$5",
          [
            campaignId,
            id,
            campaignVersion,
            station.id,
            p.expectedCampaignVersion,
          ],
        );
  if (campaignResult.rowCount !== 1)
    throw new AuthError("version_conflict", 409);
  const beforeTiming =
    p.kind === "create" ? null : (before.campaign?.timing ?? null);
  const change = settingsChangeSchema.parse({
    id: changeId,
    section: "giveaway",
    kind: p.kind,
    campaignId,
    version,
    previousVersionId: before.settingsVersionId,
    appliedAt: at,
    actor: {
      id: actor.admin_id,
      code: actorSnapshot.code,
      name: actorSnapshot.nameAtEvent,
    },
    reason: p.reason,
    before: beforeTiming,
    after: timing,
    auditEventId: auditId,
  });
  const fields = [
    {
      field: "campaignId",
      before: p.kind === "create" ? null : (before.campaign?.id ?? null),
      after: campaignId,
    },
    ...(p.kind === "create"
      ? [
          {
            field: "campaignName",
            before: null,
            after: review.after.campaign!.name,
          },
        ]
      : []),
    { field: "settingsVersionId", before: before.settingsVersionId, after: id },
    {
      field: "settingsVersion",
      before: String(before.version),
      after: String(version),
    },
    {
      field: "campaignVersion",
      before:
        p.kind === "create" || !before.campaign
          ? null
          : String(before.campaign.version),
      after: String(campaignVersion),
    },
    ...(
      [
        "launchAt",
        "purchaseStart",
        "purchaseCutoff",
        "graceHours",
        "uploadDeadline",
        "timezone",
        "policyVersion",
      ] as const
    ).map((field) => ({
      field: field === "policyVersion" ? "timingPolicyVersion" : field,
      before:
        beforeTiming?.[field] == null ? null : String(beforeTiming[field]),
      after: timing[field] == null ? null : String(timing[field]),
    })),
  ];
  await writeSettingsAudit(
    db,
    m4SettingsAuditSchema.parse({
      id: auditId,
      eventCode: `AUD-${auditId}`,
      schemaVersion: 2,
      stationId: station.id,
      occurredAt: at,
      area: "settings",
      action:
        p.kind === "create" ? "campaign_created" : "giveaway_timing_changed",
      actor: actorSnapshot,
      originatingSeller: null,
      target: {
        kind: p.kind === "create" ? "campaign" : "settings",
        id: p.kind === "create" ? campaignId : id,
        code: p.kind === "create" ? `CAMPAIGN-${campaignId}` : `SETTINGS-${id}`,
        subjectAtEvent: null,
      },
      operationId: p.operationId,
      correlationId: p.operationId,
      reason: p.reason,
      relatedEventIds: [],
      changes: fields,
    }),
  );
  await db.query(
    "INSERT INTO settings_change(id,station_id,settings_version_id,version,section,applied_at,snapshot,before_values,after_values,audit_event_id) VALUES($1,$2,$3,$4,'giveaway',$5,$6::jsonb,$7::jsonb,$8::jsonb,$9)",
    [
      changeId,
      station.id,
      id,
      version,
      at,
      JSON.stringify(change),
      JSON.stringify(change.before),
      JSON.stringify(change.after),
      auditId,
    ],
  );
  return change;
}

export async function reviewSettings(
  pool: pg.Pool,
  config: AdminConfig,
  token: string | undefined,
  section: SettingsSection,
  input: unknown,
) {
  void config;
  const parsed =
    section === "retention"
      ? retentionReviewSchema.parse(input)
      : timingReviewSchema.parse(input);
  return transaction(pool, async (db) => {
    const { actor, station } = await authority(db, token);
    if (section === "giveaway") {
      if (!actor.is_owner) throw new AuthError("owner_required", 403);
      return timingReview(
        db,
        await snapshot(db, station),
        timingReviewSchema.parse(parsed),
        actor.user_id,
        await now(db),
      );
    }
    return retentionReview(
      await snapshot(db, station),
      parsed,
      actor.user_id,
      await now(db),
    );
  });
}
export async function confirmSettings(
  pool: pg.Pool,
  config: AdminConfig,
  token: string | undefined,
  section: SettingsSection,
  input: unknown,
) {
  const parsed =
    section === "retention"
      ? retentionConfirmSchema.parse(input)
      : timingConfirmSchema.parse(input);
  return transaction(pool, async (db) => {
    const { actor, station } = await authority(db, token, true);
    if (section === "giveaway" && !actor.is_owner)
      throw new AuthError("owner_required", 403);
    let replayed = true;
    const data = await receipt(
      db,
      config,
      actor,
      `settings-${section}-confirm`,
      section === "giveaway"
        ? await normalizeTimingRequest(db, timingConfirmSchema.parse(parsed))
        : parsed,
      async () => {
        replayed = false;
        if (section === "giveaway")
          return commitTiming(
            db,
            station,
            actor,
            timingConfirmSchema.parse(parsed),
          );
        const p = retentionConfirmSchema.parse(parsed);
        // Creation is part of confirmation only. Reviews and GETs never create state.
        await db.query(
          "INSERT INTO station_reporting_state(station_id) VALUES($1) ON CONFLICT DO NOTHING",
          [station.id],
        );
        await db.query(
          "SELECT station_id FROM station_reporting_state WHERE station_id=$1 FOR UPDATE",
          [station.id],
        );
        const before = await snapshot(db, station),
          at = await now(db);
        const review = retentionReview(
          before,
          {
            days: p.days,
            reason: p.reason,
            expectedVersion: p.expectedVersion,
          },
          actor.user_id,
          at,
        );
        if (review.reviewDigest !== p.reviewDigest)
          throw new AuthError("review_stale", 409);
        if (before.version === 2147483647)
          throw new AuthError("version_conflict", 409);
        const id = newId(),
          auditId = newId(),
          changeId = newId(),
          version = before.version + 1;
        const after = { ...review.after, version, settingsVersionId: id };
        const actorSnapshot = await auditActor(db, actor.user_id);
        if (actorSnapshot.kind !== "admin")
          throw new AuthError("permission_denied", 403);
        const change = settingsChangeSchema.parse({
          id: changeId,
          section: "retention",
          version,
          previousVersionId: before.settingsVersionId,
          appliedAt: at,
          actor: {
            id: actor.admin_id,
            code: actorSnapshot.code,
            name: actorSnapshot.nameAtEvent,
          },
          reason: p.reason,
          before: before.retention,
          after: after.retention,
          auditEventId: auditId,
        });
        const timing = before.campaign?.timing;
        await db.query(
          `INSERT INTO settings_version(id,station_id,campaign_id,version,purchase_start,purchase_cutoff,upload_deadline,timezone,retention_days,effective_from,actor_id,reason,full_snapshot,previous_version_id,section,grace_hours,launch_at,timing_policy_version,retention_policy_version,stored_copy_policy,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,'retention',$15,$16,$17,NULL,$18,$19)`,
          [
            id,
            station.id,
            before.campaign?.id ?? null,
            version,
            timing?.purchaseStart ?? null,
            timing?.purchaseCutoff ?? null,
            timing?.uploadDeadline ?? null,
            timing?.timezone ?? station.timezone,
            p.days,
            at,
            actor.admin_id,
            p.reason,
            JSON.stringify(after),
            before.settingsVersionId,
            timing?.graceHours ?? null,
            timing?.launchAt ?? null,
            timing?.policyVersion ?? null,
            after.retention.storedCopyPolicy,
            p.operationId,
          ],
        );
        await writeSettingsAudit(db, {
          id: auditId,
          eventCode: `AUD-${auditId}`,
          schemaVersion: 2,
          stationId: station.id,
          occurredAt: at,
          area: "settings",
          action: "retention_intent_changed",
          actor: actorSnapshot,
          originatingSeller: null,
          target: {
            kind: "settings",
            id,
            code: `SETTINGS-${id}`,
            subjectAtEvent: null,
          },
          operationId: p.operationId,
          correlationId: p.operationId,
          reason: p.reason,
          relatedEventIds: [],
          changes: [
            {
              field: "settingsVersionId",
              before: before.settingsVersionId,
              after: id,
            },
            {
              field: "settingsVersion",
              before: String(before.version),
              after: String(version),
            },
            {
              field: "retentionDays",
              before:
                before.retention.days === null
                  ? null
                  : String(before.retention.days),
              after: p.days === null ? null : String(p.days),
            },
            { field: "deletionEnabled", before: false, after: false },
          ],
        });
        await db.query(
          "INSERT INTO settings_change(id,station_id,settings_version_id,version,section,applied_at,snapshot,before_values,after_values,audit_event_id) VALUES($1,$2,$3,$4,'retention',$5,$6::jsonb,$7::jsonb,$8::jsonb,$9)",
          [
            changeId,
            station.id,
            id,
            version,
            at,
            JSON.stringify(change),
            JSON.stringify(change.before),
            JSON.stringify(change.after),
            auditId,
          ],
        );
        const result = await db.query(
          "UPDATE station_reporting_state SET settings_version=$2,current_settings_version_id=$3 WHERE station_id=$1 AND settings_version=$4 AND current_settings_version_id IS NOT DISTINCT FROM $5::uuid",
          [
            station.id,
            version,
            id,
            p.expectedVersion,
            before.settingsVersionId,
          ],
        );
        if (result.rowCount !== 1) throw new AuthError("version_conflict", 409);
        return change;
      },
    );
    return { data: await changeProjection(db, station.id, data), replayed };
  });
}
