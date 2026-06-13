/* =========================================================================
   MindPath — AI Wellness Coach & Burnout-Detection Platform
   Single-module application logic (classic script, runs from file://).

   Modules in this IIFE:
     0. Helpers
     1. Store        — state + localStorage persistence, streak, XP/ranks
     2. AI engine    — sentiment, emotion %, triggers, burnout, wellness score,
                       emotional trend, exam-stress prediction, coach replies
                       (local rule-based + optional live Gemini with fallback),
                       crisis detection, meta-insights
     3. Charts       — dependency-free Canvas renderers + conic rings
     4. Pages        — one render fn per screen
     5. Onboarding   — splash + baseline calculator
     6. UI           — router, toasts, modal, theme, mobile nav, parent view
     7. Voice/Camera — Web Speech API + getUserMedia wellness scan
     8. Events + init
   ========================================================================= */
(function () {
  'use strict';

  /* -------------------- 0. Helpers -------------------- */
  const $  = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const todayKey = () => new Date().toISOString().slice(0, 10);
  const dateKeyOffset = (days) => { const d = new Date(); d.setDate(d.getDate() - days); return d.toISOString().slice(0, 10); };
  const fmtDate = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const dayLabel = (d) => new Date(d).toLocaleDateString('en-US', { weekday: 'short' });
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* -------------------- 1. Store -------------------- */
  const STORAGE_KEY = 'mindpath.v3';

  /* ────────────────────────────────────────────────────────────────────────
     OPTIONAL: bake in ONE Google Gemini API key so every visitor gets the live
     AI coach with zero setup. Paste your key between the quotes below.
       const DEFAULT_GEMINI_KEY = 'AIza...your-key...';
     ⚠️ SECURITY: this file is meant for a PUBLIC repo. A key committed publicly
     will be scraped, abused, and auto-revoked by Google within hours. For a real
     deployment, prefer a tiny serverless proxy that injects the key server-side
     (see README → "Live AI / deployment"). Left blank, MindPath uses its built-in
     offline AI engine — which is already rich and fully functional.
     ──────────────────────────────────────────────────────────────────────── */
  const DEFAULT_GEMINI_KEY = '';
  // Effective key = the user's own key (Settings/Coach) OR the baked-in default.
  function geminiKey() { return ((state && state.settings && state.settings.geminiKey) || DEFAULT_GEMINI_KEY || '').trim(); }

  const MOODS = [
    { score: 5, emoji: '😄', label: 'Great' },
    { score: 4, emoji: '🙂', label: 'Good' },
    { score: 3, emoji: '😐', label: 'Okay' },
    { score: 2, emoji: '😟', label: 'Low' },
    { score: 1, emoji: '😢', label: 'Awful' }
  ];
  const RANKS = [
    { name: 'Bronze Mind', min: 0, ico: '🥉' },
    { name: 'Silver Mind', min: 200, ico: '🥈' },
    { name: 'Gold Mind', min: 500, ico: '🥇' },
    { name: 'Platinum Mind', min: 1000, ico: '💎' },
    { name: 'Diamond Mind', min: 2000, ico: '🌟' }
  ];

  const defaultState = () => ({
    onboarded: false,
    profile: { name: 'Student', exam: 'JEE', examDate: '', target: '', studyHours: 8, sleepTarget: 7, stress: 5, lang: 'English' },
    baseline: { score: 0, plan: [] },
    settings: { reminder: true, breaks: true, crisis: true, theme: 'light', parent: false, geminiKey: '', geminiModel: 'gemini-2.0-flash' },
    moods: [],      // { date, score, energy, sleep, study, exercise, social, note }
    journals: [],   // { date, text, tags:[], analysis:{} }
    exercises: [],  // { date, type }
    chat: [],       // { from, text, mood, suggestion }
    metaInsights: [],
    interactions: 0,
    xp: 0,
    streak: 0
  });

  let state;

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      state = parsed ? deepMerge(defaultState(), parsed) : defaultState();
    } catch (e) { state = defaultState(); }
  }
  function deepMerge(base, over) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    for (const k in over) {
      if (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k]) && typeof base[k] === 'object' && !Array.isArray(base[k]))
        out[k] = deepMerge(base[k], over[k]);
      else out[k] = over[k];
    }
    return out;
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* private mode → in-memory only */ }
  }

  function seedIfEmpty() {
    if (state.moods.length || state.journals.length) return;
    const sc = [3, 2, 4, 3, 2, 4, 3], sl = [5, 4, 7, 6, 4, 8, 5], st = [9, 12, 7, 8, 13, 6, 10], en = [5, 3, 7, 6, 3, 8, 5];
    const notes = ['mock test results were lower than I hoped', 'pulled an all-nighter for physics, exhausted', 'good study session, felt in control', 'comparing myself to toppers again', 'overwhelmed by the syllabus, cannot focus', 'took a break and went for a walk, helped', 'anxious about the upcoming exam date'];
    for (let i = 6; i >= 0; i--) {
      const idx = 6 - i;
      state.moods.push({ date: dateKeyOffset(i), score: sc[idx], energy: en[idx], sleep: sl[idx], study: st[idx], exercise: [0, 0, 30, 15, 0, 45, 10][idx], social: [20, 0, 40, 30, 10, 60, 20][idx], note: notes[idx] });
    }
    const t1 = 'I keep comparing my prep with my friends and feel like I am falling behind. Could not sleep well and skipped breakfast. The syllabus feels endless and I am scared I will not finish revision in time.';
    const t2 = 'Today was better. I made a small timetable and finished two chapters. Taking a short walk really cleared my head. Trying to be kinder to myself.';
    state.journals.push({ date: dateKeyOffset(5), text: t1, tags: ['Self-doubt', 'Sleep issues', 'Exam anxiety'], analysis: AI_analyzeText(t1) });
    state.journals.push({ date: dateKeyOffset(1), text: t2, tags: ['Time management'], analysis: AI_analyzeText(t2) });
    state.exercises.push({ date: dateKeyOffset(1), type: 'Box Breathing' });
    state.exercises.push({ date: dateKeyOffset(0), type: 'Grounding' });
    state.xp = 180; state.interactions = 4;
    save();
  }

  function updateStreak() {
    const days = new Set([...state.moods.map(m => m.date), ...state.journals.map(j => j.date), ...state.exercises.map(e => e.date)]);
    let streak = 0; const d = new Date();
    if (!days.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
    while (days.has(d.toISOString().slice(0, 10))) { streak++; d.setDate(d.getDate() - 1); }
    state.streak = streak;
  }

  function rankFor(xp) {
    let r = RANKS[0];
    for (const x of RANKS) if (xp >= x.min) r = x;
    const idx = RANKS.indexOf(r);
    const next = RANKS[idx + 1] || null;
    const pct = next ? clamp(((xp - r.min) / (next.min - r.min)) * 100, 4, 100) : 100;
    return { rank: r, next, pct };
  }
  function awardXp(n, reason) {
    const before = rankFor(state.xp).rank.name;
    state.xp += n; save();
    refreshRank();
    toast(`+${n} XP · ${reason}`, 'info');
    const after = rankFor(state.xp).rank;
    if (after.name !== before) openModal(after.ico, `Rank up — ${after.name}!`, `You've grown into a ${after.name}. Your consistency is building real resilience. 🎉`);
  }

  /* -------------------- 2. AI engine -------------------- */
  const NEG_WORDS = ['anxious', 'anxiety', 'stress', 'stressed', 'overwhelmed', 'panic', 'scared', 'afraid', 'fear', 'worried', 'worry', 'tired', 'exhausted', 'burnout', 'burnt out', 'hopeless', 'useless', 'failure', 'fail', 'failing', 'behind', 'cannot', "can't", 'cant', 'sad', 'depressed', 'lonely', 'alone', 'pressure', 'doubt', 'guilty', 'crying', 'cry', 'hate', 'sleepless', 'insomnia'];
  const POS_WORDS = ['good', 'better', 'calm', 'happy', 'proud', 'confident', 'focused', 'progress', 'improved', 'grateful', 'thankful', 'relaxed', 'hopeful', 'motivated', 'energised', 'energized', 'finished', 'achieved', 'clear', 'peaceful', 'okay', 'fine'];
  const CRISIS_WORDS = ['suicide', 'suicidal', 'kill myself', 'end my life', 'want to die', 'self harm', 'self-harm', 'hurt myself', 'no reason to live', 'give up on life', "don't want to live", 'dont want to live', "can't take this anymore", 'cant take this anymore', 'nothing matters', 'want to quit everything'];

  const TRIGGERS = [
    { key: 'Exam anxiety', words: ['exam', 'test', 'mock', 'result', 'marks', 'rank', 'jee', 'neet', 'gate', 'cat', 'upsc', 'cuet', 'paper', 'board'], strat: 'Break the next exam into one small, doable task and start a 25-minute focused block.' },
    { key: 'Burnout', words: ['burnout', 'burnt out', 'exhausted', 'tired', 'drained', 'no energy', 'overworked', 'cannot focus', "can't focus"], strat: 'Your mind is asking for rest. Schedule a guilt-free 30-minute recovery break today.' },
    { key: 'Self-doubt', words: ['doubt', 'not good enough', 'useless', 'failure', 'compare', 'comparing', 'behind', 'fall behind', 'stupid', 'dumb'], strat: 'Reframe one harsh thought into a fact. You are measuring effort, not worth.' },
    { key: 'Sleep issues', words: ['sleep', 'insomnia', 'awake', 'all-nighter', 'all nighter', 'sleepless', 'cannot sleep', "can't sleep"], strat: 'Try a wind-down: no screens 30 min before bed and 4-7-8 breathing.' },
    { key: 'Social pressure', words: ['parents', 'family', 'expectation', 'expectations', 'society', 'friends', 'relatives', 'peer', 'pressure'], strat: 'Their expectations are not your verdict. Name what YOU want from today.' },
    { key: 'Time management', words: ['time', 'syllabus', 'revision', 'schedule', 'procrastinate', 'procrastination', 'deadline', 'behind schedule', 'backlog'], strat: 'Pick the 3 most important tasks for today. Protect those, let the rest flex.' },
    { key: 'Isolation', words: ['lonely', 'alone', 'isolated', 'no one', 'nobody', 'disconnected'], strat: 'Reach out to one person today — even a short message rebuilds connection.' }
  ];

  // Emotion fingerprints for percentage breakdown
  const EMOTIONS = [
    { name: 'Anxiety', color: 'var(--anxiety)', words: ['anxious', 'anxiety', 'nervous', 'panic', 'scared', 'afraid', 'fear', 'worried', 'worry', 'tense', 'overwhelmed'] },
    { name: 'Stress', color: 'var(--warn)', words: ['stress', 'stressed', 'pressure', 'overwhelmed', 'too much', 'breaking', 'overloaded'] },
    { name: 'Self-doubt', color: 'var(--confidence)', words: ['doubt', 'useless', 'failure', 'not good enough', 'compare', 'comparing', 'behind', 'stupid', 'lagging'] },
    { name: 'Burnout', color: '#e17055', words: ['burnout', 'burnt out', 'exhausted', 'tired', 'drained', 'no energy', 'cannot focus', "can't focus"] },
    { name: 'Sadness', color: 'var(--calm)', words: ['sad', 'down', 'depressed', 'crying', 'cry', 'hopeless', 'lonely', 'empty'] },
    { name: 'Motivation', color: 'var(--good)', words: ['motivated', 'progress', 'improved', 'finished', 'achieved', 'proud', 'confident', 'focused', 'determined', 'better'] },
    { name: 'Calm', color: 'var(--accent)', words: ['calm', 'relaxed', 'peaceful', 'grateful', 'okay', 'fine', 'rested', 'clear'] }
  ];

  function AI_sentiment(text) {
    const t = (text || '').toLowerCase(); let score = 0;
    NEG_WORDS.forEach(w => { if (t.includes(w)) score -= 1; });
    POS_WORDS.forEach(w => { if (t.includes(w)) score += 1; });
    let label = 'Neutral', tag = 'tag-info';
    if (score <= -2) { label = 'Distressed'; tag = 'tag-bad'; }
    else if (score < 0) { label = 'Strained'; tag = 'tag-warn'; }
    else if (score >= 2) { label = 'Positive'; tag = 'tag-good'; }
    else if (score > 0) { label = 'Hopeful'; tag = 'tag-good'; }
    return { score, label, tag };
  }

  function AI_emotions(text) {
    const t = (text || '').toLowerCase();
    const raw = EMOTIONS.map(e => ({ name: e.name, color: e.color, hits: e.words.reduce((s, w) => s + (t.includes(w) ? 1 : 0), 0) }));
    let total = raw.reduce((s, e) => s + e.hits, 0);
    if (total === 0) { // fall back to sentiment-shaped distribution
      const s = AI_sentiment(text).score;
      if (s > 0) return [{ name: 'Motivation', color: 'var(--good)', pct: 55 }, { name: 'Calm', color: 'var(--accent)', pct: 30 }, { name: 'Neutral', color: 'var(--text-mute)', pct: 15 }];
      if (s < 0) return [{ name: 'Stress', color: 'var(--warn)', pct: 45 }, { name: 'Anxiety', color: 'var(--anxiety)', pct: 35 }, { name: 'Neutral', color: 'var(--text-mute)', pct: 20 }];
      return [{ name: 'Neutral', color: 'var(--text-mute)', pct: 70 }, { name: 'Calm', color: 'var(--accent)', pct: 30 }];
    }
    return raw.filter(e => e.hits).map(e => ({ name: e.name, color: e.color, pct: Math.round((e.hits / total) * 100) }))
      .sort((a, b) => b.pct - a.pct).slice(0, 4);
  }

  function AI_detectTriggers(text) {
    const t = (text || '').toLowerCase(); const hits = [];
    TRIGGERS.forEach(tr => { const m = tr.words.filter(w => t.includes(w)); if (m.length) hits.push({ key: tr.key, weight: m.length, strat: tr.strat }); });
    return hits.sort((a, b) => b.weight - a.weight);
  }
  function AI_isCrisis(text) { const t = (text || '').toLowerCase(); return CRISIS_WORDS.some(w => t.includes(w)); }

  function AI_analyzeText(text) {
    const sentiment = AI_sentiment(text);
    const triggers = AI_detectTriggers(text);
    const emotions = AI_emotions(text);
    const crisis = AI_isCrisis(text);
    const top = triggers[0];
    let insight;
    if (crisis) insight = 'I noticed some really heavy feelings here. Please consider reaching out to someone you trust or a helpline — you deserve support right now.';
    else if (top) insight = `Your writing points strongly to <b>${top.key.toLowerCase()}</b>. ${top.strat}`;
    else if (sentiment.score > 0) insight = "There's a lot of resilience in this entry. Notice what worked today and try to repeat it tomorrow.";
    else insight = 'Thanks for showing up and writing. Naming feelings is itself a coping skill.';
    return { sentiment, triggers, emotions, crisis, insight, wordCount: (text.trim().match(/\S+/g) || []).length };
  }

  // ----- quantitative engines -----
  function computeBurnout(m) {
    if (!m) return { risk: 20, level: 'Low', tone: 'good' };
    let r = 0;
    if (m.sleep <= 4) r += 30; else if (m.sleep <= 5) r += 20; else if (m.sleep <= 6) r += 10;
    if (m.study >= 13) r += 25; else if (m.study >= 11) r += 15; else if (m.study >= 10) r += 8;
    if (m.study <= 2) r += 8;
    r += (5 - m.score) * 8;
    if (m.energy <= 3) r += 15; else if (m.energy <= 5) r += 7;
    if ((m.exercise || 0) === 0) r += 6;
    r = clamp(Math.round(r), 0, 100);
    let level = 'Low', tone = 'good';
    if (r >= 80) { level = 'Critical'; tone = 'crisis'; }
    else if (r >= 55) { level = 'High'; tone = 'bad'; }
    else if (r >= 30) { level = 'Medium'; tone = 'warn'; }
    return { risk: r, level, tone };
  }

  function computeWellness(m) {
    if (!m) return { score: 50, parts: {} };
    const burn = computeBurnout(m).risk;
    let s = 50;
    s += (m.score - 3) * 10;
    if (m.sleep >= 7 && m.sleep <= 8) s += 15; else if (m.sleep === 6) s += 8; else if (m.sleep <= 5) s -= 5; else if (m.sleep >= 11) s -= 3;
    if (m.study >= 6 && m.study <= 10) s += 12; else if (m.study > 12) s -= 8; else if (m.study < 3) s -= 5;
    s -= burn / 5;
    if ((m.exercise || 0) >= 20) s += 8;
    if ((m.social || 0) >= 20) s += 5;
    s = clamp(Math.round(s), 0, 100);
    const parts = {
      Mood: clamp(Math.round(m.score / 5 * 100), 0, 100),
      Sleep: clamp(Math.round(Math.min(m.sleep, 8) / 8 * 100), 0, 100),
      'Study balance': clamp(m.study >= 6 && m.study <= 10 ? 95 : m.study > 12 ? 50 : m.study < 3 ? 45 : 75, 0, 100),
      Activity: clamp(Math.round(Math.min((m.exercise || 0) + (m.social || 0) / 2, 60) / 60 * 100), 0, 100),
      Calm: clamp(100 - burn, 0, 100)
    };
    return { score: s, parts };
  }

  function latestMood(dayKey) {
    const list = dayKey ? state.moods.filter(m => m.date === dayKey) : state.moods;
    return list[list.length - 1] || null;
  }

  function AI_patternInsights() {
    const out = []; const moods = state.moods.slice(-7);
    if (moods.length >= 3) {
      const avg = moods.reduce((s, m) => s + m.score, 0) / moods.length;
      const recent = moods.slice(-3).reduce((s, m) => s + m.score, 0) / 3;
      if (recent > avg + 0.4) out.push({ icon: '📈', title: 'Upward momentum', body: 'Your mood has been climbing. Whatever you changed, keep it up.' });
      else if (recent < avg - 0.4) out.push({ icon: '📉', title: 'A dip worth noticing', body: 'Your recent mood is below your weekly average. Be gentle and consider a mindfulness break.' });
      const lowSleep = moods.filter(m => m.sleep <= 5);
      if (lowSleep.length >= 2) { const la = lowSleep.reduce((s, m) => s + m.score, 0) / lowSleep.length; if (la < avg) out.push({ icon: '🌙', title: 'Sleep is affecting your mood', body: 'On nights you slept ≤5 hours, your mood dropped. Protecting sleep may be your highest-leverage move.' }); }
      const highStudy = moods.filter(m => m.study >= 11);
      if (highStudy.length >= 2) { const ha = highStudy.reduce((s, m) => s + m.score, 0) / highStudy.length; if (ha < avg) out.push({ icon: '⚠️', title: 'Over-studying backfires', body: 'On 11+ hour study days your mood dipped — diminishing returns. Quality beats raw hours.' }); }
      const byDay = {}; moods.forEach(m => { (byDay[dayLabel(m.date)] ||= []).push(m.score); });
      let worst = null; Object.entries(byDay).forEach(([d, arr]) => { const a = arr.reduce((s, v) => s + v, 0) / arr.length; if (!worst || a < worst.a) worst = { d, a }; });
      if (worst && worst.a < avg - 0.3) out.push({ icon: '📅', title: `${worst.d}s tend to be harder`, body: `Your mood dips on ${worst.d}s. Try scheduling something restorative that day.` });
    }
    const counts = {}; state.journals.forEach(j => (j.analysis?.triggers || []).forEach(t => counts[t.key] = (counts[t.key] || 0) + t.weight));
    const topT = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (topT) { const strat = TRIGGERS.find(t => t.key === topT[0])?.strat || ''; out.push({ icon: '🔍', title: `Recurring trigger: ${topT[0]}`, body: `This theme keeps surfacing in your journals. ${strat}` }); }
    if (!out.length) out.push({ icon: '🌱', title: 'Building your baseline', body: 'Keep checking in — after a few days I can surface hidden patterns.' });
    return out;
  }

  function AI_stressTriggerStats() {
    const counts = {};
    state.journals.forEach(j => (j.analysis?.triggers || []).forEach(t => counts[t.key] = (counts[t.key] || 0) + t.weight));
    state.moods.forEach(m => AI_detectTriggers(m.note).forEach(t => counts[t.key] = (counts[t.key] || 0) + t.weight));
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return { entries, max: entries.length ? entries[0][1] : 1 };
  }

  function AI_emotionalTrend() {
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const key = dateKeyOffset(i);
      const m = latestMood(key);
      const js = state.journals.filter(j => j.date === key);
      const negSig = js.reduce((s, j) => s + (j.analysis?.sentiment?.score < 0 ? 1 : 0), 0);
      const sdSig = js.reduce((s, j) => s + ((j.analysis?.triggers || []).some(t => t.key === 'Self-doubt') ? 1 : 0), 0);
      const burn = m ? computeBurnout(m).risk : 35;
      days.push({
        label: dayLabel(key),
        happiness: m ? clamp(Math.round(m.score / 5 * 100), 0, 100) : 50,
        anxiety: clamp(Math.round(burn * 0.7 + negSig * 14), 0, 100),
        confidence: clamp(Math.round(60 + (m ? (m.score - 3) * 12 : 0) - sdSig * 14), 0, 100),
        focus: m ? clamp(Math.round(m.energy * 7 + (m.study >= 4 && m.study <= 10 ? 22 : 0)), 0, 100) : 50
      });
    }
    return days;
  }

  function AI_burnoutTrend() {
    const out = [];
    for (let i = 6; i >= 0; i--) { const m = latestMood(dateKeyOffset(i)); out.push({ v: m ? computeBurnout(m).risk : 30, label: dayLabel(dateKeyOffset(i)) }); }
    return out;
  }

  function AI_wellnessTrend() {
    const out = [];
    for (let i = 6; i >= 0; i--) { const m = latestMood(dateKeyOffset(i)); out.push({ v: m ? computeWellness(m).score : 50, label: dayLabel(dateKeyOffset(i)) }); }
    return out;
  }

  function AI_studyLifeBalance() {
    const moods = state.moods.slice(-7);
    const avg = (k) => moods.length ? Math.round(moods.reduce((s, m) => s + (m[k] || 0), 0) / moods.length) : 0;
    const study = avg('study'), sleep = avg('sleep'), ex = avg('exercise'), social = avg('social');
    const bars = [
      { name: 'Study', pct: clamp(Math.round(study / 14 * 100), 0, 100), raw: `${study} h/day` },
      { name: 'Sleep', pct: clamp(Math.round(sleep / 9 * 100), 0, 100), raw: `${sleep} h/night` },
      { name: 'Exercise', pct: clamp(Math.round(ex / 60 * 100), 0, 100), raw: `${ex} min/day` },
      { name: 'Social', pct: clamp(Math.round(social / 120 * 100), 0, 100), raw: `${social} min/day` }
    ];
    let msg = "Your routine looks fairly balanced — nice work protecting the basics.";
    if (sleep < 6) msg = `⚠️ Sleep is low (${sleep}h avg). It's the foundation everything else rests on — aim for 7+.`;
    else if (ex < 10) msg = '⚠️ Physical activity has dropped. Even a 15-minute daily walk measurably lowers exam stress.';
    else if (study > 12) msg = `⚠️ Study load is very high (${study}h avg). Add recovery blocks to avoid burnout.`;
    else if (social < 15) msg = '⚠️ Social connection is low. A short chat with a friend protects mental health more than you think.';
    return { bars, msg };
  }

  function AI_examStress() {
    let base = 40, factors = [];
    const examDate = state.profile.examDate;
    let daysLeft = null;
    if (examDate) {
      daysLeft = Math.ceil((new Date(examDate) - new Date()) / 86400000);
      if (daysLeft <= 7 && daysLeft >= 0) { base += 30; factors.push('exam is within a week'); }
      else if (daysLeft <= 30 && daysLeft > 7) { base += 20; factors.push('under a month to go'); }
      else if (daysLeft <= 90 && daysLeft > 30) { base += 10; factors.push('exam approaching'); }
    }
    const moods = state.moods.slice(-6);
    if (moods.length >= 4) {
      const recent = moods.slice(-3).reduce((s, m) => s + m.score, 0) / 3;
      const prev = moods.slice(0, 3).reduce((s, m) => s + m.score, 0) / 3;
      if (recent < prev - 0.3) { base += 20; factors.push('mood trending down'); }
      else if (recent > prev + 0.3) { base -= 10; factors.push('mood improving'); }
    }
    const lm = latestMood();
    if (lm) base += computeBurnout(lm).risk * 0.2;
    base = clamp(Math.round(base), 10, 95);
    let level = base >= 75 ? 'high' : base >= 50 ? 'moderate' : 'manageable';
    let msg = daysLeft != null
      ? `With ${daysLeft >= 0 ? daysLeft + ' days' : 'the exam date passed'} and ${factors.join(', ') || 'a steady pattern'}, your projected stress for the next 7 days is ${level}.`
      : `Set your exam date for a sharper forecast. Based on your mood pattern, projected stress is ${level}.`;
    const actions = base >= 75
      ? ['Switch to active recall over re-reading — less time, more retention', 'Protect 7+ hours of sleep; cramming past midnight hurts your score', 'Do one 4-7-8 breathing round before each study block', 'Talk to your coach when the pressure spikes']
      : base >= 50
        ? ['Build a realistic day plan with 3 priority tasks', 'Add a 15-minute movement break every 2 hours', 'Journal one worry each night to clear your head']
        : ['Keep your current rhythm — it is working', 'Bank a small win each day to sustain momentum', 'Maintain sleep and short breaks'];
    return { score: base, level, msg, actions };
  }

  function AI_dailyTip() {
    const name = state.profile.name || 'there';
    const lm = latestMood();
    const stats = AI_stressTriggerStats();
    if (lm && lm.score <= 2) { const top = stats.entries[0]; return `Hi ${name}, your last check-in looked tough. ${top ? TRIGGERS.find(t => t.key === top[0]).strat : 'Be kind to yourself today — small steps count.'} I'm here whenever you want to talk.`; }
    if (state.streak >= 3) return `${state.streak} days in a row, ${name} 🔥 — consistency is the real superpower in exam prep. Take one mindful breath before your next study block.`;
    if (lm && lm.score >= 4) return `Love the positive energy, ${name}! Bank this momentum: note one thing that's working so you can return to it on harder days.`;
    return `Welcome back, ${name}. Even 60 seconds of breathing between sessions protects your focus. Want to try one now?`;
  }

  function AI_copilot() {
    const name = state.profile.name || 'there';
    const moods = state.moods.slice(-2);
    const lm = moods[moods.length - 1], prev = moods[0];
    const items = [];
    if (lm) {
      const w = computeWellness(lm).score, b = computeBurnout(lm);
      items.push(`🧠 Wellness score <b>${w}/100</b> · burnout risk <b>${b.risk}% (${b.level})</b>.`);
      if (prev && prev !== lm) {
        const ds = lm.sleep - prev.sleep, dst = lm.study - prev.study;
        if (Math.abs(ds) >= 1) items.push(`${ds < 0 ? '⬇️' : '⬆️'} Sleep ${ds < 0 ? 'down' : 'up'} ${Math.abs(ds)}h vs last check-in.`);
        if (Math.abs(dst) >= 1) items.push(`📚 Studied ${lm.study}h ${dst > 0 ? '(+' + dst + 'h)' : ''} — ${lm.study > 11 ? 'watch for fatigue.' : 'balanced.'}`);
      }
      const rec = lm.sleep < 6 ? 'Sleep before 11 PM tonight — it is your highest-impact move.' : computeBurnout(lm).risk >= 55 ? 'Take a guilt-free recovery break before your next session.' : 'Keep your rhythm and bank one small win today.';
      items.push(`✅ Recommendation: <b>${rec}</b>`);
    } else items.push('Log your first check-in to unlock your personalised daily briefing.');
    return { greeting: `${smartGreeting()}, ${name}`, items };
  }

  function smartGreeting() {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }
  function smartCheckinPrompt() {
    const h = new Date().getHours();
    if (h < 12) return { q: '🌅 Good morning! How are you feeling as you start today?', cta: 'Morning check-in' };
    if (h < 17) return { q: '☀️ Afternoon check-in — how focused has your study been so far?', cta: 'Afternoon check-in' };
    return { q: '🌙 Evening reflection — what was today\'s biggest challenge?', cta: 'Evening check-in' };
  }

  // ----- coach (local) -----
  // Rich, intent-aware offline coach. Composes a reply from empathy + a concrete
  // technique + a follow-up question, varied each turn, and lightly personalised
  // with the student's live data. This is the default when no Gemini key is set.
  function AI_coachReplyLocal(text) {
    if (AI_isCrisis(text)) return { crisis: true, mood: 'Sad', text: `I'm really glad you told me, and I'm concerned about you. You don't have to carry this alone. Please reach out right now to <b>iCall India at 9152987821</b> (Mon–Sat, 8am–10pm) or AASRA at 9820466726 — caring people who want to help. If you're in immediate danger, call 112. I'm staying right here with you. 💗`, suggestion: 'Open Resources' };

    const t = text.toLowerCase().trim();
    const s = AI_sentiment(text), triggers = AI_detectTriggers(text), lm = latestMood();
    const pick = a => a[Math.floor(Math.random() * a.length)];
    const name = (state.profile.name && state.profile.name !== 'Student') ? state.profile.name : 'there';

    // Data-aware aside — makes even the offline coach feel like it knows you
    let dataNote = '';
    if (lm && lm.sleep <= 5) dataNote = `I also see you logged just ${lm.sleep}h of sleep recently, which can amplify all of this. `;
    else if (lm && computeBurnout(lm).risk >= 55) dataNote = `Your recent check-ins show a high burnout signal, so let's be extra gentle today. `;
    else if (state.profile.examDate) { const d = Math.ceil((new Date(state.profile.examDate) - new Date()) / 86400000); if (d >= 0 && d <= 14) dataNote = `With about ${d} day${d === 1 ? '' : 's'} to your ${state.profile.exam}, this pressure makes complete sense. `; }
    const compose = (emp, tech, fol, useData = true) => `${pick(emp)} ${useData ? dataNote : ''}${pick(tech)} ${pick(fol)}`.replace(/\s+/g, ' ').trim();

    // Quick conversational intents
    if (/^(hi|hii+|hello|hey+|yo|namaste|hola|sup|good (morning|afternoon|evening))\b/.test(t)) return { mood: 'Calm', text: pick([`Hey ${name} 👋 I'm really glad you stopped by. How are you feeling about your ${state.profile.exam} prep today?`, `Hi ${name} 🙂 This is your safe space. What's on your mind right now?`]) };
    if (/(thank|thanks|thx|appreciate)/.test(t)) return { mood: 'Happy', text: pick([`Always here for you 💜 Be proud of yourself for checking in — that's real self-care.`, `Anytime, ${name}. Reaching out is a strength, not a weakness. 🌱`]) };
    if (/(who are you|what can you do|how do you work|are you (a )?(bot|ai|real))/.test(t)) return { mood: 'Neutral', text: `I'm your MindPath coach 🧠 — I listen without judgment, help you reframe stress, suggest breathing or grounding when you need it, and quietly watch your check-ins for early burnout signs. What would feel most helpful right now: venting, a coping tip, or a calm reset?` };
    if (/(how are you|how('s| is) it going|wassup|what's up)/.test(t)) return { mood: 'Calm', text: `I'm here and fully focused on you 💜 More importantly — how are *you* doing as you prep for ${state.profile.exam}?` };

    // Specific, high-value intents (each composes empathy + technique + follow-up)
    const INTENTS = [
      { re: /(can'?t|cannot|hard to|unable to|struggle to|difficult to)\s*(focus|concentrate|study|start|sit)/, mood: 'Stressed', sug: 'Try a breathing exercise',
        emp: ['Focus slipping is one of the most common prep struggles — it is not a character flaw.', 'When the mind won\'t settle, it\'s usually tired or overloaded, not lazy.'],
        tech: ['Try the Pomodoro method: pick ONE tiny task, set a 25-minute timer, then take a 5-minute break.', 'Use the 2-minute rule — just begin the very first step for 2 minutes; momentum does the rest.', 'Clear your desk to one subject, put your phone in another room, and do a single 20-minute block.'],
        fol: ['Want me to start a quick breathing reset so your mind feels clearer first?', 'Which subject feels hardest to start right now?'] },
      { re: /(failed|flunked|bombed|messed up|bad (score|marks|result|mock|test)|low (score|marks)|scored low|didn'?t do well)/, mood: 'Sad', sug: 'Open Resources',
        emp: ['A low score stings, especially after real effort — but one mock does not define your rank.', 'Mocks are practice, not the verdict. Every topper has a stack of bad mocks behind them.'],
        tech: ['Tonight, just note the 3 types of mistakes you made — that error log is worth more than the score itself.', 'Reframe it: this test found weak spots while there is still time to fix them. That is useful data, not failure.'],
        fol: ['What is one topic this showed you could improve?', 'Want help turning this into a small, doable revision plan?'] },
      { re: /(can'?t|cannot|unable|trouble|hard to).*(sleep)|insomnia|not sleeping|awake all night|sleepless/, mood: 'Anxious', sug: 'Try 4-7-8 breathing',
        emp: ['Racing thoughts at night are exhausting, and poor sleep makes the next day so much harder.', 'Sleep struggles and exam stress feed each other — you are not alone in this loop.'],
        tech: ['Try 4-7-8 breathing in bed: inhale 4s, hold 7s, exhale 8s, repeat ×4 — it slows your heart rate naturally.', 'No screens 30 minutes before bed, and write tomorrow\'s worries on paper so your brain can put them down.'],
        fol: ['Want to do a calming breathing exercise now?', 'Shall we set a simple wind-down routine together?'] },
      { re: /(no motivation|unmotivated|don'?t feel like|can'?t bring myself|give up|giving up|quit|pointless|what's the point|burn(ed|t)? ?out|exhausted|drained|tired of)/, mood: 'Sad', sug: 'Try grounding',
        emp: ['That heaviness is real, and wanting to stop usually means you\'re running on empty — not that you\'re weak.', 'Burnout whispers "give up", but rest, not quitting, is what you actually need right now.'],
        tech: ['Shrink the goal: today, aim for just ONE small win — one topic, one set of questions. Done beats perfect.', 'Take a guilt-free 30-minute break to genuinely recharge, then revisit with fresh eyes. Pushing a tired mind backfires.'],
        fol: ['What is the smallest step that would still feel like a win today?', 'Want to talk about what\'s draining you the most?'] },
      { re: /(parents|family|mom|dad|mother|father|relatives|society|expectation|expectations|disappoint|let (them|everyone) down)/, mood: 'Stressed', sug: '',
        emp: ['Carrying family expectations on top of your own is a heavy double-load.', 'Their hopes usually come from love, but they are not the measure of your worth.'],
        tech: ['Try separating their goals from yours — write down what YOU want from this prep, in your own words.', 'A calm one-line boundary helps: "I\'m working hard; I need support right now, not extra pressure."'],
        fol: ['What would you most want them to understand?', 'Want help putting your own goal into words?'] },
      { re: /(compar|behind|everyone else|others are|friends are|toppers|peers|left behind|not enough)/, mood: 'Anxious', sug: '',
        emp: ['Comparison is the fastest way to steal your own progress — and social media makes it worse.', 'You\'re seeing everyone\'s highlight reel, not their struggle. Their timeline isn\'t yours.'],
        tech: ['Reframe one comparison into a fact: instead of "they\'re ahead", note "I improved X this week." Measure against your past self.', 'Mute or unfollow whatever spikes the comparison for the next few weeks — protect your headspace.'],
        fol: ['What\'s one bit of progress YOU made recently?', 'Want to log a small win to anchor on?'] },
      { re: /(panic|anxiet|anxious|nervous|scared|terrified|fear|racing heart|can'?t breathe|overthink)/, mood: 'Anxious', sug: 'Try grounding',
        emp: ['Anxiety is your body\'s alarm misfiring — deeply uncomfortable, but not dangerous, and it will pass.', 'I\'m right here with you. Let\'s bring your nervous system down a notch together.'],
        tech: ['Try grounding: name 5 things you can see, 4 you can touch, 3 you hear, 2 you smell, 1 you taste — it pulls you to the present.', 'Make your exhale longer than your inhale: breathe in for 4, out for 6, a few times. It signals safety to your brain.'],
        fol: ['Want me to open the grounding exercise for you?', 'How does your body feel right now, 1 to 10?'] },
      { re: /(relax|calm down|de-?stress|chill|unwind|breathe|need a break|wind down)/, mood: 'Calm', sug: 'Try a breathing exercise',
        emp: ['Good call reaching for calm before you hit empty.', 'Let\'s give your mind a proper reset.'],
        tech: ['Try box breathing: in 4, hold 4, out 4, hold 4 — repeat 4 rounds. I can guide you on the Mindfulness page.', 'Roll your shoulders back, unclench your jaw, and take three slow belly breaths right now.'],
        fol: ['Want me to take you to the box-breathing animation?', 'Prefer breathing, or a 5-senses grounding?'] },
      { re: /(did (really )?well|went well|good day|cleared|improved|topped|scored (well|high)|productive|proud|happy|great day|feeling good)/, mood: 'Happy', sug: '',
        emp: ['That\'s genuinely great to hear! 🌟', 'Love this — savour it for a moment.'],
        tech: ['Bank it: note one thing that worked today so you can return to it on a tougher day.', 'Tell your brain it\'s safe to feel good — you earned this.'],
        fol: ['What do you think made today click?', 'Want to lock in this momentum with a quick gratitude pause?'], noData: true }
    ];
    for (const it of INTENTS) if (it.re.test(t)) return { mood: it.mood, suggestion: it.sug, text: compose(it.emp, it.tech, it.fol, !it.noData) };

    // Keyword-trigger fallback (detected stress themes)
    if (triggers.length) {
      const top = triggers[0];
      const openers = { 'Exam anxiety': `Exam nerves are so common among ${state.profile.exam} aspirants — it means you care. `, 'Burnout': `That sounds like real burnout, and pushing harder won't fix it. `, 'Self-doubt': `I hear that inner critic getting loud, and I want to gently challenge it. `, 'Sleep issues': `Sleep and study are deeply linked — your brain consolidates learning while you rest. `, 'Social pressure': `Carrying other people's expectations is genuinely exhausting. `, 'Time management': `Feeling behind on the syllabus is overwhelming, but it is solvable. `, 'Isolation': `Preparing for big exams can feel isolating. ` };
      return { mood: 'Stressed', suggestion: 'Try a breathing exercise', text: `${openers[top.key] || ''}${dataNote}${top.strat} ${pick(['Would you like to try a quick breathing exercise, or talk it through more?', 'What feels like the next small step you could take?'])}`.replace(/\s+/g, ' ').trim() };
    }

    // Sentiment fallback
    if (s.score <= -2) return { mood: 'Sad', suggestion: 'Try grounding', text: `${dataNote}That sounds genuinely heavy, and your feelings are completely valid. You don't have to solve everything today. ${pick(['What\'s the one thing weighing on you most right now?', 'If we tackled just one piece of this, what would it be?'])}`.replace(/\s+/g, ' ').trim() };
    if (s.score < 0) return { mood: 'Anxious', text: `${dataNote}I hear you — it's been a strained stretch, and naming it is the first step. ${pick(['Want a coping strategy, or just to vent? Both are welcome here.', 'Shall we find one small thing that would make the next hour 10% easier?'])}`.replace(/\s+/g, ' ').trim() };
    if (s.score >= 2) return { mood: 'Happy', text: pick([`That's wonderful to hear! 🌟 Let's make it stick — what do you think helped you feel this way?`, `Love this energy, ${name}! 🌟 What's one thing from today worth repeating tomorrow?`]) };
    return { mood: 'Neutral', text: pick([`Thanks for trusting me with that. Tell me a little more — what's been most on your mind during prep lately?`, `I'm listening, ${name}. Where would you like to start: study stress, sleep, motivation, or something else?`, `Got it. What would feel most helpful right now — a coping tip, a calm reset, or just to talk it out?`]) };
  }

  // ----- live Gemini layer (optional, powers the whole app when a key is set) -----

  // A compact, live snapshot of the student so Gemini can give data-aware, personalised advice.
  function studentSnapshot() {
    const lm = latestMood();
    const moodLabel = lm ? (MOODS.find(m => m.score === lm.score)?.label || '') : 'no check-in yet';
    const burn = lm ? computeBurnout(lm) : null;
    const stats = AI_stressTriggerStats();
    const triggers = stats.entries.slice(0, 3).map(e => e[0]).join(', ') || 'none detected yet';
    let daysLeft = '';
    if (state.profile.examDate) { const d = Math.ceil((new Date(state.profile.examDate) - new Date()) / 86400000); daysLeft = d >= 0 ? `${d} days to exam` : 'exam date passed'; }
    return [
      `Name: ${state.profile.name}`,
      `Exam: ${state.profile.exam}${state.profile.target ? ` (goal: ${state.profile.target})` : ''}`,
      daysLeft,
      `Latest mood: ${moodLabel}${lm ? ` (${lm.score}/5)` : ''}`,
      lm && `Sleep: ${lm.sleep}h, Study: ${lm.study}h/day, Energy: ${lm.energy}/10`,
      burn && `Burnout risk: ${burn.risk}% (${burn.level})`,
      `Recurring stress triggers: ${triggers}`,
      `Daily check-in streak: ${state.streak} days`
    ].filter(Boolean).join('. ');
  }

  // Generic JSON call to Gemini, reused by the coach, daily tip and journal analysis.
  // Tracks whether the optional /api/gemini serverless proxy is reachable, so we
  // don't keep hitting a missing endpoint on static/file:// hosting.
  let proxyState = 'unknown'; // 'unknown' | 'available' | 'absent'

  /**
   * Call Gemini and return parsed JSON, or null on any failure (the caller then
   * falls back to the offline engine). Two transports:
   *   1. Client key present → call Google directly with the user's key.
   *   2. No client key      → POST to /api/gemini, where a Vercel serverless
   *                           function injects the server-side GEMINI_API_KEY.
   *                           This gives every visitor live AI without ever
   *                           exposing a key in the client/repo.
   * @returns {Promise<object|null>}
   */
  async function geminiJSON(systemText, contents, schema, opts = {}) {
    const key = geminiKey(), model = state.settings.geminiModel || 'gemini-2.0-flash';
    if (!key && proxyState === 'absent') return null; // no key and no proxy → don't hit the network
    const payload = {
      systemInstruction: { parts: [{ text: systemText }] },
      contents,
      generationConfig: { temperature: opts.temp ?? 0.85, maxOutputTokens: opts.max ?? 500, responseMimeType: 'application/json', responseSchema: schema }
    };
    try {
      const res = key
        ? await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        : await fetch('/api/gemini', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, payload }) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!raw) throw new Error('empty');
      if (!key) proxyState = 'available';
      return JSON.parse(raw);
    } catch (e) {
      if (!key) proxyState = 'absent'; // proxy unreachable → stop trying this session
      return null; // caller falls back to the offline engine
    }
  }

  async function AI_coachReplyGemini(text) {
    if (!geminiKey() && proxyState === 'absent') return null;
    const lang = state.profile.lang || 'English';
    const sys = `You are "MindPath", a warm, genuinely helpful AI wellness coach for an Indian student preparing for competitive entrance exams. Talk like a caring mentor, not a generic bot.
RULES:
- Keep replies to 2-4 short, human sentences. No bullet lists, no clinical tone.
- Use the STUDENT SNAPSHOT below to personalise: reference their exam, mood, sleep, burnout risk or triggers naturally when relevant.
- Offer ONE concrete, doable micro-technique (e.g. a specific breathing pattern, a 25-minute focus block, a thought-reframe, a study-life tweak).
- End with ONE gentle, specific follow-up question so the conversation keeps flowing.
- Never diagnose or give medical advice. If the user mentions self-harm or suicide, gently and warmly urge them to contact iCall India 9152987821 or emergency 112, and stay supportive.
- Reply in ${lang}.
STUDENT SNAPSHOT: ${studentSnapshot()}.
Return JSON: { reply, mood (one of Happy/Calm/Neutral/Anxious/Stressed/Sad/Motivated based on the USER's emotional state), suggestion (a short actionable label like "Try 4-7-8 breathing", "Open Resources", or "" if none) }.`;
    const history = state.chat.slice(-4).map(m => ({ role: m.from === 'me' ? 'user' : 'model', parts: [{ text: m.text.replace(/<[^>]+>/g, '') }] }));
    const schema = { type: 'OBJECT', properties: { reply: { type: 'STRING' }, mood: { type: 'STRING', enum: ['Happy', 'Calm', 'Neutral', 'Anxious', 'Stressed', 'Sad', 'Motivated'] }, suggestion: { type: 'STRING' } }, required: ['reply', 'mood'] };
    const obj = await geminiJSON(sys, [...history, { role: 'user', parts: [{ text }] }], schema, { temp: 0.9, max: 520 });
    if (!obj || !obj.reply) return null;
    return { text: escapeHtml(obj.reply), mood: obj.mood || 'Neutral', suggestion: obj.suggestion || '', live: true };
  }

  // Optional Gemini enhancements for "all things" — both fall back silently to the offline engine.
  async function enhanceTipWithGemini() {
    if (!geminiKey() && proxyState === 'absent') return;
    const sys = `You are MindPath, a warm wellness coach. Give ONE short (max 2 sentences), specific, encouraging daily wellness tip personalised to this student. Reply in ${state.profile.lang || 'English'}. STUDENT SNAPSHOT: ${studentSnapshot()}. Return JSON { tip }.`;
    const r = await geminiJSON(sys, [{ role: 'user', parts: [{ text: "Give me today's personalised wellness tip." }] }], { type: 'OBJECT', properties: { tip: { type: 'STRING' } }, required: ['tip'] }, { max: 180 });
    if (r && r.tip && $('#aiTip')) $('#aiTip').innerHTML = escapeHtml(r.tip) + ' <span class="tag tag-good">live AI</span>';
  }
  async function enhanceJournalWithGemini(entry) {
    if (!geminiKey() && proxyState === 'absent') return;
    const sys = `You are MindPath, a warm wellness coach analysing a student's journal entry. In 2-3 caring sentences, name the main emotion/trigger you notice and give ONE concrete coping suggestion. Be specific and kind, not generic. Reply in ${state.profile.lang || 'English'}. STUDENT SNAPSHOT: ${studentSnapshot()}. Return JSON { insight, suggestion }.`;
    const r = await geminiJSON(sys, [{ role: 'user', parts: [{ text: entry.text }] }], { type: 'OBJECT', properties: { insight: { type: 'STRING' }, suggestion: { type: 'STRING' } }, required: ['insight'] }, { max: 260 });
    if (r && r.insight) {
      entry.analysis.insight = escapeHtml(r.insight) + ' <span class="tag tag-good">live AI</span>';
      save();
      if ($('#page-journal') && $('#page-journal').classList.contains('active')) showJournalAnalysis(entry.analysis);
    }
  }

  function AI_metaInsight() {
    const recentChatMoods = state.chat.filter(m => m.from === 'ai' && m.mood).slice(-6).map(m => m.mood);
    const dom = mode(recentChatMoods);
    const stats = AI_stressTriggerStats();
    const wt = AI_wellnessTrend();
    const dir = wt.length >= 2 ? (wt[wt.length - 1].v - wt[0].v) : 0;
    const top = stats.entries[0];
    let txt = `Over your last ${state.interactions} check-ins, your dominant emotional tone has been <b>${(dom || 'neutral').toLowerCase()}</b>`;
    if (top) txt += `, with <b>${top[0].toLowerCase()}</b> recurring most often`;
    txt += `. Your wellness score is ${dir > 4 ? 'trending up 📈 — keep doing what works' : dir < -4 ? 'dipping 📉 — prioritise sleep and a daily break' : 'holding steady'}.`;
    if (top) txt += ` Targeted strategy: ${TRIGGERS.find(t => t.key === top[0])?.strat || 'keep journaling to surface more.'}`;
    return txt;
  }
  function mode(arr) { const c = {}; let best = null; arr.forEach(x => { c[x] = (c[x] || 0) + 1; if (!best || c[x] > c[best]) best = x; }); return best; }

  /* -------------------- 3. Charts -------------------- */
  function cc(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function setupCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.getBoundingClientRect().width || canvas.parentElement.clientWidth - 40;
    const h = canvas.height;
    canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr); return { ctx, w, h };
  }
  function roundRect(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  function lineChart(canvas, data, opts = {}) {
    if (!canvas) return; const { ctx, w, h } = setupCanvas(canvas); ctx.clearRect(0, 0, w, h);
    const pad = { l: 30, r: 14, t: 16, b: 26 };
    const max = opts.max ?? Math.max(...data.map(d => d.v), 1), min = opts.min ?? 0;
    const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    ctx.strokeStyle = cc('--border'); ctx.lineWidth = 1; ctx.font = '11px Inter, sans-serif'; ctx.fillStyle = cc('--text-mute');
    for (let i = 0; i <= 4; i++) { const y = pad.t + ph / 4 * i; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); ctx.fillText(Math.round(max - (max - min) / 4 * i), 6, y + 4); }
    const xs = data.length > 1 ? pw / (data.length - 1) : pw;
    const pts = data.map((d, i) => ({ x: pad.l + xs * i, y: pad.t + ph - ((d.v - min) / (max - min || 1)) * ph, label: d.label }));
    const grad = ctx.createLinearGradient(0, pad.t, 0, h); grad.addColorStop(0, 'rgba(123,110,246,.32)'); grad.addColorStop(1, 'rgba(123,110,246,.02)');
    ctx.beginPath(); ctx.moveTo(pts[0].x, h - pad.b); pts.forEach(p => ctx.lineTo(p.x, p.y)); ctx.lineTo(pts[pts.length - 1].x, h - pad.b); ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
    ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.strokeStyle = cc('--brand'); ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();
    pts.forEach(p => { ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fillStyle = cc('--accent'); ctx.fill(); ctx.strokeStyle = cc('--surface'); ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = cc('--text-mute'); ctx.textAlign = 'center'; ctx.fillText(p.label, p.x, h - 8); });
    ctx.textAlign = 'left';
  }

  function barChart(canvas, data, opts = {}) {
    if (!canvas) return; const { ctx, w, h } = setupCanvas(canvas); ctx.clearRect(0, 0, w, h);
    const pad = { l: 24, r: 12, t: 16, b: 26 };
    const max = opts.max ?? Math.max(...data.map(d => d.v), 1), pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    const gap = pw / data.length, bw = gap * 0.55; ctx.font = '11px Inter, sans-serif';
    data.forEach((d, i) => {
      const x = pad.l + gap * i + (gap - bw) / 2, bh = (d.v / max) * ph, y = pad.t + ph - bh;
      const g = ctx.createLinearGradient(0, y, 0, pad.t + ph); g.addColorStop(0, cc('--brand')); g.addColorStop(1, cc('--accent'));
      ctx.fillStyle = d.v ? g : cc('--surface-2'); roundRect(ctx, x, y, bw, Math.max(bh, 3), 6); ctx.fill();
      ctx.fillStyle = cc('--text-mute'); ctx.textAlign = 'center'; ctx.fillText(d.label, x + bw / 2, h - 8);
      if (d.v) { ctx.fillStyle = cc('--text'); ctx.fillText(d.emoji || d.v, x + bw / 2, y - 6); }
    });
    ctx.textAlign = 'left';
  }

  function multiLineChart(canvas, series, labels, opts = {}) {
    if (!canvas) return; const { ctx, w, h } = setupCanvas(canvas); ctx.clearRect(0, 0, w, h);
    const pad = { l: 30, r: 14, t: 16, b: 26 }, max = opts.max ?? 100, min = 0;
    const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    ctx.strokeStyle = cc('--border'); ctx.lineWidth = 1; ctx.font = '11px Inter, sans-serif'; ctx.fillStyle = cc('--text-mute');
    for (let i = 0; i <= 4; i++) { const y = pad.t + ph / 4 * i; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); ctx.fillText(Math.round(max - max / 4 * i), 6, y + 4); }
    const xs = labels.length > 1 ? pw / (labels.length - 1) : pw;
    labels.forEach((l, i) => { ctx.fillStyle = cc('--text-mute'); ctx.textAlign = 'center'; ctx.fillText(l, pad.l + xs * i, h - 8); });
    ctx.textAlign = 'left';
    series.forEach(s => {
      ctx.beginPath();
      s.data.forEach((v, i) => { const x = pad.l + xs * i, y = pad.t + ph - ((v - min) / (max - min)) * ph; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.strokeStyle = cc(s.color) || s.color; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.stroke();
      s.data.forEach((v, i) => { const x = pad.l + xs * i, y = pad.t + ph - ((v - min) / (max - min)) * ph; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fillStyle = cc(s.color) || s.color; ctx.fill(); });
    });
  }

  function setRing(el, valEl, pct, color) {
    if (!el) return;
    const c = cc(color) || color;
    el.style.background = `conic-gradient(${c} ${pct}%, var(--surface-2) ${pct}%)`;
  }

  /* -------------------- 4. Pages -------------------- */
  const PAGE_META = {
    dashboard: { title: 'Dashboard', sub: 'Your wellness command center' },
    checkin: { title: 'Daily Check-in', sub: 'Inputs that power burnout detection' },
    journal: { title: 'Mood Journal', sub: 'Write it out — the AI finds the threads' },
    coach: { title: 'AI Coach', sub: 'An empathetic companion, available 24/7' },
    mindfulness: { title: 'Mindfulness', sub: 'Reset your nervous system in minutes' },
    insights: { title: 'Insights', sub: 'Trends, predictions & meta-analysis' },
    progress: { title: 'Progress', sub: 'Streaks, XP & how far you have come' },
    resources: { title: 'Resources', sub: 'Help is always within reach' },
    settings: { title: 'Settings', sub: 'Make MindPath yours' }
  };

  function last7Moods() {
    const out = [];
    for (let i = 6; i >= 0; i--) { const key = dateKeyOffset(i); const m = latestMood(key); out.push({ date: key, label: dayLabel(key), score: m ? m.score : 0, has: !!m }); }
    return out;
  }

  function renderDashboard() {
    const cp = AI_copilot();
    $('#copilot').innerHTML = `<div class="ai-badge"><span class="dot"></span> Wellness Copilot</div><h2 style="font-size:18px">${escapeHtml(cp.greeting)} 👋</h2><ul>${cp.items.map(i => `<li><span>•</span><span>${i}</span></li>`).join('')}</ul>`;

    // Smart check-in banner (if not yet checked in today)
    const banner = $('#checkinBanner');
    if (!latestMood(todayKey())) {
      const p = smartCheckinPrompt();
      banner.style.display = 'block';
      banner.innerHTML = `<div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:12px"><div><div class="ai-badge"><span class="dot"></span> Smart check-in</div><span style="font-size:15px">${p.q}</span></div><button class="btn btn-primary" data-goto="checkin">${p.cta} →</button></div>`;
    } else banner.style.display = 'none';

    const moods = last7Moods(), logged = moods.filter(m => m.has);
    const avg = logged.length ? logged.reduce((s, m) => s + m.score, 0) / logged.length : 0;
    const lm = latestMood();
    const wellness = computeWellness(lm), burnout = computeBurnout(lm);
    const stress = AI_stressTriggerStats();

    $('#kpiRow').innerHTML = [
      { ico: MOODS.find(m => m.score === Math.round(avg))?.emoji || '🙂', val: avg ? avg.toFixed(1) : '–', label: 'Avg mood (7d)' },
      { ico: '📓', val: state.journals.length, label: 'Journal entries' },
      { ico: '🔥', val: state.streak, label: 'Day streak' },
      { ico: '🧘', val: state.exercises.length, label: 'Exercises done' }
    ].map(k => `<div class="card kpi"><div class="kpi-ico" aria-hidden="true">${k.ico}</div><div class="kpi-val">${k.val}</div><div class="kpi-label">${k.label}</div></div>`).join('');

    // Rings
    $('#wellnessVal').textContent = wellness.score;
    setRing($('#wellnessRing'), null, wellness.score, '--good');
    $('#wellnessBreak').innerHTML = Object.entries(wellness.parts).map(([k, v]) => `<div class="habit-row" style="margin-bottom:10px"><div class="habit-name" style="width:96px;font-size:12px">${k}</div><div class="pbar"><span style="width:${v}%"></span></div><div class="habit-pct" style="width:36px">${v}</div></div>`).join('');

    $('#burnoutVal').textContent = burnout.risk + '%';
    $('#burnoutLbl').textContent = burnout.level + ' risk';
    setRing($('#burnoutRing'), null, burnout.risk, burnout.tone === 'good' ? '--good' : burnout.tone === 'warn' ? '--warn' : burnout.tone === 'bad' ? '--bad' : '--crisis');
    $('#burnoutMsg').innerHTML = burnout.risk >= 55 ? '⚠️ Elevated burnout signals (low sleep / high study / low mood). Prioritise recovery today.' : burnout.risk >= 30 ? 'Moderate load — keep an eye on sleep and breaks.' : '✅ Healthy balance. Keep protecting your sleep and downtime.';

    $('#aiTip').innerHTML = AI_dailyTip();
    enhanceTipWithGemini();   // progressively upgrade the tip if a Gemini key is set
    lineChart($('#moodTrendChart'), moods.map(m => ({ v: m.score, label: m.label })), { max: 5, min: 0 });

    $('#triggerBars').innerHTML = stress.entries.length ? stress.entries.map(([k, v]) => { const pct = Math.round(v / stress.max * 100); return `<div class="habit-row"><div class="habit-name">${k}</div><div class="pbar"><span style="width:${pct}%"></span></div><div class="habit-pct">${pct}%</div></div>`; }).join('') : '<div class="empty"><span class="ico">🔍</span>No triggers detected yet — journal an entry to begin analysis.</div>';
  }

  let selectedMood = null;
  function renderCheckin() {
    $('#checkinGreeting').textContent = smartCheckinPrompt().q;
    $('#moodGrid').innerHTML = MOODS.map(m => `<button class="mood-opt" role="radio" aria-checked="false" data-score="${m.score}" aria-label="${m.label}"><span class="emoji" aria-hidden="true">${m.emoji}</span><span class="lbl">${m.label}</span></button>`).join('');
    const moods = last7Moods();
    barChart($('#moodBarChart'), moods.map(m => ({ v: m.score, label: m.label, emoji: m.has ? MOODS.find(x => x.score === m.score)?.emoji : '' })), { max: 5 });
    $('#moodPatterns').innerHTML = AI_patternInsights().map(p => `<div class="card mt-3"><div class="row" style="align-items:flex-start"><span style="font-size:22px">${p.icon}</span><div><b style="display:block;font-size:14px">${p.title}</b><span class="muted">${p.body}</span></div></div></div>`).join('');
  }

  const JOURNAL_PROMPTS = ['What drained my energy today, and what restored it?', 'If a friend felt how I feel now, what would I tell them?', 'What is one small win from today I can be proud of?', 'What thought keeps repeating, and is it actually true?', 'What do I need more of this week — rest, focus, or support?'];
  const STRESS_TAGS = ['Exam anxiety', 'Burnout', 'Self-doubt', 'Sleep issues', 'Social pressure', 'Time management', 'Isolation', 'Health'];
  let selectedTags = [];
  function renderJournal() {
    $('#journalPrompts').innerHTML = JOURNAL_PROMPTS.map(p => `<button class="chip" data-prompt="${escapeHtml(p)}">💡 ${escapeHtml(p)}</button>`).join('');
    $('#stressTags').innerHTML = STRESS_TAGS.map(t => `<button class="chip ${selectedTags.includes(t) ? 'selected' : ''}" data-tag="${t}">${t}</button>`).join('');
    renderEntryList();
  }
  function renderEntryList() {
    $('#entryCount').textContent = state.journals.length;
    const list = $('#entryList');
    if (!state.journals.length) { list.innerHTML = '<div class="empty"><span class="ico">📓</span>No entries yet. Your story starts today.</div>'; return; }
    list.innerHTML = state.journals.slice().reverse().slice(0, 6).map(j => {
      const a = j.analysis || AI_analyzeText(j.text);
      const preview = j.text.length > 130 ? j.text.slice(0, 130) + '…' : j.text;
      return `<div class="entry"><div class="entry-head"><span class="entry-date">${fmtDate(j.date)}</span><span class="tag ${a.sentiment.tag}">${a.sentiment.label}</span></div><div class="entry-body">${escapeHtml(preview)}</div>${(j.tags && j.tags.length) ? `<div class="chips mt-3">${j.tags.map(t => `<span class="tag tag-info">${t}</span>`).join('')}</div>` : ''}</div>`;
    }).join('');
  }
  function showJournalAnalysis(a) {
    const emoHtml = a.emotions.map(e => `<div class="emo-row"><div class="emo-name">${e.name}</div><div class="pbar"><span style="width:${e.pct}%;background:${e.color}"></span></div><div class="emo-pct">${e.pct}%</div></div>`).join('');
    const trigHtml = a.triggers.length ? `<div class="chips mt-3">${a.triggers.map(t => `<span class="tag tag-warn">${t.key}</span>`).join('')}</div>` : '';
    $('#journalAnalysis').innerHTML = `<div class="ai-badge"><span class="dot"></span> AI Emotion Analysis</div><div class="row" style="margin-bottom:10px"><span class="tag ${a.sentiment.tag}">${a.sentiment.label}</span><span class="muted" style="font-size:12px">${a.wordCount} words analysed</span></div><div class="mt-3">${emoHtml}</div><p style="font-size:14px;margin-top:12px">${a.insight}</p>${trigHtml}${a.crisis ? `<div class="crisis-banner mt-4"><span class="ico">💗</span><div>Please reach out — <b>iCall 9152987821</b></div></div>` : ''}<button class="btn btn-sm btn-primary mt-4" data-goto="coach">💬 Talk to the coach about this</button>`;
  }

  const QUICK_REPLIES = ["I'm stressed about exams", "I can't focus", "I feel like giving up", "Help me relax", "I did well today!"];
  function renderCoach() {
    const win = $('#chatWindow');
    if (!state.chat.length) { state.chat.push({ from: 'ai', text: `Hi ${state.profile.name || 'there'} 👋 I'm your MindPath coach. This is a safe, judgment-free space. How are you feeling about your ${state.profile.exam} prep today?`, mood: 'Calm' }); save(); }
    win.innerHTML = state.chat.map(m => renderBubble(m)).join('');
    win.scrollTop = win.scrollHeight;
    $('#quickReplies').innerHTML = QUICK_REPLIES.map(q => `<button class="chip" data-reply="${escapeHtml(q)}">${q}</button>`).join('');
    $('#convCount').textContent = state.interactions;
    const live = !!geminiKey() || proxyState === 'available';
    $('#coachStatus').textContent = live ? '🟢 Powered by Gemini · personalised & multi-turn' : 'Empathetic · contextual · offline AI';
    $('#geminiCta').style.display = live ? 'none' : 'block';
  }
  function renderBubble(m) {
    const av = m.from === 'ai' ? '🧠' : '🧑';
    const meta = (m.from === 'ai' && m.mood) ? `<div class="msg-meta"><span class="tag tag-info">detected: ${m.mood}</span>${m.live ? '<span class="tag tag-good">live</span>' : ''}</div>` : '';
    const sug = (m.from === 'ai' && m.suggestion) ? `<div class="msg-suggest"><button class="chip" data-suggest="${escapeHtml(m.suggestion)}">💡 ${escapeHtml(m.suggestion)}</button></div>` : '';
    return `<div class="msg-wrap"><div class="msg ${m.from}"><div class="avatar" aria-hidden="true">${av}</div><div class="bubble">${m.text}</div></div>${meta}${sug}</div>`;
  }
  function pushMessage(m, persist = true) {
    $('#chatWindow').insertAdjacentHTML('beforeend', renderBubble(m));
    $('#chatWindow').scrollTop = $('#chatWindow').scrollHeight;
    if (persist) { state.chat.push(m); save(); }
  }

  async function coachRespond(userText) {
    const win = $('#chatWindow');
    // Safety first — always run local crisis detection regardless of AI backend
    if (state.settings.crisis && AI_isCrisis(userText)) {
      const r = AI_coachReplyLocal(userText);
      win.insertAdjacentHTML('beforeend', typingHtml()); win.scrollTop = win.scrollHeight;
      setTimeout(() => { removeTyping(); pushMessage({ from: 'ai', text: r.text, mood: r.mood, suggestion: r.suggestion }); toast('Crisis support resources shared 💗', 'info'); }, 600);
      return;
    }
    win.insertAdjacentHTML('beforeend', typingHtml()); win.scrollTop = win.scrollHeight;
    let reply = await AI_coachReplyGemini(userText);   // live model if key present
    if (!reply) { const local = AI_coachReplyLocal(userText); reply = { text: local.text, mood: local.mood, suggestion: local.suggestion, live: false }; }
    // small natural delay
    await new Promise(r => setTimeout(r, 350));
    removeTyping();
    pushMessage({ from: 'ai', text: reply.text, mood: reply.mood, suggestion: reply.suggestion, live: reply.live });
    // engagement + meta-insight
    state.interactions++; $('#convCount').textContent = state.interactions; save();
    if (state.interactions % 5 === 0) { const mi = AI_metaInsight(); state.metaInsights.push({ date: todayKey(), text: mi }); save(); toast('🧠 New meta-insight on your Insights page', 'info'); }
  }
  function typingHtml() { return `<div class="msg ai typing" id="typing"><div class="avatar" aria-hidden="true">🧠</div><div class="bubble"><span></span><span></span><span></span></div></div>`; }
  function removeTyping() { const t = $('#typing'); if (t) t.remove(); }

  const EXERCISES = [
    { ico: '🫁', name: '4-7-8 Breathing', meta: '2 min · Sleep & calm', desc: 'Inhale 4s, hold 7s, exhale 8s. Lowers heart rate fast.' },
    { ico: '🧘', name: 'Body Scan', meta: '5 min · Release tension', desc: 'Move attention head-to-toe, softening each muscle.' },
    { ico: '🙏', name: 'Gratitude Pause', meta: '3 min · Mood lift', desc: 'Name three specific things that went right today.' },
    { ico: '📵', name: 'Study Break Reset', meta: '5 min · Refocus', desc: 'Stand, stretch, look 20ft away for 20s, hydrate.' },
    { ico: '🌊', name: 'Visualisation', meta: '4 min · Anxiety', desc: 'Picture a calm place in vivid sensory detail.' },
    { ico: '✍️', name: 'Worry Dump', meta: '5 min · Clear mind', desc: 'Write every worry down, then close the notebook.' }
  ];
  const GROUND_STEPS = [
    { n: 5, sense: 'things you can SEE' }, { n: 4, sense: 'things you can TOUCH' }, { n: 3, sense: 'things you can HEAR' }, { n: 2, sense: 'things you can SMELL' }, { n: 1, sense: 'thing you can TASTE' }
  ];
  let groundIdx = -1;
  function renderMindfulness() {
    const lm = latestMood();
    let rec = 'You seem steady today — a short Gratitude Pause can lock in the good. Or try Box Breathing to stay centered.';
    if (lm) { const b = computeBurnout(lm).risk; if (lm.score <= 2 || b >= 55) rec = "Your signals look strained. Let's start gentle: Box Breathing below, then 5-4-3-2-1 grounding to ease anxiety."; else if (lm.sleep <= 5) rec = 'Low sleep detected. The 4-7-8 Breathing exercise can help you wind down tonight.'; else if (lm.score >= 4) rec = "You're in a good place! A quick Body Scan will carry this calm into your next study block."; }
    $('#mindRec').textContent = rec;
    $('#exLibrary').innerHTML = EXERCISES.map(e => `<div class="card ex-card" data-ex="${escapeHtml(e.name)}" tabindex="0" role="button" aria-label="${e.name}"><span class="ex-ico" aria-hidden="true">${e.ico}</span><b>${e.name}</b><span class="ex-meta">${e.meta}</span><span class="muted" style="font-size:13px">${e.desc}</span></div>`).join('');
    renderGround();
  }
  function renderGround() {
    $('#groundSteps').innerHTML = GROUND_STEPS.map((s, i) => `<div class="ground-step ${i === groundIdx ? 'active' : ''} ${i < groundIdx ? 'done' : ''}"><div class="num">${s.n}</div><div><b>${s.n} ${s.sense}</b><br><span class="muted" style="font-size:12px">${i < groundIdx ? '✓ noticed' : i === groundIdx ? 'Take your time…' : 'coming up'}</span></div></div>`).join('');
  }

  function renderInsights() {
    const mi = state.metaInsights.length ? state.metaInsights[state.metaInsights.length - 1].text : AI_metaInsight();
    $('#metaInsight').innerHTML = mi;

    const trend = AI_emotionalTrend();
    multiLineChart($('#emotionChart'), [
      { color: '--happy', data: trend.map(d => d.happiness) },
      { color: '--anxiety', data: trend.map(d => d.anxiety) },
      { color: '--confidence', data: trend.map(d => d.confidence) },
      { color: '--focus', data: trend.map(d => d.focus) }
    ], trend.map(d => d.label), { max: 100 });

    const es = AI_examStress();
    $('#examStressVal').textContent = es.score + '%';
    setRing($('#examStressRing'), null, es.score, es.score >= 75 ? '--bad' : es.score >= 50 ? '--warn' : '--good');
    $('#examStressMsg').textContent = es.msg;
    $('#examStressActions').innerHTML = '<b style="font-size:13px">Recommended actions:</b><ul style="margin-top:6px;padding-left:18px;font-size:13px;color:var(--text-dim)">' + es.actions.map(a => `<li>${a}</li>`).join('') + '</ul>';

    lineChart($('#burnoutChart'), AI_burnoutTrend(), { max: 100, min: 0 });

    const bal = AI_studyLifeBalance();
    $('#balanceBars').innerHTML = bal.bars.map(b => `<div class="habit-row"><div class="habit-name">${b.name}</div><div class="pbar"><span style="width:${b.pct}%"></span></div><div class="habit-pct" style="width:auto;min-width:70px">${b.raw}</div></div>`).join('');
    $('#balanceMsg').textContent = bal.msg;

    // Mood timeline (last 10)
    const recent = state.moods.slice(-10);
    $('#moodTimeline').innerHTML = recent.length ? recent.map(m => { const mo = MOODS.find(x => x.score === m.score) || MOODS[2]; const tone = m.score >= 4 ? 'var(--good)' : m.score === 3 ? 'var(--warn)' : 'var(--bad)'; return `<div class="tl-dot" style="border-color:${tone}" title="${fmtDate(m.date)} · ${mo.label}${m.note ? ' · ' + escapeHtml(m.note) : ''}">${mo.emoji}</div>`; }).join('') : '<span class="muted">No check-ins yet.</span>';
  }

  function renderProgress() {
    const r = rankFor(state.xp);
    $('#rankBigIco').textContent = r.rank.ico; $('#rankBigName').textContent = r.rank.name;
    $('#rankBigSub').textContent = r.next ? `${r.next.min - state.xp} XP to ${r.next.name}` : 'Top rank reached — legendary resilience! 🌟';
    $('#rankBigFill').style.width = r.pct + '%'; $('#rankBigXp').textContent = `${state.xp} XP total`;

    const wt = AI_wellnessTrend();
    $('#progressKpis').innerHTML = [
      { ico: '🔥', val: state.streak, label: 'Day streak' },
      { ico: '💚', val: wt[wt.length - 1].v, label: 'Wellness score' },
      { ico: '✅', val: state.moods.length, label: 'Total check-ins' },
      { ico: '🧘', val: state.exercises.length, label: 'Mindful sessions' }
    ].map(k => `<div class="card kpi"><div class="kpi-ico" aria-hidden="true">${k.ico}</div><div class="kpi-val">${k.val}</div><div class="kpi-label">${k.label}</div></div>`).join('');

    lineChart($('#wellnessChart'), wt, { max: 100, min: 0 });

    const habits = computeHabits();
    $('#habitBars').innerHTML = habits.map(h => `<div class="habit-row"><div class="habit-name">${h.name}</div><div class="pbar"><span style="width:${h.pct}%"></span></div><div class="habit-pct">${h.pct}%</div></div>`).join('');

    renderHeatmap(); renderMilestones();
  }
  function computeHabits() {
    const within = set => { let c = 0; for (let i = 0; i < 7; i++) if (set.has(dateKeyOffset(i))) c++; return Math.round(c / 7 * 100); };
    return [
      { name: 'Mood logged', pct: within(new Set(state.moods.map(m => m.date))) },
      { name: 'Journaled', pct: within(new Set(state.journals.map(j => j.date))) },
      { name: 'Mindfulness', pct: within(new Set(state.exercises.map(e => e.date))) },
      { name: 'Coach chats', pct: clamp(state.interactions * 10, 0, 100) }
    ];
  }
  function renderHeatmap() {
    let html = '';
    for (let i = 29; i >= 0; i--) {
      const key = dateKeyOffset(i); let n = 0;
      if (state.moods.some(m => m.date === key)) n++; if (state.journals.some(j => j.date === key)) n++; if (state.exercises.some(e => e.date === key)) n++;
      html += `<div class="heat-cell heat-${clamp(n, 0, 4)}" title="${fmtDate(key)}: ${n ? n + ' activities' : 'no activity'}"></div>`;
    }
    $('#heatmap').innerHTML = html;
  }
  function renderMilestones() {
    const defs = [
      { ico: '🌱', title: 'First check-in', desc: 'Logged your first mood', done: state.moods.length >= 1 },
      { ico: '🔥', title: '3-day streak', desc: 'Showed up 3 days running', done: state.streak >= 3 },
      { ico: '⭐', title: 'Week warrior', desc: '7-day streak', done: state.streak >= 7 },
      { ico: '📚', title: 'Reflective mind', desc: 'Wrote 5 journal entries', done: state.journals.length >= 5 },
      { ico: '🧘', title: 'Calm cultivator', desc: 'Completed 5 mindfulness sessions', done: state.exercises.length >= 5 },
      { ico: '💬', title: 'Opened up', desc: '10 coach interactions', done: state.interactions >= 10 },
      { ico: '💎', title: 'Silver Mind', desc: 'Reached 200 XP', done: state.xp >= 200 }
    ];
    $('#milestones').innerHTML = defs.map(d => `<div class="milestone ${d.done ? '' : 'locked'}"><span class="m-ico" aria-hidden="true">${d.ico}</span><div><b>${d.title}</b><br><span>${d.desc}</span></div><span style="margin-left:auto">${d.done ? '✅' : '🔒'}</span></div>`).join('');
  }

  function renderResources() {
    const lm = latestMood(); const high = lm && (computeBurnout(lm).risk >= 55 || lm.score <= 2);
    const helplines = [
      { ico: '💗', name: 'iCall (TISS)', detail: 'Mon–Sat, 8am–10pm', tel: '9152987821' },
      { ico: '🤝', name: 'AASRA', detail: '24×7 crisis support', tel: '9820466726' },
      { ico: '📞', name: 'Vandrevala Foundation', detail: '24×7 mental health helpline', tel: '18602662345' },
      { ico: '🆘', name: 'Tele-MANAS (Govt of India)', detail: '24×7 toll-free', tel: '14416' },
      { ico: '🚨', name: 'Emergency', detail: 'Immediate danger', tel: '112' }
    ];
    $('#helplines').innerHTML = (high ? '<div class="crisis-banner" style="margin-bottom:12px"><span class="ico">💗</span><div>Your recent check-ins look heavy. Please consider talking to one of these now — it helps.</div></div>' : '') +
      helplines.map(h => `<div class="res-card"><span class="r-ico">${h.ico}</span><div><b>${h.name}</b><span class="muted" style="font-size:12px">${h.detail}</span><br><a href="tel:${h.tel}">📞 ${h.tel}</a></div></div>`).join('');
    const reading = [
      { ico: '📘', t: 'Understanding exam anxiety', d: 'Why your body reacts and how to calm it.' },
      { ico: '🧠', t: 'The science of burnout', d: 'Spotting the early warning signs.' },
      { ico: '😴', t: 'Sleep for sharper memory', d: 'How rest consolidates what you study.' },
      { ico: '🌬️', t: 'Breathing techniques that work', d: 'Box breathing & 4-7-8 explained.' }
    ];
    $('#reading').innerHTML = reading.map(r => `<div class="res-card"><span class="r-ico">${r.ico}</span><div><b>${r.t}</b><span class="muted" style="font-size:12px">${r.d}</span></div></div>`).join('');
  }

  function renderSettings() {
    const p = state.profile, s = state.settings;
    $('#nameInput').value = p.name || ''; $('#examSelect').value = p.exam || 'JEE'; $('#targetInput').value = p.target || '';
    $('#examDate').value = p.examDate || ''; $('#langSelect').value = p.lang || 'English';
    $('#setReminder').checked = !!s.reminder; $('#setBreaks').checked = !!s.breaks; $('#setCrisis').checked = !!s.crisis;
    $('#setParent').checked = !!s.parent; $('#setTheme').checked = s.theme === 'light';
    $('#geminiKey').value = s.geminiKey || ''; $('#geminiModel').value = s.geminiModel || 'gemini-2.0-flash';
    $('#geminiStatus').textContent = s.geminiKey ? '● Connected' : 'Using offline AI engine';
  }

  function refreshExamPill() {
    const labels = { JEE: 'JEE Aspirant', NEET: 'NEET Aspirant', GATE: 'GATE Aspirant', CAT: 'CAT Aspirant', UPSC: 'UPSC Aspirant', CUET: 'CUET Aspirant' };
    $('#examLabel').textContent = labels[state.profile.exam] || 'Student';
    if (state.profile.examDate) { const diff = Math.ceil((new Date(state.profile.examDate) - new Date()) / 86400000); $('#examCountdown').textContent = diff > 0 ? `${diff} days to go` : diff === 0 ? "Exam is today — you've got this!" : 'Exam date passed'; }
    else $('#examCountdown').textContent = 'Set your exam date';
  }
  function refreshRank() {
    const r = rankFor(state.xp);
    $('#rankIco').textContent = r.rank.ico; $('#rankName').textContent = r.rank.name;
    $('#xpFill').style.width = r.pct + '%'; $('#xpText').textContent = `${state.xp} XP`;
  }

  /* -------------------- 5. Onboarding -------------------- */
  const EXAMS = ['JEE', 'NEET', 'GATE', 'CAT', 'UPSC', 'CUET'];
  let obStep = 0, obExam = 'JEE';
  function openOnboarding() {
    obStep = 0; obExam = state.profile.exam || 'JEE';
    $('#obExam').innerHTML = EXAMS.map(e => `<button class="ob-opt ${e === obExam ? 'sel' : ''}" data-exam="${e}">${e}</button>`).join('');
    $('#obName').value = state.profile.name === 'Student' ? '' : state.profile.name;
    $('#obTarget').value = state.profile.target || ''; $('#obExamDate').value = state.profile.examDate || '';
    $('#obStudy').value = state.profile.studyHours || 8; $('#obStudyVal').textContent = $('#obStudy').value;
    $('#obSleep').value = state.profile.sleepTarget || 7; $('#obSleepVal').textContent = $('#obSleep').value;
    $('#obStress').value = state.profile.stress || 5; $('#obStressVal').textContent = $('#obStress').value;
    showObStep(0);
    $('#splash').classList.remove('open');
    $('#obBackdrop').classList.add('open');
  }
  function showObStep(n) {
    obStep = n;
    $$('.ob-step').forEach(s => s.classList.toggle('active', +s.dataset.step === n));
    $('#obDots').innerHTML = [0, 1, 2, 3].map(i => `<i class="${i === n ? 'on' : ''}"></i>`).join('');
    $('#obBack').style.visibility = n === 0 ? 'hidden' : 'visible';
    $('#obNext').textContent = n === 2 ? 'See my baseline →' : n === 3 ? 'Enter MindPath →' : 'Next →';
    if (n === 3) computeBaseline();
  }
  function computeBaseline() {
    const stress = +$('#obStress').value, study = +$('#obStudy').value, sleep = +$('#obSleep').value;
    let score = 100 - stress * 5;
    if (study > 12) score -= (study - 12) * 4; if (study < 4) score -= 6;
    if (sleep >= 7) score += 8; else if (sleep <= 5) score -= 8;
    score = clamp(Math.round(score), 30, 95);
    const plan = [];
    if (sleep < 7) plan.push('🌙 Protect at least 7 hours of sleep — it is your #1 performance lever.');
    if (study > 11) plan.push('⏱️ Cap study blocks and add recovery breaks to prevent burnout.');
    if (stress >= 7) plan.push('🌬️ Start each day with a 2-minute breathing exercise.');
    plan.push('📓 Journal once daily so the AI can detect patterns early.');
    plan.push('💬 Check in with your coach whenever pressure spikes.');
    state.baseline = { score, plan };
    const tone = score >= 70 ? '--good' : score >= 50 ? '--warn' : '--bad';
    setRing($('#obRing'), null, score, tone);
    $('#obBaseScore').textContent = score;
    $('#obPlan').innerHTML = `<div class="ai-badge"><span class="dot"></span> Your personalised plan</div><ul style="list-style:none;display:flex;flex-direction:column;gap:8px;margin-top:10px;font-size:14px">${plan.map(p => `<li>${p}</li>`).join('')}</ul>`;
  }
  function finishOnboarding() {
    state.profile.name = $('#obName').value.trim() || 'Student';
    state.profile.exam = obExam;
    state.profile.target = $('#obTarget').value.trim();
    state.profile.examDate = $('#obExamDate').value;
    state.profile.studyHours = +$('#obStudy').value;
    state.profile.sleepTarget = +$('#obSleep').value;
    state.profile.stress = +$('#obStress').value;
    state.onboarded = true;
    state.chat = []; // fresh greeting with new name
    save();
    $('#obBackdrop').classList.remove('open');
    $('#splash').classList.remove('open');
    $('#appRoot').classList.remove('hidden');
    boot();
    toast(`Welcome aboard, ${state.profile.name}! 🎉`);
  }

  /* -------------------- 6. UI -------------------- */
  function goto(page) {
    if (state.settings.parent && ['journal', 'coach'].includes(page)) { toast('Hidden in parent view for privacy', 'info'); return; }
    $$('.page').forEach(p => p.classList.remove('active'));
    $('#page-' + page).classList.add('active');
    $$('.nav-link').forEach(l => { const on = l.dataset.page === page; l.classList.toggle('active', on); if (on) l.setAttribute('aria-current', 'page'); else l.removeAttribute('aria-current'); });
    $('#pageTitle').textContent = PAGE_META[page].title; $('#pageSub').textContent = PAGE_META[page].sub;
    ({ dashboard: renderDashboard, checkin: renderCheckin, journal: renderJournal, coach: renderCoach, mindfulness: renderMindfulness, insights: renderInsights, progress: renderProgress, resources: renderResources, settings: renderSettings }[page] || (() => {}))();
    closeMobileNav();
    $('#content').scrollTo({ top: 0, behavior: 'smooth' });
  }
  function applyParentView() {
    const hide = state.settings.parent;
    $$('#nav .nav-link').forEach(l => { if (['journal', 'coach'].includes(l.dataset.page)) l.style.display = hide ? 'none' : 'flex'; });
    if (hide && $('.nav-link.active') && ['journal', 'coach'].includes($('.nav-link.active').dataset.page)) goto('dashboard');
  }
  function toast(msg, type = 'success') {
    const el = document.createElement('div'); el.className = 'toast ' + (type === 'success' ? '' : type);
    el.innerHTML = `<span aria-hidden="true">${type === 'err' ? '⚠️' : type === 'info' ? 'ℹ️' : '✅'}</span><span>${msg}</span>`;
    $('#toastWrap').appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateX(40px)'; setTimeout(() => el.remove(), 300); }, 2600);
  }
  let pendingConfirm = null;
  function openModal(icon, title, body, opts = {}) {
    $('#modalIcon').textContent = icon; $('#modalTitle').textContent = title; $('#modalBody').innerHTML = body;
    $('#modalClose').textContent = opts.confirmLabel || 'Continue'; pendingConfirm = opts.onConfirm || null;
    $('#modalBackdrop').classList.add('open');
  }
  function closeModal() { $('#modalBackdrop').classList.remove('open'); pendingConfirm = null; $('#modalClose').textContent = 'Continue'; }
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    $('#themeToggle').textContent = theme === 'light' ? '☀️' : '🌙';
    state.settings.theme = theme;
    const a = $('.nav-link.active')?.dataset.page; if (a) setTimeout(() => goto(a), 0);
  }
  function toggleMobileNav() { $('#sidebar').classList.toggle('open'); $('#scrim').classList.toggle('open'); }
  function closeMobileNav() { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('open'); }

  /* -------------------- 7. Voice + Camera -------------------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recog = null, recogTarget = null;
  function startVoice(targetInputSel, btn) {
    if (!SR) { toast('Voice input not supported in this browser', 'err'); return; }
    if (recog) { recog.stop(); return; }
    recog = new SR(); recog.lang = 'en-IN'; recog.interimResults = false; recog.maxAlternatives = 1;
    recogTarget = targetInputSel; btn.classList.add('listening');
    recog.onresult = (e) => {
      const text = e.results[0][0].transcript;
      const el = $(targetInputSel);
      el.value = (el.value ? el.value + ' ' : '') + text;
      el.dispatchEvent(new Event('input'));
      if (targetInputSel === '#chatInput') $('#chatForm').requestSubmit();
    };
    recog.onerror = () => toast('Could not capture audio', 'err');
    recog.onend = () => { btn.classList.remove('listening'); recog = null; };
    recog.start(); toast('Listening… speak now 🎙️', 'info');
  }

  let camStream = null, camTimer = null;
  async function startCam() {
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      const v = $('#camPreview'); v.srcObject = camStream; v.style.display = 'block';
      $('#camStart').style.display = 'none'; $('#camStop').style.display = 'inline-flex';
      // Honest fatigue estimate from recent sleep + study load (not facial inference)
      const lm = latestMood();
      const fatigue = lm ? clamp(Math.round((lm.sleep <= 5 ? 40 : lm.sleep <= 6 ? 25 : 10) + (lm.study >= 11 ? 25 : 10) + (lm.energy <= 3 ? 20 : 0)), 5, 95) : 30;
      $('#camResult').innerHTML = `<div class="ai-block"><div class="ai-badge"><span class="dot"></span> Wellness scan</div><p style="font-size:14px"><b>Estimated eye/mental fatigue: ${fatigue}%</b> — based on your recent sleep &amp; screen load. ${fatigue >= 50 ? 'High strain. Let\'s do a 20-second eye-rest now.' : 'Looking okay — quick reset anyway.'}</p><p class="muted mt-2" id="camGuide">Look at something <b>20 feet away</b> and relax your shoulders…</p></div>`;
      let t = 20;
      camTimer = setInterval(() => { t--; const g = $('#camGuide'); if (g) g.innerHTML = t > 0 ? `Keep your gaze far away… <b>${t}s</b>` : '✅ Great — your eyes feel fresher. Remember 20-20-20: every 20 min, look 20ft away for 20s.'; if (t <= 0) { clearInterval(camTimer); logExercise('Eye-Rest Scan'); } }, 1000);
    } catch (e) { toast('Camera permission denied or unavailable', 'err'); $('#camResult').innerHTML = '<p class="muted">Camera unavailable — you can still do the 20-20-20 rest: look 20ft away for 20s. 👀</p>'; }
  }
  function stopCam() {
    if (camStream) camStream.getTracks().forEach(t => t.stop());
    camStream = null; clearInterval(camTimer);
    $('#camPreview').style.display = 'none'; $('#camStart').style.display = 'inline-flex'; $('#camStop').style.display = 'none';
  }

  /* -------------------- Breathing engine -------------------- */
  let breathTimer = null, breathRunning = false, breathCycles = 0;
  const BREATH = [{ cls: 'inhale', label: 'Breathe in', ms: 4000 }, { cls: 'inhale', label: 'Hold', ms: 4000 }, { cls: 'exhale', label: 'Breathe out', ms: 4000 }, { cls: 'exhale', label: 'Hold', ms: 4000 }];
  function toggleBreathing() { breathRunning ? stopBreathing() : startBreathing(); }
  function startBreathing() {
    breathRunning = true; breathCycles = 0; $('#breathToggle').textContent = '⏸ Stop'; let phase = 0;
    const circle = $('#breathCircle');
    const run = () => {
      if (!breathRunning) return;
      const p = BREATH[phase % BREATH.length]; circle.className = 'breath-circle ' + p.cls; circle.textContent = p.label;
      if (phase > 0 && phase % BREATH.length === 0) { breathCycles++; $('#breathCount').textContent = `${breathCycles} cycle${breathCycles > 1 ? 's' : ''} completed`; if (breathCycles >= 4) { stopBreathing(); logExercise('Box Breathing'); openModal('🌬️', 'Beautifully done', 'You completed 4 breathing cycles. Your nervous system thanks you.'); return; } }
      phase++; breathTimer = setTimeout(run, p.ms);
    };
    run();
  }
  function stopBreathing() { breathRunning = false; clearTimeout(breathTimer); $('#breathToggle').textContent = '▶ Start breathing'; const c = $('#breathCircle'); c.className = 'breath-circle'; c.textContent = breathCycles ? 'Great job!' : 'Press start'; }

  function startNamedExercise(name) { logExercise(name); const ex = EXERCISES.find(e => e.name === name); openModal(ex?.ico || '🧘', name, (ex?.desc || '') + ' Take the next few minutes just for you — I logged this session for your progress.'); }
  function logExercise(type) { state.exercises.push({ date: todayKey(), type }); updateStreak(); save(); $('#streakCount').textContent = state.streak; awardXp(10, type); }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'mindpath-data.json'; a.click(); URL.revokeObjectURL(url);
    toast('Data exported ⬇');
  }

  /* -------------------- 8. Events -------------------- */
  function bindEvents() {
    // Splash
    $('#splashStart').addEventListener('click', openOnboarding);
    $('#splashSkip').addEventListener('click', () => { state.onboarded = true; save(); $('#splash').classList.remove('open'); $('#appRoot').classList.remove('hidden'); boot(); });

    // Onboarding
    $('#obExam').addEventListener('click', e => { const b = e.target.closest('[data-exam]'); if (!b) return; obExam = b.dataset.exam; $$('#obExam .ob-opt').forEach(o => o.classList.toggle('sel', o.dataset.exam === obExam)); });
    $('#obStudy').addEventListener('input', e => $('#obStudyVal').textContent = e.target.value);
    $('#obSleep').addEventListener('input', e => $('#obSleepVal').textContent = e.target.value);
    $('#obStress').addEventListener('input', e => $('#obStressVal').textContent = e.target.value);
    $('#obNext').addEventListener('click', () => { if (obStep < 3) showObStep(obStep + 1); else finishOnboarding(); });
    $('#obBack').addEventListener('click', () => { if (obStep > 0) showObStep(obStep - 1); });

    // Nav
    $('#nav').addEventListener('click', e => { const b = e.target.closest('.nav-link'); if (b) goto(b.dataset.page); });
    document.addEventListener('click', e => { const g = e.target.closest('[data-goto]'); if (g) goto(g.dataset.goto); });
    $('#hamburger').addEventListener('click', toggleMobileNav);
    $('#scrim').addEventListener('click', closeMobileNav);
    $('#themeToggle').addEventListener('click', () => { applyTheme(state.settings.theme === 'light' ? 'dark' : 'light'); save(); });

    // Check-in
    $('#energyRange').addEventListener('input', e => $('#energyVal').textContent = e.target.value);
    $('#sleepRange').addEventListener('input', e => $('#sleepVal').textContent = e.target.value);
    $('#studyRange').addEventListener('input', e => $('#studyVal').textContent = e.target.value);
    $('#exerciseRange').addEventListener('input', e => $('#exerciseVal').textContent = e.target.value);
    $('#socialRange').addEventListener('input', e => $('#socialVal').textContent = e.target.value);
    $('#moodGrid').addEventListener('click', e => { const o = e.target.closest('.mood-opt'); if (!o) return; $$('.mood-opt').forEach(x => { x.classList.remove('selected'); x.setAttribute('aria-checked', 'false'); }); o.classList.add('selected'); o.setAttribute('aria-checked', 'true'); selectedMood = +o.dataset.score; });
    $('#saveMood').addEventListener('click', saveCheckin);
    $('#voiceCheckin').addEventListener('click', e => startVoice('#moodNote', e.currentTarget));
    $('#camStart').addEventListener('click', startCam);
    $('#camStop').addEventListener('click', stopCam);

    // Journal
    $('#journalText').addEventListener('input', e => $('#wordCount').textContent = `(${(e.target.value.trim().match(/\S+/g) || []).length} words)`);
    $('#journalPrompts').addEventListener('click', e => { const c = e.target.closest('[data-prompt]'); if (!c) return; const ta = $('#journalText'); ta.value = (ta.value ? ta.value + '\n\n' : '') + c.dataset.prompt + '\n'; ta.focus(); ta.dispatchEvent(new Event('input')); });
    $('#stressTags').addEventListener('click', e => { const c = e.target.closest('[data-tag]'); if (!c) return; const t = c.dataset.tag; selectedTags = selectedTags.includes(t) ? selectedTags.filter(x => x !== t) : [...selectedTags, t]; c.classList.toggle('selected'); });
    $('#saveJournal').addEventListener('click', saveJournal);
    $('#voiceJournal').addEventListener('click', e => startVoice('#journalText', e.currentTarget));
    $('#therapyMode').addEventListener('change', e => { const on = e.target.checked; $('#promptWrap').style.display = on ? 'none' : 'block'; $('#tagWrap').style.display = on ? 'none' : 'flex'; $('#journalText').style.minHeight = on ? '320px' : '130px'; $('#journalText').placeholder = on ? 'Therapy mode — breathe, and write whatever surfaces. No prompts, no judgment.' : 'Today I felt…'; toast(on ? 'Therapy mode on 🧘' : 'Therapy mode off', 'info'); });

    // Coach
    $('#chatForm').addEventListener('submit', e => { e.preventDefault(); const i = $('#chatInput'); const t = i.value.trim(); if (!t) return; pushMessage({ from: 'me', text: escapeHtml(t) }); i.value = ''; awardXpQuiet(5); coachRespond(t); });
    $('#quickReplies').addEventListener('click', e => { const c = e.target.closest('[data-reply]'); if (!c) return; pushMessage({ from: 'me', text: escapeHtml(c.dataset.reply) }); awardXpQuiet(5); coachRespond(c.dataset.reply); });
    $('#voiceCoach').addEventListener('click', e => startVoice('#chatInput', e.currentTarget));
    $('#chatWindow').addEventListener('click', e => { const s = e.target.closest('[data-suggest]'); if (!s) return; const v = s.dataset.suggest.toLowerCase(); if (v.includes('breath') || v.includes('ground') || v.includes('mindful')) goto('mindfulness'); else if (v.includes('resource')) goto('resources'); else goto('mindfulness'); });
    $('#coachKeyConnect').addEventListener('click', async () => {
      const v = $('#coachKeyInput').value.trim();
      if (!v) { toast('Paste your Gemini key first', 'err'); return; }
      state.settings.geminiKey = v; save();
      toast('Connecting to Gemini…', 'info');
      const ok = await AI_coachReplyGemini('Hello! Quick connection test — reply warmly in one short sentence.');
      renderCoach();
      if (ok) { pushMessage({ from: 'ai', text: ok.text, mood: ok.mood, suggestion: ok.suggestion, live: true }); toast('Gemini connected ✅ Your coach is now personalised', 'success'); }
      else { toast('Couldn\'t reach Gemini (check the key/quota) — offline AI still active', 'err'); }
    });

    // Mindfulness
    $('#breathToggle').addEventListener('click', toggleBreathing);
    $('#groundNext').addEventListener('click', () => {
      groundIdx++;
      if (groundIdx >= GROUND_STEPS.length) { groundIdx = -1; logExercise('Grounding'); $('#groundNext').textContent = 'Begin →'; openModal('🌿', 'Grounded!', 'You completed the 5-4-3-2-1 exercise. Notice how your body feels now compared to when you started.'); }
      else $('#groundNext').textContent = groundIdx === GROUND_STEPS.length - 1 ? 'Finish ✓' : 'Next →';
      renderGround();
    });
    $('#exLibrary').addEventListener('click', e => { const c = e.target.closest('[data-ex]'); if (c) startNamedExercise(c.dataset.ex); });
    $('#exLibrary').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-ex]')) { e.preventDefault(); startNamedExercise(e.target.closest('[data-ex]').dataset.ex); } });

    // Settings
    $('#saveProfile').addEventListener('click', () => { state.profile.name = $('#nameInput').value.trim() || 'Student'; state.profile.exam = $('#examSelect').value; state.profile.target = $('#targetInput').value.trim(); state.profile.examDate = $('#examDate').value; state.profile.lang = $('#langSelect').value; save(); refreshExamPill(); toast('Profile saved ✨'); });
    $('#redoOnboard').addEventListener('click', openOnboarding);
    $('#setReminder').addEventListener('change', e => { state.settings.reminder = e.target.checked; save(); });
    $('#setBreaks').addEventListener('change', e => { state.settings.breaks = e.target.checked; save(); });
    $('#setCrisis').addEventListener('change', e => { state.settings.crisis = e.target.checked; save(); toast(e.target.checked ? 'Crisis safety mode on 💗' : 'Crisis safety mode off', 'info'); });
    $('#setParent').addEventListener('change', e => { state.settings.parent = e.target.checked; save(); applyParentView(); toast(e.target.checked ? 'Parent view on — journals & chat hidden' : 'Parent view off', 'info'); });
    $('#setTheme').addEventListener('change', e => { applyTheme(e.target.checked ? 'light' : 'dark'); save(); });
    $('#saveGemini').addEventListener('click', testGemini);
    $('#exportData').addEventListener('click', exportData);
    $('#resetData').addEventListener('click', () => openModal('🗑', 'Reset everything?', 'This permanently clears all your local data, including your profile. This cannot be undone.', { confirmLabel: 'Yes, reset', onConfirm: () => { localStorage.removeItem(STORAGE_KEY); load(); seedIfEmpty(); updateStreak(); $('#splash').classList.add('open'); $('#appRoot').classList.add('hidden'); toast('All data reset', 'info'); } }));

    // Modal
    $('#modalClose').addEventListener('click', () => { const fn = pendingConfirm; closeModal(); if (fn) fn(); });
    $('#modalBackdrop').addEventListener('click', e => { if (e.target === $('#modalBackdrop')) closeModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); closeMobileNav(); } });

    // Resize → re-render active page (canvas needs sizing)
    let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { const a = $('.nav-link.active')?.dataset.page; if (a && !$('#appRoot').classList.contains('hidden')) goto(a); }, 200); });
  }

  // XP without modal spam for tiny actions
  function awardXpQuiet(n) { state.xp += n; save(); refreshRank(); }

  function saveCheckin() {
    if (!selectedMood) { toast('Please pick a mood first', 'err'); return; }
    const note = $('#moodNote').value.trim();
    state.moods = state.moods.filter(m => m.date !== todayKey());
    const entry = { date: todayKey(), score: selectedMood, energy: +$('#energyRange').value, sleep: +$('#sleepRange').value, study: +$('#studyRange').value, exercise: +$('#exerciseRange').value, social: +$('#socialRange').value, note };
    state.moods.push(entry);
    updateStreak(); save(); awardXp(10, 'Daily check-in');
    $('#moodNote').value = '';
    const w = computeWellness(entry), b = computeBurnout(entry);
    $('#checkinResult').innerHTML = `<div class="ai-block"><div class="ai-badge"><span class="dot"></span> Instant analysis</div><div class="row" style="flex-wrap:wrap;gap:10px;margin-bottom:8px"><span class="tag tag-good">Wellness ${w.score}/100</span><span class="tag tag-${b.tone === 'good' ? 'good' : b.tone === 'warn' ? 'warn' : b.tone === 'bad' ? 'bad' : 'crisis'}">Burnout ${b.risk}% · ${b.level}</span></div><p style="font-size:14px">${b.risk >= 55 ? '⚠️ Your burnout signals are high today. Please take a real break and protect your sleep tonight.' : b.risk >= 30 ? 'Moderate load — a short mindfulness break would help.' : '✅ Healthy balance today. Keep it up!'}</p>${b.risk >= 55 ? '<button class="btn btn-sm btn-primary mt-3" data-goto="mindfulness">🌬️ Do a breathing exercise</button>' : ''}</div>`;
    renderCheckin(); refreshExamPill(); $('#streakCount').textContent = state.streak;
    if (state.settings.crisis && AI_isCrisis(note)) { toast('You matter. Opening support resources 💗', 'info'); setTimeout(() => goto('coach'), 600); }
  }

  function saveJournal() {
    const text = $('#journalText').value.trim();
    if (text.length < 5) { toast('Write a little more so I can analyse it', 'err'); return; }
    const analysis = AI_analyzeText(text);
    const entry = { date: todayKey(), text, tags: selectedTags.slice(), analysis };
    state.journals.push(entry);
    updateStreak(); save(); awardXp(15, 'Journal entry');
    showJournalAnalysis(analysis); renderEntryList();
    enhanceJournalWithGemini(entry);   // richer, personalised insight if a Gemini key is set
    $('#journalText').value = ''; $('#wordCount').textContent = '(0 words)'; selectedTags = []; $$('#stressTags .chip').forEach(c => c.classList.remove('selected'));
    $('#streakCount').textContent = state.streak;
    if (analysis.crisis && state.settings.crisis) { toast('Sharing support resources 💗', 'info'); setTimeout(() => goto('coach'), 500); }
  }

  async function testGemini() {
    state.settings.geminiKey = $('#geminiKey').value.trim();
    state.settings.geminiModel = $('#geminiModel').value; save();
    if (!geminiKey()) { $('#geminiStatus').textContent = 'Cleared — using offline AI engine'; return; }
    $('#geminiStatus').textContent = 'Testing…';
    const r = await AI_coachReplyGemini('Hi, just testing the connection — reply with a short hello.');
    $('#geminiStatus').textContent = r ? '● Connected — live AI enabled' : '⚠️ Could not connect (check key/quota). Falling back to offline AI.';
    toast(r ? 'Gemini connected ✅' : 'Gemini test failed — offline AI still works', r ? 'success' : 'err');
  }

  /* -------------------- boot -------------------- */
  function boot() {
    applyTheme(state.settings.theme || 'light');
    $('#streakCount').textContent = state.streak;
    refreshExamPill(); refreshRank(); applyParentView();
    renderDashboard();
  }

  load(); seedIfEmpty(); updateStreak(); bindEvents();
  if (!state.onboarded) { $('#splash').classList.add('open'); }
  else { $('#appRoot').classList.remove('hidden'); boot(); }

  // Test hook: expose the pure engine functions for the headless test harness.
  // No effect on the UI; lets smoke-test.js assert real outputs (unit-style coverage).
  if (typeof window !== 'undefined') {
    window.MindPathTest = { AI_sentiment, AI_emotions, AI_detectTriggers, AI_isCrisis, computeBurnout, computeWellness, AI_examStress, AI_studyLifeBalance, rankFor };
  }
})();
