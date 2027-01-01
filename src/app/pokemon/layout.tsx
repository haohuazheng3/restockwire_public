"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { aiReferral, setupClick } from "@/lib/pokemon/referral";
import { track } from "@/lib/track";

// This layout stays mounted across stock pages. Count an AI arrival once on
// entry, and distinguish a tap on a setup link from the wizard actually loading.
export default function PokemonLayout({ children }: { children: ReactNode }) {
  const entered = useRef(false);
  useEffect(() => {
    if (!entered.current) {
      entered.current = true;
      const navigation = window.performance?.getEntriesByType?.("navigation")[0] as
        PerformanceNavigationTiming | undefined;
      if (
        navigation?.type === "navigate" &&
        navigation.name.split("#")[0] === location.href.split("#")[0] &&
        location.pathname !== "/pokemon/sso-callback"
      ) {
        const referral = aiReferral(location.search, document.referrer);
        if (referral) track("pokemon_ai_referral", referral);
      }
    }
    function clicked(event: MouseEvent) {
      const a = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement)) return;
      const props = setupClick(a, location.origin);
      if (props) track("pokemon_setup_click", props);
    }
    document.addEventListener("click", clicked, true);
    return () => document.removeEventListener("click", clicked, true);
  }, []);
  return children;
}
