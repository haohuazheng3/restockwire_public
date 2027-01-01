import { describe, expect, it } from "vitest";
import { pickupLink } from "@/lib/account/pickupLink";
import { partNumbersFor, storesOf, storePath } from "@/lib/apple/catalog";
import { restockPayload } from "@/lib/push/payload";
import { PART_INDEX } from "@/lib/apple/catalog";

describe("paid pickup notification destination", () => {
  const store = storesOf("jp").find(x=>x.slug === "ginza")!;
  const partNumber = partNumbersFor("duo", [], [], "jp")[0];
  const item = PART_INDEX.get(partNumber)!;
  const sent = [{partNumber,storeNumber:store.storeNumber}];
  it("resolves a new phone link, including international SKU slashes", () => {
    const payload = restockPayload({item,store,quote:null},"w");
    const link = new URL(payload.url,"https://restockwire.com");
    expect(link.pathname).toBe("/account");
    const q = Object.fromEntries(link.searchParams);
    expect(pickupLink(q,sent,[])?.url).toBe(payload.data?.buyUrl);
    expect(pickupLink(q,[],[{model:"duo",active:true,storeNumbers:[store.storeNumber],colors:[item.color],storages:[item.storage]}])?.item).toEqual(item);
    expect(pickupLink(q,[],[])).toBeNull();
    expect(pickupLink({...q,part:"not-watched"},sent,[])).toBeNull();
    expect(pickupLink({...q,store:"other"},sent,[])).toBeNull();
  });
  it("accepts an older localized store path only for a matching member", () => {
    const q = {from:"push",pickup:storePath(store).replace("/jp/", "/ja-jp/")};
    expect(pickupLink(q,sent,[])?.store).toEqual(store);
    expect(pickupLink(q,[],[])).toBeNull();
    expect(pickupLink({...q,from:"home"},sent,[])).toBeNull();
  });
});
