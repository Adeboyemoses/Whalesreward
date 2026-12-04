"use client";
import { useCallback } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AdminSession } from "@/client/admin-session";
import { categorySchema } from "@/shared/contracts/customers-cards";
import type { Category } from "@/client/customer-admin-types";
import { adminTime } from "@/client/admin-display";
import { reportMoney } from "@/client/admin-reports-api";
import { Button, Notice } from "@/ui";
import { PageHead, SelectField, Sheet } from "./station-common";
import {
  CategoryField,
  GiveawayReadState,
  Pager,
  RankingTable,
  useGiveawayApi,
  useGiveawayRead,
  usePageCursor,
} from "./giveaway-common";
export function LeaderboardsPage({ session }: { session: AdminSession }) {
  const api = useGiveawayApi(),
    search = useSearchParams(),
    router = useRouter();
  const cat = categorySchema.safeParse(search.get("category")),
    category = cat.success ? cat.data : undefined;
  const requestedCampaignId = search.get("campaignId") ?? undefined;
  const basis =
    search.get("basis") === "recorded_all_time"
      ? "recorded_all_time"
      : "campaign_qualifying";
  const load = useCallback(() => api.campaigns(), [api]);
  const result = useGiveawayRead("campaigns", load);
  const campaigns = result.data?.campaigns ?? [];
  const selectedCampaign =
    (requestedCampaignId
      ? campaigns.find((c) => c.id === requestedCampaignId)
      : undefined) ??
    campaigns.find((c) => !c.archivedAt) ??
    campaigns[0] ??
    null;
  const change = (
    nextBasis: string,
    nextCategory?: Category,
    nextCampaignId?: string,
  ) => {
    const cid =
      nextBasis === "campaign_qualifying"
        ? (nextCampaignId ?? selectedCampaign?.id)
        : undefined;
    router.push(
      `/admin/leaderboards?${new URLSearchParams({
        basis: nextBasis,
        ...(cid ? { campaignId: cid } : {}),
        ...(nextCategory ? { category: nextCategory } : {}),
      })}`,
    );
  };
  if (!session.permissions?.includes("leaderboards"))
    return (
      <Notice tone="danger" role="alert">
        Your current permissions do not allow leaderboard access.
      </Notice>
    );
  const finalizeParams = new URLSearchParams({
    ...(selectedCampaign ? { campaignId: selectedCampaign.id } : {}),
    ...(selectedCampaign?.archivedAt ? { tab: "results" } : {}),
    ...(category ? { category } : {}),
  }).toString();
  return (
    <div className="wr-giveaway-page">
      <PageHead
        title="Leaderboards"
        eyebrow={session.station?.name ?? "Station"}
        subtitle="Customer rankings by total spend"
      />
      <GiveawayReadState {...result} />
      <div className="wr-giveaway-toolbar">
        <SelectField
          label="Ranking basis"
          value={basis}
          onChange={(v) => change(v, category)}
        >
          <option value="campaign_qualifying">Campaign qualifying spend</option>
          <option value="recorded_all_time">All-time recorded spend</option>
        </SelectField>
        {basis === "campaign_qualifying" && campaigns.length > 0 && (
          <SelectField
            label="Campaign"
            value={selectedCampaign?.id ?? ""}
            onChange={(v) => change(basis, category, v)}
          >
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} {c.archivedAt ? "(Archived)" : "(Active)"}
              </option>
            ))}
          </SelectField>
        )}
        <CategoryField value={category} onChange={(v) => change(basis, v)} />
      </div>
      {basis === "campaign_qualifying" && selectedCampaign?.archivedAt && (
        <Notice tone="info">
          Viewing archived campaign <strong>{selectedCampaign.name}</strong>{" "}
          (read-only).{" "}
          <Link href={`/admin/leaderboards/finalize?${finalizeParams}`}>
            View certified winners
          </Link>
        </Notice>
      )}
      {!result.busy &&
        !result.error &&
        (basis === "campaign_qualifying" && !selectedCampaign ? (
          <Notice tone="warning">
            <b>Not configured.</b> Giveaway campaign values are not configured.
            No qualifying rankings are available.
          </Notice>
        ) : (
          <LiveRanking
            key={basis + ":" + category + ":" + selectedCampaign?.id}
            basis={basis}
            campaignId={
              basis === "campaign_qualifying"
                ? selectedCampaign?.id
                : undefined
            }
            category={category}
            sales={!!session.permissions?.includes("sales")}
          />
        ))}
      <div className="wr-two-col">
        <Sheet title="What is counted">
          <p>
            {basis === "recorded_all_time"
              ? "Completed, non-cancelled recorded purchases across all time, separate from campaign qualification."
              : "Completed, non-cancelled purchases within the eligible period. No minimum purchase amount applies."}
          </p>
          <p>
            Possible duplicates remain counted until cancelled. Late corrections
            retain their recorded values until approved.
          </p>
        </Sheet>
        <Sheet title="Before announcing winners">
          <p>
            Reconcile eligible uploads against the configured upload deadline
            and resolve outstanding reviews.
          </p>
          <p>
            The client distributes prizes manually and decides any tied final
            winner slot.
          </p>
          {basis === "campaign_qualifying" && (
            <Link
              className="wr-btn wr-btn-secondary"
              href={`/admin/leaderboards/finalize${finalizeParams ? `?${finalizeParams}` : ""}`}
            >
              {selectedCampaign?.archivedAt
                ? "View certified winners"
                : "Finalize leaderboard"}
            </Link>
          )}
          {session.permissions?.includes("settings") && (
            <Link
              className="wr-btn wr-btn-ghost"
              href="/admin/settings/giveaway"
            >
              Set campaign values
            </Link>
          )}
        </Sheet>
      </div>
    </div>
  );
}
export function LiveRanking({
  basis = "campaign_qualifying",
  campaignId,
  category,
  sales = false,
  caption,
}: {
  basis?: "campaign_qualifying" | "recorded_all_time";
  campaignId?: string;
  category?: Category;
  sales?: boolean;
  caption?: string;
}) {
  const api = useGiveawayApi(),
    pages = usePageCursor();
  const load = useCallback(
    () => api.rankings(basis, campaignId, category, pages.cursor),
    [api, basis, campaignId, category, pages.cursor],
  );
  const result = useGiveawayRead(
      `${basis}:${campaignId}:${category}:${pages.cursor}`,
      load,
    ),
    data = result.data;
  const refresh = () => {
    pages.reset();
    result.reload();
  };
  return (
    <section>
      <GiveawayReadState {...result} reload={refresh} />
      {data?.state === "unconfigured" ? (
        <Notice tone="warning">
          <b>Not configured.</b> Campaign values or timing policy are not
          configured. No qualifying rankings are available.
        </Notice>
      ) : (
        data && (
          <>
            <Notice>
              {basis === "recorded_all_time"
                ? "All-time recorded spend · not a giveaway result."
                : "Live qualifying rankings · provisional. Saved snapshots are viewed separately."}
            </Notice>
            <RankingTable
              caption={
                caption ??
                (category ? "Category spend ranking" : "Overall spend ranking")
              }
              summary={`${data.customers} customers · ${data.summary?.purchases ?? "0"} included purchases · ${data.summary ? reportMoney(data.summary.spend) : "Not configured"} · as of ${adminTime(data.asOf)}`}
              rows={data.items}
              sales={sales}
              category={category}
              basis={basis}
            />
            {data.items.length === 0 && (
              <Notice>
                {basis === "recorded_all_time"
                  ? "No recorded purchases in this category."
                  : "No qualifying purchases in this category."}
              </Notice>
            )}
            <Pager
              busy={result.busy}
              previous={pages.previous}
              next={!!data.nextCursor}
              onPrevious={pages.back}
              onNext={() => pages.next(data.nextCursor)}
            >
              <Button variant="ghost" onClick={refresh}>
                Refresh rankings
              </Button>
            </Pager>
          </>
        )
      )}
    </section>
  );
}
