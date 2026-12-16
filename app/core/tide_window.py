"""
Окно прохода по приливу (бар, мелководье, причал с малой глубиной).

1) Требуемая высота прилива (над нулём глубин карты):
       hтреб = d + squat + запас − Hкарты
   d — осадка (наибольшая), squat — просадка на ходу (см. калькулятор
   Squat), запас — требуемый запас под килем (по СУБ компании / правилам
   порта), Hкарты — глубина на карте над нулём глубин.

2) Высота прилива между малой и полной водой — косинусоидальная
   аппроксимация (UKHO «Admiralty Tide Tables», метод для портов с
   правильным полусуточным приливом; Bowditch, гл. «Tides and Tidal
   Currents», table 3 «Height of tide at any time»):
       h(t) = h₁ + (h₂ − h₁) · (1 − cos(π · (t − t₁)/(t₂ − t₁))) / 2,
   между соседними событиями (t₁, h₁) и (t₂, h₂) — малой и полной водой.

3) Окна: интервалы, где h(t) ≥ hтреб. На каждом участке между событиями
   граница находится точно из той же формулы:
       t = t₁ + (t₂ − t₁) · arccos(1 − 2·(hтреб − h₁)/(h₂ − h₁)) / π.

Для портов с неправильным приливом, мелководными искажениями или сильным
влиянием погоды (нагон/сгон) формула неточна — пользуйтесь кривыми
прилива порта из таблиц и учитывайте метеорологические поправки.

Единицы: высоты и глубины — метры, время — минуты от начала первых суток
(интерфейс переводит в чч:мм).
"""

import math
from dataclasses import dataclass


@dataclass
class CalculationStep:
    description: str
    formula: str
    substitution: str
    result: str


def _hm(minutes: float) -> str:
    m = int(round(minutes))
    day, rem = divmod(m, 1440)
    s = f"{rem // 60:02d}:{rem % 60:02d}"
    return s + (f" (+{day} сут)" if day else "")


def tide_height(t, t1, h1, t2, h2):
    """Высота прилива в момент t по косинусоиде между событиями."""
    x = (t - t1) / (t2 - t1)
    return h1 + (h2 - h1) * (1 - math.cos(math.pi * x)) / 2.0


def _crossing(t1, h1, t2, h2, h):
    """Момент на участке [t1, t2], когда h(t) = h (если есть)."""
    lo, hi = min(h1, h2), max(h1, h2)
    if not lo <= h <= hi or h1 == h2:
        return None
    arg = 1 - 2 * (h - h1) / (h2 - h1)
    arg = max(-1.0, min(1.0, arg))
    return t1 + (t2 - t1) * math.acos(arg) / math.pi


def tide_window(
    chart_depth: float,
    draft: float,
    squat: float,
    required_ukc: float,
    events: list,
) -> dict:
    """
    events — список событий [(время_мин, высота_м), ...] по порядку времени,
    чередование малой и полной воды (не менее двух).
    """
    if draft <= 0:
        raise ValueError("err.tide_window.draft_positive")
    if squat < 0 or required_ukc < 0:
        raise ValueError("err.tide_window.negative_allowance")
    if len(events) < 2:
        raise ValueError("err.tide_window.two_events")
    ev = [(float(t), float(h)) for t, h in events]
    for (ta, ha), (tb, hb) in zip(ev, ev[1:]):
        if tb <= ta:
            raise ValueError("err.tide_window.time_order")
        if ha == hb:
            raise ValueError("err.tide_window.equal_heights")
    for (ta, ha), (tb, hb), (tc, hc) in zip(ev, ev[1:], ev[2:]):
        if (hb - ha) * (hc - hb) >= 0:
            raise ValueError("err.tide_window.not_alternating")

    need = draft + squat + required_ukc - chart_depth
    steps = [CalculationStep(
        description="Требуемая высота прилива",
        formula="hтреб = d + squat + запас − Hкарты",
        substitution=f"hтреб = {draft:.2f} + {squat:.2f} + {required_ukc:.2f} − {chart_depth:.2f}",
        result=f"hтреб = {need:.2f} м",
    )]

    # Интервалы, где h(t) ≥ need
    windows = []
    start = ev[0][0] if ev[0][1] >= need else None
    for (t1, h1), (t2, h2) in zip(ev, ev[1:]):
        tc = _crossing(t1, h1, t2, h2, need)
        if tc is not None and not (tc == t1 and start is not None):
            if h2 > h1:          # прилив растёт — окно открывается
                if start is None:
                    start = tc
            else:                # падает — окно закрывается
                if start is not None and tc > start:
                    windows.append((start, tc))
                start = None
    if start is not None:
        windows.append((start, ev[-1][0]))

    steps.append(CalculationStep(
        description="Высота прилива между малой и полной водой",
        formula="h(t) = h₁ + (h₂ − h₁)·(1 − cos(π·(t − t₁)/(t₂ − t₁)))/2",
        substitution="; ".join(f"{_hm(t)} {h:.2f} м" for t, h in ev),
        result="кривая построена по " + str(len(ev)) + " событиям",
    ))
    if windows:
        for a, b in windows:
            steps.append(CalculationStep(
                description="Окно прохода",
                formula="t = t₁ + (t₂ − t₁)·arccos(1 − 2·(hтреб − h₁)/(h₂ − h₁))/π",
                substitution=f"hтреб = {need:.2f} м",
                result=f"с {_hm(a)} до {_hm(b)} ({(b - a) / 60:.1f} ч)",
            ))
    else:
        top = max(h for _, h in ev)
        steps.append(CalculationStep(
            description="Окно прохода",
            formula="h(t) ≥ hтреб",
            substitution=f"наибольшая высота прилива {top:.2f} м < {need:.2f} м",
            result="окна нет — прохода с заданным запасом не будет",
        ))

    curve = []
    t0, tn = ev[0][0], ev[-1][0]
    n = 120
    k = 0
    for i in range(n + 1):
        t = t0 + (tn - t0) * i / n
        while k < len(ev) - 2 and t > ev[k + 1][0]:
            k += 1
        (t1, h1), (t2, h2) = ev[k], ev[k + 1]
        curve.append([t, tide_height(t, t1, h1, t2, h2)])

    return {
        "required_height": need,
        "always_open": need <= min(h for _, h in ev),
        "windows": [{"start_min": a, "end_min": b, "duration_min": b - a} for a, b in windows],
        "curve": curve,
        "steps": steps,
    }
