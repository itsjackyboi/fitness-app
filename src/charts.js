/* Hand-rolled inline SVG charts. No library.
 *
 * Colours are referenced as CSS custom properties, never literal hex, so the
 * light and dark themes each supply their own contrast-checked step (the app
 * blue reads 5.93:1 on the light card but only 2.50:1 on the dark one, so dark
 * mode uses a lighter blue rather than the same value flipped).
 */

import { parseISO, fmtShort, esc, num } from './format.js';

const PAD = { t: 14, r: 12, b: 22, l: 34 };

function niceTicks(min, max, count) {
  if (min === max) { const p = Math.abs(min) * 0.05 || 1; min -= p; max += p; }
  const span = max - min;
  const raw = span / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || mag * 10;
  const lo = Math.floor(min / step) * step;
  const out = [];
  for (let v = lo; v <= max + step * 0.001; v += step) if (v >= min - step * 0.001) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/* points: [{date, value}] sorted ascending.
 * raw:    optional secondary series drawn recessively behind the main line. */
export function lineChart({ points, raw, width = 560, height = 170, unit = '', decimals = 1, id = 'c' + Math.random().toString(36).slice(2, 8) }) {
  const all = (raw && raw.length ? raw : []).concat(points || []);
  if (!points || points.length < 2) {
    return '<p class="chart-empty">Not enough logged yet to draw a line — two entries and it appears here.</p>';
  }

  const values = all.map((p) => p.value);
  let min = Math.min(...values), max = Math.max(...values);
  const pad = (max - min) * 0.12 || Math.abs(max * 0.02) || 1;
  min -= pad; max += pad;

  const W = width, H = height;
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
  const t0 = parseISO(points[0].date).getTime();
  const t1 = parseISO(points[points.length - 1].date).getTime();
  const span = Math.max(1, t1 - t0);
  const X = (d) => PAD.l + ((parseISO(d).getTime() - t0) / span) * iw;
  const Y = (v) => PAD.t + ih - ((v - min) / (max - min)) * ih;

  const ticks = niceTicks(min, max, 3);
  const grid = ticks.map((v) =>
    '<line x1="' + PAD.l + '" y1="' + Y(v).toFixed(1) + '" x2="' + (W - PAD.r) + '" y2="' + Y(v).toFixed(1) + '" class="ch-grid"/>' +
    '<text x="' + (PAD.l - 5) + '" y="' + (Y(v) + 3.5).toFixed(1) + '" class="ch-axis" text-anchor="end">' + (Math.round(v * 10) / 10) + '</text>'
  ).join('');

  const rawDots = (raw || []).map((p) =>
    '<circle cx="' + X(p.date).toFixed(1) + '" cy="' + Y(p.value).toFixed(1) + '" r="2" class="ch-raw"/>').join('');

  const path = points.map((p, i) => (i ? 'L' : 'M') + X(p.date).toFixed(1) + ' ' + Y(p.value).toFixed(1)).join(' ');

  /* Date labels only at the ends — a label on every point is noise. */
  const first = points[0], last = points[points.length - 1];
  const endLabels =
    '<text x="' + PAD.l + '" y="' + (H - 6) + '" class="ch-axis" text-anchor="start">' + fmtShort(first.date) + '</text>' +
    '<text x="' + (W - PAD.r) + '" y="' + (H - 6) + '" class="ch-axis" text-anchor="end">' + fmtShort(last.date) + '</text>';

  /* Wide invisible hit targets so a thumb can land on a point. */
  const hits = points.map((p, i) =>
    '<rect x="' + (X(p.date) - iw / points.length / 2).toFixed(1) + '" y="' + PAD.t + '" width="' +
    Math.max(10, iw / points.length).toFixed(1) + '" height="' + ih + '" fill="transparent" class="ch-hit" ' +
    'data-i="' + i + '" data-x="' + X(p.date).toFixed(1) + '" data-y="' + Y(p.value).toFixed(1) + '" ' +
    'data-label="' + esc(fmtShort(p.date) + ' · ' + (Math.round(p.value * Math.pow(10, decimals)) / Math.pow(10, decimals)) + (unit ? ' ' + unit : '')) + '"/>').join('');

  return '' +
    /* Uniform scaling: preserveAspectRatio="none" would stretch the axis text
     * along with the geometry. */
    '<svg viewBox="0 0 ' + W + ' ' + H + '" class="ch" role="img" data-chart="' + id + '">' +
      grid +
      rawDots +
      '<path d="' + path + '" class="ch-line"/>' +
      '<circle cx="' + X(last.date).toFixed(1) + '" cy="' + Y(last.value).toFixed(1) + '" r="3.5" class="ch-last"/>' +
      endLabels +
      '<g class="ch-cursor" hidden>' +
        '<line class="ch-cursor-line" y1="' + PAD.t + '" y2="' + (PAD.t + ih) + '"/>' +
        '<circle class="ch-cursor-dot" r="4.5"/>' +
      '</g>' +
      hits +
    '</svg>' +
    '<div class="ch-readout" data-readout="' + id + '">&nbsp;</div>';
}

/* Attaches the crosshair readout. Pointer events cover mouse and touch. */
export function attachChart(root) {
  root.querySelectorAll('svg.ch').forEach((svg) => {
    const id = svg.dataset.chart;
    const readout = root.querySelector('[data-readout="' + id + '"]');
    const cursor = svg.querySelector('.ch-cursor');
    const line = svg.querySelector('.ch-cursor-line');
    const dot = svg.querySelector('.ch-cursor-dot');
    if (!cursor) return;

    const show = (hit) => {
      cursor.removeAttribute('hidden');
      line.setAttribute('x1', hit.dataset.x); line.setAttribute('x2', hit.dataset.x);
      dot.setAttribute('cx', hit.dataset.x); dot.setAttribute('cy', hit.dataset.y);
      if (readout) readout.textContent = hit.dataset.label;
    };
    const hide = () => {
      cursor.setAttribute('hidden', '');
      if (readout) readout.innerHTML = '&nbsp;';
    };

    svg.querySelectorAll('.ch-hit').forEach((hit) => {
      hit.addEventListener('pointerenter', () => show(hit));
      hit.addEventListener('pointerdown', () => show(hit));
    });
    svg.addEventListener('pointerleave', hide);
  });
}

/* Volume or estimated-1RM per session for one lift. */
export function seriesFromSessions(sessions, exerciseId, metric) {
  const out = [];
  sessions.slice().sort((a, b) => (a.date < b.date ? -1 : 1)).forEach((s) => {
    const ex = (s.exercises || []).find((e) => e.exerciseId === exerciseId);
    if (!ex) return;
    const sets = (ex.sets || []).filter((x) => x && num(x.reps) !== null);
    if (!sets.length) return;
    let value = null;
    if (metric === 'volume') {
      value = sets.reduce((t, x) => t + (num(x.weight) || 0) * (num(x.reps) || 0), 0);
      if (!value) return;
    } else if (metric === 'e1rm') {
      /* Epley, capped at 12 reps — beyond that the estimate stops meaning much. */
      value = sets.reduce((best, x) => {
        const w = num(x.weight) || 0, r = Math.min(12, num(x.reps) || 0);
        if (!w || !r) return best;
        return Math.max(best, w * (1 + r / 30));
      }, 0);
      if (!value) return;
      value = Math.round(value * 10) / 10;
    } else {
      const top = sets.reduce((b, x) => {
        const bw = num(b.weight) || 0, xw = num(x.weight) || 0;
        if (xw > bw) return x;
        if (xw === bw && (num(x.reps) || 0) > (num(b.reps) || 0)) return x;
        return b;
      }, sets[0]);
      value = num(top.weight) || 0;
      if (!value) return;
    }
    out.push({ date: s.date, value });
  });
  return out;
}

/* Trailing mean, used for the bodyweight trend line. */
export function rollingSeries(points, window) {
  return points.map((p, i) => {
    const slice = points.slice(Math.max(0, i - (window - 1)), i + 1);
    return { date: p.date, value: slice.reduce((t, x) => t + x.value, 0) / slice.length };
  });
}
