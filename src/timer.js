/* Rest timer.
 *
 * Two things make this reliable at the gym rather than merely present:
 *  - the countdown is derived from a wall-clock deadline, never accumulated
 *    from interval ticks, so a backgrounded tab resumes with the right number
 *    instead of drifting behind;
 *  - a screen wake lock is held for the duration, which is the whole reason
 *    this needs no background-notification infrastructure.
 *
 * iOS has no vibration API, so the end cue is audio plus a large visual change.
 */

const RESUME_KEY = 'fw:timer:endsAt';

export function createTimer({ onTick, onEnd, onWakeChange } = {}) {
  let endsAt = null;
  let total = 0;
  let raf = null;
  let wakeLock = null;
  let audioCtx = null;
  let muted = false;
  let label = '';

  /* iOS only lets an AudioContext start inside a user gesture, so this is
   * called from the same tap that starts the timer. */
  function unlockAudio() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (_) { /* audio is a nicety, never a blocker */ }
  }

  function beep() {
    if (muted) return;
    try {
      if (!audioCtx) return;
      const now = audioCtx.currentTime;
      [0, 0.22, 0.44].forEach((offset, i) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = i === 2 ? 1046 : 784;
        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.35, now + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.18);
        osc.connect(gain); gain.connect(audioCtx.destination);
        osc.start(now + offset); osc.stop(now + offset + 0.2);
      });
    } catch (_) {}
  }

  async function acquireWake() {
    try {
      if (!('wakeLock' in navigator)) { if (onWakeChange) onWakeChange(false, 'unsupported'); return; }
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; if (onWakeChange) onWakeChange(false, 'released'); });
      if (onWakeChange) onWakeChange(true, 'held');
    } catch (err) {
      wakeLock = null;
      if (onWakeChange) onWakeChange(false, err && err.name ? err.name : 'failed');
    }
  }

  function releaseWake() {
    try { if (wakeLock) wakeLock.release(); } catch (_) {}
    wakeLock = null;
    if (onWakeChange) onWakeChange(false, 'released');
  }

  function remaining() {
    if (!endsAt) return 0;
    return Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  }

  function loop() {
    if (!endsAt) return;
    const left = remaining();
    if (onTick) onTick(left, total, label);
    if (left <= 0) { finish(); return; }
    raf = setTimeout(loop, 250);
  }

  function finish() {
    clearTimeout(raf); raf = null;
    endsAt = null;
    try { sessionStorage.removeItem(RESUME_KEY); } catch (_) {}
    beep();
    releaseWake();
    if (onEnd) onEnd();
  }

  function start(seconds, name) {
    unlockAudio();
    total = seconds;
    label = name || '';
    endsAt = Date.now() + seconds * 1000;
    try { sessionStorage.setItem(RESUME_KEY, JSON.stringify({ endsAt, total, label })); } catch (_) {}
    acquireWake();
    clearTimeout(raf);
    loop();
  }

  function stop() {
    clearTimeout(raf); raf = null;
    endsAt = null;
    try { sessionStorage.removeItem(RESUME_KEY); } catch (_) {}
    releaseWake();
    if (onTick) onTick(0, total, label);
  }

  function adjust(deltaSeconds) {
    if (!endsAt) return;
    endsAt = Math.max(Date.now(), endsAt + deltaSeconds * 1000);
    total = Math.max(total + deltaSeconds, remaining());
    try { sessionStorage.setItem(RESUME_KEY, JSON.stringify({ endsAt, total, label })); } catch (_) {}
    if (onTick) onTick(remaining(), total, label);
  }

  /* Reopening mid-rest should pick the countdown back up where it really is. */
  function resume() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(RESUME_KEY) || 'null');
      if (!saved || !saved.endsAt) return false;
      if (saved.endsAt - Date.now() <= 0) { sessionStorage.removeItem(RESUME_KEY); return false; }
      endsAt = saved.endsAt; total = saved.total || 90; label = saved.label || '';
      acquireWake();
      loop();
      return true;
    } catch (_) { return false; }
  }

  /* A wake lock is dropped whenever the page is hidden; take it back on return. */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && endsAt) {
      if (!wakeLock) acquireWake();
      loop();
    }
  });

  return {
    start, stop, adjust, resume, remaining, unlockAudio,
    isRunning: () => !!endsAt,
    total: () => total,
    label: () => label,
    hasWakeLock: () => !!wakeLock,
    setMuted: (v) => { muted = !!v; },
    isMuted: () => muted,
    testBeep: () => { unlockAudio(); beep(); }
  };
}

export function fmtClock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
