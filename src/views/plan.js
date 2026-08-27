import * as state from '../state.js';
import { BLOCK_TYPES, makeBlock, sortBlocks, blockLength, blockProgress, activeBlock,
         deloadStartDate, validateBlock, findOverlaps, findGaps } from '../blocks.js';
import { SWAP_RULES, NON_NEGOTIABLES } from '../data/templates.js';
import { computeTargets } from '../nutrition.js';
import { today, fmtLong, fmtShort, addDays, esc, commas, daysBetween } from '../format.js';

let editing = null;   /* block id being edited, or 'new' */

function blockForm(block) {
  const b = block || {};
  return '<div class="card pad">' +
    '<div class="field"><label>Type</label><select id="bType">' +
      Object.entries(BLOCK_TYPES).map(([k, v]) =>
        '<option value="' + k + '"' + (b.type === k ? ' selected' : '') + '>' + esc(v.label) + '</option>').join('') +
    '</select></div>' +
    '<div class="field"><label>Label</label><input type="text" id="bLabel" value="' + esc(b.label || '') + '" placeholder="Cut"></div>' +
    '<div class="formgrid">' +
      '<div class="field"><label>Starts</label><input type="date" id="bStart" value="' + esc(b.startDate || today()) + '"></div>' +
      '<div class="field"><label>Ends</label><input type="date" id="bEnd" value="' + esc(b.endDate || addDays(today(), 41)) + '"></div>' +
    '</div>' +
    '<div class="formgrid">' +
      '<div class="field"><label>Calories (optional)</label><input type="number" id="bKcal" inputmode="numeric" value="' +
        (b.calorieOverride != null ? esc(b.calorieOverride) : '') + '" placeholder="auto"></div>' +
      '<div class="field"><label>Protein g/lb (optional)</label><input type="number" id="bProt" inputmode="decimal" step="0.05" value="' +
        (b.proteinOverride != null ? esc(b.proteinOverride) : '') + '" placeholder="auto"></div>' +
    '</div>' +
    '<p class="muted tiny" style="margin:0 0 10px">Leave both blank and the targets are computed from your logged bodyweight. ' +
      'Fill one in and it overrides the calculation for this block only.</p>' +
    '<div class="btnrow"><button class="btn ghost" id="bCancel">Cancel</button>' +
      '<button class="btn blue" id="bSave">Save block</button></div>' +
    '<div id="bErr" class="muted" style="margin-top:6px"></div>' +
  '</div>';
}

function blockCard(b, date) {
  const p = blockProgress(b, date);
  const isNow = b.startDate <= date && b.endDate >= date;
  const len = blockLength(b);
  const weeks = Math.round(len / 7 * 10) / 10;
  const deload = deloadStartDate(b);
  const t = computeTargets({ settings: state.get.settings(), dailyLogs: state.get.dailyLogs(), block: b, date: isNow ? date : b.startDate });
  return '<div class="blockcard ' + esc(b.type) + (isNow ? ' now' : '') + '">' +
    '<div class="top"><span class="w">' + esc(b.label) + (isNow ? ' — now' : '') + '</span>' +
      '<span class="dates">' + fmtShort(b.startDate) + ' → ' + fmtShort(b.endDate) + '</span></div>' +
    '<p class="muted" style="margin:4px 0 0">' + weeks + ' week' + (weeks === 1 ? '' : 's') + ' · ' +
      commas(t.calories) + ' kcal · ' + t.protein + ' g protein' +
      (b.calorieOverride != null ? ' (your override)' : '') + '</p>' +
    (deload ? '<p class="muted tiny" style="margin:3px 0 0">Deload from ' + fmtShort(deload) + '</p>' : '') +
    (isNow ? '<div class="bar"><i style="width:' + Math.round(p.pct * 100) + '%"></i></div>' +
      '<p class="muted tiny" style="margin:4px 0 0">Week ' + p.week + ' of ' + p.totalWeeks + ' · day ' + p.day + ' of ' + p.totalDays + '</p>' : '') +
    '<div class="btnrow" style="margin-top:8px"><button class="act" data-edit="' + esc(b.id) + '">Edit</button>' +
      '<button class="act danger" data-del="' + esc(b.id) + '">Delete</button></div>' +
  '</div>';
}

export default function render(el, ui) {
  const date = today();
  const blocks = sortBlocks(state.get.blocks());
  const active = activeBlock(blocks, date);
  const t = computeTargets({ settings: state.get.settings(), dailyLogs: state.get.dailyLogs(), block: active, date });

  const overlaps = findOverlaps(blocks);
  const gaps = findGaps(blocks);
  const last = blocks[blocks.length - 1];

  const tail = !blocks.length
    ? '<div class="notebox">No blocks yet. Add one and the app follows it — calories, deload and the Today banner all key off it.</div>'
    : last.endDate < date
      ? '<div class="notebox warn">Your last block ended ' + fmtShort(last.endDate) + '. Add the next one when you&rsquo;re ready — ' +
        'the app keeps working in the meantime, just on maintenance numbers.</div>'
      : '<div class="notebox">Scheduled through <b>' + fmtLong(last.endDate) + '</b>. There is no end to the program — add the next block whenever you decide what it is.</div>';

  el.innerHTML =
    '<h2 class="sec">Training blocks</h2>' +
    tail +
    (overlaps.length ? '<div class="notebox warn">' + overlaps.length + ' pair of blocks overlap. The earlier one wins on shared days.</div>' : '') +
    (gaps.length ? '<div class="notebox">' + gaps.length + ' gap' + (gaps.length === 1 ? '' : 's') + ' between blocks — those days use maintenance numbers.</div>' : '') +
    (editing === 'new' ? blockForm(null) : '') +
    blocks.map((b) => (editing === b.id ? blockForm(b) : blockCard(b, date))).join('') +
    (editing ? '' : '<div class="btnrow one"><button class="btn blue" id="addBlock">Add a block</button></div>') +

    '<h2 class="sec">Non-negotiables</h2><ul class="rules">' +
      NON_NEGOTIABLES.map((r) => {
        const k = r.dyn === 'protein' ? t.protein + 'g'
                : r.dyn === 'steps' ? commas(t.stepTarget)
                : r.k;
        return '<li><span class="k">' + esc(k) + '</span><span>' + esc(r.label) +
          (r.dyn === 'steps' ? ' Floor ' + commas(t.stepFloor) + '.' : '') +
          (r.dyn ? ' <em class="muted tiny">(recalculated from your logged weight)</em>' : '') + '</span></li>';
      }).join('') +
    '</ul>' +

    '<h2 class="sec">Swapping exercises</h2><div class="card pad">' +
      SWAP_RULES.map(([h, p]) => '<p style="margin:0 0 8px;font-size:13.5px"><b>' + esc(h) + '</b> ' + esc(p) + '</p>').join('') +
    '</div>' +

    '<h2 class="sec">Between blocks</h2><div class="card pad">' +
      '<p style="margin:0 0 8px;font-size:13.5px"><b>Reverse to maintenance.</b> After a cut, add roughly 200 calories a week until you reach your maintenance number. ' +
        'You will gain a few pounds the first week; that is food volume and glycogen, not fat.</p>' +
      '<p style="margin:0 0 8px;font-size:13.5px"><b>Then hold it.</b> Hunger normalises and your lifts rebound here. Skipping this is the main reason people rebound past where they started.</p>' +
      '<p style="margin:0;font-size:13.5px"><b>Then decide.</b> Two or three blocks with real maintenance breaks between them will get you further, and keep more muscle, than one long grind.</p>' +
    '</div>';

  const add = el.querySelector('#addBlock');
  if (add) add.onclick = () => { editing = 'new'; ui.refresh(); };
  el.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => { editing = b.dataset.edit; ui.refresh(); });
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    const blk = state.get.blocks().find((x) => x.id === b.dataset.del);
    if (!blk) return;
    if (!confirm('Delete "' + blk.label + '"? Sessions logged during it are not affected.')) return;
    await state.deleteBlock(blk.id);
    ui.toast('Block deleted');
  });

  const cancel = el.querySelector('#bCancel');
  if (cancel) cancel.onclick = () => { editing = null; ui.refresh(); };
  const save = el.querySelector('#bSave');
  if (save) save.onclick = async () => {
    const existing = editing !== 'new' ? state.get.blocks().find((x) => x.id === editing) : null;
    const type = el.querySelector('#bType').value;
    const kcal = el.querySelector('#bKcal').value;
    const prot = el.querySelector('#bProt').value;
    const draft = Object.assign({}, existing || makeBlock({ type }), {
      type,
      label: el.querySelector('#bLabel').value.trim() || BLOCK_TYPES[type].label,
      startDate: el.querySelector('#bStart').value,
      endDate: el.querySelector('#bEnd').value,
      calorieOverride: kcal === '' ? null : Number(kcal),
      proteinOverride: prot === '' ? null : Number(prot)
    });
    const errs = validateBlock(draft);
    if (errs.length) { el.querySelector('#bErr').innerHTML = '<span style="color:var(--red)">' + esc(errs.join(' ')) + '</span>'; return; }
    await state.saveBlock(draft);
    editing = null;
    ui.toast(existing ? 'Block updated' : 'Block added');
  };
}
