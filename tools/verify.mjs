/* End-to-end verification.
 *
 * Served from a PARENT directory so the URL is literally
 * http://127.0.0.1:PORT/fitness-app/ — the same subpath shape GitHub Pages
 * uses. Any code that assumes it lives at a domain root fails here rather than
 * on the phone.
 *
 * What this cannot prove is stated in the README: Chromium is not Safari, so
 * the iOS storage exemption, real Wake Lock behaviour and Add to Home Screen
 * still need checking on the actual device.
 */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PARENT = resolve(ROOT, '..');
const SUBPATH = '/' + ROOT.split('/').pop() + '/';
const PORT = 8123;
const BASE = 'http://127.0.0.1:' + PORT + SUBPATH;

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.csv': 'text/csv'
};

let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  \x1b[32mok\x1b[0m   ' + name); }
  else { fail++; failures.push(name + (detail ? ' — ' + detail : '')); console.log('  \x1b[31mFAIL\x1b[0m ' + name + (detail ? '  → ' + detail : '')); }
}
function section(t) { console.log('\n\x1b[1m' + t + '\x1b[0m'); }

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let p = join(PARENT, decodeURIComponent(url.pathname));
    if (!p.startsWith(PARENT)) { res.writeHead(403).end(); return; }
    if (existsSync(p) && (await import('node:fs')).statSync(p).isDirectory()) p = join(p, 'index.html');
    const body = await readFile(p);
    res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (_) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found'); }
});

const logSet = async (page, weight, reps) => {
  await page.click('nav.tabs a[data-tab="log"]');
  await page.waitForSelector('.setrow input[data-f="weight"]');
  await page.fill('.setrow input[data-f="weight"] >> nth=0', String(weight));
  await page.fill('.setrow input[data-f="reps"] >> nth=0', String(reps));
  await page.click('.setno >> nth=0');
  await page.waitForFunction(() => document.querySelector('#savebar')?.classList.contains('saved'), null, { timeout: 5000 });
};

const readFirstSet = (page) => page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('forever-workout');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return await new Promise((res) => {
    const tx = db.transaction('sessions', 'readonly');
    const req = tx.objectStore('sessions').getAll();
    req.onsuccess = () => {
      const s = req.result[0];
      if (!s) return res(null);
      const ex = s.exercises.find((e) => (e.sets || []).some((x) => x && x.reps != null));
      res(ex ? ex.sets.find((x) => x && x.reps != null) : null);
    };
  });
});

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  console.log('serving ' + PARENT + ' at ' + BASE);
  const profile = await mkdtemp(join(tmpdir(), 'fw-profile-'));
  await mkdir(join(ROOT, 'tools/screenshots'), { recursive: true });

  let ctx = await chromium.launchPersistentContext(profile, {
    executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    args: ['--no-sandbox'],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    serviceWorkers: 'allow'
  });
  let page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  try {
    /* ---------------------------------------------------------------- boot */
    section('1. Boot at a subpath URL');
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('#v-today.on .banner', { timeout: 10000 });
    check('app boots and renders Today', true);
    check('no uncaught page errors on boot', errors.length === 0, errors.slice(0, 3).join(' | '));

    const sw = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) return null;
      if (reg.active) return { scope: reg.scope, state: reg.active.state };
      await new Promise((r) => setTimeout(r, 2500));
      const again = await navigator.serviceWorker.getRegistration();
      return again && again.active ? { scope: again.scope, state: again.active.state } : null;
    });
    check('service worker activates', !!sw && sw.state === 'activated', sw ? JSON.stringify(sw) : 'no registration');
    check('service worker scope is the subpath, not the root', !!sw && sw.scope.endsWith(SUBPATH), sw ? sw.scope : '');

    const man = await page.evaluate(async () => {
      const href = document.querySelector('link[rel=manifest]').href;
      const m = await (await fetch(href)).json();
      return { href, start: new URL(m.start_url, href).pathname, scope: new URL(m.scope, href).pathname,
               icons: m.icons.map((i) => new URL(i.src, href).pathname), display: m.display };
    });
    check('manifest start_url resolves into the subpath', man.start === SUBPATH, man.start);
    check('manifest scope resolves into the subpath', man.scope === SUBPATH, man.scope);
    check('manifest display is standalone', man.display === 'standalone', man.display);
    for (const ic of man.icons) {
      const st = await page.evaluate((u) => fetch(u).then((r) => r.status), ic);
      check('icon 200: ' + ic.replace(SUBPATH, ''), st === 200, 'status ' + st);
    }
    const fontOk = await page.evaluate((b) => fetch(b + 'fonts/oswald.woff2').then((r) => r.status), BASE);
    check('self-hosted font is served (no CDN dependency)', fontOk === 200, 'status ' + fontOk);

    /* -------------------------------------------------------- persistence */
    section('2. Persistence — the failure that motivated the rebuild');
    await logSet(page, 135, 9);
    let set = await readFirstSet(page);
    check('a logged set reaches IndexedDB', set && set.weight === 135 && set.reps === 9, JSON.stringify(set));
    check('save indicator reports verified', await page.evaluate(() => document.querySelector('#savebar').className.includes('saved')));

    /* The hash is still #/log here, so wait for whichever view is showing —
     * the point of this check is the data, not the route. */
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.view.on', { timeout: 10000 });
    set = await readFirstSet(page);
    check('set survives a page reload', set && set.weight === 135 && set.reps === 9, JSON.stringify(set));
    const survived = await page.evaluate(() => document.querySelector('.setrow input[data-f="weight"]')?.value);
    check('and the reloaded Log screen shows it', survived === '135', 'field showed "' + survived + '"');

    section('3. Survives closing the app (force-quit analogue)');
    await ctx.close();
    ctx = await chromium.launchPersistentContext(profile, {
      executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
      args: ['--no-sandbox'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, serviceWorkers: 'allow'
    });
    page = await ctx.newPage();
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('#v-today.on', { timeout: 10000 });
    set = await readFirstSet(page);
    check('set survives browser close + reopen', set && set.weight === 135 && set.reps === 9, JSON.stringify(set));
    const shown = await page.evaluate(() => {
      const el = document.querySelector('nav.tabs a[data-tab="log"]'); el.click();
      return new Promise((r) => setTimeout(() => r(document.querySelector('.setrow input[data-f="weight"]')?.value), 400));
    });
    check('and the UI shows it back on the Log screen', shown === '135', 'field showed "' + shown + '"');

    /* ------------------------------------------------------------ offline */
    section('4. Airplane mode');
    await ctx.setOffline(true);
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#v-today.on .banner', { timeout: 10000 });
    check('app boots with the network off', true);
    set = await readFirstSet(page);
    check('logged data still present offline', set && set.reps === 9);
    await page.click('nav.tabs a[data-tab="guide"]');
    await page.waitForSelector('.acc', { timeout: 5000 });
    const exCount = await page.evaluate(() => document.querySelectorAll('#v-guide .acc').length);
    check('exercise library renders offline (all 53 exercises)', exCount === 53, 'rendered ' + exCount);
    await ctx.setOffline(false);

    /* ------------------------------------------------- write-failure honesty */
    section('5. Fault injection — the indicator must never lie');
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('#v-today.on');
    await page.evaluate(() => {
      /* Make the read-back return something different from what was written.
       * A build that trusts .put() sails through this; ours must catch it. */
      const realGet = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (...args) {
        const req = realGet.apply(this, args);
        if (this.name === 'dailyLogs') {
          Object.defineProperty(req, 'result', { get: () => ({ date: 'tampered', bodyweightLb: -1 }) });
        }
        return req;
      };
    });
    await page.fill('#bwIn', '265');
    await page.waitForFunction(() => document.querySelector('#savebar')?.classList.contains('error'), null, { timeout: 6000 })
      .then(() => check('a corrupted read-back is caught and surfaced as an error', true))
      .catch(() => check('a corrupted read-back is caught and surfaced as an error', false, 'indicator never went red'));
    const msg = await page.evaluate(() => document.querySelector('#savemsg').textContent);
    check('error text says NOT SAVED, not a success', /NOT SAVED/.test(msg), msg);
    check('error names the actual reason', /verif|match|read-back/i.test(msg), msg);

    /* -------------------------------------------------------------- import */
    section('6. Backup — tolerant paste, legacy migration, merge');
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('#v-today.on');
    const legacy = JSON.stringify({
      start: '2026-08-30',
      logs: { '2026-08-31|upperA': { sets: { pullup: [{ w: '', r: '8', rir: '2', d: true }], dbflat: [{ w: '70', r: '10', rir: '2', d: true }] } } },
      daily: { '2026-08-31': { bw: '269.4', steps: '11200' } },
      templates: { upperA: ['pullup', 'dbflat', 'cablerow'] },
      equip: { bench: 1, cable: 0, machine: 1, bar: 1 }
    });
    const messy = 'my backup from the old app — Aug 31\nkeeping this one\n\n' + legacy + '\n\nthat is everything, remember to weigh in';
    await page.click('nav.tabs a[data-tab="trend"]');
    await page.waitForSelector('#bkTxt');
    page.once('dialog', (d) => d.accept());
    await page.fill('#bkTxt', messy);
    await page.click('#mergeBtn');
    await page.waitForFunction(() => /now holding/.test(document.querySelector('#restoreMsg')?.textContent || ''), null, { timeout: 8000 })
      .then(() => check('legacy backup wrapped in prose imports', true))
      .catch(() => check('legacy backup wrapped in prose imports', false, 'no success message'));

    const after = await page.evaluate(async () => {
      const db = await new Promise((res) => { const r = indexedDB.open('forever-workout'); r.onsuccess = () => res(r.result); });
      const all = (store) => new Promise((res) => {
        const rq = db.transaction(store, 'readonly').objectStore(store).getAll();
        rq.onsuccess = () => res(rq.result);
      });
      const [sessions, daily] = await Promise.all([all('sessions'), all('dailyLogs')]);
      const leg = sessions.find((s) => s.id.startsWith('legacy_'));
      return {
        migrated: !!leg,
        pullupReps: leg && leg.exercises.find((e) => e.exerciseId === 'pullup')?.sets[0]?.reps,
        pullupWeight: leg && leg.exercises.find((e) => e.exerciseId === 'pullup')?.sets[0]?.weight,
        bw: (daily.find((d) => d.date === '2026-08-31') || {}).bodyweightLb,
        steps: (daily.find((d) => d.date === '2026-08-31') || {}).steps,
        keptOriginal: sessions.some((s) => (s.exercises || []).some((e) => (e.sets || []).some((x) => x && x.reps === 9)))
      };
    });
    check('legacy session migrated', after.migrated);
    check('legacy reps preserved as numbers', after.pullupReps === 8, String(after.pullupReps));
    check('bodyweight-only set kept as BW (null weight)', after.pullupWeight === null, String(after.pullupWeight));
    check('legacy bodyweight migrated', after.bw === 269.4, String(after.bw));
    check('legacy steps migrated', after.steps === 11200, String(after.steps));
    check('MERGE kept the data that was already there', after.keptOriginal === true);

    /* ------------------------------------------------------------ split */
    section('7. The new split');
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('#v-today.on');
    await page.click('nav.tabs a[data-tab="log"]');
    await page.waitForSelector('.pick');
    const picks = await page.evaluate(() => [...document.querySelectorAll('#v-log .pick')].map((b) => b.textContent.trim()));
    check('picker shows the six new sessions', picks.join(',') === 'Chest,Back,Legs,Arms,Cardio,Extra', picks.join(','));
    check('no upper/lower entries remain in the picker', !picks.some((p) => /Up |Lo /.test(p)), picks.join(','));

    /* The Log screen keeps whichever session you picked when you change dates —
     * deliberate, so back-filling a day does not silently switch you. The
     * weekday mapping lives in the schedule, so check that where it lives. */
    const schedule = await page.evaluate(() => {
      document.getElementById('gearBtn').click();
      return new Promise((r) => setTimeout(() => r(
        [...document.querySelectorAll('#v-settings [data-day]')].map((s) => s.value)
      ), 500));
    });
    check('Mon is Chest & Triceps', schedule[1] === 'chestTri', schedule.join(','));
    check('Tue is Back & Biceps', schedule[2] === 'backBi', schedule.join(','));
    check('Wed is Cardio', schedule[3] === 'cardio', schedule.join(','));
    check('Thu is Legs', schedule[4] === 'legs', schedule.join(','));
    check('Fri is Shoulders & Arms', schedule[5] === 'shouldersArms', schedule.join(','));
    check('Sat is Extra', schedule[6] === 'extra', schedule.join(','));
    check('Sun is Cardio', schedule[0] === 'cardio', schedule.join(','));

    await page.click('nav.tabs a[data-tab="log"]');
    await page.waitForSelector('.pick');
    await page.click('.pick[data-sess="chestTri"]');
    await page.waitForTimeout(350);
    let firstEx = await page.evaluate(() => document.querySelector('#v-log .exname')?.textContent || '');
    check('Chest & Triceps leads with DB Flat Press (new set is active)', firstEx === 'DB Flat Press', firstEx);

    await page.click('.pick[data-sess="cardio"]');
    await page.waitForTimeout(350);
    firstEx = await page.evaluate(() => document.querySelector('#v-log .exname')?.textContent || '');
    const cols = await page.evaluate(() =>
      [...document.querySelectorAll('#v-log .colhead span')].slice(0, 4).map((s) => s.textContent.trim()));
    check('Cardio day is the incline treadmill walk', firstEx === 'Incline Treadmill Walk', firstEx);
    check('cardio columns read Incline / Mins / RPE', cols.slice(1).join('/') === 'Incline/Mins/RPE', cols.join('/'));

    await page.fill('.setrow input[data-f="weight"] >> nth=0', '10');
    await page.fill('.setrow input[data-f="reps"] >> nth=0', '35');
    await page.click('.setno >> nth=0');
    await page.waitForTimeout(700);
    const timerShown = await page.evaluate(() => !document.getElementById('timerbar').hidden);
    check('cardio does NOT start a rest timer', timerShown === false);

    const cardioStored = await page.evaluate(async () => {
      const db = await new Promise((res) => { const r = indexedDB.open('forever-workout'); r.onsuccess = () => res(r.result); });
      return await new Promise((res) => {
        const rq = db.transaction('sessions', 'readonly').objectStore('sessions').getAll();
        rq.onsuccess = () => {
          const s = rq.result.find((x) => x.type === 'cardio');
          const ex = s && s.exercises.find((e) => e.exerciseId === 'treadwalk');
          res(ex ? ex.sets[0] : null);
        };
      });
    });
    check('cardio incline stored raw, not unit-converted', cardioStored && cardioStored.weight === 10, JSON.stringify(cardioStored));
    check('cardio minutes stored in the reps field', cardioStored && cardioStored.reps === 35, JSON.stringify(cardioStored));

    /* Optional days: the muted style only applies to a day with nothing logged,
     * so clear today first. */
    await page.evaluate(async () => {
      const db = await new Promise((res) => { const r = indexedDB.open('forever-workout'); r.onsuccess = () => res(r.result); });
      const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
      await new Promise((res) => {
        const t = db.transaction('sessions', 'readwrite');
        const o = t.objectStore('sessions');
        const rq = o.getAll();
        rq.onsuccess = () => { rq.result.filter((s) => s.date === today).forEach((s) => o.delete(s.id)); };
        t.oncomplete = res;
      });
    });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('#v-today.on .banner');
    const bannerBefore = await page.evaluate(() => ({
      cls: document.querySelector('#v-today .banner').className,
      txt: document.querySelector('#v-today .banner .bt').textContent
    }));
    check('an unlogged required day reads as not logged yet',
      /todo/.test(bannerBefore.cls) && /not logged/i.test(bannerBefore.txt), JSON.stringify(bannerBefore));

    const todayDow = await page.evaluate(() => new Date().getDay());
    await page.click('#gearBtn');
    await page.waitForSelector('#v-settings.on [data-optional]', { timeout: 5000 });
    await page.click('[data-optional="' + todayDow + '"]');
    await page.waitForTimeout(400);
    await page.click('nav.tabs a[data-tab="today"]');
    await page.waitForSelector('#v-today.on .banner');
    const bannerAfter = await page.evaluate(() => ({
      cls: document.querySelector('#v-today .banner').className,
      txt: document.querySelector('#v-today .banner .bt').textContent
    }));
    check('marking a day optional stops it reading as missed',
      /rest/.test(bannerAfter.cls) && /optional/i.test(bannerAfter.txt), JSON.stringify(bannerAfter));

    await page.click('#gearBtn');
    await page.waitForSelector('#v-settings.on [data-optional]');
    await page.click('[data-optional="' + todayDow + '"]');
    await page.waitForTimeout(300);

    /* ------------------------------------------------------- migration */
    section('8. Migrating an install that is still on upper/lower');
    await page.evaluate(async () => {
      const db = await new Promise((res) => { const r = indexedDB.open('forever-workout'); r.onsuccess = () => res(r.result); });
      const tx = (store, mode, fn) => new Promise((res, rej) => {
        const t = db.transaction(store, mode); fn(t.objectStore(store));
        t.oncomplete = res; t.onerror = () => rej(t.error);
      });
      /* Rewind this install to look like one seeded before the split changed. */
      await tx('templateSets', 'readwrite', (o) => {
        o.delete('split-v2');
        o.put({ id: 'default', name: 'Upper / Lower', active: true, updatedAt: 1,
                sessions: { upperA: ['pullup', 'dbflat', 'cablerow'], lowerA: ['bss', 'goblet'],
                            upperB: ['pulldown', 'dbincline'], lowerB: ['rdl', 'lunge'], extra: ['pullup'] } });
      });
      await tx('settings', 'readwrite', (o) => {
        o.put({ key: 'week', value: { 0: null, 1: 'upperA', 2: 'lowerA', 3: null, 4: 'upperB', 5: 'lowerB', 6: 'extra' } });
        o.delete('optionalDays');
      });
      await tx('sessions', 'readwrite', (o) => {
        o.put({ id: 'legacy_session_1', date: '2026-09-01', type: 'upperA', label: 'Upper A', modified: false,
                updatedAt: 1, exercises: [{ exerciseId: 'dbflat', name: 'DB Flat Press', targetSets: 4,
                sets: [{ weight: 100, reps: 8, rir: 2, done: true, ts: 1 }] }] });
      });
      await tx('meta', 'readwrite', (o) => o.delete('splitVersion'));
    });

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('#v-today.on', { timeout: 10000 });

    const migrated = await page.evaluate(async () => {
      const db = await new Promise((res) => { const r = indexedDB.open('forever-workout'); r.onsuccess = () => res(r.result); });
      const all = (store) => new Promise((res) => {
        const rq = db.transaction(store, 'readonly').objectStore(store).getAll();
        rq.onsuccess = () => res(rq.result);
      });
      const [sets, settings, sessions] = await Promise.all([all('templateSets'), all('settings'), all('sessions')]);
      const week = (settings.find((r) => r.key === 'week') || {}).value || {};
      return {
        ids: sets.map((t) => t.id).sort(),
        active: (sets.find((t) => t.active) || {}).id,
        oldKept: sets.some((t) => t.id === 'default'),
        week,
        legacySession: !!sessions.find((s) => s.id === 'legacy_session_1'),
        optionalDays: (settings.find((r) => r.key === 'optionalDays') || {}).value
      };
    });
    check('new template set created', migrated.ids.includes('split-v2'), migrated.ids.join(','));
    check('new set is the active one', migrated.active === 'split-v2', String(migrated.active));
    check('OLD Upper / Lower set is kept, not deleted', migrated.oldKept === true);
    check('stored week remapped Mon upperA -> chestTri', migrated.week['1'] === 'chestTri', JSON.stringify(migrated.week));
    check('stored week remapped Thu upperB -> backBi', migrated.week['4'] === 'backBi', JSON.stringify(migrated.week));
    check('stored week remapped Tue lowerA -> legs', migrated.week['2'] === 'legs', JSON.stringify(migrated.week));
    check('rest days preserved through the remap', migrated.week['3'] === null, JSON.stringify(migrated.week));
    check('optionalDays seeded', !!migrated.optionalDays && migrated.optionalDays['0'] === true, JSON.stringify(migrated.optionalDays));
    check('the already-logged upper/lower session survived', migrated.legacySession === true);

    /* An old session must still open, name itself, and not blow up. */
    await page.click('nav.tabs a[data-tab="trend"]');
    await page.waitForSelector('#v-trend.on table.hist', { timeout: 5000 });
    /* Pick the session-log table specifically — the lift-progression table sits
     * above it and also matches table.hist. */
    const histText = await page.evaluate(() => {
      const t = [...document.querySelectorAll('#v-trend table.hist')]
        .find((tb) => /Session/.test(tb.querySelector('thead')?.textContent || ''));
      return t ? t.tBodies[0].textContent : '(session log table not found)';
    });
    check('old session still listed under its real name', /Upper A/.test(histText), histText.slice(0, 140));

    const errsBefore = errors.length;
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('#v-trend [data-open]')].find((b) => b.dataset.open.includes('upperA'));
      if (btn) btn.click();
    });
    await page.waitForTimeout(500);
    page.once('dialog', (d) => d.dismiss());
    await page.evaluate(() => { const b = document.querySelector('#resetBtn'); if (b) b.click(); });
    await page.waitForTimeout(400);
    check('opening a retired session type and tapping Reset does not throw',
      errors.length === errsBefore, errors.slice(errsBefore).join(' | '));
    /* switcher can put the old split back */
    await page.click('#gearBtn');
    await page.waitForSelector('#v-settings.on [data-useset]', { timeout: 5000 });
    const switcherCount = await page.evaluate(() => document.querySelectorAll('#v-settings [data-useset]').length);
    check('template switcher offers the old split as a rollback', switcherCount >= 1, String(switcherCount));

    /* --------------------------------------------------------- calendar */
    section('9. Blocks and live targets');
    await page.click('nav.tabs a[data-tab="plan"]');
    await page.waitForSelector('.blockcard, #addBlock', { timeout: 5000 });
    const blocks = await page.evaluate(() => document.querySelectorAll('#v-plan .blockcard').length);
    check('seed block present and no more than expected', blocks >= 1, String(blocks));
    await page.click('#addBlock');
    await page.waitForSelector('#bSave');
    await page.selectOption('#bType', 'maintain');
    await page.fill('#bLabel', 'Maintenance');
    await page.fill('#bStart', '2026-10-11');
    await page.fill('#bEnd', '2026-10-31');
    await page.click('#bSave');
    await page.waitForFunction((n) => document.querySelectorAll('#v-plan .blockcard').length > n, blocks, { timeout: 6000 })
      .then(() => check('a new block can be added through the UI, no code', true))
      .catch(() => check('a new block can be added through the UI, no code', false));

    const targets = await page.evaluate(async () => {
      const read = () => {
        const el = document.querySelector('#v-today .target .n');
        return el ? el.textContent : null;
      };
      document.querySelector('nav.tabs a[data-tab="today"]').click();
      await new Promise((r) => setTimeout(r, 300));
      const before = read();
      document.querySelector('#bwIn').value = '240';
      document.querySelector('#bwIn').dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 900));
      document.querySelector('nav.tabs a[data-tab="log"]').click();
      document.querySelector('nav.tabs a[data-tab="today"]').click();
      await new Promise((r) => setTimeout(r, 300));
      return { before, after: read() };
    });
    check('calorie target changes when a new bodyweight is logged',
      targets.before !== targets.after && targets.after !== null, JSON.stringify(targets));

    /* ------------------------------------------------------------- paths */
    section('10. No root-absolute asset paths');
    const absolute = await page.evaluate(() =>
      [...document.querySelectorAll('link[href],script[src],img[src]')]
        .map((e) => e.getAttribute('href') || e.getAttribute('src'))
        .filter((v) => v && v.startsWith('/')));
    check('index.html has no leading-slash asset paths', absolute.length === 0, absolute.join(', '));

    section('11. Screenshots');
    for (const tab of ['today', 'log', 'trend', 'plan']) {
      await page.click('nav.tabs a[data-tab="' + tab + '"]');
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(ROOT, 'tools/screenshots', tab + '.png') });
    }
    check('captured iPhone-sized screenshots', true);

  } catch (err) {
    fail++;
    failures.push('harness error: ' + err.message);
    console.log('\n\x1b[31mHARNESS ERROR\x1b[0m ' + err.stack);
  } finally {
    await ctx.close().catch(() => {});
    server.close();
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }

  console.log('\n' + '─'.repeat(60));
  console.log(pass + ' passed, ' + fail + ' failed');
  if (failures.length) { console.log('\nFailures:'); failures.forEach((f) => console.log('  · ' + f)); }
  process.exit(fail ? 1 : 0);
})();
