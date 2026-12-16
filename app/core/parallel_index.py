"""
Параллельная индексация (PI) и опасный пеленг / опасная дистанция.

Источники: ICS «Bridge Procedures Guide» (раздел о контроле места
радиолокатором, parallel indexing); Bowditch, «American Practical Navigator»,
гл. «Radar Navigation» (parallel indexing) и гл. «Piloting» (danger bearing,
danger range — опасные пеленг и дистанция).

Геометрия в системе «вдоль пути / поперёк пути»: x — вдоль линии пути
(вперёд), y — поперёк (+ к правому борту), мили.

Параллельная индексация. Неподвижный ориентир, который судно проходит на
траверзном расстоянии P, на экране РЛС (относительное движение,
стабилизация по курсу или по северу) движется по линии, параллельной
линии пути, в обратном направлении, на расстоянии P от центра развёртки.
Если эхо-сигнал ориентира уходит с индексной линии — судно сносит с линии
пути: эхо ближе к центру — судно сместилось в сторону ориентира.

Опасная дистанция. Если кромка опасности — линия, параллельная пути, на
расстоянии S от пути (S со знаком: + — по тому же борту, что ориентир),
то судно не пересечёт её, пока траверзное расстояние до ориентира
не меньше P − S (кромка между путём и ориентиром — «не менее») или
не больше P − S (опасность за путём, с другого борта — «не более»,
|P − S| = P + |S|).

Опасный пеленг. Пеленг с кромки опасности (точка D) на ориентир L,
лежащий впереди по пути на расстоянии A от D. Пока пеленг на ориентир
по одну сторону от этого значения — судно с безопасной стороны линии DL.
Сторона («не более» — НБП или «не менее» — НМП) определяется пробным
пеленгом из точки на линии пути напротив D.

Единицы: курсы и пеленги — градусы, расстояния — мили.
"""

import math
from dataclasses import dataclass

CABLE = 0.1  # миля


@dataclass
class CalculationStep:
    description: str
    formula: str
    substitution: str
    result: str


def _norm(a):
    return a % 360.0


def _bearing(course, along, across):
    """Истинный пеленг направления (along, across) в системе пути."""
    return _norm(course + math.degrees(math.atan2(across, along)))


def parallel_index(
    course: float,
    passing_distance: float,
    side: str,
    danger_offset: float,
    danger_side: str,
    landmark_ahead: float = 0.0,
    radar_range: float = 6.0,
) -> dict:
    """
    course — путь (ПУ), °; passing_distance — траверзное расстояние ориентира P, мили;
    side — борт ориентира ("port"/"starboard"); danger_offset — расстояние от линии
    пути до кромки опасности S, мили; danger_side — борт опасности;
    landmark_ahead — на сколько миль ориентир впереди кромки опасности по пути
    (для опасного пеленга; 0 — опасный пеленг не считать);
    radar_range — шкала дальности РЛС, мили.
    """
    if not passing_distance > 0:
        raise ValueError("err.pi.passing_positive")
    if danger_offset < 0:
        raise ValueError("err.pi.danger_negative")
    if side not in ("port", "starboard") or danger_side not in ("port", "starboard"):
        raise ValueError("err.pi.bad_side")
    if not radar_range > 0:
        raise ValueError("err.pi.range_positive")
    if landmark_ahead < 0:
        raise ValueError("err.pi.ahead_negative")

    sgn = 1.0 if side == "starboard" else -1.0
    dsgn = 1.0 if danger_side == "starboard" else -1.0
    same_side = sgn == dsgn
    if same_side and danger_offset >= passing_distance:
        raise ValueError("err.pi.danger_beyond_landmark")

    p = passing_distance
    s_signed = danger_offset if same_side else -danger_offset
    clearing = p - s_signed
    pi_direction = _norm(course + 180.0)

    steps = [
        CalculationStep(
            description="Индексная линия: расстояние от центра развёртки",
            formula="PI = P (траверзное расстояние ориентира)",
            substitution=f"P = {p:.2f} мили",
            result=f"PI = {p:.2f} мили = {p / CABLE:.1f} кбт, по {'правому' if sgn > 0 else 'левому'} борту",
        ),
        CalculationStep(
            description="Направление индексной линии (движение эхо-сигнала)",
            formula="ПУ + 180°",
            substitution=f"{course:.1f}° + 180°",
            result=f"{pi_direction:.1f}°",
        ),
        CalculationStep(
            description="Опасная (ограждающая) дистанция до ориентира",
            formula="Dоп = P − S (S со знаком: + по борту ориентира)",
            substitution=f"Dоп = {p:.2f} − ({s_signed:+.2f})",
            result=f"Dоп = {clearing:.2f} мили, траверзное расстояние {'не менее' if same_side else 'не более'}",
        ),
    ]

    result = {
        "pi_distance_nm": p,
        "pi_direction": pi_direction,
        "side": side,
        "clearing_range_nm": clearing,
        "clearing_type": "min" if same_side else "max",
        "cross_track_limit_nm": danger_offset,
        "fits_scale": p < radar_range and clearing < radar_range,
        "radar_range_nm": radar_range,
        "danger_bearing": None,
        "danger_bearing_type": None,
        "steps": steps,
    }

    if not result["fits_scale"]:
        steps.append(CalculationStep(
            description="Проверка шкалы РЛС",
            formula="PI и Dоп меньше шкалы",
            substitution=f"шкала {radar_range:.1f} мили",
            result="линии не помещаются — переключите шкалу",
        ))

    if landmark_ahead > 0:
        # D — точка кромки опасности (0, ys), L — ориентир (A, yl)
        yl = sgn * p
        ys = dsgn * danger_offset
        brg = _bearing(course, landmark_ahead, yl - ys)
        # пробный пеленг из безопасной точки на линии пути (0, 0)
        safe = _bearing(course, landmark_ahead, yl)
        diff = (safe - brg + 540.0) % 360.0 - 180.0
        btype = "max" if diff < 0 else "min"
        result["danger_bearing"] = brg
        result["danger_bearing_type"] = btype
        steps.append(CalculationStep(
            description="Опасный пеленг: с кромки опасности на ориентир",
            formula="Пелоп = ПУ + arctg(Δy / A)",
            substitution=f"Пелоп = {course:.1f}° + arctg({yl - ys:+.2f} / {landmark_ahead:.2f})",
            result=f"Пелоп = {brg:.1f}°",
        ))
        steps.append(CalculationStep(
            description="Сторона опасного пеленга (проверка из точки на линии пути)",
            formula="пеленг с линии пути сравнивается с опасным",
            substitution=f"с линии пути {safe:.1f}°, опасный {brg:.1f}°",
            result=f"{'НБП' if btype == 'max' else 'НМП'} {brg:.1f}° — "
                   f"пеленг на ориентир {'не более' if btype == 'max' else 'не менее'} {brg:.1f}°",
        ))
    return result
