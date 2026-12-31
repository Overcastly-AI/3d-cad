/**
 * Loft icon set — hand-drawn, single-grid, inline SVG. NO external asset
 * requests (the prod CSP forbids them) and NO icon dependency: every glyph is
 * a React component that renders inline paths.
 *
 * House style is "scribed", not "sketched": a 24-unit grid, 1.6 stroke,
 * SQUARE caps and MITER joins, `currentColor` throughout. Square-cap/miter is
 * the deliberate anti-default choice — the ubiquitous Feather/Lucide look is
 * round-cap, and it would read as generic here; scribed strokes tie the icons
 * to the "scribe line" language of the token system and the title-block
 * signature. Because the ink is `currentColor`, the active (brass) state flows
 * straight from the button's text color — one palette, no per-icon color.
 *
 * The set is deliberately CAD-specific: the constraint and feature glyphs are
 * drawn from engineering-drawing notation (dimension lines, the fixed/ground
 * support, the bullseye for concentric), not repurposed office icons.
 */
import type { SVGProps } from "react";

export interface IconProps extends SVGProps<SVGSVGElement> {
  /** Square edge length in px (default 16 — the dense toolbar target). */
  size?: number;
}

/** Shared frame: fixed grid, scribed stroke, no fill. */
function Icon({ size = 16, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** A small defining node (endpoint / center) — the scribe's punch mark. */
function Node({ cx, cy }: { cx: number; cy: number }) {
  return <circle cx={cx} cy={cy} r={1.4} fill="currentColor" stroke="none" />;
}

// --- Sketch tools -----------------------------------------------------------

export const LineIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 19 L19 5" />
    <Node cx={5} cy={19} />
    <Node cx={19} cy={5} />
  </Icon>
);

export const RectIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={5} y={7} width={14} height={10} />
  </Icon>
);

/** Centre rectangle: the diagonals that keep it centred, and the centre. */
export const CenterRectIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={5} y={7} width={14} height={10} />
    <path d="M7.5 9 L16.5 15 M16.5 9 L7.5 15" strokeWidth={1} />
    <Node cx={12} cy={12} />
  </Icon>
);

/** Flat pattern — a cut blank with a dashed fold line down the middle (the
 * sheet-metal unfold: the shop's flat cut, scored where it bends). */
export const FlatPatternIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={4} y={7} width={16} height={10} />
    <path d="M12 6 L12 18" strokeDasharray="2.4 1.6" />
  </Icon>
);

/** Section view — a cut face filled with the ANSI 45° crosshatch, crossed by the
 * cutting-plane line (the drawing convention: hatch the solid the plane slices). */
export const SectionIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={5} y={7} width={14} height={10} />
    <path d="M7 17 L17 7 M11 17 L19 9 M5 15 L13 7" strokeWidth={1} />
  </Icon>
);

export const CircleIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={12} cy={12} r={7} />
    <Node cx={12} cy={12} />
  </Icon>
);

export const ArcIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 18 A 13 13 0 0 1 18 5" />
    <Node cx={5} cy={18} />
    <Node cx={18} cy={5} />
  </Icon>
);

/**
 * Spline = a free-form interpolant threaded through its fit points. The scribe
 * flows an S-curve that PASSES THROUGH three punch nodes — the "interpolating,
 * through every point" behaviour the tool has — distinct from the Arc's single
 * two-node sweep. Same node vocabulary as Line/Arc, so it reads as one of the
 * draw tools.
 */
export const SplineIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 18 C 6 9, 9 9, 12 12 S 18 16, 20 6" />
    <Node cx={4} cy={18} />
    <Node cx={12} cy={12} />
    <Node cx={20} cy={6} />
  </Icon>
);

/**
 * Point = one punch node, ringed and quartered by four short register ticks
 * that stop clear of it: a single located position and nothing else, the
 * drafting mark for a station (and a loft apex). Same node as the other draw
 * tools, so it reads as one of them.
 */
export const PointIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={12} cy={12} r={2.6} fill="currentColor" stroke="none" />
    <path d="M12 4 V8 M12 16 V20 M4 12 H8 M16 12 H20" />
  </Icon>
);

// --- Modify sketch (clean-up) -----------------------------------------------

/**
 * Trim = cut at intersection: a scribe line crossed by a second curve, the
 * far segment struck through with the "delete" hatch. The X mark reads as
 * "this piece goes" — the standard cut-at-intersection gesture, in the
 * title-block hatch idiom rather than a generic scissors.
 */
export const TrimIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 15 H20" />
    <path d="M12 5 V19" />
    <path d="M14 12 L18 12 M15 10 L17 14 M17 10 L15 14" />
    <Node cx={4} cy={15} />
  </Icon>
);

/**
 * Extend = grow to meet: a short scribe with an arrow reaching its support
 * line up to a barrier wall (the vertical stop it lands on). The arrow into
 * the wall says "lengthen until it meets", the mirror of trim.
 */
export const ExtendIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 12 H15" />
    <path d="M15 12 L11.5 9 M15 12 L11.5 15" />
    <path d="M19 5 V19" />
    <Node cx={4} cy={12} />
  </Icon>
);

/**
 * Offset = a parallel copy at a set distance: the source scribe and its
 * companion line, bridged by a dimension line with arrowheads at both ends —
 * the gap the user sets. The dimension-line bridge (not a generic "duplicate"
 * arrow) reads as "parallel curve at this distance", the rib/web/wall gesture.
 */
export const OffsetIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 7 H20" />
    <path d="M4 17 H20" />
    <path d="M9 7 V17" />
    <path d="M7 9 L9 7 L11 9" />
    <path d="M7 15 L9 17 L11 15" />
    <Node cx={4} cy={7} />
  </Icon>
);

/**
 * Mirror = reflect across a centerline: a dashed axis with an L-bend scribe on
 * the left and its mirror image on the right — one shape flipped about the
 * line. The dashed axis (the construction centerline this pairs with) plus a
 * true reflected copy reads as "add the symmetric half", distinct from the
 * Symmetric CONSTRAINT glyph (arrows tying two points), because Mirror creates
 * geometry rather than relating existing points.
 */
export const MirrorIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3 V21" strokeDasharray="2.4 2" />
    <path d="M8 6 V14 H4" />
    <path d="M16 6 V14 H20" />
    <Node cx={4} cy={14} />
    <Node cx={20} cy={14} />
  </Icon>
);

/**
 * Project = bring a body edge into the sketch (Fusion's Project, SolidWorks'
 * Convert Entities): a slanted body edge above, dashed projectors falling
 * straight down, and the scribed line it lands as on the sketch plane. The
 * projectors are what separate it from Offset (a parallel copy beside).
 */
export const ProjectIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 8 L17 4" />
    <path d="M5 10 V16" strokeDasharray="2 2" />
    <path d="M17 6 V16" strokeDasharray="2 2" />
    <path d="M3 19 H21" />
    <Node cx={5} cy={19} />
    <Node cx={17} cy={19} />
  </Icon>
);

/** Hazard — a triangle with a bar and dot: something here needs a look. */
export const HazardIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3 L22 20 H2 Z" />
    <path d="M12 9 V14" />
    <circle cx={12} cy={17} r={1.2} fill="currentColor" stroke="none" />
  </Icon>
);

// --- Geometric constraints --------------------------------------------------

export const HorizontalIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 12 H19" />
    <Node cx={5} cy={12} />
    <Node cx={19} cy={12} />
  </Icon>
);

export const VerticalIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 5 V19" />
    <Node cx={12} cy={5} />
    <Node cx={12} cy={19} />
  </Icon>
);

export const ParallelIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 19 L13 5" />
    <path d="M13 19 L18 5" />
  </Icon>
);

export const PerpendicularIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 4 V17 H20" />
    <path d="M7 13 H11 V17" />
  </Icon>
);

export const TangentIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={9} cy={14} r={5} />
    <path d="M3 7 L21 7" />
  </Icon>
);

/**
 * Collinear = two SEPARATE segments sharing one infinite line. The gap is the
 * whole glyph: without it this is a plain rule, and the constraint's meaning is
 * precisely that two distinct edges lie on the same straight.
 */
export const CollinearIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 12 H10" />
    <path d="M14 12 H21" />
    <Node cx={3} cy={12} />
    <Node cx={10} cy={12} />
    <Node cx={14} cy={12} />
    <Node cx={21} cy={12} />
  </Icon>
);

// --- Dimensional constraints ------------------------------------------------

export const DistanceIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 7 V17" />
    <path d="M19 7 V17" />
    <path d="M5 12 H19" />
    <path d="M5 12 L8 10 M5 12 L8 14" />
    <path d="M19 12 L16 10 M19 12 L16 14" />
  </Icon>
);

export const AngleIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 18 H19" />
    <path d="M5 18 L18 7" />
    <path d="M5 18 A8 8 0 0 1 10.5 11" />
  </Icon>
);

export const RadiusIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={12} cy={12} r={7} />
    <path d="M12 12 L18.5 8" />
    <path d="M18.5 8 L15.7 8 M18.5 8 L17.4 10.6" />
    <Node cx={12} cy={12} />
  </Icon>
);

/**
 * Diameter = the drafting diameter dimension: the arrow runs THROUGH the
 * centre, wall to wall. Held apart from {@link RadiusIcon}, whose single arrow
 * stops at the centre — that contrast is the only reliable way to tell the two
 * verbs apart at 16 px, and they now sit next to each other in one menu.
 */
export const DiameterIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={12} cy={12} r={7} />
    <path d="M5 12 H19" />
    <path d="M5 12 L8 10 M5 12 L8 14" />
    <path d="M19 12 L16 10 M19 12 L16 14" />
  </Icon>
);

export const EqualIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 9 H18" />
    <path d="M6 15 H18" />
  </Icon>
);

// --- Relational constraints -------------------------------------------------

export const CoincidentIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={9.5} cy={12} r={4.5} />
    <circle cx={14.5} cy={12} r={4.5} />
  </Icon>
);

export const ConcentricIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={12} cy={12} r={7.5} />
    <circle cx={12} cy={12} r={3.5} />
    <Node cx={12} cy={12} />
  </Icon>
);

export const SymmetricIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3 V21" strokeDasharray="2.4 2" />
    <path d="M5 8 L9 12 L5 16" />
    <path d="M19 8 L15 12 L19 16" />
  </Icon>
);

/**
 * Midpoint = a point pinned halfway along a line, drawn as the drafting
 * equal-halves notation: one rule, a node at its centre, and the single tick on
 * each half that says the two spans are the same. The ticks are the meaning —
 * a node on a line without them is merely "on it" (coincident).
 */
export const MidpointIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 12 H20" />
    <path d="M8 9.5 V14.5" />
    <path d="M16 9.5 V14.5" />
    <Node cx={12} cy={12} />
  </Icon>
);

/** Fixed = the statics "ground/fixed support" — a datum the geometry pins to. */
export const FixedIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 4 V12" />
    <path d="M5 12 H19" />
    <path d="M6 15 L9 12 M10 15 L13 12 M14 15 L17 12" />
    <Node cx={12} cy={4} />
  </Icon>
);

// --- Construction toggle ----------------------------------------------------

export const ConstructionIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 18 L20 6" strokeDasharray="2.6 2.2" />
    <Node cx={4} cy={18} />
    <Node cx={20} cy={6} />
  </Icon>
);

// --- Features ---------------------------------------------------------------

/** Sketch = a scribe on a datum plane (the parallelogram is the sheet). */
export const SketchIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 9 L14 9 L20 15 L10 15 Z" />
    <path d="M8 12.6 L16 11.4" />
    <Node cx={8} cy={12.6} />
  </Icon>
);

/** Extrude = a profile face pushed along its normal into a solid. */
export const ExtrudeIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={5} y={11} width={9} height={9} />
    <path d="M5 11 L9 7 H18 L14 11" />
    <path d="M14 11 L18 7 V16 L14 20" />
    <path d="M17 5 V2 M17 2 L15.6 3.4 M17 2 L18.4 3.4" />
  </Icon>
);

/** Revolve = a profile swept about an axis (dashed) with a turn arrow. */
export const RevolveIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 3 V21" strokeDasharray="2.4 2" />
    <rect x={9} y={9} width={5} height={6} />
    <path d="M9 9 A 9 6 0 0 1 20 8" />
    <path d="M20 8 L17.6 7.2 M20 8 L19.4 10.3" />
  </Icon>
);

/**
 * Sweep = a closed profile section carried along an open path. A small square
 * (the profile) sits at the tail of a curved trajectory that arcs up-and-away
 * with an arrowhead — the section follows the path. Its square section ties it
 * to the same title-block vocabulary the extrude/revolve glyphs speak.
 */
export const SweepIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={3} y={13} width={6} height={6} />
    <path d="M6 16 C 6 8 14 6 20 6" />
    <path d="M20 6 L17.4 4.9 M20 6 L18.3 8.5" />
  </Icon>
);

/**
 * Rib = the gusset in a bracket's corner: a wall and a base in section, and the
 * drawn slope between them, hatched as the thin web it becomes.
 */
export const RibIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 3 H8 V16 H21 V20 H4 Z" />
    <path d="M8 5 L19 16" />
    <path d="M8 10.5 L13.5 16" strokeDasharray="2.4 2" />
  </Icon>
);

/**
 * Loft = a solid skinned THROUGH stacked cross-sections. Two parallel section
 * ellipses (a wide base, a narrower top) joined by ruling lines into a frustum
 * silhouette, with a punch-mark node on each section — the "blend spine"
 * signature the loft editor extends. Its parallel-section vocabulary ties it to
 * the extrude face and the datum quad; the ruling lines say "skinned in order".
 */
export const LoftIcon = (p: IconProps) => (
  <Icon {...p}>
    <ellipse cx={12} cy={18} rx={7} ry={2.2} />
    <ellipse cx={12} cy={6} rx={4} ry={1.4} />
    <path d="M5 18 L8 6 M19 18 L16 6" />
    <Node cx={12} cy={18} />
    <Node cx={12} cy={6} />
  </Icon>
);

/**
 * Datum = a construction plane parallel to a base datum, held off it by an
 * offset. A dashed base quad (the origin datum) with a solid parallel quad
 * above it and a short offset tick between — the "sketch on a plane at a
 * height" glyph, in the same parallelogram vocabulary the extrude face speaks.
 */
export const DatumIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 17 L9 13 H21 L15 17 Z" strokeDasharray="2.4 2" />
    <path d="M3 9 L9 5 H21 L15 9 Z" />
    <path d="M12 15 V7" strokeDasharray="1.5 1.5" />
  </Icon>
);

// --- Selection filter -------------------------------------------------------
//
// One cube in the same parallelogram vocabulary, with the thing the filter
// lets through drawn solid and the rest dashed: a face, an edge, a corner.

const CUBE_FRONT = "M4 9 H15 V20 H4 Z";
const CUBE_BACK = "M4 9 L9 4 H20 L15 9 M20 4 V15 L15 20";

/** Faces filter: the front face drawn solid and washed. */
export const FilterFacesIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d={CUBE_BACK} strokeDasharray="2 2" />
    <path d={CUBE_FRONT} fill="currentColor" fillOpacity={0.3} />
  </Icon>
);

/** Edges filter: one edge solid and heavy, the rest of the cube dashed. */
export const FilterEdgesIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d={`${CUBE_BACK} ${CUBE_FRONT}`} strokeDasharray="2 2" />
    <path d="M4 9 L9 4 H20" strokeWidth={2.4} />
  </Icon>
);

/** Vertices filter: the dashed cube with one corner punched. */
export const FilterVerticesIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d={`${CUBE_BACK} ${CUBE_FRONT}`} strokeDasharray="2 2" />
    <circle cx={15} cy={9} r={2.4} fill="currentColor" stroke="none" />
  </Icon>
);

/** Bodies filter: the whole cube solid. */
export const FilterBodiesIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d={`${CUBE_BACK} ${CUBE_FRONT}`} />
  </Icon>
);

// --- Modify features --------------------------------------------------------

/** Fillet = a rounded inner corner (the radius arc rounds the vertex). */
export const FilletIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 4 V12 A7 7 0 0 0 13 19 H20" />
    <path d="M6 19 H20 M6 19 V4" strokeDasharray="2.4 2" />
  </Icon>
);

/** Chamfer = a beveled (flat-cut) corner — the anti-fillet, a straight facet. */
export const ChamferIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 4 V12 L13 19 H20" />
    <path d="M6 19 H20 M6 19 V4" strokeDasharray="2.4 2" />
  </Icon>
);

/**
 * Shell = the solid hollowed to a uniform wall with an OPEN top — the housing /
 * enclosure primitive. An isometric box whose top rim is drawn twice (outer +
 * an inset inner rim): the gap between the two rims IS the wall thickness, and
 * the open mouth reads as "material scooped out, this face left open". Its box
 * vocabulary ties it to the extrude solid; the double rim is the thing no other
 * feature glyph shows, so it says "hollow wall", not "cut".
 */
export const ShellIcon = (p: IconProps) => (
  <Icon {...p}>
    {/* The outer open mouth (top rim of the box). */}
    <path d="M4 8 L12 4 L20 8 L12 12 Z" />
    {/* The inner mouth — inset by the wall thickness (the reveal). */}
    <path d="M7.5 8 L12 6 L16.5 8 L12 10 Z" />
    {/* Outer walls dropping to the base + the near vertical edge. */}
    <path d="M4 8 V15 L12 19 L20 15 V8" />
    <path d="M12 12 V19" />
  </Icon>
);

/**
 * Draft = the mold-release taper — a wall tilted off a fixed parting plane so
 * the part pulls cleanly from a die. A trapezoid whose TOP NARROWS (the tapered
 * wall) rises from a dashed neutral/parting plane (the fixed line the faces
 * rotate about), with a short arrow off the top marking the pull direction (out
 * of the mold). The slanted walls ARE the draft angle; the dashed parting line
 * is the thing no other glyph shows, so it reads as "taper for release", never a
 * corner bevel (chamfer) or a hollow (shell).
 */
export const DraftIcon = (p: IconProps) => (
  <Icon {...p}>
    {/* The neutral / parting plane the faces pivot about (fixed, dashed). */}
    <path d="M3 18 H21" strokeDasharray="2.4 2" />
    {/* The tapered wall rising off it — the top narrows toward the pull. */}
    <path d="M5 18 L8.5 6 H15.5 L19 18" />
    {/* Pull direction — out of the mold, along the neutral-plane normal. */}
    <path d="M12 6 V2 M12 2 L10.6 3.5 M12 2 L13.4 3.5" />
  </Icon>
);

/**
 * Hole = a drilled cylindrical bore into a face. An iso plate (the placement
 * face) carries a round bore MOUTH (the ellipse — a circle seen at an angle),
 * and the drill axis descends INTO the material with an arrowhead (the cut
 * direction, opposite the outward face normal). The round mouth + downward axis
 * is the thing no other feature glyph shows, so it reads as "drill a hole",
 * never a pocket (extrude-cut) or a hollow (shell).
 */
export const HoleIcon = (p: IconProps) => (
  <Icon {...p}>
    {/* The placement face the hole is drilled into (iso top). */}
    <path d="M4 7 L12 3 L20 7 L12 11 Z" />
    {/* The bore mouth — a round opening seen at an angle. */}
    <ellipse cx="12" cy="7" rx="2.6" ry="1.3" />
    {/* The drill axis into the solid (down, with the cut-direction arrow). */}
    <path d="M12 8.4 V19 M12 19 L10.6 17.3 M12 19 L13.4 17.3" />
  </Icon>
);

// --- Sheet metal features ---------------------------------------------------

/**
 * Base flange = the sheet-metal part's first body — a flat plate at gauge. A
 * thin iso slab (top face parallelogram + a visible front/side thickness): the
 * gauge is the thing this glyph shows that a plain extrude solid does not, so it
 * reads as "flat sheet at a fixed thickness", the anchor the bends fold off.
 */
export const BaseFlangeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 12 L9 8 H21 L15 12 Z" />
    <path d="M3 12 V15 L15 15 V12" />
    <path d="M15 15 L21 11 V8" />
  </Icon>
);

/**
 * Edge flange = a leg folded up off a straight edge of the sheet. An L-section
 * strip of CONSTANT gauge (two parallel outlines a wall-thickness apart) bent
 * about a radius — the double outline + bend arc say "the sheet itself is
 * folded", distinct from the fillet's solid rounded corner.
 */
export const EdgeFlangeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 14 H13 A3 3 0 0 0 16 11 V4" />
    <path d="M4 17 H14 A6 6 0 0 0 20 11 V4" />
    <path d="M16 4 H20" />
    <path d="M4 14 V17" />
  </Icon>
);

/**
 * Closed hem = a sheet edge folded ~180° back FLAT onto itself. The parent
 * plate runs in, makes a tight U-turn at the edge, and the return layer folds
 * back over it a gauge-gap above — the doubled edge that reads "hemmed", not
 * "flanged" (the edge-flange icon folds a leg UP; this folds one BACK).
 */
export const HemIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 15 H18 A2 2 0 0 0 18 11 H8" />
    <path d="M3 15 V12" />
  </Icon>
);

/**
 * Corner relief = the shared corner of two adjacent flanges with a small square
 * notch removed so the blank develops flat. Two solid flange legs meet at the
 * corner; the removed notch is drawn as a dashed square (the cut material) —
 * an engineering-drawing "this is taken away" reading, not a generic cutout.
 */
export const CornerReliefIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M10 10 V20 H4 V10 Z" />
    <path d="M10 10 H20 V4 H10 Z" />
    <path d="M4 4 H10 V10 H4 Z" strokeDasharray="2 1.5" />
  </Icon>
);

/**
 * Pattern = the seed body copied into an array — a 2×2 grid of square cells,
 * the top-left one punched to mark the seed (instance 0). Reads as "repeat",
 * and its square cells tie it to the title-block grid rather than a generic
 * "copy" glyph.
 */
export const PatternIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={4} y={4} width={6} height={6} />
    <rect x={14} y={4} width={6} height={6} />
    <rect x={4} y={14} width={6} height={6} />
    <rect x={14} y={14} width={6} height={6} />
    <Node cx={7} cy={7} />
  </Icon>
);

/** Linear pattern = the seed square stepped along a row (a direction arrow). */
export const LinearPatternIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={3} y={9} width={6} height={6} />
    <path d="M11 12 H21" />
    <path d="M21 12 L18 10 M21 12 L18 14" />
    <Node cx={13} cy={12} />
    <Node cx={17} cy={12} />
  </Icon>
);

/** Circular pattern = the seed square copied around a center (a ring of nodes). */
export const CircularPatternIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={9.5} y={2.5} width={5} height={5} />
    <path d="M6 6 A 9 9 0 1 0 18 6" />
    <Node cx={12} cy={13} />
    <Node cx={5} cy={16} />
    <Node cx={19} cy={16} />
  </Icon>
);

/**
 * Combine = a boolean between two independently-built bodies (union). Two
 * overlapping solids scribed as offset squares — the Venn-of-boxes gesture in
 * the title-block square vocabulary the extrude/pattern glyphs speak, so it
 * reads as "fuse these two bodies into one", not a generic group/merge icon.
 */
export const CombineIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={4} y={9} width={10} height={10} />
    <rect x={10} y={5} width={10} height={10} />
  </Icon>
);

// --- Feature operations (add / cut, direction) ------------------------------

/** Add = material joined onto the body. */
export const AddIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 5 V19" />
    <path d="M5 12 H19" />
  </Icon>
);

/** Link = it lives in a file of its own. */
export const LinkIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M10 14 A4 4 0 0 0 15.7 14 L19 10.7 A4 4 0 0 0 13.3 5 L12 6.3" />
    <path d="M14 10 A4 4 0 0 0 8.3 10 L5 13.3 A4 4 0 0 0 10.7 19 L12 17.7" />
  </Icon>
);

/** New component = a body, and a plus where the next one goes. */
export const NewComponentIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 9 L9 6 L15 9 V16 L9 19 L3 16 Z" />
    <path d="M3 9 L9 12 L15 9" />
    <path d="M9 12 V19" />
    <path d="M19 3 V9" />
    <path d="M16 6 H22" />
  </Icon>
);

/** Cut = material removed from the body. */
export const CutIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 12 H19" />
  </Icon>
);

/** Normal = the feature grows along the face normal (arrow off the face). */
export const NormalIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 19 H20" />
    <path d="M12 19 V6" />
    <path d="M12 6 L8 10 M12 6 L16 10" />
  </Icon>
);

/** Reverse = the feature grows against the normal (arrow into the face). */
export const ReverseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 5 H20" />
    <path d="M12 5 V18" />
    <path d="M12 18 L8 14 M12 18 L16 14" />
  </Icon>
);

// --- Inspect ----------------------------------------------------------------

/**
 * Measure = a caliper reading a distance: a dimension line with end arrows
 * between two witness ticks. Drawn from engineering-drawing dimension
 * notation, not a generic ruler — it ties the tool to the title-block idiom.
 */
export const MeasureIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 6 V18" />
    <path d="M19 6 V18" />
    <path d="M5 12 H19" />
    <path d="M5 12 L8 10 M5 12 L8 14" />
    <path d="M19 12 L16 10 M19 12 L16 14" />
    <Node cx={5} cy={12} />
    <Node cx={19} cy={12} />
  </Icon>
);

/**
 * Parameters = a ruled schedule: a header rule, a name column, and an equals
 * sign in the value column — the table of named values every dimension may
 * use (Fusion's Change Parameters, SolidWorks' Equations).
 */
export const ParametersIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={4} y={5} width={16} height={14} />
    <path d="M4 9.5 H20" />
    <path d="M10 9.5 V19" />
    <path d="M13 12.5 H17 M13 15.5 H17" />
  </Icon>
);

/**
 * Cut list = two boards of stock, the upper scribed where it is cut: the
 * weldment cut list's members grouped by section and length (SolidWorks), the
 * materials list a framer buys from (Chief Architect).
 */
export const CutListIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={3} y={6} width={18} height={4} />
    <rect x={3} y={14} width={13} height={4} />
    <path d="M10 4.5 V11.5 M16 4.5 V11.5" />
  </Icon>
);

/**
 * Appearance = a swatch card fanned over a second: the finish sample an
 * engineer holds against a part (Fusion's Appearance, SolidWorks' appearances).
 */
export const AppearanceIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={4} y={9} width={10} height={11} />
    <path d="M9 9 V4 H20 V15 H14" />
    <rect x={6} y={11} width={6} height={4} fill="currentColor" stroke="none" />
  </Icon>
);

/** Material = the shaded ball every material library shows a sample on. */
export const MaterialIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={12} cy={12} r={8} />
    <path d="M12 4 A8 8 0 0 1 12 20 A11 11 0 0 0 12 4 Z" fill="currentColor" />
  </Icon>
);

// --- DRO --------------------------------------------------------------------

/** Grid snap = a ruled grid with one punched intersection (the snapped node). */
export const GridSnapIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 10 H20 M4 14 H20 M10 4 V20 M14 4 V20" />
    <Node cx={10} cy={14} />
  </Icon>
);

// --- Sketch snap marks ------------------------------------------------------
//
// The mark that names WHICH snap the cursor is about to take, drawn AT the
// candidate point in the sketch viewport. Deliberately the AutoCAD/Fusion
// object-snap vocabulary (square = endpoint, triangle = midpoint, circled
// cross = centre, X = intersection) rather than an invented dialect: a snap
// mark is a LEARNED symbol, so convention wins and the design contribution is
// drawing it in our hand — 1.6 scribe stroke, square caps, `currentColor`.
// Tangent and perpendicular reuse `TangentIcon` / `PerpendicularIcon`, which
// already ARE those conventions (one glyph, one source).
//
// Every form is OPEN (no fill) so the geometry under the mark stays visible,
// and the four differ by WHOLE STROKES — 4 axis-aligned sides / 3 sides with an
// apex / a curve with an internal cross / two bare diagonals. That constraint
// is not stylistic: a fill-only difference measured ILLEGIBLE at 16px when the
// eye set was cut (`ui-wave-tool-grade.md` Surface 2, as-built correction 2).

/** Endpoint — the square, engineering's end-of-line mark. */
export const SnapEndpointIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={6} y={6} width={12} height={12} />
  </Icon>
);

/** Midpoint — the triangle, apex up. */
export const SnapMidpointIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 5.5 L19 18 H5 Z" />
  </Icon>
);

/** Centre — the drafting centre mark: a circle crossed through its middle. */
export const SnapCenterIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={12} cy={12} r={7} />
    <path d="M12 7 V17 M7 12 H17" />
  </Icon>
);

/** Intersection — two bare crossing scribes, no enclosure. */
export const SnapIntersectionIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 5 L19 19 M19 5 L5 19" />
  </Icon>
);

/**
 * On-curve — the drafting PICK tick: a curve with a short stroke crossing it at
 * the point being taken. It names the case the four object snaps cannot, "the
 * curve itself, here", which is what a SELECT click resolves to when no defining
 * point is nearer (`sketch/pick.ts`, SEL-2).
 *
 * The curve's apex and the tick's midpoint both sit at the icon's centre (12,12)
 * because the mark is drawn CENTRED on the candidate — a form whose meaningful
 * spot were anywhere else would name a point it is not standing on, the same
 * correction `SnapOriginIcon` carries.
 *
 * The tick is drawn upright rather than truly normal to the hovered curve: the
 * sketch camera can be orbited (VP-1a), so a glyph claiming an on-screen
 * direction would be lying at every angle but one. It says "on a curve", and the
 * lit curve underneath says which.
 */
export const SnapOnCurveIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 18 C8 10, 16 10, 20 18" />
    <path d="M12 7 V17" />
  </Icon>
);

// The sketch PLANE's own frame — its origin and its two axes — snapped like any
// other point. These three are not object snaps: they address the sheet, not
// anything drawn on it, so they are drawn from a different vocabulary on
// purpose. The axes carry the ISO centreline (long-dash / dot / long-dash),
// which is what a drawing uses to say "axis"; the origin carries the corner of
// a coordinate frame, its vertex ON the point being taken. Neither can be
// mistaken for `HorizontalIcon` / `VerticalIcon` (the Shift axis LOCK, a plain
// scribe noded at both ends) — that pair says "this click runs level with where
// you started", these say "this click lands on the sheet's own datum".

/**
 * Origin — the corner of the frame, its vertex ON the point being taken (the
 * mark is drawn centred at the candidate, so the vertex has to be the centre of
 * the grid or the symbol would name a spot 6 units from the one it takes). The
 * arms run +X right and +Y up, which is true by construction: the sketch camera
 * parks with up = the plane's +v, so +u always reads left→right on screen.
 */
export const SnapOriginIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3 V12 H21" />
  </Icon>
);

/** X axis — the ISO centreline (long dash · dot · long dash), running level. */
export const SnapXAxisIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2 12 H8 M11 12 H13 M16 12 H22" />
  </Icon>
);

/** Y axis — the same centreline stood on end. */
export const SnapYAxisIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 2 V8 M12 11 V13 M12 16 V22" />
  </Icon>
);

// --- Export -----------------------------------------------------------------

/** STEP = an exact B-rep solid (an isometric cube — every edge is real). */
export const StepIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 8 L12 4 L20 8 L12 12 Z" />
    <path d="M4 8 V16 L12 20 V12" />
    <path d="M20 8 V16 L12 20" />
  </Icon>
);

/**
 * Import STEP = an external B-rep solid brought IN. The same isometric cube the
 * export `StepIcon` draws (every edge is real), dropped to make room for a
 * scribed arrow descending into its top face — the "bring it in" gesture. The
 * incoming arrow is the one mark that separates it from export; same square-cap
 * scribe vocabulary, so it reads as a member of the feature set, not an office
 * "upload" glyph.
 */
export const ImportStepIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 11 L12 7 L20 11 L12 15 Z" />
    <path d="M4 11 V17 L12 21 V15" />
    <path d="M20 11 V17 L12 21" />
    <path d="M12 1 V8" />
    <path d="M9.5 5.5 L12 8.5 L14.5 5.5" />
  </Icon>
);

/** STL = a faceted mesh (a triangulated strip — the approximation). */
export const StlIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 17 L8 7 L12 17 L16 7 L20 17 Z" />
    <path d="M8 7 L16 7" />
  </Icon>
);

/**
 * 3MF = the SAME faceted mesh as STL, plus the one thing STL cannot carry: a
 * stated size. So it is the `StlIcon` strip lifted to make room for a scribed
 * DIMENSION LINE beneath it — extension lines, arrow ticks, the drawing
 * notation this icon set already speaks. One mark of difference from STL, and
 * it is precisely the difference between the formats (3MF declares its unit;
 * STL's silence is the oldest bug class in 3D printing).
 */
export const ThreeMfIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 14 L8 5 L12 14 L16 5 L20 14 Z" />
    <path d="M8 5 L16 5" />
    <path d="M4 16 V20" />
    <path d="M20 16 V20" />
    <path d="M4 19 H20" />
  </Icon>
);

/**
 * glTF/GLB = a mesh made to be LOOKED at, on a screen, by someone who does not
 * own CAD. The mesh strip again — it is a faceted format, and lying about that
 * would be the defect — set inside four viewport CORNER BRACKETS. Brackets and
 * not a full frame on purpose: `SheetExportIcon`'s closed rectangle already
 * means "the drawing sheet", and a second boxed glyph would read as its
 * sibling rather than as its opposite (that one exports the 2D print, this one
 * exports the 3D model for viewing).
 */
export const GlbIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 7 V3 H7" />
    <path d="M17 3 H21 V7" />
    <path d="M21 17 V21 H17" />
    <path d="M7 21 H3 V17" />
    <path d="M6 16 L9.5 8 L13 16 L16.5 8 L18 11.5" />
  </Icon>
);

/** Export: an arrow leaving a tray. The header's one Export button. */
export const ExportIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 15 V4" />
    <path d="M8 8 L12 4 L16 8" />
    <path d="M5 13 V20 H19 V13" />
  </Icon>
);

/**
 * Export SVG = the drafting SHEET saved out as a vector file. A framed sheet
 * with a title-block cell scribed into its lower-right corner (the drawing you
 * see), and a scribed arrow descending out from under it — the "download the
 * sheet" gesture. Its framed-sheet + title-block vocabulary ties it to the
 * drawing signature and separates it from the STEP cube (a solid) and the STL
 * strip (a mesh): this exports the 2D print, not the 3D body.
 */
export const SheetExportIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={4} y={3} width={16} height={11} />
    <path d="M14 14 V10 H20" />
    <path d="M12 15 V22" />
    <path d="M8.5 18.5 L12 22 L15.5 18.5" />
  </Icon>
);

/**
 * Draft a drawing = the framed sheet ITSELF, with its title block scribed into
 * the lower-right corner and a projected outline standing on it. Deliberately
 * the same framed-sheet vocabulary as `SheetExportIcon` MINUS the descending
 * arrow: that one takes a sheet away as a file, this one makes the sheet. A
 * bare rectangle would have read as the rectangle sketch tool, which is
 * already `RectIcon` on the drawing band.
 */
export const DrawingSheetIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={3} y={4} width={18} height={16} />
    <path d="M14 20 V16 H21" />
    <rect x={7} y={8} width={6} height={5} />
  </Icon>
);

/**
 * The house set (HOUSE-DRAWINGS) = a gable elevation with its door, the one
 * thing a plan, four elevations and a materials list have in common: a
 * building. Drawn in the same stroke vocabulary as the sheet glyphs beside it.
 */
export const HouseSetIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 11 L12 4 L21 11" />
    <path d="M5 9.5 V20 H19 V9.5" />
    <rect x={10} y={14} width={4} height={6} />
  </Icon>
);

// --- Feature tree -----------------------------------------------------------
//
// The tree-row verbs, in the title-block idiom. Suppress = a feature struck
// from the build sheet: the square feature cell scored through with a redline
// — the inspection-sheet "deliberately excluded" mark, reversible, distinct
// from a delete (nothing is removed, the line just stops being built).

/** Suppress = a feature cell struck from the build (a redline through it). */
export const SuppressIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={5} y={7} width={14} height={10} />
    <path d="M4 20 L20 4" />
  </Icon>
);

/**
 * Custom feature = a plugin's feature (PLUGIN-UI): ONE node that stands for
 * the members it generates. Two stacked member blocks held in a pair of
 * brackets — "several features, authored as one" — in the square vocabulary
 * the pattern and combine glyphs speak.
 */
export const CustomFeatureIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 4 H3 V20 H6" />
    <path d="M18 4 H21 V20 H18" />
    <rect x={7} y={6} width={10} height={4.5} />
    <rect x={7} y={13.5} width={10} height={4.5} />
  </Icon>
);

/**
 * A piece of blank stock — the GENERIC feature mark, used when a feature type
 * has no verb glyph of its own yet (a kernel verb that landed before its
 * frontend icon). Drawn as a chamfered blank so it never reads as a specific
 * operation: it says "a feature", which is exactly what is known about it.
 */
export const StockIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 5 H15 L18 8 V19 H6 Z" />
    <path d="M15 5 V8 H18" />
  </Icon>
);

// --- Chrome -----------------------------------------------------------------

export const CaretDownIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 9 L12 15 L18 9" />
  </Icon>
);

/** Find a thing by name: the glass over a list. */
export const SearchIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={10.5} cy={10.5} r={6} />
    <path d="M15 15 L20 20" />
  </Icon>
);

/** Narrow a list to one kind: rules that get shorter. */
export const FilterIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 6 H20 M7.5 12 H16.5 M10.5 18 H13.5" />
  </Icon>
);

/** One thing that several others use: a trunk with two branches. */
export const UsedByIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={6} cy={4.5} r={1.6} />
    <path d="M6 6.5 V19 H18 M6 12 H18" />
    <path d="M15 9 L18 12 L15 15 M15 16 L18 19 L15 22" />
  </Icon>
);

/** A solid body in the browser. */
export const BodyIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3 L20 7.5 V16.5 L12 21 L4 16.5 V7.5 Z" />
    <path d="M4 7.5 L12 12 L20 7.5 M12 12 V21" />
  </Icon>
);

/** An assembly inside another: two solids. */
export const AssemblyIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8.5 3 L14 6 V12 L8.5 15 L3 12 V6 Z M3 6 L8.5 9 L14 6 M8.5 9 V15" />
    <path d="M17 11.5 L21 13.8 V18.7 L16.5 21 L12 18.7 V16.5 M21 13.8 L16.5 16 L14.5 15 M16.5 16 V21" />
  </Icon>
);

/** A folder of rows. */
export const FolderIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 6 H9.5 L11.5 8.5 H21 V19 H3 Z" />
  </Icon>
);

/** An origin axis. */
export const AxisIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 19 L19 5 M13 5 H19 V11" />
  </Icon>
);

export const CheckIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 12 L10 17 L19 6" />
  </Icon>
);

/** Expand to a full view: two corners drawn outward (Fusion's maximise). */
export const ExpandIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M14 4 H20 V10" />
    <path d="M20 4 L13 11" />
    <path d="M10 20 H4 V14" />
    <path d="M4 20 L11 13" />
  </Icon>
);

export const CloseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 6 L18 18" />
    <path d="M18 6 L6 18" />
  </Icon>
);

// --- History -----------------------------------------------------------------
//
// Undo/redo in the scribed idiom: a return stroke that doubles back through a
// TRUE squared elbow (H–V–H, mitered corners) — rhyming with the L-bends of
// Perpendicular/Mirror, not the round circular-arrow of the office icon sets.

/** Undo — the scribe line runs back left, returning under via a squared elbow. */
export const UndoIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 9 H16 V17 H8" />
    <path d="M9 5 L5 9 L9 13" />
  </Icon>
);

/** Redo — the mirror stroke (about x=12): the line re-runs right, elbow under. */
export const RedoIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M19 9 H8 V17 H16" />
    <path d="M15 5 L19 9 L15 13" />
  </Icon>
);

// --- View navigation ---------------------------------------------------------
//
// The viewport's view rail (Batch 1 makeover). Same scribed vocabulary: an
// isometric reference block for the named views, with the addressed face
// hatched — engineering-drawing view notation, not office camera glyphs.

/** The iso reference block (shared frame of the view glyphs). */
function IsoBlock() {
  return (
    <>
      <path d="M4 8 L12 4 L20 8 L12 12 Z" />
      <path d="M4 8 V16 L12 20 V12" />
      <path d="M20 8 V16 L12 20" />
    </>
  );
}

/** Home view — the block with the bench line under it (back to the bench). */
export const ViewHomeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 6.5 L12 3 L19 6.5 L12 10 Z" />
    <path d="M5 6.5 V13.5 L12 17 V10" />
    <path d="M19 6.5 V13.5 L12 17" />
    <path d="M3 21 H21" />
  </Icon>
);

/** Fit to model — the block held by four corner registration ticks. */
export const ViewFitIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 9 H15 V15 H9 Z" />
    <path d="M3 7 V3 H7" />
    <path d="M17 3 H21 V7" />
    <path d="M21 17 V21 H17" />
    <path d="M7 21 H3 V17" />
  </Icon>
);

/** Front view — the front face addressed (filled node in its centre). */
export const ViewFrontIcon = (p: IconProps) => (
  <Icon {...p}>
    <IsoBlock />
    <Node cx={8} cy={13.5} />
  </Icon>
);

/** Top view — the top face addressed. */
export const ViewTopIcon = (p: IconProps) => (
  <Icon {...p}>
    <IsoBlock />
    <Node cx={12} cy={8} />
  </Icon>
);

/** Right view — the right face addressed. */
export const ViewRightIcon = (p: IconProps) => (
  <Icon {...p}>
    <IsoBlock />
    <Node cx={16} cy={13.5} />
  </Icon>
);

/** Isometric view — the block with its three visible faces all open. */
export const ViewIsoIcon = (p: IconProps) => (
  <Icon {...p}>
    <IsoBlock />
    <path d="M12 12 V20" strokeDasharray="2 2" />
  </Icon>
);

/** Render = the camera a picture is taken with. */
export const RenderIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 8 H8 L9.5 5.5 H14.5 L16 8 H20 V18 H4 Z" />
    <circle cx={12} cy={13} r={3} />
  </Icon>
);

// --- Visibility -------------------------------------------------------------
//
// The eye, deliberately. A novel glyph (aperture square, filled/hollow swatch)
// would be more "designed" and would fail the novice bar: visibility is a
// LEARNED symbol, so convention wins and the design contribution is drawing it
// in our hand — the scribed lens is two circular arcs meeting at sharp corners
// (square caps, miter joins, 1.6 stroke), not the round-cap Feather/Lucide eye.
//
// Three forms, one grammar, because the assembly row has three states and the
// difference between them must survive at 16px as a SHAPE, not as a tint:
//   · shown  — closed lens, pupil punched (the filled `Node` mark)
//   · ghost  — the lens BREAKS into a phantom (dashed) outline and the pupil is
//              gone: you are looking through the thing, nothing looks back.
//              Dashed = "not fully present" is already this product's language
//              (hidden edges on a drawing sheet, the indeterminate `Stamp`).
//   · hidden — closed lens struck through, the learned "off" mark (the same
//              redline angle as `SuppressIcon`, which strikes a feature from the
//              build).
//
// The three differ by whole strokes — a dot present/absent, an outline whole or
// broken, a slash present — deliberately, because a subtler encoding (a hollow
// vs a filled pupil) measured ILLEGIBLE at the 16px the tree renders them at.

/** The scribed lens both eye forms share — two arcs, sharp corners. */
const EYE_LENS_PATH = "M3 12 A10.5 10.5 0 0 1 21 12 A10.5 10.5 0 0 1 3 12 Z";

/** Shown — the instance draws at full opacity. */
export const EyeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d={EYE_LENS_PATH} />
    <Node cx={12} cy={12} />
  </Icon>
);

/** Ghosted — the instance draws translucent (you see through it). */
export const EyeGhostIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d={EYE_LENS_PATH} strokeDasharray="3.4 2.6" />
  </Icon>
);

/** Hidden — the instance is not drawn at all. */
export const EyeOffIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d={EYE_LENS_PATH} />
    <path d="M4 20 L20 4" />
  </Icon>
);

/**
 * NOTE — "there is something written about this row" (`FieldRow`'s note
 * affordance, FB-19).
 *
 * Deliberately NOT the ubiquitous circle-with-an-i: that glyph belongs to the
 * web-app vernacular this product is trying not to sound like. A drawing says
 * the same thing with a BALLOON ON A LEADER — a circle carrying an annotation,
 * tailed to the thing it annotates — which is already the drafting idiom this
 * token system cites for its one round corner ("BALLOONS ARE CIRCLES on an
 * engineering drawing", `radius` in tokens.ts). The balloon is empty because
 * what it holds is the note the button reveals.
 */
export const NoteIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx={14.5} cy={9.5} r={5.5} />
    <path d="M10.6 13.4 L4 20" />
  </Icon>
);

/**
 * Isolate — one component kept, its neighbours struck to phantom. The verb, in
 * the same dashed-is-absent language the eye's ghost form uses, so the menu row
 * and the row glyph read as one idea.
 */
export const IsolateIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x={9} y={8} width={6} height={9} />
    <rect x={2} y={8} width={5} height={9} strokeDasharray="2 2" />
    <rect x={17} y={8} width={5} height={9} strokeDasharray="2 2" />
  </Icon>
);

// --- Register sort -----------------------------------------------------------
//
// The sort marker sits in a table HEADER, which in this product's language is a
// title-block field label — so the glyph is the scribed chevron the caret
// already uses, not a stack of unequal bars (the ubiquitous "sort" icon, which
// reads as a filter and says nothing about direction). One stroke, mitered,
// pointing the way the values run: up = ascending.

/** Sorted ascending — A→Z, oldest first, smallest first. */
export const SortAscIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 15 L12 9 L18 15" />
  </Icon>
);

/** Sorted descending — Z→A, newest first, largest first. */
export const SortDescIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 9 L12 15 L18 9" />
  </Icon>
);

// --- filing (#WS2) ---------------------------------------------------------
//
// Deliberately NOT the ubiquitous manila-folder glyph. The registers are a
// LOG BOOK — scribed gutter, ruled lines, ordinals in the margin — and the
// thing that divides a log book is a card DIVIDER with a raised tab. Drawn as
// exactly that: a card edge with a tab at its top-left, in the same square-cap
// mitered stroke as every other glyph, so it reads as part of the drawer
// rather than as an operating-system icon that wandered in.

/** A drawer divider — the folder mark in the register's scribed gutter. */
export const DividerTabIcon = (p: IconProps) => (
  <Icon {...p}>
    {/* the raised tab */}
    <path d="M4 7 L4 4 L10 4 L10 7" />
    {/* the card edge it sits on */}
    <path d="M2 7 L22 7 L22 20 L2 20 Z" />
  </Icon>
);

/** One step up the filing tree — the breadcrumb's separator/parent verb. */
export const FolderUpIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 19 L12 6" />
    <path d="M6 12 L12 6 L18 12" />
  </Icon>
);

// --- Row verbs (REGISTER-1) --------------------------------------------------
//
// The three glyphs a filed row's overflow menu needs. Drawn from the drawer's
// own vocabulary rather than from an office icon set: the "more" mark is three
// of the scribe's PUNCH MARKS (the same `Node` every sketch glyph sets its
// defining points with), so the control that opens a row's verbs is made of the
// marks the register is already drawn in; duplicate is two sheets offset on the
// board; rename is the scribe itself, nib down on a ruled line.

/** More verbs for this row — three punch marks, the drawer's own ink. */
export const MoreIcon = (p: IconProps) => (
  <Icon {...p}>
    <Node cx={5} cy={12} />
    <Node cx={12} cy={12} />
    <Node cx={19} cy={12} />
  </Icon>
);

/** Duplicate — a second sheet laid over the first, offset on the board. */
export const DuplicateIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 16 L4 4 L14 4" />
    <rect x={8} y={8} width={12} height={12} />
  </Icon>
);

/** Rename — the scribe, nib down, over the rule it is writing on. */
export const RenameIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 15 L15 5 L19 9 L9 19 L5 19 Z" />
    <path d="M4 22 L20 22" />
  </Icon>
);

// --- Assembly component verbs ------------------------------------------------

/**
 * Move — the triad itself: three axis arrows from one origin and the rotation
 * arc between two of them, the handle the command puts on the part.
 */
export const MoveIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 17 L7 4 M4.5 6.5 L7 4 L9.5 6.5" />
    <path d="M7 17 L20 17 M17.5 14.5 L20 17 L17.5 19.5" />
    <path d="M7 17 L3 21" />
    <path d="M7 10 A7 7 0 0 1 14 17" strokeDasharray="2 2" />
    <Node cx={7} cy={17} />
  </Icon>
);

/**
 * Joint — two links meeting on one pin, the frame each carries drawn as a
 * short tick: Fusion's joint is two origins brought together with a motion
 * left free between them, and a hinge is the motion everyone already knows.
 */
export const JointIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3.5 19.5 L9.5 13.5" />
    <path d="M14.5 10.5 L20.5 4.5" />
    <circle cx={12} cy={12} r={3.2} />
    <path d="M12 3.5 L12 6.5 M12 17.5 L12 20.5" />
    <Node cx={12} cy={12} />
  </Icon>
);

/**
 * Fastener — a socket head cap screw from the side: the head, the shank, and
 * the thread crossing it.
 */
export const FastenerIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 3.5 L17 3.5 L17 9 L7 9 Z" />
    <path d="M9.5 9 L9.5 19 L12 21 L14.5 19 L14.5 9" />
    <path d="M9.5 13 L14.5 11.5 M9.5 16 L14.5 14.5 M9.5 19 L14.5 17.5" />
  </Icon>
);

/**
 * Grounded — a push-pin through the part into the bench (Fusion's glyph for a
 * fixed component): the head, the collar, and the point driven home.
 */
export const PinIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 3 L15 3 M10 3 L10 10 L7 13 L17 13 L14 10 L14 3" />
    <path d="M12 13 L12 21" />
  </Icon>
);
