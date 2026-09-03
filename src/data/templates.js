/* Default session lineups — ported verbatim from the previous build.
 * These are the *seed* defaults. The user's own saved lineups live in the
 * `templateSets` store and override these; this file is only ever the fallback. */

export const SESSION_TYPES = {
  chestTri:      { n: 'Chest',  full: 'Chest & Triceps',   sub: 'Press focus · side delts',            ex: ['dbflat', 'dbincline', 'cablefly', 'cablelat', 'pushdown', 'ohext'] },
  backBi:        { n: 'Back',   full: 'Back & Biceps',     sub: 'Vertical and horizontal pull · rear delts', ex: ['pullup', 'pulldown', 'cablerow', 'facepull', 'inclinecurl', 'hammer'] },
  legs:          { n: 'Legs',   full: 'Legs',              sub: 'Quads, hamstrings, glutes, calves',   ex: ['bss', 'rdl', 'legext', 'lyingcurl', 'calf', 'hlr'] },
  shouldersArms: { n: 'Arms',   full: 'Shoulders & Arms',  sub: 'Delts, biceps, triceps, calves',      ex: ['dbohp', 'dblat', 'cablecurl', 'skull', 'kickback', 'seatedcalf'] },
  cardio:        { n: 'Cardio', full: 'Cardio',            sub: 'Zone 2 · 30–45 min',                  ex: ['treadwalk'] },
  extra:         { n: 'Extra',  full: 'Extra',             sub: 'Optional · 30 min · 2 RIR, no grinding', ex: ['goblet', 'hipthrust', 'seatedcurl', 'cablepress', 'strarm', 'cablecrunch'] }
};

export const SESSION_ORDER = ['chestTri', 'backBi', 'legs', 'shouldersArms', 'cardio', 'extra'];

/* The previous upper/lower split. Kept ONLY so sessions logged under it, and
 * backups exported from it, still resolve to a readable name. Never offered in
 * the picker — SESSION_ORDER is the list of what you can start today. */
export const LEGACY_SESSION_TYPES = {
  upperA: { n: 'Up A', full: 'Upper A', sub: 'Heavy · push emphasis', ex: ['pullup', 'dbflat', 'cablerow', 'dbohp', 'cablelat', 'pushdown', 'inclinecurl'] },
  lowerA: { n: 'Lo A', full: 'Lower A', sub: 'Squat pattern · quad emphasis', ex: ['bss', 'goblet', 'legext', 'seatedcurl', 'calf', 'hlr'] },
  upperB: { n: 'Up B', full: 'Upper B', sub: 'Hypertrophy · pull emphasis', ex: ['pulldown', 'dbincline', 'csrow', 'cablefly', 'facepull', 'hammer', 'ohext'] },
  lowerB: { n: 'Lo B', full: 'Lower B', sub: 'Hinge pattern · hamstring emphasis', ex: ['rdl', 'lunge', 'lyingcurl', 'legext15', 'pullthrough', 'cablecrunch'] }
};

/* Use this for looking up a label or lineup by type; use SESSION_TYPES when
 * deciding what to offer. */
export const ALL_SESSION_TYPES = Object.assign({}, LEGACY_SESSION_TYPES, SESSION_TYPES);

/* Where an old session type lands in the new split, for migrating a saved
 * weekly schedule without losing which days you train. */
export const LEGACY_TYPE_MAP = {
  upperA: 'chestTri', upperB: 'backBi', lowerA: 'legs', lowerB: 'shouldersArms', extra: 'extra'
};

/* Which session lands on which weekday. 0=Sun. Null = rest day.
 * Drives the Tier 1 "today's session not logged yet" banner. Editable in Settings. */
export const DEFAULT_WEEK = { 0: 'cardio', 1: 'chestTri', 2: 'backBi', 3: 'cardio', 4: 'legs', 5: 'shouldersArms', 6: 'extra' };

/* Days you are not expected to hit. The banner stays muted rather than nagging,
 * and still turns green if you do log one. */
export const DEFAULT_OPTIONAL_DAYS = { 0: true, 6: true };

/* Coaching notes, generalised from the old fixed six-week table.
 * The old version keyed these to weeks 1-6 of one hardcoded cut. These key off
 * *position within whatever block is active*, so they work for a 3-week
 * maintenance block or a 10-week cut just the same. */
export const PHASE_NOTES = {
  cut: {
    early:  { h: 'Calibration', p: 'Find your working weights. Stop 2–3 reps shy of failure and log every number — this stretch is calibration, not heroics.', s: 'Expect a fast first drop. Most of it is water and glycogen, so do not get attached to it.' },
    mid:    { h: 'Push', p: 'Push to 1–2 RIR. The progression clock is running: beat last session’s reps at the same weight.', s: 'This is where the trend line should settle into a steady slope.' },
    late:   { h: 'Hold the line', p: 'Matching last week’s numbers on lower food is a win, not a plateau. If you are run down, drop a set — never drop the weight.', s: 'Consider a refeed day at maintenance with extra carbs and the same protein.' },
    deload: { h: 'Deload', p: 'Cut your working sets by about a third and hold the same weights. Keep 3–4 RIR. You are shedding fatigue, not chasing numbers.', s: 'Then reassess: another block, or a stretch at maintenance.' }
  },
  maintain: {
    early:  { h: 'Reverse in', p: 'Add food back gradually rather than all at once. You will gain a few pounds in the first week; that is food volume and glycogen, not fat.', s: 'Lifts usually jump quickly here.' },
    mid:    { h: 'Rebuild', p: 'Eat at maintenance and train hard. This is the stretch where strength comes back and hunger normalises.', s: 'Weight should be roughly flat. Flat is the goal.' },
    late:   { h: 'Decide', p: 'Two or three blocks with real maintenance breaks between them will get you further, and keep more muscle, than one long grind.', s: 'Add the next block to the calendar when you are ready.' },
    deload: { h: 'Easy week', p: 'Keep the sessions short and submaximal. Nothing to prove here.', s: '' }
  },
  bulk: {
    early:  { h: 'Ramp up', p: 'Add food steadily and let the extra work capacity show up in your top sets.', s: 'Some weight gain is expected — watch the rate, not the daily number.' },
    mid:    { h: 'Build', p: 'This is the stretch where sets and reps should visibly climb. Add weight when you clear the top of the rep range at 1–2 RIR.', s: 'Aim for slow, steady gain.' },
    late:   { h: 'Consolidate', p: 'Keep pushing the lifts, but if weight is climbing faster than strength, trim the surplus.', s: 'Plan the next block before this one ends.' },
    deload: { h: 'Deload', p: 'Drop about a third of your sets, hold the weights, and let fatigue clear.', s: '' }
  }
};
PHASE_NOTES.custom = PHASE_NOTES.maintain;

/* Evergreen reference, carried over from the old Plan tab. */
export const SWAP_RULES = [
  ['Machine taken?', 'Swap for something in the same muscle group with a similar rep range. The group is what matters, not the specific lift.'],
  ['Keep the pattern.', 'A press swaps for a press, a row for a row, a hinge for a hinge. Don’t replace your only hamstring lift with more quad work because the leg curl was busy.'],
  ['Keep the order.', 'Whatever you swap in, the hardest compound still goes first while you’re fresh. Isolation stays at the end.']
];

/* The two numeric rules are computed at render time, never hardcoded —
 * `dyn` names which live value fills the slot. */
export const NON_NEGOTIABLES = [
  { dyn: 'protein', label: 'Protein, every day. The single biggest lever on how much muscle survives a cut.' },
  { dyn: 'steps', label: 'Step target, with a hard floor. Rest days included — that’s meaningful daily calorie burn at your bodyweight.' },
  { k: '7 hrs', label: 'Sleep minimum. Short sleep in a deficit shifts the weight you lose from fat toward muscle.' },
  { k: '7-day avg', label: 'The only scale number that means anything. Daily weight swings 3+ lb on water alone.' },
  { k: '1–2 RIR', label: 'Leave one or two reps in the tank on working sets. Heavy weight is what tells your body to keep the muscle.' },
  { k: 'Cut sets', label: 'If you’re run down, drop a set — never drop the weight.' }
];
