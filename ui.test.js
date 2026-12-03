const { JSDOM, VirtualConsole, requestInterceptor } = require('jsdom');
const fs = require('fs'), path = require('path');
const DIR = process.env.GDIR || require('path').join(__dirname, '..');
const E = require(DIR + '/grounded-engine.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const wait = ms => new Promise(r => setTimeout(r, ms));

const resources = block => ({
  interceptors: [requestInterceptor(request => {
    const u = request.url;
    if (u.startsWith('http://localhost/grounded/')) {
      const f = u.replace('http://localhost/grounded/', '').split('?')[0] || 'index.html';
      if (block && f === block) return new Response('not found', { status: 404 });
      const type = f.endsWith('.js') ? 'application/javascript' : f.endsWith('.css') ? 'text/css' : 'text/plain';
      return new Response(fs.readFileSync(path.join(DIR, f)), { headers: { 'Content-Type': type } });
    }
    return new Response('', { status: 200 });          // no network in tests (fonts etc.)
  })]
});
async function load(opts = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e.message || e)));
  const dom = new JSDOM(fs.readFileSync(DIR + '/index.html', 'utf8'), {
    runScripts: 'dangerously', resources: resources(opts.block), pretendToBeVisual: true,
    url: 'http://localhost/grounded/', virtualConsole: vc,
    beforeParse(w) {
      w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
      w.confirm = () => true; w.alert = () => {};
      w.__dl = []; w.__fetch = [];
      w.URL.createObjectURL = b => { w.__dl.push({ blob: b }); return 'blob:' + (w.__dl.length - 1); };
      w.URL.revokeObjectURL = () => {};
      w.HTMLAnchorElement.prototype.click = function () { const i = +this.href.split(':')[1]; if (w.__dl[i]) w.__dl[i].name = this.download; };
      if (opts.today) w.GROUNDED_TODAY = opts.today;
      if (opts.state) w.localStorage.setItem('grounded_state_v2', typeof opts.state === 'string' ? opts.state : JSON.stringify(opts.state));
      if (opts.key) w.localStorage.setItem('grounded_gemini_key', opts.key);
      if (opts.fetch) w.fetch = (...a) => { w.__fetch.push(a); return opts.fetch(...a); };
    }
  });
  const w = dom.window;
  if (w.document.readyState !== 'complete') await new Promise(r => w.addEventListener('load', r));
  await wait(30);
  const doc = w.document, $ = id => doc.getElementById(id);
  const S = () => w.eval('S');
  const txt = id => ($(id).textContent || '').replace(/\s+/g, ' ').trim();
  const fire = (el, ev) => el.dispatchEvent(new w.Event(ev, { bubbles: true }));
  const setRange = (id, v) => { $(id).value = String(v); fire($(id), 'input'); };
  const readBlob = i => new Promise(res => { const r = new w.FileReader(); r.onload = () => res(String(r.result)); r.readAsText(w.__dl[i].blob); });
  return { w, doc, $, S, txt, fire, setRange, readBlob, errors };
}
const START = '2026-01-01', dayISO = n => E.addDaysISO(START, n - 1);
const mkState = (days, over, extra) => { const s = E.defaultState(); s.startDate = START; s.view = 'daily';
  s.baseline = { restlessness: 6, sleep: 5, energy: 5, tension: 7, activity: 4 };
  s.logs = days.map(d => Object.assign({ day: d, date: dayISO(d), completed: true, effort: 6, pre: 4, post: 6, ts: 1 }, over && over(d)));
  return Object.assign(s, extra || {}); };
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

(async () => {
  // ── A. a missing engine file now says so plainly ──
  { const t = await load({ block: 'grounded-engine.js' });
    const wt = t.doc.querySelector('.wrap').textContent; ok(/FILE\s*MISSING/i.test(wt) && /grounded-engine\.js/.test(wt) && /same folder/.test(wt), 'A: missing engine => clear message (not a blank page)'); }

  // ── B. fresh start → contract → baseline → day 1 ──
  { const t = await load({ today: START });
    ok(t.errors.length === 0, 'B: no script errors on load ' + t.errors.join('|'));
    ok(t.$('view-orientation').classList.contains('active'), 'B: opens on the contract');
    t.w.acceptContract();
    ok(t.$('view-baseline').classList.contains('active') && t.doc.querySelectorAll('#baseline-sliders input[type=range]').length === 5, 'B: baseline shows 5 sliders');
    t.setRange('bs-sleep', 7); t.w.saveBaseline();
    ok(t.S().startDate === START && t.S().baseline.sleep === 7, 'B: baseline + start date recorded');
    ok(t.$('view-daily').classList.contains('active') && t.txt('day-num') === '01', 'B: day 01');
    ok(t.txt('sys-msg') === 'Baseline recorded. Process begins tomorrow.', 'B: entry-day message');
    ok(t.$('action-area').innerHTML.trim() === '', 'B: no session UI on entry days');
    ok(JSON.parse(t.w.localStorage.getItem('grounded_state_v2')).startDate === START, 'B: persisted to storage'); }

  // ── C. day 3: manual log + amend ──
  { const t = await load({ today: dayISO(3), state: mkState([]) });
    ok(t.txt('day-num') === '03' && t.doc.querySelectorAll('#task-list .task-item').length === 1, 'C: day 3 has one task (walk)');
    ok(!!t.doc.querySelector('#action-area .btn-primary'), 'C: START SESSION offered');
    t.setRange('m-pre', 3); t.setRange('m-effort', 6); t.setRange('m-post', 8);
    ok(t.$('log-btn').disabled, 'C: log button disabled until completion chosen');
    t.w.selectCompletion(true); t.w.logManual();
    const l = t.S().logs[0];
    ok(l && l.day === 3 && l.completed && l.pre === 3 && l.effort === 6 && l.post === 8 && l.manual, 'C: manual log stored');
    ok(/Session logged — completed/.test(t.txt('action-area')) && /before 3 → after 8/.test(t.txt('action-area')), 'C: logged summary shows before → after');
    t.w.amendToday(); ok(t.S().logs.length === 0 && !!t.doc.querySelector('#action-area .btn-primary'), 'C: amend returns to the form'); }

  // ── D. guided session runner (walk) ──
  { const t = await load({ today: dayISO(3), state: mkState([]) });
    t.w.startRun();
    ok(t.$('run-overlay').classList.contains('open') && /How are you right now/.test(t.txt('run-body')), 'D: runner opens on the before-rating');
    t.setRange('run-pre', 4); t.w.runBegin();
    ok(/Locomotion/.test(t.txt('run-body')) && t.txt('run-time') === '10:00', 'D: step 1 shows 10:00');
    t.w.runToggle(); ok(t.w.eval('run.running') === true, 'D: timer running');
    t.w.eval('run.endAt = Date.now() - 1'); t.w.runTick();
    ok(/1 of 1 steps done/.test(t.txt('run-body')), 'D: timer end completes the step → finish screen');
    t.setRange('run-post', 8); t.setRange('run-effort', 7); t.w.runSave();
    const l = t.S().logs[0];
    ok(l && l.completed && l.pre === 4 && l.post === 8 && l.effort === 7 && l.steps.done === 1 && l.steps.total === 1 && !l.manual, 'D: runner session stored with steps');
    ok(!t.$('run-overlay').classList.contains('open') && t.w.eval('run') === null, 'D: runner closed + cleared'); }

  // ── E. breathing pacer + skipped step + ending early ──
  { const t = await load({ today: dayISO(6), state: mkState([]) });
    t.w.startRun(); t.w.runBegin(); t.w.runFinishStep(false);
    ok(/Controlled breathing/.test(t.txt('run-body')) && !!t.$('pacer'), 'E: breathing step has a pacer');
    t.w.runToggle(); t.w.eval('run.endAt = Date.now() + (run.total - 5) * 1000'); t.w.runTick();
    ok(t.txt('pacer-label') === 'OUT', 'E: 5s in → OUT phase (4s in / 6s out)');
    t.w.eval('run.endAt = Date.now() + (run.total - 2) * 1000'); t.w.runTick();
    ok(t.txt('pacer-label') === 'IN' && /1\.4/.test(t.$('pacer').style.transform), 'E: 2s in → IN phase, circle expands');
    t.w.runFinishStep(true);
    ok(/1 of 2 steps done/.test(t.txt('run-body')) && t.w.eval('run.count') === false, 'E: a skipped step defaults to "count as skipped" (user can override)');
    t.w.runCount(true); ok(t.w.eval('run.count') === true, 'E: user can override');
    t.w.closeRun(true); ok(t.w.eval('run') === null && t.S().logs.length === 0, 'E: ending early saves nothing'); }

  // ── F. late opening after a lapse: silent days become "missed", status reduces ──
  { const t = await load({ today: dayISO(25), state: mkState(range(3, 8)) });
    ok(t.errors.length === 0, 'F: no errors ' + t.errors.join('|'));
    ok(t.txt('status-val') === '● REDUCED', 'F: status REDUCED after a long silence');
    ok(/stage 16/.test(t.txt('phase-tag')), 'F: stage held at 16 (progression stopped)');
    ok(t.txt('sys-msg') === 'Activity has been inconsistent. Load adjusted.', 'F: neutral lapse message');
    const q = c => t.doc.querySelectorAll('#record-body .rc' + c).length;
    ok(q('') === 42 && q('.completed') === 6 && q('.missed') === 16 && q('.today') === 1 && q('.entry') === 2, 'F: 42-day record: 6 completed, 16 not logged, today, 2 entry');
    ok(/Day 16/.test(t.txt('decisions-body')) && /REDUCED/.test(t.txt('decisions-body')), 'F: audit shows the day-16 decision and its reason'); }

  // ── G. day 21: checkpoint + review export + cooldown ──
  { const t = await load({ today: dayISO(21), state: mkState(range(3, 20)) });
    ok(t.doc.querySelectorAll('#checkpoint-area input[type=range]').length === 5, 'G: day-21 checkpoint card');
    ok(t.txt('sys-msg') === 'Optional structured review is now available.', 'G: review-available message');
    ok(/AVAILABLE — 2 REMAINING/.test(t.txt('avenue')), 'G: avenue open');
    t.setRange('ck21-sleep', 8); t.w.saveCheckpoint(21);
    ok(t.S().checkpoints['21'].values.sleep === 8 && t.$('checkpoint-area').innerHTML.trim() === '', 'G: checkpoint recorded and card removed');
    t.w.requestReview();
    ok(t.w.__dl[0].name === 'grounded_review_day21.txt' && t.S().avenue2.used === 1 && t.S().avenue2.last === 21, 'G: review summary downloaded and counted');
    const txt = await t.readBlob(0);
    ok(/STRUCTURED REVIEW SUMMARY/.test(txt) && /day 21 8/.test(txt) && !/https?:/.test(txt), 'G: summary text has the checkpoint value, no links');
    ok(/NEXT IN 14 DAYS/.test(t.txt('avenue')), 'G: 14-day cooldown shown'); }

  // ── H. completing the process → exit view ──
  { const t = await load({ today: dayISO(43), state: mkState(range(3, 42), null, { checkpoints: { '21': { date: dayISO(21), values: { restlessness: 5, sleep: 6, energy: 6, tension: 6, activity: 5 } } } }) });
    ok(t.errors.length === 0, 'H: no errors ' + t.errors.join('|'));
    ok(t.$('view-exit').classList.contains('active'), 'H: day 43 → exit view (old code could never reach it)');
    ok(t.doc.querySelectorAll('#summary-grid .summary-card').length === 6 && /100%/.test(t.txt('summary-grid')), 'H: summary cards show 100%');
    ok(t.doc.querySelectorAll('#exit-checkpoint input[type=range]').length === 5, 'H: day-42 checkpoint offered');
    t.setRange('ck42-sleep', 9); t.w.saveCheckpoint(42);
    ok(/Sleep quality\s*5\s*6\s*9\s*\+4/.test(t.txt('measures-body')), 'H: measures table shows base → 21 → 42 and the change: ' + t.txt('measures-body'));
    t.w.exportData(); const ex = JSON.parse(await t.readBlob(t.w.__dl.length - 1));
    ok(ex.system === 'Grounded' && ex.version === 2 && ex.state.logs.length === 40 && ex.state.checkpoints['42'], 'H: export contains everything'); 
    t.w.__export = ex; globalThis.__EXPORT = JSON.stringify(ex); }

  // ── I. restore: v2 export, old v1 export, junk ──
  { const t = await load({ today: dayISO(43) });
    const f = txt => ({ files: [new t.w.File([txt], 'b.json')], value: 'x' });
    t.w.importFile(f(globalThis.__EXPORT)); await wait(60);
    ok(t.S().logs.length === 40 && t.$('view-exit').classList.contains('active'), 'I: v2 export restores and lands on the exit view');
    const v1 = { system: 'Grounded v1', startDate: START, baseline: { restlessness: 5, sleep: 5, energy: 5, tension: 5, activity: 5 }, logs: [{ calendarDay: 3, completed: true, effort: 5, post: 6, timestamp: 1 }, { calendarDay: 4, completed: false, effort: 3, post: 2, timestamp: 2 }], avenue2Used: 1, avenue2LastDay: 21 };
    const t2 = await load({ today: dayISO(5) });
    t2.w.importFile({ files: [new t2.w.File([JSON.stringify(v1)], 'old.json')], value: 'x' }); await wait(60);
    ok(t2.S().logs.length === 2 && t2.S().avenue2.used === 1 && t2.$('view-daily').classList.contains('active') && t2.txt('day-num') === '05', 'I: legacy (v1) export restores into the new format');
    const before = JSON.stringify(t2.S());
    t2.w.importFile({ files: [new t2.w.File(['garbage{'], 'x.json')], value: 'x' }); await wait(60);
    ok(/not valid JSON/.test(t2.txt('toast')) && JSON.stringify(t2.S()) === before, 'I: junk file rejected, data untouched'); }

  // ── J. robustness ──
  { const t = await load({ state: '{{{ corrupt' });
    ok(t.errors.length === 0 && t.$('view-orientation').classList.contains('active'), 'J: corrupt storage → starts clean, no crash'); }
  { const t = await load({ today: dayISO(6), state: mkState([3, 4, 5], d => ({ post: [0, 0, 0, 2, 1, 2][d] })) });
    ok(/findahelpline/.test(t.$('care-note').innerHTML) && /can't offer support/.test(t.txt('care-note')), 'J: low ratings → gentle, non-clinical note'); }
  { const t = await load({ today: dayISO(5), state: mkState([3, 4]) });
    ok(t.$('care-note').innerHTML.trim() === '', 'J: no note when ratings are fine'); }

  // ── K. interpret data (Gemini) ──
  { const t = await load({ today: dayISO(10), state: mkState(range(3, 9)), key: 'k_test_123456',
      fetch: async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Consistency is 100%.' }, { text: ' Status is stable.' }] } }] }) }) });
    t.w.openAI(); await wait(60);
    const [url, init] = t.w.__fetch[0], body = JSON.parse(init.body);
    ok(/gemini-3\.5-flash/.test(url) && body.generationConfig.maxOutputTokens === 3072 && body.generationConfig.thinkingConfig.thinkingLevel === 'low', 'K: modern model + headroom + low thinking');
    ok(/Consistency: 100%/.test(body.contents[0].parts[0].text) && /not a coach/.test(body.contents[0].parts[0].text) && /No judgement/i.test(body.contents[0].parts[0].text), 'K: prompt carries real numbers and the neutral-voice rules');
    ok(t.txt('ai-response') === 'Consistency is 100%. Status is stable.', 'K: multi-part response joined'); }
  { const t = await load({ today: dayISO(10), state: mkState(range(3, 9)) });
    t.w.openAI(); await wait(30); ok(/No API key configured/.test(t.txt('ai-response')), 'K: no key → helpful message'); }
  { const t = await load({ today: dayISO(10), state: mkState(range(3, 9)), key: 'k_test_123456', fetch: async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'quota' } }) }) });
    t.w.openAI(); await wait(60); ok(/Interpretation failed: quota/.test(t.txt('ai-response')), 'K: API error surfaced, no crash'); }

  // ── L. reminders + day rollover ──
  { const t = await load({ today: dayISO(3), state: mkState([]) });
    t.$('reminder-time').value = '07:30'; t.fire(t.$('reminder-time'), 'change');
    ok(t.S().reminderTime === '07:30', 'L: reminder time saved');
    t.w.downloadReminders(); const ics = await t.readBlob(0);
    ok(t.w.__dl[0].name === 'grounded_reminders.ics' && (ics.match(/BEGIN:VEVENT/g) || []).length === 42 && /DTSTART:20260101T073000/.test(ics), 'L: 42 reminders at 07:30 from the start date');
    t.w.GROUNDED_TODAY = dayISO(4); t.w.checkDayRollover();
    ok(t.txt('day-num') === '04', 'L: app re-renders when the day changes while open');
    t.w.startRun(); t.w.GROUNDED_TODAY = dayISO(5); t.w.checkDayRollover();
    ok(t.txt('day-num') === '04', 'L: …but never mid-session'); }

  // ── M. shipped files only talk to hosts we chose (no stray hub/branding links) ──
  { const shipped = ['index.html', 'grounded-engine.js', 'manifest.json', 'service-worker.js'].map(f => fs.readFileSync(path.join(DIR, f), 'utf8')).join('\n');
    const hosts = [...new Set([...shipped.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map(m => m[1]))].sort();
    const allowed = ['aistudio.google.com', 'findahelpline.com', 'fonts.googleapis.com', 'generativelanguage.googleapis.com'];
    ok(hosts.every(h => allowed.includes(h)), 'M: external hosts limited to the allowlist (got ' + hosts.join(', ') + ')');
    ok(!/user-scalable\s*=\s*no/i.test(shipped), 'M: pinch-zoom is not disabled (accessibility)'); }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('HARNESS ERROR', e); process.exit(2); });
