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
