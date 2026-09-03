import * as state from '../state.js';
import { GROUPS, EQNAME, equipmentLabel } from '../data/exercises.js';
import { SESSION_ORDER } from '../data/templates.js';
import { esc } from '../format.js';

let query = '';

export default function render(el, ui) {
  const lib = state.allExercises();
  const q = query.trim().toLowerCase();

  const body = GROUPS.map((g) => {
    const ids = Object.keys(lib).filter((id) => {
      const e = lib[id];
      if (e.g !== g) return false;
      if (!q) return true;
      const eq = (e.eq || []).map((t) => EQNAME[t] || t).join(' ').toLowerCase();
      return e.n.toLowerCase().includes(q) || g.toLowerCase().includes(q) || eq.includes(q) ||
             (e.cue || '').toLowerCase().includes(q);
    });
    if (!ids.length) return '';
    return '<div class="grouplab">' + esc(g) + '</div>' + ids.map((id) => {
      const e = lib[id];
      const eqLabel = equipmentLabel(id) || (e.eq || []).map((t) => EQNAME[t] || t).join(' · ');
      return '<details class="acc"><summary>' + esc(e.n) + (e.custom ? ' <span class="muted tiny">custom</span>' : '') + '</summary>' +
        '<div class="accbody">' +
          '<div class="eqtag">Needs: ' + esc(eqLabel) + ' &nbsp;·&nbsp; ' + esc(e.t) + '</div>' +
          (e.how && e.how.length ? '<ol>' + e.how.map((h) => '<li>' + esc(h) + '</li>').join('') + '</ol>' : '') +
          (e.cue ? '<p class="muted" style="margin:8px 0 0">' + esc(e.cue) + '</p>' : '') +
          (e.miss ? '<div class="miss"><b>Watch out</b>' + esc(e.miss) + '</div>' : '') +
          '<div class="btnrow one" style="margin-top:10px"><button class="act" data-log="' + esc(id) + '">Add to today&rsquo;s session</button></div>' +
        '</div></details>';
    }).join('');
  }).join('');

  el.innerHTML =
    '<h2 class="sec">How to do it</h2>' +
    '<input class="srch" id="guideSrch" type="search" placeholder="Search exercises, muscle group or equipment" value="' + esc(query) + '">' +
    (body || '<p class="muted" style="margin-top:12px">Nothing matches that.</p>') +
    '<p class="muted tiny" style="margin-top:14px">' + Object.keys(lib).length + ' exercises. Add your own in Settings.</p>';

  const s = el.querySelector('#guideSrch');
  s.oninput = () => {
    query = s.value;
    const pos = s.selectionStart;
    ui.refresh();
    const again = document.querySelector('#guideSrch');
    if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (_) {} }
  };

  el.querySelectorAll('[data-log]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.log;
    if (!ui.sessionType) {
      const week = state.get.settings().week || {};
      ui.sessionType = week[new Date(ui.date + 'T12:00:00').getDay()] || SESSION_ORDER[0];
    }
    await state.mutatePlan(ui.date, ui.sessionType, (ids) => { if (!ids.includes(id)) ids.push(id); return ids; });
    ui.toast(state.exercise(id).n + ' added to today');
    ui.go('log');
  });
}
