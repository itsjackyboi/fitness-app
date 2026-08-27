/* Training blocks — the calendar that replaces the old fixed six-week table.
 * Blocks sit back to back for as long as the user keeps adding them. There is
 * no "end of the program": if nothing is scheduled, the app says so and falls
 * back to maintenance maths rather than pretending a block is running. */

import { iso, addDays, daysBetween, isValidISO, parseISO } from './format.js';
import { uid } from './db.js';

export const BLOCK_TYPES = {
  cut:      { label: 'Cut',      blurb: 'Calorie deficit — losing fat while holding strength.' },
  maintain: { label: 'Maintain', blurb: 'Eating at maintenance — recovering and rebuilding.' },
  bulk:     { label: 'Bulk',     blurb: 'Modest surplus — adding size.' },
  custom:   { label: 'Custom',   blurb: 'Your own phase.' }
};

/* A cut this long or longer earns a deload in its final days. */
export const DELOAD_MIN_DAYS = 35;
export const DELOAD_TAIL_DAYS = 5;

export function makeBlock({ type = 'cut', label = '', startDate, endDate, calorieOverride = null, proteinOverride = null } = {}) {
  const kind = BLOCK_TYPES[type] ? type : 'custom';
  return {
    id: uid('blk'),
    type: kind,
    label: label || BLOCK_TYPES[kind].label,
    startDate,
    endDate,
    calorieOverride,
    proteinOverride,
    deloadDismissed: false,
    updatedAt: Date.now()
  };
}

/* The single seed block. Nothing is scheduled after it on purpose — what comes
 * next is the user's to enter, not ours to assume. */
export function seedBlocks() {
  const start = '2026-08-30';           /* Sunday */
  return [Object.assign(makeBlock({ type: 'cut', label: 'Cut', startDate: start, endDate: addDays(start, 41) }), { seeded: true })];
}

export function sortBlocks(blocks) {
  return blocks.slice().sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0));
}

export function blockLength(block) {
  if (!block || !isValidISO(block.startDate) || !isValidISO(block.endDate)) return 0;
  return daysBetween(block.startDate, block.endDate) + 1;   /* inclusive */
}

export function containsDate(block, date) {
  if (!block) return false;
  return date >= block.startDate && date <= block.endDate;
}

export function activeBlock(blocks, date) {
  return sortBlocks(blocks).find((b) => containsDate(b, date)) || null;
}

export function nextBlock(blocks, date) {
  return sortBlocks(blocks).find((b) => b.startDate > date) || null;
}

export function previousBlock(blocks, date) {
  const past = sortBlocks(blocks).filter((b) => b.endDate < date);
  return past.length ? past[past.length - 1] : null;
}

export function blockProgress(block, date) {
  const total = blockLength(block);
  if (!total) return null;
  const day = daysBetween(block.startDate, date) + 1;      /* 1-based */
  return {
    day,
    totalDays: total,
    week: Math.max(1, Math.ceil(day / 7)),
    totalWeeks: Math.ceil(total / 7),
    daysLeft: total - day,
    pct: Math.max(0, Math.min(1, day / total))
  };
}

export function deloadStartDate(block) {
  if (!block || block.type !== 'cut') return null;
  if (blockLength(block) < DELOAD_MIN_DAYS) return null;
  return addDays(block.endDate, -(DELOAD_TAIL_DAYS - 1));
}

export function isDeloadWindow(block, date) {
  const start = deloadStartDate(block);
  return !!start && date >= start && date <= block.endDate;
}

/* Which stretch of the block we're in — drives the coaching note. */
export function phaseOf(block, date) {
  if (!block || !containsDate(block, date)) return null;
  if (isDeloadWindow(block, date)) return 'deload';
  const p = blockProgress(block, date);
  const frac = (p.day - 1) / Math.max(1, p.totalDays);
  return frac < 1 / 3 ? 'early' : frac < 2 / 3 ? 'mid' : 'late';
}

/* Overlapping blocks aren't fatal — activeBlock just takes the earliest — but
 * the calendar flags them so the user can see what they did. */
export function findOverlaps(blocks) {
  const sorted = sortBlocks(blocks.filter((b) => isValidISO(b.startDate) && isValidISO(b.endDate)));
  const out = [];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].startDate <= sorted[i - 1].endDate) out.push([sorted[i - 1], sorted[i]]);
  }
  return out;
}

export function validateBlock(block) {
  const errs = [];
  if (!isValidISO(block.startDate)) errs.push('Start date is not a valid date.');
  if (!isValidISO(block.endDate)) errs.push('End date is not a valid date.');
  if (errs.length) return errs;
  if (block.endDate < block.startDate) errs.push('The end date falls before the start date.');
  if (blockLength(block) > 366 * 3) errs.push('That block is longer than three years — check the dates.');
  return errs;
}

/* A gap between the end of one block and the start of the next. */
export function findGaps(blocks) {
  const sorted = sortBlocks(blocks);
  const out = [];
  for (let i = 1; i < sorted.length; i++) {
    const gapStart = addDays(sorted[i - 1].endDate, 1);
    if (gapStart < sorted[i].startDate) out.push({ from: gapStart, to: addDays(sorted[i].startDate, -1) });
  }
  return out;
}
