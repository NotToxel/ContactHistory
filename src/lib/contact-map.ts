import { invoke } from '@tauri-apps/api/core';
import type { Capture } from './ipc';

export type MapLocation = {
  latitude: number;
  longitude: number;
  label: string;
  source: string;
  expires_at?: number;
};
export type MapCandidate = MapLocation & {
  automatic?: boolean;
  query?: string;
  country_filter?: string;
  result_type?: string;
  confidence?: number;
  building_confidence?: number;
  match_type?: string;
};

export function addressSearchSourceLabel(source: string): string {
  if (source === 'manual') return 'Manually placed';
  if (source.startsWith('Google Maps')) return 'Google Maps';
  if (source.startsWith('MapTiler')) return 'MapTiler';
  if (source.startsWith('Geoapify')) return 'Geoapify';
  try {
    // Custom Photon sources are URLs; show their host without credentials or query keys.
    return `Photon (${new URL(source).hostname})`;
  } catch {
    return 'Unknown provider';
  }
}

export type GroupStyle = 'combined' | 'stacked' | 'number' | 'single';

export function clusterPortraitLayout(count: number, style: GroupStyle) {
  return {
    className:
      style === 'number' ? 'number-preview' : `${style === 'combined' ? 'split' : style}-preview`,
    count: Math.min(
      style === 'number' ? 0 : style === 'single' ? 1 : style === 'combined' ? 4 : 3,
      count,
    ),
    badge: style === 'single' ? (count > 1 ? `+${count - 1}` : '') : String(count),
  };
}
export type MapFilters = {
  searchScope?: 'all' | 'names' | 'addresses' | 'notes';
  searchMatch?: 'phrase' | 'all' | 'any';
  labelMatch?: 'any' | 'all';
  excludedGroups?: string[];
  location?: 'all' | 'located' | 'unresolved';
  photo?: 'all' | 'with' | 'without';
  favorites?: boolean;
  notes?: boolean;
};
export type MapAddress = {
  resource_name: string;
  display_name: string;
  address: string;
  address_key: string;
  address_type: string;
  groups: string[];
  notes: string;
  location: MapLocation | null;
  avatar: string | null;
};
export type AddressObservation = {
  sequence: number;
  committed_at: string;
  addresses: MapAddress[];
};
export function isSameAddressGroup(rows: MapAddress[]): boolean {
  const key = rows[0]?.address_key;
  return !!key && rows.every((row) => row.address_key === key) &&
    new Set(rows.map((row) => row.resource_name)).size > 1;
}
export function isSameLocationGroup(rows: MapAddress[]): boolean {
  const point = rows[0]?.location;
  return (
    !!point &&
    rows.every((row) =>
      row.location?.latitude === point.latitude && row.location?.longitude === point.longitude,
    ) &&
    rows.some((row) =>
      row.resource_name !== rows[0].resource_name ||
      row.address_type !== rows[0].address_type ||
      row.address_key !== rows[0].address_key,
    )
  );
}
export const mapApi = {
  snapshots: (accountId: string) => invoke<Capture[]>('map_snapshots', { accountId }),
  snapshot: (accountId: string, sequence: number) =>
    invoke<MapAddress[]>('map_snapshot', { accountId, sequence }),
  history: (accountId: string, resourceName: string) =>
    invoke<AddressObservation[]>('map_address_history', { accountId, resourceName }),
  save: (accountId: string, address: string, location: MapLocation | null) =>
    invoke<void>('map_save_location', { accountId, address, location }),
  lookup: (accountId: string, address: string, endpoint: string, refresh = false) =>
    invoke<MapCandidate[]>('map_lookup_address', { accountId, address, endpoint, refresh }),
  regenerationAddresses: (accountId: string) =>
    invoke<MapAddress[]>('map_regeneration_addresses', { accountId }),
};

export function filterMapAddresses(
  rows: MapAddress[],
  text: string,
  type: string,
  groups: string[],
  ungrouped = false,
  options: MapFilters = {},
): MapAddress[] {
  const normalize = (value: string) => value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
  const needle = normalize(text);
  const words = needle.split(' ');
  const matches = (row: MapAddress) => {
    if (!needle) return true;
    const fields = (
      options.searchScope === 'names'
        ? [row.display_name]
        : options.searchScope === 'addresses'
          ? [row.address]
          : options.searchScope === 'notes'
            ? [row.notes]
            : [row.display_name, row.address, row.notes]
    ).map(normalize);
    const hasWord = (word: string) => fields.some((field) => field.includes(word));
    if (options.searchMatch === 'all') return words.every(hasWord);
    if (options.searchMatch === 'any') return words.some(hasWord);
    return fields.some((field) => field.includes(needle));
  };
  return rows.filter(
    (row) =>
      matches(row) &&
      (type === 'all' || row.address_type === type) &&
      (!groups.length ||
        (options.labelMatch === 'all'
          ? groups.every((group) => row.groups.includes(group))
          : row.groups.some((group) => groups.includes(group)))) &&
      !(options.excludedGroups ?? []).some((group) => row.groups.includes(group)) &&
      (options.location !== 'located' || !!row.location) &&
      (options.location !== 'unresolved' || !row.location) &&
      (options.photo !== 'with' || !!row.avatar) &&
      (options.photo !== 'without' || !row.avatar) &&
      (!options.favorites || row.groups.includes('contactGroups/starred')) &&
      (!options.notes || !!row.notes.trim()) &&
      (!ungrouped ||
        row.groups.filter(
          (group) =>
            !group.startsWith('contactGroups/myContacts') &&
            !group.startsWith('contactGroups/starred'),
        ).length === 0),
  );
}

export const mapPalette = [
  '#4285f4',
  '#34a853',
  '#e8710a',
  '#a142f4',
  '#d93068',
  '#0097a7',
  '#d5a600',
  '#6264d9',
  '#167447',
  '#d93629',
  '#9334a8',
  '#126678',
  '#a15134',
  '#8e9c27',
  '#df70ad',
  '#498acc',
  '#74767f',
  '#d28962',
  '#49976b',
  '#46559e',
  '#a76f26',
  '#bf477a',
  '#39a8ab',
  '#8866b5',
];
export const labelPaletteVersion = 2;
export function labelColour(id: string): string {
  let hash = 0;
  for (const character of id) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  return mapPalette[hash % mapPalette.length];
}

function hslHex(hue: number, saturation: number, lightness: number): string {
  const a = saturation * Math.min(lightness, 1 - lightness);
  return (
    '#' +
    [0, 8, 4]
      .map((offset) => {
        const k = (offset + hue / 30) % 12;
        const channel = lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return Math.round(channel * 255)
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
  );
}
function perceptualColour(hex: string): number[] {
  const channels = [1, 3, 5]
    .map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = channels;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const colourDistance = (a: number[], b: number[]) =>
  a.reduce((sum, value, i) => sum + (value - b[i]) ** 2, 0);
// Allocate across the label set, rather than hashing each label into a small
// palette. Farthest-point selection in OKLab spreads neighbouring assignments.
export function assignLabelColours(
  ids: string[],
  previous: Record<string, string> = {},
  overrides: Record<string, string> = {},
): Record<string, string> {
  const result = { ...previous };
  const candidates = [
    ...new Set([
      ...mapPalette,
      ...Array.from({ length: 720 }, (_, index) =>
        hslHex((index * 137.508) % 360, 0.62, [0.41, 0.53, 0.62][index % 3]),
      ),
    ]),
  ];
  const vectors = candidates.map(perceptualColour);
  const used = new Set(
    [...Object.values(previous), ...Object.values(overrides)].map((value) => value.toLowerCase()),
  );
  const distances = candidates.map(() => Infinity);
  const add = (hex: string) => {
    const vector = perceptualColour(hex);
    vectors.forEach((candidate, index) => {
      distances[index] = Math.min(distances[index], colourDistance(candidate, vector));
    });
  };
  used.forEach(add);
  let neighbour: number[] | undefined;
  for (const id of [...new Set(ids)]) {
    if (result[id]) {
      neighbour = perceptualColour(overrides[id] ?? result[id]);
      continue;
    }
    let best = -1;
    const candidateCount = mapPalette.some((colour) => !used.has(colour))
      ? mapPalette.length
      : candidates.length;
    candidates.forEach((candidate, index) => {
      if (index >= candidateCount || used.has(candidate)) return;
      const score =
        distances[index] + (neighbour ? colourDistance(vectors[index], neighbour) * 0.18 : 0);
      const bestScore =
        best < 0
          ? -1
          : distances[best] + (neighbour ? colourDistance(vectors[best], neighbour) * 0.18 : 0);
      if (best < 0 || score > bestScore) best = index;
    });
    const colour =
      best >= 0
        ? candidates[best]
        : hslHex((Object.keys(result).length * 137.508) % 360, 0.72, 0.56);
    result[id] = colour;
    used.add(colour);
    add(colour);
    neighbour = perceptualColour(colour);
  }
  return result;
}
export function addressKindLabel(kind: string): string {
  const label = kind.trim().replace(/[_-]+/g, ' ') || 'Other';
  return label[0].toLocaleUpperCase() + label.slice(1);
}

export function geoapifyEndpoint(key: string): string {
  return `https://api.geoapify.com/v1/geocode/search?apiKey=${encodeURIComponent(key.trim())}`;
}
export function mapTilerTiles(
  key: string,
  dark: boolean,
  detail: 'streets' | 'quiet' = 'streets',
): string {
  const style =
    detail === 'quiet'
      ? `dataviz-v4-${dark ? 'dark' : 'light'}`
      : `streets-v4${dark ? '-dark' : ''}`;
  return `https://api.maptiler.com/maps/${style}/256/{z}/{x}/{y}.png?key=${encodeURIComponent(key.trim())}`;
}
export function automaticLocation(
  candidates: MapCandidate[],
  mode: 'first' | 'strict',
): MapCandidate | undefined {
  return mode === 'first' ? candidates[0] : candidates.find((candidate) => candidate.automatic);
}

export function mapTilerEndpoint(key: string): string {
  return `https://api.maptiler.com/geocoding/?key=${encodeURIComponent(key.trim())}`;
}

// Shared addresses are resolved once, even when several contacts live together.
export function unresolvedAddresses(rows: MapAddress[], attempted: Set<string>): MapAddress[] {
  const seen = new Set(attempted);
  return rows.filter((row) => {
    if (row.location || seen.has(row.address_key)) return false;
    seen.add(row.address_key);
    return true;
  });
}

export function regenerationAddresses(rows: MapAddress[], includeManual = false): MapAddress[] {
  const manual = new Set(
    rows
      .filter(
        (row) =>
          row.location?.source === 'manual' || row.location?.source.includes('manual correction'),
      )
      .map((row) => row.address_key),
  );
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (seen.has(row.address_key) || (!includeManual && manual.has(row.address_key))) return false;
    seen.add(row.address_key);
    return true;
  });
}

// Match within a person's address type. Keep unchanged entries out of the
// comparison and leave multiple unmatched addresses unpaired.
export function addressMovements(
  before: MapAddress[],
  after: MapAddress[],
): { before: MapAddress; after: MapAddress }[] {
  const buckets = (rows: MapAddress[]) => {
    const map = new Map<string, MapAddress[]>();
    for (const row of rows) {
      const key = `${row.resource_name}\u0000${row.address_type}`;
      const group = map.get(key);
      if (group) group.push(row);
      else map.set(key, [row]);
    }
    return map;
  };
  const old = buckets(before);
  const current = buckets(after);
  const result: { before: MapAddress; after: MapAddress }[] = [];
  for (const [key, rows] of current) {
    const prior = old.get(key);
    if (!prior) continue;
    const priorKeys = new Set(prior.map((row) => row.address_key));
    const currentKeys = new Set(rows.map((row) => row.address_key));
    const removed = prior.filter((row) => !currentKeys.has(row.address_key));
    const added = rows.filter((row) => !priorKeys.has(row.address_key));
    if (removed.length === 1 && added.length === 1) {
      result.push({ before: removed[0], after: added[0] });
    }
  }
  return result;
}

export type AddressMovement = { before: MapAddress; after: MapAddress };
export type ObservedAddressMovement = AddressMovement & Pick<AddressObservation, 'sequence' | 'committed_at'>;

// Build trails from observations, never from the last position drawn on the map.
// Keep gaps and ambiguous address pairs intact instead of guessing a connection.
export function contactAddressMovements(
  history: AddressObservation[],
  selected: MapAddress,
  sequence: number,
): ObservedAddressMovement[] {
  const observations = history
    .filter((item) => item.sequence <= sequence)
    .sort((a, b) => a.sequence - b.sequence)
    .map((observation) => ({
      ...observation,
      addresses: observation.addresses.filter(
        (row) =>
          row.resource_name === selected.resource_name && row.address_type === selected.address_type,
      ),
    }));
  const repeatedType = observations.some(({ addresses }) => addresses.length > 1);
  const result: ObservedAddressMovement[] = [];
  let addressKey = selected.address_key;
  for (let index = observations.length - 1; index > 0; index--) {
    const { addresses, sequence, committed_at } = observations[index];
    if (repeatedType && !addresses.some((row) => row.address_key === addressKey)) break;
    const [move] = addressMovements(observations[index - 1].addresses, addresses);
    if (!move || (repeatedType && move.after.address_key !== addressKey)) continue;
    result.push({ ...move, sequence, committed_at });
    addressKey = move.before.address_key;
  }
  return result.reverse();
}

export function movementPath(move: AddressMovement): [number, number][] | null {
  const a = move.before.location,
    b = move.after.location;
  if (
    !a ||
    !b ||
    ![a, b].every(
      (point) =>
        Number.isFinite(point.latitude) &&
        Math.abs(point.latitude) <= 90 &&
        Number.isFinite(point.longitude) &&
        Math.abs(point.longitude) <= 180,
    )
  )
    return null;
  // Draw across the nearest world copy, including moves across the date line.
  const delta = ((b.longitude - a.longitude + 540) % 360) - 180;
  if (a.latitude === b.latitude && delta === 0) return null;
  return [
    [a.latitude, a.longitude],
    [b.latitude, a.longitude + delta],
  ];
}

export function validCoordinates(latitude: string, longitude: string): boolean {
  return (
    latitude.trim() !== '' &&
    longitude.trim() !== '' &&
    Number.isFinite(Number(latitude)) &&
    Number.isFinite(Number(longitude)) &&
    Math.abs(Number(latitude)) <= 90 &&
    Math.abs(Number(longitude)) <= 180
  );
}

export function distanceKm(
  a: Pick<MapLocation, 'latitude' | 'longitude'>,
  b: Pick<MapLocation, 'latitude' | 'longitude'>,
): number {
  const radians = (value: number) => (value * Math.PI) / 180;
  const latitude = radians(b.latitude - a.latitude);
  const longitude = radians(b.longitude - a.longitude);
  const h =
    Math.sin(latitude / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(longitude / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}
