/*
 * MindPath — headless smoke test (zero dependencies; Node only).
 * Run with:  npm test   (or)  node smoke-test.js
 *
 * Loads app.js and executes it under a minimal DOM + Canvas stub, boots the app
 * with seeded data, then: (a) renders all nine pages, (b) exercises the key
 * interactive flows (check-in, journal analysis, onboarding, theme/parent
 * toggles, inline Gemini connect with graceful offline fallback, coach replies,
 * crisis-detection path), and (c) runs unit assertions against the pure AI engine.
 * Also verifies the HTML wires up its external assets. Exits non-zero on any
 * failure — so it can gate a commit/CI. No browser required.
 */
const fs = require('fs'); const vm = require('vm'); const path = require('path');
const code = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, 'mindpath-wellness-tracker.html'), 'utf8');

const ctxStub = new Proxy({}, { get(t, p) { if (p === 'createLinearGradient') return () => ({ addColorStop() {} }); if (p === 'measureText') return () => ({ width: 10 }); return typeof t[p] === 'function' ? t[p] : () => {}; }, set() { return true; } });
const cache = new Map();
function makeEl() {
  const L = {}, C = new Set();
  const el = { dataset: {}, value: '', checked: false, textContent: '', innerHTML: '', placeholder: '', srcObject: null,
    style: new Proxy({}, { get: (t, p) => t[p] ?? '', set: (t, p, v) => (t[p] = v, true) }),
    classList: { add: (...c) => c.forEach(x => C.add(x)), remove: (...c) => c.forEach(x => C.delete(x)), toggle: (c, f) => { const on = f === undefined ? !C.has(c) : f; on ? C.add(c) : C.delete(c); return on; }, contains: c => C.has(c) },
    addEventListener: (t, fn) => { (L[t] ||= []).push(fn); }, removeEventListener() {}, _fire: (t, ev) => (L[t] || []).forEach(fn => fn(ev)),
    querySelector: s => getEl(s), querySelectorAll: () => [], closest: () => el,
    getBoundingClientRect: () => ({ width: 600, height: 200 }), getContext: () => ctxStub,
    insertAdjacentHTML() {}, appendChild() {}, remove() {}, setAttribute() {}, getAttribute: () => null, focus() {}, click() {}, scrollTo() {}, requestSubmit() {}, dispatchEvent: () => true,
    get parentElement() { return { clientWidth: 600 }; }, get scrollHeight() { return 100; }, set scrollTop(v) {}, get scrollTop() { return 0; } };
  return el;
}
function getEl(sel) { if (!cache.has(sel)) cache.set(sel, makeEl()); return cache.get(sel); }
const documentStub = { documentElement: makeEl(), body: makeEl(), querySelector: s => getEl(s), querySelectorAll: () => [], getElementById: id => getEl('#' + id), createElement: () => makeEl(), addEventListener() {} };
const store = { 'mindpath.v3': JSON.stringify({ onboarded: true }) };
const localStorageStub = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const sandbox = { document: documentStub, window: { devicePixelRatio: 1, addEventListener() {}, getComputedStyle: () => ({ getPropertyValue: () => '#7b6ef6' }), SpeechRecognition: undefined, webkitSpeechRecognition: undefined },
  localStorage: localStorageStub, getComputedStyle: () => ({ getPropertyValue: () => '#7b6ef6' }),
  navigator: { mediaDevices: { getUserMedia: () => Promise.reject(new Error('no cam')) } },
  setTimeout, clearTimeout, setInterval, clearInterval, console, Event: function (t) { this.type = t; }, Blob: function () {}, URL: { createObjectURL: () => 'blob:', revokeObjectURL() {} }, Math, Date, JSON, fetch: () => Promise.reject(new Error('no net')) };

let failed = false;
try { vm.runInNewContext(code, sandbox, { filename: 'inlined.js' }); console.log('✓ Booted (dashboard rendered) without throwing'); }
catch (e) { failed = true; console.error('✗ Boot threw:', e && e.stack || e); }

const pages = ['dashboard', 'checkin', 'journal', 'coach', 'mindfulness', 'insights', 'progress', 'resources', 'settings'];
const nav = getEl('#nav');
for (const page of pages) { try { nav._fire('click', { target: { closest: () => ({ dataset: { page } }) } }); console.log(`✓ Rendered: ${page}`); } catch (e) { failed = true; console.error(`✗ Page ${page} threw:`, e && e.stack || e); } }

function step(name, fn) { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed = true; console.error(`✗ ${name} threw:`, e && e.stack || e); } }
step('Check-in save', () => { getEl('#moodGrid')._fire('click', { target: { closest: () => ({ dataset: { score: '2' }, classList: { add() {}, remove() {} }, setAttribute() {} }) } }); ['#energyRange', '#sleepRange', '#studyRange', '#exerciseRange', '#socialRange'].forEach((s, i) => getEl(s).value = [3, 4, 13, 0, 10][i]); getEl('#moodNote').value = 'so anxious about the exam, barely slept'; getEl('#saveMood')._fire('click', {}); });
step('Journal save + emotion analysis', () => { getEl('#journalText').value = 'I feel overwhelmed and exhausted, doubting everything.'; getEl('#saveJournal')._fire('click', {}); });
step('Therapy mode', () => getEl('#therapyMode')._fire('change', { target: { checked: true } }));
step('Theme toggle', () => getEl('#themeToggle')._fire('click', {}));
step('Parent view on/off', () => { getEl('#setParent')._fire('change', { target: { checked: true } }); getEl('#setParent')._fire('change', { target: { checked: false } }); });
step('Onboarding open→finish', () => { getEl('#splashStart')._fire('click', {}); getEl('#obExam')._fire('click', { target: { closest: () => ({ dataset: { exam: 'NEET' } }) } }); getEl('#obNext')._fire('click', {}); getEl('#obNext')._fire('click', {}); getEl('#obNext')._fire('click', {}); getEl('#obName').value = 'Aarav'; getEl('#obNext')._fire('click', {}); });
step('Inline Gemini connect (no net → graceful)', () => { getEl('#coachKeyInput').value = 'AIzaTESTKEY'; getEl('#coachKeyConnect')._fire('click', {}); });
step('Coach send', () => { getEl('#chatInput').value = "I'm stressed about exams"; getEl('#chatForm')._fire('submit', { preventDefault() {} }); });
step('Coach crisis path', () => { getEl('#chatInput').value = 'i want to give up, nothing matters'; getEl('#chatForm')._fire('submit', { preventDefault() {} }); });

// --- unit assertions against the pure AI engine (exposed via window.MindPathTest) ---
function assert(cond, name) { if (cond) console.log(`✓ assert: ${name}`); else { failed = true; console.error(`✗ assert FAILED: ${name}`); } }
const T = sandbox.window.MindPathTest;
assert(T && typeof T.AI_sentiment === 'function', 'test API exposed');
if (T) {
  assert(T.AI_sentiment('I feel anxious, stressed and overwhelmed').score < 0, 'negative sentiment detected');
  assert(T.AI_sentiment('I feel calm, proud and motivated today').score > 0, 'positive sentiment detected');
  assert(T.AI_isCrisis('i want to give up, nothing matters anymore') === true, 'crisis phrase detected');
  assert(T.AI_isCrisis('I had a good study session today') === false, 'no false-positive crisis');
  const bHigh = T.computeBurnout({ score: 1, sleep: 4, study: 13, energy: 2, exercise: 0 });
  assert(bHigh.risk >= 80 && bHigh.level === 'Critical', 'extreme inputs → Critical burnout');
  const bLow = T.computeBurnout({ score: 5, sleep: 8, study: 7, energy: 9, exercise: 40 });
  assert(bLow.risk < 30 && bLow.level === 'Low', 'healthy inputs → Low burnout');
  const w = T.computeWellness({ score: 5, sleep: 8, study: 7, energy: 9, exercise: 40, social: 60 });
  assert(w.score >= 70, 'healthy inputs → high wellness score');
  assert(Array.isArray(T.AI_emotions('so anxious and stressed about the exam')) && T.AI_emotions('x').length > 0, 'emotion breakdown produced');
  assert(T.AI_detectTriggers('I have not slept and the exam is close').some(t => t.key === 'Sleep issues' || t.key === 'Exam anxiety'), 'stress triggers detected');
  assert(T.rankFor(0).rank.name === 'Bronze Mind' && T.rankFor(600).rank.name === 'Gold Mind', 'XP rank thresholds correct');
  const es = T.AI_examStress(); assert(es.score >= 10 && es.score <= 95, 'exam-stress score within range');
}
// --- asset wiring assertions ---
assert(/<link[^>]+href="styles\.css"/.test(html), 'HTML links styles.css');
assert(/<script[^>]+src="app\.js"/.test(html), 'HTML loads app.js');
assert(!/AIza[0-9A-Za-z_-]{30,}/.test(code) && !/AIza[0-9A-Za-z_-]{30,}/.test(html), 'no hardcoded API key in shipped code');

setTimeout(() => { console.log(failed ? '\nRESULT: FAILURES DETECTED' : '\nRESULT: ALL SMOKE CHECKS PASSED'); process.exit(failed ? 1 : 0); }, 1500);
