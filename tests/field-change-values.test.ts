import { expect, it } from 'bun:test';
import { computeContactDiff, diffItemValues } from '../src/lib/diff';

const membership = (id: string) => ({
  contactGroupMembership: { contactGroupResourceName: `contactGroups/${id}` },
});
it('shows the actual added and removed label names in contact history', () => {
  const result = computeContactDiff(
    { memberships: [membership('friends')] },
    { memberships: [membership('work')] },
    new Map([
      ['contactGroups/friends', 'Friends'],
      ['contactGroups/work', 'Colleagues'],
    ]),
  );
  const changes = result.groups.find((g) => g.key === 'labels')!.items.map(diffItemValues);
  expect(changes).toEqual([
    { before: '', after: 'Colleagues' },
    { before: 'Friends', after: '' },
  ]);
});

it('shows old and new addresses when an email is replaced, keeping unchanged addresses out', () => {
  const result = computeContactDiff(
    { emailAddresses: [{ value: 'old@example.test' }, { value: 'same@example.test' }] },
    { emailAddresses: [{ value: 'new@example.test' }, { value: 'same@example.test' }] },
  );
  expect(result.groups.find((g) => g.key === 'emails')!.items.map(diffItemValues)).toEqual([
    { before: '', after: 'new@example.test' },
    { before: 'old@example.test', after: '' },
  ]);
});

it('shows the unchanged email address and the changed Home/Work type in both views', () => {
  const result = computeContactDiff(
    { emailAddresses: [{ value: 'alex@example.test', type: 'home' }] },
    { emailAddresses: [{ value: 'alex@example.test', type: 'work' }] },
  );
  const item = result.groups.find((g) => g.key === 'emails')!.items[0];
  expect(item.before).toBe('alex@example.test (home)');
  expect(item.after).toBe('alex@example.test (work)');
  expect(diffItemValues(item)).toEqual({ before: item.before!, after: item.after! });
});

it('also preserves phone type changes and explicit empty values', () => {
  const result = computeContactDiff(
    { phoneNumbers: [{ value: '+442079461234', type: 'home' }] },
    { phoneNumbers: [{ value: '+442079461234', type: 'work' }] },
  );
  const values = diffItemValues(result.groups.find((g) => g.key === 'phones')!.items[0]);
  expect(values.before).toContain('(home)');
  expect(values.after).toContain('(work)');
  expect(
    diffItemValues({ type: 'modified', before: 'Note', after: '', text: 'Note removed' }),
  ).toEqual({ before: 'Note', after: '' });
});

it('shows postal address type changes with a modified badge and previous/updated values', () => {
  for (const [beforeType, afterType] of [
    ['home', 'work'],
    ['work', 'other'],
    ['other', 'home'],
  ]) {
    const result = computeContactDiff(
      { addresses: [{ formattedValue: '1 Main Street\nLondon', type: beforeType }] },
      { addresses: [{ formattedValue: '1 Main Street\nLondon', type: afterType }] },
    );
    const items = result.groups.find((g) => g.key === 'addresses')!.items;
    expect(items).toHaveLength(1);
    expect(items[0].type).toBe('modified');
    expect(items[0].label).toBe(`${afterType} (was ${beforeType})`);
    expect(diffItemValues(items[0])).toEqual({
      before: `1 Main Street, London (${beforeType})`,
      after: `1 Main Street, London (${afterType})`,
    });
    expect(result.hasChanges).toBe(true);
    expect(result.badges).toContainEqual({
      label: 'Addresses updated',
      type: 'modified',
      icon: 'home_pin',
    });
  }
});

it('matches unchanged address types first and consumes each repeated address only once', () => {
  const address = (type: string) => ({ formattedValue: '1 Main Street', formattedType: type });
  const before = { addresses: [address('Home'), address('Work')] };
  const result = computeContactDiff(before, { addresses: [address('Other'), address('Home')] });
  expect(result.groups.find((g) => g.key === 'addresses')!.items).toEqual([
    {
      type: 'modified',
      label: 'Other (was Work)',
      text: '1 Main Street',
      before: '1 Main Street (Work)',
      after: '1 Main Street (Other)',
    },
  ]);
  expect(
    computeContactDiff(before, { addresses: [address('Work'), address('Home')] }).groups,
  ).toEqual([]);
  const removed = computeContactDiff(before, { addresses: [address('Home')] });
  expect(removed.groups.find((g) => g.key === 'addresses')!.items).toEqual([
    { type: 'removed', label: 'Work', text: '1 Main Street' },
  ]);
});

it('keeps the updated badge when an address is relabelled alongside an addition', () => {
  const result = computeContactDiff(
    { addresses: [{ streetAddress: '1 Main Street', type: 'home' }] },
    {
      addresses: [
        { streetAddress: '1 Main Street', type: 'work' },
        { streetAddress: '2 Second Street', type: 'home' },
      ],
    },
  );
  expect(result.badges).toContainEqual({
    label: 'Addresses updated',
    type: 'modified',
    icon: 'home_pin',
  });
  expect(result.groups.find((g) => g.key === 'addresses')!.items.map((i) => i.type)).toEqual([
    'modified',
    'added',
  ]);
});
