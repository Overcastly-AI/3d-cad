"""A dimension's own lines, broken where its value sits.

The value used to sit on a paper patch, which also blanked whatever part outline ran
under it. Drafting practice is the other way round: the dimension line breaks for the
figure and the object line never does. The break is a dash pattern, so a line keeps its
true ends. The sheet on screen does the same (``apps/web/src/drawing/textBreak.ts``).
"""

# pyright: reportPrivateUsage=false

import math

from loft_wire.drawings import ComposedDimLine, ComposedDimText

from geometry.drawings.dim_label import text_half_extent

_EPS = 1e-9


def value_box(text: ComposedDimText) -> tuple[float, float]:
    """The box (mm) a value needs, along and across its own text direction.

    Half a millimetre clear above and below: a value seated over its dimension line
    (0.6 mm off it) leaves that line whole. Stacked text (a tolerance's deviations)
    is as large as its outermost pieces."""
    half = text_half_extent(text.value, text.runs)
    return 2 * half.x, 2 * half.y - 0.4


def value_break(
    line: ComposedDimLine, text: ComposedDimText
) -> tuple[float, float, float, float] | None:
    """The dash pattern (mm) leaving the value's box clear of *line*, else ``None``."""
    w, h = value_box(text)
    cos, sin = (
        math.cos(math.radians(text.angle)),
        math.sin(math.radians(text.angle)),
    )

    def local(x: float, y: float) -> tuple[float, float]:
        dx, dy = x - text.x, y - text.y
        return dx * cos + dy * sin, -dx * sin + dy * cos

    a, b = local(line.x1, line.y1), local(line.x2, line.y2)
    t0, t1 = 0.0, 1.0
    for start, end, half in ((a[0], b[0], w / 2), (a[1], b[1], h / 2)):
        d = end - start
        if abs(d) < _EPS:
            if abs(start) >= half:
                return None
            continue
        lo, hi = (-half - start) / d, (half - start) / d
        t0, t1 = max(t0, min(lo, hi)), min(t1, max(lo, hi))
    if t1 - t0 < 1e-6:
        return None
    length = math.hypot(line.x2 - line.x1, line.y2 - line.y1)
    return t0 * length, (t1 - t0) * length, (1 - t1) * length, length
