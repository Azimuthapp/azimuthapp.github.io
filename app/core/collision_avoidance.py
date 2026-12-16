"""
Манёвр расхождения «что если» (пробный манёвр, как trial manoeuvre САРП).

Метод — прокладка относительного движения (Bowditch, «American Practical
Navigator», гл. «Radar navigation», relative motion / maneuvering board):

  * относительная скорость цели Vr = Vцели − Vсвоего (векторно);
  * время кратчайшего сближения t* = −(R·Vr)/|Vr|²;
  * дистанция кратчайшего сближения CPA = √(|R|² − (R·Vr)²/|Vr|²).

Пробный манёвр: через t₀ минут своё судно мгновенно меняет курс (или
скорость); положение цели к моменту манёвра находится по текущему
относительному движению, затем CPA/TCPA пересчитываются с новым вектором
своего судна. Подбирается наименьший отворот (шаг 1°) или наибольшая
скорость, при которых CPA не меньше заданного. Инерция судна (время на
выход на новый курс, потеря хода) не учитывается — это оценка, как и
пробный манёвр САРП.

Оценка по МППСС-72 (официальный текст в разделе теории):
  * Правило 8(b): изменение курса и/или скорости должно быть достаточно
    большим, чтобы его сразу заметило другое судно, наблюдающее визуально
    или радиолокатором; ряда небольших изменений следует избегать.
    Числового порога Правило не даёт; в учебных пособиях по РЛ-прокладке
    обычно считают заметным изменение курса не менее чем на 30° — это
    принятая здесь практическая граница, а не норма МППСС;
  * Правило 14: встречные курсы — каждое судно изменяет курс вправо;
  * Правило 15: пересечение курсов — уступает судно, у которого другое
    по правому борту, и избегает пересечения курса впереди него;
  * Правило 17: судно, которому уступают дорогу, сохраняет курс и скорость;
  * Правило 13: обгоняющее судно уступает дорогу обгоняемому;
  * Правило 19(d) (ограниченная видимость): избегать изменения курса влево
    для судна впереди траверза (кроме обгоняемого) и изменения курса в
    сторону судна, находящегося на траверзе или позади траверза.

Классификация ситуации по курсовому углу цели (КУ) и разности курсов
(Правило 13(b): «более 22,5° позади траверза» — то есть КУ больше 112,5°;
Правило 14: судно прямо или почти прямо по носу на противоположном курсе —
здесь допуск ±6°, как в распространённых учебных пособиях).

Единицы: курсы и пеленги — градусы, скорости — узлы, дистанции — мили,
время — минуты.
"""

import math
from dataclasses import dataclass


@dataclass
class CalculationStep:
    description: str
    formula: str
    substitution: str
    result: str


APPARENT_ALTERATION_DEG = 30.0
_SITUATION_TEXT = {
    "head_on": "встречные курсы (Правило 14)",
    "crossing_give_way": "пересечение, цель справа — уступаем (Правило 15)",
    "crossing_stand_on": "пересечение, цель слева — сохраняем курс и скорость (Правило 17)",
    "overtaking": "обгон, своё судно обгоняет (Правило 13)",
    "being_overtaken": "своё судно обгоняют (Правила 13, 17)",
    "restricted_forward": "ограниченная видимость, цель впереди траверза (Правило 19)",
    "restricted_abaft": "ограниченная видимость, цель на траверзе или позади (Правило 19)",
    "restricted_overtaking": "ограниченная видимость, обгон (Правило 19)",
}
HEAD_ON_TOLERANCE_DEG = 6.0


def _vec(angle_deg: float, magnitude: float):
    r = math.radians(angle_deg)
    return magnitude * math.sin(r), magnitude * math.cos(r)


def _norm(a: float) -> float:
    return a % 360.0


def _signed(a: float) -> float:
    return (a + 540.0) % 360.0 - 180.0


def _cpa(rx, ry, vx, vy):
    """CPA (мили) и TCPA (мин) для относительного положения/скорости."""
    v2 = vx * vx + vy * vy
    if v2 < 1e-12:
        return math.hypot(rx, ry), None
    dot = rx * vx + ry * vy
    t = -dot / v2
    cpa = math.sqrt(max(rx * rx + ry * ry - dot * dot / v2, 0.0))
    return cpa, t * 60.0


def _after(rx, ry, own_c, own_v, tgt_vx, tgt_vy):
    ox, oy = _vec(own_c, own_v)
    return _cpa(rx, ry, tgt_vx - ox, tgt_vy - oy)


def classify(own_course, target_bearing, target_course, visibility="good"):
    """Ситуация по МППСС и рекомендованная сторона манёвра."""
    rel = _signed(target_bearing - own_course)          # КУ цели (+ правый борт)
    aspect = _signed(target_bearing + 180.0 - target_course)  # КУ своего судна с цели
    course_diff = abs(_signed(target_course - own_course + 180.0))
    if visibility == "restricted":
        if abs(rel) > 90.0:
            return "restricted_abaft", rel
        if abs(aspect) > 112.5:
            return "restricted_overtaking", rel
        return "restricted_forward", rel
    if abs(aspect) > 112.5:
        return "overtaking", rel          # своё судно обгоняет цель — уступаем
    if abs(rel) > 112.5:
        return "being_overtaken", rel     # нас обгоняют — сохраняем курс и скорость
    if abs(rel) <= HEAD_ON_TOLERANCE_DEG and course_diff <= HEAD_ON_TOLERANCE_DEG:
        return "head_on", rel
    if rel > 0:
        return "crossing_give_way", rel
    return "crossing_stand_on", rel


def collision_avoidance(
    own_course: float,
    own_speed: float,
    target_bearing: float,
    target_range: float,
    target_course: float,
    target_speed: float,
    required_cpa: float,
    delay_min: float = 0.0,
    visibility: str = "good",
) -> dict:
    """Пробный манёвр: отворот вправо/влево и снижение скорости до CPA ≥ требуемого."""
    if own_speed < 0 or target_speed < 0:
        raise ValueError("err.cpa.speed_negative")
    if not target_range > 0:
        raise ValueError("err.avoid.range_positive")
    if not required_cpa > 0:
        raise ValueError("err.avoid.cpa_positive")
    if delay_min < 0:
        raise ValueError("err.avoid.delay_negative")
    if visibility not in ("good", "restricted"):
        raise ValueError("err.avoid.bad_visibility")

    ox, oy = _vec(own_course, own_speed)
    tx, ty = _vec(target_course, target_speed)
    vx, vy = tx - ox, ty - oy
    rx, ry = _vec(target_bearing, target_range)
    cpa0, tcpa0 = _cpa(rx, ry, vx, vy)

    steps = [
        CalculationStep(
            description="Относительная скорость цели сейчас",
            formula="Vr = Vцели − Vсвоего (векторно)",
            substitution=f"Vr = ({tx:.2f}; {ty:.2f}) − ({ox:.2f}; {oy:.2f})",
            result=f"|Vr| = {math.hypot(vx, vy):.2f} уз",
        ),
        CalculationStep(
            description="CPA и TCPA без манёвра",
            formula="t* = −(R·Vr)/|Vr|²;  CPA = √(|R|² − (R·Vr)²/|Vr|²)",
            substitution=f"R = {target_range:.2f} мили, Пел = {target_bearing:.1f}°",
            result=(f"CPA = {cpa0:.2f} мили, TCPA = {tcpa0:.1f} мин" if tcpa0 is not None
                    else f"CPA = {cpa0:.2f} мили, TCPA не определён"),
        ),
    ]

    hours = delay_min / 60.0
    mx, my = rx + vx * hours, ry + vy * hours
    range_at = math.hypot(mx, my)
    brg_at = _norm(math.degrees(math.atan2(mx, my)))
    steps.append(CalculationStep(
        description="Положение цели к началу манёвра",
        formula="R₀ = R + Vr · t₀",
        substitution=f"t₀ = {delay_min:.1f} мин",
        result=f"Пел = {brg_at:.1f}°, Д = {range_at:.2f} мили",
    ))

    situation, rel = classify(own_course, target_bearing, target_course, visibility)
    late = tcpa0 is not None and 0 <= tcpa0 < delay_min

    def search_course(direction):
        for a in range(1, 181):
            c = _norm(own_course + direction * a)
            cpa, tcpa = _after(mx, my, c, own_speed, tx, ty)
            if cpa >= required_cpa - 1e-9 or tcpa is None or tcpa < 0:
                return {"alteration": a * direction, "course": c, "cpa": cpa, "tcpa": tcpa}
        return None

    def search_speed():
        if own_speed <= 0:
            return None
        n = 200
        for i in range(1, n + 1):
            s = own_speed * (1 - i / n)
            cpa, tcpa = _after(mx, my, own_course, s, tx, ty)
            if cpa >= required_cpa - 1e-9 or tcpa is None or tcpa < 0:
                return {"speed": s, "cpa": cpa, "tcpa": tcpa}
        return None

    already_safe = cpa0 >= required_cpa or tcpa0 is None or tcpa0 < 0
    starboard = port = speed = None
    if not already_safe and not late:
        starboard = search_course(+1)
        port = search_course(-1)
        speed = search_speed()

    if starboard:
        steps.append(CalculationStep(
            description="Отворот вправо: наименьший, дающий требуемый CPA",
            formula="перебор ΔК = 1°, 2°, … ; CPA(К + ΔК) ≥ CPAтреб",
            substitution=f"CPAтреб = {required_cpa:.2f} мили, новый курс {starboard['course']:.0f}°",
            result=f"ΔК = {starboard['alteration']:+d}°, CPA = {starboard['cpa']:.2f} мили"
                   + (f", TCPA = {starboard['tcpa']:.1f} мин" if starboard['tcpa'] is not None else ""),
        ))
    if speed:
        steps.append(CalculationStep(
            description="Альтернатива ходом: наибольшая скорость, дающая требуемый CPA",
            formula="перебор V; CPA(V) ≥ CPAтреб",
            substitution=f"исходная скорость {own_speed:.1f} уз",
            result=f"V = {speed['speed']:.1f} уз, CPA = {speed['cpa']:.2f} мили",
        ))

    side_rule = {
        "head_on": "starboard", "crossing_give_way": "starboard", "overtaking": "either",
        "crossing_stand_on": "stand_on", "being_overtaken": "stand_on",
        "restricted_forward": "starboard", "restricted_abaft": "away",
        "restricted_overtaking": "either",
    }[situation]
    apparent = bool(starboard and abs(starboard["alteration"]) >= APPARENT_ALTERATION_DEG)
    steps.append(CalculationStep(
        description="Оценка по МППСС",
        formula="Правила 8, 13–17, 19",
        substitution=f"КУ цели {rel:+.0f}°, {_SITUATION_TEXT[situation]}",
        result=("отворот вправо заметен (≥ 30°)" if apparent else
                "отворот вправо меньше 30° — увеличьте его, чтобы манёвр был заметен")
        if starboard else "манёвр не требуется или уже поздно",
    ))

    return {
        "cpa_nm": cpa0,
        "tcpa_min": tcpa0,
        "range_at_manoeuvre_nm": range_at,
        "bearing_at_manoeuvre": brg_at,
        "relative_bearing": rel,
        "situation": situation,
        "side_rule": side_rule,
        "already_safe": already_safe,
        "too_late": late,
        "starboard": starboard,
        "port": port,
        "speed": speed,
        "starboard_apparent": apparent,
        "steps": steps,
    }
