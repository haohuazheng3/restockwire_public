// What the checkout request answered, for the plan buttons and for the hand-off
// right after sign-in. A session that is gone or an existing membership is
// "stale": the caller reloads the account view instead of showing an error.
export type CheckoutAnswer = { stale: true } | { url: string } | { error: string };

export async function readCheckout(response: Pick<Response, "status" | "ok" | "json">): Promise<CheckoutAnswer> {
  if (response.status === 401 || response.status === 409) return { stale: true };
  const result = await response.json();
  return response.ok && typeof result?.url === "string" && result.url
    ? { url: result.url }
    : { error: typeof result?.error === "string" ? result.error : "" };
}

// After the code is verified, only a checkout address opens payment. Anything
// else leaves the visitor on the account view with their selection saved.
export function deferredReason(answer: CheckoutAnswer) {
  return "url" in answer ? undefined : "stale" in answer ? "member" : "unconfirmed";
}
