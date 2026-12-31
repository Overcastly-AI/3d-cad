"""Unions of axis-aligned rectangles as one closed outline (plain 2D, no kernel)."""

from geometry.sheet_metal.unfold_errors import UnfoldStarError

Vec2 = tuple[float, float]  #: A developed 2D point (mm).
#: A developed axis-aligned rectangle: (min_x, min_y, max_x, max_y).
Rect = tuple[float, float, float, float]
#: Endpoint-coincidence tolerance for the closed-loop outline guard (mm). The
#: outline endpoints are exact frame coordinates (shifted by a common offset), so
#: matching residuals are ulp-scale; this bound is far tighter than the kernel
#: linear tolerance yet loose enough to absorb FP addition noise.
LOOP_TOL_MM = 1e-6
#: Positive-area intersection floor for the self-overlap gate (mm). Two developed
#: flange regions overlapping by more than this in BOTH axes is a self-overlap
#: (touching edges — zero area — never count); tighter than the kernel linear tol.
_OVERLAP_TOL_MM = 1e-6


def rects_overlap(a: Rect, b: Rect) -> bool:
    """True if two developed rectangles intersect with POSITIVE area (touching edges
    — zero area — never count) — the self-overlap predicate (§7)."""
    ix = min(a[2], b[2]) - max(a[0], b[0])
    iy = min(a[3], b[3]) - max(a[1], b[1])
    return ix > _OVERLAP_TOL_MM and iy > _OVERLAP_TOL_MM


def cluster(values: list[float]) -> dict[float, float]:
    """Snap near-coincident coordinates (independently-computed flange vs. BA-strip
    interfaces coincide only to FP scale) to a shared representative, so the union
    grid has no spurious slivers. Real distinct coordinates (BA vs. leg lengths) are
    far apart (≫ tol); this only collapses the ≈1e-13 interface jitter."""
    out: dict[float, float] = {}
    reps: list[float] = []
    for v in sorted(values):
        if reps and v - reps[-1] <= LOOP_TOL_MM:
            out[v] = reps[-1]
        else:
            reps.append(v)
            out[v] = v
    return out


def snap_rects(rects: list[Rect]) -> list[Rect]:
    """Snap every rectangle's coordinates onto a shared clustered grid (per axis)."""
    xm = cluster([r[i] for r in rects for i in (0, 2)])
    ym = cluster([r[i] for r in rects for i in (1, 3)])
    return [(xm[r[0]], ym[r[1]], xm[r[2]], ym[r[3]]) for r in rects]


def rectilinear_union_loop(rects: list[Rect]) -> list[Vec2]:
    """The boundary of a union of axis-aligned rectangles as ONE closed CCW vertex
    loop (collinear runs merged). Raises ``UnfoldStarError`` if the boundary is not a
    single simple loop — a gap / hole / non-manifold junction (a partial-width flange
    would leave one), the depth-≥2 analogue of `_body_outline_is_closed_loop`."""
    xs = sorted({c for r in rects for c in (r[0], r[2])})
    ys = sorted({c for r in rects for c in (r[1], r[3])})

    def covered(cx: float, cy: float) -> bool:
        return any(r[0] <= cx <= r[2] and r[1] <= cy <= r[3] for r in rects)

    inside: set[tuple[int, int]] = set()
    for i in range(len(xs) - 1):
        cx = (xs[i] + xs[i + 1]) / 2.0
        for j in range(len(ys) - 1):
            cy = (ys[j] + ys[j + 1]) / 2.0
            if covered(cx, cy):
                inside.add((i, j))

    # Directed boundary segments, oriented CCW (interior on the left) so head→tail
    # chaining is unambiguous. A cell side is boundary iff the neighbour across it is
    # outside the union.
    adj: dict[Vec2, Vec2] = {}
    for i, j in inside:
        x0, x1, y0, y1 = xs[i], xs[i + 1], ys[j], ys[j + 1]
        edges: list[tuple[Vec2, Vec2]] = []
        if (i, j - 1) not in inside:
            edges.append(((x0, y0), (x1, y0)))  # bottom, +x
        if (i, j + 1) not in inside:
            edges.append(((x1, y1), (x0, y1)))  # top, -x
        if (i - 1, j) not in inside:
            edges.append(((x0, y1), (x0, y0)))  # left, -y
        if (i + 1, j) not in inside:
            edges.append(((x1, y0), (x1, y1)))  # right, +y
        for s, e in edges:
            if s in adj:
                raise UnfoldStarError(
                    "The flat pattern cannot be made: two flanges only touch at a "
                    "corner when laid flat. Change the width or offset of one of "
                    "them."
                )
            adj[s] = e

    if not adj:
        raise UnfoldStarError(
            "The flat pattern has no outline. Check that the "
            "base flange has a closed profile."
        )

    start = min(adj)
    loop: list[Vec2] = [start]
    cur = adj[start]
    while cur != start:
        loop.append(cur)
        nxt = adj.get(cur)
        if nxt is None:
            raise UnfoldStarError(
                "The flat pattern cannot be made: its outline "
                "has a gap. Change the width or offset of the "
                "flanges so that they meet the base."
            )
        cur = nxt
    if len(loop) != len(adj):
        raise UnfoldStarError(
            "The flat pattern cannot be made: laid flat, the flanges leave more "
            "than one outline. Change the width or offset of the flanges."
        )
    return _merge_collinear(loop)


def _merge_collinear(loop: list[Vec2]) -> list[Vec2]:
    """Drop vertices interior to a straight run (the union grid emits unit edges)."""
    n = len(loop)
    out: list[Vec2] = []
    for k in range(n):
        a = loop[(k - 1) % n]
        b = loop[k]
        c = loop[(k + 1) % n]
        cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(cross) > LOOP_TOL_MM:
            out.append(b)
    return out
