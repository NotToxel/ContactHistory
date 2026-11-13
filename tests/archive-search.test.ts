import { expect, it } from 'bun:test';
import { newArchiveQuery, newSearchRule, validateArchiveQuery } from '../src/lib/archive-search';
it('requires a single account and a snapshot for snapshot searches', () => {
  const q = newArchiveQuery();
  q.scope = 'snapshot';
  q.sequence = 2;
  expect(validateArchiveQuery(q)).toContain('one account');
  q.account_id = 'a';
  expect(validateArchiveQuery(q)).toBe('');
});
it('validates empty rules and dates without rejecting missing/present checks', () => {
  const q = newArchiveQuery('a');
  q.rules = [newSearchRule()];
  expect(validateArchiveQuery(q)).toContain('Enter a value');
  q.rules[0].operator = 'missing';
  expect(validateArchiveQuery(q)).toBe('');
  q.date_from = '2026-11-10';
  q.date_to = '2026-11-01';
  expect(validateArchiveQuery(q)).toContain('start date');
});
it('keeps defaults independent and bounds the visual rule builder', () => {
  const a = newArchiveQuery('a'),
    b = newArchiveQuery('b');
  a.rules.push(newSearchRule());
  expect(b.rules).toHaveLength(0);
  a.rules = Array.from({ length: 13 }, () => ({ ...newSearchRule(), value: 'example' }));
  expect(validateArchiveQuery(a)).toContain('12');
});
