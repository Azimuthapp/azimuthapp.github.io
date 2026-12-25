"""
Место судна по высотам светил: Солнце, Луна, планеты (Венера, Марс, Юпитер, Сатурн)
и 57 навигационных звёзд + Полярная. Метод высотных линий положения (Сент-Илер),
обсервованное место — способом наименьших квадратов, как в Bowditch.

Координаты светил считаются в программе, Морской астрономический ежегодник не нужен:
  - Солнце, Луна, планеты — библиотека Astronomy Engine (core/astronomy.py, MIT,
    VSOP87 и теория Луны ELP/MPP02 в сокращённом виде): видимые геоцентрические
    координаты на истинный экватор даты (прецессия, нутация, аберрация, время света);
  - звёзды — каталог Hipparcos (core/nav_stars.py) с собственным движением, затем
    те же преобразования на дату;
  - гринвичский часовой угол: t_гр = S_гр − α, S_гр — истинное звёздное время.
Сверено с независимой программой PyEphem (libastro): расхождение < 0,1′ (тесты).

Исправление высоты (Bowditch, гл. 19; Nautical Almanac, «Altitude correction tables»):
  Ha = Hs + i + s − d,   d = 1,76′·√e (наклонение видимого горизонта);
  R — рефракция по Беннетту с поправкой на температуру и давление;
  PA = HP·cos Ha — параллакс (Луна, Солнце, Венера, Марс; у дальних планет ничтожен);
  SD — полудиаметр (Солнце, Луна; «+» нижний край, «−» верхний край);
  Ho = Ha − R + PA ± SD.
Линия положения: sin Hc = sin φ sin δ + cos φ cos δ cos t,
  tg A = sin t / (cos t sin φ − tg δ cos φ), Zn = A + 180°,  перенос p = Ho − Hc.
Обсервованное место (Bowditch, гл. 20, «Fix by computation»):
  A = Σcos²Zn, B = Σsin Zn·cos Zn, C = Σsin²Zn, D = Σp·cos Zn, E = Σp·sin Zn,
  G = AC − B²,  Δφ = (CD − BE)/G,  Δλ = (AE − BD)/(G·cos φ);  повторяется до сходимости.
Наблюдения в разные моменты приводятся к моменту обсервации по курсу и скорости:
для каждого наблюдения Hc считается от счислимого места на момент этого наблюдения.

Знаки: широта N «+», долгота E «+». Время — UTC.
"""

import itertools
import math
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from core import astronomy as _ae
from core.nav_stars import NAV_STARS

D2R = math.pi / 180.0
EARTH_RADIUS_KM = 6378.14
AU_KM = 149597870.7

PLANETS = {"venus": _ae.Body.Venus, "mars": _ae.Body.Mars, "jupiter": _ae.Body.Jupiter, "saturn": _ae.Body.Saturn}
BODY_RU = {"sun": "Солнце", "moon": "Луна", "venus": "Венера", "mars": "Марс", "jupiter": "Юпитер", "saturn": "Сатурн"}
STAR_BY_KEY = {s[1].lower().replace(" ", "_"): s for s in NAV_STARS}


@dataclass
class CalculationStep:
    description: str
    formula: str
    substitution: str
    result: str


def _norm360(a: float) -> float:
    return a % 360.0


def _signed(a: float) -> float:
    a = _norm360(a)
    return a - 360.0 if a > 180.0 else a


def _parse_dt(value) -> datetime:
    """UTC: datetime (наивный = UTC) или строка ISO 'YYYY-MM-DDTHH:MM[:SS]'."""
    if isinstance(value, datetime):
        dt = value
    else:
        s = str(value).strip().replace(" ", "T")
        if s.endswith("Z"):
            s = s[:-1]
        try:
            dt = datetime.fromisoformat(s)
        except ValueError:
            raise ValueError("err.star.bad_time")
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _ae_time(dt: datetime):
    return _ae.Time.Make(dt.year, dt.month, dt.day, dt.hour, dt.minute, dt.second + dt.microsecond / 1e6)


def _fmt_dm(deg: float, pos: str = "N", neg: str = "S") -> str:
    h = pos if deg >= 0 else neg
    a = abs(deg)
    d = int(a)
    m = (a - d) * 60.0
    if m >= 59.95:
        d, m = d + 1, 0.0
    return f"{d}°{m:04.1f}′ {h}"


def body_name(body: str, lang: str = "ru") -> str:
    b = str(body).lower()
    if b in BODY_RU:
        return BODY_RU[b] if lang == "ru" else b.capitalize()
    s = STAR_BY_KEY.get(b)
    if not s:
        return body
    return s[2] if lang == "ru" else s[1]


def list_bodies() -> list:
    """Список светил для выбора: ключ, имя RU/EN, тип, № в ежегоднике, звёздная величина."""
    out = [{"key": k, "ru": BODY_RU[k], "en": k.capitalize(), "kind": ("sun" if k == "sun" else "moon" if k == "moon" else "planet"),
            "number": None, "mag": None} for k in ("sun", "moon", "venus", "mars", "jupiter", "saturn")]
    for s in NAV_STARS:
        out.append({"key": s[1].lower().replace(" ", "_"), "ru": s[2], "en": s[1], "kind": "star", "number": s[0], "mag": s[7]})
    return out


def body_position(body: str, dt_utc) -> dict:
    """Видимые геоцентрические координаты светила на момент UTC.

    Возвращает: gha (t_гр, °), dec (δ, °), ra (α, °), sha (звёздное дополнение τ* = 360° − α, °),
    hp (горизонтальный параллакс, ′), sd (полудиаметр, ′), kind.
    """
    dt = _parse_dt(dt_utc)
    t = _ae_time(dt)
    b = str(body).lower()
    if b == "sun":
        ab, kind = _ae.Body.Sun, "sun"
    elif b == "moon":
        ab, kind = _ae.Body.Moon, "moon"
    elif b in PLANETS:
        ab, kind = PLANETS[b], "planet"
    elif b in STAR_BY_KEY:
        _, _, _, ra_h, pmra, dec0, pmdec, _ = STAR_BY_KEY[b]
        years = t.tt / 365.25
        dec_d = dec0 + pmdec / 3.6e6 * years
        ra_d = ra_h * 15.0 + pmra / 3.6e6 * years / math.cos(dec0 * D2R)
        _ae.DefineStar(_ae.Body.Star1, (ra_d / 15.0) % 24.0, dec_d, 1000.0)
        ab, kind = _ae.Body.Star1, "star"
    else:
        raise ValueError("err.star.unknown_body")
    vec = _ae.RotateVector(_ae.Rotation_EQJ_EQD(t), _ae.GeoVector(ab, t, True))
    eq = _ae.EquatorFromVector(vec)
    ra = eq.ra * 15.0
    gast = _ae.SiderealTime(t) * 15.0
    gha = _norm360(gast - ra)
    hp = sd = 0.0
    if kind != "star":
        dist_km = eq.dist * AU_KM
        hp = math.asin(EARTH_RADIUS_KM / dist_km) / D2R * 60.0
        if kind == "sun":
            sd = 959.63 / eq.dist / 60.0
        elif kind == "moon":
            sd = 0.2725 * hp     # Bowditch: SD Луны = 0,2725·HP
    return {"gha": gha, "dec": eq.dec, "ra": _norm360(ra), "sha": _norm360(360.0 - ra), "hp": hp, "sd": sd, "kind": kind}


def _altaz(lat: float, lon: float, gha: float, dec: float):
    lha = _norm360(gha + lon)
    s_h = math.sin(lat * D2R) * math.sin(dec * D2R) + math.cos(lat * D2R) * math.cos(dec * D2R) * math.cos(lha * D2R)
    hc = math.asin(max(-1.0, min(1.0, s_h))) / D2R
    a = math.atan2(math.sin(lha * D2R),
                   math.cos(lha * D2R) * math.sin(lat * D2R) - math.tan(dec * D2R) * math.cos(lat * D2R)) / D2R
    return hc, _norm360(a + 180.0), lha


def altitude_correction(body: str, dt_utc, sextant_altitude_deg: float, index_correction_min: float = 0.0,
                        height_of_eye_m: float = 0.0, limb: str = "lower",
                        temperature_c: float = 10.0, pressure_hpa: float = 1010.0) -> dict:
    """Истинная высота Ho по отсчёту секстана Hs (° и ′ поправок — см. описание модуля)."""
    hs = float(sextant_altitude_deg)
    if not (0.0 < hs < 90.0):
        raise ValueError("err.star.bad_altitude")
    if float(height_of_eye_m) < 0 or float(height_of_eye_m) > 100:
        raise ValueError("err.star.bad_eye_height")
    if limb not in ("lower", "upper", "center"):
        raise ValueError("err.star.bad_limb")
    pos = body_position(body, dt_utc)
    ic = float(index_correction_min)
    dip = 1.76 * math.sqrt(float(height_of_eye_m))
    ha = hs + (ic - dip) / 60.0
    if ha <= 0.0:
        raise ValueError("err.star.bad_altitude")
    refr = 1.0 / math.tan((ha + 7.31 / (ha + 4.4)) * D2R)
    refr *= (float(pressure_hpa) / 1010.0) * 283.0 / (273.0 + float(temperature_c))
    pa = pos["hp"] * math.cos(ha * D2R)
    sd = 0.0
    if pos["kind"] in ("sun", "moon") and limb != "center":
        sd = pos["sd"] if limb == "lower" else -pos["sd"]
    ho = ha + (-refr + pa + sd) / 60.0
    steps = [
        CalculationStep("Видимая высота", "Ha = Hs + i ± s − d,  d = 1,76′·√e",
                        f"{hs:.3f}° {ic:+.1f}′ − {dip:.1f}′ (e = {float(height_of_eye_m):.1f} м)", f"Ha = {ha:.3f}°"),
        CalculationStep("Рефракция (Беннетт)", "R = ctg(Ha + 7,31/(Ha + 4,4)) · (P/1010) · 283/(273 + T)",
                        f"Ha = {ha:.2f}°, T = {float(temperature_c):.0f} °C, P = {float(pressure_hpa):.0f} гПа",
                        f"R = {refr:.1f}′"),
    ]
    if pos["kind"] != "star":
        steps.append(CalculationStep("Параллакс", "PA = HP · cos Ha", f"HP = {pos['hp']:.2f}′", f"PA = {pa:.2f}′"))
    if sd:
        steps.append(CalculationStep("Полудиаметр", "SD: «+» нижний край, «−» верхний край",
                                     f"SD = {abs(sd):.1f}′", f"{sd:+.1f}′"))
    steps.append(CalculationStep("Истинная высота", "Ho = Ha − R + PA ± SD",
                                 f"{ha:.3f}° − {refr:.1f}′ {pa:+.2f}′ {sd:+.1f}′", f"Ho = {ho:.3f}°"))
    return {"ho": ho, "ha": ha, "dip": dip, "refraction": refr, "parallax": pa, "semidiameter": sd,
            "position": pos, "steps": steps}


def _dr_at(lat: float, lon: float, course: float, speed: float, hours: float):
    """Счислимое место через hours часов (может быть < 0) по курсу и скорости, плоское плавание."""
    d = speed * hours
    dlat = d * math.cos(course * D2R) / 60.0
    lat2 = lat + dlat
    latm = (lat + lat2) / 2.0
    lon2 = lon + d * math.sin(course * D2R) / (60.0 * max(1e-6, math.cos(latm * D2R)))
    return lat2, _signed(lon2)


def _reduce(sights, lat, lon, course, speed, t_fix):
    rows = []
    for s in sights:
        hours = (s["dt"] - t_fix).total_seconds() / 3600.0
        dlat, dlon = _dr_at(lat, lon, course, speed, hours)
        pos = s["corr"]["position"]
        hc, zn, lha = _altaz(dlat, dlon, pos["gha"], pos["dec"])
        rows.append({"hc": hc, "zn": zn, "lha": lha, "p": (s["corr"]["ho"] - hc) * 60.0, "dr": (dlat, dlon), "hours": hours})
    return rows


def celestial_fix(sights: list, dr_latitude: float, dr_longitude: float, fix_time_utc=None,
                  course_deg: float = 0.0, speed_kn: float = 0.0, height_of_eye_m: float = 0.0,
                  index_correction_min: float = 0.0, temperature_c: float = 10.0, pressure_hpa: float = 1010.0) -> dict:
    """Обсервованное место по 1–6 наблюдениям.

    sights — список словарей: body (ключ светила), time (UTC, ISO), hs (° десятичные),
             limb ("lower"/"upper", для Солнца и Луны).
    dr_latitude/dr_longitude — счислимое место на момент fix_time_utc (по умолчанию —
    момент последнего наблюдения); course/speed — для приведения к одному моменту.
    """
    lat0, lon0 = float(dr_latitude), float(dr_longitude)
    if not (-89.0 <= lat0 <= 89.0) or not (-180.0 <= lon0 <= 180.0):
        raise ValueError("err.star.bad_position")
    if not sights:
        raise ValueError("err.star.no_sights")
    if len(sights) > 6:
        raise ValueError("err.star.too_many")
    course, speed = float(course_deg) % 360.0, float(speed_kn)
    if speed < 0 or speed > 60:
        raise ValueError("err.star.bad_speed")
    prepared = []
    for s in sights:
        dt = _parse_dt(s.get("time"))
        body = str(s.get("body", "")).lower()
        corr = altitude_correction(body, dt, float(s.get("hs")), index_correction_min, height_of_eye_m,
                                   s.get("limb") or "lower", temperature_c, pressure_hpa)
        prepared.append({"body": body, "dt": dt, "hs": float(s.get("hs")), "limb": s.get("limb") or "lower", "corr": corr})
    t_fix = _parse_dt(fix_time_utc) if fix_time_utc else max(p["dt"] for p in prepared)
    span_h = (max(p["dt"] for p in prepared) - min(p["dt"] for p in prepared)).total_seconds() / 3600.0
    if span_h > 6.0:
        raise ValueError("err.star.span_too_long")

    lat, lon = lat0, lon0
    rows = _reduce(prepared, lat, lon, course, speed, t_fix)
    first_rows = rows
    iterations = 0
    fixed = len(prepared) >= 2
    rms = None
    cut = None
    if fixed:
        zs = [r["zn"] for r in rows]
        # наименьший угол пересечения линий положения
        cut = 90.0
        for z1, z2 in itertools.combinations(zs, 2):
            d = abs(((z1 - z2) + 180.0) % 360.0 - 180.0)
            d = min(d, 180.0 - d)
            cut = min(cut, d)
        if cut < 3.0:
            raise ValueError("err.star.parallel_lines")
        for iterations in range(1, 9):
            A = sum(math.cos(r["zn"] * D2R) ** 2 for r in rows)
            B = sum(math.sin(r["zn"] * D2R) * math.cos(r["zn"] * D2R) for r in rows)
            C = sum(math.sin(r["zn"] * D2R) ** 2 for r in rows)
            D = sum(r["p"] * math.cos(r["zn"] * D2R) for r in rows)
            E = sum(r["p"] * math.sin(r["zn"] * D2R) for r in rows)
            G = A * C - B * B
            dlat_min = (C * D - B * E) / G
            dlon_dep = (A * E - B * D) / G
            lat += dlat_min / 60.0
            lon = _signed(lon + dlon_dep / (60.0 * math.cos(lat * D2R)))
            rows = _reduce(prepared, lat, lon, course, speed, t_fix)
            if math.hypot(dlat_min, dlon_dep) < 0.01:
                break
        if len(rows) >= 3:
            rms = math.sqrt(sum(r["p"] ** 2 for r in rows) / (len(rows) - 2))

    # невязка: от счислимого места до обсервованного
    dn = (lat - lat0) * 60.0
    de = _signed(lon - lon0) * 60.0 * math.cos(((lat + lat0) / 2) * D2R)
    dist = math.hypot(dn, de)
    brg = _norm360(math.atan2(de, dn) / D2R) if dist > 1e-6 else 0.0

    per = []
    steps: List[CalculationStep] = []
    for p, r0, r in zip(prepared, first_rows, rows):
        pos = p["corr"]["position"]
        name = body_name(p["body"])
        per.append({"body": p["body"], "time": p["dt"].strftime("%Y-%m-%d %H:%M:%S"), "hs": p["hs"],
                    "ho": p["corr"]["ho"], "hc": r0["hc"], "zn": r0["zn"], "p": r0["p"],
                    "gha": pos["gha"], "dec": pos["dec"], "sha": pos["sha"], "lha": r0["lha"],
                    "dr_lat": r0["dr"][0], "dr_lon": r0["dr"][1], "hours": r0["hours"], "residual": r["p"]})
        steps.append(CalculationStep(f"{name} · Координаты на {p['dt'].strftime('%H:%M:%S')} UTC",
                                     "t_гр = S_гр − α;  δ — видимое склонение на дату",
                                     (f"τ* = {pos['sha']:.2f}°, " if pos["kind"] == "star" else "") + f"t_гр = {pos['gha']:.2f}°",
                                     f"δ = {_fmt_dm(pos['dec'])}"))
        steps.extend(CalculationStep(f"{name} · {s.description}", s.formula, s.substitution, s.result)
                     for s in p["corr"]["steps"])
        if abs(r0["hours"]) > 1e-6 and speed > 0:
            steps.append(CalculationStep(f"{name} · Счислимое место на момент наблюдения",
                                         "φ, λ счислимые − переход по курсу и скорости до момента обсервации",
                                         f"Δt = {r0['hours'] * 60:+.1f} мин, ИК = {course:.0f}°, V = {speed:.1f} уз",
                                         f"{_fmt_dm(r0['dr'][0])}, {_fmt_dm(r0['dr'][1], 'E', 'W')}"))
        steps.append(CalculationStep(f"{name} · Счислимая высота и азимут",
                                     "sin Hc = sin φ sin δ + cos φ cos δ cos t;  tg A = sin t/(cos t sin φ − tg δ cos φ)",
                                     f"t = {r0['lha']:.2f}°", f"Hc = {r0['hc']:.3f}°, Zn = {r0['zn']:.1f}°"))
        steps.append(CalculationStep(f"{name} · Перенос", "p = (Ho − Hc) × 60",
                                     f"({p['corr']['ho']:.3f}° − {r0['hc']:.3f}°) × 60",
                                     f"p = {abs(r0['p']):.1f}′ {'к светилу' if r0['p'] >= 0 else 'от светила'}"))
    if fixed:
        steps.append(CalculationStep("Обсервованное место (наименьшие квадраты, Bowditch)",
                                     "Δφ = (CD − BE)/G,  Δλ = (AE − BD)/(G·cos φ),  G = AC − B²",
                                     f"линий: {len(rows)}, приближений: {iterations}",
                                     f"{_fmt_dm(lat)}, {_fmt_dm(lon, 'E', 'W')}"))
        steps.append(CalculationStep("Невязка", "от счислимого места к обсервованному",
                                     f"Δφ = {dn:+.1f}′, отшествие = {de:+.1f}′",
                                     f"{dist:.1f} мили по {brg:.0f}°"))

    warnings = []
    for x in per:
        if x["ho"] < 10.0:
            warnings.append("calc.star.warn_low")
        if x["ho"] > 80.0:
            warnings.append("calc.star.warn_high")
        if abs(x["p"]) > 30.0:
            warnings.append("calc.star.warn_big_intercept")
    if fixed and cut is not None and cut < 30.0:
        warnings.append("calc.star.warn_small_cut")
    if rms is not None and rms > 3.0:
        warnings.append("calc.star.warn_spread")
    warnings = list(dict.fromkeys(warnings))

    return {"fixed": fixed, "latitude": lat, "longitude": lon, "dr_latitude": lat0, "dr_longitude": lon0,
            "fix_time": t_fix.strftime("%Y-%m-%d %H:%M:%S"), "distance_nm": dist, "bearing_deg": brg,
            "rms_nm": rms, "cut_deg": cut, "iterations": iterations, "sights": per,
            "warnings": warnings, "steps": steps}


def visible_bodies(dt_utc, latitude: float, longitude: float, min_alt: float = 15.0, max_alt: float = 70.0) -> dict:
    """Какие светила видны над горизонтом (для подбора звёзд в сумерки) и удачная тройка.

    Возвращает список светил с высотой и азимутом (без рефракции) и тройку звёзд/планет
    с разносом азимутов, ближайшим к 120°.
    """
    lat, lon = float(latitude), float(longitude)
    if not (-89.0 <= lat <= 89.0) or not (-180.0 <= lon <= 180.0):
        raise ValueError("err.star.bad_position")
    dt = _parse_dt(dt_utc)
    out = []
    for b in list_bodies():
        if b["kind"] in ("sun", "moon"):
            continue
        pos = body_position(b["key"], dt)
        hc, zn, _ = _altaz(lat, lon, pos["gha"], pos["dec"])
        mag = b["mag"]
        if b["kind"] == "planet":
            ill = _ae.Illumination(PLANETS[b["key"]], _ae_time(dt))
            mag = ill.mag
        if min_alt <= hc <= max_alt:
            out.append({"key": b["key"], "ru": b["ru"], "en": b["en"], "kind": b["kind"], "number": b["number"],
                        "mag": round(mag, 1), "alt": hc, "zn": zn})
    out.sort(key=lambda x: x["mag"])
    best, best_score = None, None
    cand = out[:14]
    for trio in itertools.combinations(cand, 3):
        zs = sorted(x["zn"] for x in trio)
        gaps = [zs[1] - zs[0], zs[2] - zs[1], 360.0 - zs[2] + zs[0]]
        score = sum(abs(g - 120.0) for g in gaps) + 6.0 * sum(x["mag"] for x in trio)
        if best_score is None or score < best_score:
            best, best_score = trio, score
    triple = sorted((x["key"] for x in best), key=lambda k: next(i for i, y in enumerate(out) if y["key"] == k)) if best else []
    sun = body_position("sun", dt)
    sun_alt, _, _ = _altaz(lat, lon, sun["gha"], sun["dec"])
    return {"bodies": out, "triple": triple, "sun_altitude": sun_alt}
