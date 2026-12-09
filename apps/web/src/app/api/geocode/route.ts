import type { NextRequest } from 'next/server';
import { isMapShareLink, parseLatLng } from '@whats-poppin/shared';

// Address → coordinates for the pop-up form.
// Uses Google Geocoding when GOOGLE_MAPS_API_KEY is set (best for Hebrew addresses),
// otherwise OpenStreetMap Nominatim (free, no key).
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get('q')?.trim();
  const country = (request.nextUrl.searchParams.get('country') ?? 'IL').toUpperCase();
  if (!q || q.length < 3 || q.length > 200) return Response.json({ error: 'bad_query' }, { status: 400 });

  // A map link or coordinates (kibbutzim and places without a street address): no lookup needed.
  const point = parseLatLng(q) ?? (isMapShareLink(q) ? await followShareLink(q) : null);
  if (point) return Response.json({ ...point, label: '', point: true });
  if (isMapShareLink(q)) return Response.json({ error: 'not_found' }, { status: 404 });

  try {
    const result = process.env.GOOGLE_MAPS_API_KEY ? await google(q, country) : await nominatim(q, country);
    if (!result) return Response.json({ error: 'not_found' }, { status: 404 });
    return Response.json(result);
  } catch {
    return Response.json({ error: 'failed' }, { status: 502 });
  }
}

async function google(q: string, country: string) {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('address', q);
  url.searchParams.set('components', `country:${country}`);
  url.searchParams.set('language', 'he');
  url.searchParams.set('key', process.env.GOOGLE_MAPS_API_KEY!);
  const res = await fetch(url, { cache: 'no-store' });
  const data = (await res.json()) as { results?: { formatted_address: string; geometry: { location: { lat: number; lng: number } } }[] };
  const hit = data.results?.[0];
  return hit ? { lat: hit.geometry.location.lat, lng: hit.geometry.location.lng, label: hit.formatted_address } : null;
}

async function nominatim(q: string, country: string) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', q);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '1');
  url.searchParams.set('countrycodes', country.toLowerCase());
  url.searchParams.set('accept-language', 'he');
  const res = await fetch(url, { cache: 'no-store', headers: { 'User-Agent': 'WhatsPoppin/1.0 (pop-up directory; geocoding for submissions)' } });
  const data = (await res.json()) as { lat: string; lon: string; display_name: string }[];
  const hit = data[0];
  return hit ? { lat: Number(hit.lat), lng: Number(hit.lon), label: hit.display_name } : null;
}

/** Short share links (maps.app.goo.gl, waze.com/ul/...) only say where they point after a redirect. */
async function followShareLink(link: string) {
  try {
    let url = link.trim();
    for (let hop = 0; hop < 5; hop++) {
      const point = parseLatLng(url);
      if (point) return point;
      if (!isMapShareLink(url)) return null; // never follow a redirect to another kind of site
      const res = await fetch(url, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(5000) });
      const next = res.headers.get('location');
      if (!next) {
        // Some pages put the place in the HTML instead of a redirect.
        const html = res.ok ? (await res.text()).slice(0, 200_000) : '';
        const m = /(@-?\d{1,2}\.\d+,-?\d{1,3}\.\d+)|(!3d-?\d{1,2}\.\d+!4d-?\d{1,3}\.\d+)/.exec(html);
        return m ? parseLatLng(m[0]) : null;
      }
      url = new URL(next, url).toString();
      // Google's cookie page wraps the real address: consent.google.com/?continue=<maps link>
      const cont = new URL(url).searchParams.get('continue');
      if (cont) url = cont;
    }
  } catch {
    /* unreachable or slow: treat as not found */
  }
  return null;
}
