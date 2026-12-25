/* «Устройство судна» (группа «Инструменты»): три чертежа с пронумерованными
   элементами и пояснениями. Данные — ship/construction.json, собирает
   tools/ship/build.py (чертежи + тексты RU/EN). Нажатие на номер на чертеже
   подсвечивает элемент и пояснение под чертежом, и наоборот. */
(function () {
  "use strict";
  const page = document.querySelector('.calc-page[data-calc="ship-construction"]');
  if (!page) return;
  const TAB_KEY = "shiphelper-ship-construction-tab";
  const $ = (id) => document.getElementById(id);
  const lang = () => (document.documentElement.lang === "en" ? "en" : "ru");
  const t = (k) => (window.ShipHelperI18n ? window.ShipHelperI18n.t(k, lang()) : k);
  let data = null, loading = null, cur = null, sel = null;

  try { cur = localStorage.getItem(TAB_KEY); } catch (e) {}

  function load() {
    if (data) return Promise.resolve(data);
    if (!loading) {
      loading = fetch("ship/construction.json?v=65", { cache: "no-cache" })
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then((d) => (data = d))
        .catch((e) => { loading = null; throw e; });
    }
    return loading;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function drawingById(id) {
    return data.drawings.find((d) => d.id === id) || data.drawings[0];
  }

  function render() {
    if (!data) return;
    const L = lang(), li = L === "en" ? 1 : 0;
    const d = drawingById(cur);
    cur = d.id; sel = null;

    const tabs = $("sc-tabs");
    tabs.replaceChildren(...data.drawings.map((x) => {
      const b = el("button", x.id === cur ? "active" : "", x.title[li]);
      b.type = "button";
      b.addEventListener("click", () => {
        if (cur === x.id) return;
        cur = x.id;
        try { localStorage.setItem(TAB_KEY, cur); } catch (e) {}
        render();
        if (window.shPlayFadeIn) window.shPlayFadeIn($("sc-body"));
      });
      return b;
    }));

    $("sc-caption").textContent = d.caption[li];
    $("sc-zoom").textContent = t($("sc-fig").classList.contains("zoom") ? "sc.zoom_out" : "sc.zoom");
    $("sc-intro").textContent = d.intro[li];
    $("sc-foot").textContent = d.foot[li];
    const fig = $("sc-fig");
    fig.innerHTML = d.svg[L] || d.svg.ru;                     // свой файл приложения, не пользовательские данные
    const svg = fig.querySelector("svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", d.caption[li]);
    fig.scrollLeft = 0;

    const list = $("sc-list");
    list.replaceChildren(...d.items.map((it) => {
      const row = el("li", "sc-item");
      row.id = "sc-item-" + it.n;
      row.dataset.n = it.n;
      row.tabIndex = 0;
      const num = el("b", "sc-num", String(it.n));
      const body = el("div", "sc-text");
      const name = el("div", "sc-name", it[L][0]);
      if (L === "ru") name.append(el("i", "sc-term", it.en[0]));
      body.append(name, el("p", "sc-desc", it[L][1]));
      row.append(num, body);
      row.addEventListener("click", () => select(it.n, "list"));
      row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(it.n, "list"); } });
      return row;
    }));

    svg.querySelectorAll(".sc-co").forEach((g) => {
      g.addEventListener("click", () => select(+g.dataset.n, "fig"));
    });
  }

  function select(n, from) {
    const fig = $("sc-fig");
    sel = sel === n && from === "fig" ? null : n;
    fig.classList.toggle("has-sel", sel != null);
    fig.querySelectorAll(".sc-co").forEach((g) => g.classList.toggle("on", +g.dataset.n === sel));
    $("sc-list").querySelectorAll(".sc-item").forEach((r) => r.classList.toggle("on", +r.dataset.n === sel));
    if (sel == null) return;
    if (from === "fig") {
      const row = $("sc-item-" + sel);
      if (row) row.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else {
      const g = fig.querySelector('.sc-co[data-n="' + sel + '"]');
      if (!g) return;
      // чертёж на телефоне шире экрана — докрутить его к выбранной выноске
      const fr = fig.getBoundingClientRect(), gr = g.getBoundingClientRect();
      if (gr.left < fr.left || gr.right > fr.right) {
        fig.scrollTo({ left: fig.scrollLeft + (gr.left + gr.width / 2) - (fr.left + fr.width / 2), behavior: "smooth" });
      }
      if (fr.bottom < 70 || fr.top > window.innerHeight - 70) fig.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function show() {
    if (page.hidden) return;
    load().then(render).catch(() => {
      $("sc-intro").textContent = t("app.calc_error");
    });
  }

  const zoom = $("sc-zoom");
  zoom.addEventListener("click", () => {
    const fig = $("sc-fig");
    const on = !fig.classList.contains("zoom");
    // крупнее: чертёж в натуральную величину, прокрутка в сторону; точка выбранного остаётся в центре
    const rel = fig.scrollWidth > fig.clientWidth ? (fig.scrollLeft + fig.clientWidth / 2) / fig.scrollWidth : 0.5;
    fig.classList.toggle("zoom", on);
    zoom.setAttribute("aria-pressed", on ? "true" : "false");
    zoom.textContent = t(on ? "sc.zoom_out" : "sc.zoom");
    fig.scrollLeft = Math.max(0, rel * fig.scrollWidth - fig.clientWidth / 2);
  });

  new MutationObserver(show).observe(page, { attributes: true, attributeFilter: ["hidden"] });
  document.addEventListener("shiphelper:langchange", () => { if (data) render(); });
  show();
})();
