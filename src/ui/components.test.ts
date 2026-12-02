import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  Button,
  TextField,
  SegmentedControl,
  BottomNav,
  PhotoCapture,
  Sidebar,
} from "./index";

describe("accessible design system controls", () => {
  it("associates validation with its labelled input", () => {
    const html = renderToStaticMarkup(
      createElement(TextField, {
        id: "amount",
        label: "Amount",
        error: "Use two decimals",
      }),
    );
    expect(html).toContain('for="amount"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="amount-error"');
    expect(html).toContain('id="amount-error"');
  });
  it("prevents repeat actions while loading", () => {
    const html = renderToStaticMarkup(
      createElement(Button, { loading: true }, "Saving…"),
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="true"');
  });
  it("exposes the exclusive selection and current navigation", () => {
    const html = renderToStaticMarkup(
      createElement(SegmentedControl, {
        label: "Entry basis",
        value: "amount",
        options: [
          { value: "amount", label: "Amount" },
          { value: "quantity", label: "Litres" },
        ],
        onChange: () => {},
      }),
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="Entry basis"');
    const nav = renderToStaticMarkup(
      createElement(BottomNav, {
        active: "Sale",
        pending: 2,
        items: [
          { label: "Sale", href: "#sale" },
          { label: "Register", href: "#register" },
          { label: "History", href: "#history" },
          { label: "Uploads", href: "#uploads" },
          { label: "Account", href: "#account" },
        ],
      }),
    );
    expect(nav).toContain('aria-current="page"');
    expect(nav).toContain("2 pending uploads");
  });
  it("keeps taken evidence visible when retrying capture", () => {
    const html = renderToStaticMarkup(
      createElement(PhotoCapture, {
        src: "/fixture.svg",
        alt: "Fictional meter reading",
        takenAt: "10:42 AM",
        onCapture: () => {},
      }),
    );
    expect(html).toContain('alt="Fictional meter reading"');
    expect(html).toContain("Retake");
    expect(html).not.toContain('type="file"');
  });
  it("renders sidebar dividers only between distinct present groups and resolves icons by item instead of index", () => {
    const subsetHtml = renderToStaticMarkup(
      createElement(Sidebar, {
        active: "Sales",
        station: "Station 01",
        drawerOnMobile: true,
        items: [
          { group: "operations", label: "Sales", href: "/admin/sales" },
          { group: "admin", label: "Settings", href: "/admin/settings" },
          {
            group: "admin",
            label: "Roles & permissions",
            href: "/admin/roles",
          },
        ],
      }),
    );
    const fullHtml = renderToStaticMarkup(
      createElement(Sidebar, {
        active: "Overview",
        station: "Station 01",
        items: [
          { group: "overview", label: "Overview", href: "/admin" },
          { group: "operations", label: "Sales", href: "/admin/sales" },
          { group: "station", label: "Station pumps", href: "/admin/pumps" },
          { group: "insights", label: "Reports", href: "/admin/reports" },
          { group: "admin", label: "Settings", href: "/admin/settings" },
        ],
      }),
    );
    // In the subset, <aside> has 1 divider between operations and admin (plus 1 in the mobile drawer = 2 total).
    expect(subsetHtml.match(/class="wr-nav-divider"/g)).toHaveLength(2);
    // In the 5-group full sidebar (no drawer), there are exactly 4 dividers.
    expect(fullHtml.match(/class="wr-nav-divider"/g)).toHaveLength(4);
    expect(subsetHtml).toContain('aria-label="Open menu"');
    expect(subsetHtml).toContain('aria-expanded="false"');
    // Sales rendered at index 0 uses its Receipt icon rather than Overview's LayoutDashboard.
    const asideHtml = subsetHtml.slice(subsetHtml.indexOf("<aside"));
    expect(asideHtml).toContain("lucide-receipt");
    expect(asideHtml).not.toContain("lucide-layout-dashboard");
    expect(asideHtml).toContain("lucide-shield-check");
  });
});
