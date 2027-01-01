import { redirect } from "next/navigation";
import { ensureUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { gpuAccount, gpuRoot, planName } from "@/lib/gpu/catalog";
import { helpRoot } from "@/lib/gpu/paths";
import { boards } from "@/lib/liveBoards";
import { member, entitled } from "@/lib/gpu/store";
import { Dashboard } from "@/components/gpu/Dashboard";
import { DeleteAccountSection } from "@/components/account/DeleteAccountSection";
import { SignOutButton } from "@/components/account/SignOutButton";
import { Identify } from "@/components/account/Identify";
import { Suspense } from "react";
import { MemberRestocks, RestocksFallback } from "@/components/account/RestockInsights";
import { gpuInsights } from "@/lib/gpu/memberRestocks";
import "@/components/ps5/ps5.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "My graphics card alerts", robots: { index: false, follow: false } };
export default async function Page({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const [user, q] = await Promise.all([ensureUser(), searchParams]);
  if (!user) redirect("/?signin=1&next=" + encodeURIComponent(gpuAccount + (q.paid === "1" ? "?paid=1" : "")));
  const { sub, settings } = await member(user.id);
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
          <h1>My graphics card alerts</h1>
          <p className="ps-small truncate">{user.email}</p>
        </div>
        <SignOutButton destination="/gpu" />
      </div>
      <Dashboard
        paid={q.paid === "1"}
        plan={plan}
        settings={settings}
        email={user.email}
        publicKey={env.vapidPublicKey()}
      />
      {sub && active && settings && (
        <Suspense fallback={<RestocksFallback />}>
          <MemberRestocks load={() => gpuInsights(settings.rules, sub.usd)} />
        </Suspense>
      )}
      <div className="ps-between">
        <a href={gpuRoot} className="ps-link">
          {boards.gpu.label}
        </a>
        <a href={helpRoot} className="ps-link">
          Help
        </a>
      </div>
      <DeleteAccountSection
        email={user.email}
        plan={
          sub && active
            ? { name: "Graphics card " + planName(sub.usd), endsAt: sub.until_at.toISOString(), ending: sub.canceling }
            : null
        }
        pokemonPlan={false}
      />
    </div>
  );
}
