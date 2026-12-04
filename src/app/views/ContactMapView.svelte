<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import type * as Leaflet from 'leaflet';
  import type { AppModel } from '../model.svelte';
  import MapSelect from '../../lib/MapSelect.svelte';
  import MapLabelColor from '../../lib/MapLabelColor.svelte';
  import MapToggle from '../../lib/MapToggle.svelte';
  import MapLabelActions from '../../lib/MapLabelActions.svelte';
  import MapSearchOptions from '../../lib/MapSearchOptions.svelte';
  import GoogleContactMap from '../../lib/GoogleContactMap.svelte';
  import { animateMapMovement } from '../../lib/map-movement-replay';
  import {
    contactMarkerContent,
    groupMarkerContent,
    groupMarkerKey,
    groupPopupContent,
    highlightGroupMarker,
    mapInitials as initials,
    markerVisualMatches,
  } from '../../lib/map-marker-content';
  import { cacheGooglePin, googlePinLifetime, loadGooglePins } from '../../lib/google-pin-cache';
  import { geocodeGoogleAddress, type GoogleMapController } from '../../lib/google-maps';
  import mapTilerLogoDark from '../../assets/maptiler-white.png';
  import mapTilerLogoLight from '../../assets/maptiler-dark.png';
  import { api, type Capture, type GroupRow } from '../../lib/ipc';
  import {
    mapApi,
    clusterPortraitLayout,
    isSameAddressGroup,
    isSameLocationGroup,
    type GroupStyle,
    filterMapAddresses,
    movementTrails,
    addressMovements,
    movementPath,
    validCoordinates,
    distanceKm,
    mapTilerEndpoint,
    unresolvedAddresses,
    labelColour,
    mapTilerTiles,
    automaticLocation,
    assignLabelColours,
    addressKindLabel,
    addressSearchSourceLabel,
    geoapifyEndpoint,
    regenerationAddresses,
    type MapCandidate,
    type MapFilters,
    type MapAddress,
    type MapLocation,
    type AddressObservation,
    type AddressMovement,
  } from '../../lib/contact-map';
  import 'leaflet/dist/leaflet.css';
  import 'leaflet.markercluster/dist/MarkerCluster.css';
  import '../../styles/contact-map.css';

  let { app }: { app: AppModel } = $props();
  let host: HTMLDivElement;
  let L: typeof Leaflet;
  let map: Leaflet.Map | undefined;
  let markers: Leaflet.LayerGroup | undefined;
  const contactMarkers = new Map<string, { marker: ContactMarker; element: HTMLElement }>();
  let markerRevision = $state(0);
  let markerConfiguration = '';
  let trails: Leaflet.LayerGroup | undefined;
  let world: Leaflet.GeoJSON | undefined;
  let tiles: Leaflet.TileLayer | undefined;
  let ready = $state(false);
  let snapshots = $state<Capture[]>([]);
  let sequence = $state<number | null>(null);
  let rows = $state<MapAddress[]>([]);
  let previous = $state<MapAddress[]>([]);
  let groups = $state<GroupRow[]>([]);
  let loading = $state(false);
  let error = $state('');
  let query = $state('');
  let filtersOpen = $state(false);
  let searchScope = $state<NonNullable<MapFilters['searchScope']>>('all');
  let searchMatch = $state<NonNullable<MapFilters['searchMatch']>>('phrase');
  let searchInput: HTMLInputElement;
  function clearMapSearch() {
    query = '';
    searchInput?.focus();
  }
  let addressType = $state('all');
  let selectedGroups = $state<string[]>([]);
  let ungrouped = $state(false);
  let labelQuery = $state('');
  let labelSort = $state('name');
  let sideTab = $state<'contacts' | 'labels' | 'map'>('contacts');
  let detailTab = $state<'location' | 'history' | 'notes'>('location');
  let clusterRows = $state<MapAddress[] | null>(null);
  type GroupPoint = { latitude: number; longitude: number };
  let groupPreview = $state.raw<{ rows: MapAddress[]; point: GroupPoint } | null>(null);
  let groupHeading = $state<HTMLHeadingElement>();
  let lookupText = $state('');
  let editingKey = '';
  let coordinatesDirty = false;
  const manualAddresses = new Set<string>();
  let autoColors = $state<Record<string, string>>({});
  let geocoder = $state<'maptiler' | 'geoapify' | 'photon' | 'google'>('maptiler');
  let googleKey = $state('');
  let googleMapId = $state('');
  let googleController = $state<GoogleMapController | null>(null);
  let googleLocations = $state<Record<string, MapLocation | null>>({});
  let savedLocations = $state<Record<string, MapLocation | null>>({});
  let regenScope = $state<'snapshot' | 'archive'>('snapshot');
  let regenIncludeManual = $state(false);
  let regenStatus = $state<'idle' | 'preparing' | 'running' | 'paused' | 'complete' | 'error'>(
    'idle',
  );
  const regenerating = $derived(regenStatus === 'preparing' || regenStatus === 'running');
  let regenProgress = $state({ processed: 0, total: 0, updated: 0, unmatched: 0 });
  let regenError = $state('');
  let regenQueue = $state<MapAddress[]>([]);
  let regenRun = 0;
  let geoapifyKey = $state('');
  let lookupCountry = $state('');
  let showProviderLogo = $state(true);
  let favorites = $state(false);
  let withNotes = $state(false);
  let inView = $state(false);
  let viewBounds = $state<{ south: number; north: number; west: number; east: number } | null>(
    null,
  );
  let dark = $state(document.documentElement.dataset.theme === 'dark');
  let mapDetail = $state<'streets' | 'quiet'>('streets');
  let lookupMode = $state<'first' | 'strict'>('first');
  let showScale = $state(false);
  let scale: Leaflet.Control.Scale | undefined;
  let zoom = $state(2);
  let labelMatch = $state<'any' | 'all'>('any');
  let excludedGroups = $state<string[]>([]);
  let locationFilter = $state<MapFilters['location']>('all');
  let photoFilter = $state<MapFilters['photo']>('all');
  let provider = $state<'maptiler' | 'custom' | 'google'>('maptiler');
  let apiKey = $state('');
  let automatic = $state(true);
  let resolving = $state('');
  let resolveError = $state('');
  let resolutions = $state<Record<string, MapCandidate[]>>({});
  let resolveRetry = $state(0);
  let markerStyle = $state<'faces' | 'names' | 'pins'>('faces');
  let groupStyle = $state<GroupStyle>('combined');
  let clustered = $state(true);
  let showTrails = $state(false);
  let showDirection = $state(false);
  let showNames = $state(false);
  let online = $state(false);
  const googleActive = $derived(provider === 'google' && online);
  function mappedAddress(row: MapAddress): MapAddress {
    const locations =
      googleActive && row.address_key in googleLocations ? googleLocations : savedLocations;
    return row.address_key in locations ? { ...row, location: locations[row.address_key] } : row;
  }
  const mappedRows = $derived(rows.map(mappedAddress));
  let tileError = $state(false);
  let tileUrl = $state('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  let tileCredit = $state('OpenStreetMap contributors');
  let endpoint = $state('https://photon.komoot.io/api/');
  const searchProviderLabel = $derived(
    geocoder === 'google'
      ? 'Google Maps'
      : geocoder === 'maptiler'
        ? 'MapTiler'
        : geocoder === 'geoapify'
          ? 'Geoapify'
          : addressSearchSourceLabel(endpoint),
  );
  const lookupEndpoint = $derived.by(() => {
    const base =
      geocoder === 'geoapify'
        ? geoapifyEndpoint(geoapifyKey)
        : geocoder === 'maptiler'
          ? mapTilerEndpoint(apiKey)
          : endpoint;
    let url: URL;
    try {
      url = new URL(base);
    } catch {
      return base;
    }
    if (lookupCountry.trim()) url.searchParams.set('country', lookupCountry.trim().toLowerCase());
    return url.toString();
  });
  const lookupReady = $derived(
    geocoder === 'google'
      ? googleActive && !!googleKey.trim()
      : geocoder === 'maptiler'
        ? !!apiKey.trim()
        : geocoder === 'geoapify'
          ? !!geoapifyKey.trim()
          : !!endpoint.trim(),
  );
  const streetUrl = $derived(
    provider === 'maptiler' ? mapTilerTiles(apiKey, dark, mapDetail) : tileUrl,
  );
  let colors = $state<Record<string, string>>({});
  let selected = $state('');
  let candidates = $state<MapCandidate[]>([]);
  let locating = $state(false);
  let locationError = $state('');
  let lookupFinished = $state(false);
  let latitude = $state('');
  let longitude = $state('');
  let placing = $state(false);
  let draftPoint = $state<{ latitude: number; longitude: number } | null>(null);
  let placementSaved = $state(false);
  let placeButton = $state<HTMLButtonElement>();
  function startPlacement() {
    draftPoint = null;
    placementSaved = false;
    locationError = '';
    playing = false;
    placing = true;
  }
  function cancelPlacement() {
    if (locating) return;
    placing = false;
    draftPoint = null;
    locationError = '';
    void tick().then(() => placeButton?.focus());
  }
  function previewPoint(point: { latitude: number; longitude: number }) {
    if (!placing || locating) return;
    draftPoint = {
      latitude: Number(point.latitude.toFixed(6)),
      longitude: Number(point.longitude.toFixed(6)),
    };
  }
  async function confirmPlacement() {
    if (!draftPoint || !active || locating) return;
    if (await save({ ...draftPoint, label: active.address, source: 'manual' })) {
      placing = false;
      draftPoint = null;
      placementSaved = true;
      await tick();
      placeButton?.focus();
    }
  }
  let playing = $state(false);
  let changesOnly = $state(false);
  let changesOpen = $state(false);
  let changesToggle = $state<HTMLButtonElement>();
  let contactBack = $state<HTMLButtonElement>();
  let replayRequest = $state.raw<{ move: AddressMovement; snapshot: number | null } | null>(null);
  let loadedSequence = $state<number | null>(null);
  let speed = $state(1800);
  let limit = $state(80);
  let history = $state<AddressObservation[]>([]);
  let historyLoading = $state(false);
  let historyError = $state('');
  let historyRetry = $state(0);
  let proximity = $state<{ latitude: number; longitude: number } | null>(null);
  let radiusKm = $state(0);
  let sort = $state('name');
  let revision = $state(0);
  let snapshotRetry = $state(0);
  let followResource = '';
  let followType = '';
  let fitNext = true;
  let loadRequest = 0;
  let accountRequest = 0;
  let locationRequest = 0;
  let zooming = false;
  let fitRequested: MapAddress[] | null = null;

  const filtered = $derived(
    filterMapAddresses(mappedRows, query, addressType, selectedGroups, ungrouped, {
      searchScope,
      searchMatch,
      labelMatch,
      excludedGroups,
      location: locationFilter,
      photo: photoFilter,
      favorites,
      notes: withNotes,
    }),
  );
  // Viewport and list sorting must not rebuild the map's marker/cluster layers.
  const scopedRows = $derived(
    proximity && radiusKm > 0
      ? filtered.filter((row) => row.location && distanceKm(proximity!, row.location) <= radiusKm)
      : filtered,
  );
  const stepChanges = $derived(
    addressMovements(previous.map(mappedAddress), mappedRows).filter((move) =>
      scopedRows.some((row) => rowId(row) === rowId(move.after)),
    ),
  );
  const movedPeople = $derived(new Set(stepChanges.map((move) => move.after.resource_name)));
  const replay = $derived(
    replayRequest &&
      replayRequest.snapshot === sequence &&
      !placing &&
      !playing &&
      selected === rowId(replayRequest.move.after) &&
      stepChanges.some((move) => rowId(move.after) === selected)
      ? replayRequest
      : null,
  );
  const mapRows = $derived(
    changesOnly ? scopedRows.filter((row) => movedPeople.has(row.resource_name)) : scopedRows,
  );
  const visible = $derived.by(() => {
    let items = mapRows;
    if (inView && viewBounds) {
      const bounds = viewBounds;
      items = items.filter((row) => {
        if (!row.location) return false;
        const longitude = ((((row.location.longitude + 180) % 360) + 360) % 360) - 180;
        return (
          row.location.latitude >= bounds.south &&
          row.location.latitude <= bounds.north &&
          (bounds.east - bounds.west >= 360 ||
            [longitude - 360, longitude, longitude + 360].some(
              (x) => x >= bounds.west && x <= bounds.east,
            ))
        );
      });
    }
    if (sort === 'distance' && proximity)
      return [...items].sort(
        (a, b) =>
          (a.location ? distanceKm(proximity!, a.location) : Infinity) -
          (b.location ? distanceKm(proximity!, b.location) : Infinity),
      );
    return [...items].sort(
      (a, b) =>
        (sort === 'address'
          ? a.address.localeCompare(b.address)
          : sort === 'type'
            ? a.address_type.localeCompare(b.address_type)
            : a.display_name.localeCompare(b.display_name)) ||
        a.display_name.localeCompare(b.display_name),
    );
  });
  const located = $derived(mapRows.filter((r) => r.location));
  const active = $derived(mappedRows.find((r) => rowId(r) === selected));
  function visibleGroupMembers(members: MapAddress[]) {
    const ids = new Set(members.map(rowId));
    return located.filter((row) => ids.has(rowId(row)));
  }
  const popupRows = $derived.by(() => {
    if (!groupPreview || placing || !clustered) return [];
    const members = visibleGroupMembers(groupPreview.rows);
    return new Set(members.map((row) => row.resource_name)).size > 1 ? members : [];
  });
  const highlightedGroup = $derived(
    popupRows.length
      ? groupMarkerKey(popupRows, rowId)
      : sideTab === 'contacts' && !selected && clusterRows
        ? groupMarkerKey(visibleGroupMembers(clusterRows), rowId)
        : '',
  );
  const listed = $derived(
    clusterRows
      ? visible.filter((row) => clusterRows!.some((member) => rowId(member) === rowId(row)))
      : visible,
  );
  const index = $derived(snapshots.findIndex((s) => s.sequence === sequence));
  const listedLocated = $derived(listed.filter((row) => row.location).length);
  const listedUnresolved = $derived(listed.length - listedLocated);
  const capture = $derived(snapshots.find((s) => s.sequence === sequence));
  const types = $derived([
    ...new Set(['home', 'work', 'other', ...rows.map((r) => r.address_type)]),
  ]);
  const movements = $derived(
    selected && (!active || !mapRows.some((row) => rowId(row) === selected))
      ? []
      : changesOnly || playing
        ? stepChanges
        : movementTrails(
            previous.map(mappedAddress),
            mappedRows,
            history.map((item) => ({ ...item, addresses: item.addresses.map(mappedAddress) })),
            active,
            sequence ?? 0,
          ).filter((move) => !!selected || mapRows.some((row) => rowId(row) === rowId(move.after))),
  );
  const groupOptions = $derived(
    groups
      .filter(
        (g) =>
          !['contactGroups/myContacts', 'contactGroups/starred'].includes(g.resource_name) &&
          rows.some((row) => row.groups.includes(g.resource_name)),
      )
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  const searchedGroups = $derived(
    groupOptions
      .filter((g) => g.name.toLocaleLowerCase().includes(labelQuery.trim().toLocaleLowerCase()))
      .sort((a, b) =>
        labelSort === 'count'
          ? groupCount(b.resource_name) - groupCount(a.resource_name) ||
            a.name.localeCompare(b.name)
          : a.name.localeCompare(b.name),
      ),
  );
  const unresolved = $derived(rows.filter((row) => !row.location));
  const filterCount = $derived(
    Number(!!query) +
      Number(searchScope !== 'all') +
      Number(searchMatch !== 'phrase') +
      Number(addressType !== 'all') +
      selectedGroups.length +
      excludedGroups.length +
      Number(ungrouped) +
      Number(locationFilter !== 'all') +
      Number(photoFilter !== 'all') +
      Number(radiusKm > 0) +
      Number(favorites) +
      Number(withNotes) +
      Number(inView),
  );
  const activeHistory = $derived(history.filter((h) => h.sequence <= (sequence ?? 0)));
  function rowId(row: MapAddress) {
    return `${row.resource_name}:${row.address_key}:${row.address_type}`;
  }
  function date(value: string) {
    return new Date(value).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }
  function color(row: MapAddress) {
    const group = row.groups
      .filter((g) => !['contactGroups/myContacts', 'contactGroups/starred'].includes(g))
      .sort()[0];
    return group
      ? (colors[group] ?? autoColors[group] ?? labelColour(group))
      : 'var(--google-blue)';
  }
  function groupCount(id: string) {
    return new Set(rows.filter((row) => row.groups.includes(id)).map((row) => row.resource_name))
      .size;
  }
  function setColour(id: string, value: string | null) {
    const next = { ...colors };
    if (value) next[id] = value;
    else delete next[id];
    colors = next;
    remember();
  }
  function hideLabel(id: string) {
    excludedGroups = excludedGroups.includes(id)
      ? excludedGroups.filter((group) => group !== id)
      : [...excludedGroups, id];
    selectedGroups = selectedGroups.filter((group) => group !== id);
    ungrouped = false;
  }
  function panelTabKey(event: KeyboardEvent) {
    const tabs = ['contacts', 'labels', 'map'] as const;
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? 2
          : (tabs.indexOf(sideTab) + (event.key === 'ArrowRight' ? 1 : 2)) % 3;
    sideTab = tabs[index];
    (event.currentTarget as HTMLElement)
      .querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [index]?.focus();
  }
  function updateLocation(addressKey: string, location: MapLocation | null) {
    savedLocations = { ...savedLocations, [addressKey]: location };
    const update = (items: MapAddress[]) =>
      items.map((item) => (item.address_key === addressKey ? { ...item, location } : item));
    rows = update(rows);
    previous = update(previous);
    history = history.map((item) => ({ ...item, addresses: update(item.addresses) }));
  }
  async function resolveAddress(
    account: string,
    address: string,
    fresh = false,
  ): Promise<MapCandidate[]> {
    const country = lookupCountry.trim();
    let results: MapCandidate[];
    if (geocoder === 'google') {
      if (!googleActive) throw new Error('Enable the Google map to use Google address search.');
      results = await geocodeGoogleAddress(googleKey, address, country, fresh, account);
    } else results = await mapApi.lookup(account, address, lookupEndpoint, fresh);
    return results.filter((candidate) => !candidate.expires_at || candidate.expires_at > Date.now()).map((candidate) => ({
      ...candidate,
      query: address,
      country_filter: geocoder === 'photon' ? '' : country.toUpperCase(),
    }));
  }
  async function storeLocation(account: string, row: MapAddress, location: MapLocation | null) {
    if (
      location?.source.startsWith('Google Maps') ||
      (provider === 'google' && (geocoder === 'google' || location?.source === 'manual')) ||
      (!location && row.location?.source.startsWith('Google Maps'))
    ) {
      const result = location
        ? {
            ...location,
            source:
              location.source === 'manual'
                ? 'Google Maps · manual correction'
                : location.source,
            expires_at:
              location.expires_at ??
              (location.source === 'manual' ? row.location?.expires_at : undefined) ??
              Date.now() + googlePinLifetime,
          }
        : null;
      if (result && result.expires_at <= Date.now()) {
        throw new Error('This Google location expired. Search for the address again.');
      }
      cacheGooglePin(account, row.address_key, result);
      if (app.selected?.id === account) {
        googleLocations = { ...googleLocations, [row.address_key]: result };
      }
      return;
    }
    await mapApi.save(account, row.address, location);
    cacheGooglePin(account, row.address_key, null);
    if (app.selected?.id === account) {
      const next = { ...googleLocations };
      delete next[row.address_key];
      googleLocations = next;
      updateLocation(row.address_key, location);
    }
  }
  function pauseRegeneration() {
    regenRun++;
    regenStatus = 'paused';
    automatic = false;
    remember();
  }
  async function regenerateLocations(resume = false) {
    const account = app.selected?.id,
      target = sequence;
    if (!account || !target || !lookupReady || regenerating) return;
    const run = ++regenRun;
    regenError = '';
    resolveError = '';
    if (!resume) {
      regenStatus = 'preparing';
      regenProgress = { processed: 0, total: 0, updated: 0, unmatched: 0 };
      try {
        let addresses = [...mappedRows];
        if (regenScope === 'archive') {
          addresses = await mapApi.regenerationAddresses(account);
          if (run !== regenRun) return;
        }
        regenQueue = regenerationAddresses(
          addresses.map((row) =>
            googleActive && row.address_key in googleLocations
              ? { ...row, location: googleLocations[row.address_key] }
              : row,
          ),
          regenIncludeManual,
        );
        regenProgress = { ...regenProgress, total: regenQueue.length };
      } catch (e) {
        if (run === regenRun) {
          regenError = `Could not prepare addresses: ${String(e)}`;
          regenStatus = 'error';
        }
        return;
      }
    }
    regenStatus = 'running';
    try {
      while (regenProgress.processed < regenQueue.length) {
        const row = regenQueue[regenProgress.processed];
        const results = await resolveAddress(account, row.address, true);
        if (run !== regenRun) return;
        const match = automaticLocation(results, lookupMode);
        if (match) {
          await storeLocation(account, row, match);
          if (run !== regenRun) return;
        }
        resolutions = { ...resolutions, [row.address_key]: results };
        regenProgress = {
          ...regenProgress,
          processed: regenProgress.processed + 1,
          updated: regenProgress.updated + Number(!!match),
          unmatched: regenProgress.unmatched + Number(!match),
        };
      }
      if (run === regenRun) {
        regenStatus = 'complete';
        fitNext = true;
        fitAll();
      }
    } catch (e) {
      if (run === regenRun) {
        regenError = String(e);
        regenStatus = 'error';
      }
    }
  }
  $effect(() => {
    app.selected?.id;
    sequence;
    provider;
    geocoder;
    lookupEndpoint;
    googleKey;
    lookupMode;
    regenScope;
    regenIncludeManual;
    online;
    return () => {
      regenRun++;
      regenQueue = [];
      regenStatus = 'idle';
      regenError = '';
    };
  });
  type ContactMarker = Leaflet.Marker & { contactRow: MapAddress };
  function clusterContacts(group: Leaflet.MarkerCluster): MapAddress[] {
    return group
      .getAllChildMarkers()
      .map((marker) => (marker as ContactMarker).contactRow)
      .filter((row): row is MapAddress => !!row);
  }
  function clusterIcon(group: Leaflet.MarkerCluster) {
    const members = clusterContacts(group);
    const key = groupMarkerKey(members, rowId);
    const element = groupMarkerContent(
      members,
      markerStyle,
      groupStyle,
      color,
      key,
      key === untrack(() => highlightedGroup),
    );
    return L.divIcon({
      html: element,
      className: 'contact-map-cluster-icon',
      iconSize: [60, 60],
      iconAnchor: [30, 30],
    });
  }
  function updateViewport() {
    if (!map) return;
    zoom = map.getZoom();
    const bounds = map.getBounds();
    viewBounds = {
      south: bounds.getSouth(),
      north: bounds.getNorth(),
      west: bounds.getWest(),
      east: bounds.getEast(),
    };
  }
  function textNode(text: string) {
    const node = document.createElement('span');
    node.textContent = text;
    return node;
  }

  onMount(() => {
    let disposed = false;
    let observer: ResizeObserver | undefined;
    const expiryTimer = setInterval(() => {
      const now = Date.now();
      const expired = Object.entries(googleLocations)
        .filter(([, value]) => value && (value.expires_at ?? 0) <= now)
        .map(([key]) => key);
      for (const key of expired) manualAddresses.delete(key);
      if (active && expired.includes(active.address_key)) {
        editingKey = '';
        candidates = [];
        latitude = '';
        longitude = '';
        coordinatesDirty = false;
      }
      googleLocations = Object.fromEntries(
        Object.entries(googleLocations).filter(
          ([, value]) => !value || (value.expires_at ?? 0) > now,
        ),
      );
      resolutions = Object.fromEntries(
        Object.entries(resolutions).filter(([, values]) =>
          values.every((value) => !value.source.startsWith('Google Maps') || (value.expires_at ?? 0) > now),
        ),
      );
    }, 3600000);
    const themeObserver = new MutationObserver(() => {
      dark = document.documentElement.dataset.theme === 'dark';
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    void (async () => {
      try {
        const leaflet = await import('leaflet');
        L = leaflet.default ?? leaflet;
        // markercluster extends the same Leaflet instance, including in WebView2.
        (window as unknown as { L: typeof Leaflet }).L = L;
        await import('leaflet.markercluster');
        const geo = await import('../../assets/world-map.json');
        if (disposed) return;
        // SVG resolves the app's live theme tokens; Canvas2D does not resolve var().
        map = L.map(host, {
          center: [28, 0],
          zoom: 2,
          minZoom: 1,
          maxZoom: 19,
          worldCopyJump: true,
          zoomControl: false,
          attributionControl: false,
          zoomAnimation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          markerZoomAnimation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          wheelDebounceTime: 80,
          wheelPxPerZoomLevel: 100,
        });
        world = L.geoJSON(geo.default as GeoJSON.GeoJsonObject, {
          style: {
            color: 'var(--google-border)',
            weight: 1,
            fillColor: 'var(--google-surface-active)',
            fillOpacity: 1,
          },
          interactive: false,
        }).addTo(map);
        scale = L.control.scale({ imperial: false, position: 'bottomleft', maxWidth: 110 });
        host.addEventListener('click', routeMapLink, true);
        map.on('moveend zoomend', updateViewport);
        map.on('zoomstart', () => {
          zooming = true;
        });
        map.on('zoomend', () => {
          zooming = false;
          if (fitRequested) {
            const items = fitRequested;
            fitRequested = null;
            fitRows(items);
          }
        });
        updateViewport();
        trails = L.layerGroup().addTo(map);
        map.on('click', (event: Leaflet.LeafletMouseEvent) => {
          closeGroupPopup();
          previewPoint({ latitude: event.latlng.lat, longitude: event.latlng.lng });
        });
        observer = new ResizeObserver(() => map?.invalidateSize());
        observer.observe(host);
        ready = true;
      } catch (e) {
        if (!disposed) error = `Could not open the map: ${String(e)}`;
      }
    })();
    return () => {
      disposed = true;
      regenRun++;
      clearInterval(expiryTimer);
      loadRequest++;
      accountRequest++;
      locationRequest++;
      observer?.disconnect();
      themeObserver.disconnect();
      host?.removeEventListener('click', routeMapLink, true);
      map?.remove();
      map = undefined;
    };
  });
  function routeMapLink(event: MouseEvent) {
    const link = (event.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    if (/^https?:$/.test(link.protocol)) external(link.href);
  }
  $effect(() => {
    if (!ready || !map || !scale) return;
    if (showScale && !googleActive) scale.addTo(map);
    else scale.remove();
  });

  $effect(() => {
    const account = app.selected?.id;
    const current = app.capture?.sequence;
    snapshotRetry;
    // Newly captured/deleted snapshots refresh the independent map timeline.
    const snapshotSignature = app.captures.map((c) => c.sequence).join(',');
    snapshotSignature;
    if (!account) return;
    const request = ++accountRequest;
    loadRequest++;
    locationRequest++;
    playing = false;
    rows = [];
    previous = [];
    loadedSequence = null;
    changesOnly = false;
    groups = [];
    history = [];
    selected = '';
    snapshots = [];
    sequence = null;
    followResource = '';
    followType = '';
    loading = true;
    error = '';
    untrack(() => {
      selectedGroups = [];
      excludedGroups = [];
      labelQuery = '';
      labelMatch = 'any';
      locationFilter = 'all';
      photoFilter = 'all';
      ungrouped = false;
      clusterRows = null;
      closeGroupPopup();
      manualAddresses.clear();
      autoColors = {};
      geocoder = 'maptiler';
      googleKey = '';
      googleMapId = '';
      googleLocations = loadGooglePins(account);
      savedLocations = {};
      showTrails = false;
      showDirection = false;
      geoapifyKey = '';
      lookupCountry = '';
      showProviderLogo = true;
      favorites = false;
      withNotes = false;
      inView = false;
      resolutions = {};
      resolveError = '';
      provider = 'maptiler';
      apiKey = '';
      automatic = true;
      addressType = 'all';
      query = '';
      searchScope = 'all';
      searchMatch = 'phrase';
      online = false;
      fitNext = true;
      proximity = null;
      radiusKm = 0;
      sort = 'name';
      try {
        const saved = JSON.parse(localStorage.getItem(`contact-map:${account}`) ?? '{}');
        provider = ['custom', 'google'].includes(saved.provider) ? saved.provider : 'maptiler';
        googleKey = typeof saved.googleKey === 'string' ? saved.googleKey : '';
        googleMapId = typeof saved.googleMapId === 'string' ? saved.googleMapId : '';
        apiKey = typeof saved.apiKey === 'string' ? saved.apiKey : '';
        automatic = saved.automatic !== false;
        lookupMode = saved.lookupMode === 'strict' ? 'strict' : 'first';
        groupStyle = ['stacked', 'number', 'single'].includes(saved.groupStyle)
          ? saved.groupStyle
          : 'combined';
        mapDetail = saved.mapDetail === 'quiet' ? 'quiet' : 'streets';
        showScale = saved.showScale === true;
        online = saved.online === true;
        tileUrl =
          typeof saved.tileUrl === 'string'
            ? saved.tileUrl
            : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
        tileCredit =
          typeof saved.tileCredit === 'string' ? saved.tileCredit : 'OpenStreetMap contributors';
        colors = Object.fromEntries(
          Object.entries(saved.colors ?? {}).filter(
            ([, v]) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v),
          ) as [string, string][],
        );
        autoColors = Object.fromEntries(
          Object.entries(saved.autoColors ?? {}).filter(
            ([, value]) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
          ),
        ) as Record<string, string>;
        geocoder = ['geoapify', 'photon', 'google'].includes(saved.geocoder)
          ? saved.geocoder
          : saved.provider === 'custom'
            ? 'photon'
            : 'maptiler';
        geoapifyKey = typeof saved.geoapifyKey === 'string' ? saved.geoapifyKey : '';
        lookupCountry = typeof saved.lookupCountry === 'string' ? saved.lookupCountry : '';
        showProviderLogo = saved.showProviderLogo !== false;
        endpoint =
          typeof saved.endpoint === 'string' ? saved.endpoint : 'https://photon.komoot.io/api/';
      } catch {
        colors = {};
      }
    });
    mapApi
      .snapshots(account)
      .then((items) => {
        if (request !== accountRequest) return;
        snapshots = items;
        sequence = items.some((c) => c.sequence === current)
          ? current!
          : (items.at(-1)?.sequence ?? null);
        if (!sequence) loading = false;
      })
      .catch((e) => {
        if (request === accountRequest) {
          error = String(e);
          loading = false;
        }
      });
  });
  $effect(() => {
    const account = app.selected?.id;
    const target = sequence;
    revision;
    if (!account || !target) return;
    const request = ++loadRequest;
    loading = true;
    error = '';
    const prior = untrack(() => snapshots[snapshots.findIndex((s) => s.sequence === target) - 1]);
    Promise.all([
      mapApi.snapshot(account, target),
      prior ? mapApi.snapshot(account, prior.sequence) : Promise.resolve([]),
      api.groups(account, target),
    ])
      .then(([items, old, labels]) => {
        if (request !== loadRequest) return;
        rows = items;
        previous = old;
        loadedSequence = target;
        groups = labels;
        autoColors = assignLabelColours(
          [...labels]
            .sort((a, b) => a.name.localeCompare(b.name))
            .filter(
              (label) =>
                !['contactGroups/myContacts', 'contactGroups/starred'].includes(
                  label.resource_name,
                ),
            )
            .map((label) => label.resource_name),
          untrack(() => autoColors),
          untrack(() => colors),
        );
        clusterRows = null;
        closeGroupPopup();
        remember();
        if (followResource && !untrack(() => changesOnly)) {
          const matches = items.filter(
            (r) => r.resource_name === followResource && r.address_type === followType,
          );
          if (matches.length === 1) selected = rowId(matches[0]);
        }
      })
      .catch((e) => {
        if (request === loadRequest) {
          error = `Could not load this snapshot: ${String(e)}`;
          playing = false;
        }
      })
      .finally(() => {
        if (request === loadRequest) loading = false;
      });
    return () => {
      if (request === loadRequest) loadRequest++;
    };
  });
  $effect(() => {
    const row = active;
    const identity = row ? `${provider}:${googleActive}:${rowId(row)}` : '';
    untrack(() => {
      if (identity === editingKey) return;
      editingKey = identity;
      candidates = row ? (resolutions[row.address_key] ?? []) : [];
      lookupFinished = !!row && row.address_key in resolutions;
      locationError = '';
      locationRequest++;
      locating = false;
      placing = false;
      draftPoint = null;
      placementSaved = false;
      lookupText = row?.address ?? '';
      detailTab = 'location';
      latitude = row?.location ? String(row.location.latitude) : '';
      longitude = row?.location ? String(row.location.longitude) : '';
      coordinatesDirty = false;
    });
  });
  $effect(() => {
    if (sideTab !== 'contacts' || detailTab !== 'location') {
      placing = false;
      draftPoint = null;
    }
  });
  $effect(() => {
    const point = placing ? draftPoint : null;
    if (!ready || !map || googleActive || !point) return;
    const preview = L.marker([point.latitude, point.longitude], {
      icon: L.divIcon({
        className: 'map-draft-icon',
        html: '<span class="material-symbols-outlined map-draft-pin" aria-hidden="true">location_on</span>',
        iconSize: [44, 48],
        iconAnchor: [22, 44],
      }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 2000,
    }).addTo(map);
    return () => {
      preview.remove();
    };
  });
  $effect(() => {
    const key = active?.address_key;
    const results = key ? resolutions[key] : undefined;
    candidates = (results ?? []).filter(
      (candidate) => googleActive || !candidate.source.startsWith('Google Maps'),
    );
    lookupFinished =
      results !== undefined &&
      (googleActive || results.every((candidate) => !candidate.source.startsWith('Google Maps')));
  });
  // Resolve one distinct address at a time. Cleanup discards late results after
  // account, snapshot or provider changes; saved coordinates remain account scoped.
  $effect(() => {
    const account = app.selected?.id;
    const enabled =
      automatic &&
      online &&
      geocoder !== 'photon' &&
      lookupReady &&
      !regenerating &&
      regenStatus !== 'error';
    const targetEndpoint = lookupEndpoint;
    const mode = lookupMode;
    resolveRetry;
    const pending = unresolvedAddresses(
      mappedRows,
      new Set([...Object.keys(resolutions), ...manualAddresses]),
    );
    if (!account || !enabled || loading || resolveError || !pending.length) return;
    const row = pending[0];
    let cancelled = false;
    resolving = row.address_key;
    void (async () => {
      try {
        const results = await resolveAddress(account, row.address);
        if (cancelled) return;
        const match = automaticLocation(results, mode);
        if (match) {
          await storeLocation(account, row, match);
          if (cancelled) return;
          if (pending.length === 1) fitNext = true;
          if (untrack(() => active?.address_key === row.address_key) && !coordinatesDirty) {
            latitude = String(match.latitude);
            longitude = String(match.longitude);
          }
        }
        resolutions = { ...resolutions, [row.address_key]: results };
      } catch (e) {
        if (!cancelled) resolveError = `Automatic lookup paused: ${String(e)}`;
      } finally {
        if (!cancelled) resolving = '';
      }
    })();
    return () => {
      cancelled = true;
      resolving = '';
    };
  });
  $effect(() => {
    const account = app.selected?.id;
    const resource = active?.resource_name;
    revision;
    historyRetry;
    let cancelled = false;
    history = [];
    historyError = '';
    if (!account || !resource) {
      historyLoading = false;
      return;
    }
    historyLoading = true;
    mapApi
      .history(account, resource)
      .then((items) => {
        if (!cancelled) history = items;
      })
      .catch((e) => {
        if (!cancelled) historyError = String(e);
      })
      .finally(() => {
        if (!cancelled) historyLoading = false;
      });
    return () => {
      cancelled = true;
    };
  });
  $effect(() => {
    query;
    searchScope;
    searchMatch;
    addressType;
    selectedGroups;
    ungrouped;
    limit = 80;
  });
  $effect(() => {
    if (!playing || loading) return;
    if (index >= snapshots.length - 1) {
      playing = false;
      return;
    }
    const timer = setTimeout(() => {
      sequence = snapshots[index + 1].sequence;
    }, speed);
    return () => clearTimeout(timer);
  });
  $effect(() => {
    const enabled = online && provider !== 'google';
    const url = streetUrl;
    const credit = provider === 'maptiler' ? '© MapTiler' : tileCredit;
    if (!ready || !map) return;
    tiles?.remove();
    tiles = undefined;
    tileError = false;
    if (enabled && (provider !== 'maptiler' || apiKey.trim())) {
      try {
        if (
          !/^https:\/\//.test(url) ||
          !url.includes('{z}') ||
          !url.includes('{x}') ||
          !url.includes('{y}')
        )
          throw new Error('Use an HTTPS tile URL containing {z}, {x}, and {y}.');
        world?.addTo(map);
        tiles = L.tileLayer(url, {
          maxZoom: 19,
          detectRetina: true,
          attribution:
            (provider === 'maptiler'
              ? '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noreferrer">© MapTiler</a>'
              : textNode(credit).outerHTML) +
            ' · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>',
          crossOrigin: false,
        }).addTo(map);
        tiles.on('tileerror', () => {
          tileError = true;
        });
        tiles.on('load', () => {
          if (!tileError) world?.remove();
        });
      } catch (e) {
        error = String(e);
        online = false;
        world?.addTo(map);
      }
    } else {
      world?.addTo(map);
    }
  });
  $effect(() => {
    const data = located;
    const style = markerStyle;
    groupStyle;
    const cluster = clustered;
    const names = showNames;
    const palette = colors;
    autoColors;
    groupOptions;
    palette;
    if (!ready || !map) return;
    if (googleActive) {
      markers?.remove();
      trails?.clearLayers();
      return;
    }
    untrack(() => {
      const chosen = selected;
      const configuration = JSON.stringify([style, groupStyle, cluster, names]);
      if (configuration !== markerConfiguration) {
        markers?.remove();
        markers = undefined;
        contactMarkers.clear();
        markerConfiguration = configuration;
      }
      const fresh = !markers;
      markers ??= cluster
        ? L.markerClusterGroup({
            showCoverageOnHover: false,
            maxClusterRadius: 68,
            spiderfyDistanceMultiplier: 1.7,
            zoomToBoundsOnClick: false,
            spiderfyOnMaxZoom: false,
            animate: false,
            iconCreateFunction: clusterIcon,
          })
        : L.layerGroup();
      const keep = new Set(data.map(rowId));
      const remove: Leaflet.Marker[] = [];
      const add: Leaflet.Marker[] = [];
      for (const [id, entry] of contactMarkers) {
        if (keep.has(id)) continue;
        remove.push(entry.marker);
        contactMarkers.delete(id);
      }
      for (const row of data) {
        const id = rowId(row);
        const ring = color(row);
        const existing = contactMarkers.get(id);
        if (
          existing &&
          markerVisualMatches(existing.marker.contactRow, row) &&
          existing.element.style.getPropertyValue('--marker-color') === ring
        ) {
          existing.marker.contactRow = row;
          continue;
        }
        if (existing) remove.push(existing.marker);
        const point = row.location!;
        const el = contactMarkerContent(row, style, ring);
        el.classList.toggle('chosen', id === chosen);
        const marker = L.marker([point.latitude, point.longitude], {
          icon: L.divIcon({
            html: el,
            className: 'contact-map-icon',
            iconSize: style === 'names' ? [140, 32] : [42, 42],
            iconAnchor: style === 'names' ? [70, 16] : [21, 21],
          }),
          title: `${row.display_name} · ${addressKindLabel(row.address_type)}: ${row.address}`,
          alt: row.display_name,
          zIndexOffset: rowId(row) === chosen ? 1000 : 0,
        }) as ContactMarker;
        marker.contactRow = row;
        contactMarkers.set(id, { marker, element: el });
        marker.bindTooltip(
          textNode(`${row.display_name} · ${addressKindLabel(row.address_type)}`),
          {
            permanent: names && style !== 'names',
            direction: 'top',
            offset: [0, -18],
          },
        );
        marker.on('click', () => {
          choose(marker.contactRow);
        });
        add.push(marker);
      }
      if (markers instanceof L.MarkerClusterGroup) {
        if (remove.length) markers.removeLayers(remove);
        if (add.length) markers.addLayers(add);
      } else {
        remove.forEach((marker) => markers!.removeLayer(marker));
        add.forEach((marker) => markers!.addLayer(marker));
      }
      if (!map!.hasLayer(markers)) markers.addTo(map!);
      if (remove.length || add.length) markerRevision++;
      if (cluster && fresh)
        markers.on('clusterclick', (event: Leaflet.LeafletEvent) => {
          const group = (event as Leaflet.LeafletEvent & { layer: Leaflet.MarkerCluster }).layer;
          const members = clusterContacts(group);
          if (
            isSameAddressGroup(members) ||
            isSameLocationGroup(members) ||
            map!.getZoom() >= map!.getMaxZoom()
          ) {
            const point = group.getLatLng();
            showGroup(members, { latitude: point.lat, longitude: point.lng });
          } else {
            closeGroupPopup();
            group.zoomToBounds({ padding: [48, 48], maxZoom: map!.getMaxZoom() });
          }
        });
      if (fitNext && data.length) {
        fitNext = false;
        fitAll();
      }
    });
  });
  $effect(() => {
    const point = groupPreview?.point;
    const members = popupRows;
    colors;
    autoColors;
    if (!ready || !map || googleActive || !point || !members.length) return;
    const content = untrack(() =>
      groupPopupContent(members, color, choose, openPreviewGroup, closeGroupPopup),
    );
    const popup = L.popup({
      className: 'map-group-leaflet-popup',
      closeButton: false,
      closeOnClick: false,
      maxWidth: 256,
      minWidth: 180,
      offset: [0, -30],
      autoPanPadding: [16, 16],
    })
      .setLatLng([point.latitude, point.longitude])
      .setContent(content)
      .openOn(map);
    popup.on('remove', closeGroupPopup);
    return () => {
      popup.off('remove', closeGroupPopup);
      popup.remove();
    };
  });
  $effect(() => {
    const key = highlightedGroup;
    if (ready && !googleActive) highlightGroupMarker(host, key);
  });
  $effect(() => {
    const chosen = selected;
    const showMoves = showTrails || changesOnly || playing;
    const moved = movedPeople;
    markerRevision;
    for (const [id, { marker, element }] of contactMarkers) {
      element.classList.toggle('chosen', id === chosen);
      element.classList.toggle('moved', showMoves && moved.has(marker.contactRow.resource_name));
      marker.setZIndexOffset(id === chosen ? 1000 : 0);
    }
  });
  $effect(() => {
    const changes = movements;
    const show = !replay && (showTrails || changesOnly || playing);
    const direction = showDirection || changesOnly || playing;
    colors;
    autoColors;
    if (!ready || !trails || googleActive) return;
    untrack(() => {
      trails!.clearLayers();
      const draw = (a: MapAddress, b: MapAddress) => {
        const path = movementPath({ before: a, after: b });
        if (!path) return;
        const points = path as [number, number][];
        const description = `${b.display_name} · From: ${a.address} · To: ${b.address}`;
        L.polyline(points, {
          className: 'map-movement-line',
          color: color(b),
          weight: 2,
          opacity: 0.7,
          dashArray: '6 7',
        })
          .bindTooltip(textNode(description))
          .addTo(trails!);
        L.circleMarker(points[0], {
          radius: 5,
          color: color(b),
          weight: 2,
          fillOpacity: 0.25,
        })
          .bindTooltip(textNode(description))
          .addTo(trails!);
        if (direction) {
          const start = map!.project(points[0]),
            end = map!.project(points[1]);
          const angle = (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
          const arrow = document.createElement('div');
          arrow.className = 'map-movement-arrow';
          arrow.style.color = color(b);
          arrow.style.transform = `rotate(${angle}deg)`;
          arrow.innerHTML =
            '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4 3L15 10L4 17" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
          L.marker(map!.unproject(start.add(end).divideBy(2)), {
            icon: L.divIcon({
              html: arrow,
              className: 'map-movement-icon',
              iconSize: [20, 20],
              iconAnchor: [10, 10],
            }),
            keyboard: false,
          })
            .bindTooltip(textNode(description))
            .addTo(trails!);
        }
      };
      if (show) for (const move of changes) draw(move.before, move.after);
    });
    return () => trails?.clearLayers();
  });
  $effect(() => {
    const move = replay?.move;
    if (!ready || !map || googleActive || !move) return;
    const path = movementPath(move);
    if (!path) return;
    const layer = L.layerGroup().addTo(map);
    const stroke = 'var(--google-blue)';
    const route = L.polyline([path[0]], {
      className: 'map-move-replay-route',
      color: stroke,
      weight: 4,
      interactive: false,
    }).addTo(layer);
    L.circleMarker(path[0], {
      className: 'map-move-replay-origin',
      radius: 6,
      color: stroke,
      fillColor: 'var(--google-surface)',
      fillOpacity: 1,
      interactive: false,
    }).addTo(layer);
    const dot = L.marker(path[0], {
      icon: L.divIcon({ className: 'map-move-replay-dot', iconSize: [14, 14], iconAnchor: [7, 7] }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 1500,
    }).addTo(layer);
    const stop = animateMapMovement(path, (point, finished) => {
      route.setLatLngs([path[0], point]);
      if (finished) {
        route.getElement()?.classList.add('is-complete');
        layer.removeLayer(dot);
      } else {
        dot.setLatLng(point);
      }
    });
    return () => {
      stop?.();
      layer.remove();
    };
  });

  $effect(() => {
    const data = located,
      controller = googleController;
    if (googleActive && controller && data.length && fitNext) {
      fitNext = false;
      controller.fit(data);
    }
  });

  $effect(() => {
    const changes = movements;
    const chosen = active;
    const show = showTrails;
    ready;
    googleController;
    if (show && !replay && chosen && changes.length)
      untrack(() => fitRows([chosen, ...changes.flatMap((move) => [move.before, move.after])]));
  });

  $effect(() => {
    const changes = stepChanges;
    ready;
    googleController;
    if (changesOnly && loadedSequence === sequence && changes.length)
      untrack(() => fitRows(changes.flatMap((move) => [move.before, move.after])));
  });

  function fitAll() {
    fitRows(changesOnly ? stepChanges.flatMap((move) => [move.before, move.after]) : located);
  }
  function fitRows(items: MapAddress[]) {
    const points = items.filter((row) => row.location);
    if (googleActive) {
      googleController?.fit(points);
      return;
    }
    if (!map || !points.length) return;
    if (zooming) {
      fitRequested = points;
      return;
    }
    map.stop();
    map.invalidateSize({ pan: false });
    const bounds = L.latLngBounds(
      points.map((r) => [r.location!.latitude, r.location!.longitude] as [number, number]),
    );
    map.fitBounds(bounds, { padding: [45, 45], maxZoom: 12, animate: false });
  }
  async function viewLabelContacts(id: string) {
    const account = app.selected?.id;
    const snapshot = sequence;
    if (!account || snapshot === null) return;
    try {
      if (app.capture?.sequence !== snapshot) await app.changeCapture(snapshot);
      if (app.selected?.id !== account) return;
      app.search = '';
      app.searchDropdownOpen = false;
      app.missingFields = [];
      app.isolateLabelFilter(id);
      app.navigate('contacts');
    } catch (e) {
      error = `Could not open label contacts: ${String(e)}`;
    }
  }
  function centreLabel(id: string) {
    resetFilters();
    selectedGroups = [id];
    selected = '';
    fitNext = false;
    fitRows(mappedRows.filter((row) => row.groups.includes(id)));
  }
  function choose(row: MapAddress, focusMap = true) {
    if (placing) {
      if (row.location) previewPoint(row.location);
      return;
    }
    closeGroupPopup();
    replayRequest = null;
    sideTab = 'contacts';
    selected = rowId(row);
    followResource = row.resource_name;
    followType = row.address_type;
    if (!focusMap) return;
    if (googleActive) {
      googleController?.focus(row);
      return;
    }
    if (row.location)
      map?.setView([row.location.latitude, row.location.longitude], Math.max(map.getZoom(), 10), {
        animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
  }
  function replayMove(move: AddressMovement) {
    playing = false;
    changesOpen = false;
    filtersOpen = false;
    const path = movementPath(move);
    choose(move.after, !path);
    void tick().then(() => contactBack?.focus({ preventScroll: true }));
    if (!path) return;
    fitRows(
      googleActive
        ? [move.before, move.after]
        : [
            move.before,
            { ...move.after, location: { ...move.after.location!, longitude: path[1][1] } },
          ],
    );
    replayRequest = { move, snapshot: sequence };
  }
  function closeGroupPopup() {
    groupPreview = null;
  }
  function showGroup(members: MapAddress[], point: GroupPoint) {
    if (placing || !members.length) return;
    if (new Set(members.map((row) => row.resource_name)).size === 1) {
      choose(members[0]);
      return;
    }
    groupPreview = { rows: members, point };
  }
  function openPreviewGroup() {
    if (!popupRows.length) return;
    clusterRows = popupRows;
    closeGroupPopup();
    selected = '';
    followResource = '';
    limit = 80;
    sideTab = 'contacts';
    void tick().then(() => groupHeading?.focus({ preventScroll: true }));
  }
  function toggleGroup(id: string) {
    selectedGroups = selectedGroups.includes(id)
      ? selectedGroups.filter((g) => g !== id)
      : [...selectedGroups, id];
    ungrouped = false;
    excludedGroups = excludedGroups.filter((g) => g !== id);
  }
  function resetFilters() {
    clusterRows = null;
    closeGroupPopup();
    query = '';
    searchScope = 'all';
    searchMatch = 'phrase';
    addressType = 'all';
    selectedGroups = [];
    excludedGroups = [];
    ungrouped = false;
    locationFilter = 'all';
    photoFilter = 'all';
    radiusKm = 0;
    labelQuery = '';
    labelMatch = 'any';
    favorites = false;
    withNotes = false;
    inView = false;
  }
  function providerChanged() {
    if (provider !== 'google' && geocoder === 'google')
      geocoder = provider === 'maptiler' ? 'maptiler' : 'geoapify';
    manualAddresses.clear();
    resolutions = {};
    candidates = [];
    lookupFinished = false;
    editingKey = '';
    const row = rows.find((item) => rowId(item) === selected);
    const location =
      row && googleActive && row.address_key in googleLocations
        ? googleLocations[row.address_key]
        : row?.location;
    latitude = location ? String(location.latitude) : '';
    longitude = location ? String(location.longitude) : '';
    coordinatesDirty = false;
    resolveError = '';
    remember();
  }
  function nearby() {
    if (googleActive) {
      const centre = googleController?.center();
      if (centre) {
        proximity = centre;
        sort = 'distance';
      }
      return;
    }
    const centre = map?.getCenter();
    if (centre) {
      proximity = { latitude: centre.lat, longitude: centre.lng };
      sort = 'distance';
    }
  }
  function remember() {
    const account = app.selected?.id;
    if (account) {
      try {
        localStorage.setItem(
          `contact-map:${account}`,
          JSON.stringify({
            colors,
            endpoint,
            provider,
            apiKey,
            automatic,
            online,
            tileUrl,
            tileCredit,
            lookupMode,
            groupStyle,
            mapDetail,
            showScale,
            autoColors,
            geocoder,
            geoapifyKey,
            lookupCountry,
            showProviderLogo,
            googleKey,
            googleMapId,
          }),
        );
      } catch {
        locationError = 'Your map preferences could not be saved.';
      }
    }
  }
  async function lookup() {
    const row = active;
    const account = app.selected?.id;
    if (!row || !account || locating) return;
    const request = ++locationRequest;
    locating = true;
    locationError = '';
    candidates = [];
    lookupFinished = false;
    remember();
    try {
      const results = await resolveAddress(account, lookupText.trim() || row.address, true);
      if (request === locationRequest) {
        candidates = results;
        lookupFinished = true;
        resolutions = { ...resolutions, [row.address_key]: results };
      }
    } catch (e) {
      if (request === locationRequest) locationError = `Lookup failed: ${String(e)}`;
    } finally {
      if (request === locationRequest) locating = false;
    }
  }
  async function save(location: MapLocation | null) {
    const row = active;
    const account = app.selected?.id;
    if (!row || !account) return;
    const request = ++locationRequest;
    locating = true;
    locationError = '';
    try {
      await storeLocation(account, row, location);
      if (request === locationRequest && app.selected?.id === account) {
        manualAddresses.add(row.address_key);
        latitude = location ? String(location.latitude) : '';
        longitude = location ? String(location.longitude) : '';
        coordinatesDirty = false;
        return true;
      }
    } catch (e) {
      if (request === locationRequest) locationError = `Could not save this pin: ${String(e)}`;
    } finally {
      if (request === locationRequest) locating = false;
    }
    return false;
  }
  async function openContact(row: MapAddress) {
    const account = app.selected?.id;
    if (!account || !sequence) return;
    const contact = await api.contactAtSnapshot(account, sequence, row.resource_name).catch((e) => {
      error = String(e);
      return null;
    });
    if (!contact || account !== app.selected?.id) return;
    await app.changeCapture(sequence);
    await app.selectContact(contact);
    app.navigate('contacts');
  }
  function external(url: string) {
    void api.openExternalUrl(url).catch((e) => {
      error = String(e);
    });
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === 'Escape') {
      if (placing) {
        event.preventDefault();
        cancelPlacement();
      } else if (
        changesOpen &&
        event.target instanceof Element &&
        event.target.closest('.map-changes')
      ) {
        event.preventDefault();
        changesOpen = false;
        changesToggle?.focus();
      }
    }
  }}
/>

<section class="contact-map-page" aria-labelledby="contact-map-title">
  <header class="contact-map-heading">
    <div>
      <h1 id="contact-map-title">Contacts on a map</h1>
      <p>Explore the places in your address book.</p>
    </div>
    <div class="map-heading-actions">
      <button class="secondary-btn" onclick={fitAll} disabled={!located.length}
        ><span class="material-symbols-outlined" aria-hidden="true">fit_screen</span>{changesOnly
          ? 'Fit moves'
          : 'Fit everyone'}</button
      >
      <button
        class="secondary-btn"
        aria-pressed={online}
        onclick={() => {
          online = !online;
          if (online && provider === 'maptiler' && !apiKey.trim()) sideTab = 'map';
          remember();
        }}
        ><span class="material-symbols-outlined" aria-hidden="true">layers</span>{online
          ? 'Street map on'
          : 'Offline outline'}</button
      >
      <button
        class="secondary-btn"
        aria-pressed={sideTab === 'map'}
        onclick={() => {
          sideTab = 'map';
        }}
        ><span class="material-symbols-outlined" aria-hidden="true">tune</span>Map settings</button
      >
    </div>
  </header>
  <div class="contact-map-toolbar">
    <div class="map-search" role="search" aria-label="Map contacts">
      <span class="material-symbols-outlined" aria-hidden="true">search</span><input
        aria-label="Search map contacts"
        placeholder={searchScope === 'names'
          ? 'Search names'
          : searchScope === 'addresses'
            ? 'Search addresses'
            : searchScope === 'notes'
              ? 'Search notes'
              : 'Search people, addresses or notes'}
        bind:this={searchInput}
        bind:value={query}
        onkeydown={(event) => {
          if (event.key === 'Escape' && query) {
            event.preventDefault();
            event.stopPropagation();
            clearMapSearch();
          }
        }}
      />
      {#if query}<button
          type="button"
          class="map-search-icon-button"
          aria-label="Clear map search"
          title="Clear search"
          onclick={clearMapSearch}
          ><span class="material-symbols-outlined" aria-hidden="true">close</span></button
        >{/if}
    </div>
    <MapSearchOptions
      bind:open={filtersOpen}
      bind:scope={searchScope}
      bind:match={searchMatch}
      bind:addressType
      bind:location={locationFilter}
      bind:photo={photoFilter}
      bind:favorites
      bind:notes={withNotes}
      bind:inView
      {types}
    />
    <button
      class="secondary-btn map-clear-filters"
      class:empty={!filterCount}
      disabled={!filterCount}
      onclick={resetFilters}
      ><span class="material-symbols-outlined" aria-hidden="true">filter_alt_off</span>Clear filters<span
        class="map-filter-total">{filterCount}</span
      ></button
    >
  </div>
  <div class="map-active-rules" aria-label="Active map filters">
    {#if addressType !== 'all'}<button
        onclick={() => (addressType = 'all')}
        aria-label="Clear address type filter"
        >{addressKindLabel(addressType)} addresses<span
          class="material-symbols-outlined"
          aria-hidden="true">close</span
        ></button
      >{/if}
    {#if locationFilter !== 'all'}<button
        onclick={() => (locationFilter = 'all')}
        aria-label="Clear location status filter"
        >{locationFilter === 'located' ? 'On the map' : 'Awaiting location'}<span
          class="material-symbols-outlined"
          aria-hidden="true">close</span
        ></button
      >{/if}
    {#if photoFilter !== 'all'}<button
        onclick={() => (photoFilter = 'all')}
        aria-label="Clear photo filter"
        >{photoFilter === 'with' ? 'With a photo' : 'Without a photo'}<span
          class="material-symbols-outlined"
          aria-hidden="true">close</span
        ></button
      >{/if}
    {#if searchScope !== 'all'}<button
        onclick={() => (searchScope = 'all')}
        aria-label="Search all fields"
        >Search: {searchScope}<span class="material-symbols-outlined" aria-hidden="true">close</span
        ></button
      >{/if}
    {#if searchMatch !== 'phrase'}<button
        onclick={() => (searchMatch = 'phrase')}
        aria-label="Restore exact phrase matching"
        >{searchMatch === 'all' ? 'All words' : 'Any word'}<span
          class="material-symbols-outlined"
          aria-hidden="true">close</span
        ></button
      >{/if}
    {#each selectedGroups as id}<button
        onclick={() => {
          selectedGroups = selectedGroups.filter((value) => value !== id);
        }}
        ><span
          class="map-colour-dot"
          style={`--label-color:${colors[id] ?? autoColors[id] ?? labelColour(id)}`}
        ></span>{groups.find((group) => group.resource_name === id)?.name ?? 'Selected label'}<span
          class="material-symbols-outlined"
          aria-hidden="true">close</span
        ></button
      >{/each}
    {#each excludedGroups as id}<button
        onclick={() => {
          excludedGroups = excludedGroups.filter((value) => value !== id);
        }}
        >Hidden: {groups.find((group) => group.resource_name === id)?.name ?? 'Label'}<span
          class="material-symbols-outlined"
          aria-hidden="true">close</span
        ></button
      >{/each}
    {#if ungrouped}<button
        onclick={() => {
          ungrouped = false;
        }}
        >Without labels<span class="material-symbols-outlined" aria-hidden="true">close</span
        ></button
      >{/if}
    {#if favorites}<button
        onclick={() => {
          favorites = false;
        }}>Favourites<span class="material-symbols-outlined" aria-hidden="true">close</span></button
      >{/if}
    {#if withNotes}<button
        onclick={() => {
          withNotes = false;
        }}>With notes<span class="material-symbols-outlined" aria-hidden="true">close</span></button
      >{/if}
    {#if inView}<button
        onclick={() => {
          inView = false;
        }}
        >Visible map area<span class="material-symbols-outlined" aria-hidden="true">close</span
        ></button
      >{/if}
  </div>
  {#if error}<div class="map-error" role="alert">
      {error}<button
        class="text-btn"
        onclick={() => {
          if (!snapshots.length) snapshotRetry++;
          else revision++;
        }}>Retry</button
      >
    </div>{/if}
  {#if resolveError}<div class="map-error" role="alert">
      {resolveError}<button
        class="text-btn"
        onclick={() => {
          resolveError = '';
          resolveRetry++;
        }}>Retry lookup</button
      >
    </div>{/if}
  <div class="contact-map-workspace">
    <aside class="contact-map-aside" aria-label="Map filters and addresses">
      <div
        class="map-panel-tabs"
        role="tablist"
        tabindex="-1"
        aria-label="Map workspace"
        onkeydown={panelTabKey}
      >
        {#each [{ id: 'contacts', name: 'Contacts', icon: 'people' }, { id: 'labels', name: 'Labels', icon: 'label' }, { id: 'map', name: 'Map', icon: 'tune' }] as tab}
          <button
            id={`map-tab-${tab.id}`}
            role="tab"
            aria-selected={sideTab === tab.id}
            aria-controls="map-side-panel"
            tabindex={sideTab === tab.id ? 0 : -1}
            onclick={() => {
              sideTab = tab.id as typeof sideTab;
            }}
            ><span class="material-symbols-outlined" aria-hidden="true">{tab.icon}</span
            >{tab.name}{#if tab.id === 'labels' && selectedGroups.length + excludedGroups.length}<span
                class="map-tab-count">{selectedGroups.length + excludedGroups.length}</span
              >{/if}</button
          >
        {/each}
      </div>
      <div
        id="map-side-panel"
        class="map-side-content"
        role="tabpanel"
        aria-labelledby={`map-tab-${sideTab}`}
        tabindex="0"
      >
        {#if sideTab === 'labels'}
          <div class="map-panel-heading">
            <div>
              <h2>Labels</h2>
              <p>Choose labels to show on the map.</p>
            </div>
            <button
              class="secondary-btn"
              disabled={!selectedGroups.length && !excludedGroups.length && !ungrouped}
              onclick={() => {
                selectedGroups = [];
                excludedGroups = [];
                ungrouped = false;
              }}>Reset</button
            >
          </div>
          <div class="map-label-filters">
            <input
              class="map-label-search"
              aria-label="Search map labels"
              placeholder="Search labels"
              bind:value={labelQuery}
            />
            <div class="map-label-match" role="group" aria-label="Label matching">
              <button
                aria-pressed={labelMatch === 'any'}
                onclick={() => {
                  labelMatch = 'any';
                }}>Match any</button
              ><button
                aria-pressed={labelMatch === 'all'}
                onclick={() => {
                  labelMatch = 'all';
                }}>Match all</button
              >
            </div>
            <div class="map-label-tools">
              <button
                class="text-btn"
                onclick={() => {
                  selectedGroups = searchedGroups.map((group) => group.resource_name);
                  excludedGroups = [];
                  ungrouped = false;
                }}>Select all shown</button
              ><MapSelect
                label="Sort labels"
                value={labelSort}
                options={[
                  { value: 'name', label: 'A–Z' },
                  { value: 'count', label: 'Most contacts' },
                ]}
                onchange={(value) => {
                  labelSort = String(value);
                }}
              />
            </div>
            <MapToggle
              label="Contacts without labels"
              bind:checked={ungrouped}
              onchange={() => {
                selectedGroups = [];
                excludedGroups = [];
              }}
            />
          </div>
          <div class="map-label-list">
            {#each searchedGroups as group}
              <div
                class="map-label-option"
                class:included={selectedGroups.includes(group.resource_name)}
                class:excluded={excludedGroups.includes(group.resource_name)}
              >
                <MapLabelColor
                  label={group.name}
                  value={colors[group.resource_name] ??
                    autoColors[group.resource_name] ??
                    labelColour(group.resource_name)}
                  automatic={autoColors[group.resource_name] ?? labelColour(group.resource_name)}
                  onchange={(value) => setColour(group.resource_name, value)}
                />
                <button
                  class="map-label-include"
                  title={group.name}
                  aria-label={`Include ${group.name}`}
                  aria-pressed={selectedGroups.includes(group.resource_name)}
                  onclick={() => toggleGroup(group.resource_name)}
                  ><span class="map-label-name">{group.name}</span
                  >{#if selectedGroups.includes(group.resource_name)}<span
                      class="material-symbols-outlined"
                      aria-hidden="true">check</span
                    >{/if}{#if excludedGroups.includes(group.resource_name)}<span
                      class="map-hidden-label">Hidden</span
                    >{/if}</button
                >
                <span
                  class="map-label-count"
                  title={`${groupCount(group.resource_name)} contacts`}
                  aria-label={`${groupCount(group.resource_name)} contacts`}
                  >{groupCount(group.resource_name)}</span
                >
                <MapLabelActions
                  label={group.name}
                  hidden={excludedGroups.includes(group.resource_name)}
                  canCentre={mappedRows.some(
                    (row) => row.groups.includes(group.resource_name) && row.location,
                  )}
                  onlist={() => void viewLabelContacts(group.resource_name)}
                  oncentre={() => centreLabel(group.resource_name)}
                  onshow={() => {
                    selectedGroups = [group.resource_name];
                    excludedGroups = [];
                    ungrouped = false;
                  }}
                  onhide={() => hideLabel(group.resource_name)}
                  onclear={() => {
                    selectedGroups = selectedGroups.filter((id) => id !== group.resource_name);
                    excludedGroups = excludedGroups.filter((id) => id !== group.resource_name);
                  }}
                />
              </div>
            {:else}<div class="map-list-empty">
                <p>
                  {labelQuery ? 'No labels match your search.' : 'No labels on these contacts.'}
                </p>
              </div>{/each}
          </div>
          <p class="map-panel-footnote">
            Colours are assigned across your labels. Select a colour dot to change it.
          </p>
        {:else if sideTab === 'map'}
          <div class="map-panel-heading">
            <div>
              <h2>Map settings</h2>
              <p>Appearance, filters and address search.</p>
            </div>
          </div>
          <div class="map-settings-scroll">
            <section class="map-settings-section">
              <h3>Appearance</h3>
              <p class="map-help">The map follows the app's light or dark theme.</p>
              {#if online && provider === 'maptiler'}
                <div class="map-control">
                  <span>Map detail</span><MapSelect
                    label="Map detail"
                    value={mapDetail}
                    options={[
                      { value: 'streets', label: 'Streets and places' },
                      { value: 'quiet', label: 'Fewer labels' },
                    ]}
                    onchange={(value) => {
                      mapDetail = value as typeof mapDetail;
                      remember();
                    }}
                  />
                </div>
                <p class="map-help">
                  Fewer labels uses a simpler MapTiler background so contacts stand out.
                </p>
              {:else if online && provider === 'google'}
                <p class="map-help">
                  Google Maps controls street and place detail through its map style.
                </p>
              {:else if online}
                <p class="map-help">
                  Map colours and detail are supplied by your custom tile provider.
                </p>
              {/if}
              <div class="map-control">
                <span>Contact markers</span><MapSelect
                  label="Map markers"
                  value={markerStyle}
                  options={[
                    { value: 'faces', label: 'Faces' },
                    { value: 'names', label: 'Names' },
                    { value: 'pins', label: 'Pins' },
                  ]}
                  onchange={(value) => {
                    markerStyle = value as typeof markerStyle;
                  }}
                />
              </div>
              <fieldset class="map-group-picker">
                <legend>Group display</legend>
                <div class="map-group-options">
                  {#each [{ value: 'combined', label: 'Single circle', detail: 'Up to four faces' }, { value: 'stacked', label: 'Stacked portraits', detail: 'Overlapping faces' }, { value: 'number', label: 'Number only', detail: 'Total contacts' }, { value: 'single', label: 'One face + badge', detail: 'Face and extra count' }] as option}
                    {@const preview = clusterPortraitLayout(4, option.value as GroupStyle)}
                    <button
                      type="button"
                      class="map-group-option"
                      data-value={option.value}
                      aria-label={option.label}
                      aria-pressed={groupStyle === option.value}
                      onclick={() => {
                        groupStyle = option.value as GroupStyle;
                        remember();
                      }}
                    >
                      <span class="map-group-preview" aria-hidden="true">
                        <span class="contact-map-cluster {preview.className}">
                          {#if preview.count}
                            <span
                              class="map-cluster-portraits"
                              data-count={preview.count}
                              style="--preview-count: {preview.count}"
                            >
                              {#each ['A', 'B', 'C', 'D'].slice(0, preview.count) as initial, i}
                                <span
                                  class="map-cluster-face"
                                  style="--face-index: {i}; --marker-color: var(--google-blue)"
                                  >{initial}</span
                                >
                              {/each}
                            </span>
                          {/if}
                          <span class="map-cluster-count">{preview.badge}</span>
                        </span>
                      </span>
                      <strong>{option.label}</strong>
                      <span class="map-group-description">{option.detail}</span>
                      {#if groupStyle === option.value}
                        <span
                          class="material-symbols-outlined map-group-selected"
                          aria-hidden="true">check_circle</span
                        >
                      {/if}
                    </button>
                  {/each}
                </div>
              </fieldset>
              <p class="map-help">
                Portrait previews use Faces markers. The badge counts everyone, or additional
                contacts when showing one face.
              </p>
              <MapToggle label="Group nearby contacts" bind:checked={clustered} /><MapToggle
                label="Always show names"
                bind:checked={showNames}
              /><MapToggle label="Show address-change trails" bind:checked={showTrails} />
              <MapToggle
                label="Show movement direction"
                bind:checked={showDirection}
                disabled={!showTrails}
              />
              <p class="map-help">
                Trails connect recorded address changes. Select a contact to see its history up to
                this capture. Arrows point from the earlier address to the later one; hover a
                trail’s start for From and To addresses.
              </p>
              <MapToggle label="Show distance scale" bind:checked={showScale} onchange={remember} />
              <button
                class="secondary-btn"
                onclick={() => {
                  colors = {};
                  autoColors = assignLabelColours(groupOptions.map((group) => group.resource_name));
                  remember();
                }}>Reassign distinct label colours</button
              >
            </section>
            <section class="map-settings-section">
              <h3>Contact filters</h3>
              <MapToggle label="Favourites only" bind:checked={favorites} /><MapToggle
                label="With archived notes"
                bind:checked={withNotes}
              /><MapToggle label="Only in the visible map area" bind:checked={inView} />
            </section>
            <section class="map-settings-section">
              <div class="map-section-heading">
                <h3>Nearby contacts</h3>
                <button class="secondary-btn" disabled={!ready} onclick={nearby}
                  >Use map centre</button
                >
              </div>
              <div class="map-control">
                <span>Sort contacts</span><MapSelect
                  label="Sort map addresses"
                  value={sort}
                  options={[
                    { value: 'name', label: 'Name' },
                    { value: 'address', label: 'Address' },
                    { value: 'type', label: 'Address type' },
                    { value: 'distance', label: 'Distance from centre', disabled: !proximity },
                  ]}
                  onchange={(value) => {
                    sort = String(value);
                  }}
                />
              </div>
              <div class="map-control">
                <span>Distance</span><MapSelect
                  label="Map distance filter"
                  value={radiusKm}
                  options={[
                    { value: 0, label: 'Any distance' },
                    ...[5, 25, 100, 500].map((value) => ({ value, label: `Within ${value} km` })),
                  ]}
                  disabled={!proximity}
                  onchange={(value) => {
                    radiusKm = Number(value);
                  }}
                />
              </div>
              {#if proximity}<p class="map-help">
                  Straight-line distances from {proximity.latitude.toFixed(3)}, {proximity.longitude.toFixed(
                    3,
                  )}.
                </p>
                <button
                  class="secondary-btn"
                  onclick={() => {
                    proximity = null;
                    radiusKm = 0;
                    sort = 'name';
                  }}>Clear centre</button
                >{/if}
            </section>
            <section class="map-settings-section map-provider-settings">
              <h3>Map provider</h3>
              <MapSelect
                label="Map provider"
                value={provider}
                options={[
                  { value: 'maptiler', label: 'MapTiler' },
                  { value: 'google', label: 'Google Maps (trial)' },
                  { value: 'custom', label: 'Custom tiles' },
                ]}
                onchange={(value) => {
                  provider = value as typeof provider;
                  if (provider === 'google') {
                    geocoder = 'google';
                    online = true;
                    fitNext = true;
                  }
                  providerChanged();
                }}
              />
              {#if provider === 'google'}
                <label
                  >Google Maps API key<input
                    type="password"
                    autocomplete="off"
                    aria-label="Google Maps API key"
                    value={googleKey}
                    onchange={(event) => {
                      googleKey = event.currentTarget.value.trim();
                      providerChanged();
                    }}
                  /></label
                >
                <label
                  >Google map ID (optional for trial)<input
                    aria-label="Google map ID"
                    value={googleMapId}
                    onchange={(event) => {
                      googleMapId = event.currentTarget.value.trim();
                      remember();
                    }}
                  /></label
                >
                <button
                  class="secondary-btn"
                  disabled={!googleKey.trim()}
                  onclick={() => {
                    online = true;
                    geocoder = 'google';
                    fitNext = true;
                    providerChanged();
                  }}>Use Google Maps</button
                >
                <p class="map-help">
                  Enable Maps JavaScript API and Geocoding API in your Google Cloud project with
                  billing enabled. An empty map ID uses Google’s demo map for this trial.
                </p>
                <p class="map-help">
                  Google pin coordinates are cached on this device for up to 29 days, including
                  across app restarts. The cache is separate from your archive.
                </p>
              {/if}
              {#if provider === 'custom'}<label
                  >Street tile URL<input
                    aria-label="Street tile URL"
                    value={tileUrl}
                    onchange={(event) => {
                      tileUrl = event.currentTarget.value;
                      remember();
                    }}
                  /></label
                ><label
                  >Provider attribution<input
                    aria-label="Map provider attribution"
                    value={tileCredit}
                    onchange={(event) => {
                      tileCredit = event.currentTarget.value;
                      remember();
                    }}
                  /></label
                >{/if}
              {#if provider === 'maptiler' || geocoder === 'maptiler'}<label
                  >MapTiler API key<input
                    type="password"
                    autocomplete="off"
                    aria-label="MapTiler API key"
                    value={apiKey}
                    onchange={(event) => {
                      apiKey = event.currentTarget.value.trim();
                      providerChanged();
                    }}
                  /></label
                >{/if}
              {#if provider === 'maptiler'}<button
                  class="secondary-btn"
                  disabled={!apiKey.trim()}
                  onclick={() => {
                    online = true;
                    automatic = true;
                    providerChanged();
                  }}>Use MapTiler</button
                ><MapToggle
                  label="Show MapTiler logo"
                  bind:checked={showProviderLogo}
                  onchange={remember}
                />
                <p class="map-help">
                  The logo is required on MapTiler free plans. Paid accounts can hide it. Copyright
                  credits remain visible.
                </p>{/if}
            </section>
            <section class="map-settings-section map-geocoding-settings">
              <h3>Address search</h3>
              <MapSelect
                label="Address search provider"
                value={geocoder}
                options={[
                  { value: 'maptiler', label: 'MapTiler' },
                  { value: 'geoapify', label: 'Geoapify' },
                  { value: 'google', label: 'Google Maps' },
                  { value: 'photon', label: 'Custom Photon' },
                ]}
                onchange={(value) => {
                  geocoder = value as typeof geocoder;
                  if (geocoder === 'google') {
                    provider = 'google';
                    online = true;
                    fitNext = true;
                  }
                  providerChanged();
                }}
              />
              {#if geocoder === 'geoapify'}<label
                  >Geoapify API key<input
                    type="password"
                    autocomplete="off"
                    aria-label="Geoapify API key"
                    value={geoapifyKey}
                    onchange={(event) => {
                      geoapifyKey = event.currentTarget.value.trim();
                      providerChanged();
                    }}
                  /></label
                >{/if}
              {#if geocoder === 'photon'}<label
                  >Photon lookup URL<input
                    aria-label="Address lookup provider"
                    value={endpoint}
                    onchange={(event) => {
                      endpoint = event.currentTarget.value;
                      providerChanged();
                    }}
                  /></label
                >{/if}
              <label
                >Country filter (optional)<input
                  aria-label="Address search country"
                  maxlength="2"
                  placeholder="Worldwide · enter GB, US, etc."
                  value={lookupCountry}
                  onchange={(event) => {
                    lookupCountry = event.currentTarget.value.trim().toUpperCase();
                    providerChanged();
                  }}
                /></label
              >
              <div class="map-control">
                <span>Matching</span><MapSelect
                  label="Automatic address matching"
                  value={lookupMode}
                  options={[
                    { value: 'first', label: 'Use the first result' },
                    { value: 'strict', label: 'Only confident matches' },
                  ]}
                  onchange={(value) => {
                    lookupMode = value as typeof lookupMode;
                    providerChanged();
                  }}
                />
              </div>
              <MapToggle
                label="Automatically look up missing map pins"
                bind:checked={automatic}
                disabled={geocoder === 'photon'}
                onchange={remember}
              />
              <p class="map-help">
                Looks up addresses without a saved or cached pin when you open the map or switch
                snapshots. Turning this off still shows saved and cached pins and allows manual search.
              </p>
              <p class="map-help">
                Only postal addresses are sent to the search provider. Names, notes and photos stay
                on this device. First results can be approximate; you can correct them in a
                contact’s Location tab.
              </p>
              <div class="map-regeneration">
                <h3>Regenerate locations</h3>
                <p class="map-help">
                  Search again with {geocoder === 'geoapify'
                    ? 'Geoapify'
                    : geocoder === 'google'
                      ? 'Google Maps'
                      : geocoder === 'maptiler'
                        ? 'MapTiler'
                        : 'your Photon provider'}, including addresses that already have locations.
                  Existing locations stay in place when no replacement is found.
                </p>
                <MapSelect
                  label="Regeneration scope"
                  value={regenScope}
                  disabled={regenerating}
                  options={[
                    { value: 'snapshot', label: 'Current snapshot' },
                    { value: 'archive', label: 'All archived snapshots' },
                  ]}
                  onchange={(value) => {
                    regenScope = value as typeof regenScope;
                  }}
                />
                <MapToggle
                  label="Include manually corrected locations"
                  bind:checked={regenIncludeManual}
                  disabled={regenerating}
                />
                <p class="map-help">
                  Uses every address in the selected scope. Each distinct address makes a fresh
                  lookup and counts toward your provider’s allowance.
                </p>
                <button
                  class="secondary-btn"
                  disabled={!lookupReady ||
                    loading ||
                    (regenScope === 'snapshot' ? !rows.length : !snapshots.length) ||
                    regenerating}
                  onclick={() => regenerateLocations()}>Regenerate locations</button
                >
                {#if regenStatus !== 'idle'}<div
                    class="map-regeneration-status"
                    role="status"
                    aria-live="polite"
                  >
                    {#if regenStatus === 'preparing'}Preparing archived addresses…{:else}<strong
                        >{regenStatus === 'complete'
                          ? 'Finished'
                          : regenStatus === 'paused'
                            ? 'Paused'
                            : regenStatus === 'error'
                              ? 'Stopped'
                              : 'Regenerating'} · {regenProgress.processed} / {regenProgress.total}</strong
                      ><span
                        >{regenProgress.updated} updated · {regenProgress.unmatched} without a replacement</span
                      >{/if}
                    {#if regenerating}<button class="secondary-btn" onclick={pauseRegeneration}
                        >Pause regeneration</button
                      >{:else if (regenStatus === 'paused' || regenStatus === 'error') && regenQueue.length && regenProgress.processed < regenProgress.total}<button
                        class="secondary-btn"
                        disabled={!lookupReady}
                        onclick={() => regenerateLocations(true)}>Resume remaining</button
                      >{/if}
                    {#if regenError}<p class="map-error">{regenError}</p>{/if}
                  </div>{/if}
              </div>
            </section>
          </div>
        {:else if active}
          {#key `${provider}:${googleActive}:${selected}`}
            <section class="map-person-panel" aria-label={`${active.display_name} address details`}>
              <button
                class="map-back-button"
                bind:this={contactBack}
                aria-label="Close map contact"
                onclick={() => {
                  selected = '';
                  followResource = '';
                  followType = '';
                }}
                ><span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>Back to
                contacts</button
              >
              <header>
                <div>
                  <h2>{active.display_name}</h2>
                  <p>
                    {addressKindLabel(active.address_type)} address · {capture
                      ? date(capture.committed_at)
                      : ''}
                  </p>
                </div>
              </header>
              <p class="map-selected-address">{active.address}</p>
              <div class="map-person-actions">
                <button class="secondary-btn" onclick={() => openContact(active)}
                  >Open contact</button
                ><button
                  class="secondary-btn"
                  onclick={() =>
                    external(
                      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(active.address)}`,
                    )}
                  >Check in Google Maps<span class="material-symbols-outlined" aria-hidden="true"
                    >open_in_new</span
                  ></button
                >
              </div>
              <div class="map-detail-tabs" role="group" aria-label="Contact map details">
                {#each ['location', 'history', 'notes'] as tab}<button
                    aria-pressed={detailTab === tab}
                    onclick={(event) => {
                      detailTab = tab as typeof detailTab;
                      const tabs = event.currentTarget.parentElement!;
                      const content = tabs.nextElementSibling as HTMLElement;
                      const panel = tabs.parentElement!;
                      panel.scrollTop = Math.min(panel.scrollTop, content.offsetTop - tabs.offsetHeight);
                    }}>{addressKindLabel(tab)}</button
                  >{/each}
              </div>
              <div class="map-person-content">
                {#if detailTab === 'location'}
                  <div class="map-pin-editor">
                    {#if provider === 'google'}<p class="map-help">
                        Google pin coordinates are cached locally for up to 29 days.
                      </p>{/if}
                    {#if active.location}<div class="map-saved-location">
                        <span class="material-symbols-outlined" aria-hidden="true">location_on</span
                        >
                        <div>
                          <strong
                            >{active.location.source === 'manual'
                              ? 'Manually placed'
                              : 'Address search result'}</strong
                          >
                          <p>{active.location.label || 'Saved location'}</p>
                          {#if active.location.source !== 'manual'}<p>
                              Provider: {addressSearchSourceLabel(active.location.source)}
                            </p>{/if}
                        </div>
                      </div>{/if}
                    <label class="map-address-query"
                      >Search for this address<textarea
                        aria-label="Address to locate"
                        rows="5"
                        bind:value={lookupText}></textarea></label
                    >
                    <button
                      class="secondary-btn"
                      disabled={placing || locating || !lookupReady || !lookupText.trim()}
                      onclick={lookup}
                      ><span class="material-symbols-outlined" aria-hidden="true">search</span
                      >{locating
                        ? `Searching ${searchProviderLabel}…`
                        : `Search with ${searchProviderLabel}`}</button
                    >
                    {#if !lookupReady}<p class="map-help">
                        Add an address-search key in Map settings to search online.
                      </p>{/if}
                    {#if lookupFinished && !candidates.length && !active.location}<p
                        class="map-help"
                      >
                        No matches from {searchProviderLabel}. Try adding the postcode or country,
                        choose another provider, or place the location on the map.
                      </p>{/if}
                    {#if candidates[0]?.query}<p class="map-lookup-details">
                        <strong
                          >Results from {addressSearchSourceLabel(candidates[0].source)}</strong
                        >
                        <strong>Address sent to provider</strong>
                        <span>{candidates[0].query}</span>
                        <span>Country filter: {candidates[0].country_filter || 'None'}</span>
                      </p>{/if}
                    {#if candidates.length}<p class="map-help">
                        Provider scores describe the address match, not a measured distance from the
                        correct location.
                        {lookupMode === 'first'
                          ? 'Automatic matching uses the first result, including approximate matches.'
                          : 'Automatic matching requires a confident, unambiguous address result.'}
                      </p>{/if}
                    {#each candidates as candidate}<button
                        class="map-candidate"
                        disabled={placing || locating}
                        onclick={() => save(candidate)}
                        ><strong>{candidate.label || 'Unnamed result'}</strong>
                        <span>Provider: {addressSearchSourceLabel(candidate.source)}</span>
                        <span
                          >{candidate.result_type
                            ? addressKindLabel(candidate.result_type) + ' result · '
                            : ''}{candidate.automatic
                            ? 'Passes strict matching'
                            : 'Needs review for strict matching'}</span
                        >
                        {#if candidate.confidence != null}<span
                            >Address confidence: {candidate.confidence.toFixed(2)} / 1</span
                          >{/if}
                        {#if candidate.building_confidence != null}<span
                            >Building confidence: {candidate.building_confidence.toFixed(2)} / 1</span
                          >{/if}
                        {#if candidate.match_type}<span
                            >Match: {addressKindLabel(candidate.match_type)}</span
                          >{/if}
                        <span
                          >{candidate.latitude.toFixed(5)}, {candidate.longitude.toFixed(5)} · Use this
                          location</span
                        ></button
                      >{/each}
                    <div class="map-editor-divider"><span>Adjust location</span></div>
                    <div class="map-coordinate-inputs">
                      <label
                        >Latitude<input
                          aria-label="Pin latitude"
                          disabled={placing}
                          oninput={() => {
                            coordinatesDirty = true;
                          }}
                          inputmode="decimal"
                          bind:value={latitude}
                        /></label
                      ><label
                        >Longitude<input
                          aria-label="Pin longitude"
                          disabled={placing}
                          oninput={() => {
                            coordinatesDirty = true;
                          }}
                          inputmode="decimal"
                          bind:value={longitude}
                        /></label
                      >
                    </div>
                    <button
                      class="secondary-btn"
                      disabled={placing || locating}
                      bind:this={placeButton}
                      aria-pressed={placing}
                      onclick={startPlacement}
                      ><span class="material-symbols-outlined" aria-hidden="true">add_location_alt</span>
                      {placing ? 'Placing pin…' : 'Place pin on map'}</button
                    >
                    {#if placing}<p class="map-help">Choose a point on the map, then confirm it in the map panel. Your saved location stays unchanged until you confirm.</p>{/if}
                    {#if placementSaved}<p class="map-placement-saved" role="status"><span class="material-symbols-outlined" aria-hidden="true">check_circle</span>{provider === 'google' ? 'Location cached.' : 'Location saved.'}</p>{/if}
                    <div class="map-person-actions">
                      <button
                        class="secondary-btn map-save-location"
                        disabled={placing || locating || !validCoordinates(latitude, longitude)}
                        onclick={() =>
                          save({
                            latitude: Number(latitude),
                            longitude: Number(longitude),
                            label: active.address,
                            source: 'manual',
                          })}>Save location</button
                      >{#if active.location}<button
                          class="secondary-btn"
                          disabled={placing || locating}
                          onclick={() => save(null)}>Remove location</button
                        >{/if}
                    </div>
                    {#if locationError}<p class="map-error" role="alert">{locationError}</p>{/if}
                  </div>
                {:else if detailTab === 'history'}
                  <div class="map-history-list">
                    <p class="map-help">
                      Address observations through time. Select a date to open its snapshot.
                    </p>
                    {#if historyLoading}<p class="map-help">
                        Loading address history…
                      </p>{/if}{#if historyError}<p class="map-error" role="alert">
                        {historyError}<button
                          class="secondary-btn"
                          onclick={() => {
                            historyRetry++;
                          }}>Retry</button
                        >
                      </p>{/if}
                    {#each [...activeHistory].reverse() as observation}<div
                        class="map-history-entry"
                      >
                        <button
                          class="text-btn"
                          onclick={() => {
                            playing = false;
                            sequence = observation.sequence;
                          }}>{date(observation.committed_at)} · #{observation.sequence}</button
                        >{#each observation.addresses as address}<p>
                            <strong>{addressKindLabel(address.address_type)}</strong>
                            {address.address}
                          </p>{:else}<p>No address recorded</p>{/each}
                      </div>{/each}
                  </div>
                {:else}<div class="map-notes">
                    {active.notes || 'No archived notes for this contact.'}
                  </div>{/if}
              </div>
            </section>
          {/key}
        {:else}
          <div class="map-panel-heading">
            <div>
              <h2 class:map-group-heading={!!clusterRows} tabindex="-1" bind:this={groupHeading}>
                {clusterRows
                  ? isSameAddressGroup(clusterRows)
                    ? 'Contacts at this address'
                    : 'Contacts at this location'
                  : changesOnly
                    ? 'People who moved'
                    : 'Contacts'}
              </h2>
              <p>
                {#if clusterRows}
                  {new Set(listed.map((row) => row.resource_name)).size} contacts
                  {isSameAddressGroup(clusterRows) ? 'share this address' : 'at this location'}
                {:else}
                  {listed.length}
                  {listed.length === 1 ? 'address' : 'addresses'} · {listedLocated} on the map
                {/if}
              </p>
              {#if clusterRows && isSameAddressGroup(clusterRows)}<p class="map-group-address">
                  {clusterRows[0]?.address}
                </p>{/if}
            </div>
            {#if clusterRows}<button
                class="secondary-btn"
                onclick={() => {
                  clusterRows = null;
                  closeGroupPopup();
                }}>Show all contacts</button
              >{/if}
          </div>
          <div class="map-result-summary" aria-live="polite">
            {#if loading}Loading snapshot…{:else if resolving}Locating addresses… <button
                class="text-btn"
                onclick={() => {
                  automatic = false;
                  remember();
                }}>Pause</button
              >{:else if listedUnresolved}{listedUnresolved}
              {listedUnresolved === 1
                ? 'address awaiting location'
                : 'addresses awaiting location'}{:else}{listed.length
                ? 'All shown addresses have locations'
                : 'No addresses to display'}{/if}
          </div>
          <div class="map-address-list">
            {#if !loading && !listed.length}<div class="map-list-empty">
                <span class="material-symbols-outlined" aria-hidden="true">person_search</span>
                <h2>
                  {changesOnly
                    ? 'No people moved in this capture'
                    : rows.length
                      ? 'No contacts match these filters'
                      : 'No postal addresses in this snapshot'}
                </h2>
                <p>
                  {changesOnly
                    ? 'Use the timeline to explore address changes, or browse all contacts.'
                    : rows.length
                      ? 'Clear your filters or choose different labels to see more contacts.'
                      : 'Choose another snapshot to explore earlier addresses.'}
                </p>
                {#if filterCount}<button class="secondary-btn" onclick={resetFilters}
                    >Clear filters</button
                  >{/if}
              </div>{/if}
            {#each listed.slice(0, limit) as row (rowId(row))}<button
                class="map-address-row"
                onclick={() => choose(row)}
                ><span class="map-list-avatar" style={`--marker-color:${color(row)}`}
                  >{#if row.avatar}<img src={row.avatar} alt="" />{:else}{initials(
                      row.display_name,
                    )}{/if}</span
                ><span
                  ><strong>{row.display_name}</strong><span class="map-address-kind"
                    >{addressKindLabel(row.address_type)} · {row.location
                      ? 'On the map'
                      : resolving === row.address_key
                        ? 'Locating…'
                        : row.address_key in resolutions
                          ? resolutions[row.address_key].length
                            ? 'Review matches'
                            : 'No address match'
                          : 'Awaiting lookup'}</span
                  ><span class="map-address-text">{row.address}</span></span
                >{#if proximity && row.location}<span class="map-distance"
                    >{distanceKm(proximity, row.location).toFixed(1)} km</span
                  >{/if}</button
              >{/each}
            {#if listed.length > limit}<button
                class="secondary-btn map-more"
                onclick={() => {
                  limit += 80;
                }}>Show more contacts</button
              >{/if}
          </div>
        {/if}
      </div>
    </aside>
    <div class="contact-map-stage" class:map-placing={placing}>
      <div
        class="contact-map-canvas"
        class:map-fallback-hidden={googleActive}
        bind:this={host}
        role="region"
        aria-label="Historical contact address map"
      ></div>
      {#if googleActive}
        <GoogleContactMap
          apiKey={googleKey}
          mapId={googleMapId}
          {dark}
          rows={placing ? [] : located}
          {placing}
          previewPoint={draftPoint}
          movements={replay ? [] : movements}
          {replay}
          {selected}
          {markerStyle}
          {groupStyle}
          {clustered}
          {showNames}
          showTrails={showTrails || changesOnly || playing}
          showDirection={showDirection || changesOnly || playing}
          movedResources={showTrails || changesOnly || playing ? [...movedPeople] : []}
          {showScale}
          colour={color}
          colours={{ ...autoColors, ...colors }}
          {rowId}
          onchoose={choose}
          ongroup={showGroup}
          onviewgroup={openPreviewGroup}
          onclosegroup={closeGroupPopup}
          groupPoint={groupPreview?.point ?? null}
          {popupRows}
          {highlightedGroup}
          onpoint={previewPoint}
          onready={(controller) => {
            googleController = controller;
          }}
          onviewport={(viewport) => {
            zoom = viewport.zoom;
            viewBounds = {
              ...viewport,
              east: viewport.east < viewport.west ? viewport.east + 360 : viewport.east,
            };
          }}
          onexternal={external}
        />
        {#if located.some((row) => row.location?.source.startsWith('Geoapify'))}<button
            class="map-google-data-credit"
            onclick={() => external('https://www.geoapify.com/')}>Address data: Geoapify</button
          >{/if}
      {/if}
      {#if ready}<div class="map-navigation" role="group" aria-label="Map navigation">
          <button
            aria-label="Zoom in"
            title="Zoom in"
            disabled={zoom >= 19}
            onclick={() => (googleActive ? googleController?.zoomBy(1) : map?.zoomIn())}
            ><span class="material-symbols-outlined" aria-hidden="true">add</span></button
          ><button
            aria-label="Zoom out"
            title="Zoom out"
            disabled={zoom <= 1}
            onclick={() => (googleActive ? googleController?.zoomBy(-1) : map?.zoomOut())}
            ><span class="material-symbols-outlined" aria-hidden="true">remove</span></button
          ><span class="map-navigation-divider"></span><button
            aria-label="Fit all visible contacts"
            title="Fit all visible contacts"
            disabled={!located.length}
            onclick={fitAll}
            ><span class="material-symbols-outlined" aria-hidden="true">fit_screen</span></button
          >
        </div>
        {#if !googleActive}<div class="map-credits" aria-label="Map credits">
            {#if online}{#if provider === 'maptiler'}{#if showProviderLogo}<button
                    class="map-provider-logo"
                    aria-label="MapTiler website"
                    onclick={() => external('https://www.maptiler.com/')}
                    ><img
                      src={dark ? mapTilerLogoDark : mapTilerLogoLight}
                      alt="MapTiler"
                    /></button
                  >{/if}<button onclick={() => external('https://www.maptiler.com/copyright/')}
                  >© MapTiler</button
                >{:else}<span>{tileCredit}</span>{/if}<button
                onclick={() => external('https://www.openstreetmap.org/copyright')}
                >© OpenStreetMap contributors</button
              >{:else}<button onclick={() => external('https://www.naturalearthdata.com/')}
                >Natural Earth</button
              >{/if}
            {#if located.some((row) => row.location?.source.startsWith('Geoapify'))}<button
                onclick={() => external('https://www.geoapify.com/')}>Geoapify</button
              >{/if}
          </div>{/if}
      {/if}
      {#if !ready}<div class="map-stage-message">Opening the map…</div>{/if}
      {#if ready && !online}<div class="map-offline-note">
          Offline outline<button
            class="text-btn"
            onclick={() => {
              online = true;
              if (provider === 'maptiler' && !apiKey.trim()) sideTab = 'map';
              remember();
            }}>Load street map</button
          >
        </div>{/if}
      {#if tileError}<div class="map-offline-note" role="status">
          Street tiles unavailable.<button
            class="text-btn"
            onclick={() => {
              online = false;
              remember();
            }}>Use offline outline</button
          >
        </div>{/if}
      {#if placing && active}<section class="map-placement-panel" aria-label="Place location pin" aria-busy={locating}>
          <div class="map-placement-heading">
            <span class="material-symbols-outlined" aria-hidden="true">{draftPoint ? 'location_on' : 'add_location_alt'}</span>
            <h3>{draftPoint ? 'Confirm this location' : 'Place a pin'}</h3>
          </div>
          <p class="map-placement-contact">{active.display_name}</p>
          <p class="map-placement-address">{active.address}</p>
          <div class="map-placement-status" role="status" aria-live="polite">
            {#if draftPoint}
              <strong>{draftPoint.latitude.toFixed(6)}, {draftPoint.longitude.toFixed(6)}</strong>
              <p>The pin marks your selection. Click elsewhere to move it.</p>
            {:else}
              <p>Click the map to mark the location. Drag to pan and zoom in for precision.</p>
            {/if}
          </div>
          {#if provider === 'google'}<p class="map-help">Cached locally for up to 29 days.</p>{/if}
          {#if locationError}<p class="map-error" role="alert">{locationError}</p>{/if}
          <div class="map-placement-actions">
            <button class="secondary-btn" disabled={locating} onclick={cancelPlacement}>Cancel</button>
            <button class="secondary-btn map-save-location" disabled={!draftPoint || locating} onclick={confirmPlacement}>{locating ? 'Saving…' : 'Use this location'}</button>
          </div>
        </section>{:else if loading}<div class="map-loading-chip" role="status">
          Loading recorded addresses…
        </div>{/if}
    </div>
  </div>
  <section class="map-changes" aria-label="Location changes" aria-busy={loading}>
    <div class="map-changes-heading">
      <button
        class="text-btn"
        bind:this={changesToggle}
        aria-expanded={changesOpen}
        aria-controls="map-changes-drawer"
        onclick={() => (changesOpen = !changesOpen)}
      >
        <span class="material-symbols-outlined" aria-hidden="true"
          >{changesOpen ? 'expand_more' : 'expand_less'}</span
        >
        <strong>Location changes</strong>
      </button>
      <span class="map-changes-period"
        >{loadedSequence !== null && snapshots.findIndex((s) => s.sequence === loadedSequence) > 0
          ? `${date(snapshots[snapshots.findIndex((s) => s.sequence === loadedSequence) - 1].committed_at)} → ${date(snapshots.find((s) => s.sequence === loadedSequence)!.committed_at)}`
          : 'First capture · starting locations'}</span
      >
      <button
        class="secondary-btn"
        aria-pressed={changesOnly}
        onclick={() => {
          changesOnly = !changesOnly;
          playing = false;
          selected = '';
        }}>{changesOnly ? 'Browse all contacts' : 'Show only people who moved'}</button
      >
    </div>
    <div id="map-changes-drawer" class="map-changes-drawer" hidden={!changesOpen}>
      {#if changesOpen}
        <div class="map-changes-summary" role="status">
          {#if loading}Loading changes…{:else if error}Changes unavailable. Choose another capture or
            retry.
          {:else if index <= 0}This is the starting capture. Step forward or play to see who changed
            address.
          {:else}<strong
              >{movedPeople.size}
              {movedPeople.size === 1 ? 'person' : 'people'} changed address</strong
            >
            <span
              >Compared with the previous capture{filterCount ? ' · current filters applied' : ''}.
              New and removed addresses are not counted as moves.</span
            >{/if}
        </div>
        {#if stepChanges.length && !error}
          <div class="map-changes-list">
            {#each stepChanges as move (rowId(move.after))}
              <button class="map-change-row" disabled={placing} onclick={() => replayMove(move)}>
                <strong
                  >{move.after.display_name}<small>{addressKindLabel(
                    move.after.address_type,
                  )}</small></strong
                >
                <span><small>From</small>{move.before.address}</span>
                <span><small>To</small>{move.after.address}</span>
                <span class="map-change-location"
                  >{movementPath(move)
                    ? 'Play move'
                    : move.before.location && move.after.location
                      ? 'Same map pin'
                      : 'Location needed'}</span
                >
              </button>
            {/each}
          </div>
        {:else if !loading && !error && index > 0}<p class="map-changes-empty">
            No address moves in this capture{filterCount ? ' match your filters' : ''}. Step forward
            to continue.
          </p>{/if}
      {/if}
    </div>
  </section>
  <footer class="map-time-controls">
    <button
      class="icon-btn"
      aria-label="Previous map snapshot"
      disabled={index <= 0 || loading}
      onclick={() => {
        playing = false;
        changesOnly = true;
        selected = '';
        sequence = snapshots[index - 1].sequence;
      }}><span class="material-symbols-outlined">skip_previous</span></button
    >
    <button
      class="icon-btn map-play"
      aria-label={playing ? 'Pause snapshot playback' : 'Play snapshot history'}
      disabled={snapshots.length < 2}
      onclick={() => {
        changesOnly = true;
        selected = '';
        if (!playing && index === snapshots.length - 1) sequence = snapshots[0].sequence;
        playing = !playing;
      }}><span class="material-symbols-outlined">{playing ? 'pause' : 'play_arrow'}</span></button
    >
    <button
      class="icon-btn"
      aria-label="Next map snapshot"
      disabled={index < 0 || index >= snapshots.length - 1 || loading}
      onclick={() => {
        playing = false;
        changesOnly = true;
        selected = '';
        sequence = snapshots[index + 1].sequence;
      }}><span class="material-symbols-outlined">skip_next</span></button
    >
    <label class="map-time-slider"
      ><span>{capture ? date(capture.committed_at) : 'No snapshots'}</span><input
        type="range"
        aria-label="Map snapshot timeline"
        min="0"
        max={Math.max(0, snapshots.length - 1)}
        value={Math.max(0, index)}
        disabled={!snapshots.length}
        oninput={(e) => {
          playing = false;
          changesOnly = true;
          selected = '';
          sequence = snapshots[Number(e.currentTarget.value)].sequence;
        }}
      /><span>{snapshots.length} captures</span></label
    >
    <MapSelect
      label="Map snapshot"
      value={sequence ?? ''}
      options={snapshots.map((snap) => ({
        value: snap.sequence,
        label: `#${snap.sequence} · ${date(snap.committed_at)}`,
      }))}
      onchange={(value) => {
        sequence = Number(value);
        playing = false;
      }}
    />
    <MapSelect
      label="Snapshot playback speed"
      value={speed ?? ''}
      options={[
        { value: 3000, label: 'Slow' },
        { value: 1800, label: 'Normal' },
        { value: 800, label: 'Fast' },
      ]}
      onchange={(value) => {
        speed = Number(value);
      }}
    />
  </footer>
  <p class="map-footnote">
    Showing archived postal addresses, not live locations. Capture dates record when an address was
    observed.
  </p>
</section>
