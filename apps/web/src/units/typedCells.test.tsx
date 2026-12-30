/**
 * The cells outside the feature editors that a stored number is typed over:
 * the sketch's dimensions and offsets, the assembly's mates, joints and moves,
 * the parameters. (`routes/part/heldUnit.test.tsx` has the feature editors.)
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useJointDialogStore } from "../assembly/jointDialogStore";
import type { JointMate } from "../api/assemblies";
import { parseJointDraft } from "../assembly/joints";
import { useMateAuthoringStore } from "../assembly/mateStore";
import type { Placement } from "../assembly/placement";
import { JointDialog } from "../components/JointDialog";
import { MateHud } from "../components/MateHud";
import { MoveInstancePanel } from "../components/MoveInstancePanel";
import { degreesToOrientation } from "../assembly/movePose";
import { useParameterScopeStore } from "../features/fieldFormulas";
import type { SketchConstraint } from "../sketch/constraints";
import { PLANE_BASES } from "../sketch/plane";
import { useSketchStore } from "../sketch/store";
import { ConstraintGlyphs } from "../viewport/ConstraintGlyphs";
import { DrawDimensionTag } from "../viewport/DrawDimensionTag";
import { DocumentUnitProvider } from "./documentUnit";

vi.mock("@react-three/drei", () => ({
  Html: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@react-three/fiber", async (real) => ({
  ...(await real<object>()),
  useThree: () => () => undefined,
}));
vi.mock("../viewport/sketchInk", async (real) => ({
  ...(await real<object>()),
  InkSegments: () => null,
}));

const line = (id: string, x1: number, y1: number, x2: number, y2: number) => ({
  id,
  kind: "line" as const,
  construction: false,
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
});

/** Draw `children` in mm; the returned call turns the document to inches. */
function inMm(children: ReactNode): () => void {
  let turn = () => undefined as void;
  function Document() {
    const [unit, setUnit] = useState<"mm" | "in">("mm");
    turn = () => act(() => setUnit("in"));
    return <DocumentUnitProvider unit={unit}>{children}</DocumentUnitProvider>;
  }
  render(<Document />);
  return () => turn();
}

const openSketch = (constraints: SketchConstraint[]) =>
  act(() => {
    useSketchStore.setState({
      mode: "draw",
      entities: [line("a", 0, 0, 40, 0), line("b", 0, 0, 0, 30)],
      constraints,
      revision: 7,
      dimensionEdit: null,
      offsetDraft: null,
      corner: null,
      pointEntry: null,
    });
  });
const sketch = () => useSketchStore.getState();
const enter = (testId: string) => {
  const form = screen.getByTestId(testId).closest("form");
  fireEvent.submit(form as HTMLFormElement);
};
const distance = (value_mm: number): SketchConstraint =>
  ({
    kind: "distance",
    entity: "a",
    value_mm,
    expression: null,
    name: null,
    driving: null,
  }) as SketchConstraint;
const offset = (value_mm: number): SketchConstraint =>
  ({
    kind: "offset",
    source: ["a"],
    entities: ["b"],
    value_mm,
    flip: false,
  }) as SketchConstraint;

const joint = (over: Partial<JointMate> = {}): JointMate =>
  ({
    type: "joint",
    motion: "cylindrical",
    a: { instance_id: "a", kind: "circle_centre", flip: false },
    b: { instance_id: "b", kind: "circle_centre", flip: false },
    offset_mm: 25.4,
    angle_deg: 30,
    limits: null,
    value: { rot_deg: null, lin_mm: null },
    ...over,
  }) as unknown as JointMate;
const Dialog = () => (
  <JointDialog
    instanceName={(id) => id}
    previewing={false}
    throughEachOther={false}
    previewProblem={null}
    onSubmit={() => undefined}
    onCancel={() => undefined}
  />
);

beforeEach(() => openSketch([]));
afterEach(() => {
  act(() => {
    useJointDialogStore.getState().close();
    useMateAuthoringStore.getState().setTool(null);
    useParameterScopeStore.setState({ parameters: null });
  });
});

describe("the unit changes while a cell is open", () => {
  it("a sketch dimension keeps the number and its unit", () => {
    openSketch([distance(25.4)]);
    const toInches = inMm(<ConstraintGlyphs basis={PLANE_BASES.XY} />);
    act(() => sketch().editDimension(0));
    toInches();
    expect(screen.getByTestId("dimension-input")).toHaveValue("25.4");
    expect(screen.getByTestId("dimension-editor")).toHaveTextContent("mm");
    enter("dimension-input");
    expect(sketch().constraints).toEqual([distance(25.4)]);
  });

  it("a formula typed in a sketch dimension says the unit it was read in", () => {
    act(() =>
      useParameterScopeStore.setState({
        parameters: [{ name: "wall", unit: "length", value: 3 }] as never,
      }),
    );
    openSketch([distance(25.4)]);
    const toInches = inMm(<ConstraintGlyphs basis={PLANE_BASES.XY} />);
    act(() => sketch().editDimension(0));
    fireEvent.change(screen.getByTestId("dimension-input"), {
      target: { value: "wall + 5" },
    });
    toInches();
    enter("dimension-input");
    expect(sketch().constraints[0]).toMatchObject({
      expression: "wall + 5 mm",
    });
  });

  it("and its hint is what will be saved", () => {
    act(() =>
      useParameterScopeStore.setState({
        parameters: [{ name: "wall", unit: "length", value: 50.8 }] as never,
      }),
    );
    openSketch([distance(25.4)]);
    const toInches = inMm(<ConstraintGlyphs basis={PLANE_BASES.XY} />);
    act(() => sketch().editDimension(0));
    fireEvent.change(screen.getByTestId("dimension-input"), {
      target: { value: "wall + 5" },
    });
    toInches();
    expect(screen.getByTestId("dimension-input-hint")).toHaveTextContent(
      "= 55.8 mm",
    );
  });

  it("a formula typed in a size cell says the unit it was read in", () => {
    act(() =>
      useParameterScopeStore.setState({
        parameters: [{ name: "wall", unit: "length", value: 3 }] as never,
      }),
    );
    const draw = () => {
      act(() => {
        useSketchStore.setState({ tool: "rect", pending: [], entities: [] });
        sketch().placeAt({ x: 0, y: 0 });
        sketch().placeAt({ x: 40, y: 30 });
      });
    };
    const type = (text: string) => {
      const cell = screen.getByTestId("draw-dimension-width");
      fireEvent.change(cell, { target: { value: text } });
      return cell;
    };
    const saved = () =>
      sketch().constraints.flatMap((c) =>
        "expression" in c && c.expression != null ? [c] : [],
      );
    const toInches = inMm(<DrawDimensionTag basis={PLANE_BASES.XY} />);
    draw();
    const cell = type("wall + 5");
    toInches();
    fireEvent.keyDown(cell, { key: "Enter" });
    expect(saved()).toMatchObject([{ expression: "wall + 5 mm", value_mm: 8 }]);
    // Drawn in the inch part: inches, and drawn at that size.
    openSketch([]);
    draw();
    fireEvent.keyDown(type("wall + 1"), { key: "Enter" });
    expect(saved()).toMatchObject([
      { expression: "wall + 1 in", value_mm: 28.4 },
    ]);
  });

  it("an offset does too", () => {
    openSketch([offset(25.4)]);
    const toInches = inMm(<ConstraintGlyphs basis={PLANE_BASES.XY} />);
    act(() =>
      useSketchStore.setState({ offsetDraft: { target: "a", edit: 0 } }),
    );
    toInches();
    expect(screen.getByTestId("offset-input")).toHaveValue("25.4");
    enter("offset-input");
    expect(sketch().constraints).toMatchObject([offset(25.4)]);
  });

  it("a corner's radius is the one that was typed", () => {
    const armCorner = vi.fn();
    act(() =>
      useSketchStore.setState({
        armCorner,
        corner: { op: "fillet", picks: ["a", "b"] },
      }),
    );
    const toInches = inMm(<ConstraintGlyphs basis={PLANE_BASES.XY} />);
    fireEvent.change(screen.getByTestId("corner-input"), {
      target: { value: "4" },
    });
    toInches();
    enter("corner-input");
    expect(armCorner).toHaveBeenCalledWith(4);
  });

  it("a distance mate is the one that was typed", () => {
    act(() =>
      useMateAuthoringStore.setState({
        tool: "distance",
        picks: [{}, {}] as never,
        value: 0,
      }),
    );
    const toInches = inMm(
      <MateHud submitError={null} submitting={false} onCommit={vi.fn()} />,
    );
    const cell = screen.getByTestId("mate-value");
    fireEvent.change(cell, { target: { value: "2" } });
    toInches();
    expect(cell).toHaveValue("2");
    fireEvent.change(cell, { target: { value: "25" } });
    expect(useMateAuthoringStore.getState().value).toBe(25);
  });

  it("a joint keeps every length it was opened with", () => {
    act(() =>
      useJointDialogStore.getState().openEdit("m", "Joint", joint(), "mm"),
    );
    const toInches = inMm(<Dialog />);
    toInches();
    expect(screen.getByTestId("joint-offset")).toHaveValue("25.4");
    expect(screen.getByTestId("joint-dialog")).toHaveTextContent("mm");
    const { draft, unit } = useJointDialogStore.getState();
    expect(parseJointDraft(draft, unit)).toMatchObject({
      parsed: { offset_mm: 25.4 },
    });
  });

  it("a move keeps the coordinates nobody touched", () => {
    const onPreview = vi.fn();
    const placement: Placement = {
      position: { x: 25.4, y: 50.8, z: 3 },
      orientation: { w: 1, x: 0, y: 0, z: 0 },
    };
    const toInches = inMm(
      <MoveInstancePanel
        instanceName="Plate"
        seed={1}
        placement={placement}
        mated={false}
        committing={false}
        okRef={{ current: null }}
        onPreview={onPreview}
        onCommit={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    toInches();
    fireEvent.change(screen.getByTestId("move-x"), { target: { value: "30" } });
    expect(onPreview).toHaveBeenLastCalledWith({
      ...placement,
      position: { ...placement.position, x: 30 },
    });
  });
});

/** 12.3456 read "12.35" and Enter stored it; 7.123456789012 has no inch text
 * that multiplies back to itself. */
const EXACT = [12.3456, 7.123456789012, 12.345678901234, 1 / 3];

describe.each(["mm", "in"] as const)("a stored number in %s", (unit) => {
  const draw = (children: ReactNode) =>
    render(<DocumentUnitProvider unit={unit}>{children}</DocumentUnitProvider>);

  it.each(EXACT)("dimension %d: Enter untouched writes nothing", (value) => {
    openSketch([distance(value)]);
    const before = sketch().constraints;
    draw(<ConstraintGlyphs basis={PLANE_BASES.XY} />);
    act(() => sketch().editDimension(0));
    enter("dimension-input");
    expect(sketch().dimensionEdit).toBeNull();
    expect(sketch().constraints).toBe(before);
    expect(sketch().revision).toBe(7);
  });

  it.each(EXACT)("dimension %d: naming it keeps the number", (value) => {
    openSketch([distance(value)]);
    draw(<ConstraintGlyphs basis={PLANE_BASES.XY} />);
    act(() => sketch().editDimension(0));
    fireEvent.change(screen.getByTestId("dimension-name"), {
      target: { value: "width" },
    });
    enter("dimension-input");
    expect(sketch().constraints[0]).toMatchObject({
      name: "width",
      value_mm: value,
    });
  });

  it.each(EXACT)(
    "reference %d set to drive keeps what it measures",
    (value) => {
      openSketch([{ ...distance(1), driving: false } as SketchConstraint]);
      act(() =>
        useSketchStore.setState({
          solvedFor: sketch().constraints,
          solvedDimensions: [
            { constraint_index: 0, driving: false, value_mm: value },
          ] as never,
        }),
      );
      draw(<ConstraintGlyphs basis={PLANE_BASES.XY} />);
      act(() => sketch().editDimension(0));
      fireEvent.click(screen.getByTestId("dimension-driving"));
      enter("dimension-input");
      const [now] = sketch().constraints;
      expect(now).toMatchObject({ value_mm: value });
      expect(now).not.toMatchObject({ driving: false });
    },
  );

  it.each([12.3456, 33.333333333333336, 45.00000000000001])(
    "angle %d: Enter untouched writes nothing",
    (value_deg) => {
      openSketch([
        {
          kind: "angle",
          a: "a",
          b: "b",
          value_deg,
          expression: null,
          name: null,
          driving: null,
        } as SketchConstraint,
      ]);
      const before = sketch().constraints;
      draw(<ConstraintGlyphs basis={PLANE_BASES.XY} />);
      act(() => sketch().editDimension(0));
      enter("dimension-input");
      expect(sketch().constraints).toBe(before);
      act(() => sketch().editDimension(0));
      fireEvent.change(screen.getByTestId("dimension-name"), {
        target: { value: "slope" },
      });
      enter("dimension-input");
      expect(sketch().constraints[0]).toMatchObject({ value_deg });
    },
  );

  it.each(EXACT)("offset %d: Enter untouched writes nothing", (value) => {
    openSketch([{ ...offset(value), expression: "wall" } as SketchConstraint]);
    const before = sketch().constraints;
    draw(<ConstraintGlyphs basis={PLANE_BASES.XY} />);
    const open = () =>
      act(() =>
        useSketchStore.setState({ offsetDraft: { target: "a", edit: 0 } }),
      );
    open();
    enter("offset-input");
    expect(sketch().constraints).toBe(before);
    expect(sketch().revision).toBe(7);
    // Flipped, it is still this distance and this formula.
    open();
    fireEvent.click(screen.getByTestId("offset-flip"));
    enter("offset-input");
    expect(sketch().constraints[0]).toMatchObject({
      value_mm: value,
      expression: "wall",
      flip: true,
    });
  });

  it.each(EXACT)("joint at %d: every untouched field is as stored", (value) => {
    const stored = joint({
      offset_mm: -value,
      angle_deg: value,
      limits: {
        rot_min_deg: -value,
        rot_max_deg: 100 + value,
        lin_min_mm: value,
        lin_max_mm: 100 + value,
      },
      value: { rot_deg: value / 7, lin_mm: value * 3 },
    });
    act(() =>
      useJointDialogStore.getState().openEdit("m", "Joint", stored, unit),
    );
    const { draft, opened } = useJointDialogStore.getState();
    expect(parseJointDraft(draft, unit, opened)).toEqual({
      ok: true,
      parsed: {
        offset_mm: stored.offset_mm,
        angle_deg: stored.angle_deg,
        limits: stored.limits,
        value: stored.value,
      },
    });
  });

  it.each(EXACT)("move from %d: only the cell typed in changes", (value) => {
    const onPreview = vi.fn();
    const placement: Placement = {
      position: { x: value, y: -value, z: value / 7 },
      orientation: degreesToOrientation(value, 0, value),
    };
    draw(
      <MoveInstancePanel
        instanceName="Plate"
        seed={1}
        placement={placement}
        mated={false}
        committing={false}
        okRef={{ current: null }}
        onPreview={onPreview}
        onCommit={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const type = (cell: string, text: string) =>
      fireEvent.change(screen.getByTestId(`move-${cell}`), {
        target: { value: text },
      });
    const was = screen.getByTestId<HTMLInputElement>("move-rz").value;
    type("x", "0");
    expect(onPreview).toHaveBeenLastCalledWith({
      ...placement,
      position: { ...placement.position, x: 0 },
    });
    // An angle typed and put back is the orientation it was.
    type("rz", "10");
    type("rz", was);
    expect(onPreview).toHaveBeenLastCalledWith({
      ...placement,
      position: { ...placement.position, x: 0 },
    });
  });
});
