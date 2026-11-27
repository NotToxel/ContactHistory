// Runs only inside the isolated smoke browser. This emulates the public SDK
// interfaces; it does not contact Google or draw real Google map tiles.
export function installGoogleMapsFixture() {
  const w = window as any;
  const event = {
    addListener(target: any, name: string, fn: Function) {
      target.__events ??= {};
      target.__events[name] ??= new Set();
      target.__events[name].add(fn);
      return {
        remove() {
          target.__events?.[name]?.delete(fn);
        },
      };
    },
    addListenerOnce(target: any, name: string, fn: Function) {
      const listener = event.addListener(target, name, (...args: any[]) => {
        listener.remove();
        fn(...args);
      });
      return listener;
    },
    trigger(target: any, name: string, ...args: any[]) {
      for (const fn of [...(target.__events?.[name] ?? [])]) (fn as Function)(...args);
    },
    removeListener(listener: any) {
      listener.remove();
    },
    clearInstanceListeners(target: any) {
      target.__events = {};
    },
  };
  class LatLng {
    a: number;
    b: number;
    constructor(a: any, b?: number) {
      this.a = typeof a === 'object' ? (typeof a.lat === 'function' ? a.lat() : a.lat) : a;
      this.b = typeof a === 'object' ? (typeof a.lng === 'function' ? a.lng() : a.lng) : b!;
    }
    lat() {
      return this.a;
    }
    lng() {
      return this.b;
    }
    toJSON() {
      return { lat: this.a, lng: this.b };
    }
  }
  class LatLngBounds {
    points: LatLng[] = [];
    constructor(a?: any, b?: any) {
      if (a) this.extend(a);
      if (b) this.extend(b);
    }
    extend(point: any) {
      this.points.push(new LatLng(point));
      return this;
    }
    getCenter() {
      return new LatLng(
        (this.getSouthWest().lat() + this.getNorthEast().lat()) / 2,
        (this.getSouthWest().lng() + this.getNorthEast().lng()) / 2,
      );
    }
    getSouthWest() {
      return new LatLng(
        Math.min(...this.points.map((p) => p.lat())),
        Math.min(...this.points.map((p) => p.lng())),
      );
    }
    getNorthEast() {
      return new LatLng(
        Math.max(...this.points.map((p) => p.lat())),
        Math.max(...this.points.map((p) => p.lng())),
      );
    }
    isEmpty() {
      return !this.points.length;
    }
  }
  class FakeMap {
    host: HTMLElement;
    options: any;
    position: LatLng;
    z: number;
    constructor(host: HTMLElement, options: any) {
      this.host = host;
      this.options = options;
      this.position = new LatLng(options.center);
      this.z = options.zoom;
      host.innerHTML = '';
      host.dataset.googleFixture = 'true';
      w.__googleMapOptions = options;
      w.__googleMap = this;
      queueMicrotask(() => event.trigger(this, 'idle'));
    }
    addListener(name: string, fn: Function) {
      return event.addListener(this, name, fn);
    }
    getCenter() {
      return this.position;
    }
    getZoom() {
      return this.z;
    }
    getProjection() {
      return {};
    }
    getMapCapabilities() {
      return { isAdvancedMarkersAvailable: true };
    }
    getBounds() {
      return new LatLngBounds(
        new LatLng(this.position.lat() - 1, this.position.lng() - 1),
        new LatLng(this.position.lat() + 1, this.position.lng() + 1),
      );
    }
    setZoom(value: number) {
      this.z = value;
      queueMicrotask(() => event.trigger(this, 'idle'));
    }
    setCenter(point: any) {
      this.position = new LatLng(point);
      queueMicrotask(() => event.trigger(this, 'idle'));
    }
    panTo(point: any) {
      this.setCenter(point);
    }
    fitBounds(bounds: LatLngBounds) {
      this.position = bounds.getCenter();
      this.z = 12;
      queueMicrotask(() => event.trigger(this, 'idle'));
    }
    setOptions(options: any) {
      Object.assign(this.options, options);
      w.__googleMapOptions = this.options;
    }
  }
  class AdvancedMarkerElement {
    position: any;
    content: HTMLElement;
    title: string;
    node: HTMLElement;
    currentMap: any;
    constructor(options: any) {
      this.position = options.position;
      this.content = options.content;
      this.title = options.title;
      this.node = document.createElement('div');
      this.node.style.cssText = 'position:absolute;left:50%;top:50%';
      this.node.title = this.title;
      this.node.append(this.content);
      this.node.onclick = () => {
        event.trigger(this, 'click', {});
        event.trigger(this, 'gmp-click', {});
      };
      if (options.map) this.map = options.map;
    }
    get map() {
      return this.currentMap;
    }
    set map(value: any) {
      this.node.remove();
      this.currentMap = value;
      if (value) value.host.append(this.node);
    }
    addListener(name: string, fn: Function) {
      return event.addListener(this, name, fn);
    }
  }
  function OverlayView() {}
  OverlayView.prototype.setMap = function (map: any) {
    (this as any).map = map;
    if (map) (this as any).onAdd?.();
    else (this as any).onRemove?.();
  };
  OverlayView.prototype.getMap = function () {
    return (this as any).map;
  };
  OverlayView.prototype.getProjection = function () {
    return {};
  };
  class Polyline {
    options: any;
    constructor(options: any) {
      this.options = options;
      w.__googleLines ??= [];
      w.__googleLines.push(this);
    }
    setMap(map: any) {
      this.options.map = map;
    }
    setPath(path: any) {
      this.options.path = path;
    }
  }
  class InfoWindow {
    constructor(private options: { content: HTMLElement }) {}
    open({ map }: { map: FakeMap }) {
      map.host.append(this.options.content);
    }
    close() {
      this.options.content.remove();
      event.trigger(this, 'close');
    }
    addListener(name: string, fn: Function) {
      return event.addListener(this, name, fn);
    }
  }
  class Size {
    constructor(public width: number, public height: number) {}
  }
  class Geocoder {
    async geocode(request: any) {
      w.__googleGeocodes ??= [];
      w.__googleGeocodes.push(request);
      return {
        results: [
          {
            formatted_address: 'Synthetic Google address',
            geometry: { location: new LatLng(52.1234, -1.2345), location_type: 'ROOFTOP' },
            partial_match: false,
            types: ['street_address'],
          },
        ],
      };
    }
  }
  const maps = {
    Map: FakeMap,
    LatLng,
    LatLngBounds,
    OverlayView,
    Polyline,
    InfoWindow,
    Size,
    Geocoder,
    marker: { AdvancedMarkerElement },
    ColorScheme: { DARK: 'DARK', LIGHT: 'LIGHT' },
    event,
    importLibrary: async (_name: string) => maps,
  };
  w.google = { maps };
}
