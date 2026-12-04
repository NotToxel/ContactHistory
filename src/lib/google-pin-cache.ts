import type { MapLocation } from './contact-map';
import { readStoredJson, removeStoredValue, writeStoredValue } from './storage';

const storageKey = 'contact-history:google-pins';
export const googlePinLifetime = 29 * 86400000;

type CachedPin = {
  account: string;
  addressKey: string;
  latitude: number;
  longitude: number;
  expiresAt: number;
  manual: boolean;
};

function writePins(pins: CachedPin[]): void {
  if (pins.length) writeStoredValue(storageKey, JSON.stringify(pins));
  else removeStoredValue(storageKey);
}

function readPins(): CachedPin[] {
  const stored = readStoredJson(storageKey);
  const now = Date.now();
  const pins = Array.isArray(stored)
    ? stored.filter((pin): pin is CachedPin =>
        pin &&
        typeof pin.account === 'string' &&
        typeof pin.addressKey === 'string' &&
        Number.isFinite(pin.latitude) && Math.abs(pin.latitude) <= 90 &&
        Number.isFinite(pin.longitude) && Math.abs(pin.longitude) <= 180 &&
        Number.isFinite(pin.expiresAt) && pin.expiresAt > now &&
        pin.expiresAt <= now + googlePinLifetime,
      )
    : [];
  if (Array.isArray(stored) && stored.length !== pins.length) writePins(pins);
  return pins;
}

export function pruneGooglePins(): void {
  readPins();
}

export function loadGooglePins(account: string): Record<string, MapLocation> {
  return Object.fromEntries(
    readPins().filter((pin) => pin.account === account).map((pin) => [
      pin.addressKey,
      {
        latitude: pin.latitude,
        longitude: pin.longitude,
        expires_at: pin.expiresAt,
        source: pin.manual ? 'Google Maps · manual correction' : 'Google Maps · cached pin',
        label: 'Cached Google Maps pin',
      },
    ]),
  );
}

export function cacheGooglePin(account: string, addressKey: string, location: MapLocation | null): void {
  const pins = readPins().filter((pin) => pin.account !== account || pin.addressKey !== addressKey);
  if (location?.expires_at && location.expires_at > Date.now()) {
    pins.push({
      account,
      addressKey,
      latitude: location.latitude,
      longitude: location.longitude,
      expiresAt: location.expires_at,
      manual: location.source.includes('manual correction'),
    });
  }
  writePins(pins);
}
