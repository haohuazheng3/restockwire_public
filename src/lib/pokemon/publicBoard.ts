import { publicNow } from "./publicCycle";
import { inventory, liveEvents } from "./publicRead";
import { listings } from "@/lib/pokemon/catalog";
import type { PublicBoard } from "./liveBoard";
import { publicListing } from "@/app/pokemon/[[...parts]]/publicListing";

/** Only confirmed public observations. An active entry event supersedes an apparently buyable offer. */
export async function publicBoard(): Promise<PublicBoard> {
  const [stock, events] = await Promise.all([inventory(), liveEvents()]);
  const restricted = new Set(events.map((event) => event.listing));
  const now = publicNow();
  const rows = listings.map((item) => {
    const { state, price, at } = publicListing(item, stock, now);
    const blocked = state === "available" && restricted.has(item.key);
    return { key: item.key, state: blocked ? "unknown" : state, price: blocked ? null : price, at: at?.getTime() ?? null };
  });
  return { now, rows };
}
