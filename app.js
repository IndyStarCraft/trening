'use strict';
(() => {
  const KEY = 'trening-app-v1';
  const APP_VERSION = '1.0.0';

  // ================= narzędzia =================
  const $ = (s, r = document) => r.querySelector(s);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const norm = (s) => (s || '').trim().toLowerCase();
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => parseFloat(String(v == null ? '' : v).replace(',', '.').trim());
  const fmtNum = (n) => (n == null || isNaN(n) ? '' : String(Math.round(n * 100) / 100).replace('.', ','));
  const pad = (n) => String(n).padStart(2, '0');

  function fmtDur(ms, ceil) {
    if (ms == null || isNaN(ms)) return '–';
    const neg = ms < 0;
    const s = ceil ? Math.ceil(Math.abs(ms) / 1000) : Math.round(Math.abs(ms) / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return (neg ? '−' : '') + (h ? h + ':' + pad(m) : m) + ':' + pad(ss);
  }
  function fmtDiffDur(ms) {
    if (ms == null || isNaN(ms)) return '–';
    if (Math.abs(ms) < 1000) return '±0:00';
    return (ms > 0 ? '+' : '') + fmtDur(ms);
  }
  function fmtDiffNum(n, unit) {
    if (n == null || isNaN(n)) return '–';
    if (Math.abs(n) < 0.001) return '±0' + (unit || '');
    return (n > 0 ? '+' : '−') + fmtNum(Math.abs(n)) + (unit || '');
  }
  const dfLong = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const dfShort = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short' });
  const restOptions = (() => {
    const o = [0];
    for (let s = 15; s <= 300; s += 15) o.push(s);
    for (let s = 330; s <= 600; s += 30) o.push(s);
    return o;
  })();

  // ================= dane =================
  function newEx(name) {
    return { id: uid(), name: name || '', sets: 5, reps: 5, weight: 0, rest: 180, tempo: '3.1' };
  }
  function defaultDb() {
    return {
      version: 1,
      settings: { volume: 0.1, kgStep: 2.5 },
      plans: [
        { id: uid(), name: 'Trening 1', exercises: [newEx('Martwy ciąg')] },
        { id: uid(), name: 'Trening 2', exercises: [newEx('Przysiad')] },
      ],
      sessions: [],
      active: null,
      timer: { durationMs: 60000, endAt: null, remainingMs: null, finished: false },
    };
  }
  function fixup(d) {
    const def = defaultDb();
    d.settings = Object.assign({}, def.settings, d.settings || {});
    if (!Array.isArray(d.plans)) d.plans = def.plans;
    if (!Array.isArray(d.sessions)) d.sessions = [];
    if (!d.timer) d.timer = def.timer;
    if (d.active === undefined) d.active = null;
    return d;
  }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return fixup(JSON.parse(raw));
    } catch (e) { /* uszkodzone dane: start od zera */ }
    return defaultDb();
  }
  let db = load();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch (e) { toast('Nie udało się zapisać danych w telefonie!'); }
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  const planById = (id) => db.plans.find((p) => p.id === id);
  const sessById = (id) => db.sessions.find((s) => s.id === id);
  const volume = (sets) => sets.reduce((a, s) => a + (+s.weight || 0) * (+s.reps || 0), 0);

  function lastOccurrence(name, beforeIdx) {
    const n = norm(name);
    const from = beforeIdx == null ? db.sessions.length - 1 : beforeIdx - 1;
    for (let i = from; i >= 0; i--) {
      const s = db.sessions[i];
      const ex = s.exercises.find((e) => norm(e.name) === n && e.sets.length);
      if (ex) return { session: s, ex, idx: i };
    }
    return null;
  }
  function allExerciseNames() {
    const set = new Map();
    db.plans.forEach((p) => p.exercises.forEach((e) => { if (norm(e.name)) set.set(norm(e.name), e.name.trim()); }));
    db.sessions.forEach((s) => s.exercises.forEach((e) => { if (norm(e.name)) set.set(norm(e.name), e.name.trim()); }));
    return Array.from(set.values()).sort((a, b) => a.localeCompare(b, 'pl'));
  }

  // ================= dźwięk =================
  let actx = null;
  function audioUnlock() {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { /* brak dźwięku */ }
  }
  document.addEventListener('pointerdown', audioUnlock, true);
  function beep(times) {
    const vol = +db.settings.volume || 0;
    if (!vol || !actx) return;
    if (actx.state === 'suspended') actx.resume();
    const t0 = actx.currentTime + 0.03;
    for (let i = 0; i < times; i++) {
      const t = t0 + i * 0.17;
      const osc = actx.createOscillator();
      const g = actx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.012);
      g.gain.linearRampToValueAtTime(0, t + 0.09);
      osc.connect(g);
      g.connect(actx.destination);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  }

  // ================= ekran nie gaśnie =================
  let wakeLock = null, wakePending = false;
  async function setWake(on) {
    if (!('wakeLock' in navigator)) return;
    if (on) {
      if (wakeLock || wakePending || document.visibilityState !== 'visible') return;
      wakePending = true;
      try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      } catch (e) { wakeLock = null; }
      wakePending = false;
    } else if (wakeLock) {
      const w = wakeLock;
      wakeLock = null;
      try { await w.release(); } catch (e) { /* już zwolniona */ }
    }
  }
  function updateWake() {
    const a = db.active;
    const want = (a && a.pausedAt == null) || !!db.timer.endAt;
    setWake(want);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { updateWake(); tick(); }
  });

  // ================= okna i komunikaty =================
  let toastT = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => { el.hidden = true; }, 2600);
  }
  function modal(html, buttons) {
    return new Promise((resolve) => {
      const ov = document.createElement('div');
      ov.className = 'modal';
      ov.innerHTML = `<div class="modal-box"><div class="modal-body">${html}</div><div class="modal-btns">${
        buttons.map((b, i) => `<button type="button" data-i="${i}" class="btn ${b.cls || ''}">${esc(b.label)}</button>`).join('')
      }</div></div>`;
      ov.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-i]');
        if (b) { ov.remove(); resolve(buttons[+b.dataset.i].value); }
        else if (e.target === ov) { ov.remove(); resolve(null); }
      });
      document.body.appendChild(ov);
    });
  }

  // ================= trening: stan =================
  // Zegar treningu (ms od startu) z pominięciem pauz.
  function wc(a) {
    a = a || db.active;
    return (a.pausedAt != null ? a.pausedAt : Date.now()) - a.startedWall - a.pausedTotal;
  }
  function prefillFor(a, idx) {
    const ex = a.exercises[idx];
    const src = ex.sets.length ? ex.sets[ex.sets.length - 1] : ex.init;
    return { weight: src.weight, reps: src.reps };
  }
  function doneRec(a) {
    return a.doneRef ? a.exercises[a.doneRef.ex].sets[a.doneRef.set] : null;
  }
  function nextIncomplete(a, from) {
    const n = a.exercises.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + k) % n;
      const ex = a.exercises[i];
      if (!ex.skipped && ex.sets.length < ex.plannedSets) return i;
    }
    return -1;
  }

  async function startWorkout(plan) {
    if (db.active) {
      const go = await modal('<h3>Masz już trening w toku</h3><p class="mut">Najpierw go dokończ albo zakończ.</p>', [
        { label: 'Przejdź do treningu', cls: 'primary', value: true }, { label: 'Anuluj', value: false },
      ]);
      if (go) location.hash = '#/w-toku';
      return;
    }
    const exs = plan.exercises.filter((e) => norm(e.name));
    if (!exs.length) { toast('Dodaj najpierw ćwiczenie z nazwą.'); return; }
    audioUnlock();
    const exercises = exs.map((e) => {
      const last = lastOccurrence(e.name);
      return {
        planExId: e.id,
        name: e.name.trim(),
        tempo: (e.tempo || '').trim(),
        rest: Math.max(0, +e.rest || 0),
        plannedSets: Math.max(1, Math.round(+e.sets || 1)),
        init: { weight: +e.weight || 0, reps: +e.reps || 0 },
        lastInfo: last ? `ostatnio ${dfShort.format(last.session.startedWall)}: ${last.ex.sets.length} × ${fmtNum(last.ex.sets[0].weight)} kg × ${last.ex.sets[0].reps}` : '',
        sets: [],
        skipped: false,
      };
    });
    db.active = {
      id: uid(), planId: plan.id, planName: plan.name, startedWall: Date.now(),
      pausedTotal: 0, pausedAt: null, phase: 'ready', exIdx: 0, exercises,
      cur: Object.assign({}, exercises[0].init), nextEdited: false,
      setStart: null, restStart: null, restEnd: null, beeped10: false, doneRef: null,
    };
    save();
    location.hash = '#/w-toku';
  }

  function startSet(at) {
    const a = db.active;
    if (!a || a.pausedAt != null) return;
    if (at == null) at = wc(a);
    const d = doneRec(a);
    if (d && d.rest == null) d.rest = Math.max(0, at - d.end);
    a.phase = 'set';
    a.setStart = at;
    a.restStart = a.restEnd = null;
    a.nextEdited = false;
    save();
  }

  function finishSet() {
    const a = db.active;
    if (!a || a.phase !== 'set' || a.pausedAt != null) return;
    const end = wc(a);
    const ex = a.exercises[a.exIdx];
    ex.skipped = false;
    ex.sets.push({ weight: a.cur.weight, reps: a.cur.reps, start: a.setStart, end, rest: null });
    a.doneRef = { ex: a.exIdx, set: ex.sets.length - 1 };
    a.nextEdited = false;
    a.setStart = null;
    if (ex.sets.length >= ex.plannedSets) {
      const n = nextIncomplete(a, a.exIdx);
      if (n < 0) { a.phase = 'final'; save(); return; }
      a.exIdx = n;
      a.cur = prefillFor(a, n);
    }
    a.phase = 'rest';
    a.restStart = end;
    a.restEnd = end + ex.rest * 1000;
    a.beeped10 = false;
    save();
  }

  function workoutTick() {
    const a = db.active;
    if (!a || a.pausedAt != null || a.phase !== 'rest') return;
    const now = wc(a);
    const rem = a.restEnd - now;
    if (!a.beeped10 && rem <= 10000) {
      a.beeped10 = true;
      // Ciche piknięcie 10 s przed końcem (nie przy bardzo krótkich przerwach i nie po fakcie).
      if (a.restEnd - a.restStart > 12000 && rem > 8500) beep(1);
      save();
    }
    if (rem <= 0) {
      if (rem > -2500) beep(2); // koniec przerwy: dwa szybkie ciche piknięcia
      startSet(a.restEnd); // seria startuje sama, dokładnie z końcem przerwy
    }
  }

  function advanceIfDone(a) {
    const ex = a.exercises[a.exIdx];
    if (a.phase === 'set' || ex.sets.length < ex.plannedSets) return;
    const n = nextIncomplete(a, a.exIdx);
    if (n < 0) { if (a.phase === 'ready' || a.phase === 'rest') a.phase = 'final'; return; }
    a.exIdx = n;
    a.cur = prefillFor(a, n);
    a.nextEdited = false;
  }

  function adjustSets(delta) {
    const a = db.active;
    const ex = a.exercises[a.exIdx];
    const min = a.phase === 'set' ? ex.sets.length + 1 : Math.max(1, ex.sets.length);
    ex.plannedSets = Math.max(min, ex.plannedSets + delta);
    if (a.phase === 'final' && ex.sets.length < ex.plannedSets) {
      a.cur = prefillFor(a, a.exIdx);
      a.phase = 'ready';
    } else {
      advanceIfDone(a);
    }
    save();
  }

  function gotoEx(delta) {
    const a = db.active;
    if (a.phase === 'set') return;
    const idx = Math.min(a.exercises.length - 1, Math.max(0, a.exIdx + delta));
    if (idx === a.exIdx) return;
    a.exIdx = idx;
    a.cur = prefillFor(a, idx);
    a.nextEdited = false;
    if (a.phase === 'final') a.phase = 'ready';
    save();
  }

  function skipExercise() {
    const a = db.active;
    if (a.phase === 'set' || a.phase === 'final') return;
    a.exercises[a.exIdx].skipped = true;
    const n = nextIncomplete(a, a.exIdx);
    if (n < 0) a.phase = 'final';
    else { a.exIdx = n; a.cur = prefillFor(a, n); a.nextEdited = false; }
    save();
  }

  function adjustRest(deltaMs) {
    const a = db.active;
    if (a.phase !== 'rest') return;
    const now = wc(a);
    a.restEnd = Math.max(now + 1000, a.restEnd + deltaMs);
    if (a.restEnd - now > 10500) a.beeped10 = false;
    save();
  }

  function pauseWorkout() {
    const a = db.active;
    if (a.pausedAt != null) return;
    a.pausedAt = Date.now();
    save();
    updateWake();
  }
  function resumeWorkout() {
    const a = db.active;
    if (a.pausedAt == null) return;
    a.pausedTotal += Date.now() - a.pausedAt;
    a.pausedAt = null;
    save();
    updateWake();
  }

  function finishWorkout(keep) {
    const a = db.active;
    if (!a) return;
    if (a.pausedAt != null) resumeWorkout();
    if (a.phase === 'set') finishSet();
    const totalSets = a.exercises.reduce((n, e) => n + e.sets.length, 0);
    let id = null;
    if (keep && totalSets) {
      const sess = {
        id: a.id, planId: a.planId, planName: a.planName,
        startedWall: a.startedWall, endedWall: Date.now(),
        durationMs: wc(a), pausedMs: a.pausedTotal,
        exercises: a.exercises.map((e) => ({
          name: e.name, tempo: e.tempo, rest: e.rest, plannedSets: e.plannedSets,
          skipped: !e.sets.length,
          sets: e.sets.map((s) => ({ weight: s.weight, reps: s.reps, start: s.start, end: s.end, rest: s.rest })),
        })),
      };
      db.sessions.push(sess);
      id = sess.id;
      // Następnym razem plan podpowie to, co zrobiłem dziś (pierwsza seria każdego ćwiczenia).
      const plan = planById(a.planId);
      if (plan) {
        a.exercises.forEach((e) => {
          if (!e.sets.length) return;
          const pe = plan.exercises.find((x) => x.id === e.planExId) || plan.exercises.find((x) => norm(x.name) === norm(e.name));
          if (pe) { pe.weight = e.sets[0].weight; pe.reps = e.sets[0].reps; }
        });
      }
    } else if (keep) {
      toast('Nie zrobiono żadnej serii – nic nie zapisano.');
    }
    db.active = null;
    save();
    updateWake();
    location.hash = id ? '#/sesja/' + id : '#/trening';
  }

  async function askFinish() {
    const a = db.active;
    const v = await modal('<h3>Zakończyć trening?</h3><p class="mut">Zapisane zostaną zrobione serie i wszystkie czasy.</p>', [
      { label: 'Zakończ i zapisz', cls: 'primary', value: 'save' },
      { label: 'Odrzuć ten trening (bez zapisu)', cls: 'danger', value: 'drop' },
      { label: 'Wróć do treningu', value: null },
    ]);
    if (!db.active || db.active !== a) return;
    if (v === 'save') finishWorkout(true);
    else if (v === 'drop') {
      const sure = await modal('<h3>Na pewno odrzucić?</h3><p class="mut">Dzisiejsze serie przepadną.</p>', [
        { label: 'Tak, odrzuć', cls: 'danger', value: true }, { label: 'Nie', value: false },
      ]);
      if (sure) finishWorkout(false);
    }
  }

  // ================= minutnik =================
  function timerRemaining() {
    const t = db.timer;
    if (t.endAt) return t.endAt - Date.now();
    if (t.remainingMs != null) return t.remainingMs;
    return t.durationMs;
  }
  function timerTick() {
    const t = db.timer;
    if (!t.endAt) return;
    const rem = t.endAt - Date.now();
    if (rem <= 0) {
      if (rem > -2500) beep(2);
      t.endAt = null;
      t.remainingMs = 0;
      t.finished = true;
      save();
      updateWake();
    }
  }
  function timerStart() {
    const t = db.timer;
    audioUnlock();
    const left = t.remainingMs > 0 ? t.remainingMs : t.durationMs;
    if (left <= 0) return;
    t.endAt = Date.now() + left;
    t.remainingMs = null;
    t.finished = false;
    save();
    updateWake();
  }
  function timerPause() {
    const t = db.timer;
    if (!t.endAt) return;
    t.remainingMs = Math.max(0, t.endAt - Date.now());
    t.endAt = null;
    save();
    updateWake();
  }
  function timerReset() {
    const t = db.timer;
    t.endAt = null;
    t.remainingMs = null;
    t.finished = false;
    save();
    updateWake();
  }
  function timerSet(ms) {
    const t = db.timer;
    t.durationMs = Math.max(0, Math.min(ms, 24 * 3600e3));
    t.endAt = null;
    t.remainingMs = null;
    t.finished = false;
    save();
  }

  // ================= nawigacja =================
  const ROUTES = { '': 'home', trening: 'plans', plan: 'plan', 'w-toku': 'workout', historia: 'history', sesja: 'session', cwiczenie: 'exercise', stopery: 'timer', ustawienia: 'settings' };
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('/');
    return { name: ROUTES[parts[0]] || 'home', arg: decodeURIComponent(parts.slice(1).join('/')) };
  }
  const app = $('#app');
  let ui = null; // odnośniki do elementów aktualnego ekranu (trening / minutnik)

  function render() {
    const r = route();
    ui = null;
    app.oninput = app.onchange = app.onclick = null;
    if (r.name === 'workout' && !db.active) { location.replace('#/trening'); return; }
    const screens = { home: renderHome, plans: renderPlans, plan: renderPlan, workout: renderWorkout, history: renderHistory, session: renderSession, exercise: renderExercise, timer: renderTimer, settings: renderSettings };
    screens[r.name](r.arg);
    window.scrollTo(0, 0);
    tick();
  }
  window.addEventListener('hashchange', render);

  function banner() {
    if (!db.active) return '';
    return `<a class="banner" id="banner" href="#/w-toku">Trening w toku · <span id="bannerTime"></span> · wróć ›</a>`;
  }
  function updateBanner() {
    const el = $('#bannerTime');
    if (!el || !db.active) return;
    const a = db.active;
    el.textContent = fmtDur(wc(a)) + (a.pausedAt != null ? ' (pauza)' : '');
    $('#banner').classList.toggle('paused', a.pausedAt != null);
  }
  function header(title, back, extra) {
    return `<header class="top">${back ? `<a class="iconbtn" href="${back}" aria-label="Wstecz">‹</a>` : ''}<h1>${title}</h1>${extra || ''}</header>`;
  }

  // ================= ekran: start =================
  function renderHome() {
    app.innerHTML = `
      ${header('Trening', '', '<a class="iconbtn" href="#/ustawienia" aria-label="Ustawienia">⚙</a>')}
      ${banner()}
      <a class="tile" href="#/trening"><b>Trening</b><span class="mut">Plany, rozpoczęcie treningu, pomiar serii i przerw</span></a>
      <a class="tile" href="#/stopery"><b>Stopery</b><span class="mut">Minutnik</span></a>
      <a class="tile slim" href="#/historia"><b>Historia i wyniki ›</b></a>`;
  }

  // ================= ekran: lista planów =================
  function renderPlans() {
    app.innerHTML = `
      ${header('Trening', '#/')}
      ${banner()}
      <div class="stack">
        ${db.plans.map((p) => {
          const names = p.exercises.filter((e) => norm(e.name)).map((e) => esc(e.name)).join(' · ') || 'brak ćwiczeń';
          return `<div class="card plan-card">
            <h2>${esc(p.name || 'Bez nazwy')}</h2>
            <div class="names">${names}</div>
            <div class="row">
              <a class="btn" href="#/plan/${p.id}">Edytuj</a>
              <button type="button" class="btn primary" data-act="start-plan" data-id="${p.id}">Rozpocznij ▶</button>
            </div></div>`;
        }).join('')}
        <button type="button" class="btn block" data-act="new-plan">+ Nowy plan</button>
        <a class="btn block ghost" href="#/historia">Historia i wyniki ›</a>
      </div>`;
  }

  // ================= ekran: edytor planu =================
  function renderPlan(id) {
    const p = planById(id);
    if (!p) { location.replace('#/trening'); return; }
    const names = allExerciseNames();
    app.innerHTML = `
      ${header('<input class="planname" data-pf="name" value="' + esc(p.name) + '" aria-label="Nazwa planu">', '#/trening')}
      ${banner()}
      <datalist id="exnames">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
      <div class="stack">
        ${p.exercises.map((e, i) => {
          const last = norm(e.name) ? lastOccurrence(e.name) : null;
          return `<div class="card exc" data-id="${e.id}">
            <div class="exc-head"><span class="exc-no">${i + 1}</span>
              <input data-f="name" list="exnames" value="${esc(e.name)}" placeholder="Nazwa ćwiczenia" autocomplete="off"></div>
            <div class="grid4">
              <label class="f"><span>serie</span><input data-f="sets" inputmode="numeric" value="${e.sets}"></label>
              <label class="f"><span>powt.</span><input data-f="reps" inputmode="numeric" value="${e.reps}"></label>
              <label class="f"><span>kg</span><input data-f="weight" inputmode="decimal" value="${fmtNum(e.weight)}"></label>
              <label class="f"><span>tempo</span><input data-f="tempo" value="${esc(e.tempo)}" placeholder="3.1"></label>
            </div>
            <div class="grid2">
              <label class="f"><span>przerwa po serii</span><select data-f="rest">${
                restOptions.map((s) => `<option value="${s}"${s === +e.rest ? ' selected' : ''}>${s ? fmtDur(s * 1000) : 'bez przerwy'}</option>`).join('')
              }</select></label>
            </div>
            ${last ? `<div class="exc-last">Ostatnio (${dfShort.format(last.session.startedWall)}): ${last.ex.sets.map((s) => fmtNum(s.weight) + '×' + s.reps).join(', ')}</div>` : ''}
            <div class="exc-tools">
              <button type="button" class="btn" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="W górę">↑</button>
              <button type="button" class="btn" data-act="down" ${i === p.exercises.length - 1 ? 'disabled' : ''} aria-label="W dół">↓</button>
              <button type="button" class="btn" data-act="copy">Kopiuj</button>
              <button type="button" class="btn danger" data-act="del-ex">Usuń</button>
            </div>
          </div>`;
        }).join('')}
        <button type="button" class="btn block" data-act="add-ex">+ Dodaj ćwiczenie</button>
        <button type="button" class="btn primary big block" data-act="start">Rozpocznij trening ▶</button>
        <p class="mut small">Kilogramy i powtórzenia to podpowiedź na pierwszą serię. Po każdym treningu wpisują się tu same wartości z ostatniego razu.</p>
        <button type="button" class="btn ghost danger block" data-act="del-plan">Usuń ten plan</button>
      </div>`;

    app.oninput = app.onchange = (ev) => {
      const t = ev.target;
      if (t.dataset.pf === 'name') { p.name = t.value; save(); return; }
      const f = t.dataset.f;
      if (!f) return;
      const e = p.exercises.find((x) => x.id === t.closest('.exc').dataset.id);
      if (!e) return;
      if (f === 'name' || f === 'tempo') e[f] = t.value;
      else {
        const v = num(t.value);
        if (isNaN(v)) return;
        if (f === 'sets') e.sets = Math.max(1, Math.round(v));
        else if (f === 'reps') e.reps = Math.max(0, Math.round(v));
        else if (f === 'weight') e.weight = Math.max(0, v);
        else if (f === 'rest') e.rest = Math.max(0, Math.round(v));
      }
      save();
    };
    app.onclick = async (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      const card = b.closest('.exc');
      const i = card ? p.exercises.findIndex((x) => x.id === card.dataset.id) : -1;
      if (act === 'add-ex') { p.exercises.push(newEx('')); save(); renderPlan(id); scrollToEnd(); return; }
      if (act === 'start') { startWorkout(p); return; }
      if (act === 'up' && i > 0) { p.exercises.splice(i - 1, 0, p.exercises.splice(i, 1)[0]); }
      else if (act === 'down' && i < p.exercises.length - 1) { p.exercises.splice(i + 1, 0, p.exercises.splice(i, 1)[0]); }
      else if (act === 'copy') { p.exercises.splice(i + 1, 0, Object.assign({}, p.exercises[i], { id: uid() })); }
      else if (act === 'del-ex') {
        const ok = await modal(`<h3>Usunąć ćwiczenie?</h3><p class="mut">${esc(p.exercises[i].name || 'bez nazwy')}</p>`, [
          { label: 'Usuń', cls: 'danger', value: true }, { label: 'Anuluj', value: false },
        ]);
        if (!ok) return;
        p.exercises.splice(i, 1);
      } else if (act === 'del-plan') {
        const ok = await modal(`<h3>Usunąć plan „${esc(p.name)}”?</h3><p class="mut">Historia treningów zostaje.</p>`, [
          { label: 'Usuń plan', cls: 'danger', value: true }, { label: 'Anuluj', value: false },
        ]);
        if (!ok) return;
        db.plans = db.plans.filter((x) => x !== p);
        save();
        location.hash = '#/trening';
        return;
      } else return;
      save();
      const y = window.scrollY;
      renderPlan(id);
      window.scrollTo(0, y);
    };
  }
  function scrollToEnd() { setTimeout(() => window.scrollTo(0, document.body.scrollHeight), 0); }

  // ================= ekran: trening w toku =================
  function renderWorkout() {
    app.oninput = app.onchange = app.onclick = null;
    app.innerHTML = `
      <div class="wk">
        <div class="wk-top">
          <a class="iconbtn" href="#/" aria-label="Menu">‹</a>
          <div class="grow"><div class="wk-plan" id="wPlan"></div><div class="wk-total num" id="wTotal"></div></div>
          <button type="button" class="btn" id="wPause">⏸ Pauza</button>
        </div>
        <div class="wk-ex">
          <button type="button" class="iconbtn" id="wPrev" aria-label="Poprzednie ćwiczenie">‹</button>
          <div class="grow"><div class="wk-exname" id="wExName"></div><div class="wk-meta" id="wExMeta"></div></div>
          <button type="button" class="iconbtn" id="wNext" aria-label="Następne ćwiczenie">›</button>
        </div>
        <div class="wk-sets">
          <button type="button" class="iconbtn" id="wSetMinus" aria-label="Mniej serii">−</button>
          <div><div class="lbl">zrobione serie</div><div class="val num" id="wSets"></div></div>
          <button type="button" class="iconbtn" id="wSetPlus" aria-label="Więcej serii">+</button>
        </div>
        <div class="clock" id="wClock"><div class="phase" id="wPhase"></div><div class="time" id="wTime"></div><div class="sub" id="wSub"></div></div>
        <div class="restadj" id="wRestAdj">
          <button type="button" class="btn" data-rest="-15000">−15 s</button>
          <button type="button" class="btn" data-rest="15000">+15 s</button>
          <button type="button" class="btn" data-rest="30000">+30 s</button>
        </div>
        ${valsBox('A')}
        ${valsBox('B')}
        <button type="button" class="btn primary big block" id="wMain"></button>
        <div class="wk-foot">
          <button type="button" class="btn" id="wSkip">Pomiń ćwiczenie</button>
          <button type="button" class="btn danger" id="wEnd">Zakończ trening</button>
        </div>
      </div>
      <div class="overlay" id="wOverlay" hidden>
        <div class="big-t">PAUZA</div>
        <div class="mut">Trening zatrzymany od <span class="num" id="wPausedFor"></span><br>Czas pauzy nie wlicza się do pomiarów.</div>
        <button type="button" class="btn primary big" id="wResume">▶ Wznów</button>
        <button type="button" class="btn ghost danger" id="wEnd2">Zakończ trening</button>
      </div>`;

    ui = { kind: 'workout' };
    ['wPlan', 'wTotal', 'wPause', 'wPrev', 'wNext', 'wExName', 'wExMeta', 'wSetMinus', 'wSetPlus', 'wSets', 'wClock', 'wPhase', 'wTime', 'wSub', 'wRestAdj', 'wMain', 'wSkip', 'wEnd', 'wOverlay', 'wPausedFor', 'wResume', 'wEnd2', 'vA', 'vB', 'lA', 'lB']
      .forEach((k) => { ui[k] = document.getElementById(k); });
    ui.inA = { weight: $('#inA-weight'), reps: $('#inA-reps') };
    ui.inB = { weight: $('#inB-weight'), reps: $('#inB-reps') };

    const act = (fn) => () => { if (!db.active) return; fn(); updateWorkout(); };
    ui.wPause.onclick = act(pauseWorkout);
    ui.wResume.onclick = act(resumeWorkout);
    ui.wPrev.onclick = act(() => gotoEx(-1));
    ui.wNext.onclick = act(() => gotoEx(1));
    ui.wSetMinus.onclick = act(() => adjustSets(-1));
    ui.wSetPlus.onclick = act(() => adjustSets(1));
    ui.wSkip.onclick = act(skipExercise);
    ui.wEnd.onclick = ui.wEnd2.onclick = () => askFinish();
    ui.wRestAdj.onclick = (ev) => { const b = ev.target.closest('[data-rest]'); if (b) act(() => adjustRest(+b.dataset.rest))(); };
    ui.wMain.onclick = act(() => {
      const a = db.active;
      audioUnlock();
      if (a.phase === 'set') finishSet();
      else if (a.phase === 'ready' || a.phase === 'rest') startSet();
      else if (a.phase === 'final') finishWorkout(true);
    });

    // Pola kg/powtórzeń: dotknięcie w trakcie serii = koniec serii.
    const target = (box) => {
      const a = db.active;
      if (box === 'B') return a.cur;
      return a.phase === 'rest' || a.phase === 'final' ? doneRec(a) : a.cur;
    };
    const endSetIfRunning = (box) => {
      if (box === 'A' && db.active && db.active.phase === 'set') { finishSet(); updateWorkout(); }
    };
    const setVal = (box, f, v) => {
      const a = db.active;
      const t = target(box);
      if (!t) return;
      t[f] = f === 'reps' ? Math.max(0, Math.round(v)) : Math.max(0, Math.round(v * 100) / 100);
      if (box === 'B') a.nextEdited = true;
      else if (a.phase === 'rest' && a.doneRef && a.doneRef.ex === a.exIdx && !a.nextEdited) a.cur[f] = t[f];
      save();
    };
    ['A', 'B'].forEach((box) => {
      const ins = box === 'A' ? ui.inA : ui.inB;
      Object.keys(ins).forEach((f) => {
        const el = ins[f];
        el.addEventListener('focus', () => { endSetIfRunning(box); setTimeout(() => el.select(), 0); });
        el.addEventListener('input', () => {
          if (!db.active) return;
          endSetIfRunning(box);
          const v = num(el.value);
          if (!isNaN(v)) { setVal(box, f, v); updateWorkout(); }
        });
        el.addEventListener('blur', () => updateWorkout());
      });
      document.getElementById('v' + box).addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-step]');
        if (!b || !db.active) return;
        endSetIfRunning(box);
        const f = b.dataset.f;
        const t = target(box);
        if (!t) return;
        const step = f === 'reps' ? 1 : +db.settings.kgStep || 2.5;
        setVal(box, f, (+t[f] || 0) + step * +b.dataset.step);
        updateWorkout();
      });
    });
    updateWorkout();
  }

  function valsBox(box) {
    const stp = (f, label, mode) => `<div><div class="stepper">
        <button type="button" data-step="-1" data-f="${f}" aria-label="mniej">−</button>
        <input id="in${box}-${f}" inputmode="${mode}" autocomplete="off">
        <button type="button" data-step="1" data-f="${f}" aria-label="więcej">+</button>
      </div><span class="vunit">${label}</span></div>`;
    return `<div class="vals${box === 'B' ? ' next' : ''}" id="v${box}"><div class="lbl" id="l${box}"></div>
      <div class="vrow">${stp('weight', 'kg', 'decimal')}${stp('reps', 'powtórzenia', 'numeric')}</div></div>`;
  }

  function updateWorkout() {
    if (!ui || ui.kind !== 'workout') return;
    const a = db.active;
    if (!a) return;
    const ex = a.exercises[a.exIdx];
    const now = wc(a);
    const paused = a.pausedAt != null;
    const n = a.exercises.length;

    ui.wPlan.textContent = a.planName;
    ui.wTotal.textContent = 'czas treningu ' + fmtDur(now);
    ui.wOverlay.hidden = !paused;
    if (paused) ui.wPausedFor.textContent = fmtDur(Date.now() - a.pausedAt);

    ui.wExName.textContent = ex.name;
    ui.wExMeta.innerHTML = `Ćwiczenie ${a.exIdx + 1}/${n}${ex.tempo ? ` <span class="wk-tempo">tempo ${esc(ex.tempo)}</span>` : ''}${ex.lastInfo ? `<br>${esc(ex.lastInfo)}` : ''}`;
    ui.wPrev.disabled = a.phase === 'set' || a.exIdx === 0;
    ui.wNext.disabled = a.phase === 'set' || a.exIdx === n - 1;
    ui.wSets.textContent = `${ex.sets.length} / ${ex.plannedSets}`;

    const clock = ui.wClock;
    clock.className = 'clock';
    ui.wRestAdj.hidden = a.phase !== 'rest';
    ui.vB.hidden = a.phase !== 'rest';
    ui.wSkip.hidden = a.phase === 'set' || a.phase === 'final';
    ui.wEnd.hidden = a.phase === 'final';
    const d = doneRec(a);
    const dEx = a.doneRef ? a.exercises[a.doneRef.ex] : null;

    if (a.phase === 'ready') {
      ui.wPhase.textContent = 'GOTOWY';
      ui.wTime.textContent = '0:00';
      ui.wSub.textContent = 'Naciśnij „Zacznij serię”, gdy ruszasz';
      ui.wMain.textContent = 'ZACZNIJ SERIĘ';
      ui.wMain.className = 'btn primary big block';
      ui.lA.innerHTML = `<b>Seria ${ex.sets.length + 1}</b> – ustaw kg i powtórzenia`;
    } else if (a.phase === 'set') {
      clock.classList.add('set');
      ui.wPhase.textContent = 'SERIA ' + (ex.sets.length + 1);
      ui.wTime.textContent = fmtDur(now - a.setStart);
      ui.wSub.textContent = 'potem przerwa ' + fmtDur(ex.rest * 1000);
      ui.wMain.textContent = 'ZROBIONE';
      ui.wMain.className = 'btn primary big block';
      ui.lA.innerHTML = `<b>Seria ${ex.sets.length + 1} – w trakcie</b> · dotknięcie pola kończy serię`;
    } else if (a.phase === 'rest') {
      const rem = a.restEnd - now;
      clock.classList.add('rest');
      if (rem <= 10000) clock.classList.add('soon');
      ui.wPhase.textContent = 'PRZERWA';
      ui.wTime.textContent = fmtDur(Math.max(0, rem), true);
      ui.wSub.textContent = `trwa ${fmtDur(now - a.restStart)} · seria ruszy sama`;
      ui.wMain.textContent = 'ZACZNIJ SERIĘ TERAZ';
      ui.wMain.className = 'btn rest big block';
      const sameEx = a.doneRef && a.doneRef.ex === a.exIdx;
      ui.lA.innerHTML = `<b>${sameEx ? '' : esc(dEx.name) + ' – '}seria ${a.doneRef.set + 1} zrobiona</b> · popraw, jeśli było inaczej`;
      ui.lB.innerHTML = `<b>Następna: ${sameEx ? '' : esc(ex.name) + ' – '}seria ${ex.sets.length + 1}</b>`;
    } else if (a.phase === 'final') {
      ui.wPhase.textContent = 'WSZYSTKO ZROBIONE';
      ui.wTime.textContent = fmtDur(now);
      ui.wSub.textContent = 'chcesz jeszcze serię? dodaj ją przyciskiem +';
      ui.wMain.textContent = 'ZAKOŃCZ I ZAPISZ';
      ui.wMain.className = 'btn primary big block';
      ui.lA.innerHTML = d ? `<b>${esc(dEx.name)} – seria ${a.doneRef.set + 1} zrobiona</b> · popraw, jeśli było inaczej` : '';
    }

    const tA = a.phase === 'rest' || a.phase === 'final' ? d : a.cur;
    ui.vA.hidden = !tA;
    if (tA) fillInputs(ui.inA, tA);
    if (a.phase === 'rest') fillInputs(ui.inB, a.cur);
  }
  function fillInputs(ins, t) {
    if (document.activeElement !== ins.weight) ins.weight.value = fmtNum(t.weight);
    if (document.activeElement !== ins.reps) ins.reps.value = t.reps == null ? '' : String(t.reps);
  }

  // ================= ekran: historia =================
  function sessStats(s) {
    const sets = s.exercises.reduce((n, e) => n + e.sets.length, 0);
    const vol = s.exercises.reduce((n, e) => n + volume(e.sets), 0);
    return { sets, vol };
  }
  function exStats(e) {
    const sets = e.sets;
    if (!sets.length) return null;
    const time = sets[sets.length - 1].end - sets[0].start;
    const setAvg = sets.reduce((n, s) => n + (s.end - s.start), 0) / sets.length;
    const rests = sets.slice(0, -1).map((s) => s.rest).filter((r) => r != null);
    const restAvg = rests.length ? rests.reduce((a, b) => a + b, 0) / rests.length : null;
    const maxKg = Math.max.apply(null, sets.map((s) => +s.weight || 0));
    return { time, setAvg, restAvg, maxKg, vol: volume(sets), reps: sets.reduce((n, s) => n + (+s.reps || 0), 0) };
  }

  function renderHistory() {
    app.oninput = app.onchange = app.onclick = null;
    const list = db.sessions.slice().reverse();
    app.innerHTML = `
      ${header('Historia i wyniki', '#/trening')}
      ${banner()}
      ${list.length ? '' : '<p class="mut">Nie ma jeszcze zapisanych treningów. Pojawią się tu po pierwszym zakończonym treningu.</p>'}
      <div class="stack">${list.map((s) => {
        const st = sessStats(s);
        return `<a class="card sess" href="#/sesja/${s.id}">
          <div class="d">${esc(s.planName)} <span class="mut small">· ${dfLong.format(s.startedWall)}</span></div>
          <div class="small mut num">czas ${fmtDur(s.durationMs)} · ${st.sets} serii · ${fmtNum(st.vol)} kg objętości</div>
          <div class="small mut">${s.exercises.filter((e) => e.sets.length).map((e) => esc(e.name)).join(' · ')}</div>
        </a>`;
      }).join('')}</div>`;
  }

  function cmpSpan(diff, goodWhenUp, text) {
    if (diff == null || isNaN(diff) || Math.abs(diff) < 0.001) return `<span>${text}</span>`;
    const good = goodWhenUp ? diff > 0 : diff < 0;
    return `<span class="${good ? 'up' : 'down'}">${text}</span>`;
  }

  function renderSession(id) {
    app.oninput = app.onchange = null;
    const idx = db.sessions.findIndex((s) => s.id === id);
    const s = db.sessions[idx];
    if (!s) { location.replace('#/historia'); return; }
    const st = sessStats(s);
    app.innerHTML = `
      ${header(esc(s.planName), '#/historia')}
      ${banner()}
      <p class="mut">${dfLong.format(s.startedWall)}</p>
      <div class="kv">
        <div><b class="num">${fmtDur(s.durationMs)}</b><span>czas treningu (bez pauz)</span></div>
        <div><b class="num">${fmtDur(s.pausedMs)}</b><span>pauzy</span></div>
        <div><b class="num">${st.sets}</b><span>serii</span></div>
        <div><b class="num">${fmtNum(st.vol)}</b><span>kg objętości</span></div>
      </div>
      ${s.exercises.map((e) => {
        if (!e.sets.length) return `<div class="card exr" style="margin-top:10px"><h3>${esc(e.name)}</h3><div class="stats">pominięte</div></div>`;
        const x = exStats(e);
        const prev = lastOccurrence(e.name, idx);
        let cmp = '';
        if (prev) {
          const p = exStats(prev.ex);
          cmp = `<div class="cmp">vs ${dfShort.format(prev.session.startedWall)}: ` + [
            cmpSpan(x.maxKg - p.maxKg, true, 'maks. ' + fmtDiffNum(x.maxKg - p.maxKg, ' kg')),
            cmpSpan(x.vol - p.vol, true, 'objętość ' + fmtDiffNum(x.vol - p.vol, ' kg')),
            `<span>czas ćwiczenia ${fmtDiffDur(x.time - p.time)}</span>`,
            x.restAvg != null && p.restAvg != null ? `<span>śr. przerwa ${fmtDiffDur(x.restAvg - p.restAvg)}</span>` : '',
          ].filter(Boolean).join(' · ') + '</div>';
        }
        return `<div class="card exr" style="margin-top:10px">
          <h3><a href="#/cwiczenie/${encodeURIComponent(e.name)}">${esc(e.name)}</a>${e.tempo ? ` <span class="wk-tempo">tempo ${esc(e.tempo)}</span>` : ''}</h3>
          <div class="stats num">czas ćwiczenia ${fmtDur(x.time)} · śr. seria ${fmtDur(x.setAvg)} · śr. przerwa ${fmtDur(x.restAvg)}</div>
          ${cmp}
          <table class="t"><thead><tr><th>seria</th><th>kg</th><th>powt.</th><th>czas serii</th><th>przerwa po</th></tr></thead><tbody>
          ${e.sets.map((r, i) => `<tr><td>${i + 1}</td><td>${fmtNum(r.weight)}</td><td>${r.reps}</td><td>${fmtDur(r.end - r.start)}</td><td>${r.rest == null ? '–' : fmtDur(r.rest)}${i === e.sets.length - 1 && r.rest != null ? '*' : ''}</td></tr>`).join('')}
          </tbody></table>
        </div>`;
      }).join('')}
      <p class="mut small">* przerwa po ostatniej serii = przejście do następnego ćwiczenia.</p>
      <button type="button" class="btn ghost danger block" data-act="del-sess">Usuń ten trening z historii</button>`;
    app.onclick = async (ev) => {
      if (!ev.target.closest('[data-act="del-sess"]')) return;
      const ok = await modal('<h3>Usunąć ten trening z historii?</h3>', [
        { label: 'Usuń', cls: 'danger', value: true }, { label: 'Anuluj', value: false },
      ]);
      if (!ok) return;
      db.sessions = db.sessions.filter((x) => x.id !== id);
      save();
      location.hash = '#/historia';
    };
  }

  function renderExercise(name) {
    app.oninput = app.onchange = app.onclick = null;
    const n = norm(name);
    const rows = [];
    db.sessions.forEach((s) => s.exercises.forEach((e) => { if (norm(e.name) === n && e.sets.length) rows.push({ s, e, x: exStats(e) }); }));
    rows.reverse();
    app.innerHTML = `
      ${header(esc(name), 'javascript:history.back()')}
      ${banner()}
      ${rows.length ? '' : '<p class="mut">Brak zapisów tego ćwiczenia.</p>'}
      ${rows.length ? `<div class="card"><table class="t"><thead><tr><th>data</th><th>serie</th><th>maks. kg</th><th>objętość</th><th>czas</th><th>śr. przerwa</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td><a href="#/sesja/${r.s.id}">${dfShort.format(r.s.startedWall)}</a></td><td>${r.e.sets.map((x) => x.reps).join('/')}</td><td>${fmtNum(r.x.maxKg)}</td><td>${fmtNum(r.x.vol)}</td><td>${fmtDur(r.x.time)}</td><td>${fmtDur(r.x.restAvg)}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="mut small">Kolumna „serie” pokazuje powtórzenia w kolejnych seriach.</p>` : ''}`;
  }

  // ================= ekran: stopery (minutnik) =================
  function renderTimer() {
    app.oninput = app.onchange = app.onclick = null;
    const presets = [30, 60, 90, 120, 180, 300];
    app.innerHTML = `
      ${header('Stopery', '#/')}
      ${banner()}
      <div class="stack">
        <h2>Minutnik</h2>
        <div class="clock timer" id="tClock"><div class="time" id="tTime"></div><div class="sub" id="tSub"></div></div>
        <div class="row" id="tSetRow">
          <label class="f"><span>minuty</span><input id="tMin" inputmode="numeric"></label>
          <label class="f"><span>sekundy</span><input id="tSec" inputmode="numeric"></label>
        </div>
        <div class="chips" id="tChips">${presets.map((s) => `<button type="button" class="btn" data-sec="${s}">${fmtDur(s * 1000)}</button>`).join('')}</div>
        <div class="row">
          <button type="button" class="btn primary big" id="tStart"></button>
          <button type="button" class="btn big" id="tReset">Reset</button>
        </div>
      </div>`;
    ui = { kind: 'timer', tClock: $('#tClock'), tTime: $('#tTime'), tSub: $('#tSub'), tMin: $('#tMin'), tSec: $('#tSec'), tStart: $('#tStart'), tReset: $('#tReset'), tSetRow: $('#tSetRow'), tChips: $('#tChips') };
    const fromInputs = () => {
      const m = Math.max(0, num(ui.tMin.value) || 0), s = Math.max(0, num(ui.tSec.value) || 0);
      timerSet(Math.round((m * 60 + s) * 1000));
      updateTimer();
    };
    ui.tMin.oninput = ui.tSec.oninput = fromInputs;
    ui.tMin.onfocus = ui.tSec.onfocus = (ev) => setTimeout(() => ev.target.select(), 0);
    ui.tChips.onclick = (ev) => { const b = ev.target.closest('[data-sec]'); if (b) { timerSet(+b.dataset.sec * 1000); updateTimer(true); } };
    ui.tStart.onclick = () => { if (db.timer.endAt) timerPause(); else timerStart(); updateTimer(); };
    ui.tReset.onclick = () => { timerReset(); updateTimer(true); };
    updateTimer(true);
  }
  function updateTimer(refillInputs) {
    if (!ui || ui.kind !== 'timer') return;
    const t = db.timer;
    const running = !!t.endAt;
    const pausedMid = !running && t.remainingMs > 0;
    const rem = timerRemaining();
    ui.tTime.textContent = fmtDur(Math.max(0, rem), true);
    ui.tClock.className = 'clock timer' + (running ? ' rest' : '') + (t.finished ? ' timer-done' : '') + (running && rem <= 10000 ? ' soon' : '');
    ui.tSub.textContent = running ? 'odliczanie…' : t.finished ? 'koniec!' : pausedMid ? 'zatrzymany' : 'ustaw czas';
    ui.tStart.textContent = running ? '⏸ Pauza' : pausedMid ? '▶ Wznów' : '▶ Start';
    ui.tSetRow.hidden = ui.tChips.hidden = running || pausedMid;
    if (refillInputs) {
      const s = Math.round(t.durationMs / 1000);
      ui.tMin.value = Math.floor(s / 60);
      ui.tSec.value = s % 60;
    }
  }

  // ================= ekran: ustawienia =================
  function renderSettings() {
    app.oninput = app.onchange = app.onclick = null;
    const vols = [[0, 'Wyłączone'], [0.04, 'Bardzo cicho'], [0.1, 'Cicho'], [0.25, 'Średnio']];
    app.innerHTML = `
      ${header('Ustawienia', '#/')}
      ${banner()}
      <div class="card stack">
        <h3>Piknięcia</h3>
        ${vols.map(([v, l]) => `<label class="radio"><input type="radio" name="vol" value="${v}" ${+db.settings.volume === v ? 'checked' : ''}> ${l}</label>`).join('')}
        <button type="button" class="btn" data-act="test">Posłuchaj: 1 piknięcie, potem 2</button>
      </div>
      <div class="card stack">
        <h3>Krok obciążenia (przyciski − / +)</h3>
        <select id="kgStep">${[0.5, 1, 1.25, 2.5, 5].map((v) => `<option value="${v}" ${+db.settings.kgStep === v ? 'selected' : ''}>${fmtNum(v)} kg</option>`).join('')}</select>
      </div>
      <div class="card stack">
        <h3>Kopia zapasowa</h3>
        <p class="mut small">Dane są tylko w tym telefonie. Co jakiś czas zrób kopię (plik), np. na Dysk Google albo do maila.</p>
        <button type="button" class="btn block" data-act="export">Zrób kopię (plik)</button>
        <label class="btn block">Wczytaj kopię z pliku<input type="file" id="importFile" accept="application/json,.json" hidden></label>
      </div>
      <p class="mut small">Wersja ${APP_VERSION} · ${db.plans.length} planów · ${db.sessions.length} zapisanych treningów</p>`;
    app.onchange = async (ev) => {
      const t = ev.target;
      if (t.name === 'vol') { db.settings.volume = +t.value; save(); audioUnlock(); beep(1); }
      else if (t.id === 'kgStep') { db.settings.kgStep = +t.value; save(); }
      else if (t.id === 'importFile' && t.files && t.files[0]) {
        let data;
        try { data = JSON.parse(await t.files[0].text()); } catch (e) { data = null; }
        t.value = '';
        if (!data || !Array.isArray(data.plans) || !Array.isArray(data.sessions)) { toast('To nie jest plik kopii tej aplikacji.'); return; }
        const ok = await modal(`<h3>Wczytać kopię?</h3><p class="mut">Plany: ${data.plans.length}, treningi: ${data.sessions.length}. Obecne dane w telefonie zostaną zastąpione.</p>`, [
          { label: 'Wczytaj', cls: 'primary', value: true }, { label: 'Anuluj', value: false },
        ]);
        if (!ok) return;
        const keepActive = db.active;
        db = fixup({ version: 1, settings: data.settings, plans: data.plans, sessions: data.sessions, active: keepActive, timer: db.timer });
        save();
        toast('Wczytano kopię.');
        renderSettings();
      }
    };
    app.onclick = async (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'test') { audioUnlock(); beep(1); setTimeout(() => beep(2), 1200); }
      if (b.dataset.act === 'export') exportData();
    };
  }
  async function exportData() {
    const d = new Date();
    const name = `trening-kopia-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
    const json = JSON.stringify({ app: 'trening', version: 1, exportedAt: d.toISOString(), settings: db.settings, plans: db.plans, sessions: db.sessions }, null, 1);
    const blob = new Blob([json], { type: 'application/json' });
    try {
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Kopia treningów' });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('Zapisano plik ' + name);
  }

  // ================= pętla =================
  function tick() {
    if (db.active) workoutTick();
    timerTick();
    if (ui && ui.kind === 'workout') updateWorkout();
    if (ui && ui.kind === 'timer') updateTimer();
    updateBanner();
    updateWake();
  }
  setInterval(tick, 250);

  // Nowy plan (na liście planów).
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act="new-plan"],[data-act="start-plan"]');
    if (!b || !app.contains(b)) return;
    if (b.dataset.act === 'new-plan') {
      const p = { id: uid(), name: 'Trening ' + (db.plans.length + 1), exercises: [newEx('')] };
      db.plans.push(p);
      save();
      location.hash = '#/plan/' + p.id;
    } else {
      const p = planById(b.dataset.id);
      if (p) startWorkout(p);
    }
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  if (db.active && route().name !== 'workout') location.replace('#/w-toku');
  render();
})();
