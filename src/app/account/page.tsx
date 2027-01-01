import { Suspense } from "react";
import { redirect } from "next/navigation";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { ensureUser } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { activeSubscriptionsFor } from "@/lib/billing";
import { effectivePlan, isPaidPlan, PAID_PLANS, PLANS } from "@/lib/plans";
import { STORE_INDEX, PART_INDEX, countryOfStore } from "@/lib/apple/catalog";
import { PICKUP_MODEL } from "@/lib/apple/offered";
import { PICKUP_PARTS } from "@/lib/apple/pickupParts";
import { pickupLink } from "@/lib/account/pickupLink";
import { editorHomeCountry } from "@/lib/editorHome";
import { alertSetOf } from "@/lib/alertSet";
import { Identify } from "@/components/account/Identify";
import { pokemonAppLaunch } from "@/lib/liveBoards";
import { allowance, pokemonSubscription } from "@/lib/pokemon/store";
import { SignOutButton } from "@/components/account/SignOutButton";
import { OtherEmailHint } from "@/components/account/OtherEmailHint";
import { DeviceList } from "@/components/account/DeviceList";
import { PushSetup } from "@/components/push/PushSetup";
import { EmailAlerts } from "@/components/account/EmailAlerts";
import { hasMobileDevice } from "@/lib/push/platform";
import { env } from "@/lib/env";
import { summarizeDevices } from "@/lib/devices";
import { endpointHash } from "@/lib/push/policy";
import { RestockTimes, RestockTimesSkeleton } from "@/components/account/RestockTimes";
import { FastCheckoutCard } from "@/components/account/FastCheckoutCard";
import { RefreshOnAlertsChange } from "@/components/account/RefreshOnAlertsChange";
import { LanguageSection } from "@/components/account/LanguageSection";
import { DeleteAccountSection } from "@/components/account/DeleteAccountSection";
import { AlertEditor } from "@/components/alerts/AlertEditor";
import { Section } from "@/components/alerts/Section";
import { BellIcon, CardIcon, InboxIcon, MailIcon } from "@/components/account/icons";
import { DASHBOARD_GROUP } from "@/lib/dashboard";
import { CancelPlanLink, PlanPanel } from "@/components/alerts/PlanPanel";
import { HydrationProbe } from "@/components/account/HydrationProbe";
import { SourceSurvey } from "@/components/account/SourceSurvey";
import { ASKED_META } from "@/lib/survey/sources";
import { surveyDatabaseUrl } from "@/lib/survey/config";
import { buildPhoneCatalog, pickerStoresFor } from "@/components/alerts/catalog";
import type { CountryCode } from "@/lib/apple/countries";
import { pageLocale, requestLocale, setPageLocale, t } from "@/lib/i18n/server";
import { dict } from "@/lib/i18n/dict";
import { ago, day } from "@/lib/i18n/format";
import { appleStoreLabel, configLabel } from "@/lib/i18n/places";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return { title: dict((await requestLocale()).lang).account.meta.title, robots: { index: false } };
}

/**
 * The iPhone dashboard: the alerts headline (phones × stores), then one accordion: how
 * alerts reach you (devices and email), phones, stores, plan, the 20-second checkout, restock hours, sell-out times,
 * the restock timeline, alerts sent, language, delete. The survey appears once per account.
 * Written in the person's language whatever countries their stores are in; times in each store's own zone.
 */
export default async function Account({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  setPageLocale(await requestLocale());
  const d = t().account;
  const lang = pageLocale().lang;
  const [u, query] = await Promise.all([ensureUser(), searchParams]);
  if (!u) return null; // proxy redirects signed-out users
  // An account-wide deletion has to warn about every running subscription.
  const memberships = Promise.all([activeSubscriptionsFor(u.id), pokemonSubscription(u.id).catch(() => {
    console.warn("[account] subscription check unavailable");
    return undefined;
  })]);
  if (query.from === "app" || query.from === "home") {
    const [subs, pokemon] = await memberships;
    const destination = pokemonAppLaunch(query, effectivePlan(subs).plan.key, { sub: pokemon, limit: allowance(pokemon) });
    if (destination) redirect(destination);
  }
  const [subs, pokemon] = await memberships;
  const { plan, sub } = effectivePlan(subs);
  // A new account goes to Pokémon. Archived subscribers can still retrieve
  // invoices, review prior sends and delete the account without a purchase CTA.
  if (plan.key === "free" && (!subs.length || query.from === "home" || query.from === "app")) {
    if (!allowance(pokemon)) {
      const membership = await import("@/lib/ps5/store");
      const current = await membership.member(u.id).catch(() => null);
      if (current?.sub && !["canceled", "incomplete_expired"].includes(current.sub.status)) redirect("/account/ps5");
      const cards = await import("@/lib/gpu/store");
      const graphics = await cards.member(u.id).catch(() => null);
      if (graphics?.sub && !["canceled", "incomplete_expired"].includes(graphics.sub.status)) redirect("/account/gpu");
      const bars = await import("@/lib/gold/store");
      const gold = await bars.member(u.id).catch(() => null);
      if (gold?.sub && !["canceled", "incomplete_expired"].includes(gold.sub.status)) redirect("/account/gold");
    }
    redirect("/account/pokemon");
  }
  const [watches, sent, devices, [ever], row] = await Promise.all([
    db().select().from(schema.watches).where(and(eq(schema.watches.userId, u.id), eq(schema.watches.model, PICKUP_MODEL))).orderBy(desc(schema.watches.createdAt)),
    db().select().from(schema.notifications).where(and(eq(schema.notifications.userId, u.id), inArray(schema.notifications.partNumber, PICKUP_PARTS))).orderBy(desc(schema.notifications.createdAt)).limit(20),
    db().select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, u.id)).orderBy(desc(schema.pushSubscriptions.createdAt)),
    // Has this account ever had a subscription? Never: it may be the wrong address (OtherEmailHint under Plan).
    db().select({ n: sql<number>`count(*)::int` }).from(schema.subscriptions).where(eq(schema.subscriptions.userId, u.id)),
    db().select({ stripeCustomerId: schema.users.stripeCustomerId, locale: schema.users.locale })
      .from(schema.users).where(eq(schema.users.id, u.id)).limit(1),
  ]);
  const opened = plan.key === "free" ? null : pickupLink(query, sent, watches);
  const active = watches.filter((w) => w.active).length;
  const renews = sub?.currentPeriodEnd ? day(lang, sub.currentPeriodEnd, "UTC") : null;
  const deviceInfo = summarizeDevices(devices, lang);
  // The email part of the card: on by the rule while no phone or tablet takes the pushes, otherwise the member's own
  // switch (users.email_with_push; lib/account/emailAlerts.ts).
  const pushing = devices.filter((x) => !x.disabledAt);
  // An account may watch stores in several countries: the picker opens on the country most of them are in,
  // and every chosen store keeps its name (grouped by country) whatever list is showing.
  const set = alertSetOf(watches);
  const chosen = pickerStoresFor(set.stores, lang);
  // With nothing active it no longer drops to the US: see editorHomeCountry (ops review 2026-11-11).
  const past = watches.filter((w) => !w.active).map((w) => countryOfStore(w.storeNumbers[0] ?? "")).filter((c): c is CountryCode => Boolean(c));
  const home = editorHomeCountry(chosen.map((s) => s.country), past, pageLocale().cc);
  return (
    <div id="account-root" className="mx-auto max-w-3xl space-y-2.5 px-4 pt-6">
      <HydrationProbe />
      <Identify userRef={u.id} email={u.email} />
      <RefreshOnAlertsChange />
      {surveyDatabaseUrl() && !u.meta[ASKED_META] && <SourceSurvey s={d.source} lang={lang} />}
      <div className="flex items-center justify-between gap-3 pb-2 pt-1 [&>button]:min-h-11 [&>button]:shrink-0">
        <div className="min-w-0">
          <h1 className="display text-3xl sm:text-4xl">{d.title}</h1>
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-ink-2" title={d.signedInAs(u.email)}>
            <span className="shrink-0 text-ink-3 [&_svg]:size-4"><MailIcon /></span><bdi className="truncate">{u.email}</bdi>
          </div>
        </div>
        <SignOutButton />
      </div>

      {opened && (
        <Section id="pickup-alert" group={DASHBOARD_GROUP} icon={<BellIcon />} defaultOpen
          title={appleStoreLabel(opened.store, lang)} summary={opened.item.model + " · " + configLabel(opened.item, lang)}>
          <a className="btn btn-primary w-full" href={opened.url} target="_blank" rel="noopener noreferrer">Apple.com ↗</a>
        </Section>
      )}
      {/* Every module below the headline is a folded row of one accordion (owner 2026-12-12): an icon, a title, one
          line, at most one open. First under the headline (since 2026-11-05: are notifications on?) is how alerts reach
          you: its two pills say whether the devices and email are on without opening anything; inside are the device
          part, the device list and the email part (EmailAlerts; always on since 2026-12-29). While a paid plan renews, "Turn off"
          also says that turning notifications off does not end it (2026-11-22). */}
      {plan.key !== "free" && <AlertEditor variant="page" catalog={buildPhoneCatalog(home, lang)} known={chosen} account={{ set, plan: { key: plan.key, limit: plan.limit, used: active } }}
        lead={(
          <PushSetup row vapidPublicKey={env.vapidPublicKey()} account={deviceInfo} hasPhone={hasMobileDevice(pushing)}
            mailOn mail={<EmailAlerts email={u.email} />}
            renewing={sub?.currentPeriodEnd && !sub.cancelAtPeriodEnd ? { plan: PLANS[plan.key].name, renewsAt: sub.currentPeriodEnd.toISOString() } : null}>
            {devices.length > 0 && (
              <DeviceList devices={devices.map((x) => ({ id: x.id, hash: endpointHash(x.endpoint), platform: x.platform, standalone: x.standalone, added: ago(lang, x.createdAt), lastAlert: x.lastSentAt ? ago(lang, x.lastSentAt) : null, disabledAt: x.disabledAt?.toISOString() ?? null, lastError: x.lastError }))} />
            )}
          </PushSetup>
        )} />}

      {/* Folded like the rest; its one line still says how much of the plan is in use ("Plus · 3 of 10 running"). Former members retain their billing link. */}
      <Section id="plan" group={DASHBOARD_GROUP} icon={<CardIcon />} title={d.plan.title} defaultOpen={false} summaryFolded
        foot={plan.key !== "free" ? (!sub?.cancelAtPeriodEnd ? <CancelPlanLink /> : undefined) : (ever?.n ?? 0) === 0 ? <OtherEmailHint email={u.email} /> : undefined}
        summary={plan.key === "free" ? d.plan.none : `${d.plan.summary(PLANS[plan.key].name, Math.min(active, plan.limit), plan.limit)}${renews ? (sub?.cancelAtPeriodEnd ? d.plan.ends(renews) : d.plan.renews(renews)) : ""}`}>
        <PlanPanel recommend={plan.key !== "free" && active > plan.limit ? PAID_PLANS.find((k) => PLANS[k].limit >= active) ?? "max" : null}
          plan={{ key: plan.key, limit: plan.limit, used: active, renewsAt: sub?.currentPeriodEnd?.toISOString() ?? null, cancelAtPeriodEnd: Boolean(sub?.cancelAtPeriodEnd), status: sub?.status ?? null, hasCustomer: Boolean(row[0]?.stripeCustomerId), nextPlan: isPaidPlan(sub?.nextPlan) && sub?.nextPlan !== plan.key ? sub.nextPlan : null }} />
      </Section>

      {/* What to do before the next alert, so the push leaves four taps; the guide and the window below. */}
      {plan.key !== "free" && <FastCheckoutCard />}

      {/* Streams in after the rest: the stats window's events for every store the user watches (three folded rows). */}
      <Suspense fallback={active ? <RestockTimesSkeleton /> : null}>
        {plan.key !== "free" && <RestockTimes watches={watches} />}
      </Suspense>

      <Section id="sent" group={DASHBOARD_GROUP} icon={<InboxIcon />} title={d.sent.title} defaultOpen={false} summaryFolded summary={sent.length ? d.sent.last(ago(lang, sent[0].createdAt)) : d.sent.none}>
        {sent.length === 0 ? <p className="text-sm text-ink-3">{d.sent.empty}</p> : (
          <ul className="divide-y divide-line text-sm">
            {sent.map((n) => {
              const item = PART_INDEX.get(n.partNumber); const store = STORE_INDEX.get(n.storeNumber);
              // English as always; another language: Apple's own colour and store names in it.
              const what = item ? (lang === "en" ? `${item.model} ${item.storage} ${item.color}` : `${item.model} ${configLabel(item, lang)}`) : n.partNumber;
              const where = store && lang !== "en" ? appleStoreLabel(store, lang) : `Apple ${store?.name ?? n.storeNumber}`;
              const status = n.status === "sent" && n.deliveredAt ? "delivered" : n.status;
              const tone = status === "failed" ? "bg-bad/10 text-bad" : status === "delivered" ? "bg-ok/10 text-ok" : "bg-ink/5 text-ink-2";
              return (
                <li key={n.id} className="flex items-start gap-3 py-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--fill-1)] text-ink-2">
                    {n.channel === "push" ? <BellIcon /> : <MailIcon />}
                  </span>
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <div className="font-semibold">{what}</div>
                    <div className="text-sm text-ink-2">{where}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                      <span className={`rounded-full px-2 py-0.5 font-medium ${tone}`}>{d.sent.status[status] ?? status}</span>
                      <span>{n.channel === "push" ? d.sent.channel.push : d.sent.channel.email}</span>
                      <time dateTime={n.createdAt.toISOString()} className="ms-auto tabular-nums">{ago(lang, n.createdAt)}</time>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <div className="mt-5 border-t border-line pt-5">
        <LanguageSection saved={row[0]?.locale ?? null} />
      </div>

      {/* The last row: the member deletes the account themselves (owner 2026-12-01). A running plan stops with it. */}
      <DeleteAccountSection email={u.email}
        pokemonPlan={Boolean(pokemon)}
        plan={plan.key !== "free" && sub ? { name: PLANS[plan.key].name, endsAt: sub.currentPeriodEnd?.toISOString() ?? null, ending: Boolean(sub.cancelAtPeriodEnd) } : null} />
    </div>
  );
}
