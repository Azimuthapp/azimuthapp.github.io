"""
Ветровая и течениевая нагрузка на судно у причала — упрощённая оценка.

Источник формулы: OCIMF «Mooring Equipment Guidelines» (MEG4, 2018) и
OCIMF «Prediction of Wind and Current Loads on VLCCs» — сила потока на
корпус выражается как

    F = ½ · ρ · C · A · V²

  * ветер: ρ = 1,225 кг/м³ (воздух), A — площадь парусности (боковая для
    поперечной силы, лобовая для продольной), V — скорость ветра, м/с;
  * течение: ρ = 1025 кг/м³ (морская вода), A — площадь подводной части
    (длина × осадка для поперечной силы), V — скорость течения, м/с.

Поперечная и продольная составляющие по курсовому углу потока q
(0° — с носа, 90° — на траверз):
    Fy = ½·ρ·Cy·Aбок·V²·|sin q|,   Fx = ½·ρ·Cx·Aлоб·V²·|cos q|.
Коэффициенты Cy, Cx зависят от формы надстроек и корпуса, а для течения —
очень сильно от запаса воды под килем (на мелководье поперечная сила
течения растёт в разы). По умолчанию приняты типовые значения порядка
графиков OCIMF для глубокой воды (ветер Cy ≈ 0,9, Cx ≈ 0,7; течение
Cy ≈ 0,6, Cx ≈ 0,05) — их нужно уточнять по данным своего судна.

Нагрузка на швартовы: поперечная сила делится поровну между концами,
работающими поперёк (продольные — на шпринги). Допустимая нагрузка по
умолчанию — 50 % минимальной разрывной нагрузки (MBL), порядок величины
рабочего предела по MEG4. Это упрощение: в действительности концы
нагружены неравномерно (длина, угол, упругость), полный расчёт
выполняется по MEG4 или специальной программой.

Единицы: площади — м², ветер — м/с (из узлов переводится в интерфейсе),
течение — уз, силы — тонны-силы (тс = 9,80665 кН), MBL — тонны.
"""

import math
from dataclasses import dataclass

RHO_AIR = 1.225
RHO_SEA = 1025.0
G = 9.80665
KN = 1852.0 / 3600.0


@dataclass
class CalculationStep:
    description: str
    formula: str
    substitution: str
    result: str


def _force_t(rho, c, area, v):
    return 0.5 * rho * c * area * v * v / (G * 1000.0)


def mooring_wind_load(
    lateral_area: float,
    frontal_area: float,
    wind_speed_ms: float,
    gust_speed_ms: float,
    wind_angle: float,
    underwater_area: float = 0.0,
    current_kn: float = 0.0,
    current_angle: float = 90.0,
    breast_lines: int = 4,
    spring_lines: int = 4,
    mbl_t: float = 60.0,
    allowable_pct: float = 50.0,
    cy_wind: float = 0.9,
    cx_wind: float = 0.7,
    cy_current: float = 0.6,
    cx_current: float = 0.05,
) -> dict:
    """Силы на корпус, нагрузка на концы, предельный ветер, тяга буксира."""
    if not lateral_area > 0 or frontal_area < 0 or underwater_area < 0:
        raise ValueError("err.wind_load.area_positive")
    if wind_speed_ms < 0 or gust_speed_ms < 0 or current_kn < 0:
        raise ValueError("err.wind_load.speed_negative")
    if breast_lines < 1 or spring_lines < 0:
        raise ValueError("err.wind_load.lines_count")
    if not mbl_t > 0:
        raise ValueError("err.wind_load.mbl_positive")
    if not 0 < allowable_pct <= 100:
        raise ValueError("err.wind_load.allowable_range")

    gust = max(gust_speed_ms, wind_speed_ms)
    sq, cq = abs(math.sin(math.radians(wind_angle))), abs(math.cos(math.radians(wind_angle)))
    sc, cc = abs(math.sin(math.radians(current_angle))), abs(math.cos(math.radians(current_angle)))
    vc = current_kn * KN

    fy_w = _force_t(RHO_AIR, cy_wind, lateral_area, wind_speed_ms) * sq
    fx_w = _force_t(RHO_AIR, cx_wind, frontal_area, wind_speed_ms) * cq
    fy_g = _force_t(RHO_AIR, cy_wind, lateral_area, gust) * sq
    fx_g = _force_t(RHO_AIR, cx_wind, frontal_area, gust) * cq
    fy_c = _force_t(RHO_SEA, cy_current, underwater_area, vc) * sc
    fx_c = _force_t(RHO_SEA, cx_current, underwater_area, vc) * cc

    fy = fy_g + fy_c
    fx = fx_g + fx_c
    allow = mbl_t * allowable_pct / 100.0
    per_breast = fy / breast_lines
    per_spring = fx / spring_lines if spring_lines else None
    capacity = breast_lines * allow

    # Предельный ветер: Fy(V) + Fy_течения = n·допустимая
    unit = _force_t(RHO_AIR, cy_wind, lateral_area, 1.0) * sq
    rest = capacity - fy_c
    if unit <= 0:
        v_limit = None
    elif rest <= 0:
        v_limit = 0.0
    else:
        v_limit = math.sqrt(rest / unit)
    tug = max(0.0, fy - capacity)

    steps = [
        CalculationStep(
            description="Давление ветра на боковую парусность при порывах",
            formula="Fy = ½·ρ·Cy·A·V²·|sin q|",
            substitution=f"Fy = 0,5 × 1,225 × {cy_wind:.2f} × {lateral_area:.0f} × {gust:.1f}² × {sq:.3f}",
            result=f"Fy ветра = {fy_g:.1f} т (при среднем ветре {fy_w:.1f} т)",
        ),
        CalculationStep(
            description="Продольная сила ветра на лобовую парусность",
            formula="Fx = ½·ρ·Cx·A·V²·|cos q|",
            substitution=f"Fx = 0,5 × 1,225 × {cx_wind:.2f} × {frontal_area:.0f} × {gust:.1f}² × {cq:.3f}",
            result=f"Fx ветра = {fx_g:.1f} т",
        ),
    ]
    if underwater_area > 0 and current_kn > 0:
        steps.append(CalculationStep(
            description="Сила течения на подводную часть",
            formula="Fy = ½·ρв·Cy·Aп·Vт²·|sin q|",
            substitution=f"Fy = 0,5 × 1025 × {cy_current:.2f} × {underwater_area:.0f} × {vc:.2f}² × {sc:.3f}",
            result=f"Fy течения = {fy_c:.1f} т, Fx течения = {fx_c:.1f} т",
        ))
    steps.append(CalculationStep(
        description="Нагрузка на один прижимной конец",
        formula="Fконца = ΣFy / n",
        substitution=f"Fконца = {fy:.1f} / {breast_lines}",
        result=f"{per_breast:.1f} т = {per_breast / mbl_t * 100:.0f}% MBL (допустимо {allowable_pct:.0f}% = {allow:.1f} т)",
    ))
    if per_spring is not None:
        steps.append(CalculationStep(
            description="Нагрузка на один шпринг",
            formula="Fшпр = ΣFx / nшпр",
            substitution=f"Fшпр = {fx:.1f} / {spring_lines}",
            result=f"{per_spring:.1f} т = {per_spring / mbl_t * 100:.0f}% MBL",
        ))
    if v_limit is not None:
        steps.append(CalculationStep(
            description="Предельный ветер для этой швартовки",
            formula="Vпред = √((n·Fдоп − Fy течения) / (½·ρ·Cy·A·|sin q|))",
            substitution=f"Vпред = √(({breast_lines} × {allow:.1f} − {fy_c:.1f}) / {unit:.5f})",
            result=f"Vпред = {v_limit:.1f} м/с ({v_limit / KN:.0f} уз)",
        ))
    steps.append(CalculationStep(
        description="Тяга буксира для удержания при порывах",
        formula="Tбукс = ΣFy − n·Fдоп (если больше нуля)",
        substitution=f"Tбукс = {fy:.1f} − {capacity:.1f}",
        result=f"{tug:.1f} т" if tug > 0 else "буксир не требуется",
    ))

    return {
        "fy_wind_t": fy_w, "fx_wind_t": fx_w,
        "fy_gust_t": fy_g, "fx_gust_t": fx_g,
        "fy_current_t": fy_c, "fx_current_t": fx_c,
        "fy_total_t": fy, "fx_total_t": fx,
        "per_breast_t": per_breast, "per_breast_pct": per_breast / mbl_t * 100.0,
        "per_spring_t": per_spring,
        "per_spring_pct": per_spring / mbl_t * 100.0 if per_spring is not None else None,
        "allowable_t": allow,
        "breast_ok": per_breast <= allow,
        "spring_ok": per_spring is None or per_spring <= allow,
        "limit_wind_ms": v_limit,
        "tug_t": tug,
        "steps": steps,
    }
