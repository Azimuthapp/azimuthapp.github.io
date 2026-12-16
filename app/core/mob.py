"""
Человек за бортом — выбор манёвра и оценка времени возврата.

Источник выбора манёвра: IAMSAR Manual, Volume III (Mobile Facilities),
раздел «Man overboard» — три типовых ситуации и подходящие манёвры:

  * немедленное действие (падение замечено сразу, человек в поле зрения):
    поворот Андерсона — самый быстрый; в темноте и при плохой видимости —
    поворот Вильямсона;
  * запоздалое действие (падение замечено спустя время, о нём сообщили):
    поворот Шарнова, если известно, сколько времени прошло с момента
    падения (IAMSAR: без этого Шарнов выполнить правильно нельзя),
    иначе — Вильямсон;
  * человек пропал (обнаружено отсутствие человека на борту): поиск
    обратным курсом по своему следу — Шарнов (время известно) или Вильямсон.

Порядок перекладок (IAMSAR Vol. III; MSC.1/Circ.1182/Rev.1 описывает уже
подъём человека из воды):
  * Вильямсон: руль на борт (в сторону падения); после отклонения от
    первоначального курса на 60° — руль на противоположный борт; за 20° до
    обратного курса — руль прямо, лечь на обратный курс;
  * Андерсон: руль на борт в сторону падения; после отклонения на 250° —
    руль прямо, начать остановку, подходить к человеку;
  * Шарнов: руль на борт; после отклонения на 240° — руль на
    противоположный борт; за 20° до обратного курса — руль прямо.

Оценка пути и времени — по упрощённой модели: циркуляция с постоянным
радиусом R = Dт / 2 (Dт — тактический диаметр из манёвренных
характеристик судна, Pilot card / Wheelhouse poster, Res. A.601(15)) и
постоянной скоростью. На самом деле на циркуляции судно теряет ход и
дрейфует, поэтому фактическое время больше, а точку возврата надо
проверять на ходовых испытаниях своего судна. Это учебная оценка, а не
замена судовой процедуры и решения капитана.

Единицы: скорость — узлы, тактический диаметр — метры, время — минуты,
расстояния в результате — метры (и мили).
"""

import math
from dataclasses import dataclass

NM = 1852.0
KN = NM / 3600.0  # м/с в одном узле

SITUATIONS = ("immediate", "delayed", "missing")
_NAMES = {"williamson": "поворот Вильямсона", "anderson": "поворот Андерсона",
          "scharnow": "поворот Шарнова"}
_SITUATION_TEXT = {"immediate": "немедленное действие", "delayed": "запоздалое действие",
                   "missing": "человек пропал"}


@dataclass
class CalculationStep:
    description: str
    formula: str
    substitution: str
    result: str


def _arc(x, y, heading, delta, radius, side):
    """Дуга постоянного радиуса. side=+1 — вправо, −1 — влево.

    Положение (x — к востоку, y — к северу, м), курс в градусах.
    Возвращает новое положение и курс."""
    h = math.radians(heading)
    if side > 0:
        cx, cy = x + radius * math.cos(h), y - radius * math.sin(h)
        h2 = h + math.radians(delta)
        nx, ny = cx - radius * math.cos(h2), cy + radius * math.sin(h2)
        return nx, ny, heading + delta
    cx, cy = x - radius * math.cos(h), y + radius * math.sin(h)
    h2 = h - math.radians(delta)
    nx, ny = cx + radius * math.cos(h2), cy - radius * math.sin(h2)
    return nx, ny, heading - delta


def choose_manoeuvre(situation: str, night: bool, elapsed_known: bool) -> tuple:
    """Манёвр и код причины выбора (IAMSAR Vol. III)."""
    if situation not in SITUATIONS:
        raise ValueError("err.mob.bad_situation")
    if situation == "immediate":
        if night:
            return "williamson", "immediate_night"
        return "anderson", "immediate_day"
    if elapsed_known:
        return "scharnow", situation + "_time_known"
    return "williamson", situation + "_time_unknown"


# Сегменты манёвров: (изменение курса, борт: +1 в сторону падения, −1 — в другую)
_PLANS = {
    "williamson": [(60.0, 1), (240.0, -1)],
    "anderson": [(250.0, 1)],
    "scharnow": [(240.0, 1), (60.0, -1)],
}

_SEGMENT_TEXT = {
    "williamson": ["Руль на борт в сторону падения, отклониться на 60°",
                   "Руль на другой борт до обратного курса"],
    "anderson": ["Руль на борт в сторону падения, отклониться на 250°"],
    "scharnow": ["Руль на борт, отклониться на 240°",
                 "Руль на другой борт до обратного курса"],
}


def man_overboard(
    speed_kn: float,
    tactical_diameter_m: float,
    situation: str = "immediate",
    night: bool = False,
    elapsed_min: float = 0.0,
    side: str = "starboard",
) -> dict:
    """Рекомендованный манёвр, путь и время возврата к месту падения.

    speed_kn — скорость, уз; tactical_diameter_m — тактический диаметр
    циркуляции, м; situation — "immediate" | "delayed" | "missing";
    night — ночь или плохая видимость; elapsed_min — сколько минут прошло
    с момента падения до начала манёвра (0 — неизвестно / сразу);
    side — борт падения ("starboard" | "port").
    """
    if not speed_kn > 0:
        raise ValueError("err.mob.speed_positive")
    if not tactical_diameter_m > 0:
        raise ValueError("err.mob.diameter_positive")
    if elapsed_min < 0:
        raise ValueError("err.mob.elapsed_negative")
    if side not in ("starboard", "port"):
        raise ValueError("err.mob.bad_side")

    elapsed_known = elapsed_min > 0 and situation != "immediate"
    manoeuvre, reason = choose_manoeuvre(situation, night, elapsed_known)
    sign = 1 if side == "starboard" else -1

    radius = tactical_diameter_m / 2.0
    v = speed_kn * KN
    run_before = v * elapsed_min * 60.0 if situation != "immediate" else 0.0

    steps = [
        CalculationStep(
            description="Выбор манёвра (IAMSAR, том III)",
            formula="ситуация + видимость + известно ли время падения",
            substitution=f"{_SITUATION_TEXT[situation]}, {'ночь/плохая видимость' if night else 'день'}, "
                         f"время {'известно' if elapsed_known else 'не известно'}",
            result=_NAMES[manoeuvre],
        ),
        CalculationStep(
            description="Радиус циркуляции",
            formula="R = Dт / 2",
            substitution=f"R = {tactical_diameter_m:.0f} / 2",
            result=f"R = {radius:.0f} м",
        ),
    ]
    if run_before > 0:
        steps.append(CalculationStep(
            description="Пройдено от места падения до начала манёвра",
            formula="S₀ = V · t",
            substitution=f"S₀ = {v:.2f} м/с × {elapsed_min:.1f} мин × 60",
            result=f"S₀ = {run_before:.0f} м ({run_before / NM:.2f} мили)",
        ))

    x, y, heading = 0.0, run_before, 0.0
    segments = []
    total_arc = 0.0
    track = [[0.0, 0.0], [x, y]]  # для схемы: место падения → начало манёвра → дуги
    for i, (delta, turn) in enumerate(_PLANS[manoeuvre]):
        for k in range(1, int(delta // 5) + 1):
            px, py, _ = _arc(x, y, heading, 5.0 * k, radius, turn * sign)
            track.append([px, py])
        x, y, heading = _arc(x, y, heading, delta, radius, turn * sign)
        track.append([x, y])
        length = radius * math.radians(delta)
        minutes = length / v / 60.0
        total_arc += length
        segments.append({"turn_deg": delta, "side": "same" if turn > 0 else "other",
                         "length_m": length, "time_min": minutes})
        steps.append(CalculationStep(
            description=_SEGMENT_TEXT[manoeuvre][i],
            formula="S = R · A(рад);  t = S / V",
            substitution=f"S = {radius:.0f} × {math.radians(delta):.3f};  t = S / {v:.2f} м/с",
            result=f"S = {length:.0f} м, t = {minutes:.1f} мин",
        ))

    turn_min = total_arc / v / 60.0
    dist_to_mob = math.hypot(x, y)
    bearing = (math.degrees(math.atan2(-x, -y)) + 360.0) % 360.0
    rel = ((bearing - heading) + 540.0) % 360.0 - 180.0
    approach_min = dist_to_mob / v / 60.0
    total_min = turn_min + approach_min

    steps.append(CalculationStep(
        description="Положение после манёвра относительно места падения",
        formula="постоянный радиус R, постоянная скорость V",
        substitution=f"смещение от линии пути {x:+.0f} м, до места падения по пути {y:+.0f} м",
        result=f"до места падения {dist_to_mob:.0f} м, курсовой угол {rel:+.0f}°",
    ))
    steps.append(CalculationStep(
        description="Время возврата к месту падения",
        formula="T = (ΣS + D) / V",
        substitution=f"T = ({total_arc:.0f} + {dist_to_mob:.0f}) / {v:.2f} м/с",
        result=f"T ≈ {total_min:.1f} мин (без учёта потери хода на циркуляции)",
    ))

    return {
        "manoeuvre": manoeuvre,
        "reason": reason,
        "radius_m": radius,
        "run_before_m": run_before,
        "segments": segments,
        "turn_time_min": turn_min,
        "distance_to_mob_m": dist_to_mob,
        "relative_bearing_deg": rel,
        "cross_track_m": x * sign,
        "approach_time_min": approach_min,
        "total_time_min": total_min,
        "end_heading_change_deg": abs(heading),
        "end_heading_deg": heading % 360.0,
        "track": track,
        "steps": steps,
    }
