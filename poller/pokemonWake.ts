// Wake both delivery loops as soon as the restock transaction commits. If
// either channel is busy, its next pass must run before sleeping again.
export function deliveryWake() {
  let pulse = new AbortController();
  return {
    signal: () => pulse.signal,
    notify() {
      const before = pulse;
      pulse = new AbortController();
      before.abort();
    },
  };
}
