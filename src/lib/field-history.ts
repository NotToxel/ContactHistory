import type { ContactHistoryEntry, ContactSnapshotEntry } from './ipc';

export const historyFields = [
  ['addresses', 'Addresses', 'location_on'],
  ['phoneNumbers', 'Phone numbers', 'call'],
  ['emailAddresses', 'Email addresses', 'mail'],
  ['organizations', 'Job information', 'domain'],
  ['birthdays', 'Birthdays', 'cake'],
  ['nicknames', 'Nicknames', 'person'],
  ['biographies', 'Notes', 'notes'],
  ['events', 'Dates', 'event'],
  ['relations', 'Related people', 'group'],
  ['urls', 'Websites', 'link'],
  ['userDefined', 'Custom fields', 'list_alt'],
] as const;
export type HistoryField = (typeof historyFields)[number][0];
export type HistoricalValue = { key: string; value: string; label: string };
export type FieldHistorySpan = HistoricalValue & {
  first: ContactSnapshotEntry;
  last: ContactSnapshotEntry;
  entry: ContactHistoryEntry;
  endedAt: ContactSnapshotEntry | null;
  presentInDisplayed: boolean;
};

/** Keep simultaneous values separate; a returned value retains each observation span. */
export function groupFieldHistory(spans: FieldHistorySpan[]) {
  const groups = new Map<
    string,
    {
      key: string;
      value: string;
      label: string;
      presentInDisplayed: boolean;
      spans: FieldHistorySpan[];
    }
  >();
  for (const span of spans) {
    const group = groups.get(span.key);
    if (group) group.spans.push(span);
    else
      groups.set(span.key, {
        key: span.key,
        value: span.value,
        label: span.label,
        presentInDisplayed: span.presentInDisplayed,
        spans: [span],
      });
  }
  return [...groups.values()].sort(
    (a, b) => Number(b.presentInDisplayed) - Number(a.presentInDisplayed),
  );
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}
function dateText(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const date = value as Record<string, unknown>;
  const month = text(date.month).padStart(2, '0');
  const day = text(date.day).padStart(2, '0');
  if (month === '00' || day === '00') return '';
  return `${text(date.year) || 'Year unknown'}-${month}-${day}`;
}
function addressText(item: Record<string, unknown>): string {
  if (text(item.formattedValue)) return text(item.formattedValue);
  return [
    item.streetAddress,
    item.extendedAddress,
    item.poBox,
    [item.city, item.region, item.postalCode].map(text).filter(Boolean).join(', '),
    item.country || item.countryCode,
  ]
    .map(text)
    .filter(Boolean)
    .join('\n');
}
function normalized(value: string, field: HistoryField): string {
  // No country inference: national and international numbers remain distinct.
  if (field === 'phoneNumbers') return value.replace(/[\s().-]/g, '');
  if (field === 'addresses' || field === 'emailAddresses')
    return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  return value;
}

export function historicalFieldValues(
  payload: Record<string, unknown> | null,
  field: HistoryField,
): HistoricalValue[] {
  const items = payload?.[field];
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const result: HistoricalValue[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    let label = text(item.type) || 'Other';
    let value = '';
    switch (field) {
      case 'addresses':
        value = addressText(item);
        break;
      case 'phoneNumbers':
      case 'emailAddresses':
      case 'nicknames':
      case 'biographies':
        value = text(item.value);
        break;
      case 'organizations':
        value = [item.title, item.name, item.department, item.location]
          .map(text)
          .filter(Boolean)
          .join(' · ');
        break;
      case 'birthdays':
        value = text(item.text) || dateText(item.date);
        label = 'Birthday';
        break;
      case 'events':
        value = dateText(item.date);
        break;
      case 'relations':
        value = text(item.person);
        break;
      case 'urls':
        value = text(item.value);
        break;
      case 'userDefined':
        value = text(item.value);
        label = text(item.key) || 'Custom field';
        break;
    }
    if (!value) continue;
    const key = JSON.stringify([normalized(value, field), label.toLocaleLowerCase()]);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ key, value, label });
  }
  return result;
}

/** Each span is bounded by observations, never inferred creation or move dates. */
export function buildFieldHistory(
  history: ContactHistoryEntry[],
  snapshots: ContactSnapshotEntry[],
  field: HistoryField,
  displayedPayload: Record<string, unknown> | null,
): FieldHistorySpan[] {
  const displayed = new Set(historicalFieldValues(displayedPayload, field).map((v) => v.key));
  const observedByVersion = new Map<number, ContactSnapshotEntry[]>();
  for (const snapshot of snapshots) {
    const observations = observedByVersion.get(snapshot.version) ?? [];
    observations.push(snapshot);
    observedByVersion.set(snapshot.version, observations);
  }
  for (const observations of observedByVersion.values())
    observations.sort((a, b) => a.sequence - b.sequence);
  const spans: FieldHistorySpan[] = [];
  const active = new Map<string, FieldHistorySpan>();
  for (const entry of [...history].sort(
    (a, b) => a.sequence - b.sequence || a.version - b.version,
  )) {
    const values = historicalFieldValues(entry.after, field);
    const keys = new Set(values.map((v) => v.key));
    const point = {
      sequence: entry.sequence,
      committed_at: entry.committed_at,
      version: entry.version,
    };
    for (const [key, span] of active) {
      if (!keys.has(key)) {
        span.endedAt = point;
        active.delete(key);
      }
    }
    const observations = observedByVersion.get(entry.version) ?? [point];
    const last = observations[observations.length - 1];
    for (const value of values) {
      const existing = active.get(value.key);
      if (existing) {
        existing.last = last;
      } else {
        const span: FieldHistorySpan = {
          ...value,
          first: observations[0],
          last,
          entry,
          endedAt: null,
          presentInDisplayed: displayed.has(value.key),
        };
        spans.push(span);
        active.set(value.key, span);
      }
    }
  }
  return spans.sort(
    (a, b) => b.first.sequence - a.first.sequence || a.value.localeCompare(b.value),
  );
}
