import { installGoogleMapsFixture } from './google-maps-fixture';

// Uses the history smoke harness with synthetic addresses and blocked external requests.
export async function runPlacementChecks(io: Record<string, (...args: any[]) => Promise<any>>) {
  const { click, clickText, setValue, evaluate, waitFor, screenshot, call } = io;
  const assert = (value: unknown, message: string) => {
    if (!value) throw Error(message);
  };
  const saves = () =>
    evaluate(`window.__historyCalls.filter(c=>c.cmd==='map_save_location').length`);
  await clickText('.nav-item', 'Contacts on a map');
  await waitFor(
    `document.querySelectorAll('.map-address-row').length===3 && !document.querySelector('.map-loading-chip')`,
    'Map did not load',
  );
  await clickText('.map-address-row strong', 'Ada Example');
  const original = await evaluate(`document.querySelector('[aria-label="Pin latitude"]').value`);
  const before = await saves();
  await clickText('.map-pin-editor button', 'Place pin on map');
  await waitFor(`!!document.querySelector('.map-placement-panel')`, 'Placement mode did not open');
  assert(
    await evaluate(`document.querySelector('.map-placement-actions .map-save-location').disabled`),
    'Confirmation enabled without a selection',
  );
  await screenshot('placement-start');
  async function point(x: number, y: number) {
    const position = await evaluate(
      `(()=>{const r=document.querySelector('.contact-map-canvas').getBoundingClientRect();return {x:r.x+r.width*${x},y:r.y+r.height*${y}}})()`,
    );
    await call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...position,
      button: 'left',
      clickCount: 1,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      ...position,
      button: 'left',
      clickCount: 1,
    });
  }
  await point(0.7, 0.35);
  await waitFor(`!!document.querySelector('.map-draft-icon')`, 'Preview pin missing');
  const first = await evaluate(
    `document.querySelector('.map-placement-status strong').textContent`,
  );
  await point(0.8, 0.4);
  await waitFor(
    `document.querySelector('.map-placement-status strong').textContent!==${JSON.stringify(first)}`,
    'Second click did not move the preview',
  );
  assert((await saves()) === before, 'Preview persisted without confirmation');
  assert(
    await evaluate(
      `document.querySelector('[aria-label="Pin latitude"]').value===${JSON.stringify(original)}`,
    ),
    'Preview changed saved coordinates',
  );
  await screenshot('placement-confirm-dark');
  await clickText('.map-placement-actions button', 'Cancel');
  await waitFor(
    `!document.querySelector('.map-placement-panel') && !document.querySelector('.map-draft-icon')`,
    'Cancel left placement UI behind',
  );
  assert((await saves()) === before, 'Cancel saved a location');
  await clickText('.map-pin-editor button', 'Place pin on map');
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await waitFor(`!document.querySelector('.map-placement-panel')`, 'Escape did not cancel');
  assert(
    await evaluate(`document.activeElement.textContent.includes('Place pin on map')`),
    'Cancel did not restore keyboard focus',
  );
  await clickText('.map-pin-editor button', 'Place pin on map');
  await point(0.75, 0.35);
  await evaluate(`window.__placementSaveFail=true`);
  await clickText('.map-placement-actions button', 'Use this location');
  await waitFor(
    `!!document.querySelector('.map-placement-panel .map-error') && !!document.querySelector('.map-draft-icon') && !document.querySelector('.map-placement-actions .map-save-location').disabled`,
    'Save failure lost the draft or blocked retry',
  );
  await evaluate(`window.__placementSaveFail=false`);
  await clickText('.map-placement-actions button', 'Use this location');
  await waitFor(
    `!!document.querySelector('.map-placement-saved') && !document.querySelector('.map-draft-icon')`,
    'Confirmation did not complete',
  );
  assert((await saves()) === before + 2, 'Confirmation retry did not save exactly once');
  await evaluate(`document.documentElement.dataset.theme='light'`);
  await clickText('.map-pin-editor button', 'Place pin on map');
  await point(0.7, 0.3);
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1000,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await screenshot('placement-confirm-light-narrow');
  assert(
    await evaluate(
      `(()=>{const p=document.querySelector('.map-placement-panel').getBoundingClientRect();const s=document.querySelector('.contact-map-stage').getBoundingClientRect();return p.left>=s.left && p.right<=s.right && p.bottom<=s.bottom})()`,
    ),
    'Placement panel overflows map',
  );
  await clickText('.map-placement-actions button', 'Cancel');
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await click('#map-tab-map');
  await evaluate(
    `(${installGoogleMapsFixture.toString()})(); {const Base=google.maps.Map;google.maps.Map=class extends Base {constructor(...args){super(...args);window.__placementMap=this}}}`,
  );
  await setValue('[aria-label="Map provider"]', 'google');
  await setValue('[aria-label="Google Maps API key"]', 'synthetic-google-key');
  // The fixture SDK supplies the map without enabling real network access.
  await evaluate(
    `document.querySelector('.map-heading-actions button[aria-pressed="false"]')?.click()`,
  );
  await waitFor(`!!window.__placementMap`, 'Google fixture did not initialize');
  await click('#map-tab-contacts');
  await clickText('.map-pin-editor button', 'Place pin on map');
  await evaluate(
    `google.maps.event.trigger(window.__placementMap,'click',{latLng:new google.maps.LatLng(51.501,-0.142)})`,
  );
  await waitFor(
    `!!document.querySelector('.google-contact-map .map-draft-pin')`,
    'Google preview missing',
  );
  await screenshot('placement-google');
  await clickText('.map-placement-actions button', 'Use this location');
  await waitFor(
    `document.querySelector('.map-placement-saved')?.textContent.includes('session')`,
    'Google session confirmation missing',
  );
  assert((await saves()) === before + 2, 'Google session location was persisted to archive');
  return {
    lookups: 0,
    preview: true,
    reposition: true,
    cancel: true,
    escape: true,
    confirm: true,
    googleSession: true,
  };
}
