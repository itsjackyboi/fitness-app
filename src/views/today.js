import * as state from '../state.js';
import { computeTargets, weightTrend, trendNote, bodyweightSeries } from '../nutrition.js';
import { activeBlock, nextBlock, blockProgress, isDeloadWindow, phaseOf, BLOCK_TYPES } from '../blocks.js';
import { PHASE_NOTES, ALL_SESSION_TYPES } from '../data/templates.js';
import { today, fmtLong, fmtShort, dayOfWeek, esc, num, commas, daysBetween, toDisplayWeight, fromDisplayWeight, weightUnit } from '../format.js';

/* Header strip: which block is running and how far in, without opening Plan. */
export function currentBlockLine(date) {
  const blocks = state.get.blocks();
  const b = activeBlock(blocks, date);
  if (b) {
    const p = blockProgress(b, date);
    const deload = isDeloadWindow(b, date);
    return {
      pct: p.pct,
      html: '<b>' + esc(b.label) + '</b> · week ' + p.week + ' of ' + p.totalWeeks +
            ' · day ' + p.day + ' of ' + p.totalDays + (deload ? ' · <b>deload</b>' : '')
    };
  }
  const n = nextBlock(blocks, date);
  if (n) {
    const away = daysBetween(date, n.startDate);
    return { pct: 0, html: 'No block running · <b>' + esc(n.label) + '</b> starts in ' + away + ' day' + (away === 1 ? '' : 's') };
  }
  return { pct: 0, html: 'No block scheduled · <b>add one in Plan</b>' };
}

function scheduledType(date) {
  const week = state.get.settings().week || {};
  return week[dayOfWeek(date)] || null;
}

function isOptionalDay(date) {
  const opt = state.get.settings().optionalDays || {};
  return !!opt[dayOfWeek(date)];
}

/* Tier 1 reminder: derived entirely from local data, needs no setup at all. */
function reminderBanner(date) {
  const type = scheduledType(date);
  if (!type) {
    return '<div class="banner rest"><span class="bdot"></span><div class="btxt">' +
      '<div class="bt">Rest day</div><div class="bs">' + esc(fmtLong(date)) + '</div></div>' +
      '<button class="go" data-go-log>Log anyway</button></div>';
  }
  const label = ALL_SESSION_TYPES[type] ? ALL_SESSION_TYPES[type].full : type;
  const prog = state.sessionProgress(date, type);
  const complete = state.sessionComplete(date, type);
  const optional = isOptionalDay(date);
  /* An optional day is offered, not demanded — it stays muted until you log
   * something, then goes green like any other. */
  let cls = optional ? 'rest' : 'todo';
  let title = optional ? label + ' — optional' : label + ' — not logged yet';
  let sub = esc(fmtLong(date));
  if (complete) { cls = 'done'; title = label + ' — done'; sub = prog.done + ' sets logged'; }
  else if (prog.any) { cls = 'doing'; title = label + ' — in progress'; sub = prog.done + ' of ' + prog.total + ' sets done'; }
  return '<div class="banner ' + cls + '"><span class="bdot"></span><div class="btxt">' +
    '<div class="bt">' + esc(title) + '</div><div class="bs">' + sub + '</div></div>' +
    '<button class="go" data-go-log>' + (complete ? 'Review' : 'Start') + '</button></div>';
}

function targetsCard(date) {
  const settings = state.get.settings();
  const logs = state.get.dailyLogs();
  const block = activeBlock(state.get.blocks(), date);
  const t = computeTargets({ settings, dailyLogs: logs, block, date });

  const basis =
    t.basis === 'avg7' ? '7-day average of ' + t.basisCount + ' weigh-ins' :
    t.basis === 'latest' ? 'your most recent weigh-in' :
    'a default — log your bodyweight to make this yours';

  let notes = '';
  if (!t.hasBlock) notes += '<div class="notebox">No block is running today, so these are maintenance numbers. Add a block in <b>Plan</b> and they follow it.</div>';
  if (t.clamped) notes += '<div class="notebox warn">' + esc(t.clampReason) + '</div>';
  if (t.belowFloor) notes += '<div class="notebox warn">' + esc(t.belowFloorReason) + '</div>';
  if (!t.ageConfirmed) notes += '<div class="notebox warn">Calories are estimated using age <b>' + t.age +
    '</b>, which is a guess. <button class="act" data-go-settings>Set your age</button></div>';

  const trend = weightTrend(bodyweightSeries(logs), date);
  const note = trendNote({ block, trend });
  const dismissedUntil = settings.trendDismissedUntil || '';
  if (note && date > dismissedUntil) {
    notes += '<div class="notebox warn" data-trend><button class="dismiss" data-dismiss-trend aria-label="Dismiss">&times;</button>' +
      esc(note.text) + ' ' + esc(note.advice) + '</div>';
  }

  return notes +
    '<div class="targets">' +
      '<div class="target"><div class="n">' + commas(t.calories) + '</div><div class="l">calories / day</div>' +
        '<div class="sub">' + esc(BLOCK_TYPES[t.blockType] ? BLOCK_TYPES[t.blockType].label : 'Maintain') +
        (t.source === 'override' ? ' · your override' : ' · ' + (t.offsetPct === 0 ? 'at maintenance' : Math.round(Math.abs(t.offsetPct * 100)) + '% ' + (t.offsetPct < 0 ? 'deficit' : 'surplus'))) +
        '</div></div>' +
      '<div class="target"><div class="n">' + t.protein + '<span style="font-size:15px">g</span></div><div class="l">protein / day</div>' +
        '<div class="sub">' + t.proteinPerLb + ' g per lb</div></div>' +
    '</div>' +
    '<p class="muted tiny" style="margin:8px 0 0">Based on ' + esc(basis) + ' (' + t.weightLb + ' lb), ' +
      'height ' + Math.floor(settings.heightIn / 12) + '&prime;' + (settings.heightIn % 12) + '&Prime;, ' +
      'activity &times;' + settings.activity + '. Estimated maintenance ' + commas(t.tdee) + ' kcal. ' +
      'These recalculate every time you log a weight — nothing here is a stored number.</p>';
}

function deloadCard(date) {
  const block = activeBlock(state.get.blocks(), date);
  if (!block || !isDeloadWindow(block, date) || block.deloadDismissed) return '';
  return '<div class="notebox warn"><button class="dismiss" data-dismiss-deload aria-label="Dismiss">&times;</button>' +
    '<b>Deload — final days of this cut.</b> Cut your working sets by about a third and hold the same weights. ' +
    'Keep 3–4 reps in reserve. You are shedding fatigue, not chasing numbers.</div>';
}

function phaseCard(date) {
  const block = activeBlock(state.get.blocks(), date);
  if (!block) return '';
  const phase = phaseOf(block, date);
  const notes = PHASE_NOTES[block.type] || PHASE_NOTES.custom;
  const n = notes && notes[phase];
  if (!n) return '';
  return '<div class="card pad"><div style="font-family:var(--disp);font-weight:700;letter-spacing:.06em;text-transform:uppercase;font-size:14px">' +
    esc(n.h) + '</div><p style="margin:6px 0 0;font-size:13.5px">' + esc(n.p) + '</p>' +
    (n.s ? '<p class="muted" style="margin:5px 0 0">' + esc(n.s) + '</p>' : '') + '</div>';
}

function vitals(date) {
  const settings = state.get.settings();
  const u = weightUnit(settings.units);
  const row = state.dailyLog(date);
  const logs = state.get.dailyLogs();
  const series = bodyweightSeries(logs);
  const recent = series.filter((e) => e.date <= date).slice(-7);
  const avg = recent.length ? recent.reduce((t, r) => t + r.value, 0) / recent.length : null;

  const steps = row ? num(row.steps) : null;
  const t = computeTargets({ settings, dailyLogs: logs, block: activeBlock(state.get.blocks(), date), date });
  const stepHint = steps === null ? '&nbsp;'
    : steps >= t.stepTarget ? '<span style="color:var(--green)">target hit</span>'
    : steps >= t.stepFloor ? '<span style="color:var(--yellow)">floor cleared</span>'
    : '<span style="color:var(--red)">' + commas(t.stepFloor - steps) + ' under floor</span>';

  const bwVal = row && row.bodyweightLb != null ? toDisplayWeight(row.bodyweightLb, settings.units) : '';

  return '<div class="vitals">' +
    '<div class="vital"><label for="bwIn">Bodyweight (' + u + ')</label>' +
      '<input id="bwIn" type="number" inputmode="decimal" step="0.1" value="' + esc(bwVal) + '" placeholder="&mdash;">' +
      '<div class="hint">' + (avg !== null && recent.length > 1 ? '7-day avg ' + (Math.round(toDisplayWeight(avg, settings.units) * 10) / 10) : '&nbsp;') + '</div></div>' +
    '<div class="vital"><label for="stepIn">Steps</label>' +
      '<input id="stepIn" type="number" inputmode="numeric" value="' + esc(row && row.steps != null ? row.steps : '') + '" placeholder="&mdash;">' +
      '<div class="hint">' + stepHint + '</div></div>' +
  '</div>' +
  '<p class="muted tiny" style="margin:6px 0 0">Target ' + commas(t.stepTarget) + ' steps, floor ' + commas(t.stepFloor) + '. Rest days included.</p>';
}

function installHint() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
  if (standalone) return '';
  return '<div class="installhint"><b>Install this</b>In Safari, tap Share, then <b>Add to Home Screen</b>. ' +
    'Installed is not cosmetic here — iOS exempts home-screen web apps from the 7-day storage clean-out that ordinary Safari tabs are subject to. ' +
    'That is what keeps your log from vanishing.</div>';
}

export default function render(el, ui) {
  const date = today();
  el.innerHTML =
    reminderBanner(date) +
    deloadCard(date) +
    '<h2 class="sec">Today&rsquo;s targets</h2>' +
    targetsCard(date) +
    '<h2 class="sec">Daily</h2>' +
    vitals(date) +
    phaseCard(date) +
    installHint();

  const goLog = el.querySelector('[data-go-log]');
  if (goLog) goLog.onclick = () => {
    ui.date = date;
    ui.sessionType = scheduledType(date) || ui.sessionType;
    ui.go('log');
  };
  const goSettings = el.querySelector('[data-go-settings]');
  if (goSettings) goSettings.onclick = () => ui.go('settings');

  const bw = el.querySelector('#bwIn');
  if (bw) bw.oninput = () => {
    const lb = fromDisplayWeight(bw.value, state.get.settings().units);
    state.touchDaily(date, { bodyweightLb: lb });
  };
  const st = el.querySelector('#stepIn');
  if (st) st.oninput = () => state.touchDaily(date, { steps: num(st.value) });

  const dd = el.querySelector('[data-dismiss-deload]');
  if (dd) dd.onclick = async () => {
    const b = activeBlock(state.get.blocks(), date);
    if (b) { b.deloadDismissed = true; await state.saveBlock(b); }
  };
  const dt = el.querySelector('[data-dismiss-trend]');
  if (dt) dt.onclick = async () => {
    const until = new Date(); until.setDate(until.getDate() + 7);
    await state.setSetting('trendDismissedUntil', until.toISOString().slice(0, 10));
    ui.toast('Hidden for a week');
  };
}
