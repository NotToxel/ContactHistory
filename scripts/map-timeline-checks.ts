import { installGoogleMapsFixture } from './google-maps-fixture';

export async function runTimelineChecks(io: Record<string, (...args: any[]) => Promise<any>>) {
  const { click, clickText, setValue, evaluate, waitFor, screenshot, call } = io;
  const assert = (value: unknown, message: string) => {
    if (!value) throw Error(message);
  };
  await clickText('.nav-item', 'Contacts on a map');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===3 && !document.querySelector('.map-loading-chip')`,
    'Map did not load',
  );
  // Delay loads to verify that loading never empties the existing map.
  await evaluate(
    `(()=>{const invoke=window.__TAURI_INTERNALS__.invoke;window.__TAURI_INTERNALS__.invoke=async(cmd,args)=>{if(cmd==='map_snapshot'){await new Promise(r=>setTimeout(r,300));if(window.__timelineFail)throw Error('Synthetic load failure');const rows=await invoke(cmd,args);return window.__timelineNoMoves?rows.map(r=>r.resource_name==='people/0'?{...r,address:'Same address',address_key:'same'}:r):rows;}return invoke(cmd,args)}})()`,
  );
  const step = async (name: string) => {
    await click(`[aria-label="${name} map snapshot"]`);
    await waitFor(`!!document.querySelector('.map-loading-chip')`, 'Snapshot load did not start');
    await waitFor(`!document.querySelector('.map-loading-chip')`, 'Snapshot did not finish');
  };
  await step('Previous');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===1`,
    'Unchanged contacts leaked into movement view',
  );
  const mapBounds = () =>
    evaluate(`JSON.stringify(document.querySelector('.contact-map-stage').getBoundingClientRect())`);
  const toggleChanges = () => click('[aria-controls="map-changes-drawer"]');
  const closedBounds = await mapBounds();
  await toggleChanges();
  assert((await mapBounds()) === closedBounds, 'Opening Location changes resized or moved the map');
  assert(
    await evaluate(
      `document.querySelector('.map-change-row').textContent.includes('Ada Example') && document.querySelector('.map-changes-summary').textContent.replace(/\\s+/g,' ').includes('1 person')`,
    ),
    'Movement overview is incorrect',
  );
  await screenshot('timeline-moves-dark');
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });
  await click('.map-search-options-trigger');
  await click('.map-change-row');
  await waitFor(
    `document.querySelector('#map-changes-drawer').hidden && document.querySelector('.map-search-options').hidden && !!document.querySelector('.map-move-replay-dot') && !!document.querySelector('.map-person-panel')`,
    'Selecting a move did not open the contact and start the trail animation',
  );
  const firstPath = await evaluate(
    `document.querySelector('.map-move-replay-route').getAttribute('d')`,
  );
  await waitFor(
    `!document.querySelector('.map-move-replay-dot') && document.querySelector('.map-move-replay-route.is-complete')?.getAttribute('d')!==${JSON.stringify(firstPath)} && !!document.querySelector('.map-move-replay-route.is-complete')`,
    'The movement trail did not reach its destination',
  );
  await screenshot('timeline-replayed-move');
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await toggleChanges();
  await click('.map-change-row');
  await waitFor(
    `!!document.querySelector('.map-move-replay-route.is-complete') && !document.querySelector('.map-move-replay-dot')`,
    'Reduced-motion replay did not show the completed trail directly',
  );
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1050, height: 600, deviceScaleFactor: 1, mobile: false,
  });
  await evaluate(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
  const compactBounds = await mapBounds();
  await evaluate(`document.querySelector('[aria-controls="map-changes-drawer"]').click()`);
  await evaluate(`document.querySelector('.map-search-options-trigger').click()`);
  await clickText('.map-filter-categories button', 'Contacts');
  const expandedBounds = await mapBounds();
  assert(
    expandedBounds === compactBounds,
    `Expanding both panels moved the compact map: ${compactBounds} → ${expandedBounds}`,
  );
  assert(
    await evaluate(`(()=>{const panel=document.querySelector('.map-person-panel');const tray=document.querySelector('.map-changes-drawer').getBoundingClientRect();const filters=document.querySelector('.map-search-options').getBoundingClientRect();panel.scrollTop=panel.scrollHeight;const bounds=panel.getBoundingClientRect();const save=panel.querySelector('.map-save-location').getBoundingClientRect();return panel.scrollTop>0&&save.bottom<=bounds.bottom&&tray.left>=bounds.right&&filters.left>=bounds.right&&tray.top>=filters.bottom;})()`),
    'Expanded controls obscured the details or made the location editor unreachable',
  );
  await screenshot('timeline-compact-expanded');
  await clickText('.map-detail-tabs button', 'History');
  await waitFor(`!!document.querySelector('.map-history-list')`, 'History could not open');
  await clickText('.map-detail-tabs button', 'Notes');
  await waitFor(`document.querySelector('.map-detail-tabs button[aria-pressed="true"]').textContent.trim()==='Notes'`, 'Notes could not open');
  await clickText('.map-detail-tabs button', 'Location');
  await click('[aria-label="Close search filters"]');
  await click('[aria-label="Close map contact"]');
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false,
  });
  await clickText('.map-changes button', 'Browse all contacts');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===3`,
    'All-contact browsing did not return',
  );
  await evaluate(
    `window.__steadyMarker=[...document.querySelectorAll('.contact-map-marker')].find(e=>e.textContent==='BE')`,
  );
  await click('[aria-label="Next map snapshot"]');
  assert(
    await evaluate(`!!document.querySelector('.contact-map-marker')`),
    'Loading cleared all map markers',
  );
  await waitFor(`!document.querySelector('.map-loading-chip')`, 'Next capture did not load');
  // Playback shows moves only and ends at the latest capture.
  await click('[aria-label="Play snapshot history"]');
  await waitFor(
    `!!document.querySelector('[aria-label="Pause snapshot playback"]')`,
    'Playback did not start',
  );
  await waitFor(
    `!!document.querySelector('[aria-label="Play snapshot history"]') && !document.querySelector('.map-loading-chip')`,
    'Playback did not stop at the latest capture',
  );
  assert(
    await evaluate(`document.querySelectorAll('.map-address-row').length===1`),
    'Playback revealed unchanged contacts',
  );
  await evaluate(`window.__timelineNoMoves=true`);
  await step('Previous');
  assert(
    await evaluate(
      `document.querySelector('.map-changes-empty')?.textContent.includes('No address moves') && document.querySelectorAll('.map-change-row').length===0`,
    ),
    'No-move capture is misleading',
  );
  await screenshot('timeline-no-moves');
  await evaluate(`window.__timelineNoMoves=false;window.__timelineFail=true`);
  await step('Next');
  assert(
    await evaluate(
      `document.querySelector('.map-changes-summary').textContent.includes('unavailable')`,
    ),
    'Failed capture was presented as no moves',
  );
  await evaluate(`window.__timelineFail=false`);
  await step('Previous');
  await click('#map-tab-map');
  await evaluate(`(${installGoogleMapsFixture.toString()})()`);
  await setValue('[aria-label="Map provider"]', 'google');
  await setValue('[aria-label="Google Maps API key"]', 'synthetic-google-key');
  if (
    await evaluate(
      `document.querySelector('.map-heading-actions button[aria-pressed]').getAttribute('aria-pressed')==='false'`,
    )
  )
    await clickText('.map-heading-actions button', 'Offline outline');
  await waitFor(
    `!!document.querySelector('.google-contact-map .contact-map-marker')`,
    'Google movement marker did not render',
  );
  await step('Next');
  assert(
    await evaluate(
      `document.querySelectorAll('.google-contact-map .contact-map-marker').length===1 && !document.querySelector('.google-map-error')`,
    ),
    'Google timeline did not show moves only',
  );
  await screenshot('timeline-google');
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });
  await click('.map-change-row');
  await waitFor(
    `!!document.querySelector('.google-contact-map .map-move-replay-dot')`,
    'Google Maps did not start replaying the move',
  );
  await waitFor(
    `!document.querySelector('.google-contact-map .map-move-replay-dot') && window.__googleLines.some(line=>line.options.map&&line.options.strokeWeight===4&&line.options.path.length===2&&line.options.path[0].lat!==line.options.path[1].lat)`,
    'Google Maps did not render the selected move',
  );
  await toggleChanges();
  await evaluate(`document.documentElement.dataset.theme='light'`);
  await call('Emulation.setDeviceMetricsOverride', {
    width: 980,
    height: 850,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await screenshot('timeline-light-narrow');
  assert(
    await evaluate(
      `document.documentElement.scrollWidth<=innerWidth+1 && document.querySelector('.map-changes').getBoundingClientRect().bottom<=innerHeight`,
    ),
    'Timeline overflows the desktop window',
  );
  return { movesOnly: true, playback: true, emptyAndErrorStates: true, bothProviders: true };
}
