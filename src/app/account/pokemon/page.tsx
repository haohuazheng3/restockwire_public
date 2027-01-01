import { PendingLink as Link } from "@/components/ui/PendingLink";
import { DeleteAccountSection } from "@/components/account/DeleteAccountSection";
import { userPlan } from "@/lib/billing";
import { Identify } from "@/components/account/Identify";
import { AccountVisit } from "./AccountVisit";
import { pokemonReceipt } from "@/lib/pokemon/receipt";
import { ensureUser } from "@/lib/auth";
import { pushInstallations } from "@/lib/devices";
import { membership } from "@/lib/pokemon/store";
import { byId, plans } from "@/lib/pokemon/catalog";
import { PokemonNotifications } from "./PokemonNotifications";
import { PokemonEditor } from "./PokemonEditor";
import { SignOutButton } from "@/components/account/SignOutButton";
import { PokemonSetup } from "@/components/pokemon/PokemonSetup";
import { setupState, setupFromQuery } from "@/lib/pokemon/setup";
import { resumeSelection } from "@/lib/pokemon/draft";
import { readPokemonDraft } from "@/lib/pokemon/draftStore";
import { supportsPriceLimit } from "@/lib/pokemon/options";
import { editorChoices } from "@/lib/pokemon/ordering";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { MemberRestocks, RestocksFallback } from "@/components/account/RestockInsights";
import { pokemonInsights } from "@/lib/pokemon/memberRestocks";
import { Section } from "@/components/alerts/Section";
import { HelpIcon } from "@/components/account/icons";
import { DASHBOARD_GROUP } from "@/lib/dashboard";

export const dynamic = "force-dynamic";
export const metadata = { title: "My Pokémon alerts", robots: { index: false, follow: false } };

type Params = {
  near?: string;
  caps?: string;
  limits?: string;
  exclude?: string;
  skip?: string;
  mail?: string;
  events?: string;
  msrp?: string;
  step?: string;
  series?: string;
  format?: string;
  focus?: string;
  picks?: string;
  cancelled?: string;
  add?: string;
  plan?: string;
  paid?: string;
  checkout?: string;
  saved?: string;
};
export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const [user, query] = await Promise.all([ensureUser(), searchParams]);
  if (!user) {
    const params = new URLSearchParams();
    if (query.add && byId.has(query.add)) params.set("add", query.add);
    if (query.add && params.has("add") && supportsPriceLimit(query.add) && query.msrp === "1") params.set("msrp", "1");
    if (query.plan && plans.some((p) => String(p.usd) === query.plan)) params.set("plan", query.plan);
    if (query.paid === "1") params.set("paid", "1");
    if (query.checkout === "cancelled") params.set("checkout", "cancelled");
    const back =
      (query.step || query.series || query.format || query.picks || query.cancelled || query.focus) && !query.paid
        ? setupFromQuery(query, "/account/pokemon")
        : "/account/pokemon" + (params.size ? "?" + params : "");
    redirect("/?signin=1&next=" + encodeURIComponent(back));
  }
  const [{ sub, ids, limit, caps, nearby, emailEnabled, eventsEnabled, excludedRetailers = [], excludedRoutes = [] }, devices, pickup] = await Promise.all([
    membership(user.id),
    pushInstallations(user.id),
    userPlan(user.id).catch(() => null),
  ]);
  const pending = query.paid === "1" && (!sub || sub.status === "incomplete");
  const receipt = query.paid === "1" && sub && limit > 0 ? await pokemonReceipt(user.id, sub) : undefined;
  const saved = !sub && !pending ? await readPokemonDraft(user.id) : undefined;
  const draft = resumeSelection(query, saved) ?? setupState(query, sub ? [] : ids, sub ? {} : caps, sub ? [] : excludedRetailers, sub ? [] : excludedRoutes);
  const add = query.add && byId.has(query.add) ? query.add : "";
  const current = sub
    ? {
        usd: sub.usd,
        next: sub.next_usd,
        canceling: sub.canceling,
        date: sub.until_at.toLocaleDateString("en-US", { timeZone: "America/New_York", dateStyle: "medium" }),
        until: sub.until_at.getTime(),
      }
    : null;
  return (
    <div id="account-root" className="mx-auto max-w-3xl space-y-2.5 px-4 pt-6 pb-10">
      <Identify userRef={user.id} email={user.email} />
      {(sub || pending) && <AccountVisit receipt={receipt} />}
      <div className="flex items-center justify-between gap-3 pb-1 pt-1 [&>button]:shrink-0">
        <div className="min-w-0">
          <h1 className="display text-2xl sm:text-4xl">My Pokémon alerts</h1>
          <div className="mt-0.5 truncate text-sm text-ink-3" title={user.email}>
            {user.email}
          </div>
        </div>
        <SignOutButton destination="/pokemon" />
      </div>
      {!sub && !pending ? (
        <>
          {!saved && ids.length > 0 && !query.picks && !query.step && !query.series && (
            <p className="pane p-4 text-sm">
              Review your previous picks before checkout.
            </p>
          )}
          <PokemonSetup
            initial={draft}
            signed
            cancelled={query.cancelled === "1" || query.checkout === "cancelled"}
          />
        </>
      ) : (
        <>
          {limit > 0 && query.paid === "1" && (
            <p role="status" className="flex items-center gap-2 rounded-2xl bg-ok/10 px-4 py-3 text-sm text-ok">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="size-5 shrink-0"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="m8 12 3 3 5-6" />
              </svg>
              <span>
                <strong>Plan active.</strong> {ids.length ? "Your product list is saved." : "Choose products below."}
              </span>
            </p>
          )}
          {limit > 0 && ((draft.emailEnabled && !emailEnabled) || (draft.eventsEnabled && !eventsEnabled)) && (
            <p role="status" className="pane px-4 py-3 text-sm">Already a member. Review your notification settings below.</p>
          )}
          <PokemonEditor
            rows
            lead={limit > 0 ? <PokemonNotifications email={user.email} {...devices} /> : undefined}
            // The rows send each pick themselves and keep their own record of what is saved, so the saved picks
            // are not part of the key: reading the page again after a save must not start the rows over.
            key={JSON.stringify([current, limit, add, draft.ids, draft.caps, draft.focus, draft.format, draft.excludedRetailers, draft.excludedRoutes])}
            initialFormat={draft.format}
            current={current}
            saved={ids.slice(0, limit)}
            savedCaps={caps}
            savedExcluded={excludedRetailers}
            savedRoutes={excludedRoutes}
            savedArea={nearby}
            requestedLocal={draft.local}
            requestedArea={draft.nearby}
            requestedRoutes={draft.excludedRoutes}
            requestedExcluded={draft.excludedRetailers}
            requestedCaps={draft.caps}
            limit={limit}
            requestedIds={draft.ids}
            plan={draft.ids.length ? 0 : draft.usd}
            pending={pending}
            notice={limit > 0 && query.saved === "1" ? "saved" : undefined}
            choices={editorChoices(draft.focus, draft.ids)}
            plans={plans}
          />
          {limit > 0 && ids.length > 0 && (
            <Suspense fallback={<RestocksFallback />}>
              <MemberRestocks load={() => pokemonInsights({ ids: ids.slice(0, limit), caps, excludedRetailers, nearby })} />
            </Suspense>
          )}
        </>
      )}
      <Section id="help" group={DASHBOARD_GROUP} icon={<HelpIcon />} title="Help & billing" defaultOpen={false}>
        <nav className="grid grid-cols-2 gap-x-3 gap-y-4 text-sm text-accent sm:grid-cols-3" aria-label="Pokémon account help">
          <Link href="/pokemon/us">Browse stock</Link>
          <Link href="/pokemon/pricing">Compare plans</Link>
          <Link href="/pokemon/us/coverage">Retailers</Link>
          <Link href="/pokemon/help/notifications">Notifications</Link>
          <Link href="/pokemon/help/manage-membership">Membership</Link>
          <Link href="/pokemon/help">Pokémon help</Link>
          <Link href="/refunds">Refunds</Link>
          <Link href="/contact">Contact support</Link>
        </nav>
      </Section>
      {pickup && <DeleteAccountSection email={user.email} pokemonPlan={Boolean(sub)} plan={
        pickup.sub && pickup.plan.key !== "free"
          ? { name: pickup.plan.name, endsAt: pickup.sub.currentPeriodEnd?.toISOString() ?? null, ending: Boolean(pickup.sub.cancelAtPeriodEnd) }
          : null
      } />}
    </div>
  );
}
