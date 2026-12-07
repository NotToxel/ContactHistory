import { expect, test } from 'bun:test';
import {
  addressMovements,
  clusterPortraitLayout,
  contactAddressMovements,
  movementPath,
  filterMapAddresses,
  validCoordinates,
  distanceKm,
  mapTilerEndpoint,
  unresolvedAddresses,
  labelColour,
  mapPalette,
  mapTilerTiles,
  automaticLocation,
  assignLabelColours,
  addressKindLabel,
  addressSearchSourceLabel,
  regenerationAddresses,
  isSameAddressGroup,
  isSameLocationGroup,
  type MapAddress,
} from '../src/lib/contact-map';

test('search confirmation uses the returned source and hides custom provider credentials', () => {
  expect(addressSearchSourceLabel('Google Maps · session only')).toBe('Google Maps');
  expect(addressSearchSourceLabel('MapTiler · https://www.maptiler.com/copyright/')).toBe(
    'MapTiler',
  );
  expect(addressSearchSourceLabel('Geoapify · https://www.geoapify.com/')).toBe('Geoapify');
  expect(addressSearchSourceLabel('https://photon.komoot.io/api/')).toBe(
    'Photon (photon.komoot.io)',
  );
  expect(addressSearchSourceLabel('https://user:secret@search.example.test/api/?key=private')).toBe(
    'Photon (search.example.test)',
  );
  expect(addressSearchSourceLabel('')).toBe('Unknown provider');
});
const row = (overrides: Partial<MapAddress> = {}): MapAddress => ({
  resource_name: 'people/a',
  display_name: 'Alex',
  address: '10 High St',
  address_key: 'old',
  address_type: 'home',
  groups: ['contactGroups/family'],
  notes: 'Near station',
  location: null,
  avatar: null,
  ...overrides,
});
test('sidebar groups require distinct contacts with the same archived address', () => {
  const first = row();
  const second = row({ resource_name: 'people/b' });
  expect(isSameAddressGroup([first, second])).toBe(true);
  expect(isSameAddressGroup([first, row({ resource_name: 'people/b', address_key: 'nearby' })])).toBe(false);
  expect(isSameAddressGroup([first, first])).toBe(false);
  expect(isSameAddressGroup([])).toBe(false);
  expect(isSameAddressGroup([row({ address_key: '' }), row({ resource_name: 'people/b', address_key: '' })])).toBe(false);
});

test('shared pins require the same coordinates and distinct address rows', () => {
  const location = { latitude: 51.5, longitude: -0.1, label: '', source: 'manual' };
  const first = row({ location });
  const second = row({ resource_name: 'people/b', address_key: 'different', location: { ...location } });
  expect(isSameLocationGroup([first, second])).toBe(true);
  expect(isSameLocationGroup([first, { ...first, address_type: 'work' }])).toBe(true);
  expect(isSameLocationGroup([first, { ...second, location: { ...location, latitude: 51.501 } }])).toBe(false);
  expect(isSameLocationGroup([first, { ...second, location: { ...location, longitude: -0.101 } }])).toBe(false);
  expect(isSameLocationGroup([first, row({ resource_name: 'people/b' })])).toBe(false);
  expect(isSameLocationGroup([first, first])).toBe(false);
  expect(isSameLocationGroup([])).toBe(false);
});
test('a single portrait marker has an overflow badge only for additional people', () => {
  expect(clusterPortraitLayout(1, 'single').badge).toBe('');
  expect(clusterPortraitLayout(3, 'single').badge).toBe('+2');
});
test('label all matching, exclusions, photo and location filters intersect', () => {
  const family = 'contactGroups/family';
  const team = 'contactGroups/team';
  const both = row({
    groups: [family, team],
    avatar: 'data:image/png;base64,photo',
    location: { latitude: 51, longitude: 0, label: '', source: 'manual' },
  });
  const rows = [row(), both, row({ groups: ['contactGroups/myContacts'] })];
  expect(filterMapAddresses(rows, '', 'all', [family, team], false, { labelMatch: 'all' })).toEqual(
    [both],
  );
  expect(filterMapAddresses(rows, '', 'all', [family], false, { excludedGroups: [team] })).toEqual([
    rows[0],
  ]);
  expect(
    filterMapAddresses(rows, '', 'all', [], false, { location: 'located', photo: 'with' }),
  ).toEqual([both]);
  expect(
    filterMapAddresses(rows, '', 'all', [], false, { location: 'unresolved', photo: 'without' }),
  ).toEqual([rows[0], rows[2]]);
  expect(filterMapAddresses(rows, '', 'all', [], true)).toEqual([rows[2]]);
});

test('map text search scopes fields and combines words across the selected fields', () => {
  const alex = row({ display_name: 'Alex Smith', address: '10 High St', notes: 'Near station' });
  const bea = row({
    resource_name: 'people/b',
    display_name: 'Bea Jones',
    address: 'Station Road',
    notes: '',
  });
  const items = [alex, bea];
  const search = (text: string, options = {}) =>
    filterMapAddresses(items, text, 'all', [], false, options);
  expect(search('station', { searchScope: 'notes' })).toEqual([alex]);
  expect(search('station', { searchScope: 'addresses' })).toEqual([bea]);
  expect(search('station', { searchScope: 'names' })).toEqual([]);
  expect(search(' ALEX   smith ', { searchScope: 'names' })).toEqual([alex]);
  expect(search('station alex', { searchMatch: 'all' })).toEqual([alex]);
  expect(search('station alex', { searchMatch: 'phrase' })).toEqual([]);
  expect(search('station alex', { searchMatch: 'any' })).toEqual(items);
  expect(search('station alex', { searchScope: 'names', searchMatch: 'all' })).toEqual([]);
  expect(search('  \n ', { searchScope: 'notes', searchMatch: 'any' })).toEqual(items);
  expect(search('Smith 10')).toEqual([]); // Phrases cannot span unrelated fields.
  expect(filterMapAddresses(items, 'station', 'work', [], false, { searchMatch: 'any' })).toEqual(
    [],
  );
});
test('automatic queue resolves a shared address once and skips reviewed or saved addresses', () => {
  const saved = row({
    address_key: 'saved',
    location: { latitude: 0, longitude: 0, label: '', source: 'manual' },
  });
  const rows = [
    row(),
    row({ resource_name: 'people/b' }),
    saved,
    row({ address_key: 'reviewed' }),
    row({ address_key: 'new' }),
  ];
  expect(unresolvedAddresses(rows, new Set(['reviewed']))).toEqual([rows[0], rows[4]]);
  expect(mapTilerEndpoint(' abc&def ')).toBe('https://api.maptiler.com/geocoding/?key=abc%26def');
});
test('first-result matching works without strict confidence, with a strict alternative', () => {
  const candidates = [
    { latitude: 51, longitude: 0, label: 'First match', source: 'MapTiler', automatic: false },
  ];
  expect(automaticLocation(candidates, 'first')).toBe(candidates[0]);
  expect(automaticLocation(candidates, 'strict')).toBeUndefined();
  expect(automaticLocation([], 'first')).toBeUndefined();
});
test('automatic colours are stable and map tiles follow the selected theme', () => {
  expect(labelColour('contactGroups/family')).toBe(labelColour('contactGroups/family'));
  expect(mapPalette).toContain(labelColour('contactGroups/family'));
  expect(labelColour('contactGroups/family')).not.toBe(labelColour('contactGroups/work'));
  expect(mapTilerTiles('key', true)).toContain('/streets-v4-dark/');
  expect(mapTilerTiles('key', false)).toContain('/streets-v4/');
  expect(mapTilerTiles('key', true, 'quiet')).toContain('/dataviz-v4-dark/');
  const starred = row({ groups: ['contactGroups/starred'], notes: 'Notes' });
  expect(
    filterMapAddresses([row(), starred], '', 'all', [], false, { favorites: true, notes: true }),
  ).toEqual([starred]);
});
test('large label sets receive unique colours and existing assignments survive additions', () => {
  const ids = Array.from({ length: 80 }, (_, index) => `contactGroups/label-${index}`);
  const first = assignLabelColours(ids);
  expect(new Set(Object.values(first)).size).toBe(80);
  expect(assignLabelColours(ids)).toEqual(first);
  const expanded = assignLabelColours([...ids, 'contactGroups/new-label'], first);
  for (const id of ids) expect(expanded[id]).toBe(first[id]);
  expect(Object.values(first)).not.toContain(expanded['contactGroups/new-label']);
});
test('address kinds use proper initial case without changing archived contact names', () => {
  expect(addressKindLabel('home')).toBe('Home');
  expect(addressKindLabel('')).toBe('Other');
});
test('regeneration revisits provider results, protects manual corrections, and deduplicates addresses', () => {
  const manual = row({
    address_key: 'manual',
    location: { latitude: 1, longitude: 1, label: 'Correction', source: 'manual' },
  });
  const automatic = row({
    address_key: 'automatic',
    location: { latitude: 2, longitude: 2, label: 'Old result', source: 'MapTiler' },
  });
  const missing = row({ address_key: 'missing' });
  const rows = [manual, automatic, { ...automatic, resource_name: 'people/b' }, missing];
  expect(regenerationAddresses(rows)).toEqual([automatic, missing]);
  expect(regenerationAddresses(rows, true)).toEqual([manual, automatic, missing]);
  expect(regenerationAddresses([row({ address_key: 'manual' }), manual])).toEqual([]);
});
test('map filters combine search, type, and any selected label without matching unrelated rows', () => {
  const rows = [
    row(),
    row({
      resource_name: 'people/b',
      display_name: 'Bea',
      address_type: 'work',
      groups: ['contactGroups/team'],
    }),
    row({ resource_name: 'people/c', groups: [] }),
  ];
  expect(filterMapAddresses(rows, 'STATION', 'home', ['contactGroups/family'])).toEqual([rows[0]]);
  expect(
    filterMapAddresses(rows, '', 'work', ['contactGroups/team', 'contactGroups/family']),
  ).toEqual([rows[1]]);
  expect(filterMapAddresses(rows, '', 'all', [], true)).toEqual([rows[2]]);
});
test('movement needs changed address and unique same-type identity; missing or multiple addresses are not paired', () => {
  const old = row();
  const changed = row({ address: '20 High St', address_key: 'new' });
  expect(addressMovements([old], [changed])).toEqual([{ before: old, after: changed }]);
  expect(addressMovements([old], [row()])).toEqual([]);
  expect(addressMovements([old], [changed, row({ address_key: 'other' })])).toEqual([]);
  expect(addressMovements([old], [])).toEqual([]);
  expect(addressMovements([old], [row({ address_type: 'work', address_key: 'new' })])).toEqual([]);
  expect(addressMovements([old], [row({ resource_name: 'people/b', address_key: 'new' })])).toEqual(
    [],
  );
});
test('selected movement history is chronological, ends at the capture, and keeps gaps and address types separate', () => {
  const a = row();
  const b = row({ address_key: 'b', address: 'B Street' });
  const c = row({ address_key: 'c', address: 'C Street' });
  const work = (key: string) => row({ address_type: 'work', address_key: key });
  const observation = (sequence: number, addresses: MapAddress[]) => ({
    sequence,
    addresses,
    committed_at: '',
  });
  const history = [
    observation(5, [c]),
    observation(1, [a, work('work-a')]),
    observation(2, [b, work('work-b')]),
    observation(3, []),
    observation(4, [a]),
  ];
  expect(contactAddressMovements(history, a, 4)).toEqual([
    { before: a, after: b, sequence: 2, committed_at: '' },
  ]);
  expect(contactAddressMovements([], b, 2)).toEqual([]);
  expect(contactAddressMovements(history, row({ resource_name: 'people/other' }), 5)).toEqual([]);
});
test('moves match within each address type and ignore unchanged entries of the same type', () => {
  const home = row();
  const otherHome = row({ address_key: 'second-home' });
  const work = row({ address_type: 'work', address_key: 'old-work' });
  const newHome = row({ address_key: 'new-home' });
  const newWork = row({ address_type: 'work', address_key: 'new-work' });
  expect(addressMovements([home, work, otherHome], [newWork, otherHome, newHome])).toEqual([
    { before: work, after: newWork },
    { before: home, after: newHome },
  ]);
  expect(addressMovements([home, otherHome, work], [newWork, home, otherHome])).toEqual([
    { before: work, after: newWork },
  ]);
  expect(addressMovements([home, otherHome], [newHome, row({ address_key: 'third-home' })])).toEqual([]);
  const observations = [
    { sequence: 1, committed_at: '', addresses: [home, otherHome] },
    { sequence: 2, committed_at: '', addresses: [newHome, otherHome] },
  ];
  expect(contactAddressMovements(observations, otherHome, 2)).toEqual([]);
  expect(contactAddressMovements(observations, newHome, 2)).toEqual([
    { before: home, after: newHome, sequence: 2, committed_at: '' },
  ]);
});

test('movement paths use corrected endpoints, skip missing or identical positions, and cross the nearest date line', () => {
  const located = (key: string, latitude: number, longitude: number) =>
    row({
      address_key: key,
      location: { latitude, longitude, label: '', source: 'manual' },
    });
  const before = located('a', 10, 179);
  const after = located('b', 11, -179);
  expect(movementPath({ before, after })).toEqual([
    [10, 179],
    [11, 181],
  ]);
  expect(movementPath({ before: after, after: before })).toEqual([
    [11, -179],
    [10, -181],
  ]);
  expect(movementPath({ before, after: row() })).toBeNull();
  expect(movementPath({ before, after: located('b', 10, 179) })).toBeNull();
  expect(movementPath({ before, after: located('b', NaN, 0) })).toBeNull();
  expect(movementPath({ before, after: located('b', 91, 0) })).toBeNull();
  expect(movementPath({ before, after: located('b', 12, 13) })).toEqual([
    [10, 179],
    [12, 13],
  ]);
});

test('manual coordinates accept zero and reject blanks, non-finite numbers, and values outside Earth', () => {
  expect(validCoordinates('0', '0')).toBe(true);
  expect(validCoordinates('-90', '180')).toBe(true);
  for (const [lat, lon] of [
    ['', ''],
    [' ', '0'],
    ['91', '0'],
    ['0', '181'],
    ['NaN', '0'],
    ['0', 'Infinity'],
  ])
    expect(validCoordinates(lat, lon)).toBe(false);
});
test('nearby distances handle identical positions and the international date line', () => {
  expect(distanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0 })).toBe(0);
  expect(
    distanceKm({ latitude: 0, longitude: 179.9 }, { latitude: 0, longitude: -179.9 }),
  ).toBeCloseTo(22.24, 1);
  expect(
    distanceKm({ latitude: 51.5074, longitude: -0.1278 }, { latitude: 48.8566, longitude: 2.3522 }),
  ).toBeCloseTo(343.56, 0);
});
