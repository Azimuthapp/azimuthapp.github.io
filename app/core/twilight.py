"""
Сумерки, восход и заход Солнца и Луны, фаза Луны — на любую дату и точку.

Расчёт — библиотека Astronomy Engine (core/astronomy.py, MIT), сверено с PyEphem (тесты):
  - восход/заход Солнца и Луны — момент, когда верхний край касается видимого горизонта
    при стандартной рефракции (34′), как в Морском астрономическом ежегоднике и у NOAA;
  - сумерки — центр Солнца на высоте −6° (гражданские), −12° (навигационные),
    −18° (астрономические), Bowditch, гл. 15 и 19;
  - верхняя кульминация (полдень) — местный часовой угол Солнца 0°;
  - фаза Луны — по разности эклиптических долгот Луны и Солнца, освещённая доля диска.

«Окно для звёзд» — между началом гражданских и навигационных сумерек (вечером — наоборот):
горизонт ещё виден, а яркие звёзды и планеты уже видны.

Время — по поясному (судовому) времени: zone_hours = номер часового пояса со знаком
(Москва +3, Гринвич 0, Нью-Йорк −5). Широта N «+», долгота E «+».
"""

import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import List, Optional

from core import astronomy as _ae


@dataclass
class CalculationStep:
    description: str
    formula: str
    substitution: str
    result: str


def _parse_date(value) -> datetime:
    s = str(value).strip()[:10]
    try:
        return datetime.strptime(s, "%Y-%m-%d")
    except ValueError:
        raise ValueError("err.twilight.bad_date")


def _ae_time(dt: datetime):
    return _ae.Time.Make(dt.year, dt.month, dt.day, dt.hour, dt.minute, dt.second + dt.microsecond / 1e6)


def _to_local(t, zone: float) -> datetime:
    """Время Astronomy Engine → поясное время (наивный datetime)."""
    ut = t.Utc()
    return ut.replace(tzinfo=None) + timedelta(hours=zone)


def _hm(dt: Optional[datetime]) -> Optional[str]:
    return None if dt is None else dt.strftime("%H:%M")


PHASES = ["new", "waxing_crescent", "first_quarter", "waxing_gibbous",
          "full", "waning_gibbous", "last_quarter", "waning_crescent"]
PHASE_RU = {"new": "новолуние", "waxing_crescent": "растущий серп", "first_quarter": "первая четверть",
            "waxing_gibbous": "растущая Луна", "full": "полнолуние", "waning_gibbous": "убывающая Луна",
            "last_quarter": "последняя четверть", "waning_crescent": "убывающий серп"}


def sun_moon_times(date, latitude: float, longitude: float, zone_hours: float = 0.0) -> dict:
    """Восход/заход, сумерки, кульминация Солнца, восход/заход и фаза Луны за поясные сутки."""
    lat, lon, zone = float(latitude), float(longitude), float(zone_hours)
    if not (-89.9 <= lat <= 89.9):
        raise ValueError("err.twilight.bad_latitude")
    if not (-180.0 <= lon <= 180.0):
        raise ValueError("err.twilight.bad_longitude")
    if not (-12.0 <= zone <= 14.0):
        raise ValueError("err.twilight.bad_zone")
    d0 = _parse_date(date)
    start_utc = d0 - timedelta(hours=zone)          # поясная полночь в UTC
    t0 = _ae_time(start_utc)
    obs = _ae.Observer(lat, lon, 0.0)
    R, S = _ae.Direction.Rise, _ae.Direction.Set

    def within(t):
        if t is None:
            return None
        loc = _to_local(t, zone)
        return loc if loc.date() == d0.date() else None

    def alt_event(direction, altitude):
        return within(_ae.SearchAltitude(_ae.Body.Sun, obs, direction, t0, 1.0, altitude))

    ev = {
        "astro_dawn": alt_event(R, -18.0), "naut_dawn": alt_event(R, -12.0), "civil_dawn": alt_event(R, -6.0),
        "sunrise": within(_ae.SearchRiseSet(_ae.Body.Sun, obs, R, t0, 1.0)),
        "sunset": within(_ae.SearchRiseSet(_ae.Body.Sun, obs, S, t0, 1.0)),
        "civil_dusk": alt_event(S, -6.0), "naut_dusk": alt_event(S, -12.0), "astro_dusk": alt_event(S, -18.0),
        "moonrise": within(_ae.SearchRiseSet(_ae.Body.Moon, obs, R, t0, 1.0)),
        "moonset": within(_ae.SearchRiseSet(_ae.Body.Moon, obs, S, t0, 1.0)),
    }
    transit = _ae.SearchHourAngle(_ae.Body.Sun, obs, 0.0, t0)
    noon = _to_local(transit.time, zone)
    noon_alt = transit.hor.altitude
    # высота Солнца в полдень и в полночь — для полярного дня/ночи
    anti = _ae.SearchHourAngle(_ae.Body.Sun, obs, 12.0, t0)
    midnight_alt = anti.hor.altitude
    polar = None
    if ev["sunrise"] is None and ev["sunset"] is None:
        polar = "day" if midnight_alt > -0.833 else "night" if noon_alt < -0.833 else None

    day_len = None
    if ev["sunrise"] and ev["sunset"] and ev["sunset"] > ev["sunrise"]:
        day_len = (ev["sunset"] - ev["sunrise"]).total_seconds() / 3600.0
    elif polar == "day":
        day_len = 24.0
    elif polar == "night":
        day_len = 0.0

    tm = _ae_time(start_utc + timedelta(hours=12))
    phase_angle = _ae.MoonPhase(tm)
    illum = _ae.Illumination(_ae.Body.Moon, tm).phase_fraction * 100.0
    idx = int(((phase_angle + 22.5) % 360.0) // 45.0)
    phase = PHASES[idx]
    prev_new = _ae.SearchMoonPhase(0.0, _ae_time(start_utc + timedelta(hours=12) - timedelta(days=30)), 31.0)
    age = None
    if prev_new is not None:
        age = (tm.ut - prev_new.ut)
        if age < 0 or age > 30:
            age = None

    star_am = (ev["naut_dawn"], ev["civil_dawn"]) if ev["naut_dawn"] and ev["civil_dawn"] else None
    star_pm = (ev["civil_dusk"], ev["naut_dusk"]) if ev["civil_dusk"] and ev["naut_dusk"] else None

    z = f"{zone:+g}"
    steps = [
        CalculationStep("Поясная полночь в UTC", "T_UTC = T_пояс − N", f"{d0:%Y-%m-%d} 00:00, N = {z}",
                        f"{start_utc:%Y-%m-%d %H:%M} UTC"),
        CalculationStep("Восход и заход Солнца", "верхний край на видимом горизонте: h = −50′ (рефракция 34′ + SD 16′)",
                        f"φ = {lat:+.3f}°, λ = {lon:+.3f}°", f"восход {_hm(ev['sunrise']) or '—'}, заход {_hm(ev['sunset']) or '—'}"),
        CalculationStep("Гражданские сумерки", "центр Солнца h = −6°", "утро / вечер",
                        f"{_hm(ev['civil_dawn']) or '—'} / {_hm(ev['civil_dusk']) or '—'}"),
        CalculationStep("Навигационные сумерки", "центр Солнца h = −12°", "утро / вечер",
                        f"{_hm(ev['naut_dawn']) or '—'} / {_hm(ev['naut_dusk']) or '—'}"),
        CalculationStep("Астрономические сумерки", "центр Солнца h = −18°", "утро / вечер",
                        f"{_hm(ev['astro_dawn']) or '—'} / {_hm(ev['astro_dusk']) or '—'}"),
        CalculationStep("Верхняя кульминация Солнца", "местный часовой угол t = 0°", "",
                        f"{noon:%H:%M}, высота {noon_alt:.1f}°"),
        CalculationStep("Восход и заход Луны", "верхний край на видимом горизонте, с параллаксом Луны", "",
                        f"восход {_hm(ev['moonrise']) or '—'}, заход {_hm(ev['moonset']) or '—'}"),
        CalculationStep("Фаза Луны", "угол фазы = λ_Луны − λ_Солнца;  освещённая доля диска",
                        f"угол {phase_angle:.0f}°", f"{PHASE_RU[phase]}, {illum:.0f} %"),
    ]
    warnings = []
    if polar == "day":
        warnings.append("calc.twilight.warn_polar_day")
    elif polar == "night":
        warnings.append("calc.twilight.warn_polar_night")
    if ev["naut_dusk"] is None and ev["civil_dusk"] is not None:
        warnings.append("calc.twilight.warn_white_night")

    return {
        "date": f"{d0:%Y-%m-%d}", "zone": zone,
        "times": {k: _hm(v) for k, v in ev.items()},
        "noon": f"{noon:%H:%M}", "noon_altitude": noon_alt, "day_length_h": day_len, "polar": polar,
        "star_window_am": [_hm(star_am[0]), _hm(star_am[1])] if star_am else None,
        "star_window_pm": [_hm(star_pm[0]), _hm(star_pm[1])] if star_pm else None,
        "moon_phase": phase, "moon_phase_angle": phase_angle, "moon_illumination": illum, "moon_age_days": age,
        "warnings": warnings, "steps": steps,
    }
