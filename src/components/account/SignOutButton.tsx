"use client";
import { useClerk } from "@clerk/nextjs";
import { useT } from "@/components/i18n/LangProvider";
/** Back to the home page of the person's language ("/" in English). */
export function SignOutButton({ destination }: { destination?: "/pokemon" | "/ps5" | "/gpu" | "/gold" }) {
  const { signOut } = useClerk();
  const d = useT().account;
  const home = "/";
  return <button className="btn btn-ghost btn-sm" onClick={() => signOut({ redirectUrl: destination ?? home })}>{d.signOut}</button>;
}
