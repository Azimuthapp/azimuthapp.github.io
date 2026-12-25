/*
 * AZIMUTH Navigator 2.1 — экраны: место по светилам (звёзды, планеты, Солнце, Луна),
 * сумерки и восход, крюйс-пеленг, гайд по секстану.
 *
 * Расчёт — только в core/*.py через Pyodide (star_sight, twilight, running_fix).
 * Здесь — сбор полей, вывод результата и схемы (SVG) по числам из расчёта.
 * Тот же порядок, что в js/navigator2.js; обёрнуто в IIFE.
 */
(function () {
  const { t } = window.ShipHelperI18n;
  const { callCore } = window.ShipHelperPy;
  const C = window.AzimuthCalc;
  const $ = (id) => document.getElementById(id);
  const lang = () => document.documentElement.lang || "ru";
  const T = (key, params) => t(key, lang(), params);
  const num = (id) => parseFloat(String($(id).value).replace(",", "."));
  const fmt = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : "—");
  const deg3 = (n) => String(Math.round(((n % 360) + 360) % 360) % 360).padStart(3, "0");
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const svgWrap = (w, h, body) =>
    `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" role="img" font-family="Inter, sans-serif">${body}</svg>`;

  function svgColors() {
    const light = document.documentElement.dataset.theme === "light";
    return light
      ? { gold: "#9a7428", red: "#c62828", green: "#059669", amber: "#b45309", blue: "#1d6fb8", dim: "rgba(16,22,42,.22)", txt: "#4b5573", bg: "#eef1f7", ink: "#1b2333" }
      : { gold: "#e3c07f", red: "#ef4444", green: "#34d399", amber: "#f5b942", blue: "#60a5fa", dim: "rgba(148,163,196,.28)", txt: "#8b96b8", bg: "#070a11", ink: "#e6ebf5" };
  }

  /* ------------------------- общие кирпичики ------------------------- */
  function setResult(prefix, n, label, value, detail, cls) {
    $(prefix + "-label" + n).textContent = label;
    const v = $(prefix + "-value" + n);
    v.textContent = value;
    v.classList.remove("n2-ok", "n2-bad", "n2-warn");
    if (cls) v.classList.add(cls);
    $(prefix + "-detail" + n).textContent = detail || "";
    $(prefix + "-box" + n).classList.add("visible");
  }
  const hideBox = (prefix, n) => $(prefix + "-box" + n).classList.remove("visible");
  function status(prefix, text, kind) {
    const el = $(prefix + "-status");
    el.hidden = !text;
    el.className = "n2-status" + (kind ? " " + kind : "");
    el.textContent = text || "";
  }
  function showSteps(prefix, steps) {
    C.renderSteps($(prefix + "-steps-list"), steps);
    $(prefix + "-steps-box").classList.add("visible");
  }
  function figure(prefix, svg) {
    const el = $(prefix + "-figure");
    if (!el) return;
    el.innerHTML = svg;
    el.hidden = !svg;
  }
  function table(prefix, html) {
    const el = $(prefix + "-table");
    if (!el) return;
    el.innerHTML = html || "";
    el.hidden = !html;
  }
  function wire(prefix, boxes, run) {
    const btn = $(prefix + "-calc-btn");
    if (!btn) return;
    C.wireStepsToggle(prefix + "-steps-toggle", prefix + "-steps-list");
    let last = null;
    btn.addEventListener("click", async () => {
      C.setBtnBusy(btn, true);
      try {
        last = await run();
      } catch (err) {
        last = null;
        setResult(prefix, 1, C.translateError(err), "—", "");
        for (let i = 2; i <= boxes; i++) hideBox(prefix, i);
        status(prefix, "", "");
        table(prefix, "");
        $(prefix + "-steps-box").classList.remove("visible");
        figure(prefix, "");
      } finally {
        C.setBtnBusy(btn, false);
      }
    });
    const redraw = () => { if (last && last.redraw) last.redraw(); };
    document.addEventListener("shiphelper:langchange", redraw);
    new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  /** Координата из полей «градусы / минуты / N-S (E-W)». Пусто → null. */
  function coord(prefix) {
    const dRaw = String($(prefix + "-d").value).trim();
    const mRaw = String($(prefix + "-m").value).trim();
    if (dRaw === "" && mRaw === "") return null;
    const d = parseFloat(dRaw.replace(",", ".")) || 0;
    const m = parseFloat(mRaw.replace(",", ".")) || 0;
    const h = $(prefix + "-h").value;
    const v = Math.abs(d) + Math.abs(m) / 60;
    return h === "S" || h === "W" ? -v : v;
  }
  function fmtCoord(v, pos, neg) {
    const a = Math.abs(v);
    let d = Math.floor(a);
    let m = Math.round((a - d) * 600) / 10;
    if (m >= 60) { d += 1; m = 0; }
    return `${d}°${m.toFixed(1).padStart(4, "0")}′ ${v >= 0 ? pos : neg}`;
  }
  const fmtLat = (v) => fmtCoord(v, "N", "S");
  const fmtLon = (v) => fmtCoord(v, "E", "W");
  const nm = () => T("n2.common.nm");

  /* ================================================================ */
  /* Место по звёздам и планетам                                       */
  /* ================================================================ */
  const SF_KEY = "shiphelper-calc-star-fix";
  const SF_FIELDS = ["sf-lat-d", "sf-lat-m", "sf-lat-h", "sf-lon-d", "sf-lon-m", "sf-lon-h", "sf-course", "sf-speed",
    "sf-date", "sf-fix-time", "sf-eye", "sf-ic", "sf-temp", "sf-press"];
  const SF_EXAMPLE = [
    { body: "vega", time: "19:18:40", d: "36", m: "31.2", limb: "lower" },
    { body: "capella", time: "19:21:05", d: "32", m: "12.3", limb: "lower" },
    { body: "saturn", time: "19:23:30", d: "45", m: "36.1", limb: "lower" },
  ];
  let bodies = [];
  let bodyByKey = {};

  function bodyLabel(b) {
    const name = lang() === "en" ? b.en : b.ru;
    return b.kind === "star" ? `${b.number}. ${name}` : name;
  }
  const bodyName = (key) => (bodyByKey[key] ? (lang() === "en" ? bodyByKey[key].en : bodyByKey[key].ru) : key);

  function fillBodySelect(sel, value) {
    const groups = [["sun", "n21.sf.kind_sun"], ["moon", "n21.sf.kind_moon"], ["planet", "n21.sf.kind_planet"], ["star", "n21.sf.kind_star"]];
    sel.innerHTML = "";
    for (const [kind, key] of groups) {
      const items = bodies.filter((b) => b.kind === kind);
      if (!items.length) continue;
      const og = document.createElement("optgroup");
      og.label = T(key);
      for (const b of items) {
        const o = document.createElement("option");
        o.value = b.key;
        o.textContent = bodyLabel(b) + (b.kind === "star" && b.mag != null ? `  (${b.mag.toFixed(1)}ᵐ)` : "");
        og.appendChild(o);
      }
      sel.appendChild(og);
    }
    if (!bodies.length) {
      const o = document.createElement("option");
      o.value = value || "";
      o.textContent = value || "…";
      sel.appendChild(o);
    }
    sel.value = value || sel.value;
  }

  function sightRow(data) {
    const row = document.createElement("div");
    row.className = "n21-sight";
    row.innerHTML = `
      <div class="n21-sight-head"><span class="n21-sight-n"></span>
        <button type="button" class="n21-sight-remove" aria-label="×">×</button></div>
      <div class="n21-sight-grid">
        <div class="field n21-sight-body"><label data-i18n="n21.sf.body">${esc(T("n21.sf.body"))}</label><select class="sf-body"></select></div>
        <div class="field"><label data-i18n="n21.sf.time">${esc(T("n21.sf.time"))}</label><input type="time" step="1" class="sf-time"></div>
        <div class="field"><label data-i18n="n21.sf.hs">${esc(T("n21.sf.hs"))}</label>
          <div class="n21-coord"><input type="number" class="sf-hd" min="0" max="90" step="1" inputmode="numeric"><span>°</span>
          <input type="number" class="sf-hm" min="0" max="59.9" step="0.1" inputmode="decimal"><span>′</span></div></div>
        <div class="field sf-limb-field"><label data-i18n="n21.sf.limb">${esc(T("n21.sf.limb"))}</label>
          <select class="sf-limb"><option value="lower" data-i18n="n21.sf.limb_lower">${esc(T("n21.sf.limb_lower"))}</option><option value="upper" data-i18n="n21.sf.limb_upper">${esc(T("n21.sf.limb_upper"))}</option></select></div>
      </div>`;
    const sel = row.querySelector(".sf-body");
    fillBodySelect(sel, data.body);
    row.querySelector(".sf-time").value = data.time || "";
    row.querySelector(".sf-hd").value = data.d ?? "";
    row.querySelector(".sf-hm").value = data.m ?? "";
    row.querySelector(".sf-limb").value = data.limb || "lower";
    const syncLimb = () => {
      const k = sel.value;
      row.querySelector(".sf-limb-field").hidden = !(k === "sun" || k === "moon");
    };
    sel.addEventListener("change", syncLimb);
    syncLimb();
    row.querySelector(".n21-sight-remove").addEventListener("click", () => {
      row.remove();
      renumber();
      sfSave();
    });
    return row;
  }
  function renumber() {
    const rows = [...$("sf-sights").children];
    rows.forEach((r, i) => { r.querySelector(".n21-sight-n").textContent = T("n21.sf.sight_n", { n: i + 1 }); });
    $("sf-add").hidden = rows.length >= 6;
    rows.forEach((r) => { r.querySelector(".n21-sight-remove").hidden = rows.length <= 1; });
  }
  function readRows() {
    return [...$("sf-sights").children].map((r) => ({
      body: r.querySelector(".sf-body").value,
      time: r.querySelector(".sf-time").value,
      d: r.querySelector(".sf-hd").value,
      m: r.querySelector(".sf-hm").value,
      limb: r.querySelector(".sf-limb").value,
    }));
  }
  function setRows(rows) {
    const box = $("sf-sights");
    box.innerHTML = "";
    rows.forEach((d) => box.appendChild(sightRow(d)));
    renumber();
  }
  function sfSave() {
    try {
      const fields = {};
      SF_FIELDS.forEach((id) => { fields[id] = $(id).value; });
      localStorage.setItem(SF_KEY, JSON.stringify({ v: 1, fields, rows: readRows() }));
    } catch (e) { /* приватный режим */ }
  }
  function sfLoad() {
    try {
      const s = JSON.parse(localStorage.getItem(SF_KEY) || "null");
      if (s && s.v === 1) return s;
    } catch (e) { /* ничего */ }
    return null;
  }

  function sfFigure(r) {
    const c = svgColors();
    const W = 460, H = 460, cx = W / 2, cy = H / 2;
    const dn = r.fixed ? r.distance_nm * Math.cos(r.bearing_deg * Math.PI / 180) : 0;
    const de = r.fixed ? r.distance_nm * Math.sin(r.bearing_deg * Math.PI / 180) : 0;
    let span = Math.max(4, r.fixed ? r.distance_nm : 0, ...r.sights.map((x) => Math.abs(x.p))) * 1.45;
    const nice = [5, 10, 15, 20, 30, 40, 60, 80, 100, 150, 200, 300, 500];
    span = nice.find((v) => v >= span) || Math.ceil(span / 100) * 100;
    const sc = 200 / span;
    const P = (e, n) => [cx + e * sc, cy - n * sc];
    let s = `<rect x="0" y="0" width="${W}" height="${H}" rx="14" fill="${c.bg}"/>`;
    const step = span / 4;
    for (let k = -4; k <= 4; k++) {
      const v = k * step;
      s += `<line x1="${cx + v * sc}" y1="20" x2="${cx + v * sc}" y2="${H - 20}" stroke="${c.dim}" stroke-width="${k ? 0.6 : 1}"/>`;
      s += `<line x1="20" y1="${cy - v * sc}" x2="${W - 20}" y2="${cy - v * sc}" stroke="${c.dim}" stroke-width="${k ? 0.6 : 1}"/>`;
    }
    s += `<text x="${W - 24}" y="${cy - 6}" text-anchor="end" fill="${c.txt}" font-size="11">${fmt(span, 0)} ${esc(nm())}</text>`;
    s += `<text x="${cx + 6}" y="32" fill="${c.txt}" font-size="12">N</text>`;
    const palette = [c.gold, c.blue, c.green, c.amber, "#c084fc", "#f472b6"];
    const labels = [];
    s += `<clipPath id="sfclip"><rect x="20" y="20" width="${W - 40}" height="${H - 40}"/></clipPath><g clip-path="url(#sfclip)">`;
    r.sights.forEach((x, i) => {
      const col = palette[i % palette.length];
      const a = x.zn * Math.PI / 180;
      const ue = Math.sin(a), un = Math.cos(a);
      const [ix, iy] = P(ue * x.p, un * x.p);
      const L = span * 2.2;
      const [x1, y1] = P(ue * x.p - un * L, un * x.p + ue * L);
      const [x2, y2] = P(ue * x.p + un * L, un * x.p - ue * L);
      const [ax, ay] = P(ue * span * 0.95, un * span * 0.95);
      s += `<line x1="${cx}" y1="${cy}" x2="${ax}" y2="${ay}" stroke="${col}" stroke-width="1" stroke-dasharray="3 5" opacity=".7"/>`;
      s += `<line x1="${cx}" y1="${cy}" x2="${ix}" y2="${iy}" stroke="${col}" stroke-width="2"/>`;
      s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="2.6" stroke-linecap="round"/>`;
      // Подпись светила — на линии азимута, там, где дальше от места и от уже стоящих подписей
      const [fx0, fy0] = P(de, dn);
      const cand = [0.8, 0.62, 0.92].map((k) => P(ue * span * k, un * span * k));
      const score = ([qx, qy]) => Math.min(Math.hypot(qx - fx0, qy - fy0) * (r.fixed ? 1 : 0) + (r.fixed ? 0 : 999),
        ...labels.map(([ox, oy]) => Math.hypot(qx - ox, qy - oy)));
      const [lx, ly] = cand.reduce((b, q) => (score(q) > score(b) + 8 ? q : b));
      labels.push([lx, ly]);
      s += `<text x="${lx}" y="${ly}" text-anchor="middle" fill="${col}" font-size="12" font-weight="600">${esc(bodyName(x.body))}</text>`;
    });
    s += "</g>";
    s += `<path d="M${cx - 7} ${cy} L${cx + 7} ${cy} M${cx} ${cy - 7} L${cx} ${cy + 7}" stroke="${c.ink}" stroke-width="1.6"/>`;
    s += `<text x="${cx - 10}" y="${cy + 18}" text-anchor="end" fill="${c.txt}" font-size="11">${esc(T("n21.sf.fig_dr"))}</text>`;
    if (r.fixed) {
      const [fx, fy] = P(de, dn);
      s += `<line x1="${cx}" y1="${cy}" x2="${fx}" y2="${fy}" stroke="${c.ink}" stroke-width="1" stroke-dasharray="4 3"/>`;
      s += `<circle cx="${fx}" cy="${fy}" r="7" fill="none" stroke="${c.red}" stroke-width="2.2"><animate attributeName="r" values="6;10;6" dur="1.8s" repeatCount="indefinite"/></circle>`;
      s += `<circle cx="${fx}" cy="${fy}" r="2.5" fill="${c.red}"/>`;
      // «место» — в ту из четырёх сторон, где дальше всего до подписей светил
      const opts = [[12, -10, "start"], [12, 20, "start"], [-12, -10, "end"], [-12, 20, "end"]];
      const far = ([ox, oy, an]) => { const tx = fx + ox + (an === "start" ? 14 : -14); const ty = fy + oy - 4;
        return Math.min(999, ...labels.map(([qx, qy]) => Math.hypot(tx - qx, ty - qy)), Math.hypot(tx - cx, ty - cy)); };
      const [ox, oy, an] = opts.reduce((b, q) => (far(q) > far(b) ? q : b));
      s += `<text x="${fx + ox}" y="${fy + oy}" text-anchor="${an}" fill="${c.red}" font-size="12" font-weight="600">${esc(T("n21.sf.fig_fix"))}</text>`;
    }
    return svgWrap(W, H, s);
  }

  function sfTable(r) {
    // Ho и Hc — в одной ячейке (Hc строкой ниже), «к светилу / от светила» — под величиной переноса:
    // так таблица помещается в ширину телефона без прокрутки вбок
    const head = `<th>${esc(T("n21.sf.col_body"))}</th><th>${esc(T("n21.sf.col_ho"))}<span class="n21-sub">${esc(T("n21.sf.col_hc"))}</span></th>`
      + `<th>${esc(T("n21.sf.col_p"))}</th><th>${esc(T("n21.sf.col_zn"))}${r.fixed && r.sights.length > 2 ? `<span class="n21-sub">${esc(T("n21.sf.col_res"))}</span>` : ""}</th>`;
    const dm = (v) => { const a = Math.abs(v); const d = Math.floor(a); return `${v < 0 ? "−" : ""}${d}°${((a - d) * 60).toFixed(1)}′`; };
    const rows = r.sights.map((x) => `<tr><td>${esc(bodyName(x.body))}<span class="n21-sub">${esc(x.time.slice(11))}</span></td>`
      + `<td>${dm(x.ho)}<span class="n21-sub">${dm(x.hc)}</span></td>`
      + `<td>${fmt(Math.abs(x.p), 1)}′<span class="n21-sub">${esc(T(x.p >= 0 ? "n21.sf.towards" : "n21.sf.away"))}</span></td><td>${deg3(x.zn)}°${r.fixed && r.sights.length > 2 ? `<span class="n21-sub">${fmt(Math.abs(x.residual), 1)}′</span>` : ""}</td></tr>`).join("");
    return `<table class="n21-table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  }

  async function loadBodies() {
    if (bodies.length) return;
    bodies = await callCore("core.star_sight", "list_bodies", []);
    bodyByKey = {};
    const ruEn = {};
    bodies.forEach((b) => { bodyByKey[b.key] = b; ruEn[b.ru] = b.en; });
    window.AzimuthBodyNamesEN = ruEn;
  }
  function refreshSelects() {
    [...$("sf-sights").querySelectorAll(".sf-body")].forEach((sel) => {
      const v = sel.value;
      fillBodySelect(sel, v);
      sel.dispatchEvent(new Event("change"));
    });
  }

  function setupStarFix() {
    if (!$("sf-sights")) return;
    const saved = sfLoad();
    if (saved) SF_FIELDS.forEach((id) => { if (saved.fields[id] != null && $(id)) $(id).value = saved.fields[id]; });
    setRows(saved && saved.rows && saved.rows.length ? saved.rows : SF_EXAMPLE);
    const page = $("sf-sights").closest(".calc-page");
    page.addEventListener("input", sfSave);
    page.addEventListener("change", sfSave);
    $("sf-add").addEventListener("click", () => {
      const rows = readRows();
      const last = rows[rows.length - 1] || {};
      $("sf-sights").appendChild(sightRow({ body: "", time: last.time || "", d: "", m: "", limb: "lower" }));
      renumber();
      sfSave();
    });
    $("sf-reset")?.addEventListener("click", () => {
      try { localStorage.removeItem(SF_KEY); } catch (e) { /* ничего */ }
      location.reload();
    });

    const whenReady = async () => {
      try {
        await loadBodies();
        refreshSelects();
      } catch (e) { /* модуль ещё не загружен — заполнится при первом расчёте */ }
    };
    if (window.__azReady) whenReady();
    else document.addEventListener("shiphelper:ready", whenReady, { once: true });
    document.addEventListener("shiphelper:langchange", () => {
      if (!bodies.length) { renumber(); return; }
      const rows = readRows();
      setRows(rows);
    });
    // строки наблюдений могут собраться из сохранённых данных раньше, чем загрузились тексты
    window.ShipHelperI18n.preloadI18n?.().then(() => {
      $("sf-sights").querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = T(el.dataset.i18n); });
      renumber();
    });

    // Подбор звёзд
    $("sf-finder-btn").addEventListener("click", async () => {
      const out = $("sf-finder-out");
      const btn = $("sf-finder-btn");
      C.setBtnBusy(btn, true);
      try {
        await loadBodies();
        const lat = coord("sf-lat"), lon = coord("sf-lon");
        const when = `${$("sf-date").value}T${$("sf-fix-time").value || "00:00"}`;
        const r = await callCore("core.star_sight", "visible_bodies", [when, lat, lon, 15, 70]);
        const draw = () => {
          let html = "";
          const sunAlt = r.sun_altitude;
          const sky = sunAlt > -3 ? "n21.sf.sky_day" : sunAlt > -12 ? "n21.sf.sky_twilight" : "n21.sf.sky_night";
          html += `<p class="n21-sky ${sunAlt > -3 || sunAlt < -12 ? "warn" : "ok"}">${esc(T(sky, { h: fmt(sunAlt, 1) }))}</p>`;
          if (r.triple.length === 3) {
            html += `<div class="n21-triple"><span>${esc(T("n21.sf.triple"))}</span> <b>${r.triple.map((k) => esc(bodyName(k))).join(" · ")}</b>
              <button type="button" class="btn-secondary n21-use-triple">${esc(T("n21.sf.use_triple"))}</button></div>`;
          }
          html += `<table class="n21-table"><thead><tr><th>${esc(T("n21.sf.col_body"))}</th><th>${esc(T("n21.sf.col_mag"))}</th><th>${esc(T("n21.sf.col_alt"))}</th><th>${esc(T("n21.sf.col_zn"))}</th></tr></thead><tbody>`;
          html += r.bodies.slice(0, 14).map((b) => `<tr class="${r.triple.includes(b.key) ? "is-pick" : ""}"><td>${esc(bodyLabel(b))}</td><td>${fmt(b.mag, 1)}</td><td>${fmt(b.alt, 0)}°</td><td>${deg3(b.zn)}°</td></tr>`).join("");
          html += "</tbody></table>";
          if (!r.bodies.length) html += `<p class="section-caption">${esc(T("n21.sf.none_visible"))}</p>`;
          out.innerHTML = html;
          out.querySelector(".n21-use-triple")?.addEventListener("click", () => {
            const time = $("sf-fix-time").value || "";
            setRows(r.triple.map((k) => ({ body: k, time, d: "", m: "", limb: "lower" })));
            sfSave();
            $("sf-sights").scrollIntoView({ behavior: "smooth", block: "start" });
          });
        };
        draw();
        document.addEventListener("shiphelper:langchange", draw, { once: true });
      } catch (err) {
        out.innerHTML = `<p class="n2-status bad">${esc(C.translateError(err))}</p>`;
      } finally {
        C.setBtnBusy(btn, false);
      }
    });

    wire("sf", 2, async () => {
      await loadBodies();
      const date = $("sf-date").value;
      const sights = readRows().map((x) => ({
        body: x.body,
        time: date && x.time ? `${date}T${x.time.length === 5 ? x.time + ":00" : x.time}` : "",
        hs: (parseFloat(String(x.d).replace(",", ".")) || 0) + (parseFloat(String(x.m).replace(",", ".")) || 0) / 60,
        limb: x.limb,
      }));
      if (sights.some((x) => !x.time || !x.body)) throw new Error("ValueError: err.common.empty_field");
      if (readRows().some((x) => String(x.d).trim() === "" && String(x.m).trim() === "")) throw new Error("ValueError: err.common.empty_field");
      const fixTime = $("sf-fix-time").value ? `${date}T${$("sf-fix-time").value.length === 5 ? $("sf-fix-time").value + ":00" : $("sf-fix-time").value}` : null;
      const lat = coord("sf-lat"), lon = coord("sf-lon");
      if (lat == null || lon == null) throw new Error("ValueError: err.common.empty_field");
      const r = await callCore("core.star_sight", "celestial_fix", [
        sights, lat, lon, fixTime, num("sf-course") || 0, num("sf-speed") || 0,
        num("sf-eye") || 0, num("sf-ic") || 0, Number.isFinite(num("sf-temp")) ? num("sf-temp") : 10,
        Number.isFinite(num("sf-press")) ? num("sf-press") : 1010,
      ]);
      const draw = () => {
        if (r.fixed) {
          setResult("sf", 1, T("n21.sf.res_fix", { time: r.fix_time.slice(11, 16) }), `${fmtLat(r.latitude)}  ${fmtLon(r.longitude)}`,
            T("n21.sf.res_fix_detail", { d: fmt(r.distance_nm, 1), b: deg3(r.bearing_deg) }), "n2-ok");
          const q = r.rms_nm != null
            ? T("n21.sf.res_quality_rms", { rms: fmt(r.rms_nm, 1), cut: fmt(r.cut_deg, 0) })
            : T("n21.sf.res_quality_cut", { cut: fmt(r.cut_deg, 0) });
          const good = (r.cut_deg == null || r.cut_deg >= 30) && (r.rms_nm == null || r.rms_nm <= 3);
          setResult("sf", 2, T("n21.sf.res_quality"), T(good ? "n21.sf.quality_good" : "n21.sf.quality_poor"), q, good ? "n2-ok" : "n2-warn");
        } else {
          const x = r.sights[0];
          setResult("sf", 1, T("n21.sf.res_lop"), `${fmt(Math.abs(x.p), 1)}′ ${T(x.p >= 0 ? "n21.sf.towards" : "n21.sf.away")}`,
            T("n21.sf.res_lop_detail", { zn: deg3(x.zn) }), "n2-ok");
          hideBox("sf", 2);
        }
        const warn = r.warnings.map((k) => T(k)).join(" ");
        status("sf", warn || (r.fixed ? T("n21.sf.ok") : T("n21.sf.one_line")), warn ? "warn" : "ok");
        table("sf", sfTable(r));
        showSteps("sf", r.steps);
        figure("sf", sfFigure(r));
      };
      draw();
      return { redraw: draw };
    });
  }

  /* ================================================================ */
  /* Сумерки и восход                                                  */
  /* ================================================================ */
  const toMin = (hm) => (hm ? parseInt(hm.slice(0, 2), 10) * 60 + parseInt(hm.slice(3, 5), 10) : null);

  function tlFigure(r) {
    const c = svgColors();
    const W = 520, H = 250, x0 = 30, x1 = W - 30, y = 70, h = 46;
    const X = (m) => x0 + (m / 1440) * (x1 - x0);
    const tm = r.times;
    const night = "#0b1328", astro = "#18264a", naut = "#2a4377", civil = "#5b7fb8", day = document.documentElement.dataset.theme === "light" ? "#f2d184" : "#d9b45f";
    let s = `<rect x="0" y="0" width="${W}" height="${H}" rx="14" fill="${c.bg}"/>`;
    // фон: если полярный день/ночь — одна заливка
    let segs = [];
    if (r.polar === "day") segs = [[0, 1440, day]];
    else if (r.polar === "night") segs = [[0, 1440, tm.civil_dawn ? naut : night]];
    else {
      const pts = [
        [toMin(tm.astro_dawn), astro], [toMin(tm.naut_dawn), naut], [toMin(tm.civil_dawn), civil], [toMin(tm.sunrise), day],
        [toMin(tm.sunset), civil], [toMin(tm.civil_dusk), naut], [toMin(tm.naut_dusk), astro], [toMin(tm.astro_dusk), night],
      ];
      // Цвет до первого события — ночь (или глубже доступного уровня в белые ночи)
      let cur = tm.astro_dawn ? night : tm.naut_dawn ? astro : tm.civil_dawn ? naut : night;
      let from = 0;
      const ev = pts.filter((p) => p[0] != null).sort((a, b) => a[0] - b[0]);
      for (const [m, col] of ev) { segs.push([from, m, cur]); cur = col; from = m; }
      segs.push([from, 1440, cur]);
    }
    segs.forEach(([a, b, col]) => { if (b > a) s += `<rect x="${X(a)}" y="${y}" width="${X(b) - X(a)}" height="${h}" fill="${col}"/>`; });
    s += `<rect x="${x0}" y="${y}" width="${x1 - x0}" height="${h}" fill="none" stroke="${c.dim}" rx="6"/>`;
    for (let hr = 0; hr <= 24; hr += 3) {
      s += `<line x1="${X(hr * 60)}" y1="${y + h}" x2="${X(hr * 60)}" y2="${y + h + 6}" stroke="${c.txt}"/>`;
      s += `<text x="${X(hr * 60)}" y="${y + h + 20}" text-anchor="middle" fill="${c.txt}" font-size="11">${String(hr).padStart(2, "0")}</text>`;
    }
    // окна для звёзд
    [r.star_window_am, r.star_window_pm].forEach((w) => {
      if (!w || !w[0] || !w[1]) return;
      const a = toMin(w[0]), b = toMin(w[1]);
      s += `<rect x="${X(a)}" y="${y - 8}" width="${Math.max(3, X(b) - X(a))}" height="5" rx="2" fill="${c.gold}"/>`;
      s += `<text x="${(X(a) + X(b)) / 2}" y="${y - 14}" text-anchor="middle" fill="${c.gold}" font-size="11">★ ${w[0]}–${w[1]}</text>`;
    });
    // восход/заход
    const mark = (hm, label, col) => {
      if (!hm) return;
      const m = toMin(hm);
      s += `<line x1="${X(m)}" y1="${y}" x2="${X(m)}" y2="${y + h}" stroke="${col}" stroke-width="2"/>`;
      s += `<text x="${X(m)}" y="${y + h + 38}" text-anchor="middle" fill="${col}" font-size="12" font-weight="600">${esc(label)} ${hm}</text>`;
    };
    mark(tm.sunrise, "☀↑", c.gold);
    mark(tm.sunset, "☀↓", c.gold);
    if (r.noon && r.polar !== "night") {
      const m = toMin(r.noon);
      s += `<circle cx="${X(m)}" cy="${y + h / 2}" r="7" fill="#fff4cf" stroke="${c.gold}"/>`;
    }
    // Луна
    const my = y + h + 62;
    s += `<line x1="${x0}" y1="${my}" x2="${x1}" y2="${my}" stroke="${c.dim}" stroke-dasharray="3 4"/>`;
    const mr = toMin(tm.moonrise), ms = toMin(tm.moonset);
    const up = [];
    if (mr != null && ms != null) { if (mr < ms) up.push([mr, ms]); else { up.push([0, ms]); up.push([mr, 1440]); } }
    else if (mr != null) up.push([mr, 1440]);
    else if (ms != null) up.push([0, ms]);
    up.forEach(([a, b]) => { s += `<line x1="${X(a)}" y1="${my}" x2="${X(b)}" y2="${my}" stroke="#cbd5e1" stroke-width="4" stroke-linecap="round"/>`; });
    // диск Луны с фазой
    const k = r.moon_illumination / 100, waxing = r.moon_phase_angle < 180;
    const mx = x0 + 18, mcy = my + 30, R = 12;
    const rx = Math.max(0.01, Math.abs(1 - 2 * k) * R);
    const gib = k > 0.5;
    const sw1 = waxing ? 1 : 0, sw2 = waxing ? (gib ? 1 : 0) : (gib ? 0 : 1);
    s += `<circle cx="${mx}" cy="${mcy}" r="${R}" fill="#1f2937" stroke="${c.dim}"/>`;
    if (k > 0.005) s += `<path d="M${mx} ${mcy - R} A${R} ${R} 0 0 ${sw1} ${mx} ${mcy + R} A${rx} ${R} 0 0 ${sw2} ${mx} ${mcy - R} Z" fill="#e5e7eb"/>`;
    s += `<text x="${mx + 22}" y="${mcy + 4}" fill="${c.txt}" font-size="12">${esc(T("n21.tl.phase." + r.moon_phase))}, ${fmt(r.moon_illumination, 0)} %</text>`;
    s += `<text x="${x0}" y="${my - 6}" fill="${c.txt}" font-size="11">${esc(T("n21.tl.fig_moon"))}</text>`;
    s += `<text x="${x0}" y="${y - 30}" fill="${c.txt}" font-size="11">${esc(T("n21.tl.fig_time", { z: (r.zone >= 0 ? "+" : "") + r.zone }))}</text>`;
    return svgWrap(W, H, s);
  }

  function setupTwilight() {
    wire("tl", 2, async () => {
      const lat = coord("tl-lat"), lon = coord("tl-lon");
      if (lat == null || lon == null || !$("tl-date").value) throw new Error("ValueError: err.common.empty_field");
      const r = await callCore("core.twilight", "sun_moon_times", [$("tl-date").value, lat, lon, num("tl-zone") || 0]);
      const draw = () => {
        const tm = r.times;
        const dash = (v) => v || "—";
        if (r.polar === "day") setResult("tl", 1, T("n21.tl.res_sun"), T("n21.tl.polar_day"), T("n21.tl.noon_detail", { t: r.noon, h: fmt(r.noon_altitude, 1) }), "n2-warn");
        else if (r.polar === "night") setResult("tl", 1, T("n21.tl.res_sun"), T("n21.tl.polar_night"), T("n21.tl.noon_detail", { t: r.noon, h: fmt(r.noon_altitude, 1) }), "n2-warn");
        else setResult("tl", 1, T("n21.tl.res_sun"), `↑ ${dash(tm.sunrise)}   ↓ ${dash(tm.sunset)}`,
          T("n21.tl.sun_detail", { len: fmt(r.day_length_h, 1), t: r.noon, h: fmt(r.noon_altitude, 1) }), "n2-ok");
        const am = r.star_window_am, pm = r.star_window_pm;
        const win = (w) => (w && w[0] && w[1] ? `${w[0]}–${w[1]}` : "—");
        setResult("tl", 2, T("n21.tl.res_stars"), `${win(am)}  ·  ${win(pm)}`, T("n21.tl.stars_detail"), am || pm ? "n2-ok" : "n2-warn");
        const rows = [
          ["astro_dawn", "n21.tl.ev.astro_dawn"], ["naut_dawn", "n21.tl.ev.naut_dawn"], ["civil_dawn", "n21.tl.ev.civil_dawn"],
          ["sunrise", "n21.tl.ev.sunrise"], ["__noon", "n21.tl.ev.noon"], ["sunset", "n21.tl.ev.sunset"],
          ["civil_dusk", "n21.tl.ev.civil_dusk"], ["naut_dusk", "n21.tl.ev.naut_dusk"], ["astro_dusk", "n21.tl.ev.astro_dusk"],
          ["moonrise", "n21.tl.ev.moonrise"], ["moonset", "n21.tl.ev.moonset"],
        ];
        const html = `<table class="n21-table n21-times"><tbody>${rows.map(([k, key]) => {
          const v = k === "__noon" ? `${r.noon} · ${fmt(r.noon_altitude, 1)}°` : dash(tm[k]);
          return `<tr class="${/sun|noon/.test(k) ? "is-pick" : ""}"><td>${esc(T(key))}</td><td>${esc(v)}</td></tr>`;
        }).join("")}<tr><td>${esc(T("n21.tl.ev.moon_phase"))}</td><td class="n21-wrap">${esc(T("n21.tl.phase." + r.moon_phase))}, ${fmt(r.moon_illumination, 0)} % · ${esc(T("n21.tl.age", { d: fmt(r.moon_age_days, 1) }))}</td></tr></tbody></table>`;
        table("tl", html);
        const warn = r.warnings.map((k) => T(k)).join(" ");
        status("tl", warn, warn ? "warn" : "");
        showSteps("tl", r.steps);
        figure("tl", tlFigure(r));
      };
      draw();
      return { redraw: draw };
    });
  }

  /* ================================================================ */
  /* Крюйс-пеленг                                                      */
  /* ================================================================ */
  function rfFigureOne(r, inp) {
    const c = svgColors();
    const W = 440, H = 460;
    // локальная система: курс вверх. Ориентир в точке (x, y) относительно места при П2
    const q1 = r.q1 * Math.PI / 180, q2 = r.q2 * Math.PI / 180;
    const p2 = [0, 0];
    const obj = [r.distance2 * Math.sin(q2), r.distance2 * Math.cos(q2)];
    const p1 = [0, -r.distance_run];
    const abeam = [0, r.to_abeam];
    const xs = [p1[0], p2[0], obj[0], abeam[0]], ys = [p1[1], p2[1], obj[1], abeam[1]];
    const minX = Math.min(...xs) - 1, maxX = Math.max(...xs) + 1, minY = Math.min(...ys) - 1, maxY = Math.max(...ys) + 1;
    const sc = Math.min((W - 80) / (maxX - minX), (H - 80) / (maxY - minY));
    const ox = (W - (maxX - minX) * sc) / 2, oy = (H - (maxY - minY) * sc) / 2;
    const P = ([x, yy]) => [ox + (x - minX) * sc, H - (oy + (yy - minY) * sc)];
    let s = `<rect x="0" y="0" width="${W}" height="${H}" rx="14" fill="${c.bg}"/>`;
    const [ax, ay] = P(p1), [bx, by] = P(p2), [tx, ty] = P(obj), [mx, my] = P(abeam);
    const top = P([0, maxY]), bottom = P([0, minY]);
    s += `<line x1="${top[0]}" y1="${top[1]}" x2="${bottom[0]}" y2="${bottom[1]}" stroke="${c.dim}" stroke-dasharray="6 6"/>`;
    s += `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${c.gold}" stroke-width="3"/>`;
    s += `<line x1="${ax}" y1="${ay}" x2="${tx}" y2="${ty}" stroke="${c.blue}" stroke-width="1.8"/>`;
    s += `<line x1="${bx}" y1="${by}" x2="${tx}" y2="${ty}" stroke="${c.green}" stroke-width="1.8"/>`;
    s += `<line x1="${mx}" y1="${my}" x2="${tx}" y2="${ty}" stroke="${c.amber}" stroke-width="1.6" stroke-dasharray="5 4"/>`;
    s += `<circle cx="${ax}" cy="${ay}" r="4" fill="${c.blue}"/><circle cx="${bx}" cy="${by}" r="5" fill="${c.green}"/>`;
    s += `<circle cx="${mx}" cy="${my}" r="3.5" fill="${c.amber}"/>`;
    s += `<path d="M${tx} ${ty - 11} L${tx + 8} ${ty + 6} L${tx - 8} ${ty + 6} Z" fill="${c.red}"/>`;
    const side = obj[0] >= 0 ? -1 : 1;
    const lab = (x, yy, txt, col, anchor) => `<text x="${x}" y="${yy}" text-anchor="${anchor}" fill="${col}" font-size="12">${esc(txt)}</text>`;
    const an = side < 0 ? "end" : "start";
    s += lab(ax + side * 10, ay + 4, T("n21.rf.fig_b1", { b: fmt(inp.b1, 0) }), c.blue, an);
    s += lab(bx + side * 10, by + 4, T("n21.rf.fig_b2", { b: fmt(inp.b2, 0) }), c.green, an);
    s += lab(mx + side * 10, my + 4, T("n21.rf.fig_abeam", { d: fmt(r.abeam_distance, 2) }), c.amber, an);
    s += lab((ax + bx) / 2 + side * 10, (ay + by) / 2, "S " + fmt(r.distance_run, 2), c.gold, an);
    s += lab((bx + tx) / 2, (by + ty) / 2 - 8, "D2 " + fmt(r.distance2, 2), c.green, "middle");
    s += `<text x="${W / 2}" y="22" text-anchor="middle" fill="${c.txt}" font-size="11">${esc(T("n21.rf.fig_course", { c: deg3(inp.course) }))}</text>`;
    return svgWrap(W, H, s);
  }
  function rfFigureTwo(r, inp) {
    const c = svgColors();
    const W = 440, H = 440;
    const k = Math.cos(((inp.lat1 + inp.lat2 + r.lat) / 3) * Math.PI / 180);
    const xy = (lat, lon) => [(lon - r.lon) * 60 * k, (lat - r.lat) * 60];
    const pts = [[0, 0], xy(inp.lat1, inp.lon1), xy(inp.lat2, inp.lon2)];
    const span = Math.max(...pts.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)))) * 1.3 + 0.5;
    const sc = 190 / span;
    const P = ([x, y]) => [W / 2 + x * sc, H / 2 - y * sc];
    let s = `<rect x="0" y="0" width="${W}" height="${H}" rx="14" fill="${c.bg}"/>`;
    s += `<text x="${W / 2}" y="22" text-anchor="middle" fill="${c.txt}" font-size="11">N ↑</text>`;
    [[pts[1], inp.b1, c.blue, "1"], [pts[2], inp.b2, c.green, "2"]].forEach(([o, b, col, n]) => {
      const a = (b + 180) * Math.PI / 180;
      const far = [o[0] + Math.sin(a) * span * 2.5, o[1] + Math.cos(a) * span * 2.5];
      const [ox, oy] = P(o), [fx, fy] = P(far);
      s += `<line x1="${ox}" y1="${oy}" x2="${fx}" y2="${fy}" stroke="${col}" stroke-width="2"/>`;
      s += `<path d="M${ox} ${oy - 11} L${ox + 8} ${oy + 6} L${ox - 8} ${oy + 6} Z" fill="${c.red}"/>`;
      s += `<text x="${ox + 12}" y="${oy - 8}" fill="${col}" font-size="12" font-weight="600">${n} · ${fmt(b, 1)}°</text>`;
    });
    const [px, py] = P([0, 0]);
    s += `<circle cx="${px}" cy="${py}" r="7" fill="none" stroke="${c.gold}" stroke-width="2.2"><animate attributeName="r" values="6;10;6" dur="1.8s" repeatCount="indefinite"/></circle>`;
    s += `<circle cx="${px}" cy="${py}" r="2.5" fill="${c.gold}"/>`;
    return svgWrap(W, H, s);
  }

  function setupRunningFix() {
    const sw = $("rf-mode");
    if (!sw) return;
    let mode = "one";
    const apply = () => {
      sw.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
      document.querySelectorAll("[data-rf-only]").forEach((el) => { el.hidden = el.dataset.rfOnly !== mode; });
    };
    sw.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-mode]");
      if (!b) return;
      mode = b.dataset.mode;
      apply();
    });
    apply();
    wire("rf", 2, async () => {
      if (mode === "two") {
        const inp = { lat1: coord("rf-alat"), lon1: coord("rf-alon"), b1: num("rf-ab"), lat2: coord("rf-blat"), lon2: coord("rf-blon"), b2: num("rf-bb") };
        if ([inp.lat1, inp.lon1, inp.lat2, inp.lon2].some((v) => v == null)) throw new Error("ValueError: err.common.empty_field");
        const r = await callCore("core.running_fix", "two_bearing_fix", [inp.lat1, inp.lon1, inp.b1, inp.lat2, inp.lon2, inp.b2]);
        const draw = () => {
          setResult("rf", 1, T("n21.rf.res_position"), `${fmtLat(r.lat)}  ${fmtLon(r.lon)}`,
            T("n21.rf.res_two_detail", { d1: fmt(r.distance1, 2), d2: fmt(r.distance2, 2) }), "n2-ok");
          const good = r.cut_deg >= 30;
          setResult("rf", 2, T("n21.rf.res_cut"), fmt(r.cut_deg, 0) + "°", T(good ? "n21.rf.cut_good" : "n21.rf.cut_poor"), good ? "n2-ok" : "n2-warn");
          status("rf", r.warnings.map((k) => T(k)).join(" "), "warn");
          showSteps("rf", r.steps);
          figure("rf", rfFigureTwo(r, inp));
        };
        draw();
        return { redraw: draw };
      }
      const runRaw = String($("rf-run").value).trim();
      const run = runRaw === "" ? null : num("rf-run");
      const olat = coord("rf-olat"), olon = coord("rf-olon");
      const inp = { course: num("rf-course"), b1: num("rf-b1"), b2: num("rf-b2") };
      const speed = run == null ? num("rf-speed") : (Number.isFinite(num("rf-speed")) ? num("rf-speed") : null);
      const minutes = run == null ? num("rf-minutes") : null;
      const r = await callCore("core.running_fix", "running_fix", [inp.b1, inp.b2, inp.course, run, speed, minutes,
        olat == null || olon == null ? null : olat, olat == null || olon == null ? null : olon]);
      const draw = () => {
        const sideTxt = T(r.side === "starboard" ? "n2.common.starboard" : "n2.common.port");
        let det = T("n21.rf.res_d2_detail", { d1: fmt(r.distance1, 2), s: fmt(r.distance_run, 2) });
        if (r.special) det += " " + T("n21.rf.special." + r.special);
        setResult("rf", 1, T("n21.rf.res_d2"), `${fmt(r.distance2, 2)} ${nm()}`, det, "n2-ok");
        let det2;
        if (r.to_abeam < 0) det2 = T("n21.rf.abeam_passed", { side: sideTxt });
        else if (r.minutes_to_abeam != null) det2 = T("n21.rf.abeam_in", { s: fmt(r.to_abeam, 2), m: fmt(r.minutes_to_abeam, 0), side: sideTxt });
        else det2 = T("n21.rf.abeam_run", { s: fmt(r.to_abeam, 2), side: sideTxt });
        setResult("rf", 2, T("n21.rf.res_abeam"), `${fmt(r.abeam_distance, 2)} ${nm()}`, det2, "n2-ok");
        let st = r.warnings.map((k) => T(k)).join(" ");
        if (r.position) st = (st ? st + " " : "") + T("n21.rf.position_line", { pos: `${fmtLat(r.position.lat)}  ${fmtLon(r.position.lon)}` });
        status("rf", st, r.warnings.length ? "warn" : "ok");
        showSteps("rf", r.steps);
        figure("rf", rfFigureOne(r, inp));
      };
      draw();
      return { redraw: draw };
    });
  }

  /* ================================================================ */
  /* Гайд по секстану                                                  */
  /* ================================================================ */
  function sextantSvg() {
    const c = svgColors();
    const W = 520, H = 470;
    const brass = document.documentElement.dataset.theme === "light" ? "#a17a2c" : "#d4af6a";
    const brass2 = document.documentElement.dataset.theme === "light" ? "#7a5a1c" : "#9c7a3c";
    const cx = 260, cy = 70, R = 330;
    const A = (deg, r) => [cx + r * Math.sin(deg * Math.PI / 180), cy + r * Math.cos(deg * Math.PI / 180)];
    let s = `<rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="${c.bg}"/>`;
    s += `<defs><linearGradient id="sgb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${brass}"/><stop offset="1" stop-color="${brass2}"/></linearGradient></defs>`;
    // рама: две спицы и дуга (сектор 60°)
    const [lx, ly] = A(-31, R), [rx, ry] = A(31, R);
    const [lx2, ly2] = A(-31, R - 34), [rx2, ry2] = A(31, R - 34);
    s += `<path d="M${cx} ${cy} L${lx} ${ly} A${R} ${R} 0 0 0 ${rx} ${ry} Z" fill="none" stroke="url(#sgb)" stroke-width="10" stroke-linejoin="round"/>`;
    s += `<path d="M${lx2} ${ly2} A${R - 34} ${R - 34} 0 0 0 ${rx2} ${ry2}" fill="none" stroke="url(#sgb)" stroke-width="5"/>`;
    s += `<line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy + R - 34}" stroke="url(#sgb)" stroke-width="6"/>`;
    // лимб с делениями
    for (let d = -30; d <= 30; d += 1) {
      const long = d % 5 === 0;
      const [x1, y1] = A(d, R - 4), [x2, y2] = A(d, R - (long ? 18 : 11));
      s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.ink}" stroke-width="${long ? 1.4 : 0.8}"/>`;
      if (d % 10 === 0) {
        const [tx, ty] = A(d, R + 14);
        const val = (30 - d) * 2;
        s += `<text x="${tx}" y="${ty + 4}" text-anchor="middle" fill="${c.txt}" font-size="11">${val}</text>`;
      }
    }
    // алидада (индексная рука) — повёрнута на угол
    const al = 8;
    const [ex, ey] = A(al, R + 4);
    s += `<g><line x1="${cx}" y1="${cy}" x2="${ex}" y2="${ey}" stroke="${c.ink}" stroke-width="7" stroke-linecap="round" opacity=".85"/>`;
    const [dx, dy] = A(al, R - 26);
    s += `<circle cx="${dx}" cy="${dy}" r="14" fill="${c.bg}" stroke="${c.ink}" stroke-width="3"/><circle cx="${dx}" cy="${dy}" r="4" fill="${c.ink}"/>`;
    s += `<animateTransform attributeName="transform" type="rotate" values="0 ${cx} ${cy};-6 ${cx} ${cy};0 ${cx} ${cy}" dur="6s" repeatCount="indefinite"/></g>`;
    // большое зеркало на оси
    s += `<rect x="${cx - 16}" y="${cy - 26}" width="32" height="20" rx="2" fill="#9ec5ff" stroke="${c.ink}" stroke-width="2" transform="rotate(-20 ${cx} ${cy - 16})"/>`;
    s += `<circle cx="${cx}" cy="${cy}" r="6" fill="${c.ink}"/>`;
    // малое зеркало (половина прозрачная) на левой спице
    const [hx, hy] = A(-22, 160);
    s += `<rect x="${hx - 12}" y="${hy - 18}" width="24" height="30" fill="#9ec5ff" stroke="${c.ink}" stroke-width="2"/>`;
    s += `<rect x="${hx}" y="${hy - 18}" width="12" height="30" fill="${c.bg}" opacity=".85" stroke="${c.ink}" stroke-width="1"/>`;
    // ход луча: светило → большое зеркало → малое зеркало → труба
    s += `<path d="M${cx + 150} ${cy - 50} L${cx} ${cy - 16} L${hx} ${hy - 3}" fill="none" stroke="#fde68a" stroke-width="1.6" stroke-dasharray="5 4" opacity=".9"/>`;
    s += `<circle cx="${cx + 156}" cy="${cy - 52}" r="5" fill="#fde68a"/>`;
    // труба: от правой спицы на малое зеркало
    const ty = hy - 3, tx1 = hx + 26, tx2 = cx + 92;
    s += `<rect x="${tx1}" y="${ty - 9}" width="${tx2 - tx1}" height="18" rx="7" fill="${c.ink}" opacity=".88"/>`;
    s += `<rect x="${tx2 - 4}" y="${ty - 12}" width="16" height="24" rx="5" fill="${c.ink}"/>`;
    const px = (tx1 + tx2) / 2, py = ty;
    // светофильтры
    const [fx, fy] = A(-8, 105);
    for (let i = 0; i < 3; i++) s += `<rect x="${fx - 9 + i * 7}" y="${fy - 16}" width="6" height="22" rx="1" fill="${["#64748b", "#475569", "#334155"][i]}" opacity=".9"/>`;
    // ручка (сзади рамы)
    const [gx, gy] = A(0, 250);
    s += `<rect x="${gx - 14}" y="${gy - 40}" width="28" height="80" rx="12" fill="#5a3b22" stroke="${c.ink}" stroke-width="1.2" stroke-dasharray="4 3" opacity=".55"/>`;
    // выноски
    const call = (n, x, y, tx, ty) => `<line x1="${x}" y1="${y}" x2="${tx}" y2="${ty}" stroke="${c.gold}" stroke-width="1"/><circle cx="${tx}" cy="${ty}" r="11" fill="${c.gold}"/><text x="${tx}" y="${ty + 4}" text-anchor="middle" fill="#000" font-size="12" font-weight="700">${n}</text>`;
    s += call(1, cx + 12, cy - 18, cx + 60, cy - 40);
    s += call(2, hx - 12, hy, hx - 60, hy - 10);
    s += call(3, px + 20, py - 9, px + 60, py - 44);
    s += call(4, fx - 10, fy - 6, fx - 70, fy - 30);
    s += call(5, cx + (ex - cx) * 0.62 + 4, cy + (ey - cy) * 0.62, cx + (ex - cx) * 0.62 + 66, cy + (ey - cy) * 0.62 - 6);
    s += call(6, dx + 14, dy, dx + 60, dy - 30);
    const [mx, my] = A(-20, R - 10);
    s += call(7, mx, my, mx - 40, my + 34);
    s += call(8, gx - 14, gy, gx - 62, gy + 10);
    return svgWrap(W, H, s);
  }

  function horizonSvg(stage) {
    const c = svgColors();
    const W = 240, H = 200, r = 86, cx = W / 2, cy = 96;
    const sea = "#1e3a5f", sky = stage === 0 ? "#253a63" : "#3b5b8f";
    let s = `<rect x="0" y="0" width="${W}" height="${H}" rx="14" fill="${c.bg}"/>`;
    s += `<clipPath id="hz${stage}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath><g clip-path="url(#hz${stage})">`;
    s += `<rect x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" fill="${sky}"/>`;
    s += `<rect x="${cx - r}" y="${cy + 18}" width="${r}" height="${r}" fill="${sea}"/>`;
    s += `<rect x="${cx}" y="${cy - r}" width="${r}" height="${2 * r}" fill="rgba(158,197,255,.18)"/>`;
    s += `<rect x="${cx}" y="${cy + 18}" width="${r}" height="${r}" fill="${sea}" opacity=".9"/>`;
    const starY = stage === 0 ? cy - 50 : stage === 1 ? cy + 4 : cy + 18;
    s += `<circle cx="${cx + 38}" cy="${starY}" r="${stage === 2 ? 7 : 8}" fill="#fde68a"/>`;
    if (stage === 2) s += `<line x1="${cx}" y1="${cy + 18}" x2="${cx + r}" y2="${cy + 18}" stroke="#fde68a" stroke-width="1.5"/>`;
    s += `</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${c.ink}" stroke-width="3"/>`;
    s += `<line x1="${cx}" y1="${cy - r}" x2="${cx}" y2="${cy + r}" stroke="${c.ink}" stroke-width="1" opacity=".5"/>`;
    s += `<text x="${cx}" y="${H - 8}" text-anchor="middle" fill="${c.txt}" font-size="12">${esc(T("n21.sg.view_" + stage))}</text>`;
    return svgWrap(W, H, s);
  }

  function readingSvg() {
    const c = svgColors();
    const W = 520, H = 170;
    let s = `<rect x="0" y="0" width="${W}" height="${H}" rx="14" fill="${c.bg}"/>`;
    // лимб: участок 33–40°
    const x0 = 24, y0 = 40, wDeg = 44;
    s += `<rect x="${x0}" y="${y0}" width="${wDeg * 7 + 20}" height="44" rx="6" fill="rgba(212,175,106,.18)" stroke="${c.dim}"/>`;
    for (let d = 33; d <= 40; d++) {
      const x = x0 + 10 + (d - 33) * wDeg;
      s += `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y0 + 22}" stroke="${c.ink}" stroke-width="1.5"/>`;
      s += `<text x="${x}" y="${y0 + 38}" text-anchor="middle" fill="${c.ink}" font-size="13">${d}</text>`;
    }
    const ix = x0 + 10 + (36 - 33) * wDeg + 0.52 * wDeg;
    s += `<path d="M${ix} ${y0 - 2} L${ix - 7} ${y0 - 16} L${ix + 7} ${y0 - 16} Z" fill="${c.red}"/>`;
    s += `<text x="${ix}" y="${y0 - 20}" text-anchor="middle" fill="${c.red}" font-size="11">${esc(T("n21.sg.index"))}</text>`;
    // барабан
    const bx = 456, by = 76;
    s += `<circle cx="${bx}" cy="${by}" r="46" fill="rgba(212,175,106,.14)" stroke="${c.ink}" stroke-width="2"/>`;
    for (let m = 0; m < 60; m += 2) {
      const a = (m / 60) * 2 * Math.PI - Math.PI / 2 - ((31.2 / 60) * 2 * Math.PI);
      const long = m % 10 === 0;
      const x1 = bx + 46 * Math.cos(a), y1 = by + 46 * Math.sin(a);
      const x2 = bx + (long ? 34 : 39) * Math.cos(a), y2 = by + (long ? 34 : 39) * Math.sin(a);
      s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.ink}" stroke-width="${long ? 1.4 : 0.8}"/>`;
      if (long) s += `<text x="${bx + 25 * Math.cos(a)}" y="${by + 25 * Math.sin(a) + 4}" text-anchor="middle" fill="${c.ink}" font-size="10">${m}</text>`;
    }
    s += `<path d="M${bx} ${by - 48} L${bx - 6} ${by - 60} L${bx + 6} ${by - 60} Z" fill="${c.red}"/>`;
    s += `<text x="${x0}" y="${H - 22}" fill="${c.txt}" font-size="12">${esc(T("n21.sg.reading_arc"))}</text>`;
    s += `<text x="${bx}" y="${H - 22}" text-anchor="middle" fill="${c.txt}" font-size="12">${esc(T("n21.sg.reading_drum"))}</text>`;
    s += `<text x="${W / 2 - 40}" y="${H - 4}" text-anchor="middle" fill="${c.gold}" font-size="14" font-weight="700">Hs = 36° 31.2′</text>`;
    return svgWrap(W, H, s);
  }

  function renderGuide() {
    const root = $("sg-content");
    if (!root) return;
    const list = (key) => `<ul class="n21-list">${T(key).split("|").map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    const ol = (key) => `<ol class="n21-steps">${T(key).split("|").map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`;
    const parts = T("n21.sg.parts").split("|");
    root.innerHTML = `
      <section class="n21-g-section">
        <p class="n21-lead">${esc(T("n21.sg.intro"))}</p>
        <div class="n21-g-grid">
          <figure class="n21-fig">${sextantSvg()}</figure>
          <ol class="n21-parts">${parts.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
        </div>
      </section>
      <section class="n21-g-section">
        <h3>${esc(T("n21.sg.h_principle"))}</h3>
        <p>${esc(T("n21.sg.principle"))}</p>
      </section>
      <section class="n21-g-section">
        <h3>${esc(T("n21.sg.h_before"))}</h3>
        ${ol("n21.sg.before")}
      </section>
      <section class="n21-g-section">
        <h3>${esc(T("n21.sg.h_star"))}</h3>
        <div class="n21-views">${horizonSvg(0)}${horizonSvg(1)}${horizonSvg(2)}</div>
        ${ol("n21.sg.star")}
        <p class="n21-tip">${esc(T("n21.sg.rock"))}</p>
      </section>
      <section class="n21-g-section">
        <h3>${esc(T("n21.sg.h_sun"))}</h3>
        ${ol("n21.sg.sun")}
      </section>
      <section class="n21-g-section">
        <h3>${esc(T("n21.sg.h_read"))}</h3>
        <figure class="n21-fig wide">${readingSvg()}</figure>
        <p>${esc(T("n21.sg.read"))}</p>
      </section>
      <section class="n21-g-section">
        <h3>${esc(T("n21.sg.h_enter"))}</h3>
        <table class="n21-table n21-enter"><tbody>${T("n21.sg.enter").split("|").map((row) => {
          const [a, b] = row.split("::");
          return `<tr><td>${esc(a)}</td><td>${esc(b || "")}</td></tr>`;
        }).join("")}</tbody></table>
      </section>
      <section class="n21-g-section">
        <h3>${esc(T("n21.sg.h_when"))}</h3>
        ${list("n21.sg.when")}
      </section>
      <section class="n21-g-section">
        <h3>${esc(T("n21.sg.h_mistakes"))}</h3>
        ${list("n21.sg.mistakes")}
      </section>
      <section class="n21-g-section n21-g-cta">
        <p>${esc(T("n21.sg.cta"))}</p>
        <button type="button" class="btn-primary" data-open-calc="star-fix">${esc(T("n21.sg.cta_btn"))}</button>
      </section>`;
  }

  function setupGuide() {
    renderGuide();
    window.ShipHelperI18n.preloadI18n?.().then(renderGuide);
    document.addEventListener("shiphelper:langchange", renderGuide);
    new MutationObserver(renderGuide).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  /** Кнопки «перейти к расчёту» внутри группы «Судовождение». */
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-open-calc]");
    if (!b) return;
    const id = b.dataset.openCalc;
    if (window.ShipHelperHome && window.ShipHelperHome.openCalc) window.ShipHelperHome.openCalc("navigation", id);
    else document.querySelector(`.calc-switcher button[data-calc="${id}"]`)?.click();
  });

  setupStarFix();
  setupTwilight();
  setupRunningFix();
  setupGuide();
})();

/* Правая колонка «схема» до первого расчёта была пустой. Показываем в ней
   подсказку; когда появляется схема (.n2-figure без [hidden]), подсказка скрывается CSS. */
(function () {
  "use strict";
  const lang = () => (document.documentElement.lang === "en" ? "en" : "ru");
  const T = (k) => window.ShipHelperI18n.t(k, lang());
  const ICON = '<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">' +
    '<circle cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="2.2" fill="currentColor"/><path d="M24 4v6M24 38v6M4 24h6M38 24h6"/>' +
    '<path d="M24 12l3.2 12H20.8z" fill="currentColor" stroke="none" opacity=".75"/></svg>';
  function fill() {
    document.querySelectorAll(".n2-figcol").forEach((col) => {
      if (!col.querySelector(".n2-figure")) return;
      let box = col.querySelector(".n2-empty");
      if (!box) {
        box = document.createElement("div");
        box.className = "n2-empty";
        box.innerHTML = ICON + '<b></b><span></span>';
        col.insertBefore(box, col.firstChild);
      }
      box.querySelector("b").textContent = T("n2.empty_title");
      box.querySelector("span").textContent = T("n2.empty_text");
    });
  }
  window.ShipHelperI18n.preloadI18n?.().then(fill);
  document.addEventListener("shiphelper:langchange", fill);
})();
