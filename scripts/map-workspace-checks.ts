// Shared by the history smoke harness. All addresses, images, keys and responses
// are synthetic; external network requests are blocked by that harness.
import { installGoogleMapsFixture } from './google-maps-fixture';
export async function runMapChecks(io: Record<string, (...args: any[]) => Promise<any>>) {
  const { click, clickText, setValue, evaluate, waitFor, screenshot, call } = io;
  const tab = (name: string) => click('#map-tab-' + name);
  const category = (name: string) => clickText('.map-filter-categories button', name);
  const chip = (group: string, value: string) =>
    click('[data-filter-group="' + group + '"] [data-value="' + value + '"]');
  const count = () =>
    evaluate(`window.__historyCalls.filter(c=>c.cmd==='map_lookup_address').length`);
  const assert = (condition: unknown, message: string) => {
    if (!condition) throw Error(message);
  };
  const checkGroupStyles = async (provider: string) => {
    await click('.map-group-option[data-value="number"]');
    await waitFor(
      `!!document.querySelector('.contact-map-cluster:not(.map-group-preview *)') && [...document.querySelectorAll('.contact-map-cluster:not(.map-group-preview *)')].every(c=>!c.querySelector('.map-cluster-face:not(.map-group-preview *)') && /^\\d+$/.test(c.querySelector('.map-cluster-count:not(.map-group-preview *)').textContent))`,
      provider + ' number-only groups still contain faces',
    );
    await screenshot('map-' + provider + '-number-only');
    await click('.map-group-option[data-value="single"]');
    await waitFor(
      `[...document.querySelectorAll('.contact-map-cluster:not(.map-group-preview *)')].some(c=>c.querySelectorAll('.map-cluster-face:not(.map-group-preview *)').length===1 && c.querySelector('.map-cluster-count:not(.map-group-preview *)').textContent==='+'+(parseInt(c.getAttribute('aria-label'))-1))`,
      provider + ' single-face group did not show the additional-contact count',
    );
    assert(
      await evaluate(
        `JSON.parse(localStorage.getItem('contact-map:fixture')).groupStyle==='single'`,
      ),
      'Single-face setting was not saved',
    );
    await screenshot('map-' + provider + '-single-face');
  };
  const pickPerson = async (name: string) => {
    await tab('contacts');
    if (await evaluate(`!!document.querySelector('[aria-label="Close map contact"]')`))
      await click('[aria-label="Close map contact"]');
    await clickText('.map-address-row strong', name);
    await waitFor(`!!document.querySelector('.map-pin-editor')`, 'Location editor did not open');
  };
  await clickText('.nav-item', 'Contacts on a map');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===3 && !document.querySelector('.map-stage-message')`,
    'Map contacts did not load',
  );
  assert(
    !(await evaluate(`!!document.querySelector('.contact-map-page details')`)),
    'The map workspace must not use collapsing sections',
  );
  assert((await count()) === 0, 'Address lookup ran before setup');
  await click('[title="Show all addresses awaiting location in this snapshot"]');
  await waitFor(
    `document.querySelector('.map-side-content')?.textContent.includes('Online lookup is off') &&
      document.querySelectorAll('.map-address-row').length > 0 &&
      [...document.querySelectorAll('.map-address-row .map-location-status')].every(status => status.textContent.includes('Awaiting lookup'))`,
    'Awaiting location did not show only unlocated addresses and the reason lookup was idle',
  );
  await click('.map-clear-filters');
  await tab('map');
  assert(
    await evaluate(`!document.querySelector('[aria-label="Map theme"]') && document.querySelectorAll('.map-group-option').length===4 && document.querySelectorAll('.map-group-option[aria-pressed="true"]').length===1`),
    'Appearance must follow the app and show four group previews',
  );
  await screenshot('map-appearance-dark');
  assert(
    await evaluate(`!!document.querySelector('[aria-label="Map snapshot"]') && !document.querySelector('[aria-label="Play snapshot history"], .map-changes')`),
    'The map must provide a snapshot picker without the old timeline controls',
  );
  await pickPerson('Ada Example');
  for (const theme of ['dark', 'light']) {
    await evaluate(`document.documentElement.dataset.theme='${theme}'`);
    await waitFor(
      `(() => {
        const panel = document.querySelector('.map-person-panel');
        if (!panel) return false;
        const address = panel.querySelector('.map-selected-address');
        const editor = panel.querySelector('textarea');
        const tab = panel.querySelector('.map-detail-tabs button[aria-pressed="true"]');
        const root = getComputedStyle(document.documentElement);
        const asColor = (value) => {
          const probe = document.createElement('span');
          probe.style.color = value;
          panel.append(probe);
          const color = getComputedStyle(probe).color;
          probe.remove();
          return color;
        };
        return [address, editor, tab].every(element =>
          getComputedStyle(element).fontFamily === getComputedStyle(document.body).fontFamily
        ) && [address, editor].every(element => parseFloat(getComputedStyle(element).fontSize) >= 14)
          && getComputedStyle(address).color === asColor(root.getPropertyValue('--google-text'))
          && panel.scrollWidth <= panel.clientWidth + 1;
      })()`,
      `Contact map typography or text color drifted in the ${theme} theme`,
    );
    await screenshot(`map-contact-location-${theme}`);
  }
  await evaluate(`document.documentElement.dataset.theme='dark'`);
  await clickText('.map-detail-tabs button', 'History');
  await waitFor(
    `document.querySelector('.map-history-heading h3')?.textContent==='Home address changes' && document.querySelectorAll('.map-history-move').length===2 && !document.querySelector('.map-history-replay') && document.querySelectorAll('.map-movement-line').length===2 && document.querySelectorAll('.map-movement-icon').length===2`,
    'The contact History tab must show its recorded changes and trace them in order',
  );
  await screenshot('map-contact-moves');
  const oldPaths = await evaluate(`Array.from(document.querySelectorAll('.map-movement-line'),line=>line.getAttribute('d')).join('|')`);
  await clickText('.map-detail-tabs button', 'Location');
  await setValue('[aria-label="Pin latitude"]', '54', 'input');
  await clickText('.map-pin-editor button', 'Save location');
  await waitFor(`document.querySelector('[aria-label="Pin latitude"]')?.value==='54' && !document.querySelector('.map-save-location').disabled`, 'Location correction did not finish');
  await clickText('.map-detail-tabs button', 'History');
  await waitFor(`document.querySelectorAll('.map-movement-line').length===2 && Array.from(document.querySelectorAll('.map-movement-line'),line=>line.getAttribute('d')).join('|')!==${JSON.stringify(oldPaths)}`, 'Correcting a pin left the trail at its cached position');
  await clickText('.map-detail-tabs button', 'Location');
  await setValue('[aria-label="Pin latitude"]', '55.9533', 'input');
  await clickText('.map-pin-editor button', 'Save location');
  await setValue('[aria-label="Map snapshot"]', '1');
  await waitFor(
    `!document.querySelector('.map-loading-chip') && document.querySelectorAll('.map-movement-line').length===0`,
    'Old movement overlays survived a capture change',
  );
  await setValue('[aria-label="Map snapshot"]', '3');
  await waitFor(`!document.querySelector('.map-loading-chip') && !!document.querySelector('.map-detail-tabs')`, 'Returning to the latest capture did not restore the contact');
  await clickText('.map-detail-tabs button', 'History');
  await waitFor(
    `document.querySelectorAll('.map-movement-line').length===2`,
    'Movement history did not return in the latest capture',
  );
  await click('[aria-label="Close map contact"]');
  await waitFor(
    `!document.querySelector('.map-movement-line, .map-movement-icon')`,
    'Closing the contact left old location trails on the map',
  );
  await tab('contacts');
  const workspaceBounds = await evaluate(
    `JSON.stringify(document.querySelector('.contact-map-stage').getBoundingClientRect())`,
  );
  await click('.map-search-options-trigger');
  await chip('Search in', 'addresses');
  await setValue('[aria-label="Search map contacts"]', 'Ada', 'input');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===0`,
    'Address-only search matched a name',
  );
  await chip('Search in', 'names');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===1`,
    'Name search did not find Ada',
  );
  assert(
    (await evaluate(`JSON.stringify(document.querySelector('.contact-map-stage').getBoundingClientRect())`)) === workspaceBounds,
    'Opening filters or adding a tag moved the map',
  );
  await chip('Search in', 'all');
  await chip('Match', 'all');
  await setValue('[aria-label="Search map contacts"]', 'Edinburgh Ada', 'input');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===1`,
    'All-words search did not match across fields',
  );
  await chip('Match', 'phrase');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===0`,
    'Phrase search matched separate fields',
  );
  await chip('Match', 'any');
  await setValue('[aria-label="Search map contacts"]', 'Ada Ben', 'input');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===2`,
    'Any-word search failed',
  );
  await click('[aria-label="Clear map search"]');
  assert(
    await evaluate(
      `document.querySelector('[data-filter-group="Match"] [data-value="any"]').getAttribute('aria-pressed')==='true'`,
    ),
    'Clearing text reset the matching option',
  );
  await click('.map-clear-filters');
  await tab('labels');
  await click('[aria-label="Include Family"]');
  await tab('contacts');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===2`,
    'Labels panel include failed',
  );
  await tab('labels');
  await click('[aria-label="Family actions"]');
  await clickText('.map-label-action-menu button', 'Hide contacts with this label');
  await tab('contacts');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===1 && document.querySelector('.map-address-row').textContent.includes('Ben Example')`,
    'Labels panel exclusion failed',
  );
  await click('.map-clear-filters');
  await category('Contacts');
  await chip('Location', 'unresolved');
  await setValue('[aria-label="Search map contacts"]', 'Cleo', 'input');
  await click('[aria-label="Clear map search"]');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===1`,
    'Clearing text lost the location filter',
  );
  assert(
    await evaluate(
      "!document.querySelector('.map-search-options [role=combobox]') && [...document.querySelectorAll('.map-search-options, .map-search-options *')].every(e=>!['auto','scroll'].includes(getComputedStyle(e).overflowY))",
    ),
    'Filter chips still contain dropdowns or nested scrolling',
  );
  await screenshot('map-search-options-dark');
  await category('Text');
  await screenshot('map-filter-chips-text');
  await category('Contacts');
  await evaluate(`document.documentElement.dataset.theme='light'`);
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1100,
    height: 740,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await screenshot('map-search-options-light-native');
  assert(
    await evaluate(
      `document.documentElement.scrollWidth<=innerWidth+1 && document.querySelector('.contact-map-canvas').getBoundingClientRect().height>100 && document.querySelector('.map-footnote').getBoundingClientRect().bottom<=innerHeight+1`,
    ),
    'Search panel overflowed or hid the map',
  );
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await evaluate(`document.documentElement.dataset.theme='dark'`);
  await click('.map-clear-filters');
  await click('[aria-label="Close search filters"]');
  await setValue('[aria-label="Search map contacts"]', 'Ada', 'input');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===1`,
    'Map search did not filter',
  );
  await click('[aria-label="Clear map search"]');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===3`,
    'Clearing map search did not restore contacts',
  );
  assert(
    await evaluate(
      `document.activeElement===document.querySelector('[aria-label="Search map contacts"]') && !document.querySelector('[aria-label="Clear map search"]')`,
    ),
    'Clear search did not return focus or remove the empty-search button',
  );
  await screenshot('map-workspace-contacts-dark');
  await tab('labels');
  await click('[aria-label="Include Family"]');
  await tab('contacts');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===2`,
    'Label include rule did not apply',
  );
  await click('.map-search-options-trigger');
  await category('Contacts');
  await chip('Address', 'work');
  await waitFor(
    `!!document.querySelector('.map-list-empty')`,
    'Intersecting filters did not produce an empty state',
  );
  await click('.map-clear-filters');
  await click('[aria-label="Close search filters"]');
  await waitFor(`document.querySelectorAll('.map-address-row').length===3`, 'Clear filters failed');
  await tab('labels');
  await click('[aria-label="Family actions"]');
  await clickText('.map-label-action-menu button', 'Hide contacts with this label');
  await tab('contacts');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===1 && document.querySelector('.map-address-row').textContent.includes('Ben Example')`,
    'Hide-label rule failed',
  );
  await click('.map-clear-filters');
  await tab('labels');
  await click('[aria-label="Family marker colour"]');
  await setValue('[aria-label="Family custom hex colour"]', '#a142f4', 'input');
  await clickText('.map-colour-menu button', 'Apply');
  assert(
    await evaluate(
      `JSON.parse(localStorage.getItem('contact-map:fixture')).colors['contactGroups/family']==='#a142f4'`,
    ),
    'Custom colour did not persist',
  );
  await screenshot('map-workspace-labels-dark');
  assert(
    await evaluate(
      `getComputedStyle(document.querySelector('.map-label-count')).backgroundColor==='rgba(0, 0, 0, 0)'`,
    ),
    'Label count still has a button-like background',
  );
  await click('[aria-label="Family actions"]');
  await screenshot('map-workspace-label-actions');
  await clickText('.map-label-action-menu button', 'Centre map on label');
  await tab('contacts');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===2 && !document.querySelector('.map-person-panel')`,
    'Centring a label did not show the whole group',
  );
  await click('.map-clear-filters');
  await tab('labels');
  await setValue('[aria-label="Map snapshot"]', '1');
  await waitFor(
    `!document.querySelector('.map-loading-chip')`,
    'Earlier map snapshot did not load',
  );
  await click('[aria-label="Family actions"]');
  await clickText('.map-label-action-menu button', 'View contacts in list');
  await waitFor(
    `!!document.querySelector('.contacts-table') && document.querySelectorAll('.contact-row').length===2 && !document.querySelector('.contact-map-page')`,
    'Label action did not open the filtered contact list',
  );
  assert(
    await evaluate(
      `document.querySelector('.contacts-table').textContent.includes('Cleo Example') && !document.querySelector('.contacts-table').textContent.includes('Ben Example')`,
    ),
    'Label list excluded an unresolved contact or included another label',
  );
  assert(
    await evaluate(
      `window.history.state.snapshot===1 && window.history.state.groups[0]==='contactGroups/family'`,
    ),
    'Label list did not preserve the map snapshot',
  );
  await clickText('.nav-item', 'Contacts on a map');
  await waitFor(
    `!!document.querySelector('.map-address-row') && !document.querySelector('.map-loading-chip')`,
    'Map did not reopen',
  );
  await setValue('[aria-label="Map snapshot"]', '3');
  await waitFor(
    `document.querySelector('[aria-label="Map snapshot"]').textContent.includes('#3') && !document.querySelector('.map-loading-chip')`,
    'Map snapshot did not reset after list check',
  );
  await clickText('.map-heading-actions button', 'Fit everyone');
  await tab('map');
  await setValue('[aria-label="Map markers"]', 'names');
  await waitFor(
    `document.querySelectorAll('.contact-map-marker.names').length===2`,
    'Name markers did not render',
  );
  assert(await evaluate(`getComputedStyle(document.querySelector('.contact-map-marker.names')).fontFamily.includes('Inter')`), 'Marker names must use the app font');
  await screenshot('map-name-markers');
  await setValue('[aria-label="Map markers"]', 'faces');
  await evaluate(`window.__mapSharedAddress=8`);
  await setValue('[aria-label="Map snapshot"]', '1');
  await clickText('.map-heading-actions button', 'Fit everyone');
  await waitFor(
    `!!document.querySelector('.contact-map-canvas .contact-map-cluster[aria-label^="8 contacts"]')`,
    'Shared addresses did not cluster',
  );
  await click('.contact-map-canvas .contact-map-cluster[aria-label^="8 contacts"]');
  await waitFor(
    `document.querySelector('#map-tab-map').getAttribute('aria-selected')==='true' && !document.querySelector('.map-group-heading') && document.querySelectorAll('.map-group-popup-name').length===6 && document.querySelector('.map-group-popup-more')?.textContent==='+2 more' && !!document.querySelector('.contact-map-cluster.is-selected')`,
    'The preview must show six named portraits and the remaining count and highlight its marker without changing the sidebar',
  );
  await waitFor(
    `[...document.querySelectorAll('.map-group-popup-avatar img')].filter(img => img.naturalWidth > 0 && img.clientWidth >= 40 && getComputedStyle(img).visibility === 'visible').length === 6`,
    'Popup portraits did not render',
  );
  await screenshot('map-workspace-group-preview');
  await click('.map-group-popup li button');
  await waitFor(
    `!document.querySelector('.map-group-popup') && !!document.querySelector('[aria-label="Close map contact"]')`,
    'Selecting a popup portrait did not open the contact',
  );
  await click('[aria-label="Close map contact"]');
  await click('.contact-map-canvas .contact-map-cluster[aria-label^="8 contacts"]');
  await clickText('.map-group-popup-view-all', 'View all 8 contacts');
  await waitFor(
    `!document.querySelector('.map-group-popup') && document.activeElement.matches('h2.map-group-heading') && document.querySelectorAll('.map-address-row').length===8 && !!document.querySelector('.contact-map-cluster.is-selected')`,
    'View all did not open and focus the full group while keeping its pin highlighted',
  );
  await clickText('.map-panel-heading button', 'Show all contacts');
  await evaluate(`window.__mapSharedAddress=false; window.__mapSamePerson=true`);
  await setValue('[aria-label="Map snapshot"]', '3');
  await waitFor(
    `!document.querySelector('.map-loading-chip') && [...document.querySelectorAll('.map-address-row strong')].filter(name=>name.textContent==='Ada Example').length===2`,
    'The single-person fixture did not load',
  );
  await clickText('.map-heading-actions button', 'Fit everyone');
  await waitFor(
    `!!document.querySelector('.contact-map-single-person .contact-map-marker.faces') && !document.querySelector('.contact-map-single-person .map-cluster-count')`,
    'Two pins for the same person must render a single marker without a badge',
  );
  await click('.contact-map-single-person');
  await waitFor(
    `!!document.querySelector('[aria-label="Close map contact"]') && !document.querySelector('.map-group-popup')`,
    'A single-person marker must open the contact directly',
  );
  await click('[aria-label="Close map contact"]');
  await evaluate(`window.__mapSamePerson=false`);
  await setValue('[aria-label="Map snapshot"]', '1');
  await waitFor(`!document.querySelector('.map-loading-chip') && !document.querySelector('.contact-map-single-person')`, 'Regular fixture did not return');
  await tab('map');
  await clickText('.map-check', 'Group nearby contacts');
  await evaluate(`window.__mapSharedAddress=false`);
  await setValue('[aria-label="Map snapshot"]', '3');
  await waitFor(
    `document.querySelectorAll('.contact-map-marker.faces').length===2`,
    'Unclustered faces did not render',
  );
  await click('#map-side-panel [aria-label="Only in the visible map area"]');
  await evaluate(
    `window.__stableMapPins=[...document.querySelectorAll('.contact-map-icon')];window.__pinAdditions=0;window.__pinObserver=new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1&&(node.matches?.('.contact-map-icon')||node.querySelector?.('.contact-map-icon')))window.__pinAdditions++});window.__pinObserver.observe(document.querySelector('.contact-map-canvas'),{childList:true,subtree:true})`,
  );
  await click('[aria-label="Zoom in"]');
  await evaluate(`new Promise(r=>setTimeout(r,700))`);
  await click('[aria-label="Zoom out"]');
  await evaluate(`new Promise(r=>setTimeout(r,700))`);
  assert(
    await evaluate(
      `window.__pinObserver.disconnect();window.__pinAdditions===0 && window.__stableMapPins.every(pin=>pin.isConnected)`,
    ),
    'Zooming with viewport filtering recreated the contact pins',
  );
  await click('#map-side-panel [aria-label="Only in the visible map area"]');
  await pickPerson('Ada Example');
  const snapshotCalls = await evaluate(
    `window.__historyCalls.filter(c=>c.cmd==='map_snapshot').length`,
  );
  await setValue('[aria-label="Pin latitude"]', '55.95', 'input');
  await setValue('[aria-label="Pin longitude"]', '-3.18', 'input');
  await clickText('.map-pin-editor button', 'Save location');
  await waitFor(
    `document.querySelector('[aria-label="Pin latitude"]')?.value==='55.95' && !!document.querySelector('.map-person-panel')`,
    'Saving closed or reset the location editor',
  );
  assert(
    (await evaluate(`window.__historyCalls.filter(c=>c.cmd==='map_snapshot').length`)) ===
      snapshotCalls,
    'Saving a location reloaded the snapshot',
  );
  await clickText('.map-detail-tabs button', 'History');
  await waitFor(
    `document.querySelectorAll('.map-history-entry').length===3`,
    'History tab did not load',
  );
  await clickText('.map-detail-tabs button', 'Location');
  assert(
    await evaluate(`document.querySelector('[aria-label="Pin latitude"]').value==='55.95'`),
    'Switching tabs lost the edited coordinates',
  );
  await screenshot('map-workspace-stable-editor');
  await pickPerson('Cleo Example');
  await tab('map');
  await setValue('[aria-label="MapTiler API key"]', 'synthetic-test-key');
  await setValue('[aria-label="Address search country"]', 'GB');
  await setValue('[aria-label="Automatic address matching"]', 'strict');
  await evaluate(`window.__mapLookupMode='review'`);
  await clickText('.map-provider-settings button', 'Use MapTiler');
  await waitFor(
    `window.__historyCalls.filter(c=>c.cmd==='map_lookup_address').length===1`,
    'Configured automatic lookup did not run',
  );
  await tab('contacts');
  await waitFor(
    `document.querySelectorAll('.map-candidate').length===1`,
    'Strict-mode candidates were not available for review',
  );
  assert(
    !(await evaluate(
      `window.__historyCalls.some(c=>c.cmd==='map_save_location'&&c.args.location?.source==='MapTiler')`,
    )),
    'Strict mode saved an ambiguous match',
  );
  await tab('map');
  await setValue('[aria-label="Automatic address matching"]', 'first');
  await waitFor(
    `window.__historyCalls.some(c=>c.cmd==='map_save_location'&&c.args.location?.source==='MapTiler')`,
    'First-result mode did not place the candidate',
  );
  await clickText('.map-geocoding-settings .map-check', 'Automatically look up missing map pins');
  await tab('contacts');
  await clickText('.map-pin-editor button', 'Remove location');
  await waitFor(`!document.querySelector('.map-saved-location')`, 'Removing a location failed');
  await tab('map');
  await setValue('[aria-label="Address search provider"]', 'geoapify');
  await setValue('[aria-label="Geoapify API key"]', 'synthetic-geocoder-key');
  await clickText('.map-geocoding-settings .map-check', 'Automatically look up missing map pins');
  await waitFor(
    `window.__historyCalls.some(c=>c.cmd==='map_save_location'&&c.args.location?.source==='Geoapify')`,
    'Geoapify automatic lookup did not save',
  );
  await tab('contacts');
  await setValue('[aria-label="Address to locate"]', '10 Corrected Street, London, GB', 'input');
  await clickText('.map-pin-editor button', 'Search with Geoapify');
  await waitFor(
    `window.__historyCalls.some(c=>c.cmd==='map_lookup_address'&&c.args.refresh===true&&c.args.address==='10 Corrected Street, London, GB')`,
    'Fresh edited-address search was not submitted',
  );
  assert(
    await evaluate(
      `window.__historyCalls.filter(c=>c.cmd==='map_lookup_address'&&c.args.endpoint.includes('geoapify')).every(c=>c.args.endpoint.includes('country=gb'))`,
    ),
    'Country filter was lost',
  );
  await waitFor(
    `document.querySelector('.map-lookup-details')?.textContent.includes('10 Corrected Street, London, GB')&&document.querySelector('.map-candidate')?.textContent.includes('Address confidence: 0.96 / 1')`,
    'Lookup evidence was not shown',
  );
  assert(
    await evaluate(
      `document.querySelector('.map-lookup-details').textContent.includes('Country filter: GB')&&document.querySelector('.map-candidate').textContent.includes('Building confidence: 0.88 / 1')`,
    ),
    'Provider accuracy details were lost',
  );
  await screenshot('map-workspace-geoapify-editor');
  await tab('map');
  await clickText('.map-geocoding-settings .map-check', 'Automatically look up missing map pins');
  const beforeRegeneration = await count();
  await clickText('.map-regeneration > button', 'Regenerate locations');
  await waitFor(
    `document.querySelector('.map-regeneration-status')?.textContent.includes('Finished')`,
    'Regeneration did not complete',
  );
  assert(
    (await count()) === beforeRegeneration + 1,
    'Default regeneration should revisit the existing provider location and preserve two manual corrections',
  );
  const latest = await evaluate(
    `window.__historyCalls.filter(c=>c.cmd==='map_lookup_address').at(-1)`,
  );
  assert(
    latest.args.refresh === true && latest.args.endpoint.includes('geoapify'),
    'Regeneration did not force fresh Geoapify lookup',
  );
  await evaluate(`document.querySelector('.map-regeneration').scrollIntoView({block:'end'})`);
  await screenshot('map-regeneration-geoapify');
  await evaluate(`window.__mapNoMatch=true`);
  const savesBeforeNoMatch = await evaluate(
    `window.__historyCalls.filter(c=>c.cmd==='map_save_location').length`,
  );
  await clickText('.map-regeneration > button', 'Regenerate locations');
  await waitFor(
    `document.querySelector('.map-regeneration-status')?.textContent.includes('1 without a replacement')`,
    'Unmatched regeneration result was not reported',
  );
  assert(
    (await evaluate(`window.__historyCalls.filter(c=>c.cmd==='map_save_location').length`)) ===
      savesBeforeNoMatch,
    'Unmatched regeneration overwrote an existing location',
  );
  await evaluate(`window.__mapNoMatch=false;window.__mapLookupDelay=100`);
  await clickText('.map-regeneration .map-check', 'Include manually corrected locations');
  const beforePause = await count();
  await clickText('.map-regeneration > button', 'Regenerate locations');
  await waitFor(
    `window.__historyCalls.filter(c=>c.cmd==='map_lookup_address').length>${beforePause}`,
    'Regeneration did not start',
  );
  await clickText('.map-regeneration-status button', 'Pause regeneration');
  await evaluate(`new Promise(resolve=>setTimeout(resolve,150))`);
  await clickText('.map-regeneration-status button', 'Resume remaining');
  await waitFor(
    `document.querySelector('.map-regeneration-status')?.textContent.includes('Finished')&&document.querySelector('.map-regeneration-status')?.textContent.includes('3 / 3')`,
    'Regeneration did not resume remaining addresses',
  );
  await evaluate(`window.__mapLookupDelay=0;window.__mapLookupFailOnce=true`);
  await clickText('.map-regeneration > button', 'Regenerate locations');
  await waitFor(
    `document.querySelector('.map-regeneration-status')?.textContent.includes('Stopped')`,
    'Provider error did not stop regeneration',
  );
  await clickText('.map-regeneration-status button', 'Resume remaining');
  await waitFor(
    `document.querySelector('.map-regeneration-status')?.textContent.includes('Finished')`,
    'Could not resume regeneration after provider error',
  );
  await setValue('[aria-label="Regeneration scope"]', 'archive');
  await clickText('.map-regeneration > button', 'Regenerate locations');
  await waitFor(
    `document.querySelector('.map-regeneration-status')?.textContent.includes('Finished')&&document.querySelector('.map-regeneration-status')?.textContent.includes('5 / 5')`,
    'Archive regeneration did not deduplicate historical addresses',
  );
  await setValue('[aria-label="Regeneration scope"]', 'snapshot');
  await clickText('.map-regeneration .map-check', 'Include manually corrected locations');
  await clickText('.map-check', 'Show distance scale');
  await waitFor(`!!document.querySelector('.leaflet-control-scale-line')`, 'Scale did not render');
  await evaluate(`document.documentElement.dataset.theme='dark'`);
  await waitFor(
    `performance.getEntriesByType('resource').some(r=>r.name.includes('/streets-v4-dark/'))`,
    'Dark map tiles were not requested',
  );
  assert(
    await evaluate(
      `document.querySelector('.map-provider-logo img').src.includes('maptiler-white')`,
    ),
    'Dark mode did not use the official transparent white logo',
  );
  await clickText('.map-credits button', '© MapTiler');
  await clickText('.map-credits button', '© OpenStreetMap contributors');
  assert(
    await evaluate(`window.__historyCalls.filter(c=>c.cmd==='open_external_url').length>=2`),
    'Credit links did not open externally',
  );
  await clickText('.map-check', 'Show MapTiler logo');
  await evaluate(`(${installGoogleMapsFixture.toString()})()`);
  await setValue('[aria-label="Map provider"]', 'google');
  await setValue('[aria-label="Google Maps API key"]', 'synthetic-google-key');
  await waitFor(
    `document.querySelector('.google-contact-map')?.dataset.googleFixture==='true'&&!document.querySelector('.google-map-error')`,
    'Google map option did not initialize',
  );
  const archiveSavesBeforeGoogle = await evaluate(
    `window.__historyCalls.filter(c=>c.cmd==='map_save_location').length`,
  );
  await setValue('[aria-label="Google Maps API key"]', 'synthetic-corrected-key');
  await waitFor(
    `document.querySelector('.google-map-error button')?.textContent.includes('Apply saved key and reload')`,
    'Changed key did not offer a working reload action',
  );
  assert(
    await evaluate(
      `JSON.parse(localStorage.getItem('contact-map:fixture')).googleKey==='synthetic-corrected-key'`,
    ),
    'Corrected key was not saved before reload',
  );
  assert(
    await evaluate(
      `!document.querySelector('.google-map-error').textContent.includes('synthetic-')`,
    ),
    'Key was exposed in reload instructions',
  );
  await setValue('[aria-label="Google Maps API key"]', 'synthetic-google-key');
  await waitFor(
    `document.querySelectorAll('.google-contact-map .contact-map-marker').length===3&&!document.querySelector('.google-map-error')`,
    'Google contact markers did not render',
  );
  // Earlier regeneration deliberately returned the same synthetic point for
  // every address. Give this capture a distinct session correction to test a move.
  await pickPerson('Ada Example');
  await tab('map');
  assert(await evaluate(`!document.querySelector('[aria-label="Map detail"]')`), 'Google Maps must not show an ineffective detail control');
  await setValue('[aria-label="Map markers"]', 'pins');
  await waitFor(`!!document.querySelector('.google-contact-map .contact-map-marker.pins.chosen')`, 'Selected Google pin did not render');
  assert(await evaluate(`(()=>{const pin=document.querySelector('.google-contact-map .pins.chosen');const check=getComputedStyle(pin,'::after');return check.transform!=='none' && check.backgroundPosition==='50% 50%';})()`), 'Selected pin check must be centered');
  await screenshot('map-selected-google-pin');
  await setValue('[aria-label="Map markers"]', 'faces');
  await tab('contacts');
  await setValue('[aria-label="Pin latitude"]', '55.9533', 'input');
  await setValue('[aria-label="Pin longitude"]', '-3.1883', 'input');
  await clickText('.map-pin-editor button', 'Save location');
  await tab('contacts');
  await clickText('.map-detail-tabs button', 'History');
  await waitFor(
    `window.__googleLines?.filter(line=>line.options.map&&line.options.icons?.length===1).length===1`,
    'The contact history did not draw its trail on Google Maps',
  );
  await clickText('.map-detail-tabs button', 'Location');
  await waitFor(
    `window.__googleLines.every(line=>!line.options.map) && !document.querySelector('.map-movement-origin')`,
    'Google trails remained after leaving the contact History tab',
  );
  await pickPerson('Cleo Example');
  await tab('map');
  await clickText('.map-check', 'Group nearby contacts');
  await waitFor(
    `!!document.querySelector('.google-contact-map .contact-map-cluster:not(.map-group-preview *)')&&!document.querySelector('.google-map-error')`,
    'Google marker clustering did not render',
  );
  await checkGroupStyles('google');
  // Exercise the actual clusterer at the map's upper zoom limit. Previously its
  // default zoom cutoff exposed coincident individual pins with no group count.
  await evaluate(`window.__googleMap.setZoom(19)`);
  await waitFor(
    `!!document.querySelector('.google-contact-map .contact-map-cluster') && !document.querySelector('.google-map-error')`,
    'Shared Google pins lost their group at maximum zoom',
  );
  await screenshot('map-google-shared-pin-max-zoom');
  await click('.google-contact-map .contact-map-cluster');
  await waitFor(
    `!document.querySelector('.map-group-heading') && document.querySelectorAll('.map-group-popup-avatar').length===2 && !!document.querySelector('.google-contact-map .contact-map-cluster.is-selected')`,
    'Maximum-zoom shared pin did not open its preview and highlight its marker',
  );
  await click('[aria-label="Close contacts popup"]');
  await waitFor(
    `!document.querySelector('.map-group-popup') && !document.querySelector('.contact-map-cluster.is-selected')`,
    'Dismissing the preview left its marker highlighted',
  );
  await click('.google-contact-map .contact-map-cluster');
  await clickText('.map-group-popup-view-all', 'View all 2 contacts');
  await evaluate(`window.__googleMap.setZoom(18)`);
  await waitFor(
    `!document.querySelector('.map-group-popup') && !!document.querySelector('.map-group-heading') && document.querySelectorAll('.map-address-row').length===2 && !!document.querySelector('.google-contact-map .contact-map-cluster.is-selected')`,
    'Google View all did not keep the group highlighted in the sidebar and on the map after zooming',
  );
  await clickText('.map-panel-heading button', 'Show all contacts');
  await tab('map');
  await evaluate(`window.__googleMap.setZoom(2)`);
  await click('.map-group-option[data-value="stacked"]');
  await waitFor(
    `!!document.querySelector('.google-contact-map .stacked-preview:not(.map-group-preview *)')`,
    'Google stacked portraits did not render',
  );
  await click('.map-group-option[data-value="combined"]');
  await waitFor(
    `!!document.querySelector('.google-contact-map .split-preview:not(.map-group-preview *)')`,
    'Google combined portraits did not render',
  );
  await clickText('.map-check', 'Group nearby contacts');
  if (await evaluate(`document.querySelector('[aria-label="Include manually corrected locations"]').getAttribute('aria-checked')==='false'`))
    await click('[aria-label="Include manually corrected locations"]');
  await clickText('.map-regeneration > button', 'Regenerate locations');
  await waitFor(
    `document.querySelector('.map-regeneration-status')?.textContent.includes('Finished')`,
    'Google regeneration did not finish',
  );
  assert(
    (await evaluate(`window.__googleGeocodes.length`)) === 3,
    'Google regeneration did not resolve all provider-based addresses',
  );
  assert(
    (await evaluate(`window.__historyCalls.filter(c=>c.cmd==='map_save_location').length`)) ===
      archiveSavesBeforeGoogle,
    'Google coordinates were sent to permanent archive storage',
  );
  assert(
    !(await evaluate(
      `localStorage.getItem('contact-map:fixture').includes('Synthetic Google address')`,
    )),
    'Google results leaked into persisted preferences',
  );
  await pickPerson('Cleo Example');
  await waitFor(
    `document.querySelector('.map-saved-location')?.textContent.includes('Synthetic Google address')`,
    'Google result was not shown in the location editor',
  );
  await setValue('[aria-label="Pin latitude"]', '53.111', 'input');
  await clickText('.map-pin-editor button', 'Save location');
  assert(
    (await evaluate(`window.__historyCalls.filter(c=>c.cmd==='map_save_location').length`)) ===
      archiveSavesBeforeGoogle,
    'Google coordinate correction was written to the permanent archive',
  );
  const googleLookupsBeforeReopening = await evaluate('window.__googleGeocodes.length');
  await clickText('.nav-item', 'Contacts');
  await waitFor('!document.querySelector(".contact-map-page")', 'Map did not close');
  await clickText('.nav-item', 'Contacts on a map');
  await waitFor(
    '!!document.querySelector(".map-address-row") && !document.querySelector(".map-loading-chip")',
    'Google map did not reopen',
  );
  await setValue('[aria-label="Map snapshot"]', '3');
  await waitFor(
    'document.querySelector(\'[aria-label="Map snapshot"]\').textContent.includes("#3") && !document.querySelector(".map-loading-chip")',
    'Latest map snapshot did not load after reopening',
  );
  await tab('contacts');
  await pickPerson('Cleo Example');
  await waitFor(
    'document.querySelector(\'[aria-label="Pin latitude"]\')?.value==="53.111"',
    'The Google correction was not restored from the local cache',
  );
  assert(
    (await evaluate('window.__googleGeocodes.length')) === googleLookupsBeforeReopening,
    'Reopening the map re-geocoded cached Google pins',
  );
  await tab('map');
  await setValue('[aria-label="Map provider"]', 'maptiler');
  await tab('contacts');
  await waitFor(
    `!document.querySelector('.map-saved-location')?.textContent.includes('Synthetic Google address')&&document.querySelector('[aria-label="Pin latitude"]')?.value!=='53.111'`,
    'Switching providers did not restore archive locations and clear Google editor values',
  );
  await click('[aria-label="Close map contact"]');
  await tab('map');
  await setValue('[aria-label="Address search provider"]', 'geoapify');
  assert(
    !(await evaluate(`!!document.querySelector('.map-provider-logo')`)),
    'Paid-plan branding option failed',
  );
  await clickText('.map-check', 'Show MapTiler logo');
  await clickText('.map-heading-actions button', 'Street map on');
  if (await evaluate(`document.querySelector('[aria-label="Group nearby contacts"]').getAttribute('aria-checked')==='false'`))
    await clickText('.map-check', 'Group nearby contacts');
  await evaluate(`window.__mapDense=true`);
  await setValue('[aria-label="Map snapshot"]', '1');
  await waitFor(
    `window.__historyCalls.filter(c=>c.cmd==='map_snapshot'&&c.args.sequence===1).length>=2 && !document.querySelector('.map-loading-chip')`,
    'Dense fixture did not load',
  );
  await tab('labels');
  await waitFor(
    `document.querySelectorAll('.map-label-option').length===52`,
    'Large label set did not load',
  );
  await click('.map-search-options-trigger');
  assert(
    await evaluate(`Array.from(document.querySelectorAll('.map-filter-categories button'), button => button.textContent.trim()).join(',')==='Text,Contacts'`),
    'Search filters must leave label selection in the Labels panel',
  );
  await setValue('[aria-label="Search map labels"]', 'Community 40', 'input');
  await waitFor(
    `document.querySelectorAll('.map-label-option').length===1 && document.querySelector('.map-label-option').textContent.includes('Community 40')`,
    'Labels panel search did not find a later label',
  );
  await setValue('[aria-label="Search map labels"]', '', 'input');
  await waitFor(
    `document.querySelectorAll('.map-label-option').length===52`,
    'Clearing label search did not restore all labels',
  );
  await click('[aria-label="Close search filters"]');
  assert(
    await evaluate(
      `new Set([...document.querySelectorAll('.map-label-option .map-colour-trigger .map-colour-dot')].map(dot=>dot.style.getPropertyValue('--label-color'))).size===52`,
    ),
    'Large label set contains duplicate assigned colours',
  );
  await screenshot('map-workspace-many-labels-dark');
  await clickText('.map-heading-actions button', 'Fit everyone');
  await waitFor(
    `[...document.querySelectorAll('.map-cluster-count:not(.map-group-preview *)')].some(node=>Number(node.textContent)>=50)`,
    'Dense shared addresses did not form a bounded group',
  );
  assert(
    await evaluate(
      `(()=>{const p=document.querySelector('.split-preview:not(.map-group-preview *) .map-cluster-portraits:not(.map-group-preview *)[data-count="4"]');if(!p)return false;const faces=[...p.children].map(f=>f.getBoundingClientRect());return faces.length===4&&faces[0].top===faces[1].top&&faces[2].top>faces[0].top&&faces[0].left===faces[2].left;})()`,
    ),
    'Combined group portraits did not form four quarters',
  );
  await screenshot('map-workspace-combined-quarters');
  await tab('map');
  await checkGroupStyles('leaflet');
  await click('.map-group-option[data-value="stacked"]');
  await waitFor(
    `!!document.querySelector('.stacked-preview:not(.map-group-preview *)')`,
    'Stacked group setting did not apply',
  );
  assert(
    await evaluate(
      `JSON.parse(localStorage.getItem('contact-map:fixture')).groupStyle==='stacked'`,
    ),
    'Group style was not saved',
  );
  assert(
    await evaluate(
      `(()=>{const cluster=[...document.querySelectorAll('.map-cluster-count:not(.map-group-preview *)')].find(node=>Number(node.textContent)>=50).closest('.contact-map-cluster:not(.map-group-preview *)');const box=cluster.getBoundingClientRect();return cluster.querySelectorAll('.map-cluster-face:not(.map-group-preview *)').length<=3&&[...cluster.querySelectorAll('.map-cluster-face:not(.map-group-preview *)')].every(face=>{const rect=face.getBoundingClientRect();return rect.left>=box.left&&rect.right<=box.right&&rect.top>=box.top&&rect.bottom<=box.bottom;});})()`,
    ),
    'Stacked face previews overflow their group',
  );
  await evaluate(
    `[...document.querySelectorAll('.map-cluster-count:not(.map-group-preview *)')].find(node=>Number(node.textContent)>=50).closest('.contact-map-cluster:not(.map-group-preview *)').click()`,
  );
  await tab('contacts');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length>=50`,
    'Dense nearby contacts disappeared from the contact list',
  );
  assert(
    !(await evaluate(`!!document.querySelector('.map-group-heading')`)),
    'Nearby contacts with different addresses opened the shared-address sidebar',
  );
  await screenshot('map-workspace-dense-group');
  await tab('map');
  await click('.map-group-option[data-value="combined"]');
  await tab('contacts');
  await tab('labels');
  await evaluate(`document.documentElement.dataset.theme='light'`);
  await screenshot('map-workspace-many-labels-light');
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1100,
    height: 740,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await screenshot('map-workspace-native-size');
  await tab('map');
  await screenshot('map-appearance-light-native');
  assert(
    !(await evaluate(`document.documentElement.scrollWidth>innerWidth+1`)),
    'Native-size workspace overflows',
  );
  await evaluate(`document.documentElement.dataset.theme='dark'`);
  await tab('contacts');
  return {
    tabbedWorkspace: true,
    regeneration: true,
    regenerationPauseResume: true,
    archiveRegeneration: true,
    googleMapOption: true,
    googleSessionIsolation: true,
    stableLocationEditor: true,
    noSnapshotReloadOnSave: true,
    geoapifyProvider: true,
    editableAddressSearch: true,
    countryFilter: true,
    distinctLabels: 52,
    stackedClusterPreviews: true,
    combinedQuarterPreviews: true,
    clusterContactList: true,
    firstResultPlacement: true,
    strictReview: true,
    themedTileRequests: true,
    externalCredits: true,
    lookups: await count(),
  };
}
