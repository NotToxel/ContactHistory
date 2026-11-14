import { expect, test } from 'bun:test';
import { SuperClusterAlgorithm } from '@googlemaps/markerclusterer';
import { GOOGLE_MAP_MAX_ZOOM } from '../src/lib/google-maps';

test('shared pins stay grouped at maximum zoom while separate locations split apart', () => {
  const priorGoogle = Object.getOwnPropertyDescriptor(globalThis, 'google');
  class LatLng {
    private point: { lat: number; lng: number };
    constructor(point: { lat: number; lng: number } | number, longitude?: number) {
      this.point = typeof point === 'number' ? { lat: point, lng: longitude! } : point;
    }
    lat() { return this.point.lat; }
    lng() { return this.point.lng; }
  }
  class AdvancedMarkerElement {
    constructor(public position: { lat: number; lng: number }) {}
  }
  Object.defineProperty(globalThis, 'google', {
    configurable: true,
    value: { maps: { LatLng, marker: { AdvancedMarkerElement } } },
  });
  try {
    const shared = [
      new AdvancedMarkerElement({ lat: 51.5, lng: -0.1 }),
      new AdvancedMarkerElement({ lat: 51.5, lng: -0.1 }),
    ];
    const separate = new AdvancedMarkerElement({ lat: 51.501, lng: -0.1 });
    let zoom = 14;
    const input = {
      map: { getZoom: () => zoom },
      markers: [...shared, separate],
    } as unknown as Parameters<SuperClusterAlgorithm['calculate']>[0];
    const algorithm = new SuperClusterAlgorithm({ maxZoom: GOOGLE_MAP_MAX_ZOOM });
    expect(algorithm.calculate(input).clusters).toHaveLength(1);
    for (zoom of [17, 18, GOOGLE_MAP_MAX_ZOOM, 14, GOOGLE_MAP_MAX_ZOOM]) {
      const { clusters } = algorithm.calculate(input);
      if (zoom === 14) {
        expect(clusters).toHaveLength(1);
      } else {
        expect(clusters).toHaveLength(2);
        expect(clusters.find((cluster) => cluster.markers.length === 2)?.markers).toEqual(shared);
        expect(clusters.find((cluster) => cluster.markers.length === 1)?.markers).toEqual([separate]);
      }
    }
  } finally {
    if (priorGoogle) Object.defineProperty(globalThis, 'google', priorGoogle);
    else Reflect.deleteProperty(globalThis, 'google');
  }
});
