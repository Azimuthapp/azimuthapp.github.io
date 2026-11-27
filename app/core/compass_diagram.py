"""Teaching conversions for the courses and bearings diagram.

See A. E. Seleznev, Основы навигации, figs. 6.6–6.7, and the signed compass
corrections in core.compass. All inputs and results are in degrees.
"""
import math

from core.compass import _normalize, total_correction
from core.navigation_aids import deviation_for_heading


def solve_diagram(reference: str, heading: float, bearing: float,
                  variation: float, deviation: float, deviation_table=None) -> dict:
    """Convert heading/bearing from one north. Corrections are east-positive."""
    if reference not in ("true", "magnetic", "compass"):
        raise ValueError("diagram.invalid")
    if not all(math.isfinite(value) for value in (heading, bearing, variation, deviation)):
        raise ValueError("diagram.invalid")
    if not 0 <= heading <= 360 or not 0 <= bearing <= 360:
        raise ValueError("diagram.invalid")
    if not -180 <= variation <= 180 or not -180 <= deviation <= 180:
        raise ValueError("diagram.invalid")

    applied = None
    if deviation_table is not None:
        applied = deviation_for_heading(reference, heading, variation, deviation_table)
        deviation = applied["deviation"]
    correction = total_correction(deviation, variation).value
    north = {"true": 0, "magnetic": variation, "compass": correction}
    true_heading = _normalize(heading + north[reference])
    true_bearing = _normalize(bearing + north[reference])

    def from_true(angle: float) -> dict:
        return {name: _normalize(angle - shift) for name, shift in north.items()}

    return {
        "heading": from_true(true_heading),
        "bearing": from_true(true_bearing),
        "reciprocal": from_true(true_bearing + 180),
        "relative": _normalize(true_bearing - true_heading),
        "variation": variation,
        "deviation": deviation,
        "correction": correction,
        "applied": applied,
    }
