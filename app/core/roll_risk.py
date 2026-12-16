"""
Риск опасной качки на попутном / встречном волнении.

Источник: IMO MSC.1/Circ.1228 «Revised guidance to the master for avoiding
dangerous situations in adverse weather and sea conditions» (11.01.2007):

  * п. 1.5: длина волны λ = 1,56 · Tw²  (м; Tw — период волны, с);
  * п. 1.6: период встречи с волной  Te = 3·Tw² / (3·Tw + V·cos α)
    (V — скорость судна, уз; α — угол между диаметральной плоскостью и
    направлением волнения, α = 0° — волна прямо в нос);
  * п. 4.2.1: опасность захвата волной (surf-riding) и брочинга при
    135° < α < 225° и скорости V > 1,8·√L / cos(180° − α)  (уз; L — длина, м);
  * п. 4.2.2.1: атака группы высоких волн — средняя длина волны больше 0,8·L
    и значительная высота волны больше 0,04·L;
  * п. 4.2.3.1: резонансная (синхронная) качка — Te почти равен собственному
    периоду бортовой качки Tr;
  * п. 4.2.3.2: параметрическая качка — Te ≈ Tr или Te ≈ 0,5·Tr.

Циркуляр не задаёт числового допуска к «почти равен». В приложении принято:
отклонение отношения Te/Tr от 1 (или от 0,5) не более 10 % — высокий риск,
не более 25 % — повышенный. Параметрическая качка наиболее вероятна, когда
длина волны близка к длине судна; если λ вне диапазона 0,8·L…2·L, уровень
риска параметрической качки понижается на одну ступень (практическая
оговорка приложения, не текст циркуляра).

Совет по выходу из опасной зоны — перебор курса (шаг 5°, до ±90°) и
скорости (шаг 1 уз) с поиском ближайшего сочетания без высокого и
повышенного риска.

Единицы: периоды — секунды, скорость — узлы, длина — метры, углы — градусы.
"""

import math
from dataclasses import dataclass


@dataclass
class CalculationStep:
    description: str
    formula: str
    substitution: str
    result: str


HIGH, MODERATE = 0.10, 0.25
LEVELS = ("low", "moderate", "high")
_LEVEL_TEXT = {"low": "низкий", "moderate": "повышенный", "high": "высокий"}


def encounter_period(wave_period: float, speed: float, alpha_deg: float):
    """Te по п. 1.6 MSC.1/Circ.1228; None — волна «не догоняет» судно."""
    den = 3.0 * wave_period + speed * math.cos(math.radians(alpha_deg))
    if den <= 0:
        return None
    return 3.0 * wave_period ** 2 / den


def _level(ratio, target):
    dev = abs(ratio / target - 1.0)
    if dev <= HIGH:
        return 2
    if dev <= MODERATE:
        return 1
    return 0


def _assess(roll_period, length, wave_period, speed, alpha, wave_height):
    te = encounter_period(wave_period, speed, alpha)
    lam = 1.56 * wave_period ** 2
    a = alpha % 360.0
    sync = para = 0
    if te is not None and te > 0:
        ratio = te / roll_period
        sync = _level(ratio, 1.0)
        para = max(_level(ratio, 1.0), _level(ratio, 0.5))
        if not (0.8 * length <= lam <= 2.0 * length):
            para = max(para - 1, 0)
    surf = 0
    if 135.0 < a < 225.0:
        limit = 1.8 * math.sqrt(length) / math.cos(math.radians(180.0 - a))
        if speed > limit:
            surf = 2
    waves = 0
    if wave_height is not None and wave_height > 0.04 * length and lam > 0.8 * length:
        waves = 1
    return te, lam, sync, para, surf, waves


def _worst(*levels):
    return max(levels)


def roll_risk(
    roll_period: float,
    ship_length: float,
    speed: float,
    course: float,
    wave_from: float,
    wave_period: float,
    wave_height: float = 0.0,
) -> dict:
    """
    roll_period — собственный период бортовой качки Tr, с; ship_length — длина L, м;
    speed — скорость, уз; course — курс, °; wave_from — направление, откуда идут
    волны, °; wave_period — период волны Tw, с; wave_height — значительная
    высота волны, м (0 — не учитывать).
    """
    if not roll_period > 0:
        raise ValueError("err.roll_risk.roll_period_positive")
    if not ship_length > 0:
        raise ValueError("err.roll_risk.length_positive")
    if speed < 0:
        raise ValueError("err.roll_risk.speed_negative")
    if not wave_period > 0:
        raise ValueError("err.roll_risk.wave_period_positive")
    if wave_height < 0:
        raise ValueError("err.roll_risk.height_negative")

    alpha = (wave_from - course) % 360.0
    te, lam, sync, para, surf, waves = _assess(
        roll_period, ship_length, wave_period, speed, alpha, wave_height)

    steps = [
        CalculationStep(
            description="Курсовой угол волнения (α = 0° — волна в нос)",
            formula="α = направление волнения − курс",
            substitution=f"α = {wave_from:.0f}° − {course:.0f}°",
            result=f"α = {alpha:.0f}°",
        ),
        CalculationStep(
            description="Длина волны по её периоду (п. 1.5)",
            formula="λ = 1,56 · Tw²",
            substitution=f"λ = 1,56 × {wave_period:.1f}²",
            result=f"λ = {lam:.0f} м ({lam / ship_length:.2f} L)",
        ),
    ]
    if te is None:
        steps.append(CalculationStep(
            description="Период встречи с волной (п. 1.6)",
            formula="Te = 3·Tw² / (3·Tw + V·cos α)",
            substitution=f"Te = 3 × {wave_period:.1f}² / (3 × {wave_period:.1f} + {speed:.1f} × cos {alpha:.0f}°)",
            result="знаменатель ≤ 0 — судно идёт быстрее волн, встречи нет",
        ))
    else:
        steps.append(CalculationStep(
            description="Период встречи с волной (п. 1.6)",
            formula="Te = 3·Tw² / (3·Tw + V·cos α)",
            substitution=f"Te = 3 × {wave_period:.1f}² / (3 × {wave_period:.1f} + {speed:.1f} × cos {alpha:.0f}°)",
            result=f"Te = {te:.1f} с",
        ))
        steps.append(CalculationStep(
            description="Сравнение с периодом бортовой качки (п. 4.2.3)",
            formula="Te/Tr ≈ 1 — синхронная и параметрическая;  Te/Tr ≈ 0,5 — параметрическая",
            substitution=f"Te/Tr = {te:.1f} / {roll_period:.1f}",
            result=f"Te/Tr = {te / roll_period:.2f}; синхронная — {_LEVEL_TEXT[LEVELS[sync]]}, "
                   f"параметрическая — {_LEVEL_TEXT[LEVELS[para]]}",
        ))
    if 135.0 < alpha < 225.0:
        limit = 1.8 * math.sqrt(ship_length) / math.cos(math.radians(180.0 - alpha))
        steps.append(CalculationStep(
            description="Захват волной и брочинг (п. 4.2.1)",
            formula="опасно при V > 1,8·√L / cos(180° − α)",
            substitution=f"1,8 × √{ship_length:.0f} / cos({180.0 - alpha:.0f}°)",
            result=f"предел {limit:.1f} уз — {'ПРЕВЫШЕН' if surf else 'не превышен'}",
        ))
    if wave_height > 0:
        steps.append(CalculationStep(
            description="Группы высоких волн (п. 4.2.2.1)",
            formula="λ > 0,8·L и h > 0,04·L",
            substitution=f"λ = {lam:.0f} м, 0,8·L = {0.8 * ship_length:.0f} м; h = {wave_height:.1f} м, 0,04·L = {0.04 * ship_length:.1f} м",
            result="условия выполнены — опасно" if waves else "условия не выполнены",
        ))

    overall = _worst(sync, para, surf, waves)

    advice = None
    if overall >= 1:
        best = None
        for dc in range(5, 95, 5):
            for d in (dc, -dc):
                r = _assess(roll_period, ship_length, wave_period, speed,
                            (wave_from - course - d) % 360.0, wave_height)
                if _worst(*r[2:]) == 0:
                    best = {"kind": "course", "change": d, "course": (course + d) % 360.0}
                    break
            if best:
                break
        speed_best = None
        for dv in range(1, int(max(speed, 1)) + 15):
            for v in (speed - dv, speed + dv):
                if v < 0 or v > speed + 10:
                    continue
                r = _assess(roll_period, ship_length, wave_period, v, alpha, wave_height)
                if _worst(*r[2:]) == 0:
                    speed_best = {"kind": "speed", "change": v - speed, "speed": v}
                    break
            if speed_best:
                break
        advice = {"course": best, "speed": speed_best}
        text = []
        if best:
            text.append(f"курс {best['course']:.0f}° ({best['change']:+d}°)")
        if speed_best:
            text.append(f"скорость {speed_best['speed']:.0f} уз")
        steps.append(CalculationStep(
            description="Как выйти из опасной зоны",
            formula="перебор курса (шаг 5°) и скорости (шаг 1 уз)",
            substitution="ищется ближайшее сочетание с низким риском",
            result=", или ".join(text) if text else "простой смены курса или скорости недостаточно",
        ))

    # Полярная диаграмма: курсовой угол волнения (шаг 10°) × скорость (шаг 1 уз)
    vmax = int(max(20, math.ceil(speed * 1.3)))
    grid = []
    for ai in range(36):
        row = []
        for v in range(vmax + 1):
            r = _assess(roll_period, ship_length, wave_period, float(v), ai * 10.0, wave_height)
            row.append(_worst(*r[2:]))
        grid.append(row)

    return {
        "alpha": alpha,
        "encounter_period": te,
        "wave_length": lam,
        "ratio": te / roll_period if te else None,
        "synchronous": LEVELS[sync],
        "parametric": LEVELS[para],
        "surf_riding": LEVELS[surf],
        "high_waves": LEVELS[waves],
        "overall": LEVELS[overall],
        "advice": advice,
        "polar": {"alpha_step": 10, "speed_max": vmax, "grid": grid},
        "steps": steps,
    }
