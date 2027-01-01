import { redirect } from "next/navigation";
import { ensureUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { goldAccount, goldRoot, planName } from "@/lib/gold/catalog";
import { helpRoot } from "@/lib/gold/paths";
import { boards } from "@/lib/liveBoards";
import { member, entitled } from "@/lib/gold/store";
import { national } from "@/lib/gold/snapshot";
import { Dashboard } from "@/components/gold/Dashboard";
import { DeleteAccountSection } from "@/components/account/DeleteAccountSection";
import { SignOutButton } from "@/components/account/SignOutButton";
import { Identify } from "@/components/account/Identify";
import { Suspense } from "react";
import { MemberRestocks, RestocksFallback } from "@/components/account/RestockInsights";
import { goldInsights } from "@/lib/gold/memberRestocks";
import "@/components/ps5/ps5.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "My gold alerts", robots: { index: false, follow: false } };
export default async function Page({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const [user, q] = await Promise.all([ensureUser(), searchParams]);
  if (!user) redirect("/?signin=1&next=" + encodeURIComponent(goldAccount + (q.paid === "1" ? "?paid=1" : "")));
  // The lowest prices only put dollars on a limit. The page is the same without them.
  const [{ sub, settings }, base] = await Promise.all([
    member(user.id),
    national()
      .then((view) => view.base)
      .catch(() => ({})),
  ]);
  const active = entitled(sub);
  const plan = sub
    ? {
        usd: sub.usd,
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
          <h1>My gold alerts</h1>
          <p className="ps-small truncate">{user.email}</p>
        </div>
        <SignOutButton destination="/gold" />
      </div>
      <Dashboard
        paid={q.paid === "1"}
        plan={plan}
        settings={settings}
        email={user.email}
        publicKey={env.vapidPublicKey()}
        base={base}
      />
      {sub && active && settings && (
        <Suspense fallback={<RestocksFallback />}>
          <MemberRestocks load={() => goldInsights(settings.rules)} />
        </Suspense>
      )}
      <div className="ps-between">
        <a href={goldRoot} className="ps-link">
          {boards.gold.label}
        </a>
        <a href={helpRoot} className="ps-link">
          Help
        </a>
      </div>
      <DeleteAccountSection
        email={user.email}
        plan={
          sub && active
            ? { name: "Costco gold " + planName(sub.usd), endsAt: sub.until_at.toISOString(), ending: sub.canceling }
            : null
        }
        pokemonPlan={false}
      />
    </div>
  );
}
