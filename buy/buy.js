/* Страница покупки: выбор тарифа → функция azimuth-shop создаёт заказ → переход на оплату Робокассы. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var API = window.AZ_SHOP_URL;
  var q = new URLSearchParams(location.search);
  var FALLBACK = {   // показываем, пока не пришли цены с сервера (сервер всё равно считает цену сам)
    navigator: { plans: { "1": { name: "1 месяц", price: 599 }, "6": { name: "6 месяцев", price: 1999 }, "12": { name: "12 месяцев", price: 3490 } } },
    inspect: { plans: { full: { name: "Полная версия навсегда", price: 2990 }, club: { name: "Для владельцев Navigator", price: 1990 } } }
  };
  var PRICES = FALLBACK, plan = q.get("plan") || "";
  var ERR = {
    product: "Выберите программу и тариф.", email: "Проверьте e-mail.", consent: "Отметьте согласие с договором-офертой.",
    device: "Код устройства не распознан. Компьютер — PC-XXXX-XXXX, телефон — AN-XXXX-XXXX или IP-XXXX-XXXX.",
    nav_key: "Ключ Navigator не подошёл: нужен действующий ключ на 6 или 12 месяцев. Или выберите обычную цену.",
    server: "Сервер оплаты временно недоступен. Попробуйте позже или напишите нам.", net: "Нет связи с сервером оплаты. Проверьте интернет и попробуйте ещё раз."
  };
  var OFFER = { navigator: "/docs/oferta.pdf", inspect: "/inspect/legal/offer.html" };

  if (!API) { $("off").hidden = false; $("f").hidden = true; return; }
  if (q.get("p") === "inspect") $("product").value = "inspect";
  ["pc", "phone", "email"].forEach(function (k) { if (q.get(k)) $(k).value = q.get(k); });

  function render() {
    var prod = $("product").value, plans = PRICES[prod].plans, keys = Object.keys(plans);
    if (keys.indexOf(plan) < 0) plan = keys[keys.length > 2 ? 1 : 0];
    $("plans").innerHTML = keys.map(function (k) {
      var p = plans[k];
      return '<button type="button" class="plan' + (k === plan ? " on" : "") + '" data-plan="' + k + '" role="radio" aria-checked="' + (k === plan) + '">' +
        "<b>" + p.price.toLocaleString("ru-RU") + " ₽</b><span>" + p.name.charAt(0).toUpperCase() + p.name.slice(1) + "</span></button>";
    }).join("");
    document.querySelectorAll("[data-for]").forEach(function (el) {
      var f = el.getAttribute("data-for");
      el.hidden = f === "club" ? !(prod === "inspect" && plan === "club") : f !== prod;
    });
    $("phone-label").textContent = prod === "inspect" ? "Код телефона (обязательно)" : "Код телефона";
    $("offer").href = OFFER[prod];
    $("pay").textContent = "Оплатить " + plans[plan].price.toLocaleString("ru-RU") + " ₽";
  }
  $("plans").addEventListener("click", function (e) {
    var b = e.target.closest("[data-plan]"); if (!b) return;
    plan = b.getAttribute("data-plan"); render();
  });
  $("product").addEventListener("change", function () { plan = ""; render(); });
  render();
  fetch(API + "?action=prices").then(function (r) { return r.json(); }).then(function (d) { if (d.navigator) { PRICES = d; render(); } }).catch(function () {});

  function fail(code) { $("err").textContent = ERR[code] || ERR.server; $("err").hidden = false; $("pay").disabled = false; }
  $("f").addEventListener("submit", function (e) {
    e.preventDefault();
    $("err").hidden = true; $("pay").disabled = true;
    var prod = $("product").value;
    var body = { product: prod, plan: plan, email: $("email").value.trim(), phone: $("phone").value.trim(),
                 pc: prod === "navigator" ? $("pc").value.trim() : "", nav_key: plan === "club" ? $("nav_key").value.trim() : "",
                 consent: $("consent").checked };
    fetch(API + "?action=create", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (x) { if (x.ok && x.d.url) location.href = x.d.url; else fail(x.d.error); })
      .catch(function () { fail("net"); });
  });
})();
