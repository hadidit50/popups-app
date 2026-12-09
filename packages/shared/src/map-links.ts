// Turning what people paste into a point on the map: "32.1, 34.8", Google Maps links, Waze links.
// Useful where there is no street address (kibbutzim, moshavim, open areas).

export interface LatLng {
  lat: number;
  lng: number;
}

const valid = (lat: number, lng: number): LatLng | null =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat, lng } : null;

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

/** Waze "ul/h<geohash>" links encode the point as a geohash. */
export function decodeGeohash(hash: string): LatLng | null {
  let even = true;
  const lat = [-90, 90];
  const lng = [-180, 180];
  for (const ch of hash.toLowerCase()) {
    const v = BASE32.indexOf(ch);
    if (v < 0) return null;
    for (let bit = 4; bit >= 0; bit--) {
      const range = even ? lng : lat;
      const mid = (range[0] + range[1]) / 2;
      if ((v >> bit) & 1) range[0] = mid;
      else range[1] = mid;
      even = !even;
    }
  }
  return valid((lat[0] + lat[1]) / 2, (lng[0] + lng[1]) / 2);
}

/**
 * A point from text, or null. Understands:
 *  "32.0853, 34.7818" · "32.0853 34.7818" · geo:32.08,34.78
 *  google.com/maps/@32.08,34.78,15z · ...?q=32.08,34.78 · ...!3d32.08!4d34.78 · ll= / query= / destination=
 *  waze.com/ul?ll=32.08,34.78 · waze.com/ul/hsv8wrv... (geohash)
 */
export function parseLatLng(input: string): LatLng | null {
  let s = input.trim();
  if (!s) return null;
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep as is */
  }
  const num = String.raw`(-?\d{1,2}\.\d+)`;
  const lngNum = String.raw`(-?\d{1,3}\.\d+)`;
  const patterns = [
    new RegExp(String.raw`!3d${num}!4d${lngNum}`), // exact place pin in Google links
    new RegExp(String.raw`[?&](?:q|ll|query|destination|daddr|center)=(?:loc:)?${num}\s*,\s*${lngNum}`),
    new RegExp(String.raw`@${num},${lngNum}`),
    new RegExp(String.raw`^geo:${num},${lngNum}`),
    new RegExp(String.raw`^${num}\s*[,\s]\s*${lngNum}$`),
  ];
  for (const re of patterns) {
    const m = re.exec(s);
    if (m) {
      const p = valid(Number(m[1]), Number(m[2]));
      if (p) return p;
    }
  }
  const waze = /waze\.com\/ul\/h([0-9a-z]{5,12})/i.exec(s);
  if (waze) return decodeGeohash(waze[1]);
  return null;
}

/** Short share links we may open on the server to read where they point (nothing else is fetched). */
export function isMapShareLink(input: string): boolean {
  try {
    const u = new URL(input.trim());
    return u.protocol === 'https:' && ['maps.app.goo.gl', 'goo.gl', 'maps.google.com', 'www.google.com', 'google.com', 'waze.com', 'www.waze.com', 'ul.waze.com'].includes(u.hostname);
  } catch {
    return false;
  }
}

/** True for anything that looks like a link or coordinates rather than a street address. */
export function looksLikeMapPoint(input: string): boolean {
  return parseLatLng(input) !== null || isMapShareLink(input);
}
