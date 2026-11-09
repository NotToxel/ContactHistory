import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { pageRange } from '../src/app/pagination';
import { sortedContacts, searchResults } from '../src/app/selectors';
import { frameUpdate } from '../src/app/frame-update';
import * as search from '../src/app/actions/search';
import * as fields from '../src/app/actions/contact-fields';
import { refreshAllChanges } from '../src/app/actions/changes';
import { api, type ChangelogEntry, type Contact } from '../src/lib/ipc';

afterEach(() => mock.restore());
const contact = (name: string): Contact => ({
  resource_name: name,
  display_name: name,
  version: 1,
  payload: {
    names: [{ displayName: name }],
    phoneNumbers: [{ value: '+44 20 7946 1234' }],
    memberships: [{ contactGroupMembership: { contactGroupResourceName: 'group' } }],
  },
});

it('keeps the ten highest-ranked suggestions with numeric ties and favourite preference', () => {
  const contacts = Array.from({ length: 100 }, (_, i) => contact(`Contact ${100 - i}`));
  const ctx: ThisParameterType<typeof searchResults> = {
    allSnapshotContacts: contacts,
    search: 'contact',
    normalizeSearchText: search.normalizeSearchText,
    matchesContact: () => true,
    getDisplayName: (c) => c.display_name,
    getPrimaryEmail: fields.getPrimaryEmail,
    getNickname: fields.getNickname,
    isFavourite: (c) => c.display_name === 'Contact 50',
  };
  const names = searchResults.call(ctx).map((c) => c.display_name);
  expect(names).toEqual(['Contact 50', ...Array.from({ length: 9 }, (_, i) => `Contact ${i + 1}`)]);
  expect(searchResults.call(ctx).map((c) => c.display_name)).toEqual(names);
});

it('bounds changes and makes every entry reachable, including the last partial page', () => {
  const visited: number[] = [];
  for (let page = 0; page < 201; page++) {
    const range = pageRange(10003, page);
    expect(range.end - range.start).toBeLessThanOrEqual(50);
    for (let i = range.start; i < range.end; i++) visited.push(i);
  }
  expect(visited).toEqual(Array.from({ length: 10003 }, (_, i) => i));
  expect(pageRange(0, 5)).toMatchObject({ start: 0, end: 0, page: 0 });
  expect(pageRange(3, 99)).toMatchObject({ start: 0, end: 3, page: 0 });
});

it('extracts each sort key once and preserves stable numeric ordering in both directions', () => {
  const contacts = [contact('Name 10'), contact('Name 2'), contact('Name 1')];
  const getContactSortKey = mock((c: Contact) => c.display_name);
  const ctx = {
    contacts,
    getContactSortKey,
    nameSortField: 'first' as const,
    nameSortDirection: 'asc' as 'asc' | 'desc',
  };
  expect(sortedContacts.call(ctx).map((c) => c.display_name)).toEqual([
    'Name 1',
    'Name 2',
    'Name 10',
  ]);
  expect(getContactSortKey).toHaveBeenCalledTimes(3);
  ctx.nameSortDirection = 'desc';
  expect(sortedContacts.call(ctx).map((c) => c.display_name)).toEqual([
    'Name 10',
    'Name 2',
    'Name 1',
  ]);
  expect(contacts[0].display_name).toBe('Name 10');
});

it('reuses search preparation, invalidates label names, and indexes replacement snapshots', () => {
  const ctx: ThisParameterType<typeof search.matchesContact> = {
    groupMap: new Map([['group', 'Friends']]),
    getDisplayName: (c) => c.display_name,
    getAllEmails: fields.getAllEmails,
    getNickname: fields.getNickname,
    getNotes: fields.getNotes,
    getOrganization: fields.getOrganization,
    getPrimaryAddress: fields.getPrimaryAddress,
    getContactLabels(payload) {
      return fields.getContactLabels.call(
        { getContactLabelItems: (p) => fields.getContactLabelItems.call(ctx, p) },
        payload,
      );
    },
    normalizeSearchText: mock(search.normalizeSearchText),
    matchesToken: search.matchesToken.bind({ levenshtein: search.levenshtein }),
  };
  const c = contact('Éléonore');
  expect(search.matchesContact.call(ctx, c, ['eleonre'], [''])).toBe(true);
  expect(search.matchesContact.call(ctx, c, ['79461234'], ['79461234'])).toBe(true);
  expect(ctx.normalizeSearchText).toHaveBeenCalledTimes(1);
  expect(search.matchesContact.call(ctx, c, ['friends'], [''])).toBe(true);
  ctx.groupMap = new Map([['group', 'Colleagues']]);
  expect(search.matchesContact.call(ctx, c, ['friends'], [''])).toBe(false);
  expect(search.matchesContact.call(ctx, c, ['colleagues'], [''])).toBe(true);
  expect(search.matchesContact.call(ctx, contact('Replacement'), ['replacement'], [''])).toBe(true);
  expect(ctx.normalizeSearchText).toHaveBeenCalledTimes(3);
});

it('coalesces pointer bursts and flushes the final width before persistence', () => {
  const originalRequest = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  let callback: FrameRequestCallback | undefined;
  globalThis.requestAnimationFrame = mock((cb) => {
    callback = cb;
    return 1;
  });
  globalThis.cancelAnimationFrame = mock(() => {});
  try {
    const update = mock((_width: number) => {});
    const frame = frameUpdate(update);
    for (let i = 0; i < 200; i++) frame.push(i);
    expect(globalThis.requestAnimationFrame).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
    callback!(0);
    expect(update).toHaveBeenLastCalledWith(199);
    frame.push(220);
    frame.flush();
    expect(update).toHaveBeenLastCalledWith(220);
    frame.flush();
    expect(update).toHaveBeenCalledTimes(2);
  } finally {
    globalThis.requestAnimationFrame = originalRequest;
    globalThis.cancelAnimationFrame = originalCancel;
  }
});

function changelogContext() {
  return {
    selected: { id: 'a', subject: 'a', email: 'a@example.test' },
    changelogList: [] as ChangelogEntry[],
    hasMoreChangelog: false,
    loadingChangelog: false,
    changelogRequest: 0,
    error: '',
  };
}

it('loads older revisions without dropping existing history or duplicating concurrent requests', async () => {
  const entry: ChangelogEntry = {
    resource_name: 'people/1',
    capture_sequence: 1,
    committed_at: '2026-11-01',
    kind: 'added',
    version: 1,
    before: null,
    after: {},
  };
  const query = spyOn(api, 'allChanges').mockResolvedValue(
    Array.from({ length: 2000 }, () => entry),
  );
  const ctx = changelogContext();
  await refreshAllChanges.call(ctx);
  expect(ctx.hasMoreChangelog).toBe(true);
  let finish!: (value: ChangelogEntry[]) => void;
  query.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const request = refreshAllChanges.call(ctx, true);
  await refreshAllChanges.call(ctx, true);
  expect(query).toHaveBeenCalledTimes(2);
  expect(query).toHaveBeenLastCalledWith('a', 2000, 2000);
  finish([entry]);
  await request;
  expect(ctx.changelogList).toHaveLength(2001);
  expect(ctx.hasMoreChangelog).toBe(false);
});

it('discards changelog responses from a previous account and preserves data on retryable failure', async () => {
  let finish!: (value: ChangelogEntry[]) => void;
  const query = spyOn(api, 'allChanges').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const ctx = changelogContext();
  const pending = refreshAllChanges.call(ctx);
  ctx.selected = { id: 'b', subject: 'b', email: 'b@example.test' };
  finish([{ resource_name: 'private-a' } as ChangelogEntry]);
  await pending;
  expect(ctx.changelogList).toHaveLength(0);
  ctx.changelogList = [{ resource_name: 'keep' } as ChangelogEntry];
  query.mockRejectedValue(new Error('offline'));
  await refreshAllChanges.call(ctx, true);
  expect(ctx.changelogList[0].resource_name).toBe('keep');
  expect(ctx.error).toContain('offline');
  expect(ctx.loadingChangelog).toBe(false);
});
