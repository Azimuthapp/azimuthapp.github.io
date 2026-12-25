/* Поиск по приложению, избранное и недавние расчёты (2.1).
 *
 * Поиск: кнопка в боковом меню и Ctrl+K (или «/»). Ищет по названиям расчётов на обоих
 * языках, по синонимам и сокращениям (строки search.syn.<calc> в data/strings/*.json, через
 * запятую) и по заголовкам записей теории (data/theory/<тема>.<язык>.json, загружаются при
 * первом открытии поиска). Всё офлайн, из уже загруженных данных.
 *
 * Избранное: звёздочка в углу карточки каждого расчёта, список — shiphelper-favorites.
 * Недавние: последние 6 открытых расчётов — shiphelper-recent. Оба показывает главная.
 */
(function () {
  const FAV_KEY = "shiphelper-favorites";
  const RECENT_KEY = "shiphelper-recent";
  const RECENT_MAX = 6;
  const THEORY_TOPICS = ["colregs", "light_shapes", "iala", "gmdss", "distress_signals", "smcp", "meteorology", "isps", "reference_tables"];

  const lang = () => document.documentElement.lang || "ru";
  const T = (k, l, p) => window.ShipHelperI18n.t(k, l || lang(), p);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е").replace(/[«»"()]/g, " ").replace(/\s+/g, " ").trim();

  /* ------------------------------ хранение ------------------------------ */
  function readList(key) {
    try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function writeList(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) { /* приватный режим */ }
  }
  const calcExists = (id) => !!calcButton(id);
  function favorites() { return readList(FAV_KEY).filter(calcExists); }
  function recent() { return readList(RECENT_KEY).filter(calcExists); }
  function isFav(id) { return readList(FAV_KEY).includes(id); }
  function toggleFav(id) {
    const list = readList(FAV_KEY);
    const i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1); else list.push(id);
    writeList(FAV_KEY, list);
    syncStars();
    document.dispatchEvent(new Event("shiphelper:favchange"));
  }
  // Новый порядок избранного (раздел «Избранное», стрелки ↑ ↓)
  function setFavorites(list) {
    writeList(FAV_KEY, list.filter((id, i) => list.indexOf(id) === i));
    syncStars();
    document.dispatchEvent(new Event("shiphelper:favchange"));
  }

  /* --------------------------- расчёты в DOM ---------------------------- */
  function calcButton(id) {
    return document.querySelector(`.group-content:not([data-group="home"]) .calc-switcher button[data-calc="${id}"]`);
  }
  function calcGroup(id) {
    const b = calcButton(id);
    const g = b && b.closest(".group-content");
    return g ? g.dataset.group : null;
  }
  function calcTitle(id, l) {
    const b = calcButton(id);
    if (!b) return id;
    return b.dataset.i18n ? T(b.dataset.i18n, l) : b.textContent.trim();
  }
  function openCalc(id) {
    const g = calcGroup(id);
    if (g && window.ShipHelperHome) window.ShipHelperHome.openCalc(g, id);
  }

  // недавние: любой выбор расчёта (из палитры, главной, поиска)
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".calc-switcher button[data-calc]");
    const g = b && b.closest(".group-content");
    if (!b || !g || g.dataset.group === "home") return;
    const list = readList(RECENT_KEY).filter((x) => x !== b.dataset.calc);
    list.unshift(b.dataset.calc);
    writeList(RECENT_KEY, list.slice(0, RECENT_MAX));
  }, true);

  /* ----------------------------- звёздочки ------------------------------ */
  const STAR = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3.2l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 16.6l-5.3 2.9 1.1-5.9L3.4 9.5l6-.8z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  function addStars() {
    document.querySelectorAll(".group-content:not([data-group=\"home\"]) .calc-page[data-calc] > .card").forEach((card) => {
      if (card.querySelector(":scope > .fav-star")) return;
      const id = card.closest(".calc-page").dataset.calc;
      if (!calcButton(id)) return;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "fav-star";
      b.dataset.fav = id;
      b.innerHTML = STAR;
      b.addEventListener("click", () => toggleFav(id));
      card.prepend(b);
    });
    syncStars();
  }
  function syncStars() {
    const favs = readList(FAV_KEY);
    document.querySelectorAll(".fav-star").forEach((b) => {
      const on = favs.includes(b.dataset.fav);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.title = T(on ? "search.fav_remove" : "search.fav_add");
      b.setAttribute("aria-label", b.title);
    });
  }

  /* ------------------------------- индекс ------------------------------- */
  let theoryIndex = null;   // { lang, items: [{topic, i, title, hay}] }
  async function loadTheory(l) {
    if (theoryIndex && theoryIndex.lang === l) return theoryIndex.items;
    const items = [];
    const sel = document.getElementById("theory-topic-select");
    const topics = sel && sel.options.length ? [...sel.options].map((o) => o.value).filter(Boolean) : THEORY_TOPICS;
    await Promise.all(topics.map(async (topic) => {
      for (const ll of [l, "ru"]) {
        try {
          const r = await fetch(`../data/theory/${topic}.${ll}.json`, { cache: "no-cache" });
          if (!r.ok) continue;
          const d = await r.json();
          const entries = Array.isArray(d) ? d : (d.entries || []);
          const topicTitle = T(`topic.${topic}.title`, l);
          entries.forEach((e, i) => {
            const num = e.number != null && e.number !== "" ? String(e.number) : "";
            const title = (!num || /^\d+$/.test(num) ? [e.title] : [num, e.title]).filter(Boolean).join(". ");
            items.push({ topic, i, title, topicTitle, hay: norm(`${title} ${num} ${topicTitle} ${e.part || ""}`) });
          });
          break;
        } catch (err) { /* тема не загрузилась — без неё */ }
      }
    }));
    theoryIndex = { lang: l, items };
    return items;
  }
  function calcIndex() {
    const out = [];
    document.querySelectorAll(".group-content:not([data-group=\"home\"]) .calc-switcher button[data-calc]").forEach((b) => {
      const id = b.dataset.calc;
      const g = b.closest(".group-content").dataset.group;
      const names = ["ru", "en"].map((l) => calcTitle(id, l));
      const syn = ["ru", "en"].map((l) => { const s = T(`search.syn.${id}`, l); return s.startsWith("[[") ? "" : s; }).join(", ");
      out.push({ id, group: g, title: calcTitle(id), groupTitle: T(`app.groups.${g}`), names: names.map(norm), syn: norm(syn) });
    });
    return out;
  }
  function score(item, words, phrase) {
    const names = item.names.join(" | ");
    const hay = `${names} | ${item.syn}`;
    if (!words.every((w) => hay.includes(w))) return 0;
    if (item.names.some((n) => n.startsWith(phrase))) return 100;
    if (item.names.some((n) => n.includes(phrase))) return 80;
    if (words.every((w) => names.includes(w))) return 60;
    return 40;
  }
  async function search(q) {
    const phrase = norm(q);
    if (!phrase) return { calcs: [], theory: [], exam: false };
    const words = phrase.split(" ");
    const calcs = calcIndex().map((c) => ({ c, s: score(c, words, phrase) })).filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s).slice(0, 8).map((x) => x.c);
    let theory = [];
    try {
      theory = (await loadTheory(lang())).filter((t) => words.every((w) => t.hay.includes(w)))
        .sort((a, b) => (norm(a.title).startsWith(phrase) ? 0 : 1) - (norm(b.title).startsWith(phrase) ? 0 : 1)).slice(0, 8);
    } catch (e) { /* без теории */ }
    const examHay = norm(`${T("app.groups.exam", "ru")} ${T("app.groups.exam", "en")} ${T("search.syn.exam", "ru")} ${T("search.syn.exam", "en")}`);
    return { calcs, theory, exam: words.every((w) => examHay.includes(w)) };
  }

  /* ------------------------------ открыть ------------------------------- */
  function openTheory(topic, i) {
    if (!window.ShipHelperHome) return;
    window.ShipHelperHome.openGroup("theory");
    const ref = document.querySelector('#theory-mode-switch [data-mode="book"]');
    if (ref && !ref.classList.contains("active")) ref.click();
    const sel = document.getElementById("theory-topic-select");
    if (sel && sel.value !== topic) { sel.value = topic; sel.dispatchEvent(new Event("change")); }
    const id = `th-${topic}-${i}`;
    let tries = 0;
    (function wait() {
      const el = document.getElementById(id);
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      if (++tries < 50) setTimeout(wait, 100);
    })();
  }

  /* -------------------------------- окно -------------------------------- */
  let modal, input, list, active = 0, results = [], seq = 0;
  function buildModal() {
    modal = document.createElement("div");
    modal.className = "search-backdrop";
    modal.hidden = true;
    modal.innerHTML = `<div class="search-modal" role="dialog" aria-modal="true">
      <div class="search-input-row">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
        <input type="search" class="search-input" autocomplete="off" spellcheck="false">
        <kbd class="search-esc">Esc</kbd>
      </div>
      <div class="search-results" role="listbox"></div>
    </div>`;
    document.body.appendChild(modal);
    input = modal.querySelector(".search-input");
    list = modal.querySelector(".search-results");
    modal.addEventListener("click", (e) => {
      if (e.target === modal || e.target.closest(".search-esc")) { close(); return; }
      const r = e.target.closest("[data-res]");
      if (r) choose(Number(r.dataset.res));
    });
    input.addEventListener("input", () => render());
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (e.key === "Enter") { e.preventDefault(); choose(active); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    });
  }
  function move(d) {
    if (!results.length) return;
    active = (active + d + results.length) % results.length;
    list.querySelectorAll("[data-res]").forEach((el) => el.classList.toggle("active", Number(el.dataset.res) === active));
    const el = list.querySelector(".active");
    if (el) el.scrollIntoView({ block: "nearest" });
  }
  function choose(i) {
    const r = results[i];
    if (!r) return;
    close();
    if (r.kind === "calc") openCalc(r.id);
    else if (r.kind === "theory") openTheory(r.topic, r.i);
    else if (r.kind === "exam" && window.ShipHelperHome) { window.ShipHelperHome.openGroup("exam"); window.scrollTo({ top: 0, behavior: "instant" }); }
  }
  function section(title, rows) {
    return rows.length ? `<div class="search-section">${esc(title)}</div>${rows.join("")}` : "";
  }
  function emptyState() {
    const favs = favorites(), rec = recent();
    results = [];
    const row = (id) => { results.push({ kind: "calc", id }); return resRow(results.length - 1, calcTitle(id), T(`app.groups.${calcGroup(id)}`), isFav(id)); };
    const html = section(T("search.favorites"), favs.map(row)) + section(T("search.recent"), rec.filter((id) => !favs.includes(id)).map(row));
    return html || `<div class="search-hint">${esc(T("search.hint"))}</div>`;
  }
  function resRow(i, title, sub, fav) {
    return `<button type="button" class="search-row${i === active ? " active" : ""}" data-res="${i}" role="option">
      <span class="search-row-title">${fav ? '<span class="search-row-star">★</span>' : ""}${esc(title)}</span>
      <span class="search-row-sub">${esc(sub)}</span></button>`;
  }
  async function render() {
    const my = ++seq;
    const q = input.value;
    active = 0;
    if (!norm(q)) { list.innerHTML = emptyState(); return; }
    const r = await search(q);
    if (my !== seq) return;
    results = [];
    const calcRows = r.calcs.map((c) => { results.push({ kind: "calc", id: c.id }); return resRow(results.length - 1, c.title, c.groupTitle, isFav(c.id)); });
    const thRows = r.theory.map((t) => { results.push({ kind: "theory", topic: t.topic, i: t.i }); return resRow(results.length - 1, t.title, t.topicTitle, false); });
    const exRows = r.exam ? [(() => { results.push({ kind: "exam" }); return resRow(results.length - 1, T("app.groups.exam"), T("search.exam_sub"), false); })()] : [];
    const html = section(T("search.calcs"), calcRows) + section(T("search.theory"), thRows) + section(T("search.exams"), exRows);
    list.innerHTML = html || `<div class="search-hint">${esc(T("search.nothing", null, { q: q.trim() }))}</div>`;
  }
  function open() {
    if (!modal) buildModal();
    input.placeholder = T("search.placeholder");
    modal.querySelector(".search-esc").title = T("search.close");
    modal.hidden = false;
    document.documentElement.classList.add("search-open");
    input.value = "";
    render();
    setTimeout(() => input.focus(), 0);
    loadTheory(lang()).catch(() => {});
  }
  function close() {
    if (!modal) return;
    modal.hidden = true;
    document.documentElement.classList.remove("search-open");
  }

  document.addEventListener("keydown", (e) => {
    const k = (e.key || "").toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === "k" || k === "л")) { e.preventDefault(); open(); return; }
    if (k === "/" && !e.ctrlKey && !e.metaKey && !/^(input|textarea|select)$/i.test((e.target.tagName || "")) && !(e.target.isContentEditable)) {
      if (modal && !modal.hidden) return;
      e.preventDefault(); open();
    }
  });
  document.addEventListener("click", (e) => { if (e.target.closest("[data-open-search]")) open(); });
  document.addEventListener("shiphelper:langchange", () => { theoryIndex = null; syncStars(); });

  function start() {
    window.ShipHelperI18n.preloadI18n().then(() => requestAnimationFrame(addStars));
    // часть карточек достраивается позже (после загрузки модулей) — повторная проверка
    setTimeout(addStars, 1500);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else setTimeout(start, 0);

  window.ShipHelperSearch = { open, close, favorites, recent, isFav, toggleFav, setFavorites, calcTitle, calcGroup, _search: search };
})();
