import { expect, test } from 'bun:test';
import { createLookupCache } from '../src/lib/lookup-cache';

test('snapshot changes share pending lookups and reuse empty results', async () => {
  const cached = createLookupCache<string[]>(10000);
  let calls = 0;
  let finish!: (value: string[]) => void;
  const lookup = () => {
    calls++;
    return new Promise<string[]>((resolve) => {
      finish = resolve;
    });
  };
  const first = cached('account:country:address', lookup);
  const nextSnapshot = cached('account:country:address', lookup);
  expect(nextSnapshot).toBe(first);
  await Promise.resolve();
  finish([]);
  await first;
  expect(await cached('account:country:address', lookup)).toEqual([]);
  expect(calls).toBe(1);
});

test('refresh bypasses results, failures can be retried, and entries expire or evict', async () => {
  const cached = createLookupCache<number>(10000, 1);
  let calls = 0;
  const load = async () => ++calls;
  expect(await cached('a', load)).toBe(1);
  expect(await cached('a', load, true)).toBe(2);
  expect(await cached('b', load)).toBe(3);
  expect(await cached('a', load)).toBe(4);
  await expect(
    cached('failure', async () => {
      throw new Error('offline');
    }),
  ).rejects.toThrow('offline');
  expect(await cached('failure', load)).toBe(5);
  const expired = createLookupCache<number>(0);
  expect(await expired('a', load)).toBe(6);
  expect(await expired('a', load)).toBe(7);
});
