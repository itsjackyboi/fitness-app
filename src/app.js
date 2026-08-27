/* Shell: boot, routing, the save indicator, and the rest timer chrome. */

import * as db from './db.js';
import * as state from './state.js';
import { createTimer, fmtClock } from './timer.js';
import { today, esc } from './format.js';
import { currentBlockLine } from './views/today.js';

import renderToday from './views/today.js';
import renderLog from './views/log.js';
import renderTrend from './views/trend.js';
import renderGuide from './views/guide.js';
import renderPlan from './views/plan.js';
import renderSettings from './views/settings.js';

const VIEWS = {
  today: { el: 'v-today', render: renderToday },
  log: { el: 'v-log', render: renderLog },
  trend: { el: 'v-trend', render: renderTrend },
  guide: { el: 'v-guide', render: renderGuide },
  plan: { el: 'v-plan', render: renderPlan },
  settings: { el: 'v-settings', render: renderSettings }
};

export const ui = {
  date: today(),
  sessionType: null,
  route: 'today',
  toast,
  go,
  refresh,
  startRest,
  timer: null
};

/* ------------------------------------------------------------------ toast */
let toastTimer = null;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ------------------------------------------------------------ save status */
function paintSaveStatus(s) {
  const bar = document.getElementById('savebar');
  const msg = document.getElementById('savemsg');
  if (!bar) return;
  bar.classList.remove('saving', 'saved', 'error');
  if (s.state === 'saving') {
    bar.classList.add('saving');
    msg.textContent = 'Saving…';
  } else if (s.state === 'saved') {
    bar.classList.add('saved');
    msg.textContent = 'Saved and verified at ' +
      new Date(s.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } else if (s.state === 'error') {
    bar.classList.add('error');
    /* Never a vague failure — the actual reason, and a way out. */
    msg.textContent = 'NOT SAVED — ' + (s.message || 'unknown error');
  } else {
    msg.textContent = 'Ready';
  }
}

/* ------------------------------------------------------------------ route */
function currentRoute() {
  const h = (location.hash || '').replace(/^#\/?/, '').split('?')[0];
  return VIEWS[h] ? h : 'today';
}

function go(route) {
  if (location.hash !== '#/' + route) location.hash = '#/' + route;
  else applyRoute();
}

function applyRoute() {
  const route = currentRoute();
  ui.route = route;
  Object.entries(VIEWS).forEach(([name, v]) => {
    document.getElementById(v.el).classList.toggle('on', name === route);
  });
  document.querySelectorAll('nav.tabs a').forEach((a) => {
    a.classList.toggle('on', a.dataset.tab === route);
  });
  refresh();
  window.scrollTo(0, 0);
}

/* Re-render the visible view only — the others redraw when they're shown. */
function refresh() {
  const v = VIEWS[ui.route];
  if (!v) return;
  const el = document.getElementById(v.el);
  try {
    v.render(el, ui);
  } catch (err) {
    el.innerHTML = '<div class="alertbox"><b>This screen failed to draw</b>' +
      esc(err && err.message ? err.message : String(err)) +
      '<br><br>Your logged data is unaffected — it lives in the database, not the screen. ' +
      'Try another tab, or reload.</div>';
    console.error(err);
  }
  paintBlockLine();
}

function paintBlockLine() {
  const line = document.getElementById('blockline');
  const bar = document.getElementById('blockbar');
  if (!line) return;
  const info = currentBlockLine(today());
  line.innerHTML = info.html;
  bar.style.width = Math.round((info.pct || 0) * 100) + '%';
}

/* ------------------------------------------------------------------ timer */
function paintTimer(left, total, label) {
  const bar = document.getElementById('timerbar');
  if (!ui.timer || !ui.timer.isRunning()) { bar.hidden = true; return; }
  bar.hidden = false;
  document.getElementById('tnum').textContent = fmtClock(left);
  document.getElementById('tlab').textContent = label || 'Rest';
  bar.classList.toggle('low', left <= 10);
}

function startRest(seconds, label) {
  if (!ui.timer) return;
  ui.timer.start(seconds, label);
  paintTimer(seconds, seconds, label);
}

function setupTimer() {
  ui.timer = createTimer({
    onTick: paintTimer,
    onEnd: () => {
      document.getElementById('timerbar').hidden = true;
      toast('Rest done — next set');
    },
    onWakeChange: (held) => {
      const el = document.getElementById('twake');
      if (el) el.hidden = !held;
    }
  });
  ui.timer.setMuted(!!state.get.settings().muted);
  document.getElementById('tskip').onclick = () => { ui.timer.stop(); document.getElementById('timerbar').hidden = true; };
  document.getElementById('tplus').onclick = () => ui.timer.adjust(30);
  document.getElementById('tminus').onclick = () => ui.timer.adjust(-30);
  if (ui.timer.resume()) paintTimer(ui.timer.remaining(), ui.timer.total(), ui.timer.label());
}

/* ------------------------------------------------------------------- boot */
function applyTheme() {
  const t = state.get.settings().theme || 'auto';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}
ui.applyTheme = applyTheme;

async function boot() {
  db.onSaveStatus(paintSaveStatus);

  try {
    await state.boot();
  } catch (err) {
    document.querySelector('main').innerHTML =
      '<div class="alertbox"><b>Storage is not available</b>' +
      esc(err && err.message ? err.message : String(err)) +
      '<br><br>Nothing logged here would be saved, so the app has stopped rather than pretend otherwise. ' +
      'This usually means private browsing, or storage blocked for this site.</div>';
    paintSaveStatus({ state: 'error', message: 'database unavailable' });
    return;
  }

  applyTheme();
  db.requestPersistence().then((r) => {
    state.snapshot().__persist = r;
  });

  setupTimer();
  state.subscribe(() => { refresh(); });
  window.addEventListener('hashchange', applyRoute);

  document.getElementById('gearBtn').onclick = () => go('settings');
  document.getElementById('backupNow').onclick = () => go('trend');

  /* Flush any debounced edit before the app can be backgrounded or closed. */
  const flush = () => { state.flush(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);

  applyRoute();
  registerSW();
}

/* ------------------------------------------------------------------- s.w. */
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  /* Relative registration + relative scope: correct at /fitness-app/ and at a
   * domain root alike. A leading slash here is the classic subpath bug. */
  navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      if (!sw) return;
      sw.addEventListener('statechange', () => {
        /* Only offer the reload — never take one mid-workout. */
        if (sw.state === 'installed' && navigator.serviceWorker.controller) showUpdateChip(reg);
      });
    });
  }).catch((err) => console.warn('service worker registration failed', err));
}

function showUpdateChip(reg) {
  if (document.getElementById('updateChip')) return;
  const chip = document.createElement('button');
  chip.id = 'updateChip';
  chip.className = 'toast show';
  chip.style.pointerEvents = 'auto';
  chip.style.bottom = 'calc(140px + env(safe-area-inset-bottom))';
  chip.textContent = 'Update available — tap to reload';
  chip.onclick = () => {
    if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    location.reload();
  };
  document.body.appendChild(chip);
}

boot();
