'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { LAUNCH_CITIES } from '@whats-poppin/shared';
import { useI18n } from './i18n-client';
import type { Place } from './data';

/**
 * Where the visitor is, for "near me" sorting. Either their GPS position (only after they tap
 * "use my location"), a city they picked, or nothing. Remembered in this browser only.
 */
export type LocationState =
  | { kind: 'unset' }
  | { kind: 'locating' }
  | { kind: 'gps'; place: Place }
  | { kind: 'city'; place: Place; citySlug: string; name?: { he: string; en: string } }
  | { kind: 'everywhere' }
  | { kind: 'denied' };

interface LocationContextValue {
  state: LocationState;
  /** Coordinates to sort by, or null. */
  place: Place | null;
  /** "המיקום שלי" / "תל אביב-יפו" / null */
  label: string | null;
  ready: boolean;
  requestGps: () => void;
  chooseCity: (slug: string) => void;
  /** Any locality (from the full list), with its own coordinates and names. */
  choosePlace: (p: { slug: string; lat: number; lng: number; he: string; en: string }) => void;
  chooseEverywhere: () => void;
}

const KEY = 'wp.location';
const LocationContext = createContext<LocationContextValue | null>(null);

function load(): LocationState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { kind: 'unset' };
    const saved = JSON.parse(raw) as LocationState;
    if (saved.kind === 'gps' || saved.kind === 'city' || saved.kind === 'everywhere') return saved;
  } catch {}
  return { kind: 'unset' };
}

function save(state: LocationState) {
  try {
    if (state.kind === 'gps' || state.kind === 'city' || state.kind === 'everywhere') {
      localStorage.setItem(KEY, JSON.stringify(state));
    }
  } catch {}
}

/** Meters between two points (good enough for "did they move?"). */
function metersBetween(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** Smaller moves are ignored, so walking around doesn't reload every list. */
const MOVE_THRESHOLD_M = 150;
const GPS_OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 };

/** True only if the visitor already allowed location, so a refresh never pops a permission prompt. */
async function gpsAllowed(): Promise<boolean> {
  try {
    const status = await navigator.permissions?.query({ name: 'geolocation' });
    return status?.state === 'granted';
  } catch {
    return false;
  }
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LocationState>({ kind: 'unset' });
  const [ready, setReady] = useState(false);
  const { t, city, lang } = useI18n();

  const update = useCallback((next: LocationState) => {
    setState(next);
    save(next);
  }, []);

  /** A new GPS fix: replace the saved one when it moved enough (or when we had none). */
  const applyFix = useCallback((pos: GeolocationPosition) => {
    const fresh: Place = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    setState((prev) => {
      if (prev.kind === 'gps' && metersBetween(prev.place, fresh) < MOVE_THRESHOLD_M) return prev;
      // The visitor picked a city or "everywhere" meanwhile: respect that.
      if (prev.kind === 'city' || prev.kind === 'everywhere') return prev;
      const next: LocationState = { kind: 'gps', place: fresh };
      save(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const saved = load();
    setState(saved);
    setReady(true);
    // A saved GPS position may be days old: quietly ask the device again (no prompt).
    if (saved.kind === 'gps' && 'geolocation' in navigator) {
      void gpsAllowed().then((ok) => {
        if (ok) navigator.geolocation.getCurrentPosition(applyFix, () => undefined, GPS_OPTIONS);
      });
    }
  }, [applyFix]);

  // While we use the device location, follow the visitor as they move (only when the tab is visible).
  const following = state.kind === 'gps';
  useEffect(() => {
    if (!following || !('geolocation' in navigator)) return;
    let id: number | null = null;
    const start = () => {
      if (id === null && document.visibilityState === 'visible') id = navigator.geolocation.watchPosition(applyFix, () => undefined, GPS_OPTIONS);
    };
    const stop = () => {
      if (id !== null) navigator.geolocation.clearWatch(id);
      id = null;
    };
    const onVisibility = () => (document.visibilityState === 'visible' ? start() : stop());
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [following, applyFix]);

  const requestGps = useCallback(() => {
    if (!('geolocation' in navigator)) {
      update({ kind: 'denied' });
      return;
    }
    // Always ask the device for a fresh position. If we already have one, keep showing it meanwhile.
    setState((prev) => (prev.kind === 'gps' ? prev : { kind: 'locating' }));
    navigator.geolocation.getCurrentPosition(
      (pos) => update({ kind: 'gps', place: { lat: pos.coords.latitude, lng: pos.coords.longitude } }),
      () => setState((prev) => (prev.kind === 'gps' ? prev : { kind: 'denied' })),
      GPS_OPTIONS,
    );
  }, [update]);

  const chooseCity = useCallback(
    (slug: string) => {
      const city = LAUNCH_CITIES.find((c) => c.slug === slug);
      if (city) update({ kind: 'city', citySlug: slug, place: { lat: city.lat, lng: city.lng } });
    },
    [update],
  );

  const choosePlace = useCallback(
    (p: { slug: string; lat: number; lng: number; he: string; en: string }) =>
      update({ kind: 'city', citySlug: p.slug, place: { lat: p.lat, lng: p.lng }, name: { he: p.he, en: p.en } }),
    [update],
  );

  const chooseEverywhere = useCallback(() => update({ kind: 'everywhere' }), [update]);

  const value = useMemo<LocationContextValue>(() => {
    const place = state.kind === 'gps' || state.kind === 'city' ? state.place : null;
    const label =
      state.kind === 'gps' ? t('location.myLocation') : state.kind === 'city' ? city(state.citySlug, (lang === 'en' ? state.name?.en : state.name?.he) ?? state.citySlug) : state.kind === 'everywhere' ? t('cities.all') : null;
    return { state, place, label, ready, requestGps, chooseCity, choosePlace, chooseEverywhere };
  }, [state, ready, requestGps, chooseCity, choosePlace, chooseEverywhere, t, city, lang]);

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>;
}

export function useLocation(): LocationContextValue {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error('useLocation must be used inside <LocationProvider>');
  return ctx;
}
