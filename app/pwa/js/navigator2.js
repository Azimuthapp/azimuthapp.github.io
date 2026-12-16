/*
 * AZIMUTH Navigator 2.0 — экраны новых инструментов:
 * человек за бортом, манёвр расхождения, параллельная индексация,
 * риск опасной качки, ветер у причала, окно по приливу, якорная стоянка.
 *
 * Расчёт — только в core/*.py через Pyodide (callCore). Здесь — сбор полей,
 * вывод результата и схемы (SVG), которые рисуются по числам из расчёта.
 * Обёрнуто в IIFE, как остальные js/*.js (общая глобальная область скриптов).
 */
(function () {
  const { t } = window.ShipHelperI18n;
  const { callCore } = window.ShipHelperPy;
  const C = window.AzimuthCalc;
  const $ = (id) => document.getElementById(id);
  const lang = () => document.documentElement.lang || "ru";
  const T = (key, params) => t(key, lang(), params);
  const num = (id) => parseFloat($(id).value);
  const fmt = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : "—");
  const deg3 = (n) => String(Math.round(((n % 360) + 360) % 360) % 360).padStart(3, "0");

  const GOLD = "#e3c07f", RED = "#ef4444", GREEN = "#34d399", AMBER = "#f5b942";
  const DIM = "rgba(148,163,196,.28)", TXT = "#8b96b8";

  function svgColors() {
    const light = document.documentElement.dataset.theme === "light";
    return light
      ? { gold: "#9a7428", red: "#c62828", green: "#059669", amber: "#b45309", dim: "rgba(16,22,42,.22)", txt: "#4b5573", bg: "#f2f4f9" }
      : { gold: GOLD, red: RED, green: GREEN, amber: AMBER, dim: DIM, txt: TXT, bg: "#070a11" };
  }

  function setResult(prefix, n, label, value, detail, cls) {
    $(prefix + "-label" + n).textContent = label;
    const v = $(prefix + "-value" + n);
    v.textContent = value;
    v.classList.remove("n2-ok", "n2-bad", "n2-warn");
    if (cls) v.classList.add(cls);
    $(prefix + "-detail" + n).textContent = detail || "";
    $(prefix + "-box" + n).classList.add("visible");
  }
  function hideBox(prefix, n) { $(prefix + "-box" + n).classList.remove("visible"); }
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
  function fail(prefix, err, boxes) {
    setResult(prefix, 1, C.translateError(err), "—", "");
    for (let i = 2; i <= boxes; i++) hideBox(prefix, i);
    status(prefix, "", "");
    $(prefix + "-steps-box").classList.remove("visible");
    figure(prefix, "");
  }

  /** Обработчик кнопки: занятость, ошибки, перерисовка при смене языка. */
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
        fail(prefix, err, boxes);
      } finally {
        C.setBtnBusy(btn, false);
      }
    });
    const redraw = () => { if (last && last.redraw) last.redraw(); };
    document.addEventListener("shiphelper:langchange", redraw);
    document.addEventListener("shiphelper:themechange", redraw);
    new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  const svgWrap = (w, h, body) =>
    `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" role="img" font-family="Inter, sans-serif">${body}</svg>`;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

  /* ================================================================ */
  /* Человек за бортом                                                 */
  /* ================================================================ */
  function mobFigure(r) {
    const c = svgColors();
    const pts = r.track;
    let minX = 0, maxX = 0, minY = 0, maxY = 0;
    pts.forEach(([x, y]) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); });
    const pad = Math.max(maxX - minX, maxY - minY) * 0.18 + 40;
    minX -= pad; maxX += pad; minY -= pad; maxY += pad;
    const W = 460, H = 460;
    const s = Math.min(W / (maxX - minX), H / (maxY - minY));
    const ox = (W - (maxX - minX) * s) / 2, oy = (H - (maxY - minY) * s) / 2;
    const P = ([x, y]) => [ox + (x - minX) * s, H - (oy + (y - minY) * s)];
    const d = pts.map((p, i) => (i ? "L" : "M") + P(p).map((v) => v.toFixed(1)).join(" ")).join(" ");
    const [mx, my] = P([0, 0]);
    const end = P(pts[pts.length - 1]);
    const top = P([0, maxY]), bottom = P([0, minY]);
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) * s;
    const hull = "M0 -9 C4 -6 4 6 3 9 L-3 9 C-4 6 -4 -6 0 -9 Z";
    return svgWrap(W, H + 20, `
      <line x1="${top[0]}" y1="${top[1]}" x2="${bottom[0]}" y2="${bottom[1]}" stroke="${c.dim}" stroke-dasharray="6 6"/>
      <path d="${d}" fill="none" stroke="${c.dim}" stroke-width="2"/>
      <path d="${d}" fill="none" stroke="${c.gold}" stroke-width="3" stroke-linecap="round"
        stroke-dasharray="${len.toFixed(0)}" stroke-dashoffset="${len.toFixed(0)}">
        <animate attributeName="stroke-dashoffset" from="${len.toFixed(0)}" to="0" dur="6s" fill="freeze" repeatCount="indefinite"/>
      </path>
      <g><path d="${hull}" fill="${c.gold}" stroke="#000" stroke-width=".8"/>
        <animateMotion dur="6s" repeatCount="indefinite" rotate="auto" path="${d}" fill="freeze"/></g>
      <circle cx="${mx}" cy="${my}" r="8" fill="#f97316"><animate attributeName="r" values="7;10;7" dur="1.6s" repeatCount="indefinite"/></circle>
      <text x="${mx + 12}" y="${my + 4}" fill="#fdba74" font-size="13">MOB</text>
      <circle cx="${end[0]}" cy="${end[1]}" r="4" fill="${c.gold}"/>
      <text x="${W / 2}" y="${H + 14}" text-anchor="middle" fill="${c.txt}" font-size="12">${esc(T("n2.mob.name." + r.manoeuvre))}</text>`);
  }

  function setupMob() {
    const listEl = $("mob-first-actions");
    const fillFirst = () => {
      if (!listEl) return;
      listEl.innerHTML = T("n2.mob.first_actions_list").split("|").map((x) => `<li>${esc(x)}</li>`).join("");
    };
    fillFirst();
    document.addEventListener("shiphelper:langchange", fillFirst);
    window.ShipHelperI18n.preloadI18n?.().then(fillFirst);

    wire("mob", 2, async () => {
      const side = $("mob-side").value;
      const r = await callCore("core.mob", "man_overboard", [
        num("mob-speed"), num("mob-diameter"), $("mob-situation").value,
        $("mob-visibility").value === "night", num("mob-elapsed") || 0, side,
      ]);
      const draw = () => {
        setResult("mob", 1, T("n2.mob.result_turn"), T("n2.mob.name." + r.manoeuvre), T("n2.mob.reason." + r.reason), "n2-ok");
        const anderson = r.manoeuvre === "anderson";
        const relSide = r.relative_bearing_deg >= 0 ? T("n2.common.starboard") : T("n2.common.port");
        setResult("mob", 2, T("n2.mob.result_time"), "≈ " + fmt(r.total_time_min) + " " + T("n2.common.min"),
          T(anderson ? "n2.mob.time_detail_anderson" : "n2.mob.time_detail",
            { turn: fmt(r.turn_time_min), dist: Math.round(r.distance_to_mob_m), side: relSide, rel: Math.round(Math.abs(r.relative_bearing_deg)) }));
        const helm = (sd) => T("n2.mob.helm." + sd);
        const other = side === "starboard" ? "port" : "starboard";
        $("mob-commands").innerHTML = T("n2.mob.cmd." + r.manoeuvre, { side: helm(side), other: helm(other) })
          .split("|").map((x) => `<li>${esc(x)}</li>`).join("");
        $("mob-commands-box").hidden = false;
        showSteps("mob", r.steps);
        figure("mob", mobFigure(r));
      };
      draw();
      return { redraw: draw };
    });
  }

  /* ================================================================ */
  /* Манёвр расхождения                                                */
  /* ================================================================ */
  function caFigure(inp, r) {
    const c = svgColors();
    const W = 480, H = 480, cx = W / 2, cy = H / 2;
    const maxR = Math.max(inp.range, inp.cpa * 2, 2);
    const ring = Math.max(1, Math.ceil(maxR / 4));
    const sc = 200 / (ring * 4);
    const pt = (b, d) => [cx + d * sc * Math.sin(b * Math.PI / 180), cy - d * sc * Math.cos(b * Math.PI / 180)];
    const vec = (b, v) => [v * Math.sin(b * Math.PI / 180), v * Math.cos(b * Math.PI / 180)];
    let s = "";
    for (let k = 1; k <= 4; k++) s += `<circle cx="${cx}" cy="${cy}" r="${k * ring * sc}" fill="none" stroke="${c.dim}"/><text x="${cx + 4}" y="${cy - k * ring * sc - 4}" fill="${c.txt}" font-size="11">${k * ring}</text>`;
    s += `<line x1="${cx}" y1="${cy - 210}" x2="${cx}" y2="${cy + 210}" stroke="${c.dim}" stroke-width=".6"/><line x1="${cx - 210}" y1="${cy}" x2="${cx + 210}" y2="${cy}" stroke="${c.dim}" stroke-width=".6"/>`;
    s += `<circle cx="${cx}" cy="${cy}" r="${inp.cpa * sc}" fill="rgba(239,68,68,.08)" stroke="${c.red}" stroke-dasharray="5 5"/>`;
    const [tx, ty] = pt(inp.bearing, inp.range);
    const tv = vec(inp.tgtCourse, inp.tgtSpeed), ov = vec(inp.ownCourse, inp.ownSpeed);
    const rel = [tv[0] - ov[0], tv[1] - ov[1]];
    const t0 = inp.delay / 60;
    const m = [tx + rel[0] * t0 * sc, ty - rel[1] * t0 * sc];
    const lineTo = (from, rv, col, dash) => {
      const L = Math.hypot(rv[0], rv[1]);
      if (L < 1e-9) return "";
      const k = (Math.max(inp.range, 2) * 2.2 * sc) / L;
      return `<line x1="${from[0]}" y1="${from[1]}" x2="${from[0] + rv[0] * k}" y2="${from[1] - rv[1] * k}" stroke="${col}" stroke-width="2.5" ${dash ? 'stroke-dasharray="9 6"' : ""}/>`;
    };
    s += `<clipPath id="caclip"><circle cx="${cx}" cy="${cy}" r="214"/></clipPath><g clip-path="url(#caclip)">`;
    s += lineTo([tx, ty], rel, c.red, false);
    if (r.starboard) {
      const nv = vec(r.starboard.course, inp.ownSpeed);
      s += lineTo(m, [tv[0] - nv[0], tv[1] - nv[1]], c.green, true);
    }
    s += "</g>";
    s += `<circle cx="${tx}" cy="${ty}" r="6" fill="${c.red}"/><circle cx="${m[0]}" cy="${m[1]}" r="4" fill="none" stroke="${c.red}"/>`;
    const own = (h) => `<path d="M0 -12 L7 9 L0 5 L-7 9 Z" fill="${c.gold}" transform="translate(${cx},${cy}) rotate(${h})"/>`;
    s += own(inp.ownCourse);
    s += `<text x="16" y="22" fill="${c.red}" font-size="12">— ${esc(T("n2.ca.fig_now"))}: CPA ${fmt(r.cpa_nm, 2)}</text>`;
    if (r.starboard) s += `<text x="16" y="40" fill="${c.green}" font-size="12">- - ${esc(T("n2.ca.fig_after"))}: CPA ${fmt(r.starboard.cpa, 2)}</text>`;
    return svgWrap(W, H, s);
  }

  function setupCollision() {
    wire("ca", 3, async () => {
      const inp = {
        ownCourse: num("ca-own-course"), ownSpeed: num("ca-own-speed"), cpa: num("ca-req-cpa"),
        bearing: num("ca-bearing"), range: num("ca-range"), tgtCourse: num("ca-tgt-course"),
        tgtSpeed: num("ca-tgt-speed"), delay: num("ca-delay") || 0,
      };
      const r = await callCore("core.collision_avoidance", "collision_avoidance", [
        inp.ownCourse, inp.ownSpeed, inp.bearing, inp.range, inp.tgtCourse, inp.tgtSpeed,
        inp.cpa, inp.delay, $("ca-visibility").value,
      ]);
      const draw = () => {
        const tcpa = r.tcpa_min == null ? "—" : fmt(r.tcpa_min);
        setResult("ca", 1, T("n2.ca.now") + " · CPA", fmt(r.cpa_nm, 2) + " " + T("n2.common.nm"), T("n2.ca.now_detail", { tcpa }),
          r.already_safe ? "n2-ok" : "n2-bad");
        const portFirst = r.side_rule === "away" && r.relative_bearing > 0;
        const turn = portFirst ? r.port : r.starboard;
        if (r.already_safe || r.too_late) {
          hideBox("ca", 2); hideBox("ca", 3);
        } else {
          const label = portFirst ? T("n2.ca.port") : T("n2.ca.stbd");
          if (turn) {
            setResult("ca", 2, label, (turn.alteration > 0 ? "+" : "−") + Math.abs(turn.alteration) + "°",
              T("n2.ca.turn_detail", { course: deg3(turn.course), cpa: fmt(turn.cpa, 2), tcpa: turn.tcpa == null ? "—" : fmt(turn.tcpa) }), "n2-ok");
          } else setResult("ca", 2, label, T("n2.ca.turn_none"), "", "n2-bad");
          if (r.speed) setResult("ca", 3, T("n2.ca.speed"), T("n2.ca.speed_value", { v: fmt(r.speed.speed) }),
            T("n2.ca.speed_detail", { cpa: fmt(r.speed.cpa, 2), tcpa: r.speed.tcpa == null ? "—" : fmt(r.speed.tcpa) }));
          else setResult("ca", 3, T("n2.ca.speed"), "—", T("n2.ca.speed_none"));
        }
        let text = T("n2.ca.sit." + r.situation);
        let kind = "ok";
        if (r.too_late) { text = T("n2.ca.late") + " " + text; kind = "bad"; }
        else if (r.already_safe) { text = T("n2.ca.safe") + " " + text; }
        else if (turn) {
          const apparent = Math.abs(turn.alteration) >= 30;
          text += " " + T(apparent ? "n2.ca.apparent_ok" : "n2.ca.apparent_small");
          if (!apparent) kind = "warn";
        }
        status("ca", text, kind);
        showSteps("ca", r.steps);
        figure("ca", caFigure(inp, r));
      };
      draw();
      return { redraw: draw };
    });
  }

  /* ================================================================ */
  /* Параллельная индексация                                           */
  /* ================================================================ */
  function piFigure(r, scale) {
    const c = svgColors();
    const W = 440, H = 440, cx = W / 2, cy = H / 2, R = 200;
    const sc = R / scale;
    const sgn = r.side === "starboard" ? 1 : -1;
    let s = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${c.bg}" stroke="${c.dim}" stroke-width="1.5"/>`;
    for (let k = 1; k < 4; k++) s += `<circle cx="${cx}" cy="${cy}" r="${(R * k) / 4}" fill="none" stroke="${c.dim}" stroke-dasharray="2 4"/>`;
    s += `<line x1="${cx}" y1="${cy - R}" x2="${cx}" y2="${cy + R}" stroke="${c.dim}"/>`;
    s += `<clipPath id="piclip"><circle cx="${cx}" cy="${cy}" r="${R}"/></clipPath><g clip-path="url(#piclip)">`;
    const xPI = cx + sgn * r.pi_distance_nm * sc;
    const xCl = cx + sgn * r.clearing_range_nm * sc;
    s += `<line x1="${xPI}" y1="${cy - R}" x2="${xPI}" y2="${cy + R}" stroke="${c.gold}" stroke-width="2.5"/>`;
    s += `<line x1="${xCl}" y1="${cy - R}" x2="${xCl}" y2="${cy + R}" stroke="${c.red}" stroke-width="2" stroke-dasharray="8 6"/>`;
    s += `<circle cx="${xPI}" cy="${cy - R * 0.55}" r="6" fill="${c.gold}"><animate attributeName="cy" values="${cy - R * 0.8};${cy + R * 0.8}" dur="7s" repeatCount="indefinite"/></circle>`;
    s += "</g>";
    s += `<path d="M0 -12 L7 9 L0 5 L-7 9 Z" fill="${c.gold}" transform="translate(${cx},${cy})"/>`;
    s += `<text x="${xPI + sgn * 6}" y="${cy + R - 16}" text-anchor="${sgn > 0 ? "start" : "end"}" fill="${c.gold}" font-size="12">PI ${fmt(r.pi_distance_nm, 2)}</text>`;
    s += `<text x="${xCl - sgn * 6}" y="${cy + R - 34}" text-anchor="${sgn > 0 ? "end" : "start"}" fill="${c.red}" font-size="12">${fmt(r.clearing_range_nm, 2)}</text>`;
    s += `<text x="${cx}" y="${cy - R - 8}" text-anchor="middle" fill="${c.txt}" font-size="12">${deg3(parseFloat($("pi-course").value) || 0)}°</text>`;
    return svgWrap(W, H, s);
  }

  function setupPI() {
    wire("pi", 3, async () => {
      const scale = num("pi-scale");
      const r = await callCore("core.parallel_index", "parallel_index", [
        num("pi-course"), num("pi-passing"), $("pi-side").value, num("pi-danger"),
        $("pi-danger-side").value, num("pi-ahead") || 0, scale,
      ]);
      const draw = () => {
        const sideTxt = T(r.side === "starboard" ? "n2.common.starboard" : "n2.common.port");
        setResult("pi", 1, T("n2.pi.line"), T("n2.pi.line_value", { d: fmt(r.pi_distance_nm, 2), side: sideTxt }),
          T("n2.pi.line_detail", { dir: deg3(r.pi_direction) }), "n2-ok");
        setResult("pi", 2, T("n2.pi.clearing"),
          T(r.clearing_type === "min" ? "n2.pi.clearing_min" : "n2.pi.clearing_max", { d: fmt(r.clearing_range_nm, 2) }),
          T("n2.pi.clearing_detail", { x: fmt(r.cross_track_limit_nm, 2) }), "n2-bad");
        if (r.danger_bearing != null) {
          const b = fmt(r.danger_bearing, 1);
          setResult("pi", 3, T("n2.pi.bearing"), T(r.danger_bearing_type === "min" ? "n2.pi.bearing_min" : "n2.pi.bearing_max", { b }),
            T(r.danger_bearing_type === "min" ? "n2.pi.bearing_detail_min" : "n2.pi.bearing_detail_max", { b }), "n2-bad");
        } else setResult("pi", 3, T("n2.pi.bearing"), "—", T("n2.pi.bearing_none"));
        status("pi", r.fits_scale ? "" : T("n2.pi.scale_warn"), "warn");
        showSteps("pi", r.steps);
        figure("pi", piFigure(r, Math.max(scale, r.pi_distance_nm * 1.2, r.clearing_range_nm * 1.2)));
      };
      draw();
      return { redraw: draw };
    });
  }

  /* ================================================================ */
  /* Риск опасной качки                                                */
  /* ================================================================ */
  function rrFigure(r, speed) {
    const c = svgColors();
    const W = 480, H = 500, cx = W / 2, cy = 250, R = 200;
    const g = r.polar;
    const vmax = g.speed_max;
    const rad = (v) => (v / vmax) * R;
    const P = (a, d) => [cx + d * Math.sin(a * Math.PI / 180), cy - d * Math.cos(a * Math.PI / 180)];
    let s = "";
    g.grid.forEach((row, ai) => {
      const a1 = ai * g.alpha_step - g.alpha_step / 2, a2 = a1 + g.alpha_step;
      row.forEach((lvl, v) => {
        if (!lvl) return;
        const r1 = rad(Math.max(v - 0.5, 0)), r2 = rad(Math.min(v + 0.5, vmax));
        const [x1, y1] = P(a1, r2), [x2, y2] = P(a2, r2), [x3, y3] = P(a2, r1), [x4, y4] = P(a1, r1);
        const col = lvl === 2 ? "rgba(239,68,68,.55)" : "rgba(245,185,66,.38)";
        s += `<path d="M${x1} ${y1} A${r2} ${r2} 0 0 1 ${x2} ${y2} L${x3} ${y3} A${r1} ${r1} 0 0 0 ${x4} ${y4} Z" fill="${col}"/>`;
      });
    });
    const step = vmax > 20 ? 10 : 5;
    for (let v = step; v <= vmax; v += step) s += `<circle cx="${cx}" cy="${cy}" r="${rad(v)}" fill="none" stroke="${c.dim}"/><text x="${cx + 3}" y="${cy - rad(v) - 3}" fill="${c.txt}" font-size="10">${v}</text>`;
    for (let a = 0; a < 360; a += 30) {
      const [x, y] = P(a, R + 1), [lx, ly] = P(a, R + 18);
      s += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${c.dim}" stroke-width=".6"/><text x="${lx}" y="${ly + 4}" text-anchor="middle" fill="${c.txt}" font-size="11">${a}°</text>`;
    }
    const [px, py] = P(r.alpha, rad(Math.min(speed, vmax)));
    s += `<circle cx="${px}" cy="${py}" r="8" fill="${c.gold}" stroke="#000"><animate attributeName="r" values="7;10;7" dur="1.6s" repeatCount="indefinite"/></circle>`;
    s += `<text x="${px + 12}" y="${py - 8}" fill="${c.gold}" font-size="12">${esc(T("n2.rr.fig_you"))}</text>`;
    s += `<text x="${cx}" y="16" text-anchor="middle" fill="${c.txt}" font-size="11">${esc(T("n2.rr.fig_title"))}</text>`;
    s += `<rect x="40" y="478" width="12" height="12" fill="rgba(239,68,68,.7)"/><text x="58" y="488" fill="${c.txt}" font-size="11">${esc(T("n2.rr.fig_high"))}</text>`;
    s += `<rect x="220" y="478" width="12" height="12" fill="rgba(245,185,66,.6)"/><text x="238" y="488" fill="${c.txt}" font-size="11">${esc(T("n2.rr.fig_mod"))}</text>`;
    return svgWrap(W, H, s);
  }

  function setupRollRisk() {
    wire("rr", 4, async () => {
      const speed = num("rr-speed");
      const r = await callCore("core.roll_risk", "roll_risk", [
        num("rr-roll-period"), num("rr-length"), speed, num("rr-course"),
        num("rr-wave-from"), num("rr-wave-period"), num("rr-wave-height") || 0,
      ]);
      const draw = () => {
        const cls = (l) => (l === "high" ? "n2-bad" : l === "moderate" ? "n2-warn" : "n2-ok");
        const lvl = (l) => T("n2.common.risk." + l);
        const det = r.encounter_period == null ? T("n2.rr.detail_none")
          : T("n2.rr.detail", { te: fmt(r.encounter_period), ratio: fmt(r.ratio, 2), lam: Math.round(r.wave_length) });
        setResult("rr", 1, T("n2.rr.parametric"), lvl(r.parametric), det, cls(r.parametric));
        setResult("rr", 2, T("n2.rr.synchronous"), lvl(r.synchronous), "", cls(r.synchronous));
        setResult("rr", 3, T("n2.rr.surf"), lvl(r.surf_riding), "", cls(r.surf_riding));
        setResult("rr", 4, T("n2.rr.waves"), lvl(r.high_waves), "", cls(r.high_waves));
        if (r.overall === "low") status("rr", T("n2.rr.ok"), "ok");
        else if (r.advice && (r.advice.course || r.advice.speed)) {
          const parts = [];
          if (r.advice.course) parts.push(T("n2.rr.advice_course", { c: deg3(r.advice.course.course), d: (r.advice.course.change > 0 ? "+" : "−") + Math.abs(r.advice.course.change) }));
          if (r.advice.speed) parts.push(T("n2.rr.advice_speed", { v: fmt(r.advice.speed.speed, 0) }));
          status("rr", T("n2.rr.advice", { list: parts.join(T("n2.rr.advice_or")) }), r.overall === "high" ? "bad" : "warn");
        } else status("rr", T("n2.rr.advice_none"), "bad");
        showSteps("rr", r.steps);
        figure("rr", rrFigure(r, speed));
      };
      draw();
      return { redraw: draw };
    });
  }

  /* ================================================================ */
  /* Ветер у причала                                                   */
  /* ================================================================ */
  function setupMooringWind() {
    const KN = 1852 / 3600;
    wire("mw", 3, async () => {
      const r = await callCore("core.wind_load", "mooring_wind_load", [
        num("mw-lateral"), num("mw-frontal"), num("mw-wind") * KN, num("mw-gust") * KN, num("mw-wind-angle"),
        num("mw-underwater") || 0, num("mw-current") || 0, num("mw-current-angle"),
        Math.round(num("mw-breast")), Math.round(num("mw-springs") || 0), num("mw-mbl"), num("mw-allow"),
        num("mw-cy-wind"), num("mw-cx-wind"), num("mw-cy-current"),
      ]);
      const draw = () => {
        const ok = r.breast_ok && r.spring_ok;
        setResult("mw", 1, T("n2.mw.per_line"), T("n2.mw.per_line_value", { t: fmt(r.per_breast_t) }),
          T("n2.mw.per_line_detail", { p: Math.round(r.per_breast_pct), a: fmt(r.allowable_t), s: r.per_spring_t == null ? "—" : fmt(r.per_spring_t) }),
          r.breast_ok ? "n2-ok" : "n2-bad");
        if (r.limit_wind_ms == null) hideBox("mw", 2);
        else if (r.limit_wind_ms <= 0) setResult("mw", 2, T("n2.mw.limit"), "0", T("n2.mw.limit_zero"), "n2-bad");
        else setResult("mw", 2, T("n2.mw.limit"), T("n2.mw.limit_value", { v: Math.round(r.limit_wind_ms / KN) }),
          T("n2.mw.limit_detail", { ms: fmt(r.limit_wind_ms) }));
        setResult("mw", 3, T("n2.mw.tug"), r.tug_t > 0 ? T("n2.mw.tug_value", { t: fmt(r.tug_t) }) : T("n2.mw.tug_none"),
          T("n2.mw.tug_detail", { fy: fmt(r.fy_total_t), fx: fmt(r.fx_total_t) }), r.tug_t > 0 ? "n2-bad" : "n2-ok");
        status("mw", T(ok ? "n2.mw.ok" : "n2.mw.bad"), ok ? "ok" : "bad");
        showSteps("mw", r.steps);
      };
      draw();
      return { redraw: draw };
    });
  }

  /* ================================================================ */
  /* Окно по приливу                                                   */
  /* ================================================================ */
  function hm(minutes) {
    const m = Math.round(minutes);
    const day = Math.floor(m / 1440), rem = ((m % 1440) + 1440) % 1440;
    return String(Math.floor(rem / 60)).padStart(2, "0") + ":" + String(rem % 60).padStart(2, "0") + (day > 0 ? " (" + T("n2.tw.next_day") + ")" : "");
  }
  function durText(min) {
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return `${h} ${C.u("ч")} ${String(m).padStart(2, "0")} ${C.u("мин")}`;
  }
  function twFigure(r) {
    const c = svgColors();
    const W = 520, H = 300, L = 44, Rm = 16, Tp = 16, B = 40;
    const xs = r.curve.map((p) => p[0]), ys = r.curve.map((p) => p[1]);
    const x0 = xs[0], x1 = xs[xs.length - 1];
    const y0 = Math.min(0, ...ys, r.required_height) - 0.3, y1 = Math.max(...ys, r.required_height) + 0.4;
    const X = (x) => L + ((x - x0) / (x1 - x0)) * (W - L - Rm), Y = (y) => H - B - ((y - y0) / (y1 - y0)) * (H - B - Tp);
    let s = "";
    for (let y = Math.ceil(y0); y <= y1; y++) s += `<line x1="${L}" x2="${W - Rm}" y1="${Y(y)}" y2="${Y(y)}" stroke="${c.dim}" stroke-width=".6"/><text x="${L - 6}" y="${Y(y) + 4}" text-anchor="end" fill="${c.txt}" font-size="11">${y}</text>`;
    const startH = Math.ceil(x0 / 60), endH = Math.floor(x1 / 60);
    const every = (endH - startH) > 16 ? 4 : 2;
    for (let h = startH; h <= endH; h++) if (h % every === 0) s += `<text x="${X(h * 60)}" y="${H - B + 18}" text-anchor="middle" fill="${c.txt}" font-size="11">${String(h % 24).padStart(2, "0")}:00</text>`;
    r.windows.forEach((w) => { s += `<rect x="${X(w.start_min)}" y="${Tp}" width="${X(w.end_min) - X(w.start_min)}" height="${H - B - Tp}" fill="rgba(227,192,127,.16)" stroke="${c.gold}" stroke-width="1"/>`; });
    const d = r.curve.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join(" ");
    s += `<path d="${d}" fill="none" stroke="${c.gold}" stroke-width="2.5"/>`;
    s += `<line x1="${L}" x2="${W - Rm}" y1="${Y(r.required_height)}" y2="${Y(r.required_height)}" stroke="${c.red}" stroke-width="1.5" stroke-dasharray="6 5"/>`;
    s += `<text x="${W - Rm}" y="${Y(r.required_height) - 6}" text-anchor="end" fill="${c.red}" font-size="11">${fmt(r.required_height, 2)} ${C.u("м")}</text>`;
    return svgWrap(W, H, s);
  }

  function setupTideWindow() {
    wire("tdw", 2, async () => {
      const events = [];
      let prev = -Infinity, dayAdd = 0;
      for (let i = 1; i <= 4; i++) {
        const tv = $("tdw-t" + i).value, hv = $("tdw-h" + i).value;
        if (!tv || hv === "") continue;
        const [h, m] = tv.split(":").map(Number);
        let minutes = h * 60 + m + dayAdd;
        if (minutes <= prev) { dayAdd += 1440; minutes += 1440; }
        prev = minutes;
        events.push([minutes, parseFloat(hv)]);
      }
      const r = await callCore("core.tide_window", "tide_window", [
        num("tdw-depth"), num("tdw-draft"), num("tdw-squat") || 0, num("tdw-ukc") || 0, events,
      ]);
      const draw = () => {
        setResult("tdw", 1, T("n2.tw.required"), T("n2.tw.required_value", { h: fmt(r.required_height, 2) }), "");
        if (!r.windows.length) {
          setResult("tdw", 2, T("n2.tw.windows"), "—", T("n2.tw.none"), "n2-bad");
          status("tdw", T("n2.tw.none"), "bad");
        } else {
          const lines = r.windows.map((w) => T("n2.tw.window_line", { a: hm(w.start_min), b: hm(w.end_min), d: durText(w.duration_min) }));
          setResult("tdw", 2, T("n2.tw.windows"), lines[0], lines.slice(1).join(" · "), "n2-ok");
          status("tdw", r.always_open ? T("n2.tw.always") : "", "ok");
        }
        showSteps("tdw", r.steps);
        figure("tdw", twFigure(r));
      };
      draw();
      return { redraw: draw };
    });
  }

  /* ================================================================ */
  /* Якорная стоянка                                                   */
  /* ================================================================ */
  function anFigure(r, nbs, danger) {
    const c = svgColors();
    const W = 460, H = 460, cx = W / 2, cy = H / 2;
    let span = r.radius_m;
    nbs.forEach((n) => { span = Math.max(span, n.distance + n.radius); });
    if (danger > 0) span = Math.max(span, danger * 1.1);
    const sc = 200 / span;
    let s = `<circle cx="${cx}" cy="${cy}" r="${r.radius_m * sc}" fill="rgba(227,192,127,.10)" stroke="${c.gold}" stroke-width="2"/>`;
    s += `<circle cx="${cx}" cy="${cy}" r="${r.gps_radius_m * sc}" fill="none" stroke="${c.gold}" stroke-dasharray="4 5"/>`;
    s += `<g><path d="M0 0 L0 ${-r.radius_m * sc}" stroke="${c.gold}" stroke-width="1"/><path d="M-5 ${-r.radius_m * sc + 14} L0 ${-r.radius_m * sc} L5 ${-r.radius_m * sc + 14}" fill="${c.gold}"/>
      <animateTransform attributeName="transform" type="rotate" from="0 0 0" to="360 0 0" dur="24s" repeatCount="indefinite" additive="sum"/></g>`.replace("<g>", `<g transform="translate(${cx},${cy})">`);
    s += `<text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="${c.gold}" font-size="14">⚓</text>`;
    nbs.forEach((n, i) => {
      const a = (-40 + i * 70) * Math.PI / 180;
      const x = cx + n.distance * sc * Math.sin(a), y = cy - n.distance * sc * Math.cos(a);
      const col = n.ok ? c.green : c.red;
      s += `<circle cx="${x}" cy="${y}" r="${n.radius * sc}" fill="none" stroke="${col}" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="3" fill="${col}"/>`;
      s += `<text x="${x}" y="${y - 8}" text-anchor="middle" fill="${col}" font-size="11">${esc(n.name || "#" + (i + 1))}</text>`;
    });
    if (danger > 0) {
      const y = cy + danger * sc;
      s += `<line x1="${cx - 160}" x2="${cx + 160}" y1="${y}" y2="${y}" stroke="${c.red}" stroke-width="2" stroke-dasharray="7 5"/><text x="${cx}" y="${y + 16}" text-anchor="middle" fill="${c.red}" font-size="11">${esc(T("n2.an.check_danger"))}</text>`;
    }
    return svgWrap(W, H, s);
  }

  function setupAnchorage() {
    wire("an", 2, async () => {
      const nbs = [];
      for (let i = 1; i <= 3; i++) {
        const d = parseFloat($(`an-n${i}-dist`).value), rr = parseFloat($(`an-n${i}-radius`).value);
        if (d > 0) nbs.push({ name: $(`an-n${i}-name`).value.trim(), distance: d, radius: rr > 0 ? rr : 0 });
      }
      const danger = num("an-danger") || 0;
      const r = await callCore("core.anchorage", "anchorage_by_shackles", [
        num("an-depth"), num("an-hawse"), num("an-shackles"), num("an-loa"), num("an-gps") || 0,
        danger, nbs, num("an-margin") || 0,
      ]);
      const draw = () => {
        setResult("an", 1, T("n2.an.radius"), T("n2.an.radius_value", { m: Math.round(r.radius_m) }),
          T("n2.an.radius_detail", { c: fmt(r.radius_cbl, 2), h: Math.round(r.horizontal_m), r: fmt(r.scope_ratio, 1) }));
        setResult("an", 2, T("n2.an.gps_radius"), T("n2.an.radius_value", { m: Math.round(r.gps_radius_m) }),
          T("n2.an.gps_detail", { c: fmt(r.gps_radius_m / 185.2, 2) }));
        const shipChecks = r.checks.filter((x) => x.kind === "ship");
        const lines = r.checks.map((x) => (x.kind === "danger" ? T("n2.an.check_danger") : (x.name || T("n2.an.n_name"))) + ": " +
          T(x.ok ? "n2.an.check_ok" : "n2.an.check_bad", { m: Math.round(x.margin) }));
        const kind = r.checks.length ? (r.all_ok ? "ok" : "bad") : "";
        status("an", r.checks.length ? T(r.all_ok ? "n2.an.all_ok" : "n2.an.some_bad") + " " + lines.join("; ") + "." : "", kind);
        showSteps("an", r.steps);
        const nbView = nbs.map((n, i) => ({ ...n, ok: shipChecks[i] ? shipChecks[i].ok : true }));
        figure("an", anFigure(r, nbView, danger));
      };
      draw();
      return { redraw: draw };
    });
  }

  setupMob();
  setupCollision();
  setupPI();
  setupRollRisk();
  setupMooringWind();
  setupTideWindow();
  setupAnchorage();
})();
