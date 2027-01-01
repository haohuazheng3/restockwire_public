// The editor gets its eight configurations from the server. Browsers only
// need this store list for the initial country and the distance picker.
import raw from "../../../data/apple/stores.json";
import { usStoreFrom, type RawUsStore } from "./catalog-core";

export const STORES = (raw as RawUsStore[]).map(usStoreFrom);
export const STORE_INDEX = new Map(STORES.map((s) => [s.storeNumber, s]));
