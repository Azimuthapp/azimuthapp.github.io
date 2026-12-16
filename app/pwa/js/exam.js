/**
 * exam.js — раздел «Экзамены» (AZIMUTH Navigator 2.0).
 *
 * Вопросы — pwa/exam/questions.json (собирается tools/exam/build_questions.py
 * из tools/exam/questions_src.py, у каждого вопроса — пояснение и ссылка на
 * запись раздела «Теория»). Расчётные задачи генерируются со случайными
 * исходными данными и решаются функциями core/ через тот же мост Pyodide,
 * что и калькуляторы, — шаги решения те же, что в калькуляторах.
 *
 * Режимы: тренировка (по темам, ответ сразу с пояснением), экзамен на время,
 * «Мои ошибки», расчётные задачи, статистика.
 * Демо (без ключа): тренировка только по МППСС; остальное — под замком.
 *
 * Прогресс хранится на устройстве: localStorage "shiphelper-exam"
 * (durable-store.js дублирует его в файл в программах для Windows/Android).
 */
(function () {
  "use strict";

  const STORE_KEY = "shiphelper-exam";
  const TRAIN_SIZE = 10;
  const EXAM_SIZE = 20;
  const EXAM_MINUTES = 20;
  const PASS_PCT = 70;
  const FREE_TOPIC = "colregs";

  const $ = (id) => document.getElementById(id);
  const lang = () => (document.documentElement.lang === "en" ? "en" : "ru");
  const T = (k, p) => window.ShipHelperI18n.t(k, lang(), p);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const activated = () => !!(window.ShipHelperLicense && window.ShipHelperLicense.isActivated());

  let DATA = null;          // {topics, questions}
  let loading = null;
  let mode = "train";
  let S = null;             // текущая сессия вопросов
  let timer = null;
  let task = null;          // текущая расчётная задача
  let trainTopic = FREE_TOPIC;
  let taskKind = "random";

  /* ------------------------------ хранение ------------------------------ */
  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (v && v.v === 1) return Object.assign({ q: {}, mistakes: [], best: null, tasks: { right: 0, total: 0 }, exams: 0 }, v);
    } catch (e) { /* пусто */ }
    return { v: 1, q: {}, mistakes: [], best: null, tasks: { right: 0, total: 0 }, exams: 0 };
  }
  function save(st) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(st)); } catch (e) { /* без памяти */ }
  }
  function recordAnswer(id, ok) {
    const st = load();
    const r = st.q[id] || { r: 0, w: 0 };
    if (ok) r.r++; else r.w++;
    r.last = ok ? 1 : 0;
    st.q[id] = r;
    const i = st.mistakes.indexOf(id);
    if (ok && i >= 0) st.mistakes.splice(i, 1);
    if (!ok && i < 0) st.mistakes.push(id);
    save(st);
  }

  /* ------------------------------ данные ------------------------------ */
  function ensureData() {
    if (DATA) return Promise.resolve(DATA);
    if (!loading) {
      loading = fetch("exam/questions.json", { cache: "no-cache" })
        .then((r) => r.json())
        .then((d) => { DATA = d; return d; })
        .catch((e) => { loading = null; throw e; });
    }
    return loading;
  }
  const byId = (id) => DATA.questions.find((q) => q.id === id);
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function pool(topic) {
    return DATA.questions.filter((q) => topic === "all" || q.topic === topic);
  }

  /* ------------------------------ общий вид ------------------------------ */
  function body() { return $("exam-body"); }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  function lockedPanel(previewHtml) {
    return `<div class="paywall-host exam-locked">
      <div class="exam-locked-preview" aria-hidden="true">${previewHtml}</div>
      <div class="paywall-overlay">
        <div class="paywall-icon">🔒</div>
        <p class="paywall-text">${esc(T("exam.locked"))}</p>
        <button type="button" class="btn-primary paywall-unlock-btn" data-exam-unlock="1">${esc(T("app.license.paywall_btn"))}</button>
      </div>
    </div>`;
  }
  function fakeQuestion() {
    return `<div class="exam-q"><div class="exam-q-meta">${esc(T("exam.topic.lights"))} · 3 / 20</div>
      <p class="exam-q-text">${esc(T("exam.preview_q"))}</p>
      ${["A", "B", "C", "D"].map((l) => `<div class="exam-opt"><b>${l}</b><span>— — — — — — — —</span></div>`).join("")}</div>`;
  }

  function setMode(m) {
    stopTimer();
    mode = m;
    document.querySelectorAll("#exam-mode-switch button").forEach((b) => b.classList.toggle("active", b.dataset.mode === m));
    render();
  }

  function render() {
    const el = body();
    if (!el) return;
    if (!DATA) {
      el.innerHTML = `<p class="section-caption">${esc(T("exam.loading"))}</p>`;
      ensureData().then(render).catch(() => { el.innerHTML = `<p class="field-hint warning">${esc(T("exam.load_error"))}</p>`; });
      return;
    }
    if (mode !== "train" && !activated()) { el.innerHTML = lockedPanel(fakeQuestion()); return; }
    if (mode === "train") return S && S.mode === "train" ? renderQuestion() : renderTrainHome();
    if (mode === "timed") return S && S.mode === "timed" ? renderQuestion() : renderTimedHome();
    if (mode === "mistakes") return S && S.mode === "mistakes" ? renderQuestion() : renderMistakesHome();
    if (mode === "tasks") return renderTasks();
    if (mode === "stats") return renderStats();
  }

  /* ------------------------------ тренировка ------------------------------ */
  function topicLocked(t) { return !activated() && t !== FREE_TOPIC; }

  function renderTrainHome() {
    const st = load();
    const topics = DATA.topics.concat(["all"]);
    const chips = topics.map((t) => {
      const n = t === "all" ? DATA.questions.length : pool(t).length;
      const lock = topicLocked(t);
      const done = t === "all" ? null : pool(t).filter((q) => st.q[q.id]).length;
      return `<button type="button" class="exam-topic${t === trainTopic ? " active" : ""}${lock ? " is-locked" : ""}" data-exam-topic="${t}">
        <span class="exam-topic-name">${esc(T("exam.topic." + t))}</span>
        <span class="exam-topic-meta">${lock ? "🔒 " : ""}${esc(T("exam.n_questions", { n }))}${done != null && done ? " · " + esc(T("exam.n_done", { n: done })) : ""}</span>
      </button>`;
    }).join("");
    body().innerHTML = `
      <p class="section-caption">${esc(T("exam.train_caption", { n: TRAIN_SIZE }))}</p>
      <div class="exam-topics">${chips}</div>
      ${topicLocked(trainTopic) ? `<p class="field-hint warning exam-inline-note">${esc(T("exam.topic_locked"))}</p>` : ""}
      <button type="button" class="btn-primary" id="exam-start-train"${topicLocked(trainTopic) ? " disabled" : ""}>${esc(T("exam.start"))}</button>`;
  }

  function startSession(kind, questions) {
    S = {
      mode: kind,
      list: questions.map((q) => ({ id: q.id, perm: shuffle([0, 1, 2, 3]), chosen: null })),
      i: 0,
      started: Date.now(),
      deadline: kind === "timed" ? Date.now() + EXAM_MINUTES * 60000 : null,
      finished: false,
    };
    if (kind === "timed") {
      timer = setInterval(tick, 1000);
    }
    renderQuestion();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function tick() {
    if (!S || S.mode !== "timed" || S.finished) { stopTimer(); return; }
    const left = Math.max(0, S.deadline - Date.now());
    const el = $("exam-timer");
    if (el) {
      const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
      el.textContent = `${m}:${String(s).padStart(2, "0")}`;
      el.classList.toggle("is-low", left < 120000);
    }
    if (left <= 0) finishSession(true);
  }

  function renderQuestion() {
    if (S.finished) return renderSummary();
    const item = S.list[S.i];
    const q = byId(item.id);
    const L = q[lang()];
    const answered = item.chosen != null;
    const feedback = S.mode !== "timed" && answered;
    const opts = item.perm.map((orig, k) => {
      let cls = "exam-opt";
      if (feedback) {
        if (orig === q.answer) cls += " right";
        else if (orig === item.chosen) cls += " wrong";
      } else if (answered && orig === item.chosen) cls += " chosen";
      return `<button type="button" class="${cls}" data-exam-opt="${orig}"${feedback ? " disabled" : ""}><b>${"ABCD"[k]}</b><span>${esc(L.options[orig])}</span></button>`;
    }).join("");
    const head = S.mode === "timed"
      ? `<span>${esc(T("exam.q_of", { i: S.i + 1, n: S.list.length }))}</span><span class="exam-timer" id="exam-timer">--:--</span>`
      : `<span>${esc(T("exam.topic." + q.topic))} · ${esc(T("exam.q_of", { i: S.i + 1, n: S.list.length }))}</span><span>${esc(T("exam.score_now", { n: S.list.filter((x) => x.chosen != null && x.chosen === byId(x.id).answer).length }))}</span>`;
    const progress = Math.round((S.i / S.list.length) * 100);
    const explain = feedback ? explainHtml(q, item.chosen === q.answer) : "";
    const last = S.i === S.list.length - 1;
    let nav = "";
    if (S.mode === "timed") {
      nav = `<div class="exam-nav">
        <button type="button" class="btn-secondary" data-exam-prev="1"${S.i === 0 ? " disabled" : ""}>${esc(T("exam.prev"))}</button>
        ${last ? `<button type="button" class="btn-primary" data-exam-finish="1">${esc(T("exam.finish"))}</button>` : `<button type="button" class="btn-primary" data-exam-next="1">${esc(T("exam.next"))}</button>`}
      </div>`;
    } else if (feedback) {
      nav = `<div class="exam-nav"><span></span><button type="button" class="btn-primary" data-exam-next="1">${esc(T(last ? "exam.show_result" : "exam.next"))}</button></div>`;
    }
    body().innerHTML = `
      <div class="exam-q">
        <div class="exam-q-meta">${head}</div>
        <div class="exam-progress"><i style="width:${progress}%"></i></div>
        <p class="exam-q-text">${esc(L.q)}</p>
        <div class="exam-opts">${opts}</div>
        ${explain}
        ${nav}
        <button type="button" class="exam-quit" data-exam-quit="1">${esc(T("exam.quit"))}</button>
      </div>`;
    if (S.mode === "timed") tick();
  }

  function explainHtml(q, ok) {
    const L = q[lang()];
    return `<div class="exam-explain ${ok ? "is-right" : "is-wrong"}">
      <div class="exam-explain-head">${esc(T(ok ? "exam.right" : "exam.wrong"))}</div>
      <p>${esc(L.explain)}</p>
      <button type="button" class="exam-ref" data-exam-ref="${q.ref.topic}:${q.ref.entry}">${esc(T("exam.open_theory"))}: ${esc(L.ref_label)} ›</button>
    </div>`;
  }

  function choose(orig) {
    const item = S.list[S.i];
    if (S.mode !== "timed" && item.chosen != null) return;
    item.chosen = orig;
    if (S.mode !== "timed") recordAnswer(item.id, orig === byId(item.id).answer);
    if (S.mode === "timed") {
      if (S.i < S.list.length - 1) S.i++;
    }
    renderQuestion();
  }

  function finishSession(byTimeout) {
    if (!S || S.finished) return;
    stopTimer();
    S.finished = true;
    S.timeout = !!byTimeout;
    if (S.mode === "timed") {
      S.list.forEach((x) => { if (x.chosen != null) recordAnswer(x.id, x.chosen === byId(x.id).answer); else recordAnswer(x.id, false); });
      const st = load();
      const right = S.list.filter((x) => x.chosen === byId(x.id).answer).length;
      const pct = Math.round((right / S.list.length) * 100);
      st.exams = (st.exams || 0) + 1;
      if (!st.best || pct > st.best.pct) st.best = { pct, right, total: S.list.length, date: new Date().toISOString().slice(0, 10) };
      save(st);
    }
    renderSummary();
  }

  function renderSummary() {
    const right = S.list.filter((x) => x.chosen === byId(x.id).answer).length;
    const total = S.list.length;
    const pct = Math.round((right / total) * 100);
    const passed = pct >= PASS_PCT;
    const wrong = S.list.filter((x) => x.chosen !== byId(x.id).answer);
    const title = S.mode === "timed"
      ? T(passed ? "exam.passed" : "exam.failed", { pct: PASS_PCT })
      : T("exam.session_done");
    const review = wrong.map((x) => {
      const q = byId(x.id), L = q[lang()];
      const yours = x.chosen == null ? T("exam.no_answer") : L.options[x.chosen];
      return `<div class="exam-review-item">
        <p class="exam-review-q">${esc(L.q)}</p>
        <p class="exam-review-a"><span class="n2-bad">${esc(T("exam.your_answer"))}:</span> ${esc(yours)}</p>
        <p class="exam-review-a"><span class="n2-ok">${esc(T("exam.correct_answer"))}:</span> ${esc(L.options[q.answer])}</p>
        <p class="exam-review-ex">${esc(L.explain)}</p>
        <button type="button" class="exam-ref" data-exam-ref="${q.ref.topic}:${q.ref.entry}">${esc(T("exam.open_theory"))}: ${esc(L.ref_label)} ›</button>
      </div>`;
    }).join("");
    const time = S.mode === "timed" ? Math.round((Date.now() - S.started) / 60000) : null;
    body().innerHTML = `
      <div class="exam-summary">
        <div class="exam-score ${S.mode === "timed" ? (passed ? "is-pass" : "is-fail") : ""}">
          <div class="exam-score-big">${right} / ${total}</div>
          <div class="exam-score-pct">${pct}%</div>
        </div>
        <h3 class="exam-summary-title">${esc(title)}</h3>
        ${S.timeout ? `<p class="field-hint warning exam-inline-note">${esc(T("exam.timeout"))}</p>` : ""}
        ${time != null && !S.timeout ? `<p class="section-caption">${esc(T("exam.time_spent", { n: Math.max(1, time) }))}</p>` : ""}
        <div class="exam-nav">
          <button type="button" class="btn-secondary" data-exam-home="1">${esc(T("exam.back"))}</button>
          <button type="button" class="btn-primary" data-exam-again="1">${esc(T("exam.again"))}</button>
        </div>
        ${wrong.length ? `<h4 class="exam-review-h">${esc(T("exam.review", { n: wrong.length }))}</h4>${review}` : `<p class="exam-all-right">${esc(T("exam.all_right"))}</p>`}
      </div>`;
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  /* ------------------------------ экзамен на время ------------------------------ */
  function renderTimedHome() {
    const st = load();
    body().innerHTML = `
      <div class="exam-intro">
        <p>${esc(T("exam.timed_caption", { n: EXAM_SIZE, m: EXAM_MINUTES, pct: PASS_PCT }))}</p>
        <ul class="exam-rules">
          <li>${esc(T("exam.timed_rule1"))}</li>
          <li>${esc(T("exam.timed_rule2"))}</li>
          <li>${esc(T("exam.timed_rule3"))}</li>
        </ul>
        ${st.best ? `<p class="section-caption">${esc(T("exam.best", { pct: st.best.pct, right: st.best.right, total: st.best.total, date: st.best.date }))}</p>` : ""}
        <button type="button" class="btn-primary" id="exam-start-timed">${esc(T("exam.start_exam"))}</button>
      </div>`;
  }
  function examQuestions() {
    // Поровну по темам, остаток — случайно
    const out = [];
    const per = Math.floor(EXAM_SIZE / DATA.topics.length);
    DATA.topics.forEach((t) => out.push(...shuffle(pool(t).slice()).slice(0, per)));
    const rest = shuffle(DATA.questions.filter((q) => !out.includes(q)));
    while (out.length < EXAM_SIZE && rest.length) out.push(rest.pop());
    return shuffle(out);
  }

  /* ------------------------------ мои ошибки ------------------------------ */
  function renderMistakesHome() {
    const st = load();
    const ids = st.mistakes.filter((id) => byId(id));
    if (!ids.length) {
      body().innerHTML = `<div class="exam-intro"><p class="exam-all-right">${esc(T("exam.no_mistakes"))}</p></div>`;
      return;
    }
    const byTopic = {};
    ids.forEach((id) => { const t = byId(id).topic; byTopic[t] = (byTopic[t] || 0) + 1; });
    body().innerHTML = `
      <div class="exam-intro">
        <p>${esc(T("exam.mistakes_caption", { n: ids.length }))}</p>
        <div class="exam-chips">${Object.keys(byTopic).map((t) => `<span class="exam-chip">${esc(T("exam.topic." + t))}: ${byTopic[t]}</span>`).join("")}</div>
        <button type="button" class="btn-primary" id="exam-start-mistakes">${esc(T("exam.start_mistakes"))}</button>
      </div>`;
  }

  /* ------------------------------ статистика ------------------------------ */
  function renderStats() {
    const st = load();
    let totalR = 0, totalW = 0, seen = 0;
    const rows = DATA.topics.map((t) => {
      const qs = pool(t);
      let r = 0, w = 0, n = 0;
      qs.forEach((q) => { const x = st.q[q.id]; if (x) { r += x.r; w += x.w; n++; } });
      totalR += r; totalW += w; seen += n;
      const pct = r + w ? Math.round((r / (r + w)) * 100) : null;
      const cls = pct == null ? "" : pct >= 80 ? "is-good" : pct >= 60 ? "is-mid" : "is-low";
      return `<div class="exam-bar ${cls}">
        <span class="exam-bar-name">${esc(T("exam.topic." + t))}</span>
        <i><em style="width:${pct == null ? 0 : pct}%"></em></i>
        <strong>${pct == null ? "—" : pct + "%"}</strong>
        <span class="exam-bar-meta">${esc(T("exam.seen_of", { n, total: qs.length }))}</span>
      </div>`;
    }).join("");
    const overall = totalR + totalW ? Math.round((totalR / (totalR + totalW)) * 100) : null;
    const tasks = st.tasks || { right: 0, total: 0 };
    body().innerHTML = `
      <div class="exam-stat-cards">
        <div class="exam-stat"><span>${esc(T("exam.stat.answers"))}</span><b>${totalR + totalW}</b></div>
        <div class="exam-stat"><span>${esc(T("exam.stat.correct"))}</span><b>${overall == null ? "—" : overall + "%"}</b></div>
        <div class="exam-stat"><span>${esc(T("exam.stat.seen"))}</span><b>${seen} / ${DATA.questions.length}</b></div>
        <div class="exam-stat"><span>${esc(T("exam.stat.best"))}</span><b>${st.best ? st.best.pct + "%" : "—"}</b></div>
        <div class="exam-stat"><span>${esc(T("exam.stat.tasks"))}</span><b>${tasks.right} / ${tasks.total}</b></div>
        <div class="exam-stat"><span>${esc(T("exam.stat.mistakes"))}</span><b>${st.mistakes.length}</b></div>
      </div>
      <h4 class="exam-review-h">${esc(T("exam.stat.by_topic"))}</h4>
      <div class="exam-bars">${rows}</div>
      <button type="button" class="btn-secondary exam-reset" id="exam-reset-stats">${esc(T("exam.reset_stats"))}</button>`;
  }

  /* ------------------------------ расчётные задачи ------------------------------ */
  const TASKS = ["compass", "cpa", "tide", "stability", "sailing"];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const rint = (a, b) => Math.floor(rnd(a, b + 1));
  const r1 = (x) => Math.round(x * 10) / 10;
  const norm = (a) => ((a % 360) + 360) % 360;
  const pad3 = (x) => String(Math.round(norm(x))).padStart(3, "0");
  const signed = (x) => (x > 0 ? "+" : x < 0 ? "−" : "") + fmt(Math.abs(x), Number.isInteger(x) ? 0 : 1);
  function fmt(x, d) {
    return Number(x).toFixed(d);
  }
  function dm(v, isLat) {
    const h = isLat ? (v >= 0 ? "N" : "S") : (v >= 0 ? "E" : "W");
    const a = Math.abs(v);
    let d = Math.floor(a), m = Math.round((a - d) * 60);
    if (m === 60) { d++; m = 0; }
    return `${isLat ? String(d).padStart(2, "0") : String(d).padStart(3, "0")}°${String(m).padStart(2, "0")}′ ${h}`;
  }
  const hm = (date) => `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

  function makeTask(kind) {
    if (kind === "random") kind = TASKS[rint(0, TASKS.length - 1)];
    if (kind === "compass") {
      const kk = rint(0, 359), dev = rint(-12, 12) / 2, varn = rint(-15, 15);
      return {
        kind, module: "core.compass", func: "true_from_compass", args: [kk, dev, varn],
        text: T("exam.task.compass", { kk: pad3(kk), dev: signed(dev), var: signed(varn) }),
        unit: "°", answerOf: (r) => r.value, check: (a, v) => { const d = Math.abs(norm(a) - norm(v)); return Math.min(d, 360 - d) <= 0.5; },
        show: (v) => pad3(v), tol: "±0.5°",
      };
    }
    if (kind === "cpa") {
      for (let k = 0; k < 50; k++) {
        const oc = rint(0, 359), os = rint(8, 18), brg = norm(oc + rint(-60, 60)), rng = rint(40, 100) / 10;
        const tc = norm(brg + 180 + rint(-45, 45)), ts = rint(6, 16);
        const t = {
          kind, module: "core.cpa", func: "cpa_tcpa", args: [oc, os, brg, rng, tc, ts],
          text: T("exam.task.cpa", { oc: pad3(oc), os, brg: pad3(brg), rng: fmt(rng, 1), tc: pad3(tc), ts }),
          unit: lang() === "ru" ? "мили" : "nm", answerOf: (r) => r.cpa_nm, check: (a, v) => Math.abs(a - v) <= 0.1,
          show: (v) => fmt(v, 2), tol: lang() === "ru" ? "±0.1 мили" : "±0.1 nm",
        };
        // Предварительная оценка, чтобы сближение было реальным
        const ve = ts * Math.sin(tc * Math.PI / 180) - os * Math.sin(oc * Math.PI / 180);
        const vn = ts * Math.cos(tc * Math.PI / 180) - os * Math.cos(oc * Math.PI / 180);
        const pe = rng * Math.sin(brg * Math.PI / 180), pn = rng * Math.cos(brg * Math.PI / 180);
        const v2 = ve * ve + vn * vn;
        const tcpa = v2 ? -(pe * ve + pn * vn) / v2 * 60 : -1;
        if (tcpa > 6 && tcpa < 60) return t;
      }
      return makeTask("cpa");
    }
    if (kind === "tide") {
      const base = new Date(); base.setSeconds(0, 0);
      const lw = new Date(base); lw.setHours(rint(0, 6), rint(0, 11) * 5);
      const hw = new Date(lw.getTime() + (6 * 60 + rint(-4, 5) * 5) * 60000);
      const target = new Date(lw.getTime() + (rint(1, 4) * 60 + rint(0, 5) * 5) * 60000);
      const h1 = rint(3, 15) / 10, h2 = rint(35, 60) / 10;
      return {
        kind, module: "core.tides", func: "tide_height_rule_of_twelfths", args: [h1, lw, h2, hw, target],
        text: T("exam.task.tide", { t1: hm(lw), h1: fmt(h1, 1), t2: hm(hw), h2: fmt(h2, 1), t: hm(target) }),
        unit: lang() === "ru" ? "м" : "m", answerOf: (r) => r.height_m, check: (a, v) => Math.abs(a - v) <= 0.05,
        show: (v) => fmt(v, 2), tol: lang() === "ru" ? "±0.05 м" : "±0.05 m",
      };
    }
    if (kind === "stability") {
      const disp = rint(80, 200) * 100, kg = rint(650, 850) / 100, w = rint(4, 30) * 50, kgw = rint(20, 140) / 10;
      return {
        kind, module: "core.stability", func: "kg_after_load_discharge", args: [disp, kg, w, kgw, "load"],
        text: T("exam.task.stability", { disp, kg: fmt(kg, 2), w, kgw: fmt(kgw, 1) }),
        unit: lang() === "ru" ? "м" : "m", answerOf: (r) => r.new_kg, check: (a, v) => Math.abs(a - v) <= 0.02,
        show: (v) => fmt(v, 2), tol: lang() === "ru" ? "±0.02 м" : "±0.02 m",
      };
    }
    // sailing — ортодромия
    const lat1 = rint(20 * 60, 50 * 60) / 60, lon1 = -rint(10 * 60, 75 * 60) / 60;
    const lat2 = rint(-10 * 60, 55 * 60) / 60, lon2 = lon1 + rint(20 * 60, 60 * 60) / 60;
    return {
      kind: "sailing", module: "core.sailing", func: "great_circle", args: [lat1, lon1, lat2, lon2],
      text: T("exam.task.sailing", { a: `${dm(lat1, true)} ${dm(lon1, false)}`, b: `${dm(lat2, true)} ${dm(lon2, false)}` }),
      unit: lang() === "ru" ? "миль" : "nm", answerOf: (r) => r.distance_nm, check: (a, v) => Math.abs(a - v) <= Math.max(2, v * 0.005),
      show: (v) => fmt(v, 1), tol: lang() === "ru" ? "±0.5 % (не менее 2 миль)" : "±0.5 % (at least 2 nm)",
    };
  }

  function renderTasks() {
    const kinds = ["random"].concat(TASKS);
    body().innerHTML = `
      <p class="section-caption">${esc(T("exam.tasks_caption"))}</p>
      <div class="exam-chips exam-task-kinds">${kinds.map((k) => `<button type="button" class="exam-chip${k === taskKind ? " active" : ""}" data-exam-task="${k}">${esc(T("exam.task_kind." + k))}</button>`).join("")}</div>
      <div id="exam-task-box"></div>`;
    renderTaskBox();
  }

  function renderTaskBox() {
    const box = $("exam-task-box");
    if (!box) return;
    if (!task || task.lang !== lang()) { task = makeTask(taskKind); task.lang = lang(); task.state = "new"; }
    const solved = task.state === "checked";
    box.innerHTML = `
      <div class="exam-task">
        <div class="exam-q-meta"><span>${esc(T("exam.task_kind." + task.kind))}</span><span>${esc(T("exam.tolerance", { tol: task.tol }))}</span></div>
        <p class="exam-task-text">${esc(task.text)}</p>
        <div class="field exam-task-field">
          <label for="exam-task-input">${esc(T("exam.your_answer"))}, ${esc(task.unit)}</label>
          <input type="text" id="exam-task-input" inputmode="decimal" autocomplete="off" value="${solved ? esc(task.input || "") : ""}"${solved ? " disabled" : ""}>
        </div>
        <div class="exam-nav">
          <button type="button" class="btn-secondary" id="exam-task-new">${esc(T("exam.task_new"))}</button>
          <button type="button" class="btn-primary" id="exam-task-check"${solved ? " disabled" : ""}>${esc(T(solved ? "exam.task_checked" : "exam.task_check"))}</button>
        </div>
        <div id="exam-task-result"></div>
        <div class="result exam-task-steps" id="exam-task-steps-box">
          <button class="steps-toggle" id="exam-task-steps-toggle">
            <span class="chevron">›</span>
            <span class="toggle-label">${esc(T("calc.common.show_steps"))}</span>
          </button>
          <div class="steps-list" id="exam-task-steps-list"></div>
        </div>
      </div>`;
    if (solved) showTaskResult();
    else { const inp = $("exam-task-input"); if (inp && document.activeElement === document.body) { /* без автофокуса на телефоне */ } }
  }

  async function checkTask(giveUp) {
    const inp = $("exam-task-input");
    const raw = inp ? inp.value.trim() : "";
    const val = parseFloat(raw.replace(",", ".").replace(/[^\d.+-]/g, ""));
    if (!giveUp && !isFinite(val)) {
      $("exam-task-result").innerHTML = `<p class="field-hint warning exam-inline-note">${esc(T("exam.task_enter"))}</p>`;
      return;
    }
    const btn = $("exam-task-check");
    if (btn) btn.disabled = true;
    try {
      const r = await window.ShipHelperPy.callCore(task.module, task.func, task.args);
      task.result = r;
      task.value = task.answerOf(r);
      task.input = raw;
      task.ok = isFinite(val) && task.check(val, task.value);
      task.state = "checked";
      const st = load();
      st.tasks = st.tasks || { right: 0, total: 0 };
      st.tasks.total++; if (task.ok) st.tasks.right++;
      save(st);
      renderTaskBox();
    } catch (e) {
      const C = window.AzimuthCalc;
      $("exam-task-result").innerHTML = `<p class="field-hint warning exam-inline-note">${esc(C ? C.translateError(e) : String(e))}</p>`;
      if (btn) btn.disabled = false;
    }
  }

  function showTaskResult() {
    const res = $("exam-task-result");
    const ok = task.ok;
    res.innerHTML = `<div class="exam-explain ${ok ? "is-right" : "is-wrong"}">
      <div class="exam-explain-head">${esc(T(ok ? "exam.right" : "exam.wrong"))}</div>
      <p>${esc(T("exam.task_answer", { v: task.unit === "°" ? task.show(task.value) + "°" : task.show(task.value) + " " + task.unit, unit: "" }).trim())}</p>
    </div>`;
    const C = window.AzimuthCalc;
    if (C && task.result && task.result.steps) {
      C.renderSteps($("exam-task-steps-list"), task.result.steps);
      const box = $("exam-task-steps-box");
      box.classList.add("visible");
      const list = $("exam-task-steps-list"), toggle = $("exam-task-steps-toggle");
      const label = toggle.querySelector(".toggle-label");
      const setOpen = (open) => {
        list.classList.toggle("visible", open); toggle.classList.toggle("open", open);
        if (label) label.textContent = T(open ? "calc.common.hide_steps" : "calc.common.show_steps");
      };
      setOpen(true);
      toggle.onclick = () => setOpen(!list.classList.contains("visible"));
    }
  }

  /* ------------------------------ переход в теорию ------------------------------ */
  function openTheory(topic, entry) {
    const nav = document.querySelector('.sidebar-nav button[data-group="theory"]');
    if (nav) nav.click();
    const sw = document.querySelector('#theory-mode-switch button[data-mode="book"]');
    if (sw && !sw.classList.contains("active")) sw.click();
    const sel = $("theory-topic-select");
    if (sel && sel.value !== topic) { sel.value = topic; sel.dispatchEvent(new Event("change")); }
    let tries = 0;
    (function wait() {
      const el = document.getElementById(`th-${topic}-${entry}`);
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      if (++tries < 50) setTimeout(wait, 100);
    })();
  }

  /* ------------------------------ события ------------------------------ */
  function onClick(e) {
    const root = $("exam-page");
    if (!root || !root.contains(e.target)) return;
    const t = e.target.closest("button");
    if (!t) return;
    if (t.closest("#exam-mode-switch")) { S = null; return setMode(t.dataset.mode); }
    if (t.dataset.examUnlock) { const b = $("license-btn"); if (b) b.click(); return; }
    if (t.dataset.examTopic) { trainTopic = t.dataset.examTopic; return renderTrainHome(); }
    if (t.id === "exam-start-train") {
      if (topicLocked(trainTopic)) return;
      return startSession("train", shuffle(pool(trainTopic).slice()).slice(0, TRAIN_SIZE));
    }
    if (t.id === "exam-start-timed") return startSession("timed", examQuestions());
    if (t.id === "exam-start-mistakes") {
      const ids = load().mistakes.filter((id) => byId(id));
      return startSession("mistakes", shuffle(ids.map(byId)).slice(0, TRAIN_SIZE));
    }
    if (t.dataset.examOpt != null && S) return choose(Number(t.dataset.examOpt));
    if (t.dataset.examNext && S) {
      if (S.i < S.list.length - 1) { S.i++; renderQuestion(); }
      else if (S.mode === "timed") renderQuestion();
      else finishSession(false);
      return;
    }
    if (t.dataset.examPrev && S && S.i > 0) { S.i--; return renderQuestion(); }
    if (t.dataset.examFinish && S) {
      const empty = S.list.filter((x) => x.chosen == null).length;
      if (empty && !t.dataset.confirm) {
        t.dataset.confirm = "1";
        t.textContent = T("exam.finish_confirm", { n: empty });
        return;
      }
      return finishSession(false);
    }
    if (t.dataset.examQuit) { stopTimer(); S = null; return render(); }
    if (t.dataset.examHome) { S = null; return render(); }
    if (t.dataset.examAgain && S) {
      const kind = S.mode; S = null;
      if (kind === "timed") return startSession("timed", examQuestions());
      if (kind === "mistakes") { render(); return; }
      return startSession("train", shuffle(pool(trainTopic).slice()).slice(0, TRAIN_SIZE));
    }
    if (t.dataset.examRef) { const [tp, en] = t.dataset.examRef.split(":"); return openTheory(tp, Number(en)); }
    if (t.dataset.examTask) { taskKind = t.dataset.examTask; task = null; return renderTasks(); }
    if (t.id === "exam-task-new") { task = null; return renderTaskBox(); }
    if (t.id === "exam-task-check") return checkTask(false);
    if (t.id === "exam-reset-stats") {
      if (!t.dataset.confirm) { t.dataset.confirm = "1"; t.textContent = T("exam.reset_confirm"); return; }
      save({ v: 1, q: {}, mistakes: [], best: null, tasks: { right: 0, total: 0 }, exams: 0 });
      return renderStats();
    }
  }

  function onKey(e) {
    if (e.key === "Enter" && e.target && e.target.id === "exam-task-input") { e.preventDefault(); checkTask(false); }
  }

  function setup() {
    if (!$("exam-page")) return;
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    document.addEventListener("shiphelper:langchange", () => { if (mode === "tasks" && task && task.state !== "checked") task = null; render(); });
    document.addEventListener("shiphelper:licensechange", () => render());
    // Отрисовать, когда раздел открыт
    document.addEventListener("click", (e) => {
      const b = e.target.closest('.sidebar-nav button[data-group="exam"]');
      if (b) setTimeout(render, 0);
    });
    window.ShipHelperI18n.preloadI18n().then(render);
  }

  window.ShipHelperExam = { open: (m) => { const b = document.querySelector('.sidebar-nav button[data-group="exam"]'); if (b) b.click(); if (m) setMode(m); } };
  setup();
})();
