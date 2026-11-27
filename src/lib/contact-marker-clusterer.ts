import { MarkerClusterer, MarkerUtils, type Marker } from '@googlemaps/markerclusterer';

export class ContactMarkerClusterer extends MarkerClusterer {
  private groupMarkers: Marker[] = [];

  protected override renderClusters() {
    // The clusterer normally leaves outgoing group markers visible for an extra frame.
    // Detach them before drawing replacements so the portraits and badges never overlap.
    for (const marker of this.groupMarkers) MarkerUtils.setMap(marker, null);
    super.renderClusters();
    this.groupMarkers = this.clusters.flatMap((cluster) =>
      cluster.markers.length > 1 && cluster.marker ? [cluster.marker] : [],
    );
  }
}
