/* ============================================================
   grounded-engine.js — the rules of Grounded. Pure logic only:
   no DOM, no storage, no network. Everything the app shows about
   load, progression and decisions is DERIVED from the logs here,
   so it is deterministic, testable, and correct no matter when
   (or how late) the app is opened.
   ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GroundedEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TOTAL_DAYS = 42;
  const EVAL_DAYS = [9, 16, 23, 30, 37, 42];
  const BASELINE_METRICS = [
    { id: 'restlessness', label: 'Restlessness' },
    { id: 'sleep',        label: 'Sleep quality' },
    { id: 'energy',       label: 'Energy level' },
    { id: 'tension',      label: 'Tension / physical tightness' },
    { id: 'activity',     label: 'Activity level' },
  ];

  // ── PROTOCOL ────────────────────────────────────────────────
  const ZERO = { walk: 0, breath: 0, activation: 0, stillness: 0, unstructured: 0, autonomy: false };
  const SEGMENTS = [
    // from, to, phase, name, values
    [1, 2,   0, 'Phase 0 — Entry',                {}],
    [3, 5,   1, 'Phase 1 — Regulation',           { walk: 10 }],
    [6, 8,   1, 'Phase 1 — Regulation',           { walk: 10, breath: 2 }],
    [9, 10,  1, 'Phase 1 — Regulation',           { walk: 12, breath: 2 }],
    [11, 13, 2, 'Phase 2 — Load & Consistency',   { walk: 15, breath: 3, activation: 2 }],
    [14, 17, 2, 'Phase 2 — Load & Consistency',   { walk: 15, breath: 3, activation: 3, stillness: 2 }],
    [18, 20, 2, 'Phase 2 — Load & Consistency',   { walk: 18, breath: 4, activation: 3, stillness: 2 }],
    [21, 24, 2, 'Phase 2 — Load & Consistency',   { walk: 18, breath: 4, activation: 4, stillness: 3 }],
    [25, 28, 3, 'Phase 3 — Autonomy & Exposure',  { walk: 20, breath: 4, activation: 4, stillness: 3 }],
    [29, 32, 3, 'Phase 3 — Autonomy & Exposure',  { walk: 20, breath: 5, activation: 5, stillness: 5, unstructured: 10 }],
    [33, 34, 3, 'Phase 3 — Autonomy & Exposure',  { walk: 20, breath: 5, activation: 5, stillness: 5, unstructured: 10, autonomy: true }],
    [35, 42, 3, 'Phase 3 — Final Stability',      { walk: 20, breath: 5, activation: 5, stillness: 8, unstructured: 10, autonomy: true }],
  ];
  const PROTOCOL = [];
  SEGMENTS.forEach(([from, to, phase, phaseName, vals]) => {
    for (let d = from; d <= to; d++) PROTOCOL[d - 1] = Object.assign({}, ZERO, vals, { phase, phaseName });
  });

  function protocolFor(stage) {
    const i = Math.max(1, Math.min(TOTAL_DAYS, stage)) - 1;
    return Object.assign({}, PROTOCOL[i]);
  }
  function applyLoad(p, level) {
    const q = Object.assign({}, p);
    if (level === 'reduced') {
      if (q.walk > 0) q.walk = Math.max(5, q.walk - 5);
      q.breath = Math.max(0, q.breath - 1);
      q.activation = Math.max(0, q.activation - 1);
      q.stillness = Math.max(0, q.stillness - 1);
    }
    return q;
  }
  function taskList(p) {
    const t = [];
    if (p.walk > 0)       t.push({ key: 'walk',     tag: 'WALK',     minutes: p.walk,       name: p.autonomy ? 'Locomotion (self-scheduled)' : 'Locomotion', detail: p.walk + ' min — deliberate walking, no audio, no screen' });
    if (p.breath > 0)     t.push({ key: 'breath',   tag: 'BREATH',   minutes: p.breath,     name: 'Controlled breathing', detail: p.breath + ' min — 4 sec in, 6 sec out, nasal' });
    if (p.activation > 0) t.push({ key: 'activate', tag: 'ACTIVATE', minutes: p.activation, name: 'Physical activation',  detail: p.activation + ' min — jumping jacks, squats, or push-ups (your choice)' });
    if (p.stillness > 0)  t.push({ key: 'still',    tag: 'STILL',    minutes: p.stillness,  name: 'Stillness',            detail: p.stillness + ' min — sit or stand, no input, no reaction' });
    if (p.unstructured>0) t.push({ key: 'free',     tag: 'FREE',     minutes: p.unstructured, name: 'Unstructured movement', detail: p.unstructured + ' min — move without goal' });
    if (p.autonomy)       t.push({ key: 'autonomy', tag: 'AUTONOMY', minutes: null,         name: 'Autonomy block',       detail: "Select one task from today's list and execute independently" });
    return t;
  }

  // ── DATES (local calendar dates as 'YYYY-MM-DD'; never UTC-shifted) ──
  const pad = n => String(n).padStart(2, '0');
  function localISO(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function isValidISO(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  const toUTC = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const dayDiff = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 86400000);
  function addDaysISO(s, n) { const t = new Date(toUTC(s) + n * 86400000); return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()); }
  function calendarDay(startISO, todayISO) { return startISO ? Math.max(0, dayDiff(startISO, todayISO) + 1) : 0; }

  // ── STATE ───────────────────────────────────────────────────
  function defaultState() {
    return { v: 2, view: 'orientation', startDate: null, baseline: null, checkpoints: {}, logs: [],
             avenue2: { used: 0, last: null, requests: [] }, reminderTime: '18:00' };
  }
  const clampInt = v => { const n = Math.round(Number(v)); return (v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n >= 1 && n <= 10) ? n : null; };
  function cleanMetrics(o) {
    if (!o || typeof o !== 'object') return null;
    const out = {};
    for (const m of BASELINE_METRICS) { const n = clampInt(o[m.id]); if (n === null) return null; out[m.id] = n; }
    return out;
  }
  // Accepts a v2 state, a v1 export, or junk. Always returns a safe v2 state.
  function normalizeState(raw) {
    const s = defaultState(), notes = [];
    if (!raw || typeof raw !== 'object') return { state: s, notes };
    if (isValidISO(raw.startDate)) s.startDate = raw.startDate;
    s.baseline = cleanMetrics(raw.baseline);
    const byDay = {}; let dropped = 0;
    (Array.isArray(raw.logs) ? raw.logs : []).forEach(l => {
      if (!l || typeof l !== 'object') { dropped++; return; }
      const day = Math.round(Number(l.day !== undefined ? l.day : l.calendarDay));
      if (!(day >= 1 && day <= TOTAL_DAYS)) { dropped++; return; }
      const tsRaw = Number(l.ts !== undefined ? l.ts : l.timestamp);
      const e = { day, date: s.startDate ? addDaysISO(s.startDate, day - 1) : null, completed: !!l.completed,
                  effort: clampInt(l.effort), pre: clampInt(l.pre), post: clampInt(l.post), ts: Number.isFinite(tsRaw) ? tsRaw : null };
      if (l.steps && typeof l.steps === 'object') {
        const done = Math.round(Number(l.steps.done)), total = Math.round(Number(l.steps.total));
        if (Number.isFinite(done) && Number.isFinite(total) && done >= 0 && total >= done && total <= 12) e.steps = { done, total };
      }
      if (l.manual) e.manual = true;
      byDay[day] = e;
    });
    s.logs = Object.values(byDay).sort((a, b) => a.day - b.day);
    if (dropped) notes.push(dropped + ' invalid log entr' + (dropped === 1 ? 'y was' : 'ies were') + ' ignored.');
    ['21', '42'].forEach(k => {
      const c = raw.checkpoints && raw.checkpoints[k], vals = c && cleanMetrics(c.values);
      if (vals) s.checkpoints[k] = { date: isValidISO(c.date) ? c.date : null, values: vals };
    });
    const a = raw.avenue2 || {};
    s.avenue2.used = Math.max(0, Math.min(2, Math.round(Number(a.used !== undefined ? a.used : raw.avenue2Used)) || 0));
    const last = Math.round(Number(a.last !== undefined ? a.last : raw.avenue2LastDay));
    s.avenue2.last = (Number.isFinite(last) && last >= 1 && last <= TOTAL_DAYS) ? last : null;
    s.avenue2.requests = (Array.isArray(a.requests) ? a.requests : []).slice(0, 2)
      .map(r => ({ day: Math.round(Number(r && r.day)) || null, date: isValidISO(r && r.date) ? r.date : null }));
    if (typeof raw.reminderTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.reminderTime)) s.reminderTime = raw.reminderTime;
    s.view = s.startDate ? 'daily' : (raw.view === 'baseline' ? 'baseline' : 'orientation');
    return { state: s, notes };
  }
  function parseImport(text) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { return { ok: false, error: 'That file is not valid JSON.' }; }
    if (!obj || typeof obj !== 'object') return { ok: false, error: 'That file is not a Grounded export.' };
    const raw = (obj.state && typeof obj.state === 'object') ? obj.state : obj;
    if (!Array.isArray(raw.logs) && !raw.startDate && !raw.baseline) return { ok: false, error: 'No Grounded data found in that file.' };
    const r = normalizeState(raw);
    return { ok: true, state: r.state, notes: r.notes, legacy: !obj.state };
  }

  // ── TIMELINE: the single source of truth ─────────────────────
  function evaluateWindow(e, prevLevel, statusOf, logsByDay) {
    const start = Math.max(1, e - 6);
    let completed = 0, counted = 0; const efforts = [];
    for (let d = start; d <= e; d++) {
      const st = statusOf(d);
      if (st === 'entry') continue;
      counted++;
      if (st === 'completed') { completed++; const l = logsByDay[d]; if (l && l.effort != null) efforts.push(l.effort); }
    }
    const consistency = counted ? Math.round(completed / counted * 100) : 0;
    let missedRun = 0;
    for (let d = e; d >= 1; d--) { const st = statusOf(d); if (st === 'completed' || st === 'entry') break; missedRun++; }
    let sd = 0;
    if (efforts.length >= 3) {
      const m = efforts.reduce((a, b) => a + b, 0) / efforts.length;
      sd = Math.sqrt(efforts.reduce((a, b) => a + (b - m) * (b - m), 0) / efforts.length);
    }
    const highVar = sd > 2.5, hardLapse = missedRun >= 5;
    let level, reason;
    if (hardLapse || consistency < 40) {
      level = 'reduced';
      reason = hardLapse ? missedRun + ' consecutive days without a completed session.' : 'Consistency ' + consistency + '% (below 40%).';
    } else if (consistency < 70 || highVar) {
      level = 'frozen';
      reason = consistency < 70 ? 'Consistency ' + consistency + '% (40–69%).' : 'Effort varied widely (spread ' + sd.toFixed(1) + ').';
    } else {
      level = prevLevel === 'reduced' ? 'frozen' : 'normal';
      reason = 'Consistency ' + consistency + '%' + (prevLevel === 'reduced' ? ' — stepping back toward the plan.' : '.');
    }
    return { day: e, windowStart: start, windowEnd: e, completed, counted, consistency,
             spread: +sd.toFixed(2), missedRun, prev: prevLevel, level, reason, pending: false };
  }

  function buildTimeline(state, cd) {
    const logsByDay = {};
    (state.logs || []).forEach(l => { logsByDay[l.day] = l; });
    const N = Math.min(Math.max(cd, 0), TOTAL_DAYS);
    const statusOf = d => {
      if (d <= 2) return 'entry';
      const l = logsByDay[d];
      if (l) return l.completed ? 'completed' : 'skipped';
      return d < cd ? 'missed' : (d === cd ? 'today' : 'upcoming');
    };
    const days = [], evaluations = [];
    let level = 'normal', ptr = 0;
    for (let d = 1; d <= N; d++) {
      if (EVAL_DAYS.includes(d - 1)) { const ev = evaluateWindow(d - 1, level, statusOf, logsByDay); evaluations.push(ev); level = ev.level; }
      ptr = (d === 1) ? 1 : (level === 'normal' ? Math.min(TOTAL_DAYS, ptr + 1) : ptr);
      days.push({ day: d, status: statusOf(d), level, ptr, entry: d <= 2, log: logsByDay[d] || null });
    }
    // an evaluation day that has just closed (logged today, or process finished) — applies from tomorrow
    EVAL_DAYS.forEach(e => {
      if (e === N && N > 0 && (cd > N || logsByDay[N]) && !evaluations.some(x => x.day === e)) {
        const ev = evaluateWindow(e, level, statusOf, logsByDay); ev.pending = true; evaluations.push(ev);
      }
    });
    for (let d = N + 1; d <= TOTAL_DAYS; d++) days.push({ day: d, status: 'upcoming', level: null, ptr: null, entry: d <= 2, log: null });

    const complete = cd > TOTAL_DAYS || !!logsByDay[TOTAL_DAYS];
    const lastClosed = Math.min(TOTAL_DAYS, logsByDay[cd] ? cd : cd - 1);
    let missedRun = 0;
    for (let d = lastClosed; d >= 1; d--) { const st = statusOf(d); if (st === 'completed' || st === 'entry') break; missedRun++; }
    const cur = N > 0 ? days[N - 1] : null;
    return { cd, N, days, evaluations, complete, missedRun,
             level: cur ? cur.level : 'normal', ptr: cur ? cur.ptr : 1,
             protocol: cur ? applyLoad(protocolFor(cur.ptr), cur.level) : applyLoad(protocolFor(1), 'normal') };
  }

  function systemMessage(c) {
    const p = c.protocol;
    if (c.missedRun >= 5) return 'Activity has been inconsistent. Load adjusted.';
    if (c.missedRun >= 2) return 'Activity has been inconsistent.';
    if (c.cd === 21 && c.avenueEligible) return 'Optional structured review is now available.';
    if (c.level === 'frozen') return 'The duration has been held. Maintain consistency.';
    if (c.level === 'reduced') return 'Load has been reduced. Continue as described.';
    if (p.phase === 0) return 'Baseline recorded. Process begins tomorrow.';
    if (p.phase === 1) return "Today's focus is movement and breathing. Complete the steps as described.";
    if (p.phase === 2) return c.ptr >= 17 ? 'The duration has increased. Maintain consistency.' : 'Complete the steps as described. Maintain consistency.';
    if (c.ptr >= 35) return 'The structure remains the same. No new components.';
    if (p.autonomy) return "Complete today's actions at a time of your choosing. The structure remains the same.";
    return "Complete today's actions as described. The structure remains the same.";
  }

  // ── DERIVED FACTS ───────────────────────────────────────────
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  function summarize(state, tl) {
    const closed = tl.days.filter(d => ['completed', 'skipped', 'missed'].includes(d.status));
    const completed = closed.filter(d => d.status === 'completed').length;
    const logs = state.logs || [];
    const both = logs.filter(l => l.pre != null && l.post != null);
    const r1 = v => v === null ? null : +v.toFixed(1);
    return {
      counted: closed.length, completed,
      skipped: closed.filter(d => d.status === 'skipped').length,
      missed: closed.filter(d => d.status === 'missed').length,
      consistency: closed.length ? Math.round(completed / closed.length * 100) : 0,
      avgEffort: r1(avg(logs.filter(l => l.completed && l.effort != null).map(l => l.effort))),
      avgPre: r1(avg(logs.filter(l => l.pre != null).map(l => l.pre))),
      avgPost: r1(avg(logs.filter(l => l.post != null).map(l => l.post))),
      avgShift: r1(avg(both.map(l => l.post - l.pre))), shiftN: both.length,
      stage: tl.ptr, level: tl.level,
    };
  }
  function lowPostNote(logs) {
    const posts = (logs || []).filter(l => l.post != null).sort((a, b) => a.day - b.day).slice(-3);
    return posts.length === 3 && posts.every(l => l.post <= 2);
  }
  const LEVEL_LABEL = { normal: 'Stable', frozen: 'Held', reduced: 'Reduced' };

  // ── EXPORT HELPERS ──────────────────────────────────────────
  function buildICS(startISO, hhmm, nowDate) {
    const now = nowDate || new Date();
    const stamp = now.getUTCFullYear() + pad(now.getUTCMonth() + 1) + pad(now.getUTCDate()) + 'T' + pad(now.getUTCHours()) + pad(now.getUTCMinutes()) + pad(now.getUTCSeconds()) + 'Z';
    const t = (hhmm || '18:00').replace(':', '');
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Grounded//42-day process//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    for (let n = 1; n <= TOTAL_DAYS; n++) {
      const date = addDaysISO(startISO, n - 1).replace(/-/g, '');
      L.push('BEGIN:VEVENT', 'UID:grounded-day-' + n + '-' + startISO + '@grounded.local', 'DTSTAMP:' + stamp,
             'DTSTART:' + date + 'T' + t + '00', 'DURATION:PT30M', 'SUMMARY:Grounded — Day ' + n,
             'DESCRIPTION:Open Grounded and complete today\'s session.',
             'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Grounded — Day ' + n, 'END:VALARM', 'END:VEVENT');
    }
    L.push('END:VCALENDAR');
    return L.join('\r\n') + '\r\n';
  }

  function buildReviewText(state, tl, todayISO) {
    const sm = summarize(state, tl), out = [];
    const fmt = v => v === null || v === undefined ? '—' : v;
    out.push('GROUNDED — STRUCTURED REVIEW SUMMARY');
    out.push('Generated ' + todayISO + ' · Day ' + Math.min(tl.cd, TOTAL_DAYS) + ' of ' + TOTAL_DAYS + ' · Protocol stage ' + tl.ptr + ' · System status: ' + LEVEL_LABEL[tl.level]);
    out.push('');
    out.push('Self-observational record, prepared by the user to share at their own discretion.');
    out.push('Not medical or therapeutic advice.');
    out.push('');
    out.push('CONSISTENCY');
    out.push('  Completed ' + sm.completed + ' of ' + sm.counted + ' closed days (' + sm.consistency + '%) · skipped ' + sm.skipped + ' · not logged ' + sm.missed);
    [[3, 9], [10, 16], [17, 23], [24, 30], [31, 37], [38, 42]].forEach(([a, b], i) => {
      const ds = tl.days.filter(d => d.day >= a && d.day <= b && ['completed', 'skipped', 'missed'].includes(d.status));
      if (ds.length) out.push('  Days ' + a + '–' + b + ': ' + ds.filter(d => d.status === 'completed').length + '/' + ds.length);
    });
    out.push('');
    out.push('SESSION MEASURES (1–10, self-rated)');
    out.push('  Average effort: ' + fmt(sm.avgEffort) + ' · before: ' + fmt(sm.avgPre) + ' · after: ' + fmt(sm.avgPost) + ' · average shift: ' + (sm.avgShift === null ? '—' : (sm.avgShift > 0 ? '+' : '') + sm.avgShift + ' (n=' + sm.shiftN + ')'));
    out.push('');
    out.push('MEASURES OVER TIME (1–10)');
    BASELINE_METRICS.forEach(m => {
      out.push('  ' + m.label.padEnd(30) + ' baseline ' + fmt(state.baseline && state.baseline[m.id]) +
        ' · day 21 ' + fmt(state.checkpoints['21'] && state.checkpoints['21'].values[m.id]) +
        ' · day 42 ' + fmt(state.checkpoints['42'] && state.checkpoints['42'].values[m.id]));
    });
    out.push('');
    out.push('SYSTEM DECISIONS');
    if (!tl.evaluations.length) out.push('  No evaluations yet (first on day 9).');
    tl.evaluations.forEach(e => out.push('  Day ' + e.day + ' (days ' + e.windowStart + '–' + e.windowEnd + '): ' + LEVEL_LABEL[e.level] + ' — ' + e.reason));
    out.push('');
    out.push('DAILY RECORD');
    tl.days.filter(d => d.status !== 'upcoming' && d.status !== 'entry' && d.status !== 'today').forEach(d => {
      const l = d.log;
      out.push('  Day ' + String(d.day).padStart(2, ' ') + ': ' + d.status + (l ? ' · effort ' + fmt(l.effort) + ' · before ' + fmt(l.pre) + ' → after ' + fmt(l.post) : ''));
    });
    return out.join('\n') + '\n';
  }

  return { TOTAL_DAYS, EVAL_DAYS, BASELINE_METRICS, PROTOCOL, LEVEL_LABEL,
    protocolFor, applyLoad, taskList, localISO, isValidISO, dayDiff, addDaysISO, calendarDay,
    defaultState, normalizeState, parseImport, buildTimeline, systemMessage, summarize, lowPostNote,
    buildICS, buildReviewText };
});
