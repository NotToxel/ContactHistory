# History explorers

## Contacts on a map

The map has its own snapshot timeline, covering all captures. Opening an archived
contact explicitly changes the main contact workspace; map browsing alone does not.

### Workspace

- **Contacts** shows matching addresses or the selected person's stable editor.
  The editor has Location, History, and Notes views, with no collapsing sections.
  Saving coordinates updates local annotations directly without reloading the
  snapshot, closing the editor, or discarding unsaved coordinates.
- **Labels** provides search, any/all matching, contacts without labels, and counts
  in separate badges. Select a label to include it. Its action menu can show that
  label alone, hide its contacts, or clear its rule. Active rules are shown above
  the map. The styled **Clear filters** button restores the full address list.
- **Map** contains appearance, marker style, clustering, additional contact filters,
  nearby sorting, map-provider setup, and independent address-search setup.

The toolbar filters by address type, location availability, and photo availability.
Search matches names, addresses, and archived notes. Additional filters cover
favourites, notes, and the visible map area. Nearby distances are straight-line
distances from a chosen map centre, not travel times or device locations.

### Label colours and groups

Automatic label colours are allocated together from a large candidate set, using
perceptual colour distance and separation from adjacent labels. This avoids small
hash-palette collisions. Assignments persist per account; manual colour choices
remain explicit overrides. Select a colour dot for swatches, hex entry, or automatic
colour. **Reassign distinct label colours** starts a new allocation across labels.
Very large label sets cannot all be perceptually distinguishable, so names and
selection states remain available alongside colour.

Groups use compact bordered face previews: small groups use divided circular
portraits, and larger groups use a stack of up to three faces with a separate count.
Faces stay inside the group bounds. Selecting a group opens its contact list;
groups of up to eight addresses can spread their full markers for selection.
Larger groups keep a browsable list instead of expanding dozens of markers.
Group counts represent distinct contacts, even when a contact has multiple addresses.

### Address lookup and correction

To rerun saved locations with a different provider, open **Map → Address search**,
choose that provider, and use **Regenerate locations**. Select **Current snapshot**
or **All archived snapshots**. The latter streams distinct archived addresses
without decoding photos. Each address requests fresh results; successful matches
replace the previous local annotations, while a missing match leaves the old
location intact. Manually corrected locations are preserved unless **Include
manually corrected locations** is enabled. Progress includes updated/unmatched
counts. You can pause or resume remaining addresses after a provider error.

**Google Maps (trial)** is available in Map provider settings. Enter your own key
with Maps JavaScript API and Geocoding API enabled and billing configured. A map ID
is optional for the trial; an empty value uses Google's demo ID. Google address
search automatically selects the Google map. The map supports the app's face
markers, group previews, filters, zoom/fit controls, theme, scale and address trails.
Google attribution is supplied by its SDK, and attribution links open externally.

Google-found pin coordinates and Google-map corrections use a separate local cache
for up to 29 days, including across restarts. Expired coordinates are discarded.
Google pins stay out of SQLite, map preferences, and archive backups. The native save command rejects Google-source
locations as an additional guard. Switching back to another map restores the
permanent archive annotations and clears Google values from the editor. A Google
key change requires restarting the app after the SDK has been loaded. MapTiler
and Geoapify locations continue to persist normally. Live Google key restrictions
must be verified in the desktop WebView; automated tests use a simulated SDK.

Enter a MapTiler key in **Map**, then select **Use MapTiler** to enable street maps
and automatic lookup. Address search can independently use **MapTiler**,
**Geoapify** (with its own key), or a manually operated Photon-compatible service.
An optional two-letter country filter narrows searches. Only addresses are sent;
contact names, notes, and photos remain on the device.

Automatic lookup processes each distinct unresolved address once, sequentially.
The default takes the first valid result. **Only confident matches** instead
requires an unambiguous address/building-level result; other candidates remain
available in the contact's Location view. Neither mode guarantees rooftop accuracy.

Select a person to edit the search text, add a postcode or country, search again,
choose a result, enter coordinates, or choose a point on the map. Manual searches
request fresh results rather than reusing an old cached match. **Check in Google
Maps** opens an address search in the system browser; it does not import Google
results onto the MapTiler map. Captured addresses are never edited by these actions.

**Place pin on map** adds a crosshair and blue frame with a compact bottom-left
panel; click to preview a draft pin and click again to reposition it.
**Use this location** confirms the pin (Google coordinates are cached locally for up to 29 days),
while **Cancel** or Escape discards the draft and retains the saved coordinates.
If saving fails, the draft stays available for retry.

Saved locations and lookup candidates are account-scoped, keyed to normalized
addresses, and included in archive backups. Keys, country preferences, automatic
colours, appearance, and online preferences are stored on the device separately.
Provider keys are omitted from saved locations, lookup cache keys, and provider
request error messages. The public Photon demonstration service is never used
for the automatic queue; public Nominatim is not supported.

### Theme, credits, and history

MapTiler street tiles follow the app's effective light/dark theme, with overrides
and a quieter basemap available in Map settings. The optional distance scale is
off initially and follows the app palette. Custom tiles retain their own styling.
The bundled Natural Earth outline, saved locations, and history work offline.

Provider credits occupy one bottom-right strip and open in the system browser.
Official transparent light/dark MapTiler logos avoid a white background plate.
Free plans require the logo; paid accounts can disable it in Map settings while
retaining copyright text. Mapping uses [Leaflet](https://leafletjs.com/), credited
here rather than as a map-control link.

History shows address observations through the selected snapshot. Dashed trails
connect unambiguous same-type transitions; multiple simultaneous addresses,
deleted contacts, and missing addresses break the trail. Dates are observation
dates, not proof of a physical move or live whereabouts.

### Reference application

Investigated [Contact on Map by Starship Coder, Android package
com.kana.contactsonmap](https://play.google.com/store/apps/details?hl=en_GB&id=com.kana.contactsonmap)
through its public listing and six promotional screenshots on 11 November 2026.
Implemented its documented faces, marker styles, search, clusters, group colours,
notes, directions, and nearby exploration within the existing desktop visual
system, then added archive playback and address trails. This does not establish
exhaustive parity with every setting in an installed Android version. Contact
creation/editing shown in its promotional material is outside this app's read-only
Google access.

## Photo time machine

Open a contact, click its photo, and select **Photo time machine** in the photo viewer. Browse the
filmstrip, scrubber, previous/next controls, slideshow, source filters, and previous
photo comparison. **Full screen** requests full-screen presentation when supported by
the host. **Save original** saves preserved bytes through a native dialog.

History distinguishes contact/profile/other photos and unavailable observations.
Generated placeholder avatars are always excluded. The viewer opens at the latest
preserved photo. **Include gaps** is off by default and can include observations
without preserved photos. Equal SHA-256 bytes collapse consecutive URL churn; an
image returning after another image retains a separate observed span. Missing or
corrupt originals remain gaps. Nothing is silently fetched from an old remote URL.
Small verified thumbnails load first; selected originals load on demand.

Photo-only byte changes now create snapshots when contact text is unchanged. This
improves future captures; it cannot reconstruct image versions never captured or
discarded in the past.

## Quick field history

Use a field's history action or **Explore field history** to inspect a field absent
from the displayed record. The inline inspector covers addresses, phones/emails,
job information, dates, nicknames, notes, related people, websites, and custom
fields. It shows first/last captured observations, disappearance observations,
separate returning spans, and revision previews. Copy values or filter to values
missing from the displayed revision. Results are paged.

Observation dates are not exact edit dates or proof of continuity between checks.
Normalization groups superficial address/phone formatting without guessing an
unknown country.

## Capture status

**Settings → Preferences → Capture status** separates **Last successful check**
from **Last change captured**. Successful manual/background Google checks count
even without a new snapshot. Imports/fixtures can create an archived change but do
not claim to be Google checks. Status refreshes after capture, on account changes,
on window focus, and while Settings stays open.

## Verification

Run `bun test`, `bun run test:rust`, and `bun run build`. The isolated browser
check `bun run scripts/history-features-smoke.ts` uses synthetic contacts and mocked
desktop responses to exercise field/photo/map controls, image decoding, capture
status, and no automatic external requests. It saves desktop/narrow screenshots
under `.smoke/history-features`. Backend tests use temporary archives for address
gaps, account isolation, backup preservation, corruption, and more than 200
captures. These checks never open a real contact archive.
