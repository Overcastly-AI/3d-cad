/**
 * The centre rectangle (CENTRE-RECTANGLE): first click the centre, second a
 * corner, as Fusion's Center Rectangle and SolidWorks' do. Pure.
 *
 * Four sides, then both diagonals as construction lines joined to the corners,
 * then a construction point at the middle of the first diagonal. That midpoint
 * is what keeps it centred: 4 degrees of freedom are left, exactly a corner
 * rectangle's, but they are the centre's place and the two sizes, so a size
 * edit grows it both ways. The second diagonal says nothing new; it is drawn
 * because both programs draw it. The point takes the first click's snap, so a
 * centre clicked on the origin stays there.
 */
import type { SketchConstraint } from "./constraints";
import type { Point2D } from "./plane";
import type { SketchEntity } from "./tools";

type Corners = readonly [Point2D, Point2D, Point2D, Point2D];

/** The corner opposite `corner` about `center`. */
export const oppositeCorner = (center: Point2D, corner: Point2D): Point2D => ({
  x: 2 * center.x - corner.x,
  y: 2 * center.y - corner.y,
});

/** Each diagonal's ends, as indices into the CCW corners from lower-left. */
export const DIAGONALS = [
  [0, 2],
  [3, 1],
] as const;

/** The two diagonals and the centre point that follow the four sides. */
export function centerRectFrame(
  center: Point2D,
  corners: Corners,
  idAt: (offset: number) => string,
): SketchEntity[] {
  const lines = DIAGONALS.map(([from, to], i) => ({
    id: idAt(i),
    kind: "line" as const,
    start: corners[from],
    end: corners[to],
    construction: true,
  }));
  return [
    ...lines,
    { id: idAt(2), kind: "point", position: center, construction: true },
  ];
}

/**
 * What ties the frame to the sides. `ids` are the entities in emission order:
 * bottom, right, top, left (side i starts at corner i), diagonals, centre.
 */
export function centerRectTies(ids: readonly string[]): SketchConstraint[] {
  const center = ids[6];
  const first = ids[4];
  if (center === undefined || first === undefined) return [];
  return [
    ...DIAGONALS.flatMap((ends, i) =>
      ends.map((corner, end): SketchConstraint => ({
        kind: "coincident",
        a: {
          entity: ids[4 + i] as string,
          point: end === 0 ? "start" : "end",
        },
        b: { entity: ids[corner] as string, point: "start" },
      })),
    ),
    {
      kind: "midpoint",
      point: { entity: center, point: "position" },
      line: first,
    },
  ];
}
