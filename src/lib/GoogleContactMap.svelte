<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { MarkerClusterer } from '@googlemaps/markerclusterer';
  import {
    loadGoogleMaps,
    GoogleMapsReloadRequiredError,
    GOOGLE_MAP_MAX_ZOOM as maxZoom,
    type GoogleMapController,
  } from './google-maps';
  import {
    clusterPortraitLayout,
    isSameAddressGroup,
    isSameLocationGroup,
    movementPath,
    type AddressMovement,
    type GroupStyle,
    type MapAddress,
  } from './contact-map';
  let {
    apiKey,
    mapId,
    dark,
    rows,
    movements,
    movedResources = [],
    selected,
    markerStyle,
    groupStyle,
    clustered,
    showNames,
    showTrails,
    showDirection,
    showScale,
    colour,
    colours,
    rowId,
    onchoose,
    ongroup,
    onpoint,
    onready,
    onviewport,
    onexternal,
    placing = false,
    previewPoint = null,
  }: {
    apiKey: string;
    mapId: string;
    dark: boolean;
    rows: MapAddress[];
    movements: AddressMovement[];
    movedResources?: string[];
    selected: string;
    markerStyle: 'faces' | 'names' | 'pins';
    groupStyle: GroupStyle;
    clustered: boolean;
    showNames: boolean;
    showTrails: boolean;
    showDirection: boolean;
    showScale: boolean;
    colour: (row: MapAddress) => string;
    colours: Record<string, string>;
    rowId: (row: MapAddress) => string;
    onchoose: (row: MapAddress) => void;
    ongroup: (rows: MapAddress[]) => void;
    onpoint: (point: { latitude: number; longitude: number }) => void;
    onready: (controller: GoogleMapController | null) => void;
    onviewport: (viewport: {
      zoom: number;
      south: number;
      north: number;
      west: number;
      east: number;
    }) => void;
    onexternal: (url: string) => void;
    placing?: boolean;
    previewPoint?: { latitude: number; longitude: number } | null;
  } = $props();
  let host: HTMLDivElement;
  let map: google.maps.Map | undefined;
  let generation = $state(0);
  let loading = $state(true);
  let error = $state('');
  let reloadRequired = $state(false);
  let retry = $state(0);
  let authenticationFailed = false;
  let center: google.maps.LatLngLiteral = { lat: 28, lng: 0 };
  let zoom = 2;
  let markerGroup: MarkerClusterer | undefined;
  const contactMarkers = new Map<
    string,
    { marker: google.maps.marker.AdvancedMarkerElement; element: HTMLElement }
  >();
  let markerRevision = $state(0);
  let markerConfiguration = '';
  let markerRun = 0;
  const markerSignatures = new Map<string, string>();
  const markerRows = new Map<google.maps.marker.AdvancedMarkerElement, MapAddress>();
  const initials = (name: string) =>
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase();
  function avatar(row: MapAddress, small = false) {
    const element = document.createElement('div');
    element.className = small
      ? 'map-cluster-face'
      : `contact-map-marker ${markerStyle}${rowId(row) === selected ? ' chosen' : ''}`;
    element.style.setProperty('--marker-color', colour(row));
    if ((small || markerStyle === 'faces') && row.avatar?.startsWith('data:image/')) {
      const img = document.createElement('img');
      img.src = row.avatar;
      img.alt = '';
      element.append(img);
    } else {
      const text = document.createElement('span');
      text.textContent =
        small || markerStyle === 'faces'
          ? initials(row.display_name)
          : markerStyle === 'names'
            ? row.display_name
            : '';
      element.append(text);
    }
    return element;
  }
  function clusterElement(people: MapAddress[]) {
    const element = document.createElement('div');
    const preview = clusterPortraitLayout(people.length, groupStyle);
    element.className = `contact-map-cluster ${markerStyle === 'faces' ? preview.className : ''}`;
    element.setAttribute('aria-label', `${people.length} contacts. Select to explore this group.`);
    element.title = `${people.length} contacts in this group. Select to explore.`;
    const portraits = document.createElement('div');
    portraits.className = 'map-cluster-portraits';
    portraits.style.setProperty('--preview-count', String(preview.count));
    portraits.dataset.count = String(preview.count);
    people.slice(0, preview.count).forEach((row, index) => {
      const face = avatar(row, true);
      face.style.setProperty('--face-index', String(index));
      portraits.append(face);
    });
    const count = document.createElement('span');
    count.className = 'map-cluster-count';
    count.textContent = markerStyle === 'faces' ? preview.badge : String(people.length);
    if (markerStyle === 'faces' && preview.count > 0) element.append(portraits);
    element.append(count);
    return element;
  }
  onMount(() => {
    const authError = () => {
      authenticationFailed = true;
      error =
        'Google Maps rejected this API key or its authorization. Copy the API key from Google Cloud → APIs & Services → Credentials, and check its project, billing and restrictions. Restart the app after changing the key.';
      loading = false;
      onready(null);
    };
    window.addEventListener('contact-history-google-auth-error', authError);
    return () => window.removeEventListener('contact-history-google-auth-error', authError);
  });
  $effect(() => {
    const key = apiKey,
      id = mapId.trim() || 'DEMO_MAP_ID',
      theme = dark;
    retry;
    let disposed = false;
    authenticationFailed = false;
    loading = true;
    error = '';
    reloadRequired = false;
    onready(null);
    void (async () => {
      try {
        const maps = await loadGoogleMaps(key);
        if (disposed) return;
        const instance = new maps.Map(host, {
          center,
          zoom,
          mapId: id,
          colorScheme: theme ? maps.ColorScheme.DARK : maps.ColorScheme.LIGHT,
          disableDefaultUI: true,
          clickableIcons: false,
          gestureHandling: 'greedy',
          minZoom: 1,
          maxZoom,
          scaleControl: showScale,
        });
        map = instance;
        instance.addListener('idle', () => {
          if (disposed) return;
          const position = instance.getCenter(),
            bounds = instance.getBounds();
          if (position) center = position.toJSON();
          zoom = instance.getZoom() ?? 2;
          if (bounds)
            onviewport({
              zoom,
              south: bounds.getSouthWest().lat(),
              north: bounds.getNorthEast().lat(),
              west: bounds.getSouthWest().lng(),
              east: bounds.getNorthEast().lng(),
            });
        });
        instance.addListener('click', (event: google.maps.MapMouseEvent) => {
          if (event.latLng)
            onpoint({ latitude: event.latLng.lat(), longitude: event.latLng.lng() });
        });
        onready({
          fit: (items) => {
            const points = items.filter((row) => row.location);
            if (!points.length) return;
            if (points.length === 1) {
              instance.setCenter({
                lat: points[0].location!.latitude,
                lng: points[0].location!.longitude,
              });
              instance.setZoom(14);
              return;
            }
            const bounds = new maps.LatLngBounds();
            points.forEach((row) =>
              bounds.extend({ lat: row.location!.latitude, lng: row.location!.longitude }),
            );
            instance.fitBounds(bounds, 50);
            maps.event.addListenerOnce(instance, 'idle', () => {
              if ((instance.getZoom() ?? 0) > 16) instance.setZoom(16);
            });
          },
          focus: (row) => {
            if (row.location) {
              instance.panTo({ lat: row.location.latitude, lng: row.location.longitude });
              if ((instance.getZoom() ?? 0) < 14) instance.setZoom(14);
            }
          },
          zoomBy: (amount) =>
            instance.setZoom(Math.max(1, Math.min(maxZoom, (instance.getZoom() ?? 2) + amount))),
          center: () => {
            const p = instance.getCenter();
            return p ? { latitude: p.lat(), longitude: p.lng() } : null;
          },
        });
        loading = false;
        generation++;
      } catch (e) {
        if (!disposed) {
          reloadRequired = e instanceof GoogleMapsReloadRequiredError;
          error = e instanceof Error ? e.message : String(e);
          loading = false;
        }
      }
    })();
    return () => {
      disposed = true;
      onready(null);
      markerRun++;
      markerGroup?.clearMarkers();
      markerGroup?.setMap(null);
      markerGroup = undefined;
      for (const { marker } of contactMarkers.values()) {
        google.maps.event.clearInstanceListeners(marker);
        marker.map = null;
      }
      contactMarkers.clear();
      markerRows.clear();
      markerSignatures.clear();
      markerConfiguration = '';
      if (map) {
        google.maps.event.clearInstanceListeners(map);
        map = undefined;
      }
    };
  });
  $effect(() => {
    const value = showScale;
    generation;
    if (map) map.setOptions({ scaleControl: value });
  });
  $effect(() => {
    const active = placing;
    generation;
    map?.setOptions({ draggableCursor: active ? 'crosshair' : undefined });
  });
  $effect(() => {
    const point = placing ? previewPoint : null;
    generation;
    if (!map || !point) return;
    const content = document.createElement('span');
    content.className = 'material-symbols-outlined map-draft-pin';
    content.textContent = 'location_on';
    const marker = new google.maps.marker.AdvancedMarkerElement({
      map,
      position: { lat: point.latitude, lng: point.longitude },
      content,
      title: 'Selected location · not yet saved',
      zIndex: 2000,
      anchorTop: '-92%',
    });
    return () => {
      marker.map = null;
    };
  });
  $effect(() => {
    const data = rows,
      cluster = clustered,
      names = showNames,
      style = markerStyle;
    generation;
    groupStyle;
    colour;
    colours;
    style;
    if (!map || loading || error) return;
    const instance = map;
    const chosen = untrack(() => selected);
    const run = ++markerRun;
    let markers: google.maps.marker.AdvancedMarkerElement[] = [];
    let group: MarkerClusterer | undefined;
    let drawingStage = 'load the contact marker library';
    untrack(() => {
      void (async () => {
        const { MarkerClusterer } = await import('@googlemaps/markerclusterer');
        if (run !== markerRun || map !== instance) return;
        if (authenticationFailed) return;
        drawingStage = 'create contact markers';
        const configuration = JSON.stringify([generation, style, groupStyle, cluster, names]);
        if (configuration !== markerConfiguration) {
          markerGroup?.clearMarkers();
          markerGroup?.setMap(null);
          markerGroup = undefined;
          for (const { marker } of contactMarkers.values()) {
            google.maps.event.clearInstanceListeners(marker);
            marker.map = null;
          }
          contactMarkers.clear();
          markerSignatures.clear();
          markerRows.clear();
          markerConfiguration = configuration;
        }
        const keep = new Set(data.filter((row) => row.location).map(rowId));
        for (const [id, { marker }] of contactMarkers) {
          if (!keep.has(id)) {
            markerGroup?.removeMarker(marker, true);
            marker.map = null;
            google.maps.event.clearInstanceListeners(marker);
            markerRows.delete(marker);
            markerSignatures.delete(id);
            contactMarkers.delete(id);
          }
        }
        markers = data
          .filter((row) => row.location)
          .map((row) => {
            const id = rowId(row);
            const signature = JSON.stringify([row, colour(row)]);
            const existing = contactMarkers.get(id);
            if (existing && markerSignatures.get(id) === signature) return existing.marker;
            if (existing) {
              markerGroup?.removeMarker(existing.marker, true);
              existing.marker.map = null;
              google.maps.event.clearInstanceListeners(existing.marker);
              markerRows.delete(existing.marker);
            }
            markerSignatures.set(id, signature);
            const content = avatar(row);
            if (names && style !== 'names') {
              const wrapper = document.createElement('div');
              wrapper.className = 'google-contact-with-name';
              const label = document.createElement('span');
              label.textContent = row.display_name;
              wrapper.append(content, label);
              const marker = new google.maps.marker.AdvancedMarkerElement({
                gmpClickable: true,
                position: { lat: row.location!.latitude, lng: row.location!.longitude },
                content: wrapper,
                title: row.display_name,
                zIndex: rowId(row) === chosen ? 1000 : undefined,
                anchorTop: '-50%',
                anchorLeft: '-50%',
              });
              marker.addListener('click', () => onchoose(row));
              markerRows.set(marker, row);
              contactMarkers.set(rowId(row), { marker, element: content });
              return marker;
            }
            const marker = new google.maps.marker.AdvancedMarkerElement({
              gmpClickable: true,
              position: { lat: row.location!.latitude, lng: row.location!.longitude },
              content,
              title: row.display_name,
              zIndex: rowId(row) === chosen ? 1000 : undefined,
              anchorTop: '-50%',
              anchorLeft: '-50%',
            });
            marker.addListener('click', () => onchoose(row));
            markerRows.set(marker, row);
            contactMarkers.set(rowId(row), { marker, element: content });
            return marker;
          });
        markerRevision++;
        if (cluster && !markerGroup) {
          drawingStage = 'group contact markers';
          group = new MarkerClusterer({
            map: instance,
            markers,
            // Supercluster defaults to 16; keep shared pins grouped through the map's final zoom.
            algorithmOptions: { maxZoom },
            renderer: {
              render: (cluster) => {
                const people = [
                  ...new Map(
                    (cluster.markers ?? [])
                      .map((marker) =>
                        markerRows.get(marker as google.maps.marker.AdvancedMarkerElement),
                      )
                      .filter((row): row is MapAddress => !!row)
                      .map((row) => [row.resource_name, row]),
                  ).values(),
                ];
                return new google.maps.marker.AdvancedMarkerElement({
                  gmpClickable: true,
                  position: cluster.position,
                  content: clusterElement(people),
                  title: `${people.length} contacts`,
                  anchorTop: '-50%',
                  anchorLeft: '-50%',
                });
              },
            },
            onClusterClick: (_event, cluster) => {
              const people = (cluster.markers ?? [])
                .map((marker) => markerRows.get(marker as google.maps.marker.AdvancedMarkerElement))
                .filter((row): row is MapAddress => !!row);
              if (
                isSameAddressGroup(people) ||
                isSameLocationGroup(people) ||
                (instance.getZoom() ?? 0) >= maxZoom
              )
                ongroup(people);
              else if (cluster.bounds) instance.fitBounds(cluster.bounds, 60);
            },
          });
          markerGroup = group;
        } else if (cluster) {
          markerGroup!.addMarkers(markers, true);
          markerGroup!.render();
        } else {
          drawingStage = 'place contact markers';
          markers.forEach((marker) => {
            marker.map = instance;
          });
        }
      })().catch(() => {
        if (run === markerRun && !authenticationFailed)
          error = `Could not ${drawingStage} on Google Maps. Retry the map.`;
      });
    });
  });
  $effect(() => {
    const changes = movements,
      show = showTrails,
      direction = showDirection;
    generation;
    colours;
    if (!map || loading || error || !show) return;
    const lines: google.maps.Polyline[] = [];
    const origins: google.maps.marker.AdvancedMarkerElement[] = [];
    for (const move of changes) {
      const path = movementPath(move);
      if (!path) continue;
      const stroke = colour(move.after);
      const description = `${move.after.display_name} · From: ${move.before.address} · To: ${move.after.address}`;
      lines.push(
        new google.maps.Polyline({
          map,
          path: path.map(([lat, lng]) => ({ lat, lng })),
          strokeColor: stroke,
          strokeWeight: 2,
          strokeOpacity: 0.7,
          clickable: false,
          icons: direction
            ? [
                {
                  icon: { path: 'M -2,3 0,0 2,3', strokeColor: stroke, strokeWeight: 3, scale: 2 },
                  offset: '50%',
                },
              ]
            : [],
        }),
      );
      const content = document.createElement('div');
      content.className = 'map-movement-origin';
      content.style.color = stroke;
      content.title = description;
      origins.push(
        new google.maps.marker.AdvancedMarkerElement({
          map,
          position: { lat: path[0][0], lng: path[0][1] },
          content,
          title: description,
          anchorTop: '-50%',
          anchorLeft: '-50%',
        }),
      );
    }
    return () => {
      lines.forEach((line) => line.setMap(null));
      origins.forEach((origin) => {
        origin.map = null;
      });
    };
  });
  $effect(() => {
    const chosen = selected;
    markerRevision;
    for (const [id, { marker, element }] of contactMarkers) {
      element.classList.toggle('chosen', id === chosen);
      element.classList.toggle(
        'moved',
        movedResources.includes(markerRows.get(marker)?.resource_name ?? ''),
      );
      marker.zIndex = id === chosen ? 1000 : undefined;
    }
  });
  function externalLink(event: MouseEvent) {
    const link = (event.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    if (/^https?:$/.test(link.protocol)) onexternal(link.href);
  }
</script>

<div
  class="google-contact-map"
  bind:this={host}
  role="region"
  aria-label="Google contact address map"
  onclickcapture={externalLink}
></div>
{#if loading}<div class="map-loading-chip" role="status">Loading Google Maps…</div>{/if}
{#if error}<div class="google-map-error" role="alert">
    <strong>Google Maps is unavailable</strong>
    <p>{error}</p>
    {#if reloadRequired}<p>Reloading clears temporary Google locations for this session.</p>{/if}
    <button
      class="secondary-btn"
      onclick={() => {
        if (reloadRequired) window.location.reload();
        else retry++;
      }}>{reloadRequired ? 'Apply saved key and reload' : 'Retry Google Maps'}</button
    >
  </div>{/if}
