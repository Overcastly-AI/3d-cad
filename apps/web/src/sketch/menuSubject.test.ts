import { beforeEach, describe, expect, it } from "vitest";

import { lendSelection } from "./menuSelection";
import { type SketchAsk, sketchSubject } from "./menuSubject";
import { DATUM_X_AXIS_ID } from "./datum";
import type { SketchPick } from "./pick";
import { useSketchStore } from "./store";

const line = (id: string, y: number) => ({
  id,
  kind: "line" as const,
  start: { x: 10, y },
  end: { x: 50, y },
  construction: false,
});
const pick = (id: string): SketchPick => ({ kind: "entity", id });
const at = (x: number, y: number): SketchAsk => ({
  from: "pointer",
  point: { x, y },
  toleranceMm: 2,
});
const ask = (question: SketchAsk) =>
  sketchSubject(question, useSketchStore.getState());

beforeEach(() => {
  useSketchStore.setState({
    entities: [line("e1", 10), line("e2", 30), line("e3", 50)],
    constraints: [{ kind: "horizontal", entity: "e1" }] as never,
    selection: [pick("e1"), pick("e2")],
    selectedConstraint: null,
  });
});

describe("what a right-click in a sketch is about", () => {
  it("is the whole selection when the thing is part of it", () => {
    expect(ask(at(30, 10))).toMatchObject({
      kind: "picks",
      picks: [pick("e1"), pick("e2")],
    });
  });

  it("is the thing alone when it is not", () => {
    expect(ask(at(30, 50))).toMatchObject({
      kind: "picks",
      picks: [pick("e3")],
    });
  });

  it("is the line right under the pointer, not a selected one close by", () => {
    useSketchStore.setState({
      entities: [line("e1", 10), line("e2", 11.5)],
      selection: [pick("e1"), pick("e3")],
      tool: "select",
    });
    const subject = ask(at(30, 11.5));
    expect(subject).toMatchObject({ kind: "picks", picks: [pick("e2")] });
    // The same thing a left click there takes.
    useSketchStore.getState().selectAt({ x: 30, y: 11.5 }, 2);
    expect(useSketchStore.getState().selection).toEqual([pick("e2")]);
    // And the selected one when IT is the nearest.
    useSketchStore.setState({ selection: [pick("e1"), pick("e3")] });
    expect(ask(at(30, 10.2))).toMatchObject({
      picks: [pick("e1"), pick("e3")],
    });
  });

  describe("among things on top of each other, is the one clicked through to", () => {
    const upright = {
      ...line("e2", 10),
      start: { x: 50, y: 10 },
      end: { x: 50, y: 40 },
    };
    const long = { ...line("e2", 10), start: { x: 20, y: 10 } };
    it.each([
      ["two lines in one place", line("e2", 10), 30, 10],
      ["partly overlapping lines", long, 33, 10.4],
      ["two ends at a corner", upright, 50, 10],
    ])("%s", (_name, second, x, y) => {
      useSketchStore.setState({
        entities: [line("e1", 10), second],
        selection: [],
        tool: "select",
      });
      const click = () => {
        useSketchStore.getState().selectAt({ x, y }, 2);
        return useSketchStore.getState().selection;
      };
      const once = click();
      expect(ask(at(x, y))).toMatchObject({ picks: once });
      const twice = click();
      expect(twice).not.toEqual(once);
      expect(ask(at(x, y))).toMatchObject({ picks: twice });
    });
  });

  it("is empty space away from the ink, and on an axis nobody selected", () => {
    expect(ask(at(90, 90))).toEqual({ kind: "empty" });
    expect(ask(at(30, 0))).toEqual({ kind: "empty" });
    useSketchStore.setState({ selection: [pick(DATUM_X_AXIS_ID)] });
    expect(ask(at(30, 0)).kind).toBe("picks");
  });

  it("is the mark, or from the keyboard the selection", () => {
    expect(ask({ from: "mark", index: 0 })).toEqual({
      kind: "constraint",
      index: 0,
    });
    expect(ask({ from: "keyboard" }).kind).toBe("picks");
    useSketchStore.setState({ selection: [] });
    expect(ask({ from: "keyboard" })).toEqual({ kind: "empty" });
  });
});

describe("the selection while the menu is open", () => {
  it("is the thing, and the old one comes back", () => {
    const before = useSketchStore.getState().selection;
    const restore = lendSelection(ask(at(30, 50)));
    expect(useSketchStore.getState().selection).toEqual([pick("e3")]);
    restore();
    expect(useSketchStore.getState().selection).toEqual(before);
  });
});
