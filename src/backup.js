/* Export and import.
 *
 * Real persistence should make this a safety net rather than a crutch, but it
 * stays because a safety net is worth having. Import is deliberately forgiving:
 * people paste backups with headings above them, notes below them, or several
 * at once, and none of that should cost them their training history.
 */

import { num, iso, esc } from './format.js';
import { STORE_NAMES } from './db.js';
import { ALL_SESSION_TYPES } from './data/templates.js';
import { EXERCISES } from './data/exercises.js';

export const FORMAT = 'forever-workout';
export const FORMAT_VERSION = 1;

/* ------------------------------------------------------------------ extract */

/* Walk the text pulling out every balanced {...} run. Tracks string and escape
 * state so a brace inside a note ("felt like a {beast} today") cannot desync
 * the scanner — the previous build's version counted braces blindly. */
export function extractJSONCandidates(text) {
  const s = String(text || '');
  const out = [];
  let depth = 0, start = -1, inStr = false, escaped = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { if (depth > 0) inStr = true; continue; }
    if (c === '{') { if (depth === 0) start = i; depth++; }
    else if (c === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start > -1) { out.push(s.slice(start, i + 1)); start = -1; }
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ detect */

export function detectFormat(obj) {
  if (!obj || typeof obj !== 'object') return 'unknown';
  if (obj.format === FORMAT && obj.data && typeof obj.data === 'object') return 'current';
  /* A bare data envelope (someone pasted just the inner object). */
  if (Array.isArray(obj.sessions) || Array.isArray(obj.dailyLogs) || Array.isArray(obj.blocks)) return 'bare';
  /* The previous build: logs keyed "YYYY-MM-DD|sessionType". */
  if (obj.logs && typeof obj.logs === 'object' && !Array.isArray(obj.logs)) {
    const keys = Object.keys(obj.logs);
    if (!keys.length && (obj.daily || obj.templates || obj.equip)) return 'legacy';
    if (keys.some((k) => /^\d{4}-\d{2}-\d{2}\|/.test(k))) return 'legacy';
  }
  if (obj.daily && typeof obj.daily === 'object' && obj.equip) return 'legacy';
  return 'unknown';
}

/* ------------------------------------------------------------------ legacy */

function legacySets(arr) {
  return (arr || []).map((x) => ({
    weight: x && x.w !== '' && x.w != null ? num(x.w) : null,
    reps: x && x.r !== '' && x.r != null ? num(x.r) : null,
    rir: x && x.rir !== '' && x.rir != null ? num(x.rir) : null,
    done: !!(x && x.d),
    ts: null
  }));
}

/* Turn a previous-build backup into the current shape. Exercise ids carry over
 * untouched — which is exactly why the library port kept the original keys. */
export function migrateLegacy(obj) {
  const sessions = [];
  const dailyLogs = [];
  const blocks = [];
  const templateSets = [];
  const settings = [];

  for (const [key, L] of Object.entries(obj.logs || {})) {
    if (!L || typeof L !== 'object') continue;
    const [date, type] = key.includes('|') ? key.split('|') : [L.date, L.sess];
    if (!date) continue;
    const kind = ALL_SESSION_TYPES[type] ? type : 'custom';
    const order = Array.isArray(L.plan) && L.plan.length
      ? L.plan.slice()
      : (ALL_SESSION_TYPES[kind] ? ALL_SESSION_TYPES[kind].ex.slice() : []);
    /* Anything with logged sets but missing from the lineup still comes across. */
    const extra = Object.keys(L.sets || {}).filter((id) => !order.includes(id));
    const ids = order.concat(extra);

    const exercises = ids.map((id) => {
      const lib = EXERCISES[id];
      const sc = L.sc && L.sc[id] != null ? L.sc[id] : null;
      return {
        exerciseId: id,
        name: lib ? lib.n : id,
        targetSets: sc != null ? sc : (lib ? lib.s : 3),
        repRange: lib ? [lib.lo, lib.hi] : null,
        note: '',
        sets: legacySets((L.sets || {})[id])
      };
    }).filter((e) => e.sets.length || ids.indexOf(e.exerciseId) < order.length);

    sessions.push({
      id: 'legacy_' + date + '_' + type,
      date,
      type: kind,
      label: ALL_SESSION_TYPES[kind] ? ALL_SESSION_TYPES[kind].full : String(type || 'Session'),
      modified: !!(Array.isArray(L.plan) && L.plan.length),
      startedAt: null,
      finishedAt: null,
      notes: '',
      exercises,
      updatedAt: 0            /* oldest possible, so newer records win a merge */
    });
  }

  for (const [date, v] of Object.entries(obj.daily || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !v) continue;
    const bw = num(v.bw), st = num(v.steps);
    if (bw === null && st === null) continue;
    dailyLogs.push({ date, bodyweightLb: bw, steps: st, updatedAt: 0 });
  }

  if (obj.templates && Object.keys(obj.templates).length) {
    const s = {};
    for (const [k, v] of Object.entries(obj.templates)) if (Array.isArray(v)) s[k] = v.slice();
    if (Object.keys(s).length) {
      templateSets.push({ id: 'legacy-import', name: 'Imported defaults', sessions: s, active: false, updatedAt: 0 });
    }
  }

  if (obj.equip && typeof obj.equip === 'object') {
    settings.push({ key: 'defaultEquipment', value: Object.assign({}, obj.equip) });
  }

  /* `start` was the previous build's only notion of a calendar. Turn it into a
   * real six-week cut block so the history has a phase behind it. */
  if (obj.start && /^\d{4}-\d{2}-\d{2}$/.test(obj.start)) {
    const end = new Date(obj.start + 'T12:00:00');
    end.setDate(end.getDate() + 41);
    blocks.push({
      id: 'legacy_block_' + obj.start,
      type: 'cut',
      label: 'Cut (imported)',
      startDate: obj.start,
      endDate: iso(end),
      calorieOverride: null,
      proteinOverride: null,
      deloadDismissed: false,
      updatedAt: 0
    });
  }

  return { sessions, dailyLogs, blocks, templateSets, settings, exercises: [], equipment: [], meta: [] };
}

/* ------------------------------------------------------------------ parse */

/* An empty data envelope with every store present — used by replace-all. */
export function emptyLike() { return emptyData(); }

function emptyData() {
  const d = {};
  STORE_NAMES.forEach((n) => { d[n] = []; });
  return d;
}

function normaliseData(raw) {
  const d = emptyData();
  STORE_NAMES.forEach((n) => { if (Array.isArray(raw[n])) d[n] = raw[n]; });
  return d;
}

export function countRecords(data) {
  const sets = (data.sessions || []).reduce(
    (t, s) => t + (s.exercises || []).reduce((u, e) => u + (e.sets || []).filter((x) => x && (x.reps != null || x.weight != null)).length, 0), 0);
  return {
    sessions: (data.sessions || []).length,
    sets,
    days: (data.dailyLogs || []).length,
    blocks: (data.blocks || []).length,
    total: STORE_NAMES.reduce((t, n) => t + (data[n] || []).length, 0)
  };
}

/* Returns every backup found in a blob of pasted text, in the order found. */
export function parseBackup(text) {
  const candidates = extractJSONCandidates(text);
  const found = [];
  let skipped = 0;

  for (const c of candidates) {
    let obj;
    try { obj = JSON.parse(c); } catch (_) { skipped++; continue; }
    const kind = detectFormat(obj);
    if (kind === 'current') found.push({ format: 'current', data: normaliseData(obj.data), exportedAt: obj.exportedAt || null });
    else if (kind === 'bare') found.push({ format: 'current', data: normaliseData(obj), exportedAt: null });
    else if (kind === 'legacy') found.push({ format: 'legacy', data: migrateLegacy(obj), exportedAt: null });
    else skipped++;
  }

  found.forEach((f) => { f.counts = countRecords(f.data); });

  return {
    backups: found,
    skipped,
    candidates: candidates.length,
    ok: found.length > 0,
    message: found.length
      ? 'Found ' + found.length + ' backup' + (found.length === 1 ? '' : 's') +
        (skipped ? ' (' + skipped + ' other block' + (skipped === 1 ? '' : 's') + ' ignored)' : '')
      : candidates.length
        ? 'Found ' + candidates.length + ' block' + (candidates.length === 1 ? '' : 's') +
          ' of text but none were backups. If it was copied in pieces, check the very end has a closing brace.'
        : 'No backup found in that text. A backup starts with { and ends with a matching }.'
  };
}

/* ------------------------------------------------------------------ merge */

const KEY_OF = {
  sessions: 'id', dailyLogs: 'date', exercises: 'id', templateSets: 'id',
  blocks: 'id', equipment: 'date', settings: 'key', meta: 'key'
};

function newer(a, b) {
  return (b.updatedAt || 0) >= (a.updatedAt || 0) ? b : a;
}

/* Combine incoming records into base without discarding anything.
 * Settings are never merged silently — a restore should not quietly rewrite
 * your units or your age. They only move on an explicit replace. */
export function mergeData(base, incoming, opts) {
  const options = Object.assign({ includeSettings: false }, opts || {});
  const out = {};
  for (const store of STORE_NAMES) {
    const key = KEY_OF[store];
    const map = new Map((base[store] || []).map((r) => [String(r[key]), r]));

    if (store === 'settings' && !options.includeSettings) {
      /* keep existing settings untouched, but adopt keys we don't have yet */
      for (const r of incoming[store] || []) {
        if (!map.has(String(r[key]))) map.set(String(r[key]), r);
      }
      out[store] = [...map.values()];
      continue;
    }

    for (const r of incoming[store] || []) {
      const k = String(r[key]);
      if (!map.has(k)) { map.set(k, r); continue; }
      const existing = map.get(k);
      if (store === 'dailyLogs') {
        /* field-level: a backup with only steps must not wipe a bodyweight */
        map.set(k, {
          date: existing.date,
          bodyweightLb: r.bodyweightLb != null ? r.bodyweightLb : existing.bodyweightLb,
          steps: r.steps != null ? r.steps : existing.steps,
          notes: r.notes || existing.notes || '',
          updatedAt: Math.max(existing.updatedAt || 0, r.updatedAt || 0)
        });
      } else {
        map.set(k, newer(existing, r));
      }
    }
    out[store] = [...map.values()];
  }
  return out;
}

/* ------------------------------------------------------------------ export */

export function buildExport(data) {
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    counts: countRecords(data),
    data
  };
}

export function exportFilename(ext) {
  return 'forever-workout-backup-' + iso(new Date()) + '.' + ext;
}

/* ------------------------------------------------------------------ csv */

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function csvRows(rows) {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function setsCSV(sessions) {
  const rows = [['date', 'session', 'exercise', 'exercise_id', 'set', 'weight_lb', 'reps', 'rir', 'done']];
  sessions.slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .forEach((s) => {
      (s.exercises || []).forEach((e) => {
        (e.sets || []).forEach((set, i) => {
          if (!set || (set.reps == null && set.weight == null)) return;
          rows.push([s.date, s.label || s.type, e.name, e.exerciseId, i + 1,
            set.weight == null ? '' : set.weight, set.reps == null ? '' : set.reps,
            set.rir == null ? '' : set.rir, set.done ? 'yes' : 'no']);
        });
      });
    });
  return csvRows(rows);
}

export function dailyCSV(dailyLogs) {
  const rows = [['date', 'bodyweight_lb', 'steps']];
  dailyLogs.slice()
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .forEach((d) => rows.push([d.date, d.bodyweightLb == null ? '' : d.bodyweightLb, d.steps == null ? '' : d.steps]));
  return csvRows(rows);
}
