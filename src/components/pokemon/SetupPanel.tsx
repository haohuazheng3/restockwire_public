"use client";

import { useState } from "react";
import { PokemonEditor } from "@/app/account/pokemon/PokemonEditor";
import { plans } from "@/lib/pokemon/catalog";
import { resumeSelection } from "@/lib/pokemon/draft";
import { editorChoices } from "@/lib/pokemon/ordering";
import { setupState, type SetupAccess, type SetupState } from "@/lib/pokemon/setup";
import { PokemonSetup } from "./PokemonSetup";

type Props = {
  href: string;
  access: SetupAccess;
  previous?: SetupState;
  onChange: (value: SetupState) => void;
  reload: (authenticated?: boolean) => void;
  close: () => void;
};

export function SetupPanel({ href, access, previous, onChange, reload, close }: Props) {
  const { account } = access;
  const [saved, setSaved] = useState<number | null>(null);
  const [initial] = useState(() => {
    const query = Object.fromEntries(new URL(href, "https://restockwire.com").searchParams);
    return previous ?? (account && !account.subscribed
      ? resumeSelection(query, account.draft) ?? setupState(query, account.ids, account.caps, account.excludedRetailers, account.excludedRoutes)
      : setupState(query));
  });
  if (account?.subscribed) return (
    <div className={"pokemon-stage min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-7" +
      (saved !== null || !account.limit ? " pokemon-confirmation" : "")}>
      {saved !== null ? (
        <div className="flex flex-col items-center gap-4 py-10 text-center">
          <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-ok/10 text-2xl text-ok">✓</span>
          <p role="status" className="text-lg font-semibold">{saved ? "Alerts saved" : "No products selected. Your subscription continues."}</p>
          <button type="button" className="btn btn-primary" onClick={close}>Done</button>
        </div>
      ) : account.limit ? (
        <PokemonEditor
          initialFormat={initial.format}
          current={null}
          saved={account.ids.slice(0, account.limit)}
          savedCaps={account.caps}
          savedExcluded={account.excludedRetailers}
          savedRoutes={account.excludedRoutes}
          savedArea={account.nearby}
          requestedArea={initial.nearby}
          requestedLocal={initial.local}
          requestedRoutes={initial.excludedRoutes}
          requestedExcluded={initial.excludedRetailers}
          requestedCaps={initial.caps}
          requestedIds={initial.ids}
          limit={account.limit}
          renewalLimit={account.renewalLimit}
          plan={0}
          pending={false}
          choices={editorChoices(initial.focus, initial.ids)}
          plans={plans}
          onSaved={setSaved}
        />
      ) : <p role="status" className="text-sm">Check your membership before adding products.</p>}
      <a href="/account/pokemon" className="flex min-h-11 items-center justify-center text-sm text-accent">Notifications &amp; billing →</a>
    </div>
  );

  return (
    <PokemonSetup
      initial={initial}
      signed={!!account}
      dialog={{
        onChange,
        onRefresh: () => reload(),
        onAuthenticated: () => reload(true),
      }}
    />
  );
}
