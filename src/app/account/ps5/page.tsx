import { redirect } from "next/navigation";
import { ensureUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { psAccount, planName } from "@/lib/ps5/catalog";
import { member, entitled } from "@/lib/ps5/store";
import { placeByKey, locationName } from "@/lib/ps5/places";
import { Dashboard } from "@/components/ps5/Dashboard";
import { DeleteAccountSection } from "@/components/account/DeleteAccountSection";
import { SignOutButton } from "@/components/account/SignOutButton";
import { Identify } from "@/components/account/Identify";
import { Suspense } from "react";
import { MemberRestocks, RestocksFallback } from "@/components/account/RestockInsights";
import { ps5Insights } from "@/lib/ps5/memberRestocks";
import "@/components/ps5/ps5.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "My PS5 alerts", robots: { index: false, follow: false } };
export default async function Page({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const [user, q] = await Promise.all([ensureUser(), searchParams]);
  if (!user) redirect("/?signin=1&next=" + encodeURIComponent(psAccount + (q.paid === "1" ? "?paid=1" : "")));
  const { sub, settings } = await member(user.id);
  const active = entitled(sub);
  const local = (settings?.rules.stores ?? []).map((key) => {
    const p = placeByKey.get(key);
    return p ? locationName(p) : key;
  });
  const plan = sub
    ? {
        usd: sub.usd,
        next: sub.next_usd,
        active,
        status: sub.status,
        canceling: sub.canceling,
        renewal: sub.until_at.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        }),
      }
    : undefined;
  return (
    <div className="ps5 ps-main ps-account">
      <Identify userRef={user.id} email={user.email} />
      <div className="ps-between">
        <div className="min-w-0">
          <h1>My PS5 alerts</h1>
          <p className="ps-small truncate">{user.email}</p>
        </div>
        <SignOutButton destination="/ps5" />
      </div>
      <Dashboard
        paid={q.paid === "1"}
        plan={plan}
        settings={settings}
        local={local}
        email={user.email}
        publicKey={env.vapidPublicKey()}
      />
      {sub && active && settings && (
        <Suspense fallback={<RestocksFallback />}>
          <MemberRestocks load={() => ps5Insights(settings.rules, sub.usd)} />
        </Suspense>
      )}
      <div className="ps-between">
        <a href="/ps5" className="ps-link">
          PS5 Live
        </a>
        <a href="/ps5/help" className="ps-link">
          Help
        </a>
      </div>
      <DeleteAccountSection
        email={user.email}
        plan={
          sub && active
            ? { name: "PS5 " + planName(sub.usd), endsAt: sub.until_at.toISOString(), ending: sub.canceling }
            : null
        }
        pokemonPlan={false}
      />
    </div>
  );
}
