/* Interactive chart for core.compass_diagram. Coordinates only affect the drawing. */
(() => {
  const panel = document.getElementById("compass-diagram");
  if (!panel) return;
  const find = (id) => document.getElementById(id);
  const chart = find("cd-chart");
  const useTable = find("cd-use-table");
  const table = window.AzimuthDeviation;
  let tableError = "";
  const fields = ["reference", "heading", "bearing", "variation", "deviation"].map((id) => find("cd-" + id));
  const names = ["true", "magnetic", "compass"];
  const colors = { true: "#e6f5ff", magnetic: "#f0c780", compass: "#b9aaff", heading: "#9fe2bd", bearing: "#80eaff" };
  const w = 560, h = 430, cx = 272, cy = 222;
  const NS = "http://www.w3.org/2000/svg";
  const lang = () => document.documentElement.lang || "ru";
  const T = (key, params) => window.ShipHelperI18n.t("diagram." + key, lang(), params);
  const normalize = (a) => (a % 360 + 360) % 360;
  const number = (a) => Number(a.toFixed(2)).toLocaleString(lang(), { maximumFractionDigits: 2 });
  const degrees = (a) => {
    const text = number(normalize(Math.round(a * 100) / 100));
    return text.replace(/^\d+/, (n) => n.padStart(3, "0")) + "°";
  };
  const signed = (a) => (a >= 0 ? "+" : "−") + number(Math.abs(a)) + "°";
  const polar = (radius, azimuth) => {
    const radians = azimuth * Math.PI / 180;
    return [cx + radius * Math.sin(radians), cy - radius * Math.cos(radians)];
  };

  let data = null, reference = "compass", layer = "all", selection = ["bearing", "true"];
  let ticket = 0, frame = null, dragged = null;
  const storageKey = "shiphelper-compass-diagram-v1";
  const legacyKey = "shiphelper-calc-compass-diagram";
  const defaults = fields.map((el) => el.value);

  function valid(values) {
    return names.includes(values[0]) && values.slice(1).every((value, index) => {
      if (typeof value !== "number" && typeof value !== "string") return false;
      if (String(value).trim() === "" || !Number.isFinite(Number(value))) return false;
      return Number(value) >= (index < 2 ? 0 : -180) && Number(value) <= (index < 2 ? 360 : 180);
    });
  }

  function restore() {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey));
      if (Array.isArray(stored) && stored.length === fields.length && valid(stored)) return stored;
      const legacy = JSON.parse(localStorage.getItem(legacyKey));
      const snapshot = legacy?.fields || legacy;
      if (snapshot) {
        const values = fields.map((el) => snapshot[el.id]);
        if (valid(values)) return values;
      }
    } catch (e) { /* storage or legacy JSON unavailable */ }
    return defaults;
  }

  function fillFields(values) {
    fields.forEach((el, i) => { el.value = values[i]; });
  }

  fillFields(restore());

  function add(parent, tag, properties, value) {
    const node = document.createElementNS(NS, tag);
    Object.entries(properties).forEach(([name, val]) => node.setAttribute(name, val));
    if (value !== undefined) node.textContent = value;
    parent.appendChild(node);
    return node;
  }

  function draw() {
    if (!data) return;
    const rect = (radius, azimuth) => polar(radius, azimuth).map((n) => n.toFixed(2));
    chart.setAttribute("viewBox", "0 0 " + w + " " + h);
    const scene = document.createElementNS(NS, "g");
    const circle = (r, color, opacity) => add(scene, "circle", {
      cx, cy, r, fill: "none", stroke: color, "stroke-opacity": opacity,
    });
    const line = (a, b, color, width, dashed = false) => add(scene, "line", {
      x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: color,
      "stroke-width": width, "stroke-dasharray": dashed ? "6 5" : "none",
    });
    const label = (p, value, color, anchor = "middle", size = 15) => add(scene, "text", {
      x: p[0], y: p[1], fill: color, "font-size": size, "text-anchor": anchor,
      class: "cd-chart-label",
    }, value);
    const arc = (from, angle, radius, color, isSelected, dashed = false) => {
      const sweep = Math.abs(angle);
      if (sweep < 0.05) return;
      const path = "M " + rect(radius, from).join(" ") + " A " + radius + " " + radius +
        " 0 " + Number(sweep > 180) + " " + Number(angle > 0) + " " + rect(radius, from + angle).join(" ");
      add(scene, "path", { d: path, fill: "none", stroke: color,
        "stroke-width": isSelected ? 3 : 1.4, opacity: isSelected ? 1 : .72,
        "stroke-dasharray": dashed ? "4 4" : "none" });
    };
    [48, 90, 132, 174].forEach((r, i) => circle(r, "#78a4c9", i === 3 ? .55 : .24));
    for (let a = 0; a < 360; a += 5) {
      line(polar(174, a), polar(a % 30 === 0 ? 165 : 170, a), "#607f9c", 1);
    }
    [90, 180, 270].forEach((a) => {
      const point = polar(189, a);
      label([point[0], point[1] + 4], degrees(a), "#aabfd8", "middle", 12);
    });

    const north = [0, data.variation, data.correction];
    names.forEach((name, i) => {
      const point = polar(180, north[i]);
      line([cx, cy], polar(174, north[i]), colors[name], 2);
      // Keep north labels apart when two meridians coincide.
      label([point[0] + [-18, 0, 18][i], point[1] + [-1, -13, -1][i]], T("north_" + name), colors[name]);
    });
    const shift = (value) => normalize(value + 180) - 180;
    arc(0, shift(data.variation), 136, colors.magnetic, false);
    arc(data.variation, shift(data.deviation), 150, colors.compass, false);
    arc(0, shift(data.correction), 163, "#fff0c3", false);
    if (layer === "all") {
      [[data.variation, "d", 136], [data.variation * 2 + data.deviation, "δ", 150],
        [data.correction, T("delta"), 163]].forEach(([a, name, r], i) => {
        if (Math.abs([data.variation, data.deviation, data.correction][i]) >= 4) {
          const p = polar(r, a / 2);
          label([p[0], p[1] - 4], name, ["#eac47d", "#b9aaff", "#fff0c3"][i], "middle", 12);
        }
      });
    }

    const allAngles = { heading: data.heading, bearing: data.bearing, reciprocal: data.reciprocal };
    Object.entries(allAngles).forEach(([kind, angles], k) => {
      if (layer !== "all" && layer !== kind) return;
      const radii = [[66, 86, 105], [116, 139, 162], [78, 106, 154]][k];
      names.forEach((name, i) => {
        const active = selection[0] === kind && selection[1] === name;
        if (layer === "all" && kind === "reciprocal" && !active) return;
        const color = active ? colors.bearing : colors[name];
        arc(north[i], angles[name], radii[i], color, active, kind === "reciprocal");
        const labelAngle = north[i] + Math.max(0, angles[name] - (kind === "reciprocal" ? 16 : 18));
        const p = polar(radii[i] + 8, labelAngle);
        label(p, T("abbr_" + kind + "_" + name), color, "middle", 13);
      });
    });

    const reciprocalEnd = polar(174, data.reciprocal.true);
    line([cx, cy], reciprocalEnd, "#80cde7", 1.5, true);
    if (layer === "all" || layer === "reciprocal") {
      const direction = reciprocalEnd[0] > cx ? "start" : "end";
      const offset = direction === "start" ? 10 : -10;
      names.forEach((name, i) => label([reciprocalEnd[0] + offset, reciprocalEnd[1] + 15 * (i - 1)],
        T("abbr_reciprocal_" + name) + " " + degrees(data.reciprocal[name]), colors[name], direction, 12));
    }

    [["heading", colors.heading, 163], ["bearing", colors.bearing, 176]].forEach(([kind, color, radius]) => {
      const [x, y] = polar(radius, data[kind].true);
      line([cx, cy], [x, y], color, 2.6);
      add(scene, "circle", { cx: x, cy: y, r: 6, stroke: color, "stroke-width": 2, fill: "#142638" });
      add(scene, "circle", { cx: x, cy: y, r: 20, fill: "transparent", "data-cd-drag": kind, class: "cd-handle" });
      label([x + (x < cx ? -11 : 11), y + 5], T(kind === "heading" ? "course_line" : "target"),
        color, x < cx ? "end" : "start", 13);
    });
    if (layer === "all" && data.relative > 8 && data.relative < 352) {
      const a = data.relative <= 180 ? data.relative : data.relative - 360;
      arc(data.heading.true, a, 51, colors.heading, false);
      const p = polar(61, data.heading.true + a / 2);
      label(p, T("ku"), colors.heading, "middle", 12);
    }

    const ship = add(scene, "g", { transform: "translate(" + cx + " " + cy + ") rotate(" + data.heading.true + ")" });
    add(ship, "path", { d: "M0 -28Q10 -19 10 -8V18Q10 23 5 24H-5Q-10 23-10 18V-8Q-10-20 0-28Z",
      fill: "#6d9cb4", stroke: "#d4e9f3", "stroke-width": 1.4 });
    add(ship, "path", { d: "M-6 -12H6V-3H-6ZM-6 2H6V12H-6ZM-6 15H6V19H-6Z", fill: "#1e3f56" });
    chart.replaceChildren(scene);
  }

  function showFormula() {
    if (!data) return;
    const [kind, ref] = selection;
    const abbr = (k, r) => T("abbr_" + k + "_" + r);
    const isReciprocal = kind === "reciprocal";
    const from = reference;
    const offsets = { true: 0, magnetic: data.variation, compass: data.correction };
    const delta = offsets[from] - offsets[ref];
    const adjustment = (amount) => " + (" + signed(amount) + ")";
    const expression = (k) => {
      if (from === ref) return abbr(k, ref) + " = " + degrees(data[k][ref]);
      return abbr(k, ref) + " = " + abbr(k, from) + adjustment(delta) + " = " +
        degrees(data[k][from]) + adjustment(delta) + " = " + degrees(data[k][ref]);
    };
    find("cd-explain-title").textContent = T(kind + "_" + ref);
    find("cd-definition").textContent = T("def_" + kind, { north: T("def_north_" + ref) });
    find("cd-step").textContent = isReciprocal
      ? abbr(kind, ref) + " = (" + abbr("bearing", ref) + " + 180°) mod 360° = (" +
        degrees(data.bearing[ref]) + " + 180°) mod 360° = " + degrees(data.reciprocal[ref])
      : expression(kind);
    const r = data.relative;
    const relative = r < .005 ? T("ahead") : Math.abs(r - 180) < .005 ? T("astern") :
      T(r < 180 ? "right" : "left", { angle: number(r < 180 ? r : 360 - r) });
    find("cd-relative-result").textContent = T("relative", {
      az: degrees(r), relative: relative,
    });
  }

  function updateUi() {
    if (!data) return;
    panel.querySelectorAll("[data-cd-value]").forEach((button) => {
      const [kind, ref] = button.dataset.cdValue.split(":");
      button.textContent = T("abbr_" + kind + "_" + ref) + " " + degrees(data[kind][ref]);
      button.setAttribute("aria-pressed", String(kind === selection[0] && ref === selection[1]));
    });
    find("cd-correction").textContent = T("delta") + " = d + δ = " + signed(data.correction);
    showFormula();
    draw();
    updateTableStatus();
  }

  function updateTableStatus() {
    const note = tableError ? window.ShipHelperI18n.t(tableError, lang()) :
      useTable.checked && data?.applied ? table.detail(data.applied) : "";
    table.status("cd-table-status", note);
  }

  async function solve(mine) {
    const [ref, ...inputs] = fields;
    const values = [ref.value, ...inputs.map((el) => el.valueAsNumber)];
    const args = [...values];
    fields[4].readOnly = useTable.checked;
    if (useTable.checked) {
      args[4] = 0;
      args.push(table.currentTable());
    }
    tableError = "";
    table.status("cd-table-status", "");
    const incomplete = !valid(args.slice(0, 5));
    find("cd-invalid").hidden = !incomplete;
    find("cd-error").hidden = true;
    if (incomplete) return;

    let result;
    try {
      result = await window.ShipHelperPy.callCore("core.compass_diagram", "solve_diagram", args);
    } catch (error) {
      if (mine === ticket) {
        tableError = table.errorCode(error) || "";
        if (tableError) updateTableStatus();
        else find("cd-error").hidden = false;
      }
      return;
    }
    if (mine !== ticket) return;
    data = result;
    reference = values[0];
    if (valid(values)) {
      try { localStorage.setItem(storageKey, JSON.stringify(values)); } catch (e) { /* storage unavailable */ }
    }
    updateUi();
  }

  function queue() {
    ++ticket;
    if (frame !== null) return;
    frame = requestAnimationFrame(() => { frame = null; solve(ticket); });
  }

  fields[0].addEventListener("change", queue);
  useTable.addEventListener("change", queue);
  document.addEventListener(table.changed, () => { if (useTable.checked) queue(); });
  fields.slice(1).forEach((el) => el.addEventListener("input", queue));

  find("cd-reset").addEventListener("click", () => {
    fillFields(defaults);
    useTable.checked = false;
    layer = "all";
    selection = ["bearing", "true"];
    panel.querySelectorAll("[data-cd-layer]").forEach((b) => b.classList.toggle("active", b.dataset.cdLayer === layer));
    queue();
  });
  chart.addEventListener("pointerdown", (event) => {
    dragged = event.target.dataset.cdDrag || null;
    if (dragged) chart.setPointerCapture(event.pointerId);
  });
  chart.addEventListener("pointermove", (event) => {
    if (!dragged || !data) return;
    const matrix = chart.getScreenCTM();
    if (!matrix) return;
    const cursor = chart.createSVGPoint();
    cursor.x = event.clientX;
    cursor.y = event.clientY;
    const point = cursor.matrixTransform(matrix.inverse());
    const angle = Math.atan2(point.x - cx, cy - point.y) * 180 / Math.PI;
    const basis = fields[0].value;
    const shift = basis === "true" ? 0 : basis === "magnetic" ? data.variation : data.correction;
    const field = fields[dragged === "heading" ? 1 : 2];
    field.value = String(Math.round(normalize(angle - shift) * 10) % 3600 / 10);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  chart.addEventListener("lostpointercapture", () => { dragged = null; });

  panel.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.cdLayer) {
      layer = button.dataset.cdLayer;
      panel.querySelectorAll("[data-cd-layer]").forEach((b) => b.classList.toggle("active", b === button));
      draw();
    }
    if (button.dataset.cdValue) {
      selection = button.dataset.cdValue.split(":");
      if (layer !== "all" && layer !== selection[0]) {
        layer = selection[0];
        panel.querySelectorAll("[data-cd-layer]").forEach((b) => b.classList.toggle("active", b.dataset.cdLayer === layer));
      }
      updateUi();
    }
    if (button.dataset.cdTab) {
      panel.querySelectorAll("[data-cd-tab]").forEach((b) => b.classList.toggle("active", b === button));
      panel.querySelectorAll("[data-cd-screen]").forEach((el) => { el.hidden = el.dataset.cdScreen !== button.dataset.cdTab; });
    }
    if (button.id === "cd-check") {
      const result = find("cd-answer").valueAsNumber;
      find("cd-feedback").textContent = T(!Number.isFinite(result) ? "enter_answer" :
        result >= 0 && result <= 360 && Math.abs(normalize(result) - 22) < .05 ? "correct" : "try_again");
    }
  });

  document.addEventListener("shiphelper:ready", queue);
  document.addEventListener("shiphelper:langchange", () => {
    updateUi();
    find("cd-feedback").textContent = "";
  });
})();
