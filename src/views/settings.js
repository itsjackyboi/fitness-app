import * as state from '../state.js';
import * as db from '../db.js';
import { ACTIVITY_LEVELS, NUTRITION_DEFAULTS, computeTargets } from '../nutrition.js';
import { SESSION_TYPES, SESSION_ORDER, DEFAULT_OPTIONAL_DAYS } from '../data/templates.js';
import { GROUPS, EQNAME } from '../data/exercises.js';
import { today, esc, num, commas } from '../format.js';

let checkResult = null;
let showCustom = false;

const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function render(el, ui) {
  const s = state.get.settings();
  const t = computeTargets({ settings: s, dailyLogs: state.get.dailyLogs(), block: state.currentBlock(today()), date: today() });
  const custom = state.get.customExercises();

  el.innerHTML =
    '<h2 class="sec">Display</h2><div class="card pad">' +
      '<div class="field"><label>Units</label><div class="seg">' +
        ['lb', 'kg'].map((u) => '<button data-units="' + u + '"' + (s.units === u ? ' class="on"' : '') + '>' + u + '</button>').join('') +
      '</div><p class="muted tiny" style="margin:6px 0 0">Everything is stored in pounds; this only changes what you see, so switching never rewrites your history.</p></div>' +
      '<div class="field" style="margin-bottom:0"><label>Theme</label><div class="seg">' +
        [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) =>
          '<button data-theme="' + k + '"' + ((s.theme || 'auto') === k ? ' class="on"' : '') + '>' + l + '</button>').join('') +
      '</div></div>' +
    '</div>' +

    '<h2 class="sec">You</h2><div class="card pad">' +
      (!s.ageConfirmed ? '<div class="notebox warn" style="margin-bottom:10px">Your age is still the default. It feeds directly into the calorie estimate — worth a moment.</div>' : '') +
      '<div class="formgrid">' +
        '<div class="field"><label>Age</label><input type="number" id="sAge" inputmode="numeric" value="' + esc(s.age) + '"></div>' +
        '<div class="field"><label>Height (inches)</label><input type="number" id="sHeight" inputmode="numeric" value="' + esc(s.heightIn) + '"></div>' +
      '</div>' +
      '<div class="field"><label>Activity multiplier</label><select id="sActivity">' +
        ACTIVITY_LEVELS.map((a) => '<option value="' + a.v + '"' + (Number(s.activity) === a.v ? ' selected' : '') + '>×' + a.v + ' — ' + esc(a.label) + '</option>').join('') +
      '</select></div>' +
      '<div class="field"><label>Protein (g per lb)</label><input type="number" id="sProtein" inputmode="decimal" step="0.05" min="0.5" max="1.5" value="' + esc(s.proteinPerLb) + '"></div>' +
      '<div class="formgrid">' +
        '<div class="field"><label>Step target</label><input type="number" id="sStepT" inputmode="numeric" value="' + esc(s.stepTarget) + '"></div>' +
        '<div class="field"><label>Step floor</label><input type="number" id="sStepF" inputmode="numeric" value="' + esc(s.stepFloor) + '"></div>' +
      '</div>' +
      '<div class="notebox" style="margin-bottom:0">Right now that gives <b>' + commas(t.calories) + ' kcal</b> and <b>' + t.protein + ' g protein</b> ' +
        'from ' + t.weightLb + ' lb (estimated maintenance ' + commas(t.tdee) + '). ' +
        'If your weight is not moving the way the block expects after a couple of weeks, the activity multiplier is the dial to turn.</div>' +
    '</div>' +

    '<h2 class="sec">Deficit and surplus</h2><div class="card pad">' +
      '<div class="formgrid">' +
        '<div class="field"><label>Cut (%)</label><input type="number" id="oCut" inputmode="numeric" value="' + Math.round((s.offsets || NUTRITION_DEFAULTS.offsets).cut * -100) + '"></div>' +
        '<div class="field"><label>Bulk (%)</label><input type="number" id="oBulk" inputmode="numeric" value="' + Math.round((s.offsets || NUTRITION_DEFAULTS.offsets).bulk * 100) + '"></div>' +
      '</div>' +
      '<p class="muted tiny" style="margin:0">Applied to your estimated maintenance. Maintain blocks always sit at maintenance. Any single block can override these outright in Plan.</p>' +
    '</div>' +

    '<h2 class="sec">Training week</h2><div class="card pad">' +
      DOW.map((d, i) => {
        const opt = (s.optionalDays || DEFAULT_OPTIONAL_DAYS)[i];
        const type = (s.week || {})[i];
        return '<div class="field"><label>' + d + '</label>' +
          '<div style="display:flex;gap:8px;align-items:center">' +
            '<select data-day="' + i + '" style="flex:1">' +
              '<option value="">Rest</option>' +
              SESSION_ORDER.map((k) => '<option value="' + k + '"' + (type === k ? ' selected' : '') + '>' + esc(SESSION_TYPES[k].full) + '</option>').join('') +
            '</select>' +
            '<button class="chipbtn' + (opt ? ' on' : '') + '" data-optional="' + i + '"' + (type ? '' : ' disabled style="opacity:.35"') + '>Optional</button>' +
          '</div></div>';
      }).join('') +
      '<p class="muted tiny" style="margin:0">This drives the reminder banner on Today. Nothing is enforced — you can log any session on any day. ' +
        'Days marked <b>Optional</b> sit quiet on Today instead of reading as missed.</p>' +
    '</div>' +

    '<h2 class="sec">Rest timer</h2><div class="card pad">' +
      '<div class="row-between" style="margin-bottom:10px"><span>Start the timer automatically when a set is marked done</span>' +
        '<button class="act" id="tAuto">' + (s.autoStartTimer ? 'On' : 'Off') + '</button></div>' +
      '<div class="row-between" style="margin-bottom:10px"><span>Sound at the end of rest</span>' +
        '<button class="act" id="tMute">' + (s.muted ? 'Off' : 'On') + '</button></div>' +
      '<div class="btnrow one"><button class="btn ghost" id="tTest">Test the sound</button></div>' +
      '<p class="muted tiny" style="margin:8px 0 0">The screen is kept awake while the timer runs, so it will not lock between sets. ' +
        'iPhones have no vibration for web apps, so the cue is sound plus the large countdown.</p>' +
    '</div>' +

    '<h2 class="sec">Session template</h2><div class="card pad">' +
      state.get.templateSets().map((t) => '<div class="row-between" style="margin-bottom:8px">' +
        '<span>' + esc(t.name) + (t.active ? ' <span class="muted tiny">in use</span>' : '') + '</span>' +
        (t.active ? '<span class="muted tiny">active</span>' : '<button class="act" data-useset="' + esc(t.id) + '">Use this</button>') +
      '</div>').join('') +
      '<p class="muted tiny" style="margin:6px 0 0">Switching swaps the default lineup behind every session type. ' +
        'Nothing you have already logged changes — past sessions keep the exercises they were logged with.</p>' +
    '</div>' +

    '<h2 class="sec">Your exercises</h2><div class="card pad">' +
      (custom.length ? custom.map((c) => '<div class="row-between" style="margin-bottom:8px"><span>' + esc(c.n) +
        ' <span class="muted tiny">' + esc(c.g) + '</span></span><button class="act danger" data-delex="' + esc(c.id) + '">Remove</button></div>').join('')
        : '<p class="muted" style="margin:0 0 8px">You have not added any of your own yet. The built-in library has ' + Object.keys(state.allExercises()).length + '.</p>') +
      (showCustom ? customForm() : '<div class="btnrow one"><button class="btn ghost" id="addEx">Add a custom exercise</button></div>') +
    '</div>' +

    '<h2 class="sec">Storage</h2><div class="card pad">' +
      '<div class="btnrow one"><button class="btn blue" id="checkBtn">Run a storage check</button></div>' +
      (checkResult ? '<div class="notebox' + (checkResult.ok ? '' : ' warn') + '" style="margin-top:10px">' +
        (checkResult.ok ? '<b>Passed.</b> ' : '<b>FAILED.</b> ') + esc(checkResult.detail) + ' (' + checkResult.ms + 'ms)</div>' : '') +
      '<div class="diag" id="diag">Checking&hellip;</div>' +
      '<p class="muted tiny" style="margin:8px 0 0">This writes a test record, reads it back in a fresh transaction and removes it — the same check every save makes. ' +
        'Run it any time you want to prove persistence still works, not just the day you installed.</p>' +
    '</div>' +

    '<h2 class="sec">Danger zone</h2><div class="card pad">' +
      '<div class="btnrow one"><button class="btn red" id="eraseBtn">Erase everything</button></div>' +
      '<p class="muted tiny" style="margin:8px 0 0">Back up first from the Trend tab. There is no undo.</p>' +
    '</div>';

  wire(el, ui, s);
}

function customForm() {
  return '<div style="border-top:1px solid var(--hair);margin-top:10px;padding-top:10px">' +
    '<div class="field"><label>Name</label><input type="text" id="cName" placeholder="Trap Bar Deadlift"></div>' +
    '<div class="field"><label>Muscle group</label><select id="cGroup">' +
      GROUPS.map((g) => '<option value="' + esc(g) + '">' + esc(g) + '</option>').join('') + '</select></div>' +
    '<div class="field"><label>Equipment</label><div class="equiprow" id="cEq">' +
      Object.keys(EQNAME).map((k) => '<button type="button" class="chipbtn" data-ceq="' + k + '">' + esc(EQNAME[k]) + '</button>').join('') +
    '</div></div>' +
    '<div class="formgrid">' +
      '<div class="field"><label>Sets</label><input type="number" id="cSets" inputmode="numeric" value="3"></div>' +
      '<div class="field"><label>Reps</label><input type="text" id="cReps" value="8-12" placeholder="8-12"></div>' +
    '</div>' +
    '<div class="field"><label>Cue (optional)</label><input type="text" id="cCue" placeholder="One line to remind you"></div>' +
    '<div class="btnrow"><button class="btn ghost" id="cCancel">Cancel</button><button class="btn blue" id="cSave">Add exercise</button></div>' +
  '</div>';
}

function wire(el, ui, s) {
  el.querySelectorAll('[data-units]').forEach((b) => b.onclick = () => state.setSetting('units', b.dataset.units));
  el.querySelectorAll('[data-theme]').forEach((b) => b.onclick = async () => {
    await state.setSetting('theme', b.dataset.theme);
    ui.applyTheme();
  });

  const numField = (id, key, transform) => {
    const inp = el.querySelector(id);
    if (!inp) return;
    inp.onchange = () => {
      const v = num(inp.value);
      if (v === null) return;
      state.setSetting(key, transform ? transform(v) : v);
    };
  };
  const age = el.querySelector('#sAge');
  age.onchange = async () => {
    const v = num(age.value);
    if (v === null || v < 13 || v > 100) { ui.toast('Enter an age between 13 and 100'); return; }
    await state.setSetting('age', v);
    await state.setSetting('ageConfirmed', true);
    ui.toast('Targets updated');
  };
  numField('#sHeight', 'heightIn');
  numField('#sProtein', 'proteinPerLb');
  numField('#sStepT', 'stepTarget');
  numField('#sStepF', 'stepFloor');
  el.querySelector('#sActivity').onchange = (e) => state.setSetting('activity', Number(e.target.value));

  const offsets = () => Object.assign({}, NUTRITION_DEFAULTS.offsets, state.get.settings().offsets || {});
  el.querySelector('#oCut').onchange = (e) => {
    const v = num(e.target.value);
    if (v === null) return;
    state.setSetting('offsets', Object.assign(offsets(), { cut: -Math.abs(v) / 100 }));
  };
  el.querySelector('#oBulk').onchange = (e) => {
    const v = num(e.target.value);
    if (v === null) return;
    state.setSetting('offsets', Object.assign(offsets(), { bulk: Math.abs(v) / 100 }));
  };

  el.querySelectorAll('[data-day]').forEach((sel) => sel.onchange = () => {
    const week = Object.assign({}, state.get.settings().week || {});
    week[sel.dataset.day] = sel.value || null;
    state.setSetting('week', week);
  });
  el.querySelectorAll('[data-optional]').forEach((b) => b.onclick = () => {
    const days = Object.assign({}, state.get.settings().optionalDays || DEFAULT_OPTIONAL_DAYS);
    const i = b.dataset.optional;
    days[i] = !days[i];
    state.setSetting('optionalDays', days);
  });

  el.querySelector('#tAuto').onclick = () => state.setSetting('autoStartTimer', !state.get.settings().autoStartTimer);
  el.querySelector('#tMute').onclick = async () => {
    const next = !state.get.settings().muted;
    await state.setSetting('muted', next);
    if (ui.timer) ui.timer.setMuted(next);
  };
  el.querySelector('#tTest').onclick = () => {
    if (!ui.timer) return;
    ui.timer.setMuted(false);
    ui.timer.testBeep();
    setTimeout(() => ui.timer.setMuted(!!state.get.settings().muted), 800);
    ui.toast('Played the end-of-rest sound');
  };

  const addEx = el.querySelector('#addEx');
  if (addEx) addEx.onclick = () => { showCustom = true; ui.refresh(); };
  const cCancel = el.querySelector('#cCancel');
  if (cCancel) cCancel.onclick = () => { showCustom = false; ui.refresh(); };
  el.querySelectorAll('[data-ceq]').forEach((b) => b.onclick = () => b.classList.toggle('on'));
  const cSave = el.querySelector('#cSave');
  if (cSave) cSave.onclick = async () => {
    const name = el.querySelector('#cName').value.trim();
    if (!name) { ui.toast('Give it a name'); return; }
    const eq = [...el.querySelectorAll('[data-ceq].on')].map((b) => b.dataset.ceq);
    const reps = el.querySelector('#cReps').value.trim();
    const m = reps.match(/(\d+)\s*[-–]\s*(\d+)/);
    const sets = num(el.querySelector('#cSets').value) || 3;
    await state.addCustomExercise({
      n: name, g: el.querySelector('#cGroup').value, eq: eq.length ? eq : ['db'],
      s: sets, lo: m ? +m[1] : 8, hi: m ? +m[2] : 12,
      t: sets + ' × ' + (reps || '8–12'), cue: el.querySelector('#cCue').value.trim(), how: [], miss: ''
    });
    showCustom = false;
    ui.toast(name + ' added to your library');
  };
  el.querySelectorAll('[data-delex]').forEach((b) => b.onclick = async () => {
    if (!confirm('Remove this exercise from your library? Sessions that used it keep their logged sets.')) return;
    await state.deleteCustomExercise(b.dataset.delex);
    ui.toast('Removed');
  });

  el.querySelectorAll('[data-useset]').forEach((b) => b.onclick = async () => {
    await state.activateTemplateSet(b.dataset.useset);
    ui.toast('Template switched');
  });

  el.querySelector('#checkBtn').onclick = async () => {
    checkResult = await db.storageCheck();
    ui.refresh();
    ui.toast(checkResult.ok ? 'Storage check passed' : 'Storage check FAILED');
  };

  db.estimate().then((est) => {
    const d = el.querySelector('#diag');
    if (!d) return;
    const p = state.snapshot().__persist;
    const parts = [];
    if (est && est.usage != null) parts.push('using ' + (est.usage / 1024).toFixed(0) + ' KB of ' + (est.quota / 1048576).toFixed(0) + ' MB');
    parts.push(p && p.persisted ? 'storage marked persistent' : 'persistence not granted (normal on iOS — an installed home-screen app is exempt from eviction anyway)');
    parts.push('standalone: ' + (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone ? 'yes' : 'no'));
    d.textContent = parts.join(' · ');
  });

  el.querySelector('#eraseBtn').onclick = async () => {
    if (prompt('This erases every logged session, bodyweight, step count, block and saved lineup.\n\nType ERASE to confirm.') !== 'ERASE') return;
    await db.clearAll();
    await state.boot();
    ui.toast('Everything erased');
  };
}
