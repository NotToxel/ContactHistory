import { afterEach, expect, it, mock } from 'bun:test';
import { rememberContactsList, restoreNavigation } from '../src/app/actions/navigation';
import type { NavigationEntry } from '../src/app/types';

const originalWindow = globalThis.window;
afterEach(() => {
  globalThis.window = originalWindow;
});
const entry: NavigationEntry = {
  contactHistoryNavigation: true,
  index: 1,
  accountId: 'a',
  snapshot: 2,
  page: 'contacts',
  contact: null,
  groups: [],
  changesTab: 'comparison',
  compareBase: 1,
  compareTarget: 2,
};

it('saves search and both scroll axes in the existing list history entry', () => {
  const replaceState = mock(() => {});
  globalThis.window = { history: { state: entry, replaceState } } as unknown as Window &
    typeof globalThis;
  const ctx: ThisParameterType<typeof rememberContactsList> = {
    pageView: 'contacts',
    detail: undefined,
    restoringNavigation: false,
    navigationReady: true,
    contactsViewport: { scrollTop: 1420, scrollLeft: 180 } as HTMLDivElement,
    contactsListKey: 'account-a-snapshot-2',
    contactsViewportKey: 'account-a-snapshot-2',
    contactsListPosition: { key: '', top: 0, left: 0 },
    search: 'Alex',
  };
  rememberContactsList.call(ctx);
  expect(ctx.contactsListPosition).toEqual({ key: 'account-a-snapshot-2', top: 1420, left: 180 });
  expect(replaceState).toHaveBeenCalledWith(
    { ...entry, search: 'Alex', listTop: 1420, listLeft: 180 },
    '',
  );
  ctx.restoringNavigation = true;
  rememberContactsList.call(ctx);
  expect(replaceState).toHaveBeenCalledTimes(1);
});

function restoreContext(): ThisParameterType<typeof restoreNavigation> {
  const account = { id: 'a', subject: 'a', email: 'a@example.test' };
  return {
    accounts: [account],
    selected: account,
    allSnapshotContacts: [],
    capture: { sequence: 2 } as any,
    captures: [],
    navigationRequest: 0,
    navigationIndex: 2,
    restoringNavigation: false,
    groups: [],
    selectedGroups: [],
    missingFields: [],
    missingFieldMode: 'any',
    offset: 0,
    search: 'Changed since last visit',
    searchDropdownOpen: true,
    contactsListKey: 'account-a-snapshot-2',
    contactsListPosition: { key: 'other', top: 100, left: 50 },
    pageView: 'changes',
    changesTab: 'comparison',
    compareBaseSeq: 1,
    compareTargetSeq: 2,
    detail: undefined,
    showSettingsModal: false,
    showRawDataModal: false,
    showPhotosModal: false,
    showAccountMenu: false,
    showSnapshotDropdown: false,
    error: '',
    updateDisplayedContacts: mock(() => {}),
    selectAccount: mock(async () => {}),
    changeCapture: mock(async () => {}),
    selectContact: mock(async () => {}),
    refreshChangesComparison: mock(async () => {}),
  };
}

it('restores an earlier list search and position without reopening the suggestion menu', async () => {
  const ctx = restoreContext();
  await restoreNavigation.call(ctx, { ...entry, search: 'Alex', listTop: 1420, listLeft: 180 });
  expect(ctx.search).toBe('Alex');
  expect(ctx.searchDropdownOpen).toBe(false);
  expect(ctx.contactsListPosition).toEqual({ key: 'account-a-snapshot-2', top: 1420, left: 180 });
  expect(ctx.restoringNavigation).toBe(false);
});

it('supports older history entries and clamps negative saved offsets', async () => {
  const ctx = restoreContext();
  await restoreNavigation.call(ctx, entry);
  expect(ctx.search).toBe('');
  expect(ctx.contactsListPosition.top).toBe(0);
  await restoreNavigation.call(ctx, { ...entry, listTop: -10, listLeft: -20 });
  expect(ctx.contactsListPosition).toEqual({ key: 'account-a-snapshot-2', top: 0, left: 0 });
});
