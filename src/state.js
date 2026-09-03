/* In-memory cache over the IndexedDB layer, plus the domain operations the
 * views call. Every mutation here routes through db.put/db.del, so nothing can
 * reach the UI as "saved" without having been read back and compared first. */

import * as db from './db.js';
import { EXERCISES, defaultRest } from './data/exercises.js';
import { SESSION_TYPES, ALL_SESSION_TYPES, DEFAULT_WEEK, DEFAULT_OPTIONAL_DAYS, LEGACY_TYPE_MAP } from './data/templates.js';
import { seedBlocks, activeBlock } from './blocks.js';
import { NUTRITION_DEFAULTS } from './nutrition.js';
import { today, num } from './format.js';

export const DEFAULT_SETTINGS = Object.assign({
  units: 'lb',
  theme: 'auto',
  autoStartTimer: true,
  muted: false,
  week: Object.assign({}, DEFAULT_WEEK),
  optionalDays: Object.assign({}, DEFAULT_OPTIONAL_DAYS),
  restOverrides: {},
  defaultEquipment: { bench: 1, cable: 1, machine: 1, bar: 1, treadmill: 1 }
}, NUTRITION_DEFAULTS);

const cache = {
  sessions: [], dailyLogs: [], exercises: [], templateSets: [],
  blocks: [], equipment: [], settings: {}, meta: []
};

const subscribers = new Set();

export function subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); }
function notify() { subscribers.forEach((fn) => { try { fn(); } catch (_) {} }); }

export function snapshot() { return cache; }
export const get = {
  sessions: () => cache.sessions,
  dailyLogs: () => cache.dailyLogs,
  blocks: () => cache.blocks,
  templateSets: () => cache.templateSets,
  customExercises: () => cache.exercises,
  settings: () => cache.settings,
  equipment: () => cache.equipment
};

/* ------------------------------------------------------------------- boot */

export async function boot() {
  const [sessions, dailyLogs, exercises, templateSets, blocks, equipment, settingRows, meta] = await Promise.all([
    db.getAll('sessions'), db.getAll('dailyLogs'), db.getAll('exercises'),
    db.getAll('templateSets'), db.getAll('blocks'), db.getAll('equipment'),
    db.getAll('settings'), db.getAll('meta')
  ]);
  cache.sessions = sessions; cache.dailyLogs = dailyLogs; cache.exercises = exercises;
  cache.templateSets = templateSets; cache.blocks = blocks; cache.equipment = equipment; cache.meta = meta;
  cache.settings = Object.assign({}, DEFAULT_SETTINGS);
  settingRows.forEach((r) => { cache.settings[r.key] = r.value; });

  const seeded = meta.find((m) => m.key === 'seeded');
  if (!seeded) {
    if (!cache.blocks.length) {
      for (const b of seedBlocks()) { await db.put('blocks', b); cache.blocks.push(b); }
    }
    if (!cache.templateSets.length) {
      const set = defaultTemplateSet();
      await db.put('templateSets', set);
      cache.templateSets.push(set);
    }
    await db.put('meta', { key: 'seeded', value: true, at: Date.now() });
  }

  await migrateToSplitV2(settingRows);
  if (!cache.templateSets.some((t) => t.active)) {
    const first = cache.templateSets[0];
    if (first) { first.active = true; await db.put('templateSets', first); }
    else {
      const set = defaultTemplateSet();
      await db.put('templateSets', set);
      cache.templateSets.push(set);
    }
  }
  notify();
}

const SPLIT_V2_ID = 'split-v2';

function defaultTemplateSet() {
  const sessions = {};
  Object.entries(SESSION_TYPES).forEach(([k, v]) => { sessions[k] = v.ex.slice(); });
  return { id: SPLIT_V2_ID, name: 'Chest / Back / Legs', sessions, active: true, updatedAt: Date.now() };
}

/* Moves an install that was seeded with the upper/lower split onto the new one.
 *
 * Deliberately additive: the old template set stays in the database and stays
 * selectable in Settings, so this is reversible in two taps and nothing that was
 * already logged is touched. Sessions keep their original `type`; those resolve
 * through ALL_SESSION_TYPES so old history still shows a real name. */
async function migrateToSplitV2(settingRows) {
  if (cache.meta.find((m) => m.key === 'splitVersion' && m.value >= 2)) return;

  if (!cache.templateSets.some((t) => t.id === SPLIT_V2_ID)) {
    for (const t of cache.templateSets) {
      if (t.active) { t.active = false; await db.put('templateSets', t); }
    }
    const set = defaultTemplateSet();
    await db.put('templateSets', set);
    cache.templateSets.push(set);
  }

  /* A weekly schedule the user edited is stored; rewrite its old type ids so we
   * keep the days they chose to train instead of resetting them. */
  const storedWeek = (settingRows || []).find((r) => r.key === 'week');
  if (storedWeek && storedWeek.value) {
    const next = {};
    let changed = false;
    Object.entries(storedWeek.value).forEach(([day, type]) => {
      if (type && LEGACY_TYPE_MAP[type]) { next[day] = LEGACY_TYPE_MAP[type]; changed = true; }
      else next[day] = type;
    });
    if (changed) {
      cache.settings.week = next;
      await db.put('settings', { key: 'week', value: next });
    }
  }

  if (!(settingRows || []).some((r) => r.key === 'optionalDays')) {
    cache.settings.optionalDays = Object.assign({}, DEFAULT_OPTIONAL_DAYS);
    await db.put('settings', { key: 'optionalDays', value: cache.settings.optionalDays });
  }

  await db.put('meta', { key: 'splitVersion', value: 2, at: Date.now() });
  cache.meta = await db.getAll('meta');
}

/* ------------------------------------------------------------- exercises */

export function activeTemplateSet() {
  return cache.templateSets.find((t) => t.active) || cache.templateSets[0] || defaultTemplateSet();
}

/* Built-in library plus anything the user has added. */
export function allExercises() {
  const out = Object.assign({}, EXERCISES);
  cache.exercises.forEach((e) => { out[e.id] = e; });
  return out;
}

export function exercise(id) { return allExercises()[id] || null; }

export function restFor(id) {
  const o = cache.settings.restOverrides || {};
  return num(o[id]) !== null ? num(o[id]) : defaultRest(id);
}

/* --------------------------------------------------------------- sessions */

export function sessionsOn(date) { return cache.sessions.filter((s) => s.date === date); }

export function findSession(date, type) {
  return cache.sessions.find((s) => s.date === date && s.type === type) || null;
}

export function templateFor(type) {
  const set = activeTemplateSet();
  return (set.sessions && set.sessions[type]) ? set.sessions[type].slice()
       : (ALL_SESSION_TYPES[type] ? ALL_SESSION_TYPES[type].ex.slice() : []);
}

export function planFor(date, type) {
  const s = findSession(date, type);
  if (s && s.exercises && s.exercises.length) return s.exercises.map((e) => e.exerciseId);
  return templateFor(type);
}

export function isModified(date, type) {
  const s = findSession(date, type);
  if (!s || !s.exercises) return false;
  return JSON.stringify(s.exercises.map((e) => e.exerciseId)) !== JSON.stringify(templateFor(type));
}

function blankExercise(id) {
  const lib = exercise(id);
  return {
    exerciseId: id,
    name: lib ? lib.n : id,
    targetSets: lib ? lib.s : 3,
    repRange: lib ? [lib.lo, lib.hi] : null,
    restSec: restFor(id),
    note: '',
    sets: []
  };
}

/* Built in memory; only written once there is something worth writing. */
export function ensureSession(date, type) {
  let s = findSession(date, type);
  if (s) return s;
  s = {
    id: db.uid('sess'),
    date,
    type,
    label: ALL_SESSION_TYPES[type] ? ALL_SESSION_TYPES[type].full : 'Session',
    modified: false,
    startedAt: null,
    finishedAt: null,
    notes: '',
    exercises: templateFor(type).map(blankExercise),
    updatedAt: Date.now()
  };
  cache.sessions.push(s);
  return s;
}

async function persistSession(s, opts) {
  s.updatedAt = Date.now();
  s.modified = isModified(s.date, s.type);
  await db.put('sessions', s);
  /* A silent save skips the re-render. Typing a weight must not rebuild the
   * DOM under the user's finger and steal focus mid-entry — the view already
   * shows what they typed, and the save indicator reports the write. */
  if (!opts || !opts.silent) notify();
}

/* Debounced so typing a weight does not fire a verified write per keystroke,
 * but the indicator flips to "saving" on the very first one. */
let saveTimer = null;
let dirtySession = null;

export function touchSession(s) {
  dirtySession = s;
  db.markPending();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { flush(); }, 400);
}

export async function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const s = dirtySession;
  dirtySession = null;
  if (s) await persistSession(s, { silent: true });
}

export function setValue(date, type, exerciseId, index, field, value) {
  const s = ensureSession(date, type);
  let ex = s.exercises.find((e) => e.exerciseId === exerciseId);
  if (!ex) { ex = blankExercise(exerciseId); s.exercises.push(ex); }
  while (ex.sets.length <= index) ex.sets.push({ weight: null, reps: null, rir: null, done: false, ts: null });
  const set = ex.sets[index];
  set[field] = value === '' || value === null ? null : num(value);
  if (!s.startedAt) s.startedAt = Date.now();
  touchSession(s);
  return set;
}

/* Marking a set done is a discrete action, not typing: save it immediately and
 * let the view redraw so the button, the picker dot and the banner all agree. */
export async function toggleDone(date, type, exerciseId, index) {
  const s = ensureSession(date, type);
  let ex = s.exercises.find((e) => e.exerciseId === exerciseId);
  if (!ex) { ex = blankExercise(exerciseId); s.exercises.push(ex); }
  while (ex.sets.length <= index) ex.sets.push({ weight: null, reps: null, rir: null, done: false, ts: null });
  const set = ex.sets[index];
  set.done = !set.done;
  set.ts = set.done ? Date.now() : null;
  if (!s.startedAt) s.startedAt = Date.now();
  await flush();               /* commit any pending typing first */
  await persistSession(s);
  return set;
}

export function getSet(date, type, exerciseId, index) {
  const s = findSession(date, type);
  if (!s) return null;
  const ex = s.exercises.find((e) => e.exerciseId === exerciseId);
  if (!ex || !ex.sets[index]) return null;
  return ex.sets[index];
}

export function targetSets(date, type, exerciseId) {
  const s = findSession(date, type);
  const ex = s && s.exercises.find((e) => e.exerciseId === exerciseId);
  if (ex && ex.targetSets) return ex.targetSets;
  const lib = exercise(exerciseId);
  return lib ? lib.s : 3;
}

export async function mutatePlan(date, type, fn) {
  const s = ensureSession(date, type);
  const ids = s.exercises.map((e) => e.exerciseId);
  const next = fn(ids.slice()) || ids;
  const byId = new Map(s.exercises.map((e) => [e.exerciseId, e]));
  s.exercises = next.map((id) => byId.get(id) || blankExercise(id));
  await persistSession(s);
}

export async function setTargetSets(date, type, exerciseId, n) {
  const s = ensureSession(date, type);
  const ex = s.exercises.find((e) => e.exerciseId === exerciseId);
  if (!ex) return;
  ex.targetSets = Math.max(1, Math.min(10, n));
  await persistSession(s);
}

export async function resetToTemplate(date, type) {
  const s = findSession(date, type);
  if (!s) return;
  const byId = new Map(s.exercises.map((e) => [e.exerciseId, e]));
  s.exercises = templateFor(type).map((id) => byId.get(id) || blankExercise(id));
  await persistSession(s);
}

export async function promoteToTemplate(date, type) {
  const set = activeTemplateSet();
  set.sessions = Object.assign({}, set.sessions);
  set.sessions[type] = planFor(date, type);
  set.updatedAt = Date.now();
  await db.put('templateSets', set);
  const s = findSession(date, type);
  if (s) await persistSession(s);
  notify();
}

/* Persist a session object the caller has mutated directly, and redraw. */
export async function saveSession(s) { await persistSession(s); }

export async function deleteSession(id) {
  await db.del('sessions', id);
  cache.sessions = cache.sessions.filter((s) => s.id !== id);
  notify();
}

/* The previous session that has real numbers for this lift — drives the
 * placeholders and the up/same/down indicator. */
export function lastLoggedFor(exerciseId, excludeSessionId) {
  const rows = cache.sessions
    .filter((s) => s.id !== excludeSessionId)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const s of rows) {
    const ex = (s.exercises || []).find((e) => e.exerciseId === exerciseId);
    if (ex && (ex.sets || []).some((x) => x && num(x.reps) !== null)) return { date: s.date, sets: ex.sets };
  }
  return null;
}

export function sessionComplete(date, type) {
  const s = findSession(date, type);
  if (!s || !s.exercises.length) return false;
  return s.exercises.every((e) => {
    const want = e.targetSets || 3;
    return (e.sets || []).filter((x) => x && x.done).length >= want;
  });
}

export function sessionProgress(date, type) {
  const s = findSession(date, type);
  if (!s) return { done: 0, total: 0, any: false };
  let done = 0, total = 0, any = false;
  s.exercises.forEach((e) => {
    total += e.targetSets || 3;
    (e.sets || []).forEach((x) => {
      if (x && x.done) done++;
      if (x && (num(x.reps) !== null || num(x.weight) !== null)) any = true;
    });
  });
  return { done, total, any };
}

/* ------------------------------------------------------------ daily logs */

export function dailyLog(date) {
  return cache.dailyLogs.find((d) => d.date === date) || null;
}

export async function saveDaily(date, patch) {
  let row = dailyLog(date);
  if (!row) { row = { date, bodyweightLb: null, steps: null, notes: '', updatedAt: 0 }; cache.dailyLogs.push(row); }
  Object.assign(row, patch);
  row.updatedAt = Date.now();
  await db.put('dailyLogs', row);
  notify();
  return row;
}

let dailyTimer = null;
export function touchDaily(date, patch) {
  let row = dailyLog(date);
  if (!row) { row = { date, bodyweightLb: null, steps: null, notes: '', updatedAt: 0 }; cache.dailyLogs.push(row); }
  Object.assign(row, patch);
  db.markPending();
  clearTimeout(dailyTimer);
  dailyTimer = setTimeout(async () => {
    row.updatedAt = Date.now();
    await db.put('dailyLogs', row);   /* silent, same reason as sessions */
  }, 400);
}

/* ------------------------------------------------------------- equipment */

export function equipmentOn(date) {
  const row = cache.equipment.find((e) => e.date === date);
  return row ? row.available : Object.assign({}, cache.settings.defaultEquipment || DEFAULT_SETTINGS.defaultEquipment);
}

export async function setEquipment(date, key, value) {
  let row = cache.equipment.find((e) => e.date === date);
  if (!row) {
    row = { date, available: Object.assign({}, cache.settings.defaultEquipment || DEFAULT_SETTINGS.defaultEquipment) };
    cache.equipment.push(row);
  }
  row.available = Object.assign({}, row.available, { [key]: value ? 1 : 0 });
  await db.put('equipment', row);
  notify();
}

export function isAvailable(exerciseId, date) {
  const ex = exercise(exerciseId);
  if (!ex) return true;
  const avail = equipmentOn(date);
  return !ex.eq.some((tag) => avail[tag] === 0);
}

export function missingEquipment(exerciseId, date) {
  const ex = exercise(exerciseId);
  if (!ex) return [];
  const avail = equipmentOn(date);
  return ex.eq.filter((tag) => avail[tag] === 0);
}

/* -------------------------------------------------------------- settings */

export async function setSetting(key, value) {
  cache.settings[key] = value;
  await db.put('settings', { key, value });
  notify();
}

/* --------------------------------------------------------------- blocks */

export function currentBlock(date) { return activeBlock(cache.blocks, date || today()); }

export async function saveBlock(block) {
  block.updatedAt = Date.now();
  const i = cache.blocks.findIndex((b) => b.id === block.id);
  if (i >= 0) cache.blocks[i] = block; else cache.blocks.push(block);
  await db.put('blocks', block);
  notify();
}

export async function activateTemplateSet(id) {
  for (const t of cache.templateSets) {
    const want = t.id === id;
    if (!!t.active !== want) { t.active = want; t.updatedAt = Date.now(); await db.put('templateSets', t); }
  }
  notify();
}

export async function deleteBlock(id) {
  await db.del('blocks', id);
  cache.blocks = cache.blocks.filter((b) => b.id !== id);
  notify();
}

/* ------------------------------------------------------ custom exercises */

export async function addCustomExercise(def) {
  const id = def.id || db.uid('ex');
  const row = {
    id, n: def.n, t: def.t || (def.s + ' × ' + def.lo + '–' + def.hi), s: def.s || 3,
    lo: def.lo || 8, hi: def.hi || 12, g: def.g, eq: def.eq || ['db'],
    cue: def.cue || '', how: def.how || [], miss: def.miss || '', custom: true
  };
  await db.put('exercises', row);
  const i = cache.exercises.findIndex((e) => e.id === id);
  if (i >= 0) cache.exercises[i] = row; else cache.exercises.push(row);
  notify();
  return row;
}

export async function deleteCustomExercise(id) {
  await db.del('exercises', id);
  cache.exercises = cache.exercises.filter((e) => e.id !== id);
  notify();
}

/* ------------------------------------------------------- bulk data (backup) */

export function exportData() {
  const rows = {};
  db.STORE_NAMES.forEach((n) => { rows[n] = n === 'settings' ? settingsRows() : (cache[n] || []); });
  return rows;
}

function settingsRows() {
  return Object.entries(cache.settings).map(([key, value]) => ({ key, value }));
}

export async function replaceAll(data) {
  for (const name of db.STORE_NAMES) {
    await db.clear(name);
    const rows = data[name] || [];
    if (rows.length) await db.putMany(name, rows);
  }
  await boot();
}

export async function writeMerged(data) {
  for (const name of db.STORE_NAMES) {
    const rows = data[name] || [];
    if (rows.length) await db.putMany(name, rows);
  }
  await boot();
}
