import { drawing, font } from "@loft/design";

import {
  GHOST_FIGURE_MM,
  GHOST_TARGET_MM,
  type PlacementGhost,
} from "../drawing/placement";

/**
 * The in-progress dimension — where it will land if you click here.
 *
 * Drawn in the pick blue the edge under it is already wearing, never the
 * graphite of a placed dimension: a ghost must be unmistakably not-yet-ink. The
 * `rule` tick from the measured midpoint out to the dimension line is the mark
 * that says "you are setting this distance" — the draughtsman's rule on the
 * paper, and the only thing here a finished dimension does not have.
 */
export function PlacementGhostLayer({
  ghost,
  testId = "dimension-ghost",
}: {
  ghost: PlacementGhost;
  testId?: string;
}) {
  return (
    <g
      data-testid={testId}
      // Editor-only, exactly like the drag frame: an export taken mid-gesture
      // must carry drafting geometry, never an un-committed proposal.
      data-placement-chrome="ghost"
      pointerEvents="none"
    >
      {ghost.lines.map((l, i) => (
        <line
          key={i}
          data-ghost-role={l.role}
          x1={l.x1}
          y1={l.y1}
          x2={l.x2}
          y2={l.y2}
          stroke={drawing.pickSelected}
          strokeWidth={
            l.role === "dimension"
              ? drawing.dimensionWeightMm
              : drawing.extensionWeightMm
          }
          strokeDasharray={
            l.role === "rule" || l.role === "leader" ? "1.2 1.2" : undefined
          }
          opacity={l.role === "rule" ? 0.65 : 0.9}
        />
      ))}
      {ghost.arrows.map((a, i) => (
        <polygon
          key={i}
          points={a.points.map((p) => `${p.x},${p.y}`).join(" ")}
          fill={drawing.pickSelected}
          opacity={0.9}
        />
      ))}
      {ghost.target ? (
        <g
          stroke={drawing.pickSelected}
          strokeWidth={drawing.dimensionWeightMm}
        >
          <line
            x1={ghost.target.x - GHOST_TARGET_MM}
            y1={ghost.target.y}
            x2={ghost.target.x + GHOST_TARGET_MM}
            y2={ghost.target.y}
          />
          <line
            x1={ghost.target.x}
            y1={ghost.target.y - GHOST_TARGET_MM}
            x2={ghost.target.x}
            y2={ghost.target.y + GHOST_TARGET_MM}
          />
        </g>
      ) : null}
      {/* THE READING, ON THE PAPER. Set upright rather than along the dimension
          line: a placed value stamp rotates with its rule, and a ghost figure
          that does the same would read as ink already laid down. This one is
          the draughtsman's own pencilled note beside the rule — blueprint blue,
          never graphite, on a paper halo so the ghost's own lines cannot cross
          the digits. */}
      {ghost.figure
        ? (() => {
            const w = ghost.figure.text.length * GHOST_FIGURE_MM * 0.62 + 2;
            const h = GHOST_FIGURE_MM + 1.6;
            return (
              <g data-testid="dimension-ghost-offset">
                <rect
                  x={ghost.figure.at.x - w / 2}
                  y={ghost.figure.at.y - h / 2}
                  width={w}
                  height={h}
                  fill={drawing.paper}
                  opacity={0.92}
                />
                <text
                  x={ghost.figure.at.x}
                  y={ghost.figure.at.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={drawing.pickSelected}
                  fontFamily={font.data}
                  fontSize={GHOST_FIGURE_MM}
                  letterSpacing={0.1}
                >
                  {ghost.figure.text}
                </text>
              </g>
            );
          })()
        : null}
    </g>
  );
}
