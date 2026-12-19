/* Онлайн-оплата через Робокассу (сервер — функция azimuth-shop в Яндекс Облаке, код в репозитории azimuth/server/shop).
   Пока SHOP_URL пустой, на сайте всё как раньше: кнопки «Купить» открывают письмо.
   Когда SHOP_URL заполнен, кнопки «Купить» Navigator и Inspect ведут на страницу оплаты /buy/. */
(function () {
  var SHOP_URL = "";   // адрес функции azimuth-shop, например https://functions.yandexcloud.net/d4e…
  var MAP = {          // тема письма из кнопки -> товар и тариф в магазине
    "AZIMUTH Navigator — 1 месяц": "navigator:1",
    "AZIMUTH Navigator — 6 месяцев": "navigator:6",
    "AZIMUTH Navigator — 12 месяцев": "navigator:12",
    "AZIMUTH Inspect — полная версия навсегда": "inspect:full",
    "AZIMUTH Inspect — для владельцев Navigator": "inspect:club"
  };
  window.AZ_SHOP_URL = SHOP_URL;
  if (!SHOP_URL || /\/buy\//.test(location.pathname)) return;
  function ready(f) { document.readyState == "loading" ? document.addEventListener("DOMContentLoaded", f) : f(); }
  ready(function () {
    document.querySelectorAll('a[href^="mailto:"]').forEach(function (a) {
      var m = /[?&]subject=([^&]*)/.exec(a.getAttribute("href"));
      if (!m) return;
      var subj = decodeURIComponent(m[1]).replace(/^Покупка\s+/, "");
      var hit = MAP[subj];
      if (!hit) return;
      var p = hit.split(":");
      a.setAttribute("href", "/buy/?p=" + p[0] + "&plan=" + p[1]);
    });
  });
})();
