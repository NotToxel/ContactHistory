import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { api, type AccountHealth } from '../src/lib/ipc';
import { refreshAccountHealth } from '../src/app/actions/accounts';

afterEach(() => mock.restore());

function context() {
  return {
    selected: { id: 'first', subject: 'first', email: 'first@example.test' } as
      { id: string; subject: string; email: string } | undefined,
    accountHealth: null as AccountHealth | null,
    accountHealthError: '',
    accountHealthRequest: 0,
    connected: false,
  };
}

const status: AccountHealth = {
  connected: true,
  last_capture: '2026-11-10T10:00:00Z',
  last_successful_check: '2026-11-11T10:00:00Z',
  last_change_captured: '2026-11-10T10:00:00Z',
};

it('retains separate successful-check and changed-snapshot dates', async () => {
  spyOn(api, 'health').mockResolvedValue(status);
  const ctx = context();
  await refreshAccountHealth.call(ctx);
  expect(ctx.accountHealth).toEqual(status);
  expect(ctx.connected).toBe(true);
});

it('ignores status from an account that is no longer selected', async () => {
  let resolve!: (value: AccountHealth) => void;
  spyOn(api, 'health').mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const ctx = context();
  const pending = refreshAccountHealth.call(ctx);
  ctx.selected = { id: 'second', subject: 'second', email: 'second@example.test' };
  resolve(status);
  await pending;
  expect(ctx.accountHealth).toBeNull();
  expect(ctx.connected).toBe(false);
});

it('ignores an older response and preserves known status when refresh fails', async () => {
  let resolve!: (value: AccountHealth) => void;
  const fetch = spyOn(api, 'health').mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const ctx = context();
  const first = refreshAccountHealth.call(ctx);
  const latest = { ...status, last_successful_check: '2026-11-12T10:00:00Z' };
  fetch.mockResolvedValue(latest);
  await refreshAccountHealth.call(ctx);
  resolve(status);
  await first;
  expect(ctx.accountHealth).toEqual(latest);
  fetch.mockRejectedValue(new Error('Unavailable'));
  await refreshAccountHealth.call(ctx);
  expect(ctx.accountHealth).toEqual(latest);
  expect(ctx.accountHealthError).toContain('Unable to refresh');
});

it('clears health when no account remains', async () => {
  const ctx = context();
  ctx.accountHealth = status;
  ctx.connected = true;
  ctx.selected = undefined;
  await refreshAccountHealth.call(ctx);
  expect(ctx.accountHealth).toBeNull();
  expect(ctx.connected).toBe(false);
});
