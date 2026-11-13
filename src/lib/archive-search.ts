export const searchFields = [
  ['any', 'Any field'],
  ['name', 'Name'],
  ['nickname', 'Nickname'],
  ['email', 'Email address'],
  ['email_type', 'Email type'],
  ['phone', 'Phone number'],
  ['phone_type', 'Phone type'],
  ['organization', 'Organisation / department'],
  ['title', 'Job title'],
  ['address', 'Address'],
  ['notes', 'Notes'],
  ['label', 'Label'],
  ['birthday', 'Birthday'],
  ['website', 'Website'],
  ['custom', 'Custom field'],
  ['photo', 'Profile photo'],
  ['favourite', 'Favourite'],
] as const;
export type SearchField = (typeof searchFields)[number][0];
export const searchOperators = [
  ['contains', 'contains'],
  ['equals', 'is exactly'],
  ['starts_with', 'starts with'],
  ['ends_with', 'ends with'],
  ['not_contains', 'does not contain'],
  ['not_equals', 'is not'],
  ['present', 'is present'],
  ['missing', 'is missing'],
] as const;
export type SearchOperator = (typeof searchOperators)[number][0];
export type SearchRule = {
  field: SearchField;
  operator: SearchOperator;
  value: string;
  side: 'before' | 'after' | 'either';
  custom_key: string;
};
export type ArchiveSearchQuery = {
  account_id: string | null;
  mode: 'contacts' | 'changes';
  scope: 'latest' | 'snapshot' | 'history';
  sequence: number | null;
  text: string;
  match_mode: 'all' | 'any';
  rules: SearchRule[];
  date_from: string;
  date_to: string;
  change_kind: '' | 'added' | 'changed' | 'removed';
  changed_field: SearchField;
};
export type ArchiveSearchHit = {
  avatar_data_url?: string | null;
  before_sequence?: number | null;
  account_id: string;
  account_email: string;
  resource_name: string;
  display_name: string;
  sequence: number;
  committed_at: string;
  version: number;
  kind: 'added' | 'changed' | 'removed';
  current: boolean;
  deleted: boolean;
  reasons: string[];
  fields: Record<string, string[]>;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  labels: Record<string, string>;
};
export type ArchiveSearchPage = { hits: ArchiveSearchHit[]; has_more: boolean; offset: number };
export const newSearchRule = (): SearchRule => ({
  field: 'email',
  operator: 'contains',
  value: '',
  side: 'after',
  custom_key: '',
});
export const newArchiveQuery = (accountId: string | null = null): ArchiveSearchQuery => ({
  account_id: accountId,
  mode: 'contacts',
  scope: 'latest',
  sequence: null,
  text: '',
  match_mode: 'all',
  rules: [],
  date_from: '',
  date_to: '',
  change_kind: '',
  changed_field: 'any',
});
export function validateArchiveQuery(q: ArchiveSearchQuery): string {
  if (q.scope === 'snapshot' && (!q.account_id || !q.sequence))
    return 'Choose one account and a snapshot.';
  if (q.date_from && q.date_to && q.date_from > q.date_to)
    return 'The start date must be before the end date.';
  if (q.rules.length > 12) return 'Use up to 12 field rules.';
  if (q.rules.some((r) => !['present', 'missing'].includes(r.operator) && !r.value.trim()))
    return 'Enter a value for each text rule, or choose “is present” or “is missing”.';
  return '';
}
export const searchFieldName = (field: string) =>
  searchFields.find((f) => f[0] === field)?.[1] ?? field;
