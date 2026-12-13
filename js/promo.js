/* Новогодняя акция: счётчик дней и автоотключение 1 января 2027 (00:00 МСК). */
(function () {
  var END = Date.parse('2026-12-31T21:00:00Z'), now = Date.now(), h = document.documentElement;
  function word(n) { var a = n % 10, b = n % 100; return a == 1 && b != 11 ? 'день' : (a >= 2 && a <= 4 && (b < 10 || b >= 20) ? 'дня' : 'дней'); }
  function ready(f) { document.readyState == 'loading' ? document.addEventListener('DOMContentLoaded', f) : f(); }
  if (now >= END) {
    h.classList.add('promo-off');
    ready(function () { document.querySelectorAll('[data-reg]').forEach(function (e) { e.textContent = e.getAttribute('data-reg'); }); });
  } else {
    var d = Math.ceil((END - now) / 864e5);
    ready(function () { document.querySelectorAll('.promo-days').forEach(function (e) { e.textContent = d + ' ' + word(d); }); });
  }
})();
