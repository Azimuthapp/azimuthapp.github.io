"""
Якорная стоянка — радиус циркуляции на якоре, проверка места,
радиус контроля по антенне GPS.

1) Горизонтальная проекция якорной цепи. В упрощённой (и для оценки места
   стоянки — с запасом) модели цепь считается натянутой прямой линией от
   клюза до якоря:
       Lгор = √(Lц² − H²),   H = глубина + высота клюза над водой.
   Провисающая цепь (цепная линия) лежит ближе к судну, поэтому настоящая
   проекция не больше этой — оценка радиуса получается безопасной.
   Длина смычки — 27,5 м (15 морских саженей, стандарт якорных цепей,
   ГОСТ 228 / ISO 1704).

2) Радиус циркуляции судна вокруг якоря:
       R = Lгор + LOA
   (The Nautical Institute, «The Shiphandler's Guide»; UK Hydrographic
   Office NP 100 «The Mariner's Handbook», гл. «Anchoring» — круг, который
   заметает судно при смене ветра и течения).

3) Расстояние между якорями двух судов должно быть не меньше суммы их
   радиусов плюс запас безопасности; расстояние от якоря до опасности —
   не меньше R плюс запас.

4) Радиус контроля места по GPS (для якорной тревоги приёмника):
       Rgps = Lгор + расстояние от клюза до антенны GPS.

Единицы: метры (в интерфейсе дополнительно — кабельтовы, 1 кбт = 185,2 м).
"""

import math
from dataclasses import dataclass

SHACKLE_M = 27.5
CABLE_M = 185.2


@dataclass
class CalculationStep:
    description: str
    formula: str
    substitution: str
    result: str


def anchorage(
    depth: float,
    hawse_height: float,
    chain_length: float,
    loa: float,
    hawse_to_gps: float = 0.0,
    danger_distance: float = 0.0,
    neighbours: list = None,
    safety_margin: float = 50.0,
) -> dict:
    """
    depth — глубина, м; hawse_height — высота клюза над водой, м;
    chain_length — вытравленная длина цепи, м; loa — длина судна, м;
    hawse_to_gps — расстояние от клюза до антенны GPS, м;
    danger_distance — от якоря до ближайшей опасности, м (0 — не проверять);
    neighbours — [{"name", "distance", "radius"}] расстояния от своего якоря до
    якорей соседей и их радиусы, м; safety_margin — запас безопасности, м.
    """
    if not depth > 0 or hawse_height < 0:
        raise ValueError("err.anchorage.depth_positive")
    if not loa > 0:
        raise ValueError("err.anchorage.loa_positive")
    if safety_margin < 0 or hawse_to_gps < 0 or danger_distance < 0:
        raise ValueError("err.anchorage.negative")
    height = depth + hawse_height
    if chain_length <= height:
        raise ValueError("err.anchorage.chain_too_short")

    horiz = math.sqrt(chain_length ** 2 - height ** 2)
    radius = horiz + loa
    gps_radius = horiz + hawse_to_gps
    ratio = chain_length / depth

    steps = [
        CalculationStep(
            description="Высота клюза над грунтом",
            formula="H = глубина + высота клюза",
            substitution=f"H = {depth:.1f} + {hawse_height:.1f}",
            result=f"H = {height:.1f} м",
        ),
        CalculationStep(
            description="Горизонтальная проекция цепи (цепь натянута — оценка с запасом)",
            formula="Lгор = √(Lц² − H²)",
            substitution=f"Lгор = √({chain_length:.1f}² − {height:.1f}²)",
            result=f"Lгор = {horiz:.0f} м",
        ),
        CalculationStep(
            description="Радиус циркуляции судна на якоре",
            formula="R = Lгор + LOA",
            substitution=f"R = {horiz:.0f} + {loa:.0f}",
            result=f"R = {radius:.0f} м = {radius / CABLE_M:.2f} кбт",
        ),
        CalculationStep(
            description="Радиус контроля места по антенне GPS",
            formula="Rgps = Lгор + расстояние клюз–антенна",
            substitution=f"Rgps = {horiz:.0f} + {hawse_to_gps:.0f}",
            result=f"Rgps = {gps_radius:.0f} м = {gps_radius / CABLE_M:.2f} кбт",
        ),
    ]

    checks = []
    if danger_distance > 0:
        need = radius + safety_margin
        ok = danger_distance >= need
        checks.append({"kind": "danger", "name": "", "distance": danger_distance,
                       "required": need, "margin": danger_distance - radius, "ok": ok})
        steps.append(CalculationStep(
            description="Запас до опасности",
            formula="D ≥ R + запас",
            substitution=f"{danger_distance:.0f} ≥ {radius:.0f} + {safety_margin:.0f}",
            result=("Достаточно" if ok else "НЕДОСТАТОЧНО") + f": запас {danger_distance - radius:.0f} м",
        ))
    for n in neighbours or []:
        dist = float(n.get("distance") or 0)
        other = float(n.get("radius") or 0)
        if dist <= 0:
            continue
        need = radius + other + safety_margin
        ok = dist >= need
        checks.append({"kind": "ship", "name": str(n.get("name") or ""), "distance": dist,
                       "required": need, "margin": dist - radius - other, "ok": ok})
        steps.append(CalculationStep(
            description="Запас до соседнего судна" + (f" «{n.get('name')}»" if n.get("name") else ""),
            formula="Dякорей ≥ R + Rсоседа + запас",
            substitution=f"{dist:.0f} ≥ {radius:.0f} + {other:.0f} + {safety_margin:.0f}",
            result=("Достаточно" if ok else "НЕДОСТАТОЧНО") + f": запас {dist - radius - other:.0f} м",
        ))

    return {
        "height_m": height,
        "horizontal_m": horiz,
        "radius_m": radius,
        "radius_cbl": radius / CABLE_M,
        "gps_radius_m": gps_radius,
        "scope_ratio": ratio,
        "shackles": chain_length / SHACKLE_M,
        "checks": checks,
        "all_ok": all(c["ok"] for c in checks),
        "steps": steps,
    }


def anchorage_by_shackles(depth: float, hawse_height: float, shackles: float, loa: float,
                          hawse_to_gps: float = 0.0, danger_distance: float = 0.0,
                          neighbours: list = None, safety_margin: float = 50.0) -> dict:
    """То же, что anchorage(), но длина цепи задана в смычках (1 смычка = 27,5 м)."""
    if not shackles > 0:
        raise ValueError("err.anchorage.chain_too_short")
    length = shackles * SHACKLE_M
    result = anchorage(depth, hawse_height, length, loa, hawse_to_gps,
                       danger_distance, neighbours, safety_margin)
    result["steps"].insert(0, CalculationStep(
        description="Длина вытравленной цепи",
        formula="Lц = смычки × 27,5 м",
        substitution=f"Lц = {shackles:g} × 27,5",
        result=f"Lц = {length:.1f} м",
    ))
    return result
