import { expect, it } from 'bun:test';
import {
  buildFieldHistory,
  groupFieldHistory,
  historicalFieldValues,
} from '../src/lib/field-history';
import type { ContactHistoryEntry, ContactSnapshotEntry } from '../src/lib/ipc';

function entry(sequence: number, after: Record<string, unknown> | null): ContactHistoryEntry {
  return {
    sequence,
    version: sequence,
    committed_at: `2026-11-${String(sequence).padStart(2, '0')}`,
    before: null,
    after,
  };
}
function snapshot(sequence: number, version = sequence): ContactSnapshotEntry {
  return { sequence, version, committed_at: `2026-11-${String(sequence).padStart(2, '0')}` };
}
const address = (value: string, type = 'home') => ({
  addresses: [{ formattedValue: value, type }],
});

it('groups simultaneous values independently and retains gaps when a value returns', () => {
  const work = { value: 'work@example.test', type: 'work' };
  const home = { value: 'home@example.test', type: 'home' };
  const current = { emailAddresses: [home, work] };
  const groups = groupFieldHistory(
    buildFieldHistory(
      [entry(1, current), entry(2, { emailAddresses: [work] }), entry(3, current)],
      [snapshot(1), snapshot(2), snapshot(3)],
      'emailAddresses',
      current,
    ),
  );
  expect(groups).toHaveLength(2);
  expect(groups.find((g) => g.label === 'home')?.spans.map((s) => s.first.sequence)).toEqual([
    3, 1,
  ]);
  expect(groups.find((g) => g.label === 'work')?.spans).toHaveLength(1);
  expect(groups.every((g) => g.presentInDisplayed)).toBe(true);
});

it('splits returning addresses into separate observed spans and bounds them by snapshots', () => {
  const a = address('1 First Street');
  const b = address('2 Second Street');
  const result = buildFieldHistory(
    [entry(1, a), entry(3, b), entry(5, a)],
    [snapshot(1), snapshot(2, 1), snapshot(3), snapshot(4, 3), snapshot(5), snapshot(6, 5)],
    'addresses',
    a,
  );
  expect(
    result.map((v) => [v.value, v.first.sequence, v.last.sequence, v.endedAt?.sequence]),
  ).toEqual([
    ['1 First Street', 5, 6, undefined],
    ['2 Second Street', 3, 4, 5],
    ['1 First Street', 1, 2, 3],
  ]);
  expect(result[1].presentInDisplayed).toBe(false);
});

it('keeps a field span across unrelated revisions, using the true last snapshot', () => {
  const a = address('1 First Street');
  const result = buildFieldHistory(
    [entry(1, a), entry(3, { ...a, nicknames: [{ value: 'Al' }] })],
    [snapshot(1), snapshot(2, 1), snapshot(3), snapshot(4, 3)],
    'addresses',
    a,
  );
  expect(result).toHaveLength(1);
  expect(result[0].first.sequence).toBe(1);
  expect(result[0].last.sequence).toBe(4);
});

it('keeps work/home distinct, and deletion breaks a span before reappearance', () => {
  const home = address('Office Road');
  const result = buildFieldHistory(
    [entry(1, home), entry(2, null), entry(3, home)],
    [snapshot(1), snapshot(3)],
    'addresses',
    home,
  );
  expect(result).toHaveLength(2);
  expect(result[1].endedAt?.sequence).toBe(2);
  expect(
    historicalFieldValues(
      {
        addresses: [
          { formattedValue: 'Office Road', type: 'home' },
          { formattedValue: 'Office Road', type: 'work' },
        ],
      },
      'addresses',
    ),
  ).toHaveLength(2);
});

it('normalizes harmless phone punctuation without guessing a country', () => {
  const result = buildFieldHistory(
    [
      entry(1, { phoneNumbers: [{ value: '+44 (20) 1234-5678' }] }),
      entry(2, { phoneNumbers: [{ value: '+442012345678' }] }),
    ],
    [snapshot(1), snapshot(2)],
    'phoneNumbers',
    {},
  );
  expect(result).toHaveLength(1);
  expect(
    historicalFieldValues(
      { phoneNumbers: [{ value: '02012345678' }, { value: '+442012345678' }] },
      'phoneNumbers',
    ),
  ).toHaveLength(2);
});

it('formats structured addresses, dates without a year, and custom fields safely', () => {
  expect(
    historicalFieldValues(
      { addresses: [{ streetAddress: '10 Main St', city: 'York', country: 'UK' }] },
      'addresses',
    )[0].value,
  ).toBe('10 Main St\nYork\nUK');
  expect(
    historicalFieldValues({ birthdays: [{ date: { month: 2, day: 3 } }] }, 'birthdays')[0].value,
  ).toBe('Year unknown-02-03');
  expect(
    historicalFieldValues({ userDefined: [{ key: 'Desk', value: 'West' }] }, 'userDefined')[0]
      .label,
  ).toBe('Desk');
  expect(historicalFieldValues({ addresses: [null, {}, 'bad'] }, 'addresses')).toEqual([]);
});

it('does not mutate captured history or snapshot order', () => {
  const history = [entry(3, address('B')), entry(1, address('A'))];
  const snapshots = [snapshot(3), snapshot(1)];
  const before = JSON.stringify({ history, snapshots });
  buildFieldHistory(history, snapshots, 'addresses', {});
  expect(JSON.stringify({ history, snapshots })).toBe(before);
});

it('preserves meaningful case and whitespace changes in free text', () => {
  const result = buildFieldHistory(
    [
      entry(1, { biographies: [{ value: 'Line ONE\nLine two' }] }),
      entry(2, { biographies: [{ value: 'Line one Line two' }] }),
    ],
    [snapshot(1), snapshot(2)],
    'biographies',
    {},
  );
  expect(result).toHaveLength(2);
});
