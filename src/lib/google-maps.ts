import type { MapAddress, MapCandidate } from './contact-map';
import { createLookupCache } from './lookup-cache';
import { googlePinLifetime } from './google-pin-cache';

export const GOOGLE_MAP_MAX_ZOOM = 19;

export type GoogleMapController = {
  fit: (rows: MapAddress[]) => void;
  focus: (row: MapAddress) => void;
  zoomBy: (amount: number) => void;
  center: () => { latitude: number; longitude: number } | null;
};
let sdkPromise: Promise<typeof google.maps> | undefined;
let sdkKey = '';
let attempt = 0;
let lastLookup = 0;
const cachedLookup = createLookupCache<MapCandidate[]>(googlePinLifetime);
let lookupQueue: Promise<unknown> = Promise.resolve();

async function withGoogleMapsTimeout<T>(request: Promise<T>, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), 12_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export class GoogleMapsReloadRequiredError extends Error {
  constructor() {
    super(
      'A previous Google Maps key is still loaded. Reload the app window to use your saved key.',
    );
    this.name = 'GoogleMapsReloadRequiredError';
  }
}

export async function loadGoogleMaps(key: string): Promise<typeof google.maps> {
  if (!key.trim()) throw new Error('Enter your Google Maps API key in Map settings.');
  if (sdkKey && sdkKey !== key.trim()) throw new GoogleMapsReloadRequiredError();
  sdkKey = key.trim();
  if (!sdkPromise) {
    sdkPromise = (async () => {
      const scope = window as typeof window & Record<string, unknown>;
      if (!window.google?.maps?.importLibrary) {
        await new Promise<void>((resolve, reject) => {
          const callback = `__contactHistoryGoogleReady${++attempt}`;
          const script = document.createElement('script');
          const finish = (error?: Error) => {
            clearTimeout(timer);
            delete scope[callback];
            if (error) {
              script.remove();
              reject(error);
            } else resolve();
          };
          const timer = setTimeout(
            () =>
              finish(
                new Error(
                  'Google Maps did not load. Check your connection, API key and billing setup.',
                ),
              ),
            12000,
          );
          scope[callback] = () => finish();
          scope.gm_authFailure = () => {
            window.dispatchEvent(new Event('contact-history-google-auth-error'));
            finish(
              new Error(
                'Google Maps rejected the key. Enable Maps JavaScript API and Geocoding API, and check billing and key restrictions.',
              ),
            );
          };
          script.async = true;
          script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key.trim())}&v=weekly&loading=async&callback=${callback}`;
          script.onerror = () =>
            finish(new Error('Could not load Google Maps. Check your connection and try again.'));
          document.head.append(script);
        });
      }
      await withGoogleMapsTimeout(
        Promise.all(['maps', 'marker', 'geocoding'].map((library) => google.maps.importLibrary(library))),
        'Google Maps did not finish loading. Check your internet connection and try again.',
      );
      return google.maps;
    })().catch((error) => {
      sdkPromise = undefined;
      if (!window.google?.maps?.importLibrary) sdkKey = '';
      throw error;
    });
  }
  return sdkPromise;
}

export function googleCandidates(
  results: google.maps.GeocoderResult[],
  now = Date.now(),
): MapCandidate[] {
  return results.slice(0, 5).flatMap((result, index) => {
    const latitude = result.geometry.location.lat(),
      longitude = result.geometry.location.lng();
    if (
      !Number.isFinite(latitude) ||
      Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) ||
      Math.abs(longitude) > 180
    )
      return [];
    return [
      {
        latitude,
        longitude,
        label: result.formatted_address,
        source: 'Google Maps',
        result_type: result.geometry.location_type.toLowerCase(),
        match_type: result.partial_match ? 'partial_match' : 'full_match',
        expires_at: now + googlePinLifetime,
        automatic:
          index === 0 &&
          !result.partial_match &&
          result.geometry.location_type === 'ROOFTOP' &&
          results.length === 1,
      },
    ];
  });
}

export async function geocodeGoogleAddress(
  key: string,
  address: string,
  country: string,
  refresh = false,
  account = '',
): Promise<MapCandidate[]> {
  if (!address.trim() || address.length > 4096)
    throw new Error('Enter an address of up to 4096 characters.');
  if (country && !/^[a-z]{2}$/i.test(country))
    throw new Error('Use a two-letter country code, such as GB or US.');
  // Address identity is independent of snapshot/contact. Keep full Google results
  // in memory only and isolate account, key and country changes.
  const cacheKey = JSON.stringify([
    account,
    key.trim(),
    country.toUpperCase(),
    address.trim().replace(/\s+/g, ' ').toLowerCase(),
  ]);
  return cachedLookup(
    cacheKey,
    () => {
      const request = lookupQueue.then(() => requestGoogleAddress(key, address, country));
      lookupQueue = request.catch(() => {});
      return request;
    },
    refresh,
  );
}

async function requestGoogleAddress(
  key: string,
  address: string,
  country: string,
): Promise<MapCandidate[]> {
  const maps = await loadGoogleMaps(key);
  const delay = Math.max(0, 250 - (Date.now() - lastLookup));
  if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
  lastLookup = Date.now();
  try {
    const response = await withGoogleMapsTimeout(
      new maps.Geocoder().geocode({
        address,
        ...(country ? { componentRestrictions: { country } } : {}),
      }),
      'Google address lookup timed out. Check your internet connection and try again.',
    );
    return googleCandidates(response.results);
  } catch (error) {
    if (String(error).includes('ZERO_RESULTS')) return [];
    if (error instanceof Error && error.message.startsWith('Google address lookup timed out.')) throw error;
    // The SDK's raw errors can include request details. Keep UI errors generic.
    throw new Error(
      'Google address lookup failed. Check your connection, Geocoding API settings and quota.',
    );
  }
}
