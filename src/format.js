/* Dates, units, numbers, escaping. No DOM, no storage — pure helpers. */

export const LB_PER_KG = 2.2046226218;

/* Local-calendar ISO date (YYYY-MM-DD). Deliberately not toISOString() on a raw
 * Date, which would shift the day across the UTC boundary for evening workouts. */
export function iso(d) {
  const x = d instanceof Date ? d : new Date(d);
  return new Date(x.getTime() - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
}

export function today() { return iso(new Date()); }

export function parseISO(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(isoDate, n) {
  const d = parseISO(isoDate);
  d.setDate(d.getDate() + n);
  return iso(d);
}

/* Whole days from a to b. Uses noon to sidestep DST hour shifts. */
export function daysBetween(a, b) {
  const A = parseISO(a), B = parseISO(b);
  A.setHours(12, 0, 0, 0); B.setHours(12, 0, 0, 0);
  return Math.round((B - A) / 864e5);
}

export function isValidISO(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(parseISO(s).getTime());
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtShort(isoDate) {
  const d = parseISO(isoDate);
  return (d.getMonth() + 1) + '/' + d.getDate();
}

export function fmtMedium(isoDate) {
  const d = parseISO(isoDate);
  return DOW[d.getDay()] + ' ' + MON[d.getMonth()] + ' ' + d.getDate();
}

export function fmtLong(isoDate) {
  const d = parseISO(isoDate);
  return DOW[d.getDay()] + ' ' + MON[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
}

export function dayOfWeek(isoDate) { return parseISO(isoDate).getDay(); }

/* ---------------------------------------------------------------- numbers */

export function num(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseFloat(v);
  return isFinite(n) ? n : null;
}

export function round(v, step) {
  return Math.round(v / step) * step;
}

export function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

/* ---------------------------------------------------------------- units
 * Everything is stored in lb. Units are a display concern only, so switching
 * the toggle never rewrites history or changes what a past session meant. */

export function lbToKg(lb) { return lb / LB_PER_KG; }
export function kgToLb(kg) { return kg * LB_PER_KG; }

export function toDisplayWeight(lb, units) {
  if (lb === null || lb === undefined || lb === '') return '';
  const n = num(lb);
  if (n === null) return '';
  return units === 'kg' ? round(lbToKg(n), 0.1) : n;
}

export function fromDisplayWeight(value, units) {
  const n = num(value);
  if (n === null) return null;
  return units === 'kg' ? round(kgToLb(n), 0.01) : n;
}

export function weightUnit(units) { return units === 'kg' ? 'kg' : 'lb'; }

export function fmtWeight(lb, units) {
  const n = num(lb);
  if (n === null || n === 0) return 'BW';
  const v = toDisplayWeight(n, units);
  return (Math.round(v * 10) / 10) + '';
}

/* ---------------------------------------------------------------- misc */

export function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : (many || one + 's'));
}

export function commas(n) {
  return Number(n).toLocaleString('en-US');
}

/* Rolling average of the last `window` entries at or before `upto`.
 * entries: [{date, value}] in any order. */
export function rollingAvg(entries, upto, window) {
  const rows = entries
    .filter((e) => e.value !== null && e.value !== undefined && (!upto || e.date <= upto))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, window);
  if (!rows.length) return null;
  return rows.reduce((t, r) => t + r.value, 0) / rows.length;
}
