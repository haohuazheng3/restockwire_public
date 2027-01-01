import { listings } from "./catalog";

// Follow push links only to an exact SKU still listed in the US catalog.
export function retailerListing(key: string) {
  const listing = listings.find((entry) => entry.key === key);
  if (!listing) return;
  const url = new URL(listing.url);
  if (url.origin === `https://www.${listing.store}.com` && !url.username && !url.password) return listing;
}
