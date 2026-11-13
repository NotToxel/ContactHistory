import { expect, test } from 'bun:test';
import {
  googleCandidates,
  geocodeGoogleAddress,
  loadGoogleMaps,
  GoogleMapsReloadRequiredError,
} from '../src/lib/google-maps';

const result = (overrides: Record<string, unknown> = {}) =>
  ({
    formatted_address: '10 Example Road, London',
    geometry: { location: { lat: () => 51.5, lng: () => -0.1 }, location_type: 'ROOFTOP' },
    partial_match: false,
    ...overrides,
  }) as unknown as google.maps.GeocoderResult;

test('corrected keys require a fresh window, while the loaded key can be reused without another SDK load', async () => {
  const priorWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const imports: string[] = [];
  const requests: unknown[] = [];
  const maps = {
    Geocoder: class {
      async geocode(request: unknown) {
        requests.push(request);
        return { results: [result()] };
      }
    },
    importLibrary: async (name: string) => {
      imports.push(name);
      return {};
    },
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { google: { maps } } });
  const priorGoogle = Object.getOwnPropertyDescriptor(globalThis, 'google');
  Object.defineProperty(globalThis, 'google', { configurable: true, value: { maps } });
  try {
    expect(await loadGoogleMaps('synthetic-first-key')).toBe(maps);
    expect(await loadGoogleMaps(' synthetic-first-key ')).toBe(maps);
    expect(imports).toEqual(['maps', 'marker', 'geocoding']);
    const failure = await loadGoogleMaps('synthetic-corrected-key').catch((error) => error);
    expect(failure).toBeInstanceOf(GoogleMapsReloadRequiredError);
    expect(failure.message).toContain('Reload the app window');
    expect(failure.message).not.toContain('synthetic-first-key');
    expect(failure.message).not.toContain('synthetic-corrected-key');
    expect(await loadGoogleMaps('synthetic-first-key')).toBe(maps);
    expect(imports).toHaveLength(3);
    const first = geocodeGoogleAddress('synthetic-first-key', '10 Example Road', 'gb', false, 'a');
    const overlapping = geocodeGoogleAddress(
      'synthetic-first-key',
      ' 10  example road ',
      'GB',
      false,
      'a',
    );
    expect(await first).toEqual(await overlapping);
    expect(requests).toHaveLength(1);
    await geocodeGoogleAddress('synthetic-first-key', '10 Example Road', 'GB', false, 'a');
    expect(requests).toHaveLength(1);
    await geocodeGoogleAddress('synthetic-first-key', '10 Example Road', 'GB', true, 'a');
    expect(requests).toHaveLength(2);
    await geocodeGoogleAddress('synthetic-first-key', '10 Example Road', 'US', false, 'a');
    await geocodeGoogleAddress('synthetic-first-key', '10 Example Road', 'GB', false, 'b');
    expect(requests).toHaveLength(4);
  } finally {
    if (priorWindow) Object.defineProperty(globalThis, 'window', priorWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (priorGoogle) Object.defineProperty(globalThis, 'google', priorGoogle);
    else Reflect.deleteProperty(globalThis, 'google');
  }
});
test('Google candidates are temporary, precise matches can be automatic, and ambiguous matches need strict review', () => {
  const candidate = googleCandidates([result()], 1000)[0];
  expect(candidate.automatic).toBe(true);
  expect(candidate.source).toStartWith('Google Maps');
  expect(candidate.expires_at).toBe(1000 + 29 * 86400000);
  expect(googleCandidates([result({ partial_match: true })])[0].automatic).toBe(false);
  expect(googleCandidates([result(), result()]).every((item) => !item.automatic)).toBe(true);
  expect(
    googleCandidates([
      result({ geometry: { location: { lat: () => 91, lng: () => 0 }, location_type: 'ROOFTOP' } }),
    ]),
  ).toEqual([]);
});
