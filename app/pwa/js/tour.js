/*
 * Короткое знакомство при первом запуске (2.1): 4 карточки — поиск, избранное,
 * ночной режим, резервная копия. Показывается один раз (shiphelper-tour-done),
 * не мешает окну согласия с условиями и экрану установки на iPhone (ждёт, пока они закрыты).
 * Под автотестами (navigator.webdriver) не показывается, если не задан window.__azTour.
 */
(function () {
  "use strict";
  const KEY = "shiphelper-tour-done";
  const T = (k) => window.ShipHelperI18n.t(k, document.documentElement.lang || "ru");
  const ICON = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
    night: '<path d="M19.5 14.5A8 8 0 019.5 4.5a8 8 0 1010 10z"/>',
    backup: '<path d="M12 4v11"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M4.5 16.5v3h15v-3"/>',
  };
  const STEPS = ["search", "star", "night", "backup"];

  function done() { try { return !!localStorage.getItem(KEY); } catch (e) { return true; } }
  function markDone() { try { localStorage.setItem(KEY, "2.1"); } catch (e) {} }
  function otherModalOpen() {
    return Array.from(document.querySelectorAll(".about-modal-backdrop"))
      .some((el) => el.id !== "tour-backdrop" && !el.hidden && el.offsetParent !== null);
  }
  function splashGone() {
    const s = document.getElementById("loading-screen");
    return !s || s.hidden || getComputedStyle(s).display === "none" || s.classList.contains("hidden");
  }

  let back = null, idx = 0;
  function render() {
    const k = STEPS[idx];
    back.querySelector(".tour-icon").innerHTML =
      '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + ICON[k] + "</svg>";
    back.querySelector(".tour-title").textContent = T("tour." + k + ".title");
    const tk = "tour." + k + ".text";
    const touch = document.documentElement.classList.contains("is-touch") && T(tk + "_touch").indexOf("[[") !== 0;
    back.querySelector(".tour-text").textContent = T(touch ? tk + "_touch" : tk);
    back.querySelector(".tour-count").textContent = (idx + 1) + " / " + STEPS.length;
    back.querySelector(".tour-skip").textContent = T("tour.skip");
    back.querySelector(".tour-next").textContent = T(idx === STEPS.length - 1 ? "tour.start" : "tour.next");
    back.querySelectorAll(".tour-dots i").forEach((d, i) => d.classList.toggle("on", i === idx));
    back.querySelector(".tour-heading").textContent = T("tour.heading");
  }
  function close() { markDone(); if (back) back.hidden = true; }
  function open() {
    back = document.createElement("div");
    back.className = "about-modal-backdrop tour-backdrop";
    back.id = "tour-backdrop";
    back.innerHTML =
      '<div class="about-modal tour-modal" role="dialog" aria-modal="true">' +
      '<div class="tour-heading"></div>' +
      '<div class="tour-icon"></div><div class="tour-title"></div><p class="tour-text"></p>' +
      '<div class="tour-dots">' + STEPS.map(() => "<i></i>").join("") + "</div>" +
      '<div class="tour-actions"><button type="button" class="btn-secondary tour-skip"></button>' +
      '<span class="tour-count"></span><button type="button" class="btn-primary tour-next"></button></div></div>';
    document.body.appendChild(back);
    back.querySelector(".tour-skip").addEventListener("click", close);
    back.querySelector(".tour-next").addEventListener("click", () => {
      if (idx < STEPS.length - 1) { idx += 1; render(); } else close();
    });
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    document.addEventListener("keydown", (e) => {
      if (back && !back.hidden && e.key === "Escape") { close(); e.stopImmediatePropagation(); }
    }, true);
    document.addEventListener("shiphelper:langchange", () => { if (back && !back.hidden) render(); });
    render();
    back.querySelector(".tour-next").focus();
  }

  function start() {
    if (done()) return;
    if ((navigator.webdriver || window.__azErrors) && !window.__azTour) return;
    let tries = 0;
    const tick = () => {
      if (done()) return;
      if (splashGone() && !otherModalOpen()) { open(); return; }
      if (++tries < 600) setTimeout(tick, 1000); // ждём согласие/экран установки до 10 минут
    };
    setTimeout(tick, 900);
  }

  window.ShipHelperTour = { open: () => { idx = 0; if (back) { back.hidden = false; render(); } else open(); } };
  if (window.__azReady) start(); else document.addEventListener("shiphelper:ready", start, { once: true });
})();
