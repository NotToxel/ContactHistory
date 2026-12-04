import { expect, test } from 'bun:test';
import { cacheGooglePin, loadGooglePins, pruneGooglePins } from '../src/lib/google-pin-cache';

test('Google pin coordinates survive a fresh load, stay account scoped and expire', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  try {
    const pin = {
      latitude: 51.5,
      longitude: -0.1,
      label: 'Provider response address',
      source: 'Google Maps · manual correction',
      expires_at: Date.now() + 60000,
    };
    cacheGooglePin('account-a', 'address', pin);
    expect(loadGooglePins('account-a').address).toMatchObject({
      latitude: pin.latitude,
      longitude: pin.longitude,
      expires_at: pin.expires_at,
      source: pin.source,
    });
    expect(loadGooglePins('account-b')).toEqual({});
    expect([...storage.values()].join()).not.toContain(pin.label);

    cacheGooglePin('account-a', 'address', null);
    expect(loadGooglePins('account-a')).toEqual({});
    cacheGooglePin('account-a', 'address', pin);
    for (const [key, value] of storage) {
      storage.set(key, value.replace(String(pin.expires_at), String(Date.now() - 1)));
    }
    pruneGooglePins();
    expect(storage.size).toBe(0);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
