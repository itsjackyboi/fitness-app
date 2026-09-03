import * as state from '../state.js';
import * as backup from '../backup.js';
import * as db from '../db.js';
import { lineChart, attachChart, seriesFromSessions, rollingSeries } from '../charts.js';
import { bodyweightSeries } from '../nutrition.js';
import { GROUPS, isCardio } from '../data/exercises.js';
import { today, fmtShort, esc, num, commas, toDisplayWeight, weightUnit } from '../format.js';

let exSel = null;
let metric = 'e1rm';
let restoreMsg = '';

/* Total minutes logged per cardio session. */
function cardioMinutes(sessions, exerciseId) {
  const out = [];
  sessions.slice().sort((a, b) => (a.date < b.date ? -1 : 1)).forEach((s) => {
    const ex = (s.exercises || []).find((e) => e.exerciseId === exerciseId);
    if (!ex) return;
    const mins = (ex.sets || []).reduce((t, x) => t + (x && num(x.reps) !== null ? num(x.reps) : 0), 0);
    if (mins > 0) out.push({ date: s.date, value: mins });
  });
  return out;
}

function statsHTML() {
  const units = state.get.settings().units;
  const series = bodyweightSeries(state.get.dailyLogs());
  const sessions = state.get.sessions().filter((s) => (s.exercises || []).some((e) => (e.sets || []).some((x) => x && num(x.reps) !== null)));
  let change = '—';
  if (series.length > 1) {
    const first = series[0].value;
    const recent = series.slice(-7);
    const avg = recent.reduce((t, r) => t + r.value, 0) / recent.length;
    const d = avg - first;
    change = (d <= 0 ? '−' : '+') + (Math.round(Math.abs(toDisplayWeight(d, units)) * 10) / 10);
  }
  const steps = state.get.dailyLogs().map((d) => num(d.steps)).filter((v) => v !== null);
  const avgSteps = steps.length ? commas(Math.round(steps.reduce((a, b) => a + b, 0) / steps.length)) : '—';
  return '<div class="stats">' +
    '<div class="stat"><div class="n">' + change + '</div><div class="l">' + weightUnit(units) + ' change</div></div>' +
    '<div class="stat"><div class="n">' + sessions.length + '</div><div class="l">sessions</div></div>' +
    '<div class="stat"><div class="n">' + avgSteps + '</div><div class="l">avg steps</div></div>' +
  '</div>';
}

function bodyweightChart() {
  const units = state.get.settings().units;
  const raw = bodyweightSeries(state.get.dailyLogs()).map((p) => ({ date: p.date, value: toDisplayWeight(p.value, units) }));
  if (raw.length < 2) return '<div class="chartbox"><p class="chart-empty">Log your bodyweight on two or more days and the trend line appears here.</p></div>';
  const avg = rollingSeries(raw, 7);
  return '<div class="chartbox">' + lineChart({ points: avg, raw, unit: weightUnit(units), decimals: 1, id: 'bw' }) +
    '<div class="chlegend"><span><i></i>7-day average</span><span><i class="raw"></i>daily weigh-in</span></div>' +
    '<p class="muted tiny" style="margin:6px 0 0;text-align:center">The average is the only line worth reacting to.</p></div>';
}

function liftHTML() {
  const lib = state.allExercises();
  const ids = Object.keys(lib);
  if (!exSel || !lib[exSel]) exSel = ids[0];
  const units = state.get.settings().units;

  const select = '<select id="exSel">' + GROUPS.map((g) => {
    const gi = ids.filter((id) => lib[id].g === g);
    if (!gi.length) return '';
    return '<optgroup label="' + esc(g) + '">' + gi.map((id) =>
      '<option value="' + esc(id) + '"' + (id === exSel ? ' selected' : '') + '>' + esc(lib[id].n) + '</option>').join('') + '</optgroup>';
  }).join('') + '</select>';

  /* Estimated 1RM and volume are meaningless for a walk, so cardio gets one
   * honest measure: minutes. */
  const cardio = isCardio(exSel);
  const shown = cardio ? 'minutes' : metric;
  const seg = cardio
    ? '<div class="seg" style="margin-top:8px"><button class="on">Minutes</button></div>'
    : '<div class="seg" style="margin-top:8px">' +
      [['e1rm', 'Est. 1RM'], ['top', 'Top set'], ['volume', 'Volume']].map(([k, l]) =>
        '<button data-metric="' + k + '"' + (metric === k ? ' class="on"' : '') + '>' + l + '</button>').join('') + '</div>';

  const pts = cardio
    ? cardioMinutes(state.get.sessions(), exSel)
    : seriesFromSessions(state.get.sessions(), exSel, metric)
        .map((p) => ({ date: p.date, value: metric === 'volume' ? p.value : toDisplayWeight(p.value, units) }));

  const chart = pts.length >= 2
    ? '<div class="chartbox" style="margin-top:8px">' + lineChart({
        points: pts,
        unit: cardio ? 'min' : (metric === 'volume' ? '' : weightUnit(units)),
        decimals: cardio ? 0 : 1, id: 'lift' }) + '</div>'
    : '';

  /* Table view alongside the chart — identity never rests on colour alone. */
  const rows = [];
  state.get.sessions().slice().sort((a, b) => (a.date < b.date ? 1 : -1)).forEach((s) => {
    const ex = (s.exercises || []).find((e) => e.exerciseId === exSel);
    if (!ex) return;
    const valid = (ex.sets || []).filter((x) => x && num(x.reps) !== null);
    if (!valid.length) return;
    const top = valid.reduce((b, x) => {
      const bw = num(b.weight) || 0, xw = num(x.weight) || 0;
      if (xw > bw) return x;
      if (xw === bw && (num(x.reps) || 0) > (num(b.reps) || 0)) return x;
      return b;
    }, valid[0]);
    rows.push({
      date: s.date,
      top,
      vol: valid.reduce((t, x) => t + (num(x.weight) || 0) * (num(x.reps) || 0), 0),
      mins: valid.reduce((t, x) => t + (num(x.reps) || 0), 0)
    });
  });
  let best = -1;
  rows.forEach((r) => {
    /* Best cardio session is the longest one; best lift is the heaviest set. */
    r._s = cardio ? r.mins : (num(r.top.weight) || 0) * 1000 + (num(r.top.reps) || 0);
    if (r._s > best) best = r._s;
  });

  const table = rows.length
    ? '<div class="scroll-x"><table class="hist"><thead><tr><th>Date</th><th>' + (cardio ? 'Best' : 'Top set') + '</th><th>' + (cardio ? 'RPE' : 'RIR') + '</th><th>' + (cardio ? 'Minutes' : 'Volume') + '</th></tr></thead><tbody>' +
      rows.map((r) => {
        /* For cardio the first column is incline or speed, not a load, so it is
         * shown raw and the last column totals minutes rather than volume. */
        const topCell = cardio
          ? (num(r.top.weight) !== null ? esc(r.top.weight) + ' × ' : '') + esc(r.top.reps) + ' min'
          : (num(r.top.weight) ? esc(toDisplayWeight(r.top.weight, units)) : 'BW') + ' × ' + esc(r.top.reps);
        const lastCell = cardio
          ? commas(r.mins) + ' min'
          : (r.vol ? commas(Math.round(r.vol)) : '—');
        return '<tr><td>' + fmtShort(r.date) + '</td>' +
          '<td class="' + (r._s === best ? 'pr' : '') + '">' + topCell + (r._s === best ? ' &#9733;' : '') + '</td>' +
          '<td>' + (r.top.rir != null ? esc(r.top.rir) : '—') + '</td>' +
          '<td>' + lastCell + '</td></tr>';
      }).join('') +
      '</tbody></table></div><p class="muted tiny" style="margin:7px 0 0">' +
      (cardio ? '&#9733; = your longest session so far.' : '&#9733; = your best set so far. Volume is weight × reps across all sets.') + '</p>'
    : '<p class="muted" style="margin:8px 0 0">No sets logged for this lift yet.</p>';

  return select + seg + chart + table;
}

function sessionHistory() {
  const rows = state.get.sessions()
    .filter((s) => (s.exercises || []).some((e) => (e.sets || []).some((x) => x && num(x.reps) !== null)))
    .sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 60);
  if (!rows.length) return '<p class="muted">Nothing logged yet.</p>';
  return '<div class="scroll-x"><table class="hist"><thead><tr><th>Date</th><th>Session</th><th>Sets</th><th></th></tr></thead><tbody>' +
    rows.map((s) => {
      const n = (s.exercises || []).reduce((t, e) => t + (e.sets || []).filter((x) => x && num(x.reps) !== null).length, 0);
      return '<tr><td>' + fmtShort(s.date) + '</td><td>' + esc(s.label || s.type) + (s.modified ? ' *' : '') +
        '</td><td>' + n + '</td><td><button class="act" data-open="' + esc(s.date) + '|' + esc(s.type) + '">Open</button></td></tr>';
    }).join('') + '</tbody></table></div>' +
    '<p class="muted tiny" style="margin:7px 0 0">* = you swapped something that day.</p>';
}

function dataHTML() {
  const counts = backup.countRecords(state.exportData());
  const any = counts.sessions || counts.days;
  return '<div class="savedbox' + (any ? '' : ' empty') + '"><b>Stored right now</b>' +
    (any ? counts.sessions + ' session' + (counts.sessions === 1 ? '' : 's') + ', ' +
           counts.sets + ' logged set' + (counts.sets === 1 ? '' : 's') + ', ' +
           counts.days + ' day' + (counts.days === 1 ? '' : 's') + ' of bodyweight and steps.'
         : 'Nothing logged yet.') + '</div>' +
    '<div class="btnrow"><button class="btn blue" id="copyBtn">Copy backup text</button>' +
      '<button class="btn ghost" id="fileBtn">Download file</button></div>' +
    '<div class="btnrow"><button class="btn ghost" id="csvSets">Sets CSV</button>' +
      '<button class="btn ghost" id="csvDaily">Daily CSV</button></div>' +
    '<p class="muted tiny" style="margin:10px 0 6px">Paste one or more saved backups below — headings, dates or notes around them are fine, and backups from the previous app work too. ' +
      '<b>Merge in</b> combines them with what&rsquo;s already here; <b>Replace all</b> wipes everything first.</p>' +
    '<textarea class="bktxt" id="bkTxt" spellcheck="false" placeholder="Paste your saved backup text here, then tap Merge in."></textarea>' +
    '<div class="btnrow"><button class="btn blue" id="mergeBtn">Merge in</button>' +
      '<button class="btn ghost" id="replaceBtn">Replace all</button></div>' +
    '<div class="muted" id="restoreMsg" style="margin:4px 0 0;font-size:12.5px">' + restoreMsg + '</div>' +
    '<div class="btnrow one"><button class="btn ghost" id="importFile">Restore from a file</button></div>' +
    '<input type="file" id="fileIn" accept=".json,application/json,text/plain" style="display:none">';
}

export default function render(el, ui) {
  el.innerHTML =
    '<h2 class="sec">Where you are</h2>' + statsHTML() +
    '<h2 class="sec">Bodyweight</h2>' + bodyweightChart() +
    '<h2 class="sec">Lift progression</h2>' + liftHTML() +
    '<h2 class="sec">Session log</h2>' + sessionHistory() +
    '<h2 class="sec">Your data</h2>' + dataHTML();

  attachChart(el);

  const sel = el.querySelector('#exSel');
  if (sel) sel.onchange = () => { exSel = sel.value; ui.refresh(); };
  el.querySelectorAll('[data-metric]').forEach((b) => b.onclick = () => { metric = b.dataset.metric; ui.refresh(); });
  el.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => {
    const [date, type] = b.dataset.open.split('|');
    ui.date = date; ui.sessionType = type; ui.go('log');
  });

  const text = () => JSON.stringify(backup.buildExport(state.exportData()), null, 2);

  el.querySelector('#copyBtn').onclick = async () => {
    const t = text();
    const ta = el.querySelector('#bkTxt');
    ta.value = t;
    let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (_) {}
    if (!ok) { try { ta.focus(); ta.setSelectionRange(0, ta.value.length); ok = document.execCommand('copy'); } catch (_) {} }
    ui.toast(ok ? 'Backup copied — paste it into your notes' : 'Select the text in the box and copy it');
  };
  /* Downloads are unreliable inside an installed iOS PWA, which is exactly why
   * copy-to-clipboard above is the primary path and this is the alternate. */
  const download = (name, body, mime) => {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([body], { type: mime }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      ui.toast('If no file appeared, use Copy backup text');
    } catch (_) { ui.toast('Download blocked here — use Copy backup text'); }
  };
  el.querySelector('#fileBtn').onclick = () => download(backup.exportFilename('json'), text(), 'application/json');
  el.querySelector('#csvSets').onclick = () => download('sets-' + today() + '.csv', backup.setsCSV(state.get.sessions()), 'text/csv');
  el.querySelector('#csvDaily').onclick = () => download('daily-' + today() + '.csv', backup.dailyCSV(state.get.dailyLogs()), 'text/csv');

  async function restore(mode) {
    const raw = el.querySelector('#bkTxt').value.trim();
    if (!raw) { restoreMsg = '<span style="color:var(--red)">Paste a backup into the box first.</span>'; ui.refresh(); return; }
    const parsed = backup.parseBackup(raw);
    if (!parsed.ok) { restoreMsg = '<span style="color:var(--red)">' + esc(parsed.message) + '</span>'; ui.refresh(); return; }
    const totals = parsed.backups.reduce((t, b) => t + b.counts.total, 0);
    const kinds = parsed.backups.map((b) => b.format === 'legacy' ? 'one from the old app' : 'one current').join(', ');
    if (mode === 'replace') {
      const answer = prompt('This erases everything currently stored and loads only what is in the box (' +
        totals + ' records: ' + kinds + ').\n\nType REPLACE to confirm.');
      if (answer !== 'REPLACE') { restoreMsg = 'Replace cancelled — nothing changed.'; ui.refresh(); return; }
    } else if (!confirm('Merge ' + parsed.backups.length + ' backup' + (parsed.backups.length === 1 ? '' : 's') +
        ' (' + totals + ' records: ' + kinds + ') into what you already have?')) { return; }

    try {
      let data = mode === 'replace' ? backup.emptyLike() : state.exportData();
      parsed.backups.forEach((b) => { data = backup.mergeData(data, b.data, { includeSettings: mode === 'replace' }); });
      if (mode === 'replace') await state.replaceAll(data); else await state.writeMerged(data);
      const after = backup.countRecords(state.exportData());
      restoreMsg = '<span style="color:var(--green)">Loaded ' + parsed.backups.length + ' backup' +
        (parsed.backups.length === 1 ? '' : 's') + (parsed.skipped ? ' (' + parsed.skipped + ' block(s) skipped)' : '') +
        ' — now holding ' + after.sessions + ' sessions, ' + after.sets + ' sets, ' + after.days + ' days of bodyweight.</span>';
    } catch (err) {
      restoreMsg = '<span style="color:var(--red)">Restore failed: ' + esc(err.message) + '. Nothing was reported as saved that was not.</span>';
    }
    ui.refresh();
  }
  el.querySelector('#mergeBtn').onclick = () => restore('merge');
  el.querySelector('#replaceBtn').onclick = () => restore('replace');
  el.querySelector('#importFile').onclick = () => el.querySelector('#fileIn').click();
  el.querySelector('#fileIn').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => { el.querySelector('#bkTxt').value = r.result; restore('merge'); };
    r.readAsText(f);
    e.target.value = '';
  };
}
