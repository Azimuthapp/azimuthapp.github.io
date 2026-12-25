/*
 * Удобство ввода (2.1):
 *  1. Запятая в числовых полях. В полях type="number" браузер не принимает «12,5»
 *     (значение становится пустым). Запятая, набранная с любой клавиатуры, заменяется точкой.
 *  2. Enter в поле расчёта нажимает ближайшую следующую кнопку «Рассчитать» той же карточки.
 */
(function () {
  "use strict";

  function isNumberInput(el) {
    return el && el.tagName === "INPUT" && el.type === "number";
  }

  // beforeinput ловит и физическую клавиатуру, и экранную клавиатуру Android (там key = "Unidentified").
  document.addEventListener("beforeinput", (e) => {
    const el = e.target;
    if (!isNumberInput(el) || typeof e.data !== "string" || e.data.indexOf(",") < 0) return;
    e.preventDefault();
    const text = e.data.replace(/,/g, ".");
    if (!document.execCommand("insertText", false, text)) {
      el.value = (el.value || "") + text;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, true);

  // Запасной путь для браузеров без beforeinput на type=number.
  document.addEventListener("keydown", (e) => {
    const el = e.target;
    if (isNumberInput(el) && (e.key === "," || e.key === "Decimal") && !e.defaultPrevented) {
      e.preventDefault();
      if (!document.execCommand("insertText", false, ".")) el.value = (el.value || "") + ".";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }, true);

  function nextCalcButton(el) {
    const scope = el.closest(".calc-page .card, .calc-page, .card");
    if (!scope) return null;
    const buttons = Array.from(scope.querySelectorAll(".btn-primary"))
      .filter((b) => !b.disabled && b.offsetParent !== null);
    return buttons.find((b) => el.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) || null;
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    const el = e.target;
    if (!el || el.tagName !== "INPUT") return;
    if (!/^(number|text|date|time|datetime-local)$/.test(el.type)) return;
    if (!el.closest(".calc-page")) return;
    if (el.closest(".dyn-table")) return; // в таблицах Enter не должен запускать расчёт посреди ввода строк
    const btn = nextCalcButton(el);
    if (!btn) return;
    e.preventDefault();
    btn.click();
  });

  /* ---- 3. «Копировать результат» в каждой карточке результата ---- */
  const T = (k) => window.ShipHelperI18n ? window.ShipHelperI18n.t(k, document.documentElement.lang || "ru") : k;
  const COPY_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 00-1.5-1.5H6A1.5 1.5 0 004.5 6v8A1.5 1.5 0 006 15.5h2.5"/></svg>';

  function resultText(box) {
    // innerText живого блока: учитывает видимость (свёрнутые шаги не попадут) и переносы строк.
    box.classList.add("az-copying"); // без заглавных из CSS, без кнопок «Копировать»/«Показать шаги»
    let raw = box.innerText || "";
    box.classList.remove("az-copying");
    // «Подпись  значение» в одной строке у карточек дальности/румбов
    box.querySelectorAll(".nav-answer").forEach((row) => {
      const strong = row.querySelector("strong");
      if (!strong) return;
      const label = row.firstChild && row.firstChild.nodeType === 3 ? row.firstChild.textContent.trim() : "";
      const val = strong.textContent.trim();
      if (label && val) raw = raw.replace(label + val, label + ": " + val).replace(label + "\n" + val, label + ": " + val);
    });
    const lines = raw.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean)
      .filter((l) => l !== "›");
    const page = box.closest(".calc-page");
    const title = page && page.querySelector(".card-title");
    const head = title ? title.textContent.replace(/\s+/g, " ").trim() : "";
    return (head ? head + "\n" : "") + lines.join("\n") + "\n— AZIMUTH Navigator";
  }

  async function copyText(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy"); ta.remove(); return ok;
    } catch (e) { return false; }
  }

  function addCopyButtons() {
    document.querySelectorAll(".calc-page .result, .calc-page .nav-result").forEach((box) => {
      if (box.querySelector(":scope > .result-copy")) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "result-copy";
      btn.innerHTML = COPY_ICON + '<span data-i18n="result.copy">' + T("result.copy") + "</span>";
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const ok = await copyText(resultText(box));
        const span = btn.querySelector("span");
        span.textContent = T(ok ? "result.copied" : "result.copy_failed");
        btn.classList.toggle("done", ok);
        clearTimeout(btn._t);
        btn._t = setTimeout(() => { span.textContent = T("result.copy"); btn.classList.remove("done"); }, 1600);
      });
      box.insertBefore(btn, box.firstChild);
      // Некоторые расчёты пересобирают содержимое блока (replaceChildren) — возвращаем кнопку.
      new MutationObserver(() => {
        if (!btn.isConnected || btn.parentNode !== box) box.insertBefore(btn, box.firstChild);
      }).observe(box, { childList: true });
    });
  }
  window.ShipHelperCopyResult = { text: resultText };
  if (window.__azReady) addCopyButtons(); else document.addEventListener("shiphelper:ready", addCopyButtons, { once: true });
})();
