import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBrowserExecutable } from './browser-executable';
import { cleanBrowserProfile, guardBrowserTest } from './browser-test-lifecycle.mjs';
import tauriConfig from '../src-tauri/tauri.conf.json';

// Production UI benchmark. All archive commands use isolated synthetic data;
// Optional PERF_NATIVE=1 launches a separate desktop instance with temporary
// archive and WebView2 directories. Neither mode opens the user's archive.
const native = process.env.PERF_NATIVE === '1';
const executable = native
  ? process.env.PERF_NATIVE_EXECUTABLE || join(import.meta.dir, '../src-tauri/target/debug/contact-history.exe')
  : findBrowserExecutable();
if (!existsSync('dist/index.html')) throw new Error('Run bun run build first');
await guardBrowserTest();
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    const file = Bun.file(join(process.cwd(), 'dist', path === '/' ? 'index.html' : path));
    return (await file.exists()) ? new Response(file) : new Response('', { status: 404 });
  },
});
const profile = mkdtempSync(join(tmpdir(), 'contact-history-perf-'));
const mockBackupPath = join(profile, 'performance.contacthistory');
const portProbe = Bun.serve({ port: 0, fetch: () => new Response('') });
const nativePort = portProbe.port;
portProbe.stop();
const fixturePhoto = await Bun.file(
  join(process.cwd(), 'src/assets/contact-history.png'),
).arrayBuffer();
const fixturePhotoHash = Buffer.from(await crypto.subtle.digest('SHA-256', fixturePhoto)).toString(
  'hex',
);
if (native) {
  for (const name of ['capture-1', 'capture-2']) {
    let fixturePath = join(process.cwd(), `tests/fixtures/${name}.json`);
    if (process.env.PERF_BACKUP === '1') {
      const scan = await Bun.file(fixturePath).json();
      const current = name === 'capture-2';
      const photoUrl = 'https://fixture.example.test/contacts/photo.png';
      scan.contacts[0].photos = [{ url: photoUrl, default: false }];
      scan.media = [
        {
          resource_name: scan.contacts[0].resourceName,
          source_url: photoUrl,
          status: 'available',
          sha256: fixturePhotoHash,
          mime: 'image/png',
          byte_length: fixturePhoto.byteLength,
          retrieved_at: '2026-11-01T12:00:00Z',
        },
      ];
      scan.contacts[0].memberships = [
        {
          contactGroupMembership: {
            contactGroupResourceName: `contactGroups/${current ? 'work' : 'friends'}`,
          },
        },
      ];
      scan.contacts[0].emailAddresses = [
        { value: 'ada@example.test', type: current ? 'work' : 'home' },
        { value: current ? 'new@example.test' : 'old@example.test', type: 'work' },
      ];
      scan.groups.push(
        { resourceName: 'contactGroups/friends', name: 'Friends', groupType: 'USER_CONTACT_GROUP' },
        { resourceName: 'contactGroups/work', name: 'Colleagues', groupType: 'USER_CONTACT_GROUP' },
      );
      fixturePath = join(profile, `${name}.json`);
      await Bun.write(fixturePath, JSON.stringify(scan));
    }
    const seed = Bun.spawnSync(
      [
        executable,
        'import-fixture',
        fixturePath,
        'perf',
        'performance@example.test',
      ],
      { env: { ...process.env, APPDATA: profile }, windowsHide: true },
    );
    if (seed.exitCode !== 0) throw Error(`Native fixture import failed: ${seed.stderr.toString()}`);
    if (process.env.PERF_BACKUP === '1') {
      const accounts = await Bun.file(join(profile, 'ContactHistory/accounts.json')).json();
      await Bun.write(
        join(
          profile,
          'ContactHistory/accounts',
          accounts[0].id,
          'media',
          `${fixturePhotoHash}.png`,
        ),
        fixturePhoto,
      );
    }
  }
}
const proc = spawn(
  executable,
  native
    ? []
    : [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        '--window-size=1440,1000',
        'about:blank',
      ],
  {
    windowsHide: true,
    stdio: 'ignore',
    env: native
      ? {
          ...process.env,
          APPDATA: profile,
          WEBVIEW2_USER_DATA_FOLDER: join(profile, 'webview'),
          WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${nativePort}`,
        }
      : process.env,
  },
);
let ws: WebSocket | undefined;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
let id = 0;
function call(method: string, params: Record<string, unknown> = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    const key = ++id;
    const timeout = setTimeout(() => {
      pending.delete(key);
      reject(new Error(`Timed out: ${method}`));
    }, 60000);
    pending.set(key, {
      resolve: (v) => {
        clearTimeout(timeout);
        resolve(v);
      },
      reject: (e) => {
        clearTimeout(timeout);
        reject(e);
      },
    });
    ws!.send(JSON.stringify({ id: key, method, params }));
  });
}
async function evaluate(expression: string) {
  const result = await call('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}

function fixture(count: number, revisions: number) {
  return `(() => {
    history.replaceState(null, '');
    const contacts = Array.from({length:${count}}, (_, i) => ({
      resource_name: 'people/' + i, display_name: 'Contact ' + String((${count} - i) * 7919 % ${count}).padStart(6, '0'), version: 2,
      payload: { names: [{givenName: 'Contact', familyName: String(i), displayName: 'Contact ' + i}],
        emailAddresses: [{value: 'contact' + i + '@example.test'}], phoneNumbers: [{value: '+44207946' + String(i).padStart(4,'0')}],
        organizations: [{name:'Example', title:'Colleague'}], biographies:[{value:'Synthetic test contact ' + i}],
        memberships: [{contactGroupMembership:{contactGroupResourceName:'contactGroups/test'}}] }
    }));
    const changes = Array.from({length:${revisions}}, (_, i) => ({resource_name:'people/' + i, kind:'changed', version:2,
      before:{...contacts[i % contacts.length].payload, emailAddresses:[{value:'old' + i + '@example.test'}]}, after:contacts[i % contacts.length].payload,
      capture_sequence: 2 - Math.floor(i / Math.ceil(${revisions}/2)), committed_at:'2026-11-01T12:00:00Z'}));
    window.__perfCalls = {};
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {unregisterListener(){}};
    window.__TAURI_INTERNALS__ = { metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},transformCallback:()=>1,
      invoke:async(cmd,args={}) => {
        window.__perfCalls[cmd] = (window.__perfCalls[cmd] || 0) + 1;
        switch(cmd){
          case 'list_accounts': return [{id:'perf',subject:'perf',email:'performance@example.test'}];
          case 'account_profile': return {email:'performance@example.test',name:'Performance test',picture:null};
          case 'list_captures': return [2,1].map(sequence=>({sequence,started_at:'2026-11-01T12:00:00Z',committed_at:'2026-11-01T12:00:00Z',contact_count:${count},group_count:1,media_complete:true}));
          case 'list_contacts': return contacts;
          case 'list_groups': return [{resource_name:'contactGroups/test',name:'Test label',member_count:${count}}];
          case 'list_avatars': return {};
          case 'list_changes': case 'compare_snapshots': return changes;
          case 'list_all_changes': return changes.slice(args.offset||0,(args.offset||0)+(args.limit||2000));
          case 'contact_history': case 'contact_snapshots': case 'contact_media': return [];
          case 'account_health': return {connected:true,last_capture:null};
          case 'due_status': return {due:false,next_due_at:null};
          case 'get_schedule_config': return {enabled:false,interval_days:7,time_of_day:'09:00',run_at_logon:false,run_daily:false};
          case 'win_is_maximized': return false;
          case 'cancel_archive_search': return null;
          case 'search_archive': {
            const stale=args.query.text==='slow';
            await new Promise(r=>setTimeout(r,stale?450:80));
            return {offset:args.offset,has_more:args.query.text==='more'&&args.offset===0,hits:[{account_id:'perf',account_email:'performance@example.test',
              resource_name:'people/'+args.offset,display_name:stale?'Stale search result':args.offset?'Additional archive contact':'Matching archive contact',sequence:1,
              committed_at:'2026-11-01T12:00:00Z',version:1,kind:'changed',current:false,deleted:false,
              reasons:['Matched email · old@example.test'],fields:{email:['old@example.test'],label:['Test label']},
              before:{emailAddresses:[{value:'old@example.test'}]},after:{emailAddresses:[{value:'new@example.test'}]},labels:{}}]};
          }
          case 'plugin:dialog|save': return ${JSON.stringify(mockBackupPath)};
          case 'backup_account':
            window.__lastBackupAccount=args.accountId;
            args.onProgress.onmessage('Checking archive integrity…');
            await new Promise(r=>setTimeout(r,120));
            args.onProgress.onmessage('Copying photos: 2 of 3');
            await new Promise(r=>setTimeout(r,120));
            return null;
          case 'open_backup_dir': window.__openedBackupPath=args.path; return null;
          case 'plugin:event|listen': return 1;
          default: return null;
        }
      }};
    window.__perfErrors=[];
    addEventListener('error', e=>window.__perfErrors.push(e.message));
    addEventListener('unhandledrejection', e=>window.__perfErrors.push(String(e.reason)));
  })()`;
}

try {
  const portFile = join(profile, 'DevToolsActivePort');
  let target: any;
  if (native) {
    for (let i = 0; i < 100; i++) {
      try {
        const targets = (await (
          await fetch(`http://127.0.0.1:${nativePort}/json/list`)
        ).json()) as any[];
        target = targets.find(
          (t) =>
            t.type === 'page' &&
            (t.url.startsWith(tauriConfig.build.devUrl) ||
              t.url.startsWith('http://tauri.localhost')),
        );
        if (target) break;
      } catch {}
      await Bun.sleep(100);
    }
    if (!target) throw Error('Native WebView2 debugging target did not start');
  } else {
    for (let i = 0; !existsSync(portFile) && i < 100; i++) await Bun.sleep(100);
    const port = (await Bun.file(portFile).text()).split('\n')[0];
    target = (await (
      await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })
    ).json()) as any;
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws!.onopen = resolve;
    ws!.onerror = reject;
  });
  ws.onmessage = (event) => {
    const m = JSON.parse(String(event.data));
    const p = pending.get(m.id);
    if (p) {
      pending.delete(m.id);
      m.error ? p.reject(m.error) : p.resolve(m.result);
    }
  };
  await call('Page.enable');
  const nativeErrors: unknown[] = [];
  if (native) {
    await call('Runtime.enable');
    await call('Network.enable');
    ws.addEventListener('message', (event) => {
      const m = JSON.parse(String(event.data));
      if (m.method === 'Runtime.exceptionThrown' || m.method === 'Network.loadingFailed')
        nativeErrors.push(m.params);
    });
  }
  if (native) await Bun.sleep(300);
  const results = [];
  if (native) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(`!!document.querySelector('.contact-row')`)) break;
      await Bun.sleep(100);
    }
    if (!(await evaluate(`!!document.querySelector('.contact-row')`)))
      throw Error(
        'Native fixture did not load: ' +
          (await evaluate(`document.body.innerText.slice(0,1500)`)) +
          JSON.stringify(nativeErrors),
      );
    if (process.env.PERF_ARCHIVE_SEARCH === '1') {
      await evaluate(
        `([...document.querySelectorAll('.nav-item')].find(e=>e.querySelector('.nav-label')?.textContent.trim()==='Archive search')).click()`,
      );
      await evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
      if (process.env.PERF_SCREENSHOT === '1') {
        mkdirSync('.smoke', { recursive: true });
        const shot = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync('.smoke/archive-search-form-native.png', Buffer.from(shot.data, 'base64'));
      }
      const archiveUI = await evaluate(`(async()=>{
        const paint=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const clickText=(selector,text)=>{const el=[...document.querySelectorAll(selector)].find(e=>{const copy=e.cloneNode(true);copy.querySelectorAll('.material-symbols-outlined').forEach(n=>n.remove());return copy.textContent.trim()===text;});if(!el)throw Error('Missing '+text);el.click();};
        const set=(selector,value)=>{const el=document.querySelector(selector);if(!el)throw Error('Missing '+selector);el.value=value;el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));};
        const wait=async()=>{for(let i=0;i<200;i++){await paint();if(!document.querySelector('.archive-search-actions button[type="submit"]')?.disabled)return;}throw Error('Archive search did not finish');};
        clickText('.nav-item','Archive search');await paint();
        if(!document.querySelector('.archive-search-page'))throw Error('Archive search page missing');
        set('[aria-label="Archive search keywords"]','old@example.test');
        clickText('.archive-search-actions button','Search archive');await wait();
        if(document.querySelectorAll('.archive-result').length)throw Error('Latest snapshot incorrectly matched an old email');
        document.querySelector('.archive-filter-toggle').click();await paint();
        set('[aria-label="Archive search scope"]','history');
        clickText('.archive-search-actions button','Search archive');await wait();
        if(document.querySelectorAll('.archive-result').length!==1)throw Error('Historical email not found');
        document.querySelector('.archive-result').click();await paint();
        if(!document.querySelector('.archive-result-preview').textContent.includes('old@example.test'))throw Error('Archived preview missing actual match');
        if(!document.querySelector('.snapshot-chip').textContent.includes('Snapshot #2'))throw Error('Search changed the main snapshot');
        clickText('.archive-search-actions button','Clear search');await paint();
        document.querySelector('.archive-mode button:nth-child(2)').click();
        await paint();
        set('[aria-label="Archive search scope"]','history');set('[aria-label="Changed field"]','email');set('[aria-label="Change type"]','changed');
        document.querySelector('.archive-add-rule').click();await paint();
        set('[aria-label="Value for rule 1"]','old@example.test');set('[aria-label="Value side for rule 1"]','before');
        clickText('.archive-search-actions button','Search archive');await wait();
        if(document.querySelectorAll('.archive-result').length!==1)throw Error('Before-value change search failed');
        document.querySelector('.archive-result').click();await paint();
        const details=document.querySelector('.archive-result-preview').textContent;
        if(!details.includes('old@example.test')||!details.includes('new@example.test'))throw Error('Change preview lacks before/after values');
        document.querySelector('[aria-label="Search filters"]').click();await paint();
        set('.search-filter-popover select','history');set('.search-filter-popover [aria-label="Value for rule 1"]','old@example.test');
        clickText('.search-filter-popover button','Search');await wait();
        if(document.querySelector('.search-filter-popover')||document.querySelectorAll('.archive-result').length!==1)throw Error('Quick filters did not run an archive search');
        document.querySelector('.archive-result').click();await paint();
        const page=document.querySelector('.archive-search-page');
        if(page.scrollWidth>page.clientWidth+1)throw Error('Archive search overflows the workspace');
        if(!document.querySelector('.archive-result-preview mark'))throw Error('Matching text was not highlighted');
        const avatar=document.querySelector('.archive-preview-avatar img');
        if(!avatar?.src.startsWith('data:image/png')||!avatar.complete||!avatar.naturalWidth)throw Error('Archived profile photo did not render');
        const preview=document.querySelector('.archive-result-preview');
        if(getComputedStyle(preview).overflowY!=='visible')throw Error('Preview still has an independent scroll area');
        preview.querySelector('.archive-inspect-data').click();await paint();
        const data=document.querySelector('[aria-labelledby="archive-data-title"]');
        if(!data||getComputedStyle(data.querySelector('.cpv-content')).overflowY!=='visible')throw Error('Archived data is still nested inside a scrolling preview');
        document.querySelector('[aria-label="Close archived data"]').click();await paint();
        if(!document.querySelector('[id="archive-search-conditions"]').hidden)throw Error('Successful search did not collapse filters');
        return {archiveCurrentAndHistoricalSearch:true,changeValueSearch:true,quickFiltersWork:true,mainSnapshotPreserved:true,searchLayoutVerified:true};
      })()`);
      results.push(archiveUI);
      if (process.env.PERF_SCREENSHOT === '1') {
        mkdirSync('.smoke', { recursive: true });
        const shot = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync('.smoke/archive-search-native.png', Buffer.from(shot.data, 'base64'));
        await evaluate(
          `document.querySelector('.archive-inspect-data').click();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
        );
        const raw = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync('.smoke/archive-search-data-native.png', Buffer.from(raw.data, 'base64'));
        await evaluate(`document.querySelector('[aria-label="Close archived data"]').click()`);
        await evaluate(
          `document.querySelector('[aria-label="Search filters"]').click();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
        );
        const quick = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync('.smoke/archive-search-quick-native.png', Buffer.from(quick.data, 'base64'));
        await evaluate(`document.querySelector('[aria-label="Close search filters"]').click()`);
        await evaluate(`(async()=>{
          const paint=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const set=(selector,value)=>{const el=document.querySelector(selector);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));};
          [...document.querySelectorAll('.archive-search-actions button')].find(e=>e.textContent.includes('Clear search')).click();await paint();
          document.querySelector('.archive-mode button:nth-child(2)').click();await paint();
          set('[aria-label="Archive search scope"]','history');set('[aria-label="Changed field"]','email');set('[aria-label="Change type"]','changed');
          document.querySelector('.archive-search-actions button[type="submit"]').click();
          for(let i=0;i<100&&!document.querySelector('.archive-result');i++)await paint();
          document.querySelector('.archive-result').click();await paint();
        })()`);
        const changes = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(
          '.smoke/archive-search-changes-native.png',
          Buffer.from(changes.data, 'base64'),
        );
        await evaluate(
          `document.querySelector('.archive-back-results').click();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>{document.querySelector('.archive-search-page').scrollTop=0;r();})))`,
        );
        const rows = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync('.smoke/archive-search-results-native.png', Buffer.from(rows.data, 'base64'));
      }
      await evaluate(
        `([...document.querySelectorAll('.nav-item')].find(e=>e.textContent.trim().startsWith('personContacts'))||[...document.querySelectorAll('.nav-item')].find(e=>e.textContent.includes('Contacts'))).click()`,
      );
    }
    if (process.env.PERF_BACKUP === '1') {
      const destination = join(profile, 'verified.contacthistory');
      const progress = await evaluate(`(async () => {
        const invoke=(cmd,args)=>window.__TAURI_INTERNALS__.invoke(cmd,args);
        const accounts = await invoke('list_accounts');
        const stages=[];
        const messages=[];
        const callback=window.__TAURI_INTERNALS__.transformCallback(raw=>{if(!('end' in raw)){messages[raw.index]=raw.message;stages.splice(0,stages.length,...messages.filter(x=>x!==undefined));}});
        const onProgress='__CHANNEL__:'+callback;
        await invoke('backup_account',{accountId:accounts[0].id,destination:${JSON.stringify(destination)},onProgress});
        window.__TAURI_INTERNALS__.unregisterCallback(callback);
        if(!stages.includes('Copying contact history…') || !stages.includes('Finishing backup…'))
          throw Error('Backup progress did not reach the desktop frontend');
        return stages;
      })()`);
      if (!existsSync(join(destination, 'manifest.json')))
        throw Error('Native backup did not finish');
      results.push({ backupProgress: progress, backupWritten: true });
      const historyPreview = await evaluate(`(async () => {
        const paint=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        document.querySelector('.contact-row').click();
        for(let i=0;i<60 && !document.querySelector('.history-entry-card');i++)await paint();
        const current=document.querySelector('.history-entry-card.is-current');
        if(!current || current.querySelector('.history-preview-btn'))throw Error('Current revision still offers preview');
        current.querySelector('.history-diff-toggle-btn').click();await paint();
        const historyText=current.querySelector('.history-diff-content').textContent;
        for(const value of ['Friends','Colleagues','old@example.test','new@example.test','ada@example.test (home)','ada@example.test (work)'])
          if(!historyText.includes(value))throw Error('History is missing change details: '+value);
        const older=document.querySelector('.history-entry-card:not(.is-current) .history-preview-btn');
        if(!older)throw Error('Older revision cannot be previewed');
        older.click();
        for(let i=0;i<60 && !document.querySelector('.detail-preview-reset');i++)await paint();
        if(!document.querySelector('.detail-preview-reset'))throw Error('Older revision did not open');
        if(document.querySelector('.history-entry-card.is-current .history-preview-btn'))throw Error('Displayed revision still offers preview');
        document.querySelector('[aria-label="Back to list"]').click();await paint();
        [...document.querySelectorAll('.nav-item')].find(e=>e.textContent.includes('Changes')).click();await paint();
        const card=document.querySelector('[data-change-res="people/fixture-ada"]');
        card.querySelector('.change-card-main-header').click();await paint();
        const changesText=card.querySelector('.change-card-body').textContent;
        for(const value of ['Friends','Colleagues','old@example.test','new@example.test','ada@example.test (home)','ada@example.test (work)'])
          if(!changesText.includes(value))throw Error('Changes view is missing details: '+value);
        [...document.querySelectorAll('.nav-item')].find(e=>e.textContent.includes('Contacts')).click();await paint();
        return {currentPreviewHidden:true,olderPreviewAvailable:true,historyAndChangesShowValues:true};
      })()`);
      results.push(historyPreview);
    }
    if (
      await evaluate(
        `getComputedStyle(document.querySelector('.topbar')).getPropertyValue('-webkit-app-region') === 'drag'`,
      )
    )
      throw Error('Native titlebar still uses CSS drag regions');
    const points = await evaluate(`(() => {
      window.__nativeHover = {frames:[],events:0,running:true,last:performance.now()};
      const s=window.__nativeHover;
      function frame(now){s.frames.push(now-s.last);s.last=now;if(s.running)requestAnimationFrame(frame)}
      requestAnimationFrame(frame);
      return ['[aria-label="Settings"]','.account-avatar-btn','[aria-label="Maximize"]','[aria-label="Minimize"]']
        .map(selector => {const el=document.querySelector(selector);const r=el.getBoundingClientRect();
          el.addEventListener('pointerover',()=>s.events++);return {x:r.x+r.width/2,y:r.y+r.height/2};});
    })()`);
    const start = performance.now();
    for (let i = 0; i < 400; i++)
      await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...points[i % 4] });
    const stress = await evaluate(`(async()=>{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const s=window.__nativeHover;s.running=false;
      document.querySelector('[aria-label="Settings"]').click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      if(!document.querySelector('.settings-dialog'))throw Error('Native Settings failed after rapid hover');
      document.querySelector('[aria-label="Close settings"]').click();
      await new Promise(r=>requestAnimationFrame(r));
      document.querySelector('.account-avatar-btn').click();
      await new Promise(r=>requestAnimationFrame(r));
      if(!document.querySelector('.account-menu'))throw Error('Native profile failed after rapid hover');
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
      document.querySelector('[aria-label="Maximize"]').click();
      await new Promise(r=>setTimeout(r,150));
      if(!await window.__TAURI_INTERNALS__.invoke('win_is_maximized'))throw Error('Native maximize failed after rapid hover');
      document.querySelector('[aria-label="Restore"]').click();
      await new Promise(r=>setTimeout(r,150));
      if(await window.__TAURI_INTERNALS__.invoke('win_is_maximized'))throw Error('Native restore failed after rapid hover');
      document.querySelector('[aria-label="Minimize"]').click();
      await new Promise(r=>setTimeout(r,150));
      if(!await window.__TAURI_INTERNALS__.invoke('plugin:window|is_minimized',{label:'main'}))
        throw Error('Native minimize failed after rapid hover');
      return {hoverCrossings:s.events,hoverMaxFrameMs:Math.round(Math.max(...s.frames)),settingsAndProfileOpened:true,windowControlsWorked:true};
    })()`);
    if (stress.hoverCrossings < 390) throw Error('Native pointer events stopped reaching controls');
    const result = { ...stress, hoverStressMs: Math.round(performance.now() - start) };
    results.push(result);
    console.log(JSON.stringify(result));
  }
  const sizes = native ? [] : (process.env.PERF_SIZES || '1000,10000,50000').split(',').map(Number);
  if (sizes.some((size) => !Number.isInteger(size) || size < 1))
    throw new Error('PERF_SIZES must contain positive integers');
  for (const count of sizes) {
    const revisions = Math.min(count, 10000);
    mkdirSync('.smoke', { recursive: true });
    writeFileSync('.smoke/performance-fixture.js', fixture(count, revisions));
    const { identifier } = await call('Page.addScriptToEvaluateOnNewDocument', {
      source: fixture(count, revisions),
    });
    await call('Page.navigate', { url: server.url.href });
    for (let i = 0; i < 600; i++) {
      if (await evaluate(`!!document.querySelector('.contact-row')`)) break;
      await Bun.sleep(100);
    }
    if (!(await evaluate(`!!document.querySelector('.contact-row')`)))
      throw new Error('Contact list did not load');
    await evaluate(`document.fonts.ready`);
    const readyMs = Math.round(await evaluate('performance.now()'));
    const points = await evaluate(`(() => {
      window.__hoverStress = {frames:[], running:true, last:performance.now(), events:0};
      const state = window.__hoverStress;
      function frame(now) { state.frames.push(now-state.last); state.last=now;
        if(state.running) requestAnimationFrame(frame); }
      requestAnimationFrame(frame);
      return ['[aria-label="Settings"]','.account-avatar-btn','[aria-label="Maximize"]','[aria-label="Minimize"]']
        .map(selector => { const el=document.querySelector(selector); if(!el) throw Error('Missing '+selector);
          el.addEventListener('pointerover',()=>state.events++);
          const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; });
    })()`);
    const stressStart = performance.now();
    for (let i = 0; i < 400; i++) {
      await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...points[i % points.length] });
    }
    const hoverStress = await evaluate(`(async () => {
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const s=window.__hoverStress; s.running=false;
      return {hoverCrossings:s.events, hoverMaxFrameMs:Math.round(Math.max(...s.frames))};
    })()`);
    hoverStress.hoverStressMs = Math.round(performance.now() - stressStart);
    if (hoverStress.hoverCrossings < 390)
      throw Error('Rapid hover stopped reaching the titlebar controls');
    const menus = await evaluate(`(async () => {
      const paint = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const times = {};
      async function open(name, action, selector) {
        const start = performance.now(); action(); await paint();
        const element = document.querySelector(selector);
        if (!element) throw Error('Missing menu: ' + name);
        if (${process.env.PERF_ASSERT === '1'} && element.getAnimations({subtree:true}).length)
          throw Error('Menu input feedback is still animated: ' + name);
        await Promise.all(element.getAnimations({subtree:true}).map(a => a.finished.catch(() => {})));
        times[name] = Math.round(performance.now() - start);
      }
      const click = selector => document.querySelector(selector).click();
      await open('profileOpenMs', () => click('.account-avatar-btn'), '.account-menu');
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})); await paint();
      if (document.querySelector('.account-menu')) throw Error('Profile menu did not close on Escape');
      await open('snapshotOpenMs', () => click('.snapshot-chip'), '.snapshot-popover');
      const settings=document.querySelector('[aria-label="Settings"]');
      const rect=settings.getBoundingClientRect();
      if(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)?.closest('button')!==settings)
        throw Error('Snapshot menu blocks other toolbar controls');
      click('[aria-label="Settings"]');await paint();
      if(!document.querySelector('.settings-dialog') || document.querySelector('.snapshot-popover'))
        throw Error('One click did not close the snapshot picker and open Settings');
      click('[aria-label="Close settings"]');await paint();
      times.snapshotNonBlocking=true;
      await open('settingsOpenMs', () => click('[aria-label="Settings"]'), '.settings-dialog');
      if (!document.querySelector('.settings-dialog').contains(document.activeElement)) throw Error('Settings focus missing');
      await open('settingsSelectMs', () => click('[aria-label="Contact density"]'), '.custom-select-menu');
      const list = document.querySelector('.custom-select-menu');
      list.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true})); await paint();
      if (document.querySelector('.custom-select-menu')) throw Error('Select did not close');
      await open('countrySelectMs', () => click('[aria-label="Default phone country code"]'), '.custom-select-menu');
      document.querySelector('.custom-select-menu').dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true})); await paint();
      const tab = text => [...document.querySelectorAll('.settings-tabs button')].find(e => e.textContent.includes(text));
      await open('scheduleTabMs', () => tab('Capture Schedule').click(), '.settings-dialog');
      await open('aboutTabMs', () => tab('About').click(), '.settings-dialog');
      await open('preferencesTabMs', () => tab('Preferences').click(), '.settings-dialog');
      click('[aria-label="Close settings"]'); await paint();
      if (document.querySelector('.settings-dialog')) throw Error('Settings did not close');
      await open('sortMenuMs', () => click('.th-sort-tune-btn'), '.th-sort-popover');
      click('.menu-scrim'); await paint();
      await open('columnsMenuMs', () => click('[aria-label="Change column order"]'), '.col-order-dialog');
      click('.col-order-btn-done'); await paint();
      await open('contextMenuMs', () => document.querySelector('.contact-row').dispatchEvent(
        new MouseEvent('contextmenu',{bubbles:true,clientX:500,clientY:300})), '.custom-context-menu');
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})); await paint();
      if (document.querySelector('.custom-context-menu')) throw Error('Context menu did not close');
      return times;
    })()`);
    // Use real pointer input: synthetic mouse events do not activate CSS :hover.
    const hoverTimes: Record<string, number> = {};
    for (const [name, selector] of [
      ['settingsHoverMs', '[aria-label="Settings"]'],
      ['profileHoverMs', '.account-avatar-btn'],
    ]) {
      const point = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        window.__controlHoverStarted = 0;
        el.addEventListener('pointerover', () => window.__controlHoverStarted = performance.now(), {once:true});
        const rect = el.getBoundingClientRect(); return {x:rect.x + rect.width/2, y:rect.y + rect.height/2};
      })()`);
      await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
      hoverTimes[name] = await evaluate(`(async () => {
        const el = document.querySelector(${JSON.stringify(selector)});
        await new Promise(r => requestAnimationFrame(r));
        if (!window.__controlHoverStarted || !el.matches(':hover')) throw Error('Pointer did not reach control');
        const animations = el.getAnimations();
        if (${process.env.PERF_ASSERT === '1'} && animations.length) throw Error('Animated control hover');
        await Promise.all(animations.map(a => a.finished.catch(() => {})));
        return Math.round(performance.now() - window.__controlHoverStarted);
      })()`);
    }
    const hoverTarget = await evaluate(`(() => {
      const el = [...document.querySelectorAll('.nav-item')].find(e => e.textContent.includes('Changes'));
      const rect = el.getBoundingClientRect();
      window.__hoverStarted = 0;
      el.addEventListener('pointerover', () => window.__hoverStarted = performance.now(), {once:true});
      return {x:rect.x + rect.width/2, y:rect.y + rect.height/2};
    })()`);
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...hoverTarget });
    const navigation = await evaluate(`(async () => {
      const paint = () => new Promise(r => requestAnimationFrame(r));
      const el = [...document.querySelectorAll('.nav-item')].find(e => e.textContent.includes('Changes'));
      await paint();
      await Promise.all(el.getAnimations().map(a => a.finished.catch(() => {})));
      const hoverSettledMs = Math.round(performance.now() - window.__hoverStarted);
      const menu = document.querySelector('[aria-label="Main menu"]');
      const slot = document.querySelector('.sidebar-slot');
      const sidebar = document.querySelector('.sidebar');
      const toggle = async (collapsed) => {
        const start = performance.now();
        menu.click(); await paint();
        const layoutTransitions = slot.getAnimations().length;
        await Promise.all([...slot.getAnimations(), ...sidebar.getAnimations()].map(a => a.finished.catch(() => {})));
        await paint();
        if (slot.classList.contains('collapsed') !== collapsed || sidebar.inert !== collapsed)
          throw Error('Sidebar visibility and interactivity disagree');
        return {ms: Math.round(performance.now() - start), layoutTransitions};
      };
      const collapse = await toggle(true);
      const expand = await toggle(false);
      // Rapid reversal must leave the panel visible and its navigation clickable.
      menu.click(); await paint(); menu.click(); await paint();
      await Promise.all(sidebar.getAnimations().map(a => a.finished.catch(() => {})));
      if (sidebar.inert || getComputedStyle(sidebar).visibility !== 'visible') throw Error('Sidebar stuck after reversal');
      return {hoverSettledMs, collapseSettledMs:collapse.ms, expandSettledMs:expand.ms,
        sidebarLayoutTransitions:collapse.layoutTransitions + expand.layoutTransitions};
    })()`);
    const metrics = await evaluate(`(async()=>{
      const paint = () => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const times = {};
      const clickText = (selector,text) => {
        const elements = [...document.querySelectorAll(selector)];
        const el = elements.find(e => e.textContent.trim() === text)
          ?? elements.find(e => e.textContent.includes(text));
        if (!el) throw Error('Missing ' + text);
        el.click();
      };
      async function measure(name, action) {const t=performance.now();action();await paint();times[name]=Math.round((performance.now()-t)*10)/10;}
      const frames=[]; let running=true; let prev=performance.now();
      function frame(now){frames.push(now-prev);prev=now;if(running)requestAnimationFrame(frame);}requestAnimationFrame(frame);
      times.contactRows=document.querySelectorAll('.contact-row').length;
      await measure('sortMs',()=>document.querySelector('.th-sort-toggle-btn').click());
      const input=document.querySelector('.search-input');
      await measure('searchFirstMs',()=>{input.value='contact 123';input.dispatchEvent(new Event('input',{bubbles:true}));});
      await measure('searchRepeatMs',()=>{input.value='contact 456';input.dispatchEvent(new Event('input',{bubbles:true}));});
      await measure('broadSearchMs',()=>{input.value='contact';input.dispatchEvent(new Event('input',{bubbles:true}));});
      document.querySelector('[aria-label="Clear search"]')?.click();await paint();
      await measure('openContactMs',()=>document.querySelector('.contact-row').click());
      const contactName=document.querySelector('.hero-name').textContent;
      document.querySelector('[aria-label="Settings"]').click();await paint();
      for(const key of ['ArrowLeft','ArrowRight','j','k','Backspace']) {
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));await paint();
        if(document.querySelector('.hero-name')?.textContent!==contactName)throw Error('Settings keyboard input changed the contact');
      }
      document.querySelector('[aria-label="Contact density"]').click();await paint();
      const beforeHighlight=document.querySelector('.custom-select-menu .highlighted')?.textContent;
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));await paint();
      if(document.querySelector('.custom-select-menu .highlighted')?.textContent===beforeHighlight)throw Error('Settings dropdown keyboard navigation failed');
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await paint();
      if(!document.querySelector('.settings-dialog') || document.querySelector('.custom-select-menu'))throw Error('Dropdown Escape closed Settings');
      document.querySelector('[aria-label="Close settings"]').click();await paint();
      if(document.querySelector('.hero-name')?.textContent!==contactName)throw Error('Settings lost the contact');
      times.dialogShortcutsIsolated=true;
      clickText('.nav-item .nav-label','Contacts');await paint();
      await measure('openChangesMs',()=>clickText('.nav-item','Changes'));
      times.changeCards=document.querySelectorAll('.contact-change-card').length;
      await measure('expandChangeMs',()=>document.querySelector('.change-card-main-header').click());
      const next=[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Next changes');
      if(next){
        const first=document.querySelector('.contact-change-card').dataset.changeRes;
        await measure('changePageMs',()=>next.click());
        if(document.querySelector('.contact-change-card').dataset.changeRes===first)throw Error('Paging did not advance');
      }
      const filter=document.querySelector('.changes-search-input');
      await measure('changeSearchMs',()=>{filter.value='contact9';filter.dispatchEvent(new Event('input',{bubbles:true}));});
      await measure('changeSearchRepeatMs',()=>{filter.value='contact8';filter.dispatchEvent(new Event('input',{bubbles:true}));});
      filter.value='';filter.dispatchEvent(new Event('input',{bubbles:true}));await paint();
      await measure('changelogMs',()=>clickText('[role="tab"]','Entire Changelog'));
      times.changelogCards=document.querySelectorAll('.contact-change-card').length;
      const older=[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Load older changes');
      if(older){await measure('loadOlderMs',()=>older.click());if(window.__perfCalls.list_all_changes!==2)throw Error('Older history was not requested');}
      clickText('.nav-item .nav-label','Contacts');await paint();
      const handle=document.querySelector('.sidebar-resizer');
      handle.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:256}));
      await measure('resizeBurstMs',()=>{for(let x=220;x<400;x++)window.dispatchEvent(new MouseEvent('mousemove',{clientX:x}));window.dispatchEvent(new MouseEvent('mouseup'));});
      const column=document.querySelector('.col-resizer');
      column.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:300}));
      await measure('columnResizeMs',()=>{for(let x=300;x<450;x++)window.dispatchEvent(new MouseEvent('mousemove',{clientX:x}));window.dispatchEvent(new MouseEvent('mouseup'));});
      const viewport=document.querySelector('.table-scroll-container');
      if(!viewport)throw Error('Missing scroll viewport');
      await measure('scrollMiddleMs',()=>{viewport.scrollTop=viewport.scrollHeight/2;viewport.dispatchEvent(new Event('scroll'));});
      await measure('scrollBottomMs',()=>{viewport.scrollTop=viewport.scrollHeight;viewport.dispatchEvent(new Event('scroll'));});
      times.scrolledRows=document.querySelectorAll('.contact-row').length;
      if(!times.scrolledRows)throw Error('Empty scrolled viewport');
      viewport.scrollTop=viewport.scrollHeight/2; viewport.scrollLeft=180; await paint();
      const savedTop=viewport.scrollTop, savedLeft=viewport.scrollLeft;
      input.value='contact'; input.dispatchEvent(new Event('input',{bubbles:true})); await paint();
      document.querySelector('.contact-row').click();await paint();
      document.querySelector('[aria-label="Back to list"]').click();await paint();
      function verifyPlace() {
        const restored=document.querySelector('.table-scroll-container');
        if(!restored || Math.abs(restored.scrollTop-savedTop)>1 || Math.abs(restored.scrollLeft-savedLeft)>1)
          throw Error('Contact list position was not restored: '+JSON.stringify({savedTop,savedLeft,top:restored?.scrollTop,left:restored?.scrollLeft}));
        if(input.value!=='contact')throw Error('Contact search was not retained');
      }
      verifyPlace();
      document.querySelector('.contact-row').click();await paint();
      document.querySelector('[aria-label="Back"]').click();
      for(let i=0;i<30 && !document.querySelector('.table-scroll-container');i++) await paint();
      verifyPlace();
      document.querySelector('[aria-label="Forward"]').click();
      for(let i=0;i<30 && !document.querySelector('[aria-label="Back to list"]');i++) await paint();
      if(!document.querySelector('[aria-label="Back to list"]'))throw Error('Forward did not reopen contact');
      document.querySelector('[aria-label="Back to list"]').click();await paint();verifyPlace();
      clickText('.nav-item','Changes');await paint();
      clickText('.nav-item .nav-label','Contacts');await paint();verifyPlace();
      times.listPositionRestored=true;
      document.querySelector('[aria-label="Clear search"]').click();await paint();
      clickText('.nav-item','Backup archive');await paint();
      const backupButton=[...document.querySelectorAll('.nav-item')].find(e=>e.textContent.includes('Backing up'));
      if(!backupButton?.disabled || !document.querySelector('.backup-banner'))throw Error('Backup busy feedback missing');
      backupButton.click();
      for(let i=0;i<60 && !document.querySelector('.backup-complete');i++) await paint();
      if(!document.querySelector('.backup-complete') || window.__perfCalls.backup_account!==1)throw Error('Backup confirmation or duplicate protection failed');
      clickText('.backup-complete button','Open backup folder');await paint();
      if(window.__openedBackupPath!==${JSON.stringify(mockBackupPath)})throw Error('Wrong completed backup folder');
      times.backupFeedbackVerified=true;
      [...document.querySelectorAll('.nav-item')].find(e=>e.querySelector('.nav-label')?.textContent==='Archive search').click();await paint();
      const archiveInput=document.querySelector('[aria-label="Archive search keywords"]');
      archiveInput.value='slow';archiveInput.dispatchEvent(new Event('input',{bubbles:true}));
      document.querySelector('.archive-search-actions button[type="submit"]').click();await paint();
      [...document.querySelectorAll('.archive-search-actions button')].find(e=>e.textContent.trim()==='Cancel search').click();await paint();
      archiveInput.value='fast';archiveInput.dispatchEvent(new Event('input',{bubbles:true}));
      document.querySelector('.archive-search-actions button[type="submit"]').click();
      await new Promise(r=>setTimeout(r,600));await paint();
      if(!document.querySelector('.archive-result')?.textContent.includes('Matching archive contact')||document.querySelector('.archive-result')?.textContent.includes('Stale'))
        throw Error('A cancelled archive search overwrote newer results');
      if(!window.__perfCalls.cancel_archive_search)throw Error('Archive cancellation was not sent to the backend');
      times.archiveCancellationVerified=true;
      document.querySelector('.archive-filter-toggle').click();await paint();
      archiveInput.value='more';archiveInput.dispatchEvent(new Event('input',{bubbles:true}));
      document.querySelector('.archive-search-actions button[type="submit"]').click();await new Promise(r=>setTimeout(r,150));await paint();
      document.querySelector('.archive-result').click();await paint();
      const archivePage=document.querySelector('.archive-search-page'),scroll=archivePage.scrollTop;
      const selectedName=document.querySelector('.archive-preview-heading h2').textContent;
      document.querySelector('.archive-load-more button').click();await new Promise(r=>setTimeout(r,150));await paint();
      if(document.querySelectorAll('.archive-result').length!==2||document.querySelector('.archive-preview-heading h2').textContent!==selectedName||archivePage.scrollTop!==scroll)
        throw Error('Loading more results changed the selection or scroll position');
      if(document.querySelector('.archive-pagination'))throw Error('Numbered search pagination is still visible');
      times.archiveLoadMoreVerified=true;
      clickText('.nav-item .nav-label','Contacts');await paint();
      await measure('settingsMs',()=>document.querySelector('[aria-label="Settings"]').click());
      if(!document.querySelector('[role="dialog"]'))throw Error('Settings did not open');
      clickText('[role="dialog"] button','Done');await paint();
      await measure('sidebarToggleMs',()=>document.querySelector('[aria-label="Main menu"]').click());
      running=false;times.maxFrameMs=Math.round(Math.max(...frames));
      times.errors=window.__perfErrors;return times;
    })()`);
    results.push({
      contacts: count,
      revisions,
      readyMs,
      ...hoverStress,
      ...menus,
      ...hoverTimes,
      ...navigation,
      ...metrics,
    });
    if (process.env.PERF_MAX_ACTION_MS) {
      const limit = Number(process.env.PERF_MAX_ACTION_MS);
      if (!(limit > 0)) throw new Error('PERF_MAX_ACTION_MS must be positive');
      for (const [name, value] of Object.entries(metrics)) {
        if (
          name.endsWith('Ms') &&
          name !== 'readyMs' &&
          name !== 'maxFrameMs' &&
          typeof value === 'number' &&
          value > limit
        ) {
          throw new Error(`${count} contacts: ${name} exceeded ${limit}ms (${value}ms)`);
        }
      }
    }
    console.log(JSON.stringify(results.at(-1)));
    if (metrics.errors.length) throw new Error('Browser errors detected');
    if (
      process.env.PERF_ASSERT === '1' &&
      (metrics.contactRows > 100 || metrics.changeCards > 50 || metrics.changelogCards > 50)
    )
      throw new Error('Rendered list exceeded its bounded size');
    if (process.env.PERF_ASSERT === '1' && navigation.sidebarLayoutTransitions !== 0)
      throw new Error('Sidebar toggle animated the workspace layout');
    if (process.env.PERF_SCREENSHOT === '1') {
      await evaluate(`(async () => {
        const sidebar = document.querySelector('.sidebar');
        await Promise.all(sidebar.getAnimations().map(a => a.finished.catch(() => {})));
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      const shot = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(`.smoke/performance-${count}.png`, Buffer.from(shot.data, 'base64'));
      await evaluate(`(async () => {
        document.querySelector('[aria-label="Main menu"]').click();
        await new Promise(r => requestAnimationFrame(r));
        await Promise.all(document.querySelector('.sidebar').getAnimations().map(a => a.finished.catch(() => {})));
      })()`);
      const expanded = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(`.smoke/performance-${count}-menu.png`, Buffer.from(expanded.data, 'base64'));
    }
    await call('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
  mkdirSync('.smoke', { recursive: true });
  writeFileSync(
    process.env.PERF_OUTPUT || '.smoke/performance.json',
    JSON.stringify(
      {
        date: new Date().toISOString(),
        environment: native
          ? 'Native WebView2; ' +
            (target.url.includes('tauri.localhost')
              ? 'bundled production frontend'
              : 'development frontend') +
            '; temporary fixture archive; real desktop IPC; CDP-injected pointer events'
          : 'Headless Chromium; production frontend; mocked IPC; timings are action to two animation frames, not INP or database timings',
        results,
      },
      null,
      2,
    ),
  );
} finally {
  ws?.close();
  proc.kill();
  server.stop();
  await cleanBrowserProfile(native ? join(profile, 'webview') : profile);
}
