/* Calorie and protein targets.
 *
 * Nothing here is ever stored. Targets are recomputed from the most recent
 * logged bodyweight every time they are rendered, which is what makes the old
 * build's failure — a calorie table calibrated once against a stale weight —
 * structurally impossible rather than merely unlikely.
 */

import { num, round, clamp, daysBetween, addDays } from './format.js';

export const NUTRITION_DEFAULTS = {
  sex: 'male',
  heightIn: 75,          /* 6'3" */
  age: 30,               /* not in the brief; prompted for in Settings */
  ageConfirmed: false,
  activity: 1.5,         /* 4–5 lifting sessions a week plus daily walking */
  proteinPerLb: 0.9,     /* brief says 0.8–1.0 is reasonable */
  fallbackWeightLb: 269, /* last resort only — used when nothing is logged yet */
  minCalories: 1500,
  stepTarget: 10000,
  stepFloor: 8000,
  offsets: { cut: -0.22, maintain: 0, bulk: 0.10, custom: 0 }
};

export const ACTIVITY_LEVELS = [
  { v: 1.2,  label: 'Sedentary — desk job, little walking' },
  { v: 1.375, label: 'Light — some walking, 1–3 sessions' },
  { v: 1.5,  label: 'Moderate — 4–5 sessions plus daily walking' },
  { v: 1.65, label: 'High — hard sessions, lots of steps' },
  { v: 1.9,  label: 'Very high — physical job on top of training' }
];

/* Mifflin-St Jeor. Needs age, which is why Settings nags for it once. */
export function bmrMifflin({ weightLb, heightIn, age, sex }) {
  const kg = weightLb / 2.2046226218;
  const cm = heightIn * 2.54;
  const base = 10 * kg + 6.25 * cm - 5 * age;
  return base + (sex === 'female' ? -161 : 5);
}

export function bodyweightSeries(dailyLogs) {
  return (dailyLogs || [])
    .map((d) => ({ date: d.date, value: num(d.bodyweightLb) }))
    .filter((d) => d.value !== null && d.value > 0)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/* Mean of entries in the (endDate - days, endDate] window. */
export function avgInWindow(series, endDate, days) {
  const from = addDays(endDate, -(days - 1));
  const rows = series.filter((e) => e.date >= from && e.date <= endDate);
  if (!rows.length) return null;
  return { avg: rows.reduce((t, r) => t + r.value, 0) / rows.length, n: rows.length };
}

/* The weight every target is derived from. Prefers the 7-day average — a single
 * morning reading swings several pounds on water alone. */
export function currentWeight(series, date, fallbackLb) {
  const w = avgInWindow(series, date, 7);
  if (w && w.n >= 3) return { lb: w.avg, basis: 'avg7', n: w.n };
  const past = series.filter((e) => e.date <= date);
  if (past.length) return { lb: past[past.length - 1].value, basis: 'latest', n: 1 };
  if (series.length) return { lb: series[series.length - 1].value, basis: 'latest', n: 1 };
  return { lb: fallbackLb, basis: 'fallback', n: 0 };
}

export function computeTargets({ settings, dailyLogs, block, date }) {
  const s = Object.assign({}, NUTRITION_DEFAULTS, settings || {});
  const offsets = Object.assign({}, NUTRITION_DEFAULTS.offsets, s.offsets || {});
  const series = bodyweightSeries(dailyLogs);
  const weight = currentWeight(series, date, s.fallbackWeightLb);

  const bmr = bmrMifflin({ weightLb: weight.lb, heightIn: s.heightIn, age: s.age, sex: s.sex });
  const tdee = bmr * s.activity;

  const type = block ? block.type : 'maintain';
  const offsetPct = block && block.calorieOverride == null ? (offsets[type] ?? 0) : (offsets[type] ?? 0);

  let calories;
  let source = 'computed';
  if (block && block.calorieOverride != null && num(block.calorieOverride) !== null) {
    calories = num(block.calorieOverride);
    source = 'override';
  } else {
    calories = tdee * (1 + offsetPct);
  }

  /* Never *recommend* eating below BMR or a hard floor. A number the user typed
   * in themselves is their call, so it stands — but it gets flagged, not
   * silently rewritten into something they did not choose. */
  const floor = Math.max(s.minCalories, Math.round(bmr));
  let clamped = false;
  let belowFloor = false;
  if (calories < floor) {
    if (source === 'override') belowFloor = true;
    else { calories = floor; clamped = true; }
  }

  const proteinPerLb = (block && block.proteinOverride != null && num(block.proteinOverride) !== null)
    ? num(block.proteinOverride)
    : s.proteinPerLb;

  return {
    calories: Math.round(calories / 10) * 10,
    protein: Math.round((weight.lb * proteinPerLb) / 5) * 5,
    proteinPerLb,
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    weightLb: Math.round(weight.lb * 10) / 10,
    basis: weight.basis,
    basisCount: weight.n,
    blockType: type,
    hasBlock: !!block,
    offsetPct,
    source,
    clamped,
    clampReason: clamped ? 'Held at your estimated BMR — a deeper deficit is not worth the muscle it costs.' : '',
    belowFloor,
    belowFloorReason: belowFloor ? 'This is your own override, and it sits below your estimated BMR of ' + Math.round(bmr) + '. Worth a second look.' : '',
    stepTarget: s.stepTarget,
    stepFloor: s.stepFloor,
    ageConfirmed: !!s.ageConfirmed,
    age: s.age
  };
}

/* Change in the 7-day average over the past fortnight, as lb/week.
 * Returns null unless there is genuinely enough data to say anything. */
export function weightTrend(series, date) {
  const recent = avgInWindow(series, date, 7);
  const earlier = avgInWindow(series, addDays(date, -14), 7);
  if (!recent || !earlier) return null;
  const n = recent.n + earlier.n;
  const span = 14;
  const lbPerWeek = (recent.avg - earlier.avg) / (span / 7);
  return {
    lbPerWeek: Math.round(lbPerWeek * 100) / 100,
    pctPerWeek: earlier.avg ? (lbPerWeek / earlier.avg) * 100 : 0,
    recentAvg: Math.round(recent.avg * 10) / 10,
    earlierAvg: Math.round(earlier.avg * 10) / 10,
    n,
    enough: n >= 8 && recent.n >= 3 && earlier.n >= 3
  };
}

/* What each block type should be doing to bodyweight, as %/week. */
const EXPECTED = {
  cut:      { lo: -1.0, hi: -0.5, verb: 'coming down' },
  maintain: { lo: -0.25, hi: 0.25, verb: 'holding steady' },
  bulk:     { lo: 0.1, hi: 0.5, verb: 'climbing slowly' }
};

/* A gentle, dismissible note — never a modal, never a nag. */
export function trendNote({ block, trend }) {
  if (!block || !trend || !trend.enough) return null;
  const band = EXPECTED[block.type];
  if (!band) return null;
  const pct = trend.pctPerWeek;
  if (pct >= band.lo && pct <= band.hi) return null;

  const edge = pct < band.lo ? band.lo : band.hi;
  /* How much MORE the weight needs to move each week to reach the band.
   * Negative means it should be coming down faster, which means fewer calories. */
  const gapPct = edge - pct;
  const gapLb = (gapPct / 100) * trend.recentAvg;
  /* ~3500 kcal per lb, spread across a week. */
  let kcal = Math.round((gapLb * 3500 / 7) / 50) * 50;
  kcal = clamp(Math.abs(kcal), 100, 400) * (kcal < 0 ? -1 : 1);

  const rate = Math.abs(trend.lbPerWeek).toFixed(1);
  const dir = trend.lbPerWeek < 0 ? 'down' : trend.lbPerWeek > 0 ? 'up' : 'flat';
  const moving = dir === 'flat' ? 'flat' : dir + ' ' + rate + ' lb a week';

  const tooSlow = (block.type === 'cut' && pct > band.hi) || (block.type === 'bulk' && pct < band.lo);
  const advice = kcal < 0
    ? 'Consider trimming about ' + Math.abs(kcal) + ' calories a day.'
    : 'Consider adding about ' + Math.abs(kcal) + ' calories a day.';

  return {
    text: 'Your 7-day average is ' + moving + ' over the past fortnight. During a ' +
          (block.label || block.type) + ' you would expect it ' + band.verb + '.',
    advice,
    tooSlow,
    lbPerWeek: trend.lbPerWeek,
    kcalSuggestion: kcal
  };
}
