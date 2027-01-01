"use client";

import { HandleSSOCallback, useClerk, useSession } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { endSocialLogin, readSocialLogin } from "@/lib/pokemon/social";
import { authMode } from "@/lib/pokemon/referral";
import { track } from "@/lib/track";

export function SocialCallback({ flow, cancelled }: { flow: string; cancelled: boolean }) {
  const { isLoaded, isSignedIn, session } = useSession();
  const clerk = useClerk();
  const [draft, setDraft] = useState<ReturnType<typeof readSocialLogin>>(null);
  const [failed, setFailed] = useState(false);
  const finished = useRef(false);

  const stop = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    endSocialLogin();
    setFailed(true);
  }, []);

  const finish = useCallback((sessionId: string) => {
    if (finished.current) return;
    const saved = readSocialLogin(flow);
    if (!saved) return stop();
    finished.current = true;
    endSocialLogin();
    track("pokemon_social_complete", {
      provider: saved.provider,
      mode: authMode(sessionId, clerk.client?.signUp?.createdSessionId, clerk.client?.signIn?.createdSessionId),
    });
    window.location.replace(saved.next);
  }, [clerk, flow, stop]);

  useEffect(() => {
    const start = window.setTimeout(() => {
      const saved = readSocialLogin(flow);
      setDraft(saved);
      if (!saved || cancelled) stop();
    }, 0);
    // A rejected challenge or a blocked SDK must never trap someone here.
    const timeout = window.setTimeout(stop, 60000);
    return () => { clearTimeout(start); clearTimeout(timeout); };
  }, [flow, cancelled, stop]);

  useEffect(() => {
    if (!draft || !isLoaded || !isSignedIn) return;
    const timer = window.setTimeout(session.currentTask ? stop : () => finish(session.id), 0);
    return () => clearTimeout(timer);
  }, [draft, isLoaded, isSignedIn, session?.currentTask, session?.id, finish, stop]);

  return (
    <section className="pane mx-auto my-14 max-w-sm space-y-4 p-6 text-center">
      <h1 className="text-xl font-semibold" role="status">{failed ? "Sign-in interrupted" : "Signing you in…"}</h1>
      {!failed && draft && isLoaded && !isSignedIn && (
        <HandleSSOCallback
          navigateToApp={({ session }) => session && !session.currentTask ? finish(session.id) : stop()}
          navigateToSignIn={stop}
          navigateToSignUp={stop}
        />
      )}
      <button type="button" className="btn btn-ghost w-full" onClick={() => {
        stop();
        window.location.replace("/?signin=1&next=" + encodeURIComponent(draft?.next ?? "/pokemon/setup"));
      }}>
        Use email instead
      </button>
    </section>
  );
}
