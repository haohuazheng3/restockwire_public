import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DASHBOARD_GROUP } from "@/lib/dashboard";
import { CDICTS } from "@/lib/i18n/cdict/all";

/**
 * The dashboard is one accordion (owner, 2026-12-12): every module is a folded row with its picture, all rows share
 * one group, so at most one body is open at a time. A module added later as a plain card would break that quietly;
 * these checks name every row.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("the dashboard's rows", () => {
  const rows: [string, string, string][] = [
    ["notifications", "src/components/push/PushSetup.tsx", '<Section id="notifications" group={DASHBOARD_GROUP}'],
    ["plan", "src/app/account/page.tsx", '<Section id="plan" group={DASHBOARD_GROUP}'],
    ["sent", "src/app/account/page.tsx", '<Section id="sent" group={DASHBOARD_GROUP}'],
    ["fast-checkout", "src/components/account/FastCheckoutCard.tsx", '<Section id="fast-checkout" group={DASHBOARD_GROUP}'],
    ["restock-times", "src/components/account/RestockTimes.tsx", '<Section id="restock-times" group={DASHBOARD_GROUP}'],
    ["sellout-times", "src/components/account/RestockTimes.tsx", '<Section id="sellout-times" group={DASHBOARD_GROUP}'],
    ["restock-timeline", "src/components/account/RestockTimeline.tsx", '<Section id="restock-timeline" group={DASHBOARD_GROUP}'],
    ["language", "src/components/account/LanguageSection.tsx", '<Section id="language" group={DASHBOARD_GROUP}'],
    ["delete-account", "src/components/account/DeleteAccountSection.tsx", '<Section id="delete-account" group={DASHBOARD_GROUP}'],
  ];

  it("share one group, each folded until asked for, each with a picture", () => {
    expect(DASHBOARD_GROUP).toBe("account");
    for (const [id, file, open] of rows) {
      const src = read(file);
      const at = src.indexOf(open);
      expect(at, `${id} in ${file}`).toBeGreaterThan(-1);
      const tag = src.slice(at, src.indexOf(">\n", at) + 1);
      expect(tag, id).toContain("defaultOpen={false}");
      expect(tag, id).toMatch(/icon=\{<\w+Icon \/>\}/);
    }
  });

  it("fold the phones and stores lists too, on the dashboard only", () => {
    const editor = read("src/components/alerts/AlertEditor.tsx");
    for (const id of ["phones", "stores"]) {
      const m = editor.match(new RegExp(`<Section id=\\{inner \\? "alert-${id}" : "${id}"\\}[^\\n]*`));
      expect(m, id).not.toBeNull();
      // Panels on other pages (inner) keep their lists open and stand alone; the dashboard's are in the group.
      expect(m![0], id).toContain("group={inner ? undefined : DASHBOARD_GROUP}");
      expect(m![0], id).toContain("defaultOpen={inner}");
    }
  });

  it("leave no module on the page as an always-open card", () => {
    const page = read("src/app/account/page.tsx");
    const body = page.slice(page.indexOf('<div id="account-root"'));
    // After the title: the editor (headline + rows), a Section, or a component that renders rows.
    expect(body).not.toMatch(/<section className="pane/);
    expect(body).toContain("<PushSetup row ");
    expect(body).toContain('className="mx-auto max-w-3xl');
    for (const f of ["src/components/account/FastCheckoutCard.tsx", "src/components/account/RestockTimeline.tsx", "src/components/account/RestockTimes.tsx"]) {
      expect(read(f), f).not.toMatch(/<section className="pane/);
    }
  });

  it("put the notifications row between the headline and the lists, and the plan bar under the headline", () => {
    const editor = read("src/components/alerts/AlertEditor.tsx");
    const page = editor.slice(editor.lastIndexOf('<div className={inner ? "space-y-3" : "space-y-2.5"}>'));
    const at = (s: string) => { const i = page.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
    expect(at("{!inner && planEl}")).toBeLessThan(at("{lead}"));
    expect(at("{lead}")).toBeLessThan(at('<Section id={inner ? "alert-phones" : "phones"}'));
    expect(at("{inner && planEl}")).toBeGreaterThan(at('<Section id={inner ? "alert-stores" : "stores"}'));
  });

  it("order the rows under the restock ones: alerts sent, language, delete", () => {
    const page = read("src/app/account/page.tsx");
    const order = ['<Section id="plan"', "<FastCheckoutCard />", "<RestockTimes ", '<Section id="sent"', "<LanguageSection ", "<DeleteAccountSection "].map((s) => page.indexOf(s));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("keep the plan row's usage on the folded line", () => {
    // "Plus · 3 of 10 running" folded: the count is this site's own, kept when the row folded.
    expect(read("src/app/account/page.tsx")).toContain("d.plan.summary(PLANS[plan.key].name, Math.min(active, plan.limit), plan.limit)");
  });
});

describe("the notifications row, folded", () => {
  const card = read("src/components/push/PushSetup.tsx");

  it("shows one pill for the devices and one for email, each with its picture and its name for screen readers", () => {
    expect(card).toContain("<StatusPill status={pill} d={d} label={ch.device} mark={<PillMark>");
    expect(card).toContain("{mailOn ? d.pill.on : d.pill.ready}");
    expect(card).toContain('<span className="sr-only">{ch.email}: </span>');
    // Green says on, here as everywhere on this site.
    expect(card).toContain('mailOn ? "bg-ok/15 text-ok" : "bg-ink/6 text-ink-2"');
  });

  it("names the device part in every language", () => {
    const en = CDICTS.en.account.channels.device;
    for (const l of Object.keys(CDICTS) as (keyof typeof CDICTS)[]) {
      const s = CDICTS[l].account.channels.device;
      expect(s.length, l).toBeGreaterThan(3);
      if (l !== "en") expect(s, l).not.toBe(en);
    }
    expect(en).not.toBe("Device notifications");
    for (const l of readdirSync("src/lib/i18n/cdict")) {
      if (l.endsWith(".ts")) continue;
      expect(read(`src/lib/i18n/cdict/${l}/account.ts`), l).toMatch(/\n {4}device: "[^"]+",\n/);
    }
  });

  it("refreshes the page after Turn on and Turn off only as a row (the device list sits inside it)", () => {
    expect(card.match(/if \(row\) router\.refresh\(\)/g)?.length).toBe(2);
    expect(card).not.toContain("refresh = false");
  });
});

describe("the page while it loads", () => {
  it("draws the rows folded, at the width the page has", () => {
    const loading = read("src/app/account/loading.tsx");
    expect(loading).toContain('className="mx-auto max-w-3xl space-y-2.5 px-4 pt-6"');
    expect(loading).toContain("<FoldedRowSkeleton pills />");
    expect(read("src/components/account/RestockTimes.tsx")).toContain("<FoldedRowSkeleton key={i} />");
  });
});

describe("the accordion itself", () => {
  const section = read("src/components/alerts/Section.tsx");

  it("folds the others of its group when one opens, and only then", () => {
    expect(section).toContain('if (group) window.dispatchEvent(new CustomEvent(OPENED, { detail: { group, id } }));');
    expect(section).toContain("if (group && d.group === group && d.id !== id) setOpen(false);");
    // A tap toggles; opening goes through show(), which tells the group.
    expect(section).toContain('onClick={() => (open ? setOpen(false) : show("near"))}');
  });

  it("opens from a link to #id and from openSection(id), and brings its header into view", () => {
    expect(section).toContain('window.addEventListener("hashchange", fromHash)');
    expect(section).toContain("if ((e as CustomEvent<string>).detail === id) show(\"start\");");
    expect(section).toContain('el.scrollIntoView({ behavior: "smooth", block: "start" })');
    // Measured in the effect, not in a frame callback (a page in the background gets no frames).
    expect(section).not.toContain("requestAnimationFrame");
  });
});
