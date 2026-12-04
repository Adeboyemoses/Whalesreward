import { expect, test } from "../leaderboards/test";
import { confirm, leaderboardFixture, prepare } from "../leaderboards/helpers";
import { seedId } from "../station/helpers";
import { instantToWallClock } from "../../src/ui/pickers";

test.setTimeout(90000);
test.use({ trace: "off", video: "off", screenshot: "off" });

test("P-31 finalized campaign rollover via UI keeps archived winners and audit read-only", async ({
  page,
}) => {
  const f = await leaderboardFixture(page);
  try {
    await f.sale({ amount: "2500000" });
    const c = await f.configure("finished");
    await f.pool.query(
      "UPDATE station_reporting_state SET current_settings_version_id=$2, settings_version=1 WHERE station_id=$1",
      [seedId(8), c.settingsVersionId],
    );
    await f.phoneCheck("initial");

    // Finalize Campaign 1 through the UI workflow.
    await page.goto("/admin/leaderboards/finalize");
    await prepare(page, "Initial campaign certification");
    await confirm(page);

    await expect(page).toHaveURL(/\/admin\/leaderboards\/finalize\?/);
    await expect(
      page.getByRole("heading", { name: /^Certified winners/ }),
    ).toBeVisible();

    const startNewCta = page.getByRole("link", {
      name: "Start new campaign",
      exact: true,
    });
    await expect(startNewCta).toBeVisible();
    await startNewCta.click();

    await expect(page).toHaveURL(/\/admin\/settings\/giveaway\?mode=new$/);
    await expect(page.getByRole("main")).toContainText(
      /Starting a new campaign archives/i,
    );

    const nameField = page.getByLabel("Campaign name", { exact: true });
    await expect(nameField).toHaveValue(/Campaign 2/);
    await nameField.fill("Q1 2027 Giveaway");

    const zone = "Africa/Lagos";
    const tzInput = page.getByRole("combobox", { name: "Campaign timezone" });
    await tzInput.click();
    await tzInput.fill(zone);
    await page.getByRole("option", { name: zone, exact: true }).click();
    await expect(tzInput).toHaveValue(zone);

    for (const [label, instant] of [
      ["Launch", "2036-01-01T00:00:00Z"],
      ["Purchase start", "2036-01-02T00:00:00Z"],
      ["Purchase cutoff", "2036-01-10T00:00:00Z"],
    ] as const) {
      const wall = instantToWallClock(instant, zone)!;
      await page.getByLabel(`${label} date`, { exact: true }).fill(wall.date);
      await page.getByLabel(`${label} time`, { exact: true }).fill(wall.time);
    }
    await page
      .getByLabel("Upload grace period (hours)", { exact: true })
      .fill("0");
    await page
      .getByLabel("Reason for change", { exact: true })
      .fill("Start Q1 2027 rollover campaign");

    const reviewResponse = page.waitForResponse(
      (r) =>
        r.url().endsWith("/settings/giveaway/review") &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Review changes", exact: true })
      .click();
    expect((await reviewResponse).status()).toBe(200);

    await expect(page.getByRole("main")).toContainText(
      "Q1 2027 Giveaway",
    );
    await expect(page.getByRole("main")).toContainText(
      /permanently archives\s+Fictional browser campaign/i,
    );

    const confirmResponse = page.waitForResponse(
      (r) =>
        r.url().endsWith("/settings/giveaway/confirm") &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Confirm changes", exact: true })
      .click();
    expect((await confirmResponse).status()).toBe(201);

    await expect(page).toHaveURL(/\/admin\/settings$/);
    await expect(page.getByRole("main")).toContainText("Q1 2027 Giveaway");
    const pastTable = page.getByRole("table", { name: "Past campaigns" });
    await expect(pastTable).toContainText("Fictional browser campaign");
    await expect(
      pastTable.getByRole("link", { name: "Certified winners", exact: true }),
    ).toHaveAttribute(
      "href",
      new RegExp(`/admin/leaderboards/finalize\\?campaignId=${c.id}&tab=results`),
    );

    // Visit Finalize for the newly started successor campaign in the same session:
    // no snapshot message, result availability, or preview from Campaign 1 leaks across.
    await page.goto("/admin/leaderboards/finalize");
    await expect(page.getByRole("main")).toContainText("Q1 2027 Giveaway");
    await expect(page.getByRole("main")).not.toContainText(/Snapshot \d+ saved/i);
    await expect(
      page.getByRole("tab", { name: /Certified winners & audit trail/ }),
    ).toContainText("None yet");
    await expect(
      page.getByRole("tab", { name: /Prepare preview/ }),
    ).toBeVisible();

    await page.goto("/admin/leaderboards");
    const campaignSelect = page.getByLabel("Campaign", { exact: true });
    await expect(campaignSelect).toBeVisible();
    await expect(campaignSelect).toContainText("Q1 2027 Giveaway (Active)");
    await expect(campaignSelect).toContainText(
      "Fictional browser campaign (Archived)",
    );

    await campaignSelect.selectOption(c.id);
    await expect(page.getByRole("main")).toContainText(
      /Viewing archived campaign\s+Fictional browser campaign/i,
    );
    await page
      .getByRole("link", { name: "View certified winners", exact: true })
      .first()
      .click();

    await expect(page).toHaveURL(
      new RegExp(`/admin/leaderboards/finalize\\?campaignId=${c.id}.*tab=results`),
    );
    await expect(page.getByRole("main")).toContainText(
      /Viewing archived campaign\s+Fictional browser campaign/i,
    );
    await expect(
      page.getByRole("tab", { name: "Finalize campaign", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Start new campaign", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: /^Certified winners/ }),
    ).toBeVisible();

    await page
      .getByRole("link", { name: "Open immutable audit trail", exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(
        `/admin/leaderboards/finalize/audit\\?campaignId=${c.id}`,
      ),
    );
    await expect(page.getByRole("main")).toContainText(
      /Viewing archived campaign\s+Fictional browser campaign/i,
    );
    await expect(
      page.getByRole("heading", { name: "Immutable audit trail", exact: true }),
    ).toBeVisible();
  } finally {
    await f.close();
  }
});
