import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBrowserExecutable } from './browser-executable';
import { cleanBrowserProfile, guardBrowserTest } from './browser-test-lifecycle.mjs';
import { runMapChecks } from './map-workspace-checks';
import { runPlacementChecks } from './map-placement-checks';

// Run after bun run build: bun run scripts/history-features-smoke.ts
// Production frontend, mocked IPC, synthetic contacts, isolated browser profile.
// Does not launch the native executable or open any real contact archive.
const browser = findBrowserExecutable();
if (!existsSync('dist/index.html')) throw Error('Run bun run build first');
const output = join(process.cwd(), '.smoke/history-features');
mkdirSync(output, { recursive: true });
await guardBrowserTest();
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const pathname = new URL(request.url).pathname;
    const file = Bun.file(join(process.cwd(), 'dist', pathname === '/' ? 'index.html' : pathname));
    return (await file.exists()) ? new Response(file) : new Response('', { status: 404 });
  },
});
const origin = `http://localhost:${server.port}`;
const profile = mkdtempSync(join(tmpdir(), 'contact-history-features-'));
const proc = spawn(
  browser,
  [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--window-size=1440,1100',
    'about:blank',
  ],
  { windowsHide: true, stdio: 'ignore' },
);
let ws: WebSocket | undefined;
let nextId = 0;
const pending = new Map<number, { resolve: (result: any) => void; reject: (error: any) => void }>();
const requests: string[] = [];
const exceptions: unknown[] = [];
const results: Record<string, unknown> = {};
function call(method: string, params: Record<string, unknown> = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(Error(`Timed out: ${method}`));
    }, 20_000);
    pending.set(id, {
      resolve: (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timeout);
        reject(error);
      },
    });
    ws!.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression: string): Promise<any> {
  const result = await call('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function waitFor(expression: string, description: string) {
  for (let i = 0; i < 100; i++) {
    if (await evaluate(expression)) return;
    await Bun.sleep(100);
  }
  throw Error(`${description}\n${await evaluate('document.body.innerText.slice(0,4000)')}`);
}
async function screenshot(name: string) {
  await evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
  const shot = await call('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  writeFileSync(join(output, name + '.png'), Buffer.from(shot.data, 'base64'));
}
async function click(selector: string) {
  await evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing '+${JSON.stringify(selector)});e.scrollIntoView({block:'center'});e.click();})()`,
  );
}
async function clickText(selector: string, text: string) {
  await evaluate(
    `(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>{if(e.querySelector('.nav-label')?.textContent.trim()===${JSON.stringify(text)})return true;const copy=e.cloneNode(true);copy.querySelectorAll('.material-symbols-outlined').forEach(n=>n.remove());return copy.textContent.replace(/\\s+/g,' ').trim()===${JSON.stringify(text)}});if(!e)throw Error('Missing '+${JSON.stringify(text)});e.click();})()`,
  );
}
async function setValue(selector: string, value: string, event = 'change') {
  await evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing '+${JSON.stringify(selector)});if(e.getAttribute('role')==='combobox'){e.click();const menu=document.getElementById(e.getAttribute('aria-controls'));const option=[...menu.querySelectorAll('[role="option"]')].find(o=>o.dataset.value===${JSON.stringify(value)});if(!option)throw Error('Missing option '+${JSON.stringify(value)});option.click();}else{e.value=${JSON.stringify(value)};e.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));}})()`,
  );
}

function installFixtures() {
  const w = window as any;
  localStorage.clear();
  history.replaceState(null, '');
  const portrait = (fill: string, letter: string) =>
    'data:image/svg+xml;base64,' +
    btoa(
      `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="${fill}"/><circle cx="256" cy="190" r="91" fill="#f5d9c1"/><path d="M95 512v-75a161 161 0 01322 0v75" fill="#35556c"/><text x="256" y="478" text-anchor="middle" font-family="sans-serif" font-size="36" fill="white">${letter} - synthetic fixture</text></svg>`,
    );
  const photos = [portrait('#b6d9e9', 'A'), portrait('#ecd8b6', 'A'), portrait('#c7ddc0', 'A')];
  const dates = ['2024-02-12T12:00:00Z', '2025-07-16T12:00:00Z', '2026-11-10T12:00:00Z'];
  const captures = dates.map((date, i) => ({
    sequence: i + 1,
    started_at: date,
    committed_at: date,
    contact_count: 3,
    group_count: 2,
    media_complete: true,
  }));
  const groups = [
    { resource_name: 'contactGroups/family', name: 'Family', member_count: 2 },
    { resource_name: 'contactGroups/work', name: 'Work', member_count: 1 },
  ];
  const addresses = [
    '12 Example Street, London, United Kingdom',
    '23 Example Road, York, United Kingdom',
    '34 Example Lane, Edinburgh, United Kingdom',
  ];
  const payload = (sequence: number, index = 0): Record<string, unknown> => ({
    resourceName: 'people/' + index,
    names: [
      {
        displayName: ['Ada Example', 'Ben Example', 'Cleo Example'][index],
        givenName: ['Ada', 'Ben', 'Cleo'][index],
        familyName: 'Example',
      },
    ],
    emailAddresses: [
      {
        value:
          sequence === 1
            ? 'ada-old@example.test'
            : ['ada@example.test', 'ben@example.test', 'cleo@example.test'][index],
        type: 'home',
      },
      { value: 'studio@example.test', type: 'work' },
    ],
    phoneNumbers: [{ value: sequence === 1 ? '+442079460111' : '+441314960222', type: 'mobile' }],
    addresses: [
      {
        formattedValue:
          index === 0
            ? addresses[sequence - 1]
            : index === 1
              ? '45 Example Place, London, United Kingdom'
              : 'Unresolved example address',
        type: index === 1 ? 'work' : 'home',
      },
    ],
    biographies: [{ value: 'Synthetic test contact. No real personal data.' }],
    organizations: [{ name: 'Example Studio', title: 'Designer' }],
    memberships: [
      {
        contactGroupMembership: {
          contactGroupResourceName: index === 1 ? 'contactGroups/work' : 'contactGroups/family',
        },
      },
    ],
    photos: [
      {
        url: `https://fixture.example.test/contacts/${sequence}.png`,
        default: false,
        metadata: { source: { type: 'CONTACT' } },
      },
    ],
  });
  const contact = (sequence: number, index = 0) => ({
    resource_name: 'people/' + index,
    display_name: ['Ada Example', 'Ben Example', 'Cleo Example'][index],
    payload: payload(sequence, index),
    version: sequence,
  });
  const points = [
    [51.5074, -0.1278],
    [53.959, -1.0815],
    [55.9533, -3.1883],
  ];
  const saved: Record<string, any> = {};
  const mapRows = (sequence: number) =>
    [0, 1, 2].map((index) => ({
      resource_name: 'people/' + index,
      display_name: contact(sequence, index).display_name,
      address:
        index === 0
          ? addresses[sequence - 1]
          : index === 1
            ? '45 Example Place, London, United Kingdom'
            : 'Unresolved example address',
      address_key: index === 0 ? `ada-${sequence}` : `address-${index}`,
      address_type: index === 1 ? 'work' : 'home',
      groups: [index === 1 ? 'contactGroups/work' : 'contactGroups/family'],
      notes: 'Synthetic fixture',
      avatar: photos[index],
      location:
        index === 2
          ? (saved['Unresolved example address'] ?? null)
          : {
              latitude: index === 0 ? points[sequence - 1][0] : 51.5074,
              longitude: index === 0 ? points[sequence - 1][1] : -0.1278,
              label: 'Fixture location',
              source: 'manual',
            },
    }));
  w.__historyCalls = [];
  w.__historyErrors = [];
  w.__photoFixtureMode = 'all';
  w.__captureFailureDelay = 0;
  w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  w.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    invoke: async (cmd: string, args: any = {}) => {
      w.__historyCalls.push({ cmd, args });
      switch (cmd) {
        case 'list_accounts':
          return [{ id: 'fixture', subject: 'fixture', email: 'fixtures@example.test' }];
        case 'account_profile':
          return { email: 'fixtures@example.test', name: 'Synthetic history demo', picture: null };
        case 'list_captures':
          return [...captures].reverse();
        case 'list_contacts':
          return [0, 1, 2].map((index) => contact(args.sequence ?? 3, index));
        case 'list_groups':
          return w.__mapDense
            ? [
                ...groups,
                ...Array.from({ length: 50 }, (_, index) => ({
                  resource_name: 'contactGroups/dense-' + index,
                  name:
                    'Community ' + String(index + 1).padStart(2, '0') + ' — a longer group name',
                  member_count: 1,
                })),
              ]
            : groups;
        case 'list_avatars':
          return Object.fromEntries(
            [0, 1, 2].map((index) => [
              `people/${index}`,
              photos[(args.sequence ?? 3) - 1],
            ]),
          );
        case 'capture_now':
          await new Promise((resolve) => setTimeout(resolve, w.__captureFailureDelay));
          throw Error('Could not reach Google Contacts. Check your internet connection and try Capture now again.');
        case 'list_changes':
        case 'list_all_changes':
        case 'compare_snapshots':
          return [];
        case 'account_health':
          return {
            connected: true,
            last_capture: dates[2],
            last_change_captured: dates[2],
            last_successful_check: '2026-11-11T10:00:00Z',
          };
        case 'due_status':
          return { due: false, next_due_at: null };
        case 'get_schedule_config':
          return {
            enabled: false,
            interval_days: 7,
            time_of_day: '09:00',
            run_at_logon: false,
            run_daily: false,
          };
        case 'win_is_maximized':
          return false;
        case 'contact_history':
          return [3, 2, 1].map((sequence) => ({
            sequence,
            committed_at: dates[sequence - 1],
            version: sequence,
            before: sequence === 1 ? null : payload(sequence - 1),
            after: payload(sequence),
          }));
        case 'contact_snapshots':
          return captures.map((capture) => ({
            sequence: capture.sequence,
            committed_at: capture.committed_at,
            version: capture.sequence,
          }));
        case 'contact_at_snapshot':
          return contact(args.sequence);
        case 'contact_media':
          return [
            {
              source_url: `https://fixture.example.test/contacts/${args.sequence}.png`,
              status: 'available',
              data_url: photos[args.sequence - 1],
              retrieved_at: dates[args.sequence - 1],
            },
          ];
        case 'contact_photo_history':
          return captures.map((capture, i) => ({
            id: `photo-${i}`,
            first_sequence: i + 1,
            last_sequence: i + 1,
            first_seen: capture.committed_at,
            last_seen: capture.committed_at,
            observations: 1,
            source_url: `https://fixture.example.test/contacts/${i + 1}.png`,
            source_kind: 'contact',
            status: w.__photoFixtureMode === 'gap' && i === 1 ? 'generated' : 'available',
            sha256: String(i).repeat(64),
            thumbnail_data_url: w.__photoFixtureMode === 'gap' && i === 1 ? null : photos[i],
          }));
        case 'map_snapshots':
          return captures;
        case 'map_regeneration_addresses':
          return [...new Map(captures.flatMap((capture)=>mapRows(capture.sequence)).map((row)=>[row.address_key,{...row,avatar:null}])).values()];
        case 'map_snapshot':
          if (w.__mapSamePerson) {
            const rows = mapRows(args.sequence);
            return [...rows, { ...rows[0], address_type: 'work' }];
          }
          if (w.__mapSharedAddress) {
            const rows = mapRows(args.sequence);
            rows[1] = { ...rows[1], address: rows[0].address, address_key: rows[0].address_key, location: rows[0].location };
            for (let index = 2; index < w.__mapSharedAddress; index++) {
              rows.push({
                ...rows[0],
                resource_name: 'people/shared-address-' + index,
                display_name: 'Example Contact ' + (index + 1),
              });
            }
            return rows;
          }
          return w.__mapDense
            ? [
                ...mapRows(args.sequence),
                ...Array.from({ length: 50 }, (_, index) => ({
                  resource_name: 'people/dense-' + index,
                  display_name: 'Example Person ' + index,
                  address: index + 1 + ' Shared Place, London',
                  address_key: 'dense-' + index,
                  address_type: 'home',
                  groups: ['contactGroups/dense-' + index],
                  notes: 'Synthetic fixture',
                  avatar: photos[index % 3],
                  location: {
                    latitude: 51.5074 + (index % 3) * 0.0001,
                    longitude: -0.1278 + (index % 2) * 0.0001,
                    label: 'Shared London address',
                    source: 'manual',
                  },
                })),
              ]
            : mapRows(args.sequence);
        case 'map_address_history':
          return captures.map((capture) => ({
            sequence: capture.sequence,
            committed_at: capture.committed_at,
            addresses: mapRows(capture.sequence).filter(
              (row) => row.resource_name === args.resourceName,
            ),
          }));
        case 'map_save_location':
          if (w.__placementSaveFail) throw Error('Synthetic save failure');
          saved[args.address] = args.location;
          return null;
        case 'map_lookup_address':
          if (!w.__mapLookupMode) throw Error('Geocoding requires explicit setup');
          if (w.__mapLookupDelay)
            await new Promise((resolve) => setTimeout(resolve, w.__mapLookupDelay));
          if (w.__mapLookupFailOnce) {
            w.__mapLookupFailOnce = false;
            throw Error('Synthetic provider quota error');
          }
          if (w.__mapNoMatch) return [];
          return [
            {
              latitude: 50.7192,
              longitude: -1.8808,
              label: 'Synthetic address match',
              source: args.endpoint.includes('geoapify') ? 'Geoapify' : 'MapTiler',
              automatic: w.__mapLookupMode === 'automatic',
              result_type: 'building',
              confidence: 0.96,
              building_confidence: 0.88,
              match_type: 'full_match',
            },
          ];
        case 'plugin:event|listen':
          return 1;
        case 'get_storage_path':
          return 'Synthetic fixture archive';
        default:
          return null;
      }
    },
  };
  addEventListener('error', (event) => w.__historyErrors.push(event.message));
  addEventListener('unhandledrejection', (event) => w.__historyErrors.push(String(event.reason)));
}

try {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; !existsSync(portFile) && i < 100; i++) await Bun.sleep(100);
  if (!existsSync(portFile)) throw Error('Browser did not start');
  const port = (await Bun.file(portFile).text()).split('\n')[0];
  const target = (await (
    await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })
  ).json()) as any;
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws!.onopen = resolve;
    ws!.onerror = reject;
  });
  ws.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request.url);
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params);
    const callback = pending.get(message.id);
    if (callback) {
      pending.delete(message.id);
      message.error ? callback.reject(message.error) : callback.resolve(message.result);
    }
  };
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Network.enable');
  // Deterministic inspection: disable animated map pans and cluster transitions.
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await call('Network.setBlockedURLs', { urls: ['https://*', 'http://fixture.example.test/*'] });
  await call('Page.addScriptToEvaluateOnNewDocument', {
    source: `(${installFixtures.toString()})()`,
  });
  await call('Page.navigate', { url: origin });
  await waitFor(
    `document.querySelectorAll('.contact-row').length===3`,
    'Synthetic contacts did not render',
  );
  if (process.argv.includes('--offline-only')) {
    for (const delay of [0, 1800]) {
      await call('Network.emulateNetworkConditions', {
        offline: delay === 0,
        latency: delay,
        downloadThroughput: delay === 0 ? 0 : 1024,
        uploadThroughput: delay === 0 ? 0 : 1024,
      });
      await evaluate(`window.__captureFailureDelay = ${delay}`);
      const localPhoto = (selector: string) =>
        `[...document.querySelectorAll(${JSON.stringify(selector)})].some(img => img.src.startsWith('data:image/') && img.complete && img.naturalWidth > 0)`;
      await waitFor(localPhoto('.contact-row img'), 'Saved row avatar did not decode');
      await clickText('button', 'Capture now');
      await click('.contact-row');
      await waitFor(localPhoto('.hero-avatar img'), 'Saved contact profile photo did not decode');
      await click('.hero-avatar');
      await waitFor(localPhoto('.photo-card img'), 'Saved gallery photo did not decode');
      if (delay && !(await evaluate(`!!document.querySelector('.capture-banner')`)))
        throw Error('The archive should remain usable while the capture request is pending');
      await click('[aria-label="Close photos dialog"]');
      await waitFor(
        `document.querySelector('.error-banner-message')?.textContent.includes('Check your internet connection') &&
          [...document.querySelectorAll('button')].some(button => button.textContent.includes('Capture now') && !button.disabled)`,
        'Capture failure did not explain connectivity or restore the action',
      );
      await click('[aria-label="Dismiss error"]');
      await click('[aria-label="Back to list"]');
    }
    if (requests.some((url) => url.startsWith('https://fixture.example.test/contacts/')))
      throw Error('Archived photos should not request the remote source');
    if (exceptions.length) throw Error(JSON.stringify(exceptions));
    console.log('Saved contact photos rendered and capture failures recovered under offline and throttled networks.');
  } else if (process.argv.includes('--placement-only')) {
    results.placement = await runPlacementChecks({ click, clickText, setValue, evaluate, waitFor, screenshot, call });
    if (exceptions.length) throw Error(JSON.stringify(exceptions));
    console.log(JSON.stringify(results, null, 2));
  } else {
  if (!process.argv.includes('--map-only')) {
    await evaluate(`document.getElementById('account-menu-trigger').focus()`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown' });
    await waitFor(
      `document.activeElement.matches('.account-menu-item.selected')`,
      'Keyboard opening should focus the active Google account',
    );
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End' });
    await waitFor(
      `document.activeElement.textContent.includes('Settings & preferences') && document.activeElement.matches('.account-menu-action')`,
      'End should focus the final account menu action',
    );
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await waitFor(
      `!document.getElementById('account-menu') && document.activeElement.id === 'account-menu-trigger'`,
      'Escape should close the account menu and restore trigger focus',
    );
    results.accountMenu = { keyboardNavigation: true, focusRestored: true };
    await click('.contact-row');
    await waitFor(
      `!!document.querySelector('[aria-label="Show address history"]')`,
      'Contact details did not render',
    );
    await click('[aria-label="Show address history"]');
    await waitFor(
      `document.querySelectorAll('.field-history-value').length===3`,
      'Address history should show three captured spans',
    );
    await screenshot('01-address-history-desktop');
    await waitFor(
      `(()=>{const panel=document.querySelector('.field-history-panel').getBoundingClientRect();const item=document.querySelector('.field-history-value');const value=item.querySelector('.field-history-value-text').getBoundingClientRect();const date=item.querySelector('.field-history-dates').getBoundingClientRect();return panel.width<=360&&panel.height<280&&date.left>value.left&&Math.abs(date.top-value.top)<8})()`,
      'History should use compact rows with dates beside values',
    );
    if (await evaluate(`!!document.querySelector('.field-history-panel select')`))
      throw Error('Field history must not contain a field dropdown');
    if (
      await evaluate(
        `!!document.querySelector('.field-history-heading p, .field-history-footnote')`,
      )
    )
      throw Error('Explanatory copy should stay out of the compact history');
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    await waitFor(
      `getComputedStyle(document.querySelector('.field-history-value-actions')).opacity==='0'`,
      'History actions should be hidden at rest',
    );
    await evaluate(`document.querySelector('.field-history-value-actions button').focus()`);
    await waitFor(
      `getComputedStyle(document.querySelector('.field-history-value-actions')).opacity==='1'`,
      'Keyboard focus should reveal history actions',
    );
    await click('[aria-label="Close field history"]');
    await evaluate(`document.activeElement.blur()`);
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    await waitFor(
      `getComputedStyle(document.querySelector('.field-actions')).opacity==='0'`,
      'Field actions should be hidden at rest',
    );
    await screenshot('01a-fields-at-rest');
    await evaluate(`document.querySelector('[aria-label="Copy email"]').focus()`);
    await waitFor(
      `getComputedStyle(document.querySelector('.field-actions')).opacity==='1'`,
      'Keyboard focus should reveal field actions',
    );
    await evaluate(`document.activeElement.blur()`);
    const row = await evaluate(
      `(()=>{const r=document.querySelector('.field-item').getBoundingClientRect();return {x:r.x+8,y:r.y+8}})()`,
    );
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...row });
    await waitFor(
      `getComputedStyle(document.querySelector('.field-actions')).opacity==='1'`,
      'Hover should reveal field actions',
    );
    await screenshot('01b-field-hover');
    await evaluate(`document.querySelectorAll('[aria-label="Show email history"]')[1].click()`);
    await waitFor(
      `document.querySelectorAll('.field-history-group').length===3`,
      'Multiple emails should have separate histories',
    );
    if (
      !(await evaluate(
        `document.querySelector('.field-history-group[open] summary').textContent.includes('studio@example.test')`,
      ))
    )
      throw Error('The clicked email must open its own history');
    await screenshot('01c-multiple-values');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
    await waitFor(
      `!document.querySelector('.field-history-panel')`,
      'Escape should close field history',
    );
    if (
      !(await evaluate(
        `document.activeElement===document.querySelectorAll('[aria-label="Show email history"]')[1]`,
      ))
    )
      throw Error('Escape should return focus to the clicked history button');
    await click('[aria-label="Show notes history"]');
    await waitFor(
      `document.querySelectorAll('.field-history-value').length===1`,
      'Single field should show a short history',
    );
    await screenshot('01d-single-field');
    await call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: 310,
      y: 350,
      button: 'left',
      clickCount: 1,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: 310,
      y: 350,
      button: 'left',
      clickCount: 1,
    });
    await waitFor(
      `!document.querySelector('.field-history-panel')`,
      'Clicking outside should close history',
    );
    for (const [width, theme] of [
      [980, 'dark'],
      [1440, 'dark'],
      [980, 'light'],
      [1440, 'light'],
    ] as const) {
      await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1050,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await click('[aria-label="Show address history"]');
      await waitFor(
        `document.querySelectorAll('.field-history-value').length===3`,
        'History should load at each window width',
      );
      await waitFor(
        `(()=>{const r=document.querySelector('.field-history-panel').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()`,
        'History popup must stay within the window',
      );
      await screenshot('01e-history-' + width + '-' + theme);
      await click('[aria-label="Close field history"]');
    }
    await evaluate(`document.documentElement.dataset.theme='dark'`);
    results.fieldHistory = {
      addressSpans: 3,
      independentEmailValues: 3,
      hoverActions: true,
      keyboardActions: true,
      escapeAndOutsideDismiss: true,
      boundedPopup: true,
    };
  }
  if (process.argv.includes('--field-history-only')) {
    const errors = await evaluate('window.__historyErrors');
    if (errors.length || exceptions.length) throw Error(JSON.stringify({ errors, exceptions }));
    console.log(JSON.stringify(results, null, 2));
  } else {
    if (!process.argv.includes('--map-only')) {
      await click('.hero-avatar');
      await clickText('.photos-view-switch button', 'Photo time machine');
      await waitFor(
        `document.querySelectorAll('.photo-machine-frame').length===3 && !document.querySelector('.photo-machine-loading')`,
        'Photo history did not finish loading',
      );
      await click('[aria-label="Compare previous photo"]');
      await waitFor(
        `document.querySelectorAll('.photo-machine-stage figure').length===2`,
        'Compare previous did not show two photos',
      );
      await waitFor(
        `Array.from(document.querySelectorAll('.photo-machine-stage img')).every(image=>image.complete&&image.naturalWidth>0)`,
        'Archived original images failed to decode',
      );
      await evaluate(`document.querySelector('.photo-machine').scrollIntoView({block:'center'})`);
      await screenshot('02-photo-time-machine-desktop');
      await setValue('[aria-label="Photo timeline"]', '0', 'input');
      await waitFor(
        `document.querySelector('.photo-machine-counter').textContent.trim()==='1 / 3'`,
        'Photo scrubber did not select the first frame',
      );
      await click('[aria-label="Next photo"]');
      await waitFor(
        `document.querySelector('.photo-machine-counter').textContent.trim()==='2 / 3'`,
        'Next photo did not advance',
      );
      await click('[aria-label="Play photo slideshow"]');
      await waitFor(
        `document.querySelector('.photo-machine-counter').textContent.trim()==='3 / 3'`,
        'Slideshow did not advance',
      );
      if (await evaluate(`!!document.querySelector('[aria-label="Pause photo slideshow"]')`))
        await click('[aria-label="Pause photo slideshow"]');
      await evaluate(`window.__photoFixtureMode='gap'`);
      await clickText('.photos-view-switch button', 'Selected snapshot');
      await clickText('.photos-view-switch button', 'Photo time machine');
      await waitFor(
        `document.querySelectorAll('.photo-machine-frame').length===2 && !document.querySelector('.photo-machine-loading')`,
        'Gap fixture did not reload',
      );
      await setValue('[aria-label="Photo timeline"]', '1', 'input');
      await waitFor(
        `!document.querySelector('.photo-machine-placeholder') && !document.querySelector('.photo-machine').textContent.includes('Generated avatar')`,
        'Generated avatars should never appear, even with gaps enabled',
      );
      await screenshot('02b-photo-history-gap');
      await click('.photo-machine-options input');
      await waitFor(
        `document.querySelectorAll('.photo-machine-frame').length===2`,
        'Hiding gaps should retain only available photos',
      );
      results.photoHistory = {
        frames: 3,
        comparison: true,
        scrubber: true,
        playback: true,
        generatedAvatarsExcluded: true,
        hideGaps: true,
      };

      await click('[aria-label="Close photos dialog"]');
    }
    results.map = await runMapChecks({
      click,
      clickText,
      setValue,
      evaluate,
      waitFor,
      screenshot,
      call,
    });

    await evaluate(`document.querySelector('[aria-label="Settings"]').focus()`);
    await click('[aria-label="Settings"]');
    await waitFor(
      `document.querySelector('.settings-body')?.textContent.includes('Last successful check')`,
      'Settings capture status did not render',
    );
    await waitFor(
      `document.activeElement.matches('[aria-label="Close settings"]')`,
      'Settings should focus its first control',
    );
    await call('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Tab', code: 'Tab', modifiers: 8, windowsVirtualKeyCode: 9,
    });
    await waitFor(
      `document.activeElement.closest('[aria-modal="true"]') && document.activeElement.textContent.trim()==='Done'`,
      'Shift+Tab should wrap to the final Settings action',
    );
    await call('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9,
    });
    await waitFor(
      `document.activeElement.matches('[aria-label="Close settings"]')`,
      'Tab should wrap back to the first Settings action',
    );
    await evaluate(
      `document.querySelectorAll('.settings-section-header')[document.querySelectorAll('.settings-section-header').length-2]?.scrollIntoView({block:'start'})`,
    );
    await screenshot('05-capture-status');
    const timestamps = await evaluate(
      `({check:window.__historyCalls.filter(c=>c.cmd==='account_health').length,text:document.querySelector('.settings-body').textContent})`,
    );
    if (!timestamps.text.includes('Last change captured') || timestamps.check > 12)
      throw Error('Capture status is missing or continually refreshing');
    await click('[aria-label="Close settings"]');
    await waitFor(
      `document.activeElement.matches('[aria-label="Settings"]')`,
      'Closing Settings should restore trigger focus',
    );
    results.dialogFocus = { wrap: true, focusRestored: true };
    results.captureStatus = { separateDates: true, boundedRefresh: true };

    await call('Emulation.setDeviceMetricsOverride', {
      width: 980,
      height: 1050,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await screenshot('04-map-narrow');
    results.layout = {
      width: 980,
      overflow: await evaluate('document.documentElement.scrollWidth>innerWidth+1'),
    };
    if ((results.layout as any).overflow) throw Error('Narrow layout overflows the window');
    if (!process.argv.includes('--map-only')) {
      await clickText('.nav-item', 'Contacts');
      await waitFor(
        `document.querySelectorAll('.contact-row').length===3`,
        'Contact list did not return',
      );
      await click('.contact-row');
      await click('[aria-label="Show address history"]');
      await waitFor(
        `document.querySelectorAll('.field-history-value').length===3`,
        'Narrow field history did not render',
      );
      await evaluate(
        `document.querySelector('.field-history-panel').scrollIntoView({block:'start'})`,
      );
      await screenshot('06-address-history-narrow');
      await click('[aria-label="Close field history"]');
      await evaluate(`window.__photoFixtureMode='all'`);
      await click('.hero-avatar');
      await clickText('.photos-view-switch button', 'Photo time machine');
      await waitFor(
        `document.querySelectorAll('.photo-machine-frame').length===3 && !document.querySelector('.photo-machine-loading')`,
        'Narrow photo history did not load',
      );
      await evaluate(`document.querySelector('.photo-machine').scrollIntoView({block:'start'})`);
      await screenshot('07-photo-history-narrow');
    }
    const calls = await evaluate('window.__historyCalls');
    if (
      calls.filter((entry: any) => entry.cmd === 'map_lookup_address').length !==
      (results.map as any).lookups
    )
      throw Error('Unexpected geocoding outside configured map flow');
    const externalRequests = requests.filter(
      (url) =>
        /^https?:/.test(url) &&
        !url.startsWith(origin + '/') &&
        !url.startsWith('https://api.maptiler.com/maps/'),
    );
    if (externalRequests.length)
      throw Error(
        'Default fixture flow attempted external requests: ' + JSON.stringify(externalRequests),
      );
    const errors = await evaluate('window.__historyErrors');
    if (errors.length || exceptions.length)
      throw Error('Browser errors: ' + JSON.stringify({ errors, exceptions }));
    results.privacy = {
      defaultGeocodingCalls: 0,
      configuredFixtureLookups: (results.map as any).lookups,
      unexpectedExternalRequests: 0,
    };
    writeFileSync(
      join(output, 'results.json'),
      JSON.stringify(
        {
          date: new Date().toISOString(),
          environment:
            'Headless Chromium, production frontend, mocked Tauri IPC, synthetic fixtures only',
          results,
        },
        null,
        2,
      ),
    );
    console.log(JSON.stringify(results, null, 2));
  }
  }
} catch (error) {
  if (ws?.readyState === WebSocket.OPEN) await screenshot('failure').catch(() => {});
  throw error;
} finally {
  ws?.close();
  proc.kill();
  server.stop();
  await cleanBrowserProfile(profile);
}
