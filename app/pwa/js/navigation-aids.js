(() => {
  const $ = (id) => document.getElementById(id);
  const lang = () => document.documentElement.lang || "ru";
  const { t } = window.ShipHelperI18n;
  const { callCore } = window.ShipHelperPy;
  const T = (key, params) => t("navigation." + key, lang(), params);
  const key = "shiphelper-compass-deviation";
  const changed = "shiphelper:deviationchange";
  const headingStep = 15;
  const headingCount = 360 / headingStep;
  const publish = () => document.dispatchEvent(new Event(changed));
  const ship = () => window.ShipHelperShip?.active();
  const number = (n, digits = 3) => n.toLocaleString(lang(), { maximumFractionDigits: digits });
  const signed = (n) => (n < 0 ? "−" : "+") + number(Math.abs(n));
  const angle = (n) => number(n < 360 && Math.round(n * 1000) === 360000 ? 0 : n) + "°";
  const errorCode = (error) => String(error?.message || error).match(/ValueError:\s*(err\.[\w.]+)/)?.[1];
  const errorText = (error) => t(errorCode(error) || "app.calc_error", lang());

  function currentTable() {
    let table;
    const profile = ship();
    try { table = profile ? profile.compass_deviation : JSON.parse(localStorage.getItem(key)); }
    catch (error) { /* Storage unavailable. */ }
    // Preserve measurements if a card was saved in the earlier 45° test build.
    if (Array.isArray(table) && table.length === 8) {
      const old = table;
      table = Array.from({ length: headingCount }, (_, i) => i % 3 === 0 ? old[i / 3] : null);
    }
    return Array.from({ length: headingCount }, (_, i) => {
      const value = Array.isArray(table) ? table[i] : null;
      return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 180 ? value : null;
    });
  }

  function status(id, text) {
    const el = $(id);
    el.textContent = text;
    el.hidden = !text;
  }

  function detail(data) {
    const params = { course: angle(data.course), delta: signed(data.deviation) + "°" };
    if (data.left_course === data.right_course) return T("table_exact", params);
    return T("table_interpolation", { ...params,
      left: angle(data.left_course), right: angle(data.right_course),
      first: signed(data.left_deviation), second: signed(data.right_deviation),
    });
  }

  window.AzimuthDeviation = { currentTable, detail, errorCode, errorText, status, changed };

  const rows = $("dev-rows");
  rows.innerHTML = Array.from({ length: headingCount }, (_, i) => {
    const course = String(i * headingStep).padStart(3, "0");
    const id = "dev-heading-" + i;
    return '<tr><th scope="row" id="' + id + '">' + course + '°</th>' +
      '<td><div class="field"><input type="number" min="0" max="180" step="any" inputmode="decimal" aria-labelledby="' + id + ' dev-value-label"></div></td>' +
      '<td><div class="field"><select aria-labelledby="' + id + ' dev-side-label"><option value="1">E +</option><option value="-1">W −</option></select></div></td></tr>';
  }).join("") + '<tr><th scope="row">360°</th><td colspan="2"><span id="dev-north">—</span> <span data-i18n="navigation.same_north"></span></td></tr>';
  const magnitudes = [...rows.querySelectorAll("input")];
  const sides = [...rows.querySelectorAll("select")];

  function north() {
    const value = magnitudes[0].valueAsNumber;
    $("dev-north").textContent = Number.isFinite(value) ? signed(value * Number(sides[0].value)) + "°" : "—";
  }

  function showScope() {
    const vessel = ship();
    const name = typeof vessel?.name === "string" ? vessel.name.trim() : "";
    $("dev-scope").textContent = vessel ? T("table_ship", { name: name || t("ship.unnamed", lang()) }) : T("table_local");
  }

  function loadTable() {
    currentTable().forEach((value, i) => {
      magnitudes[i].value = value === null ? "" : String(Math.abs(value));
      sides[i].value = value < 0 ? "-1" : "1";
    });
    north();
    showScope();
    status("dev-save-status", "");
    publish();
  }

  $("dev-form").addEventListener("input", () => {
    north();
    status("dev-save-status", T("table_unsaved"));
  });
  $("dev-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const values = magnitudes.map((input, i) => input.value === "" ? null : input.valueAsNumber * Number(sides[i].value));
    if (!values.every((value) => value === null || (Number.isFinite(value) && Math.abs(value) <= 180))) {
      status("dev-save-status", t("err.navigation.table_value", lang()));
      return;
    }
    let saved = false;
    try {
      if (ship()) saved = window.ShipHelperShip.saveCompassDeviation(values);
      else {
        localStorage.setItem(key, JSON.stringify(values));
        saved = true;
      }
    } catch (error) { /* Report storage unavailable. */ }
    status("dev-save-status", T(saved ? "table_saved" : "table_save_error"));
    if (saved) publish();
  });
  document.addEventListener("shiphelper:shipchange", loadTable);
  window.addEventListener("storage", (event) => {
    if (event.key === key && !ship()) loadTable();
  });
  loadTable();

  function line(parent, css, text) {
    const el = document.createElement("div");
    el.className = css;
    el.textContent = text;
    parent.appendChild(el);
    return el;
  }

  function show(id, value, render) {
    const out = $(id);
    out.replaceChildren();
    out.hidden = !value;
    if (value?.error) line(out, "field-hint warning", errorText(value.error));
    else if (value) render(out, value);
  }

  function answer(out, label, result) {
    const row = line(out, "cd-math nav-answer", label);
    const value = document.createElement("strong");
    value.textContent = result;
    row.appendChild(value);
  }

  function rangeResult(out, { result, eye, object }) {
    const miles = (distance) => number(distance, 2) + " " + T("nm");
    answer(out, T("horizon_result"), miles(result.horizon));
    line(out, "cd-math", "Dₑ = " + T("factor") + " × √" + number(eye) + " = " + miles(result.horizon));
    if (result.range != null) {
      answer(out, T("range_result"), miles(result.range));
      line(out, "cd-math", "D = " + T("factor") + " × (√" + number(eye) + " + √" + number(object) +
        ") = " + miles(result.range));
    }
  }

  const rose = $("rhumb-point");
  const rhumbAngle = $("rhumb-angle");
  const kind = $("rhumb-kind");
  const useTable = $("rhumb-use-table");

  function setupRhumbFields() {
    rhumbAngle.disabled = rose.value !== "";
    $("rhumb-deviation").readOnly = useTable.checked;
    const bearingFromTable = useTable.checked && kind.value === "bearing";
    $("rhumb-course-field").hidden = !bearingFromTable;
    $("rhumb-course").required = bearingFromTable;
    $("rhumb-course").disabled = !bearingFromTable;
  }

  function rhumbResult(out, { result, input, reference, variation, mode }) {
    const abbr = (ref) => t("diagram.abbr_" + mode + "_" + ref, lang());
    for (const ref of ["compass", "magnetic", "true"]) {
      const point = result.points[ref];
      const named = point.exact ? point.name : T("nearest", { point: point.name });
      answer(out, abbr(ref) + " · " + t("diagram." + ref, lang()), angle(result.angles[ref]) + " · " + named);
    }
    if (result.applied) line(out, "field-hint", detail(result.applied));
    line(out, "cd-math", t("diagram.delta", lang()) + " = δ + d = (" + signed(result.deviation) +
      "°) + (" + signed(variation) + "°) = " + signed(result.correction) + "°");
    const step = (from, to, sign, correction, symbol, value) => {
      line(out, "cd-math", abbr(to) + " = " + abbr(from) + " " + sign + " " + symbol +
        " = (" + angle(value) + " " + sign + " (" + signed(correction) + "°)) mod 360° = " + angle(result.angles[to]));
    };
    if (reference === "compass") step("compass", "magnetic", "+", result.deviation, "δ", input);
    else if (reference === "true") step("true", "magnetic", "−", variation, "d", input);
    if (reference !== "compass") step("magnetic", "compass", "−", result.deviation, "δ", result.angles.magnetic);
    if (reference !== "true") step("magnetic", "true", "+", variation, "d", result.angles.magnetic);
  }

  function wireCalculation(id, read, render) {
    const form = $(id + "-form");
    const outId = id + "-result";
    let last, sequence = 0;
    const refresh = () => show(outId, last, render);
    function clear() {
      sequence++;
      last = null;
      refresh();
    }
    form.addEventListener("input", clear);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (id === "rhumb" && !window.ShipHelperLicense.isActivated()) return;
      const ticket = ++sequence;
      let value;
      try { value = await read(); }
      catch (error) { value = { error }; }
      if (ticket !== sequence) return;
      last = value;
      refresh();
    });
    document.addEventListener("shiphelper:langchange", refresh);
    return clear;
  }

  const clearRange = wireCalculation("geo", async () => {
    const eye = $("geo-eye").valueAsNumber;
    const object = $("geo-object").value === "" ? null : $("geo-object").valueAsNumber;
    const result = await callCore("core.navigation_aids", "geographic_range", [eye, object]);
    return { result, eye, object };
  }, rangeResult);

  const clearRhumb = wireCalculation("rhumb", async () => {
    const reference = $("rhumb-reference").value;
    const input = rose.value === "" ? rhumbAngle.valueAsNumber : Number(rose.value);
    const variation = $("rhumb-variation").valueAsNumber;
    const table = useTable.checked ? currentTable() : null;
    const deviation = table ? 0 : $("rhumb-deviation").valueAsNumber;
    const mode = kind.value;
    const course = table && mode === "bearing" ? $("rhumb-course").valueAsNumber : null;
    const result = await callCore("core.navigation_aids", "convert_rhumb",
      [reference, input, variation, deviation, mode, table, course]);
    return { result, input, reference, variation, mode };
  }, rhumbResult);

  $("rhumb-form").addEventListener("change", setupRhumbFields);
  document.addEventListener(changed, () => { if (useTable.checked) clearRhumb(); });
  document.addEventListener("shiphelper:licensechange", () => { if (!window.ShipHelperLicense.isActivated()) clearRhumb(); });
  document.addEventListener("shiphelper:ready", async () => {
    showScope();
    try {
      const points = await callCore("core.navigation_aids", "compass_points", []);
      for (const { name, degrees } of points) rose.add(new Option(name, String(degrees)));
    } catch (error) { rose.disabled = true; }
    setupRhumbFields();
  });
  document.addEventListener("shiphelper:langchange", () => { showScope(); north(); });
  setupRhumbFields();
  window.ShipHelperCalcReset["geographic-range"] = clearRange;
  window.ShipHelperCalcReset.compass = () => {
    $("compass-use-table").dispatchEvent(new Event("change"));
  };
})();
