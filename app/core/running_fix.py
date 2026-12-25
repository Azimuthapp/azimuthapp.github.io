"""
Крюйс-пеленг (место по двум пеленгам одного ориентира с плаванием между ними)
и место по двум пеленгам двух ориентиров.

1) Крюйс-пеленг (Bowditch, гл. 8, «Running fix»; Ермолаев, «Навигация»):
   курсовые углы q1 = П1 − ИК, q2 = П2 − ИК (на один борт), S — плавание между пеленгами.
   По теореме синусов в треугольнике «место 1 — место 2 — ориентир»:
       D2 = S · sin q1 / sin(q2 − q1)   — расстояние до ориентира в момент второго пеленга,
       D1 = S · sin q2 / sin(q2 − q1),
       Dтр = D2 · sin q2                — расстояние на траверзе (если курс не меняется),
       Sтр = D2 · cos q2                — сколько осталось пройти до траверза.
   Частные случаи: q1 = 45°, q2 = 90° («четыре румба») и q2 = 2·q1 (удвоенный угол) → D2 = S;
   q1 = 30°, q2 = 60° → D2 = S (и Dтр = 0,87·S).
   Течение и дрейф здесь не учитываются (используйте путь и плавание по грунту).

2) Два ориентира с известными координатами: место — пересечение линий пеленгов,
   в местной плоской системе (миля = 1′ широты), что верно при расстояниях до ~30 миль.

Пеленги — истинные, градусы; расстояния — мили; широта N «+», долгота E «+».
"""

import math
from dataclasses import dataclass
from typing import Optional

D2R = math.pi / 180.0


@dataclass
class CalculationStep:
    description: str
    formula: str
    substitution: str
    result: str


def _norm360(a: float) -> float:
    return a % 360.0


def _signed180(a: float) -> float:
    a = _norm360(a)
    return a - 360.0 if a > 180.0 else a


def _fmt_dm(deg: float, pos: str = "N", neg: str = "S") -> str:
    h = pos if deg >= 0 else neg
    a = abs(deg)
    d = int(a)
    m = (a - d) * 60.0
    if m >= 59.95:
        d, m = d + 1, 0.0
    return f"{d}°{m:04.1f}′ {h}"


def _offset(lat: float, lon: float, bearing: float, dist: float):
    """Точка на расстоянии dist миль по направлению bearing (плоское плавание)."""
    lat2 = lat + dist * math.cos(bearing * D2R) / 60.0
    latm = (lat + lat2) / 2.0
    lon2 = lon + dist * math.sin(bearing * D2R) / (60.0 * math.cos(latm * D2R))
    return lat2, (lon2 + 180.0) % 360.0 - 180.0


def running_fix(bearing1: float, bearing2: float, course: float, distance_run: Optional[float] = None,
                speed_kn: Optional[float] = None, minutes: Optional[float] = None,
                object_lat: Optional[float] = None, object_lon: Optional[float] = None) -> dict:
    """Крюйс-пеленг: расстояние до ориентира в момент второго пеленга и на траверзе."""
    b1, b2, c = float(bearing1) % 360.0, float(bearing2) % 360.0, float(course) % 360.0
    if distance_run is None or (isinstance(distance_run, float) and math.isnan(distance_run)):
        if speed_kn is None or minutes is None:
            raise ValueError("err.running_fix.no_run")
        s = float(speed_kn) * float(minutes) / 60.0
        run_src = f"S = V·t = {float(speed_kn):.1f} уз × {float(minutes):.0f} мин / 60"
    else:
        s = float(distance_run)
        run_src = f"S = {s:.2f} мили"
    if s <= 0:
        raise ValueError("err.running_fix.bad_run")
    q1, q2 = _signed180(b1 - c), _signed180(b2 - c)
    if q1 == 0 or q2 == 0 or (q1 > 0) != (q2 > 0):
        raise ValueError("err.running_fix.same_side")
    side = "starboard" if q1 > 0 else "port"
    a1, a2 = abs(q1), abs(q2)
    if a2 <= a1:
        raise ValueError("err.running_fix.angle_not_growing")
    diff = a2 - a1
    if diff < 1.0:
        raise ValueError("err.running_fix.angle_too_small")
    d2 = s * math.sin(a1 * D2R) / math.sin(diff * D2R)
    d1 = s * math.sin(a2 * D2R) / math.sin(diff * D2R)
    abeam = d2 * math.sin(a2 * D2R)
    to_abeam = d2 * math.cos(a2 * D2R)     # < 0 — траверз уже пройден
    special = None
    if abs(a1 - 45) < 0.5 and abs(a2 - 90) < 0.5:
        special = "four_points"
    elif abs(a2 - 2 * a1) < 0.5:
        special = "doubling"
    steps = [
        CalculationStep("Плавание между пеленгами", "S = V·t / 60", run_src, f"S = {s:.2f} мили"),
        CalculationStep("Курсовые углы ориентира", "q = П − ИК (приведено к ±180°)",
                        f"q1 = {b1:.1f}° − {c:.1f}°, q2 = {b2:.1f}° − {c:.1f}°",
                        f"q1 = {a1:.1f}°, q2 = {a2:.1f}° ({'правый' if side == 'starboard' else 'левый'} борт)"),
        CalculationStep("Расстояние в момент второго пеленга", "D2 = S · sin q1 / sin(q2 − q1)",
                        f"{s:.2f} × sin {a1:.1f}° / sin {diff:.1f}°", f"D2 = {d2:.2f} мили"),
        CalculationStep("Расстояние в момент первого пеленга", "D1 = S · sin q2 / sin(q2 − q1)",
                        f"{s:.2f} × sin {a2:.1f}° / sin {diff:.1f}°", f"D1 = {d1:.2f} мили"),
        CalculationStep("Расстояние на траверзе", "Dтр = D2 · sin q2",
                        f"{d2:.2f} × sin {a2:.1f}°", f"Dтр = {abeam:.2f} мили"),
        CalculationStep("До траверза", "Sтр = D2 · cos q2",
                        f"{d2:.2f} × cos {a2:.1f}°",
                        f"Sтр = {to_abeam:.2f} мили" + (" (траверз пройден)" if to_abeam < 0 else "")),
    ]
    res = {"distance_run": s, "q1": a1, "q2": a2, "side": side, "distance1": d1, "distance2": d2,
           "abeam_distance": abeam, "to_abeam": to_abeam, "special": special,
           "minutes_to_abeam": (to_abeam / float(speed_kn) * 60.0) if speed_kn and float(speed_kn) > 0 and to_abeam > 0 else None,
           "position": None, "warnings": [], "steps": steps}
    if diff < 15.0:
        res["warnings"].append("calc.running_fix.warn_small_angle")
    if object_lat is not None and object_lon is not None:
        olat, olon = float(object_lat), float(object_lon)
        if not (-89 <= olat <= 89) or not (-180 <= olon <= 180):
            raise ValueError("err.running_fix.bad_position")
        plat, plon = _offset(olat, olon, (b2 + 180.0) % 360.0, d2)
        res["position"] = {"lat": plat, "lon": plon}
        steps.append(CalculationStep("Место судна в момент второго пеленга",
                                     "от ориентира по обратному пеленгу П2 + 180° на D2",
                                     f"{(b2 + 180) % 360:.1f}°, {d2:.2f} мили",
                                     f"{_fmt_dm(plat)}, {_fmt_dm(plon, 'E', 'W')}"))
    return res


def two_bearing_fix(lat1: float, lon1: float, bearing1: float, lat2: float, lon2: float, bearing2: float) -> dict:
    """Место по одновременным пеленгам двух ориентиров с известными координатами."""
    la1, lo1, la2, lo2 = float(lat1), float(lon1), float(lat2), float(lon2)
    for la, lo in ((la1, lo1), (la2, lo2)):
        if not (-89 <= la <= 89) or not (-180 <= lo <= 180):
            raise ValueError("err.running_fix.bad_position")
    b1, b2 = float(bearing1) % 360.0, float(bearing2) % 360.0
    cut = abs(((b1 - b2) + 180.0) % 360.0 - 180.0)
    cut_acute = min(cut, 180.0 - cut)
    if cut_acute < 5.0:
        raise ValueError("err.running_fix.parallel")
    latm = (la1 + la2) / 2.0
    k = math.cos(latm * D2R)
    # ориентиры в милях относительно первого
    x2 = ((lo2 - lo1 + 180.0) % 360.0 - 180.0) * 60.0 * k
    y2 = (la2 - la1) * 60.0
    if math.hypot(x2, y2) > 60.0:
        raise ValueError("err.running_fix.too_far")
    u1 = (math.sin(b1 * D2R), math.cos(b1 * D2R))
    u2 = (math.sin(b2 * D2R), math.cos(b2 * D2R))
    # P = O1 − r1·u1 = O2 − r2·u2  →  r1·u1 − r2·u2 = O1 − O2 = (−x2, −y2)
    det = u1[0] * (-u2[1]) - (-u2[0]) * u1[1]
    r1 = ((-x2) * (-u2[1]) - (-u2[0]) * (-y2)) / det
    r2 = (u1[0] * (-y2) - (-x2) * u1[1]) / det
    if r1 <= 0 or r2 <= 0:
        raise ValueError("err.running_fix.no_intersection")
    px, py = -r1 * u1[0], -r1 * u1[1]
    plat = la1 + py / 60.0
    plon = (lo1 + px / (60.0 * k) + 180.0) % 360.0 - 180.0
    steps = [
        CalculationStep("Ориентиры на плоскости (миля = 1′ широты)", "x = Δλ·60·cos φср,  y = Δφ·60",
                        f"φср = {latm:.3f}°", f"второй ориентир: x = {x2:.2f}, y = {y2:.2f} мили"),
        CalculationStep("Расстояния до ориентиров", "место = О1 − D1·(sin П1, cos П1) = О2 − D2·(sin П2, cos П2)",
                        f"П1 = {b1:.1f}°, П2 = {b2:.1f}°", f"D1 = {r1:.2f} мили, D2 = {r2:.2f} мили"),
        CalculationStep("Угол пересечения пеленгов", "θ = |П1 − П2| (острый)", f"{b1:.1f}° и {b2:.1f}°",
                        f"θ = {cut_acute:.0f}°"),
        CalculationStep("Место судна", "φ = φ1 + y/60;  λ = λ1 + x/(60·cos φср)", "",
                        f"{_fmt_dm(plat)}, {_fmt_dm(plon, 'E', 'W')}"),
    ]
    warnings = []
    if cut_acute < 30.0:
        warnings.append("calc.running_fix.warn_poor_cut")
    return {"lat": plat, "lon": plon, "distance1": r1, "distance2": r2, "cut_deg": cut_acute,
            "warnings": warnings, "steps": steps}
