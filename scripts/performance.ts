import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Production UI benchmark. All archive commands use isolated synthetic data;
// this never launches the desktop app or opens the user's archive.
const browser = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find(existsSync);
if (!browser) throw new Error('Edge or Chrome is required');
if (!existsSync('dist/index.html')) throw new Error('Run bun run build first');
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    const file = Bun.file(join(process.cwd(), 'dist', path === '/' ? 'index.html' : path));
    return (await file.exists()) ? new Response(file) : new Response('', { status: 404 });
  },
});
const profile = mkdtempSync(join(tmpdir(), 'contact-history-perf-'));
const proc = spawn(
  browser,
  [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--window-size=1440,1000',
    'about:blank',
  ],
  { windowsHide: true, stdio: 'ignore' },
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
  for (let i = 0; !existsSync(portFile) && i < 100; i++) await Bun.sleep(100);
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
    const m = JSON.parse(String(event.data));
    const p = pending.get(m.id);
    if (p) {
      pending.delete(m.id);
      m.error ? p.reject(m.error) : p.resolve(m.result);
    }
  };
  await call('Page.enable');
  const results = [];
  const sizes = (process.env.PERF_SIZES || '1000,10000,50000').split(',').map(Number);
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
    const metrics = await evaluate(`(async()=>{
      const paint = () => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const times = {};
      const clickText = (selector,text) => {const el=[...document.querySelectorAll(selector)].find(e=>e.textContent.includes(text));if(!el)throw Error('Missing '+text);el.click();};
      async function measure(name, action) {const t=performance.now();action();await paint();times[name]=Math.round((performance.now()-t)*10)/10;}
      const frames=[]; let running=true; let prev=performance.now();
      function frame(now){frames.push(now-prev);prev=now;if(running)requestAnimationFrame(frame);}requestAnimationFrame(frame);
      times.readyMs=Math.round(performance.now());
      times.contactRows=document.querySelectorAll('.contact-row').length;
      await measure('sortMs',()=>document.querySelector('.th-sort-toggle-btn').click());
      const input=document.querySelector('.search-input');
      await measure('searchFirstMs',()=>{input.value='contact 123';input.dispatchEvent(new Event('input',{bubbles:true}));});
      await measure('searchRepeatMs',()=>{input.value='contact 456';input.dispatchEvent(new Event('input',{bubbles:true}));});
      await measure('broadSearchMs',()=>{input.value='contact';input.dispatchEvent(new Event('input',{bubbles:true}));});
      document.querySelector('[aria-label="Clear search"]')?.click();await paint();
      await measure('openContactMs',()=>document.querySelector('.contact-row').click());
      clickText('.nav-item','Contacts');await paint();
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
      clickText('.nav-item','Contacts');await paint();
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
      await measure('settingsMs',()=>document.querySelector('[aria-label="Settings"]').click());
      if(!document.querySelector('[role="dialog"]'))throw Error('Settings did not open');
      clickText('[role="dialog"] button','Done');await paint();
      await measure('sidebarToggleMs',()=>document.querySelector('[aria-label="Main menu"]').click());
      running=false;times.maxFrameMs=Math.round(Math.max(...frames));
      times.errors=window.__perfErrors;return times;
    })()`);
    results.push({ contacts: count, revisions, ...metrics });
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
    if (process.env.PERF_SCREENSHOT === '1') {
      const shot = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(`.smoke/performance-${count}.png`, Buffer.from(shot.data, 'base64'));
    }
    await call('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
  mkdirSync('.smoke', { recursive: true });
  writeFileSync(
    process.env.PERF_OUTPUT || '.smoke/performance.json',
    JSON.stringify(
      {
        date: new Date().toISOString(),
        environment:
          'Headless Chromium; production build; mocked IPC; timings are action to two animation frames, not native INP or database timings',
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
}
