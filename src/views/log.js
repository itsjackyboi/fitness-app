import * as state from '../state.js';
import { SESSION_TYPES, ALL_SESSION_TYPES, SESSION_ORDER } from '../data/templates.js';
import { EQNAME, TOGGLEABLE_EQ, GROUPS, repsPart, equipmentLabel, TIME_BASED, columnsFor, hasCustomColumns } from '../data/exercises.js';
import { activeBlock, isDeloadWindow } from '../blocks.js';
import { today, fmtShort, esc, num, toDisplayWeight, fromDisplayWeight, weightUnit } from '../format.js';

/* Which kebab menus / swap pickers are open. Kept out of the store because it
 * is view state, not data — it should not survive a reload or reach a backup. */
/* Sessions logged under the old upper/lower split are still reachable from
 * Trend -> Open, so every label lookup has to tolerate a retired type. */
function typeInfo(type) {
  return ALL_SESSION_TYPES[type] || { n: type, full: String(type || 'Session'), sub: '' };
}

const openMenus = new Set();
const openSwap = new Set();
let restOfferFor = null;

/* Beat, match or fall short of last time — shown the moment a rep is typed. */
function direction(cur, prev, units) {
  if (!prev || num(prev.reps) === null) return '';
  const r = num(cur.reps);
  if (r === null) return '';
  const w1 = num(cur.weight) || 0, w0 = num(prev.weight) || 0;
  if (w1 > w0) return 'up';
  if (w1 < w0) return 'down';
  const p = num(prev.reps);
  return r > p ? 'up' : r < p ? 'down' : 'same';
}
const ARROW = { up: '▲', down: '▼', same: '=' };

function optionsHTML(exclude, current, date) {
  const lib = state.allExercises();
  return GROUPS.map((g) => {
    const ids = Object.keys(lib).filter((id) => lib[id].g === g &&
      (id === current || (!exclude.includes(id) && state.isAvailable(id, date))));
    if (!ids.length) return '';
    return '<optgroup label="' + esc(g) + '">' + ids.map((id) =>
      '<option value="' + esc(id) + '"' + (id === current ? ' selected' : '') + '>' +
      esc(lib[id].n) + ' — ' + esc(equipmentLabel(id) || (lib[id].eq || []).map((t) => EQNAME[t] || t).join(' · ')) +
      '</option>').join('') + '</optgroup>';
  }).join('');
}

function pickerHTML(ui) {
  return '<div class="picker">' + SESSION_ORDER.map((k) =>
    '<button class="pick' + (ui.sessionType === k ? ' on' : '') +
    (state.sessionComplete(ui.date, k) ? ' done' : '') + '" data-sess="' + k + '">' +
    esc(SESSION_TYPES[k].n) + '<span class="dot"></span></button>').join('') + '</div>';
}

function equipHTML(date) {
  const avail = state.equipmentOn(date);
  return '<div class="equiprow">' + TOGGLEABLE_EQ.map((k) =>
    '<button class="chipbtn ' + (avail[k] ? 'on' : 'off') + '" data-eq="' + k + '">' +
    esc(EQNAME[k]) + '</button>').join('') + '</div>' +
    '<p class="muted tiny" style="margin:6px 0 0">Tap anything that&rsquo;s taken or broken. Swap menus stop offering it.</p>';
}

function exerciseCard(id, pos, plan, ui) {
  const lib = state.exercise(id);
  if (!lib) return '';
  const date = ui.date, type = ui.sessionType;
  const units = state.get.settings().units;
  const u = weightUnit(units);
  const session = state.findSession(date, type);
  const nsets = state.targetSets(date, type, id);
  const last = state.lastLoggedFor(id, session ? session.id : null);
  const menu = openMenus.has(id), swap = openSwap.has(id);
  const gone = state.missingEquipment(id, date).map((t) => EQNAME[t]);
  const timeBased = TIME_BASED.has(id);
  const cols = columnsFor(id, u);
  const customCols = hasCustomColumns(id);

  const lastLine = last
    ? '<div class="exlast">Last <b>' + fmtShort(last.date) + '</b> — ' +
      last.sets.filter((x) => x && num(x.reps) !== null).map((x) => {
        const w = customCols
          ? (num(x.weight) !== null ? esc(x.weight) : '')
          : (num(x.weight) ? esc(toDisplayWeight(x.weight, units)) : 'BW');
        return (w === '' ? '' : w + '×') + esc(x.reps) + (x.rir != null ? ' @' + esc(x.rir) : '');
      }).join('  ·  ') + '</div>'
    : '<div class="exlast">No history yet — this session sets your baseline.</div>';

  const rows = Array.from({ length: nsets }, (_, i) => {
    const cur = state.getSet(date, type, id, i) || { weight: null, reps: null, rir: null, done: false };
    const prev = last && last.sets[i] ? last.sets[i] : null;
    const dir = direction(cur, prev, units);
    const wPlaceholder = prev && num(prev.weight) !== null
      ? esc(customCols ? prev.weight : toDisplayWeight(prev.weight, units))
      : cols[0];
    const rPlaceholder = prev && prev.reps != null ? esc(prev.reps) : (lib.lo + '-' + lib.hi);
    return '<div class="setrow">' +
      '<button class="setno' + (cur.done ? ' done' : '') + '" data-done="' + esc(id) + '" data-i="' + i + '" aria-label="Mark set ' + (i + 1) + ' done">' + (i + 1) + '</button>' +
      '<input type="number" inputmode="decimal" step="0.5" data-x="' + esc(id) + '" data-i="' + i + '" data-f="weight" value="' +
        (cur.weight != null ? esc(toDisplayWeight(cur.weight, units)) : '') + '" placeholder="' + wPlaceholder + '" aria-label="Weight">' +
      '<input type="number" inputmode="numeric" data-x="' + esc(id) + '" data-i="' + i + '" data-f="reps" value="' +
        (cur.reps != null ? esc(cur.reps) : '') + '" placeholder="' + rPlaceholder + '" aria-label="' + esc(cols[1]) + '">' +
      '<input type="number" inputmode="numeric" data-x="' + esc(id) + '" data-i="' + i + '" data-f="rir" value="' +
        (cur.rir != null ? esc(cur.rir) : '') + '" placeholder="' + (prev && prev.rir != null ? esc(prev.rir) : '—') + '" aria-label="' + esc(cols[2]) + '">' +
      '<div class="chip ' + dir + '">' + (ARROW[dir] || '') + '</div>' +
    '</div>';
  }).join('');

  const offer = restOfferFor === id
    ? '<div class="restoffer"><button data-rest="' + esc(id) + '">Rest ' +
      Math.floor(state.restFor(id) / 60) + ':' + String(state.restFor(id) % 60).padStart(2, '0') + '</button>' +
      '<button class="alt" data-rest-dismiss>Skip</button></div>'
    : '';

  return '<div class="card">' +
    '<div class="exhead">' +
      '<div class="exname">' + esc(lib.n) + '</div>' +
      '<div class="extarget">' + nsets + ' × ' + esc(repsPart(id) || lib.lo + '–' + lib.hi) + '</div>' +
      '<button class="kebab' + (menu ? ' on' : '') + '" data-menu="' + esc(id) + '" aria-label="Options">&#8942;</button>' +
    '</div>' +
    (menu ? '<div class="actions">' +
      '<button class="act" data-mv="' + esc(id) + '" data-dir="-1"' + (pos === 0 ? ' disabled' : '') + '>&uarr; Up</button>' +
      '<button class="act" data-mv="' + esc(id) + '" data-dir="1"' + (pos === plan.length - 1 ? ' disabled' : '') + '>&darr; Down</button>' +
      '<button class="act" data-setc="' + esc(id) + '" data-d="-1">&minus; Set</button>' +
      '<button class="act" data-setc="' + esc(id) + '" data-d="1">&plus; Set</button>' +
      '<button class="act" data-swap="' + esc(id) + '">&rlarr; Swap</button>' +
      '<button class="act danger" data-rm="' + esc(id) + '">&times; Remove</button>' +
    '</div>' : '') +
    (swap ? '<div class="swapbox"><label>Replace with</label>' +
      '<select data-swapsel="' + esc(id) + '">' + optionsHTML(plan, id, date) + '</select></div>' : '') +
    (gone.length ? '<div class="warn">' + esc(gone.join(' and ')) + ' marked unavailable today — tap &#8942; to swap this out.</div>' : '') +
    '<div class="excue">' + esc(lib.cue) + (timeBased ? ' <b>Log seconds in the reps column.</b>' : '') + '</div>' +
    lastLine +
    '<div class="colhead"><span>Set</span><span>' + esc(cols[0]) + '</span><span>' + esc(cols[1]) + '</span><span>' + esc(cols[2]) + '</span><span></span></div>' +
    rows + offer +
  '</div>';
}

export default function render(el, ui) {
  if (!ui.sessionType) {
    const week = state.get.settings().week || {};
    ui.sessionType = week[new Date(ui.date + 'T12:00:00').getDay()] || SESSION_ORDER[0];
  }
  const date = ui.date, type = ui.sessionType;
  const plan = state.planFor(date, type);
  const block = activeBlock(state.get.blocks(), date);
  const deload = block && isDeloadWindow(block, date) ? true : false;

  el.innerHTML =
    pickerHTML(ui) +
    '<div class="datebar"><input type="date" id="dateIn" value="' + esc(date) + '">' +
      '<button class="btn ghost" style="width:auto;padding:10px 12px" id="todayBtn">Today</button></div>' +
    '<div class="subhead">' + esc(typeInfo(type).full + (typeInfo(type).sub ? ' · ' + typeInfo(type).sub : '')) +
      (state.isModified(date, type) ? ' <span class="mod">· modified</span>' : '') + '</div>' +
    (deload ? '<div class="notebox warn"><b>Deload window.</b> Drop about a third of your sets and hold the weights. 3&ndash;4 reps in reserve.</div>' : '') +
    '<h2 class="sec">What&rsquo;s available today</h2>' + equipHTML(date) +
    '<h2 class="sec">Session</h2>' +
    (plan.length ? plan.map((id, i) => exerciseCard(id, i, plan, ui)).join('')
                 : '<p class="muted">No exercises for today. Add one below, or reset to your template.</p>') +
    '<div class="addbox"><label for="addSel">Add an exercise to today</label>' +
      '<select id="addSel"><option value="">Choose an exercise&hellip;</option>' + optionsHTML(plan, null, date) + '</select></div>' +
    '<div class="btnrow"><button class="btn ghost" id="resetBtn">Reset to template</button>' +
      '<button class="btn ghost" id="defBtn">Save as my default</button></div>' +
    '<div class="btnrow"><button class="btn ghost" id="clearBtn">Clear day</button>' +
      '<button class="btn blue" id="doneBtn">Mark complete</button></div>';

  wire(el, ui, date, type, plan);
}

function wire(el, ui, date, type, plan) {
  const units = state.get.settings().units;

  el.querySelectorAll('[data-sess]').forEach((b) => b.onclick = () => {
    ui.sessionType = b.dataset.sess; openMenus.clear(); openSwap.clear(); restOfferFor = null; ui.refresh();
  });
  el.querySelector('#dateIn').onchange = (e) => {
    ui.date = e.target.value || today(); openMenus.clear(); openSwap.clear(); restOfferFor = null; ui.refresh();
  };
  el.querySelector('#todayBtn').onclick = () => {
    ui.date = today(); openMenus.clear(); openSwap.clear(); restOfferFor = null; ui.refresh();
  };
  el.querySelectorAll('[data-eq]').forEach((b) => b.onclick = async () => {
    const k = b.dataset.eq;
    const now = state.equipmentOn(date)[k];
    await state.setEquipment(date, k, !now);
    ui.toast(now ? EQNAME[k] + ' marked unavailable' : EQNAME[k] + ' back in play');
  });

  el.querySelectorAll('[data-menu]').forEach((b) => b.onclick = () => {
    const id = b.dataset.menu;
    if (openMenus.has(id)) { openMenus.delete(id); openSwap.delete(id); } else openMenus.add(id);
    ui.refresh();
  });
  el.querySelectorAll('[data-swap]').forEach((b) => b.onclick = () => {
    const id = b.dataset.swap;
    openSwap.has(id) ? openSwap.delete(id) : openSwap.add(id);
    ui.refresh();
  });
  el.querySelectorAll('[data-swapsel]').forEach((sel) => sel.onchange = async () => {
    const oldId = sel.dataset.swapsel, newId = sel.value;
    if (!newId || oldId === newId) return;
    await state.mutatePlan(date, type, (ids) => { const i = ids.indexOf(oldId); if (i > -1) ids[i] = newId; return ids; });
    openMenus.delete(oldId); openSwap.delete(oldId);
    ui.toast(state.exercise(oldId).n + ' → ' + state.exercise(newId).n);
  });
  el.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.rm;
    await state.mutatePlan(date, type, (ids) => ids.filter((x) => x !== id));
    openMenus.delete(id); openSwap.delete(id);
    ui.toast(state.exercise(id).n + ' removed from today');
  });
  el.querySelectorAll('[data-mv]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.mv, d = +b.dataset.dir;
    await state.mutatePlan(date, type, (ids) => {
      const i = ids.indexOf(id), j = i + d;
      if (i < 0 || j < 0 || j >= ids.length) return ids;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      return ids;
    });
  });
  el.querySelectorAll('[data-setc]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.setc;
    await state.setTargetSets(date, type, id, state.targetSets(date, type, id) + (+b.dataset.d));
  });

  /* Marking done: immediate verified save, then offer the rest timer. */
  el.querySelectorAll('[data-done]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.done, i = +b.dataset.i;
    const set = await state.toggleDone(date, type, id, i);
    if (set.done) {
      const rest = state.restFor(id);
      const name = state.exercise(id).n;
      /* Cardio entries carry rest 0 — nothing to count down between walks. */
      if (rest <= 0) restOfferFor = null;
      else if (state.get.settings().autoStartTimer) { restOfferFor = null; ui.startRest(rest, name); }
      else restOfferFor = id;
    } else restOfferFor = null;
    ui.refresh();
  });
  el.querySelectorAll('[data-rest]').forEach((b) => b.onclick = () => {
    const id = b.dataset.rest;
    ui.startRest(state.restFor(id), state.exercise(id).n);
    restOfferFor = null; ui.refresh();
  });
  const rd = el.querySelector('[data-rest-dismiss]');
  if (rd) rd.onclick = () => { restOfferFor = null; ui.refresh(); };

  /* Typing: silent debounced save, and the direction chip updates in place so
   * the field keeps focus and the keyboard stays up. */
  el.querySelectorAll('.setrow input').forEach((inp) => {
    inp.oninput = () => {
      const id = inp.dataset.x, i = +inp.dataset.i, f = inp.dataset.f;
      const raw = hasCustomColumns(id);
      const value = (f === 'weight' && !raw) ? fromDisplayWeight(inp.value, units) : num(inp.value);
      const cur = state.setValue(date, type, id, i, f, inp.value === '' ? null : value);
      const session = state.findSession(date, type);
      const last = state.lastLoggedFor(id, session ? session.id : null);
      const prev = last && last.sets[i] ? last.sets[i] : null;
      const dir = direction(cur, prev, units);
      const chip = inp.closest('.setrow').querySelector('.chip');
      chip.className = 'chip ' + dir;
      chip.textContent = ARROW[dir] || '';
    };
  });

  el.querySelector('#addSel').onchange = async (e) => {
    const id = e.target.value;
    if (!id) return;
    await state.mutatePlan(date, type, (ids) => { if (!ids.includes(id)) ids.push(id); return ids; });
    ui.toast(state.exercise(id).n + ' added');
  };
  el.querySelector('#resetBtn').onclick = async () => {
    if (!state.isModified(date, type)) { ui.toast('Already matches your template'); return; }
    if (!confirm('Reset ' + typeInfo(type).full + ' on ' + fmtShort(date) + ' back to your saved template? Sets you already logged are kept.')) return;
    await state.resetToTemplate(date, type);
    ui.toast('Back to your template');
  };
  el.querySelector('#defBtn').onclick = async () => {
    if (!plan.length) { ui.toast('Nothing to save'); return; }
    if (!confirm('Make this the default lineup for every future ' + typeInfo(type).full + '?')) return;
    await state.promoteToTemplate(date, type);
    ui.toast('Saved as your default ' + typeInfo(type).full);
  };
  el.querySelector('#clearBtn').onclick = async () => {
    const s = state.findSession(date, type);
    if (!s) { ui.toast('Nothing logged for this day'); return; }
    if (!confirm('Clear all sets logged for ' + typeInfo(type).full + ' on ' + fmtShort(date) + '? Your exercise swaps are kept.')) return;
    s.exercises.forEach((e) => { e.sets = []; });
    await state.saveSession(s);
    ui.toast('Day cleared');
  };
  el.querySelector('#doneBtn').onclick = async () => {
    const s = state.ensureSession(date, type);
    s.exercises.forEach((e) => {
      for (let i = 0; i < (e.targetSets || 3); i++) {
        if (!e.sets[i]) e.sets[i] = { weight: null, reps: null, rir: null, done: false, ts: null };
        if (num(e.sets[i].reps) !== null) e.sets[i].done = true;
      }
    });
    s.finishedAt = Date.now();
    await state.saveSession(s);
    ui.toast('Session saved');
  };
}
