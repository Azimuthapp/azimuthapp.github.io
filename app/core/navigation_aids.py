"""Compass deviation (degrees), direction corrections, and range (metres/NM)."""

import math

from core.compass import _normalize, total_correction


# Traditional 32-point compass rose, separate from the deviation card grid.
COMPASS_POINTS = (
    "N", "NbE", "NNE", "NEbN", "NE", "NEbE", "ENE", "EbN",
    "E", "EbS", "ESE", "SEbE", "SE", "SEbS", "SSE", "SbE",
    "S", "SbW", "SSW", "SWbS", "SW", "SWbW", "WSW", "WbS",
    "W", "WbN", "WNW", "NWbW", "NW", "NWbN", "NNW", "NbW",
)
STEP = 15
TABLE_SIZE = 360 // STEP
TOLERANCE = 1e-9


def compass_points() -> list:
    """Return the traditional 32 compass points with their exact azimuths."""
    return [{"name": name, "degrees": i * 11.25} for i, name in enumerate(COMPASS_POINTS)]


def _angle(value: float) -> float:
    if not math.isfinite(value) or not 0 <= value <= 360:
        raise ValueError("err.navigation.angle")
    return _normalize(value)


def _correction(value: float) -> None:
    if not math.isfinite(value) or not -180 <= value <= 180:
        raise ValueError("err.navigation.correction")


def _table(values: list) -> list:
    if len(values) != TABLE_SIZE:
        raise ValueError("err.navigation.table_value")
    for value in values:
        if value is not None:
            _correction(value)
    return values


def _deviation_result(course, deviation, left, right, first, second):
    return {
        "course": _normalize(course), "deviation": deviation, "left_course": left,
        "right_course": right, "left_deviation": first, "right_deviation": second,
    }


def course_deviation(compass_course: float, values: list) -> dict:
    """Look up δ by compass heading, interpolating between adjacent known rows."""
    course = _angle(compass_course)
    values = _table(values)
    index = int(course // STEP)
    left = index * STEP
    first, second = values[index], values[(index + 1) % len(values)]
    # Use the measured value on a tabulated heading, even if its neighbours are blank.
    if course == left and first is not None:
        return _deviation_result(course, first, left, left, first, first)
    if first is None or second is None:
        raise ValueError("err.navigation.table_gap")
    # Bowditch, Pub. 9, Vol. 1, Compass Correction and Deviation Table.
    fraction = (course - left) / STEP
    deviation = first + fraction * (second - first)
    return _deviation_result(course, deviation, left, left + STEP, first, second)


def course_deviation_from_magnetic(magnetic_course: float, values: list) -> dict:
    """Invert M = C + δ(C) on the full circular, piecewise-linear table."""
    magnetic = _angle(magnetic_course)
    values = _table(values)
    if any(value is None for value in values):
        raise ValueError("err.navigation.table_incomplete")
    # Bowditch, Pub. 9, Vol. 1, Correcting and Uncorrecting the Compass.
    # Each segment maps [C0,C1] to [C0+δ0,C1+δ1]. Locate the unique
    # intersection modulo 360, then interpolate in that segment.
    solutions = []
    for index, first in enumerate(values):
        left = index * STEP
        second = values[(index + 1) % len(values)]
        start, end = left + first, left + STEP + second
        for target in (magnetic - 360, magnetic, magnetic + 360):
            if not min(start, end) - TOLERANCE <= target <= max(start, end) + TOLERANCE:
                continue
            if math.isclose(start, end, rel_tol=0, abs_tol=TOLERANCE):
                raise ValueError("err.navigation.table_ambiguous")
            fraction = (target - start) / (end - start)
            course = _normalize(left + STEP * min(1.0, max(0.0, fraction)))
            if not any(abs(_normalize(course - known + 180) - 180) < TOLERANCE for known in solutions):
                solutions.append(course)
    if len(solutions) != 1:
        raise ValueError("err.navigation.table_ambiguous")
    return course_deviation(solutions[0], values)


def deviation_for_heading(reference: str, heading: float, variation: float, values: list) -> dict:
    """Resolve the deviation at the vessel's heading, never at the bearing."""
    heading = _angle(heading)
    _correction(variation)
    if reference == "compass":
        return course_deviation(heading, values)
    if reference not in ("true", "magnetic"):
        raise ValueError("err.navigation.reference")
    magnetic = _normalize(heading - variation) if reference == "true" else heading
    return course_deviation_from_magnetic(magnetic, values)


def convert_rhumb(reference: str, angle: float, variation: float, deviation: float,
                  kind: str, values=None, compass_course=None) -> dict:
    """Convert a heading or bearing between C, M and T; angles in degrees."""
    angle = _angle(angle)
    _correction(variation)
    if reference not in ("compass", "magnetic", "true") or kind not in ("heading", "bearing"):
        raise ValueError("err.navigation.reference")
    applied = None
    if values is not None:
        if kind == "heading":
            applied = deviation_for_heading(reference, angle, variation, values)
        else:
            if compass_course is None:
                raise ValueError("err.navigation.bearing_course")
            applied = course_deviation(compass_course, values)
        deviation = applied["deviation"]
    _correction(deviation)

    # Bowditch, Pub. 9, Vol. 1, Correcting and Uncorrecting the Compass.
    total = total_correction(deviation, variation).value
    shifts = {"compass": total, "magnetic": variation, "true": 0}
    angles = {key: _normalize(angle + shifts[reference] - shift) for key, shift in shifts.items()}
    # A named point is 1/32 of a full turn; non-exact matches are marked in the UI.
    points = {}
    for key, value in angles.items():
        index = int(value / 11.25 + 0.5) % len(COMPASS_POINTS)
        points[key] = {
            "name": COMPASS_POINTS[index],
            "exact": abs(_normalize(value - index * 11.25 + 180) - 180) < TOLERANCE,
        }
    return {"angles": angles, "points": points, "deviation": deviation, "correction": total, "applied": applied}


def geographic_range(eye_height_m: float, object_height_m: float | None = None) -> dict:
    """Visible horizon and geographic range in nautical miles for heights in metres."""
    heights = [eye_height_m] if object_height_m is None else [eye_height_m, object_height_m]
    if any(not math.isfinite(h) or h < 0 for h in heights):
        raise ValueError("err.navigation.height")
    # Навигация и лоция, раздел о видимом горизонте, 2.08 sqrt(h) in metres.
    # Compare Bowditch, Pub. 9, Vol. 2, Table 13 (1.17 sqrt(h) in feet).
    horizon = 2.08 * math.sqrt(eye_height_m)
    object_horizon = None if object_height_m is None else 2.08 * math.sqrt(object_height_m)
    return {
        "horizon": horizon,
        "object_horizon": object_horizon,
        "range": None if object_horizon is None else horizon + object_horizon,
    }
