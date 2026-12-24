/** A view held in line with another one only slides along that line. */
export type HeldAxis = "x" | "y" | null;

type Shift = { dx: number; dy: number };

export function alongHeld(to: Shift | null, held: HeldAxis): Shift | null {
  if (to === null) return null;
  return { dx: held === "x" ? 0 : to.dx, dy: held === "y" ? 0 : to.dy };
}

export function dragCursor(dragging: boolean, held: HeldAxis): string {
  if (dragging) return "grabbing";
  if (held === "x") return "ns-resize";
  return held === "y" ? "ew-resize" : "grab";
}
