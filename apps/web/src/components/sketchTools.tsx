/**
 * The sketch strip's draw and modify tools, in toolbar order. Split out of
 * `SketchStrip.tsx` (FILE-SIZE-RATCHET).
 */
import {
  ArcIcon,
  CenterRectIcon,
  ChamferIcon,
  CircleIcon,
  ExtendIcon,
  FilletIcon,
  LineIcon,
  MirrorIcon,
  OffsetIcon,
  PointIcon,
  ProjectIcon,
  RectIcon,
  SlotIcon,
  SplineIcon,
  TrimIcon,
} from "@loft/design";
import type { ReactNode } from "react";

import type { SketchTool } from "../sketch/tools";

interface ToolRow {
  tool: SketchTool;
  label: string;
  /** Absent: the tool has no key (Centre rectangle, as in Fusion). */
  keyHint?: string;
  name: string;
  icon: ReactNode;
}

export const DRAW_TOOLS: readonly ToolRow[] = [
  {
    tool: "line",
    label: "Line",
    keyHint: "L",
    name: "Line tool (L)",
    icon: <LineIcon />,
  },
  {
    tool: "rect",
    label: "Rectangle",
    keyHint: "R",
    name: "Rectangle tool (R)",
    icon: <RectIcon />,
  },
  {
    tool: "center_rect",
    label: "Center rectangle",
    name: "Center rectangle tool: click the center, then a corner; it stays centered when a size changes",
    icon: <CenterRectIcon />,
  },
  {
    tool: "slot",
    label: "Slot",
    keyHint: "O",
    name: "Slot tool (O): click one center, then the other, then the width",
    icon: <SlotIcon />,
  },
  {
    tool: "circle",
    label: "Circle",
    keyHint: "C",
    name: "Circle tool (C)",
    icon: <CircleIcon />,
  },
  {
    tool: "arc",
    label: "Arc",
    keyHint: "A",
    name: "Arc tool (A)",
    icon: <ArcIcon />,
  },
  {
    tool: "spline",
    label: "Spline",
    keyHint: "S",
    name: "Spline tool (S) — click fit points, Enter or double-click to finish; each fit point constrains like any point (coincident / fixed / symmetric)",
    icon: <SplineIcon />,
  },
  {
    tool: "point",
    label: "Point",
    keyHint: "W",
    name: "Point tool (W) — click, or type X and Y, to place a point; a sketch of one point is a loft apex",
    icon: <PointIcon />,
  },
  {
    // Fusion's Project / SolidWorks' Convert Entities (SKETCH-PROJECT-EDGES):
    // it CREATES sketch geometry, so it sits with the draw tools as Fusion's
    // Create menu has it, and it arms on P exactly as Spline arms on S.
    tool: "project",
    label: "Project",
    keyHint: "P",
    name: "Project tool (P) — click body edges to bring them into the sketch, linked: they follow the body on every rebuild",
    icon: <ProjectIcon />,
  },
];

/**
 * The modify (clean-up) tools — the "draw rough, then tidy" set. Trim cuts a
 * curve at its intersections and deletes the picked piece; Extend grows the
 * picked end to the nearest neighbor; Offset adds a copy of the clicked curve's
 * chain at a driving distance that follows the chain (SKETCH-OFFSET-CHAIN, the
 * rib/web/wall/lip move); Mirror reflects a selection about a
 * line; Fillet rounds and Chamfer bevels the corner two lines share. All arm
 * like draw tools (empty selection), then the next click(s) on a curve do the
 * edit.
 */
export const MODIFY_TOOLS: readonly ToolRow[] = [
  {
    tool: "trim",
    label: "Trim",
    keyHint: "J",
    name: "Trim tool (J) — click a curve to cut it at its intersections",
    icon: <TrimIcon />,
  },
  {
    tool: "extend",
    label: "Extend",
    keyHint: "K",
    name: "Extend tool (K) — click near a curve's end to grow it to the nearest neighbor",
    icon: <ExtendIcon />,
  },
  {
    tool: "offset",
    label: "Offset",
    keyHint: "F",
    name: "Offset tool (F) — click a curve to offset its chain; type the distance, Flip for the other side",
    icon: <OffsetIcon />,
  },
  {
    tool: "mirror",
    label: "Mirror",
    keyHint: "I",
    name: "Mirror tool (I) — pick entities, then a line, to add their reflected copies",
    icon: <MirrorIcon />,
  },
  {
    tool: "fillet",
    label: "Fillet",
    keyHint: "U",
    name: "Fillet tool (U) — pick two lines, then set a radius to round their corner",
    icon: <FilletIcon />,
  },
  {
    tool: "chamfer",
    label: "Chamfer",
    keyHint: "B",
    name: "Chamfer tool (B) — pick two lines, then set a distance to bevel their corner",
    icon: <ChamferIcon />,
  },
];
