// "Near me" turns the device's position into a ZIP area in the browser, from
// the same public ZIP reference points the server uses. The coordinates are
// never sent to this site. Only the resulting ZIP is, as if it had been typed.
type Point = [number, number];
const rad = Math.PI / 180;
// Past this distance from every ZIP area the device is not in the US.
const farthest = 40;

function milesBetween(lat: number, lng: number, [lat2, lng2]: Point) {
  const a = Math.sin((lat2 - lat) * rad / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(lat2 * rad) * Math.sin((lng2 - lng) * rad / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(a));
}

async function read(path: string, signal?: AbortSignal): Promise<Record<string, Point>> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error("ZIP reference unavailable");
  return response.json();
}

export async function nearestZip(lat: number, lng: number, signal?: AbortSignal): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  // public/zip/index.json holds one central point per 3-digit ZIP prefix.
  const prefixes = Object.entries(await read("/zip/index.json", signal))
    .map(([prefix, point]) => ({ prefix, miles: milesBetween(lat, lng, point) }))
    .sort((a, b) => a.miles - b.miles).slice(0, 6);
  const groups = await Promise.all(prefixes.map(p => read("/zip/" + p.prefix + ".json", signal)));
  let best: { zip: string; miles: number } | undefined;
  for (const group of groups) for (const [zip, point] of Object.entries(group)) {
    const miles = milesBetween(lat, lng, point);
    if (!best || miles < best.miles) best = { zip, miles };
  }
  return best && best.miles <= farthest && /^\d{5}$/.test(best.zip) ? best.zip : null;
}
