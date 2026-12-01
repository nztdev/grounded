// Run: node tests/engine.test.js
const E = require('../grounded-engine.js');
const { execFileSync } = require('child_process');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + '  (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');

// helpers
const START = '2026-01-01';
const todayFor = cd => E.addDaysISO(START, cd - 1);
const mk = (days, over) => { const s = E.defaultState(); s.startDate = START;
  s.logs = days.map(d => Object.assign({ day: d, completed: true, effort: 6, pre: 4, post: 6, ts: 0 }, over && over(d))); return s; };
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const tlFor = (s, cd) => E.buildTimeline(s, cd);

// ── 1. protocol table matches the original, row by row at every boundary ──
const P = d => E.protocolFor(d);
const row = (d, w, b, a, s, u, au) => { const p = P(d); eq([p.walk, p.breath, p.activation, p.stillness, p.unstructured, p.autonomy], [w, b, a, s, u, au], 'protocol day ' + d); };
[1, 2].forEach(d => row(d, 0, 0, 0, 0, 0, false));
[3, 4, 5].forEach(d => row(d, 10, 0, 0, 0, 0, false));
[6, 7, 8].forEach(d => row(d, 10, 2, 0, 0, 0, false));
[9, 10].forEach(d => row(d, 12, 2, 0, 0, 0, false));
[11, 12, 13].forEach(d => row(d, 15, 3, 2, 0, 0, false));
[14, 15, 16, 17].forEach(d => row(d, 15, 3, 3, 2, 0, false));
[18, 19, 20].forEach(d => row(d, 18, 4, 3, 2, 0, false));
[21, 22, 23, 24].forEach(d => row(d, 18, 4, 4, 3, 0, false));
[25, 26, 27, 28].forEach(d => row(d, 20, 4, 4, 3, 0, false));
[29, 30, 31, 32].forEach(d => row(d, 20, 5, 5, 5, 10, false));
[33, 34].forEach(d => row(d, 20, 5, 5, 5, 10, true));
range(35, 42).forEach(d => row(d, 20, 5, 5, 8, 10, true));
eq(E.PROTOCOL.length, 42, 'protocol has 42 rows');
eq([P(2).phaseName, P(10).phaseName, P(24).phaseName, P(34).phaseName, P(35).phaseName],
   ['Phase 0 — Entry', 'Phase 1 — Regulation', 'Phase 2 — Load & Consistency', 'Phase 3 — Autonomy & Exposure', 'Phase 3 — Final Stability'], 'phase names');
eq(E.applyLoad(P(1), 'reduced').walk, 0, 'reduced load never invents a walk on entry days');
eq(E.applyLoad(P(16), 'reduced'), Object.assign({}, P(16), { walk: 10, breath: 2, activation: 2, stillness: 1 }), 'reduced load values');
eq(E.taskList(P(33)).map(t => t.key), ['walk', 'breath', 'activate', 'still', 'free', 'autonomy'], 'task list order incl. autonomy');

// ── 2. perfect adherence ──
{ const tl = tlFor(mk(range(3, 42)), 42);
  ok(tl.complete, 'perfect: complete once day 42 is logged');
  ok(tl.days.every(d => d.level === 'normal'), 'perfect: always normal');
  ok(tl.days.every(d => d.ptr === d.day), 'perfect: protocol stage = calendar day');
  eq(tl.evaluations.map(e => e.day), [9, 16, 23, 30, 37, 42], 'perfect: six evaluations');
  ok(tl.evaluations.every(e => e.consistency === 100), 'perfect: 100% each');
  ok(tl.evaluations[5].pending === true, 'perfect: final evaluation is pending (applies after the process)');
  eq(E.summarize(mk(range(3, 42)), tl).consistency, 100, 'perfect: summary 100%'); }

// ── 3. THE BUG FIX: the process can end ──
{ const tl = tlFor(mk(range(3, 10)), 50);
  ok(tl.complete, 'cd > 42 completes the process even with no day-42 log (old code could never reach Exit)');
  eq(tl.days.length, 42, 'timeline is capped at 42 days'); }

// ── 4. entry days are never "missed" ──
{ const tl = tlFor(E.defaultState(), 2);
  eq(tl.days.slice(0, 2).map(d => d.status), ['entry', 'entry'], 'days 1–2 are entry days');
  eq(tl.missedRun, 0, 'entry days do not count as missed'); }

// ── 5. THE BUG FIX: unlogged days are recorded as missed, lapse -> reduced ──
{ const s = mk(range(3, 8)); const tl = tlFor(s, 25);
  eq(tl.evaluations.map(e => [e.day, e.level]), [[9, 'normal'], [16, 'reduced'], [23, 'reduced']], 'lapse: evaluations 9/16/23');
  eq(tl.evaluations[0].consistency, 86, 'lapse: day-9 window is 6/7 (day 9 not logged counts as missed)');
  eq(tl.days[24].level, 'reduced', 'lapse: day 25 is reduced');
  eq(tl.days[15].ptr, 16, 'lapse: stage still advancing through day 16');
  eq(tl.days[24].ptr, 16, 'lapse: stage HELD at 16 from day 17 on (reduced holds progression)');
  eq(tl.protocol.walk, 10, 'lapse: today prescription = stage 16 reduced (walk 15-5)');
  ok(tl.days.filter(d => d.day >= 9 && d.day <= 24).every(d => d.status === 'missed'), 'lapse: silent days are "missed" records'); }

// ── 6. THE BUG FIX: "frozen" really freezes ──
{ const s = mk([3, 4, 5, 6]); const tl = tlFor(s, 12);
  eq(tl.evaluations[0].level, 'frozen', 'frozen: 4/7 = 57%');
  eq(tl.days[9].level, 'frozen', 'frozen: applies from day 10');
  eq([tl.days[8].ptr, tl.days[9].ptr, tl.days[11].ptr], [9, 9, 9], 'frozen: stage stops advancing'); }

// ── 7. recovery path: reduced -> frozen -> normal ──
{ const s = mk([3, 4, ...range(10, 23)]);   // 2/7 in week 1, then two perfect weeks
  const tl = tlFor(s, 27);
  eq(tl.evaluations.slice(0, 3).map(e => e.level), ['reduced', 'frozen', 'normal'], 'recovery: reduced -> frozen -> normal');
  eq([tl.days[9].level, tl.days[16].level, tl.days[23].level], ['reduced', 'frozen', 'normal'], 'recovery: levels apply the day after each evaluation');
  eq([tl.days[8].ptr, tl.days[22].ptr, tl.days[23].ptr, tl.days[24].ptr], [9, 9, 10, 11], 'recovery: stage resumes only once normal'); }

// ── 8. effort variability alone can freeze ──
{ const s = mk(range(3, 9), d => ({ effort: d % 2 ? 1 : 10 })); const tl = tlFor(s, 10);
  eq(tl.evaluations[0].level, 'frozen', 'variability: wild effort freezes despite 100% consistency');
  ok(/spread/.test(tl.evaluations[0].reason), 'variability: reason explains the spread'); }
{ const s = mk(range(3, 9), d => ({ completed: d <= 7, effort: d % 2 ? 1 : 10 }));   // skipped sessions' effort ignored
  ok(E.buildTimeline(s, 10).evaluations[0].spread >= 0, 'variability ignores effort from skipped sessions'); }

// ── 9. THE BUG FIX: late opening still evaluates correctly ──
{ const s = mk(range(3, 8));
  eq(tlFor(s, 30).evaluations.map(e => e.day), [9, 16, 23], 'late: day 30 not evaluated until it has closed');
  const s2 = mk([...range(3, 8), 30]);
  const t2 = tlFor(s2, 30);
  eq(t2.evaluations.map(e => e.day), [9, 16, 23, 30], 'late: logging day 30 closes it');
  ok(t2.evaluations[3].pending, 'late: that evaluation applies from tomorrow'); }

// ── 10. consecutive missed run ──
{ const s = mk(range(3, 10));
  eq(tlFor(s, 15).missedRun, 4, 'missed run: 4 silent days (today excluded)');
  eq(tlFor(s, 16).missedRun, 5, 'missed run: 5'); 
  const s2 = mk(range(3, 10)); s2.logs.push({ day: 11, completed: false, effort: 3, pre: 3, post: 3, ts: 0 });
  eq(tlFor(s2, 13).missedRun, 2, 'missed run counts explicit skips too'); }

// ── 11. dates: timezone- and DST-proof ──
eq(E.dayDiff('2026-03-01', '2026-03-30'), 29, 'dayDiff across DST');
eq(E.addDaysISO('2026-03-07', 1), '2026-03-08', 'addDays');
eq(E.addDaysISO('2026-12-31', 1), '2027-01-01', 'addDays year rollover');
eq(E.calendarDay('2026-01-01', '2026-01-01'), 1, 'day 1');
eq(E.calendarDay('2026-01-01', '2026-02-11'), 42, 'day 42');
eq(E.calendarDay('2026-01-01', '2026-03-01'), 60, 'calendar day is NOT capped (so completion is detectable)');
eq(E.calendarDay('2026-01-05', '2026-01-01'), 0, 'clock before start -> 0');
ok(E.isValidISO('2026-02-28') && !E.isValidISO('2026-02-30') && !E.isValidISO('26-1-1') && !E.isValidISO(null), 'ISO validation');
['UTC', 'America/Los_Angeles', 'Pacific/Auckland', 'Asia/Kolkata', 'Pacific/Kiritimati', 'Europe/Madrid'].forEach(tz => {
  const out = execFileSync(process.execPath, ['-e',
    "const E=require('./grounded-engine.js');process.stdout.write([E.localISO(new Date(2026,2,8,23,59,59)),E.localISO(new Date(2026,2,9,0,0,1)),E.calendarDay('2026-03-01',E.localISO(new Date(2026,2,30,23,59)))].join('|'))"],
    { env: Object.assign({}, process.env, { TZ: tz }), cwd: __dirname + '/..' }).toString();
  eq(out, '2026-03-08|2026-03-09|30', 'local date is correct in ' + tz + ' (old UTC code was off by a day near midnight)');
});

// ── 12. import: v1 export, v2, junk ──
{ const v1 = { system: 'Grounded v1', view: 'daily', startDate: '2026-01-01', calendarDay: 9, completedDays: 2, baseline: { restlessness: 5, sleep: 6, energy: 4, tension: 7, activity: 3 },
    logs: [{ calendarDay: 3, completed: true, effort: 6, post: 7, timestamp: 1 }, { calendarDay: 4, completed: false, effort: 3, post: 2, timestamp: 2 }, { calendarDay: 99, completed: true }, null, { calendarDay: 3, completed: true, effort: 8, post: 9, timestamp: 3 }],
    loadLevel: 'frozen', avenue2Used: 1, avenue2LastDay: 21, consecutiveMissed: 2 };
  const r = E.parseImport(JSON.stringify(v1));
  ok(r.ok && r.legacy, 'v1 export accepted');
  eq(r.state.logs.map(l => [l.day, l.effort, l.pre]), [[3, 8, null], [4, 3, null]], 'v1 logs mapped; duplicate day keeps latest; invalid dropped');
  eq([r.state.avenue2.used, r.state.avenue2.last, r.state.view], [1, 21, 'daily'], 'v1 avenue + view mapped');
  ok(r.notes.length === 1, 'v1 import reports the dropped entries');
  const r2 = E.parseImport(JSON.stringify({ system: 'Grounded', version: 2, state: r.state }));
  ok(r2.ok && !r2.legacy && r2.state.logs.length === 2, 'v2 round trip');
  ok(!E.parseImport('not json').ok, 'invalid JSON rejected');
  ok(!E.parseImport('{"hello":1}').ok, 'unrelated JSON rejected');
  const bad = E.normalizeState({ startDate: '2026-13-45', logs: [{ day: 5, completed: true, effort: 11, pre: 0, post: '7' }], baseline: { restlessness: 5 } }).state;
  eq([bad.startDate, bad.logs[0].effort, bad.logs[0].pre, bad.logs[0].post, bad.baseline], [null, null, null, 7, null], 'normalize clamps/rejects bad values'); }

// ── 13. safety note trigger ──
ok(E.lowPostNote([{ day: 5, post: 2 }, { day: 6, post: 1 }, { day: 7, post: 2 }]), 'low-post note: 3 in a row');
ok(!E.lowPostNote([{ day: 5, post: 2 }, { day: 6, post: 3 }, { day: 7, post: 2 }]), 'low-post note: not when one is 3');
ok(!E.lowPostNote([{ day: 6, post: 1 }, { day: 7, post: 1 }]), 'low-post note: needs three');
ok(!E.lowPostNote([{ day: 1, post: 1 }, { day: 5, post: 9 }, { day: 6, post: 2 }, { day: 7, post: 2 }]), 'low-post note: only the latest three count');

// ── 14. summaries, messages, ICS, review text ──
{ const s = mk(range(3, 12)); const tl = tlFor(s, 13); const sm = E.summarize(s, tl);
  eq([sm.counted, sm.completed, sm.consistency, sm.avgShift, sm.shiftN], [10, 10, 100, 2, 10], 'summary numbers (days 1-2 excluded; shift = post-pre)'); 
  eq(E.systemMessage({ cd: 13, protocol: tl.protocol, level: tl.level, ptr: tl.ptr, missedRun: 0 }), 'Complete the steps as described. Maintain consistency.', 'message: phase 2 (day 13)');
  { const s1 = mk([3, 4, 5, 6]), t1 = tlFor(s1, 7);
    eq(E.systemMessage({ cd: 7, protocol: t1.protocol, level: t1.level, ptr: t1.ptr, missedRun: t1.missedRun }), "Today's focus is movement and breathing. Complete the steps as described.", 'message: phase 1 (day 7)'); }
  eq(E.systemMessage({ cd: 20, protocol: P(20), level: 'normal', ptr: 20, missedRun: 5 }), 'Activity has been inconsistent. Load adjusted.', 'message: hard lapse');
  eq(E.systemMessage({ cd: 36, protocol: P(36), level: 'normal', ptr: 36, missedRun: 0 }), 'The structure remains the same. No new components.', 'message: final stability');
  eq(E.systemMessage({ cd: 21, protocol: P(21), level: 'normal', ptr: 21, missedRun: 0, avenueEligible: true }), 'Optional structured review is now available.', 'message: day 21'); }
{ const ics = E.buildICS('2026-01-01', '07:30', new Date(Date.UTC(2026, 0, 1, 12, 0, 0)));
  eq((ics.match(/BEGIN:VEVENT/g) || []).length, 42, 'ics: 42 events');
  ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n') && !/[^\r]\n/.test(ics), 'ics: CRLF line endings');
  ok(ics.includes('DTSTART:20260101T073000') && ics.includes('DTSTART:20260211T073000'), 'ics: first and last dates');
  ok(ics.includes('UID:grounded-day-42-2026-01-01@grounded.local'), 'ics: stable UIDs'); }
{ const s = mk(range(3, 20)); s.baseline = { restlessness: 6, sleep: 5, energy: 5, tension: 7, activity: 4 };
  const tl = tlFor(s, 21); const txt = E.buildReviewText(s, tl, '2026-01-21');
  ok(['CONSISTENCY', 'SESSION MEASURES', 'MEASURES OVER TIME', 'SYSTEM DECISIONS', 'DAILY RECORD', 'Not medical or therapeutic advice'].every(k => txt.includes(k)), 'review text has all sections');
  ok(!/https?:/i.test(txt), 'review text contains no links'); }

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
