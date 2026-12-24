/**
 * Depth clearance for the B-rep edge overlay, applied to the SURFACE.
 *
 * A B-rep edge lies exactly ON the faces it separates, so its line and their
 * triangles are numerically coincident in depth and the line loses roughly half
 * its samples to the surface in front of it. Measured on a filleted plate
 * before this: the darkest pixel of a line drawn over the top face reached
 * (78, 90, 104) against a `modelEdge` token of (51, 59, 70) — 78 % of the ink,
 * never 100 %, so the line work read as a smudge rather than a scribe.
 *
 * A TANGENT boundary makes it worse than the sharp case ever was, which is why
 * this arrives with CRAFT-1: across a crease the two faces fall away from the
 * edge, so the coincidence is momentary; along a fillet's tangent seam the
 * surface hugs the line for its whole length.
 *
 * The surface is pushed back rather than the line pulled forward, because
 * `polygonOffset` is a polygon-rasteriser feature — GL applies it to triangles,
 * not to lines — so the only end of this that CAN be biased is the mesh.
 * Depth TESTING stays on: anything genuinely in front still occludes the body.
 */
export const EDGE_CLEARANCE = {
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
} as const;
