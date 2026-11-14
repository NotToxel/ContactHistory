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
  assert(
    await evaluate(
      `document.querySelector('.map-change-row').textContent.includes('Ada Example') && document.querySelector('.map-changes-summary').textContent.replace(/\\s+/g,' ').includes('1 person')`,
    ),
    'Movement overview is incorrect',
  );
  await screenshot('timeline-moves-dark');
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
