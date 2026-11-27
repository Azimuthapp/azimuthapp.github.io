(() => {
  const root = document.getElementById("lights-360");
  if (!root) return;
  const find = (id) => document.getElementById(id);
  const canvas = find("lights-viewport"), ctx = canvas.getContext("2d");
  const sectors = find("lights-sectors"), dial = sectors.getContext("2d");
  if (!ctx || !dial) {
    find("lights-render-error").hidden = false;
    return;
  }
  const picker = find("lights-preset"), heading = find("lights-angle"), tilt = find("lights-tilt");
  const legend = find("lights-legend"), query = find("lights-quiz");
  const { presets, types, visible, wrap } = window.AzimuthLightsData;
  const lang = () => document.documentElement.lang || "ru";
  const T = (key, params) => window.ShipHelperI18n.t("lights." + key, lang(), params);
  const unlocked = () => !!window.ShipHelperLicense?.isActivated();
  const available = () => presets.filter((p) => p.demo || unlocked());
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let selected = presets[0], angle = 68, elevation = 15, view = "3d";
  const only = find("lights-only");
  let active = false, paused = reduceMotion.matches, frame = null, renderedAt = 0, time = 0, dragging = null;
  let question = null;

  function fit(element, context) {
    const bounds = element.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const ratio = Math.min(devicePixelRatio || 1, 1.75);
    const w = Math.round(bounds.width * ratio), h = Math.round(bounds.height * ratio);
    if (element.width !== w || element.height !== h) { element.width = w; element.height = h; }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    return bounds;
  }

  function draw() {
    const dimension = fit(canvas, ctx);
    if (!dimension) return;
    canvas.dataset.azimuth = String(angle);
    const answering = Boolean(question && !question.answered);
    const simplified = view === "diagram";
    canvas.dataset.renderMode = answering && only.checked ? "lights" : simplified ? "diagram" : answering ? "outline" : "3d";
    window.AzimuthShipLightView.render(ctx, dimension.width, dimension.height, selected, angle, time, {
      lampsOnly: answering && only.checked, outline: answering, simplified, tilt: elevation,
    });
  }

  function radar() {
    if (sectors.hidden) return;
    const dimension = fit(sectors, dial);
    if (!dimension) return;
    const { width: w, height: h } = dimension;
    const x = w / 2, y = h / 2 + 1, radius = Math.min(w * .28, h * .34);
    const rad = Math.PI / 180, alpha = (a) => (a - 90) * rad;
    dial.clearRect(0, 0, w, h);
    const entries = [];
    selected.lamps.forEach((lamp) => { if (!entries.includes(lamp.type)) entries.push(lamp.type); });
    entries.forEach((kind) => {
      const type = types[kind];
      const d = ["port", "starboard"].includes(kind) ? .77 : type.end - type.start === 360 ? .93 : 1;
      dial.beginPath();
      if (type.end - type.start < 360) dial.moveTo(x, y);
      dial.arc(x, y, radius * d, alpha(type.start), alpha(type.end));
      dial.closePath();
      dial.fillStyle = type.color + "22";
      dial.strokeStyle = type.color + "80";
      dial.fill(); dial.stroke();
    });
    dial.save();
    dial.translate(x, y);
    dial.fillStyle = "#9cb8cd";
    dial.strokeStyle = "#daeaf1";
    dial.beginPath(); dial.moveTo(0, -18); dial.lineTo(7, -7); dial.lineTo(7, 15);
    dial.lineTo(-7, 15); dial.lineTo(-7, -7); dial.closePath(); dial.fill(); dial.stroke();
    dial.restore();
    const az = alpha(angle), ox = x + radius * 1.08 * Math.cos(az), oy = y + radius * 1.08 * Math.sin(az);
    dial.strokeStyle = "#91ebff";
    dial.setLineDash([4, 4]);
    dial.beginPath(); dial.moveTo(x, y); dial.lineTo(ox, oy); dial.stroke();
    dial.setLineDash([]);
    dial.fillStyle = "#93eeff";
    dial.beginPath(); dial.arc(ox, oy, 4.2, 0, 2 * Math.PI); dial.fill();

    dial.textAlign = "center";
    dial.font = "12px Segoe UI, sans-serif";
    dial.fillStyle = "#bcd3e8";
    dial.fillText(T("bow"), x, y - radius - 10);
    dial.fillText(T("stern_view"), x, y + radius + 20);
    dial.fillText("L", x - radius - 15, y + 4);
    dial.fillText("R", x + radius + 15, y + 4);
  }

  function rebuildReadout() {
    const masked = question && !question.answered;
    find("lights-details").hidden = !!masked;
    find("lights-only-toggle").hidden = !masked;
    find("lights-layout").classList.toggle("lights-single", !!masked);
    find("lights-browse").hidden = !!question;
    find("lights-pattern").textContent = selected.length ?
      T("meta", { length: selected.length, motion: T(selected.underway ? "way" : "no_way") }) :
      T("object_meta");
    find("lights-rule").textContent = T("rule", { number: selected.rule });
    find("lights-rule").disabled = !unlocked();
    find("lights-orientation").textContent = T("observer", { angle: String(angle).padStart(3, "0") });
    find("lights-angle-value").textContent = String(angle).padStart(3, "0") + "°";
    find("lights-pause").textContent = T(paused ? "play" : "pause");
    tilt.closest(".field").hidden = view === "diagram";
    root.querySelectorAll("[data-light-view]").forEach((button) => {
      const current = button.dataset.lightView === view;
      button.classList.toggle("active", current);
      button.setAttribute("aria-pressed", String(current));
    });
    find("lights-views").querySelectorAll("button").forEach((b) => {
      const selectedDirection = Number(b.dataset.azimuth) === angle;
      b.classList.toggle("active", selectedDirection);
      b.setAttribute("aria-pressed", String(selectedDirection));
    });
    if (masked) { draw(); return; }

    const groups = new Map();
    selected.lamps.forEach((lamp) => {
      if (!groups.has(lamp.name)) groups.set(lamp.name, []);
      groups.get(lamp.name).push(lamp);
    });
    legend.replaceChildren();
    for (const [name, lights] of groups) {
      const row = document.createElement("li");
      const shown = lights.filter((lamp) => visible(lamp, angle)).length;
      row.className = "lights-legend-item" + (shown ? "" : " lights-legend-hidden");
      const caption = document.createElement("span");
      const dots = document.createElement("span");
      dots.className = "lights-dots";
      Array.from(new Set(lights.map((lamp) => types[lamp.type].color))).forEach((color) => {
        const dot = document.createElement("i");
        dot.style.backgroundColor = color;
        dots.append(dot);
      });
      caption.append(dots, T("lamp_" + name));
      const status = document.createElement("b");
      status.textContent = T(shown ? "visible" : "concealed", { count: shown, total: lights.length });
      row.append(caption, status);
      legend.append(row);
    }
    radar();
    draw();
  }

  function renderOptions() {
    picker.replaceChildren();
    for (const preset of available()) {
      const option = document.createElement("option");
      option.value = preset.id;
      option.textContent = T(preset.id);
      picker.add(option);
    }
    if (!available().includes(selected)) { question = null; setMode(false); selected = presets[0]; }
    picker.value = selected.id;
    find("lights-demo-note").hidden = unlocked();
    renderQuestion();
    rebuildReadout();
  }

  function setAngle(value) {
    angle = wrap(Math.round(value));
    heading.value = angle;
    rebuildReadout();
  }

  function loop(now) {
    frame = null;
    if (!active || paused || document.hidden) { renderedAt = 0; return; }
    if (!renderedAt || now - renderedAt > 36) {
      time += renderedAt ? Math.min((now - renderedAt) / 1000, .15) : 0;
      renderedAt = now;
      draw();
    }
    frame = requestAnimationFrame(loop);
  }
  function checkAnimation() {
    if (active && !paused && frame === null && !document.hidden) frame = requestAnimationFrame(loop);
  }

  function renderQuestion() {
    query.hidden = !question;
    if (!question) return;
    const answers = find("lights-answers");
    answers.replaceChildren();
    question.answers.forEach((preset) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "trainer-option";
      b.dataset.lightAnswer = preset.id;
      b.textContent = T(preset.id);
      b.disabled = !!question.answered;
      b.classList.toggle("correct", !!question.answered && preset === selected);
      b.classList.toggle("wrong", !!question.answered && preset.id === question.answer && preset !== selected);
      answers.append(b);
    });
    find("lights-quiz-feedback").textContent = question.answered
      ? T(question.answer === selected.id ? "correct" : "incorrect", { vessel: T(selected.id), rule: selected.rule }) : "";
  }

  const randomize = (items) => {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  };
  const signature = (p, az) => p.lamps.filter((lamp) => visible(lamp, az))
    .map((lamp) => types[lamp.type].color).sort().join(",");
  function nextQuestion() {
    const options = available().filter((p) => p.quizAzimuth !== null);
    let pool = options.filter((p) => p !== selected);
    if (pool.length === 0) pool = options;
    selected = randomize(pool)[0];
    const base = signature(selected, selected.quizAzimuth);
    const alternatives = randomize(options.filter((p) => p !== selected && signature(p, selected.quizAzimuth) !== base));
    question = { answered: false, answers: randomize([selected, ...alternatives.slice(0, 3)]), answer: null };
    renderQuestion();
    setAngle(selected.quizAzimuth);
  }

  function setMode(quiz) {
    root.querySelectorAll("[data-light-tab]").forEach((b) => b.classList.toggle("active", (b.dataset.lightTab === "quiz") === quiz));
    if (quiz) { nextQuestion(); return; }
    question = null;
    selected = available().find((p) => p.id === picker.value) || presets[0];
    renderQuestion();
    setAngle(68);
  }

  root.addEventListener("click", (event) => {
    const b = event.target.closest("button");
    if (!b) return;
    if (b.dataset.lightTab) setMode(b.dataset.lightTab === "quiz");
    if (b.dataset.lightView) {
      view = b.dataset.lightView;
      rebuildReadout();
    }
    if (b.dataset.azimuth) setAngle(Number(b.dataset.azimuth));
    if (b.id === "lights-pause") {
      paused = !paused;
      rebuildReadout();
      checkAnimation();
    }
    if (b.id === "lights-next") nextQuestion();
    if (b.id === "lights-rule") window.ShipHelperTrainer?.openRule(selected.rule);
    if (b.dataset.lightAnswer && question && !question.answered) {
      question.answer = b.dataset.lightAnswer;
      question.answered = true;
      renderQuestion();
      rebuildReadout();
    }
  });
  picker.addEventListener("change", () => {
    selected = available().find((p) => p.id === picker.value) || presets[0];
    rebuildReadout();
  });
  heading.addEventListener("input", () => setAngle(heading.valueAsNumber));
  tilt.addEventListener("input", () => { elevation = tilt.valueAsNumber; draw(); });
  find("lights-show-sectors").addEventListener("change", (event) => {
    sectors.hidden = !event.target.checked;
    radar();
  });
  only.addEventListener("change", draw);
  canvas.addEventListener("pointerdown", (event) => {
    dragging = { x: event.clientX, y: event.clientY, angle, elevation };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    elevation = Math.round(Math.min(35, Math.max(3, dragging.elevation - (event.clientY - dragging.y) * .12)));
    tilt.value = elevation;
    setAngle(dragging.angle + (event.clientX - dragging.x) * .72);
  });
  canvas.addEventListener("lostpointercapture", () => { dragging = null; });
  new ResizeObserver(() => { draw(); radar(); }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    active = entry.isIntersecting;
    if (active) { rebuildReadout(); checkAnimation(); }
  }).observe(canvas);
  document.addEventListener("visibilitychange", checkAnimation);
  document.addEventListener("shiphelper:licensechange", renderOptions);
  document.addEventListener("shiphelper:langchange", renderOptions);
  document.addEventListener("shiphelper:ready", renderOptions);
})();
