/* Резервная копия всех данных пользователя в один файл .azimuth и восстановление (2.1).
 *
 * В копию входят все ключи shiphelper-* из localStorage: журналы тревог и корректуры, профили
 * «Моё судно», введённые значения расчётов, избранное, статистика и ошибки экзаменов, тема и
 * язык, текст ключа активации. НЕ входят: код устройства браузера (shiphelper-device-id) и
 * отметки времени защиты лицензии — иначе копия переносила бы чужое «устройство» и время.
 *
 * Формат: JSON {app:"AZIMUTH Navigator", kind:"backup", v:1, created, version, data, sum}, где sum —
 * SHA-512 (первые 16 байт, hex) от JSON.stringify(data): испорченный или чужой файл ничего не меняет.
 * Восстановление: «Заменить всё» (перед заменой текущие данные сохраняются в
 * shiphelper-__pre-restore — на случай ошибки) или «Добавить недостающее» (только ключи, которых нет).
 */
(function () {
  const PREFIX = "shiphelper-";
  const LAST_KEY = "shiphelper-backup-last";
  const PRE_KEY = "shiphelper-__pre-restore";
  const LICENSE_KEY = "shiphelper-license";
  const SKIP = new Set(["shiphelper-device-id", "shiphelper-license-seen", "shiphelper-license-net", "shiphelper-license-burned", "shiphelper-license-remind",
    "shiphelper-__store-ts", PRE_KEY, LAST_KEY]);
  const REMIND_DAYS = 30;
  // ключи, по которым видно, что пользователю есть что терять
  const VALUABLE = ["shiphelper-drill-log", "shiphelper-notices-log", "shiphelper-ship-profiles", "shiphelper-exam", "shiphelper-favorites"];

  const lang = () => document.documentElement.lang || "ru";
  const T = (k, p) => window.ShipHelperI18n.t(k, lang(), p);
  const $ = (id) => document.getElementById(id);

  function hex(bytes) { return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""); }
  function checksum(data) {
    const s = JSON.stringify(data);
    if (window.nacl && window.nacl.hash) return hex(window.nacl.hash(new TextEncoder().encode(s)).slice(0, 16));
    let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;   // запасной вариант
    return "x" + (h >>> 0).toString(16);
  }

  function collect() {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX) && !SKIP.has(k)) data[k] = localStorage.getItem(k);
    }
    return data;
  }

  function stamp() {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function save() {
    const data = collect();
    const file = { app: "AZIMUTH Navigator", kind: "backup", v: 1, created: new Date().toISOString(),
      version: window.ShipHelperAppVersion || "", data, sum: checksum(data) };
    const blob = new Blob([JSON.stringify(file, null, 1)], { type: "application/json" });
    window.ShipHelperDocx.download(blob, `AZIMUTH-backup-${stamp()}.azimuth`);
    try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch (e) {}
    flush();
    status(T("backup.saved"), false);
    renderReminder();
  }

  function parse(text) {
    let f;
    try { f = JSON.parse(text); } catch (e) { return { error: "backup.err_format" }; }
    if (!f || f.kind !== "backup" || typeof f.data !== "object" || !f.data) return { error: "backup.err_format" };
    if (f.v !== 1) return { error: "backup.err_version" };
    if (f.sum !== checksum(f.data)) return { error: "backup.err_damaged" };
    const keys = Object.keys(f.data).filter((k) => k.startsWith(PREFIX) && !SKIP.has(k) && typeof f.data[k] === "string");
    if (!keys.length) return { error: "backup.err_empty" };
    return { file: f, keys };
  }

  function apply(parsed, mode) {
    const { file, keys } = parsed;
    try {
      if (mode === "replace") {
        localStorage.setItem(PRE_KEY, JSON.stringify(collect()));
        // активация этого устройства не стирается: ключ из копии ставится, только если своего нет
        Object.keys(collect()).filter((k) => k !== LICENSE_KEY).forEach((k) => localStorage.removeItem(k));
        keys.forEach((k) => { if (k !== LICENSE_KEY || localStorage.getItem(k) == null) localStorage.setItem(k, file.data[k]); });
      } else {
        keys.forEach((k) => { if (localStorage.getItem(k) == null) localStorage.setItem(k, file.data[k]); });
      }
      localStorage.setItem(LAST_KEY, String(Date.now()));
    } catch (e) {
      status(T("backup.err_write"), true);
      return;
    }
    flush();
    // всё приложение читает данные при запуске — перезапускаем страницу
    setTimeout(() => location.reload(), 150);
  }

  // программа для Windows/Android дублирует данные в свой файл — записать сразу
  function flush() {
    try { if (window.AzimuthStoreFlush) window.AzimuthStoreFlush(); } catch (e) {}
  }

  function status(text, isError) {
    const el = $("backup-status");
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("warning", !!isError);
  }

  /* ------------------------ окно подтверждения ------------------------- */
  function askMode(parsed) {
    let bd = $("backup-confirm");
    if (!bd) {
      bd = document.createElement("div");
      bd.className = "about-modal-backdrop";
      bd.id = "backup-confirm";
      bd.innerHTML = `<div class="about-modal backup-confirm">
        <div class="about-modal-header"><span class="about-modal-title"></span><button class="calc-picker-modal-close" aria-label="Close"></button></div>
        <div class="about-modal-body"><p class="backup-confirm-text"></p>
          <div class="backup-actions">
            <button type="button" class="btn-primary" data-mode="replace"></button>
            <button type="button" class="btn-secondary" data-mode="merge"></button>
          </div>
          <p class="field-hint backup-confirm-note"></p>
        </div></div>`;
      document.body.appendChild(bd);
      bd.addEventListener("click", (e) => {
        if (e.target === bd || e.target.closest(".calc-picker-modal-close")) { bd.hidden = true; return; }
        const b = e.target.closest("[data-mode]");
        if (b && bd._parsed) { bd.hidden = true; apply(bd._parsed, b.dataset.mode); }
      });
    }
    const f = parsed.file;
    const when = new Date(f.created);
    bd._parsed = parsed;
    bd.querySelector(".about-modal-title").textContent = T("backup.restore_title");
    bd.querySelector(".backup-confirm-text").textContent = T("backup.restore_text", {
      date: isNaN(when) ? "—" : when.toLocaleString(lang() === "en" ? "en-GB" : "ru-RU", { dateStyle: "medium", timeStyle: "short" }),
      version: f.version || "—", n: parsed.keys.length });
    bd.querySelector('[data-mode="replace"]').textContent = T("backup.replace");
    bd.querySelector('[data-mode="merge"]').textContent = T("backup.merge");
    bd.querySelector(".backup-confirm-note").textContent = T("backup.restore_note");
    bd.hidden = false;
  }

  function pickFile() {
    let inp = $("backup-file");
    if (!inp) {
      inp = document.createElement("input");
      inp.type = "file";
      inp.id = "backup-file";
      inp.accept = ".azimuth,.json,application/json";
      inp.hidden = true;
      document.body.appendChild(inp);
      inp.addEventListener("change", () => {
        const f = inp.files && inp.files[0];
        inp.value = "";
        if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          const p = parse(String(r.result));
          if (p.error) { status(T(p.error), true); return; }
          askMode(p);
        };
        r.onerror = () => status(T("backup.err_format"), true);
        r.readAsText(f);
      });
    }
    inp.click();
  }

  /* --------------------------- напоминание ----------------------------- */
  function lastBackup() { try { return Number(localStorage.getItem(LAST_KEY)) || 0; } catch (e) { return 0; } }
  function hasValuable() {
    try { return VALUABLE.some((k) => { const v = localStorage.getItem(k); return v && v.length > 4; }); } catch (e) { return false; }
  }
  function renderReminder() {
    const el = $("home-backup");
    if (!el) return;
    const last = lastBackup();
    const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
    const show = hasValuable() && (days === null || days >= REMIND_DAYS);
    el.hidden = !show;
    if (!show) return;
    el.querySelector(".home-backup-text").textContent = days === null ? T("backup.remind_never") : T("backup.remind_days", { n: days });
  }
  function renderAbout() {
    const el = $("backup-last");
    if (!el) return;
    const last = lastBackup();
    el.textContent = last ? T("backup.last", { date: new Date(last).toLocaleDateString(lang() === "en" ? "en-GB" : "ru-RU") }) : T("backup.last_never");
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-backup-save]")) save();
    else if (e.target.closest("[data-backup-restore]")) pickFile();
    else if (e.target.closest("#about-btn")) setTimeout(() => { status("", false); renderAbout(); }, 0);
    else if (e.target.closest('.sidebar-nav button[data-group="home"]')) setTimeout(renderReminder, 0);
  });
  document.addEventListener("shiphelper:langchange", () => { renderReminder(); renderAbout(); });
  function start() {
    window.ShipHelperI18n.preloadI18n().then(() => { renderReminder(); renderAbout(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else setTimeout(start, 0);

  window.ShipHelperBackup = { save, pickFile, _collect: collect, _parse: parse, _apply: apply, _checksum: checksum };
})();
