/**
 * AssemblyBrowser: what each row says, what a click asks for, and that nothing
 * is claimed of a joint while the solve on screen is of an older graph. The
 * whole page is driven in `e2e/assembly-tree.spec.ts`.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  EvaluateAssemblyResult,
  EvaluatedInstance,
  InstanceResponse,
  MateResponse,
} from "../../api/assemblies";
import { componentGroups } from "../../assembly/assemblyTree";
import { innerParts, NO_INNER_PARTS } from "../../assembly/innerParts";
import { useAssemblyBrowserStore } from "../../features/assemblyBrowserStore";
import type { AssemblySolve } from "../../features/assemblySolve";
import { AssemblyBrowser, type AssemblyBrowserProps } from "./AssemblyBrowser";

const instance = (id: string, name: string, grounded = false) =>
  ({
    id,
    name,
    grounded,
    ref_document_id: name.replace(/ <\d+>$/, ""),
    ref_document_kind: "part",
  }) as InstanceResponse;

const INSTANCES = [
  instance("base", "Base <1>", true),
  instance("f1", "Foot <1>"),
  instance("f2", "Foot <2>"),
  instance("s1", "ISO 4762 M6 x 20 <1>"),
];
const MATE = {
  id: "m1",
  mate: {
    type: "joint",
    motion: "revolute",
    a: { instance_id: "base" },
    b: { instance_id: "f1" },
  },
} as unknown as MateResponse;

const SOLVED = {
  stale: false,
  activity: "idle",
  status: "well_constrained",
  diagnosis: null,
  mateErrors: [],
  failedRows: [],
  incompleteRows: [],
  subFaults: [],
  patternStates: [],
} as AssemblySolve;

function show(more: Partial<AssemblyBrowserProps> = {}) {
  const props: AssemblyBrowserProps = {
    name: "Unit",
    loaded: true,
    error: null,
    groups: componentGroups(INSTANCES, (i) => i.name.startsWith("ISO")),
    instances: INSTANCES,
    mates: [MATE],
    patterns: [],
    mirrors: [],
    componentName: (id) => INSTANCES.find((i) => i.id === id)?.name ?? "",
    solve: SOLVED,
    patternStates: new Map(),
    mirrorStates: new Map(),
    jointsFailed: false,
    freedoms: new Map(),
    // All of them, so a row says "linked" only where a test is about that.
    ownParts: new Set(INSTANCES.map((i) => i.ref_document_id)),
    unmade: new Map(),
    componentOf: (id) => id,
    inner: NO_INNER_PARTS,
    innerMissing: null,
    clashingInside: { measured: new Set(), unverifiedOnly: new Set() },
    modeInside: () => "solid",
    onToggleInside: vi.fn(),
    onRename: vi.fn(),
    outOfDate: new Set(),
    clashing: new Set(),
    unverified: new Set(),
    failedByComponent: new Map(),
    subFaults: [],
    shortScrews: new Map(),
    visibility: {},
    selectedInstanceId: null,
    menuKey: null,
    commandOpen: false,
    onSelect: vi.fn(),
    onEdit: vi.fn(),
    onRemove: vi.fn(),
    onToggleView: vi.fn(),
    onMenu: vi.fn(),
    ...more,
  };
  return { ...render(<AssemblyBrowser {...props} />), props };
}

const row = (name: string) => screen.getByRole("treeitem", { name });
const names = () =>
  screen.getAllByRole("treeitem").map((r) => r.getAttribute("aria-label"));

beforeEach(() => {
  useAssemblyBrowserStore.setState({ assemblyId: null });
  useAssemblyBrowserStore.getState().setAssembly("a1");
});

describe("AssemblyBrowser", () => {
  it("lists copies once and fasteners apart, and says each row's state", () => {
    show({ freedoms: new Map([["f2", 6]]), outOfDate: new Set(["base"]) });
    expect(names()).toEqual([
      "Components, 4",
      "Base, grounded, out of date",
      "Foot, 2 of them, some under-constrained",
      "Fasteners, 1",
      "Joints, 1",
      "Revolute 1, J1, between Base <1>, Foot <1>",
    ]);
    fireEvent.click(row("Foot, 2 of them, some under-constrained"));
    expect(row("Foot <2>, under-constrained")).toBeInTheDocument();
  });

  it("marks what is linked, also where everything is", () => {
    show({ ownParts: new Set(["Base"]) });
    expect(row("Base, grounded")).toBeInTheDocument();
    expect(row("Foot, 2 of them, linked")).toBeInTheDocument();
    fireEvent.click(row("Foot, 2 of them, linked"));
    expect(screen.getByTestId("instance-linked-f2")).toHaveAttribute(
      "title",
      "Linked: it has a file of its own",
    );
    expect(screen.queryByTestId("instance-linked-base")).toBeNull();
    cleanup();
    show({ ownParts: new Set() });
    expect(row("Base, grounded, linked")).toBeInTheDocument();
  });

  it("says a new component is empty, and no more than that", () => {
    show({ ownParts: new Set(["Base"]), unmade: new Map([["Base", "Empty"]]) });
    expect(row("Base, empty, grounded")).toHaveTextContent("Empty");
  });

  it("says a part with only a sketch has nothing solid yet, and not in red", () => {
    show({ unmade: new Map([["Base", "Nothing solid yet"]]) });
    expect(row("Base, nothing solid yet, grounded")).toHaveTextContent(
      "Nothing solid yet",
    );
    expect(screen.queryByTitle("Failed")).toBeNull();
  });

  it("tells copies apart when each has its own row", () => {
    show({
      groups: componentGroups(
        INSTANCES,
        (i) => i.name.startsWith("ISO"),
        undefined,
        undefined,
        false,
      ),
    });
    expect(names().slice(0, 5)).toEqual([
      "Components, 4",
      "Base, grounded",
      "Foot <1>",
      "Foot <2>",
      "Fasteners, 1",
    ]);
  });

  it("says what is wrong with a screw while its rows are folded away", () => {
    show({ shortScrews: new Map([["s1", 0.4]]) });
    expect(row("Fasteners, 1, failed")).toBeInTheDocument();
    expect(screen.getAllByTestId("instance-short-s1")).toHaveLength(1);
    fireEvent.click(row("Fasteners, 1, failed"));
    expect(screen.getAllByTestId("instance-short-s1")).toHaveLength(1);
  });

  it("claims no fault of a joint until the solve is of this graph", () => {
    const failed = {
      ...SOLVED,
      mateErrors: [{ mate_id: "m1" }],
    } as unknown as AssemblySolve;
    const { unmount } = show({ solve: failed });
    expect(screen.getByTestId("mate-row")).toHaveAttribute(
      "data-mate-state",
      "unresolved",
    );
    unmount();
    show({ solve: { ...SOLVED, stale: true, activity: "solving" } });
    expect(screen.getByTestId("mate-row")).toHaveAttribute(
      "data-mate-state",
      "pending",
    );
    expect(screen.queryByText("unresolved")).toBeNull();
  });

  it("opens what holds a component picked elsewhere", () => {
    show({ selectedInstanceId: "s1" });
    expect(row("ISO 4762 M6 x 20, fastener")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("edits on a double-click, but not from under an open command", () => {
    const { props, unmount } = show();
    fireEvent.doubleClick(row("Base, grounded"));
    expect(props.onEdit).toHaveBeenCalledWith({
      is: "component",
      instance: INSTANCES[0],
    });
    unmount();
    const { props: busy } = show({ commandOpen: true });
    fireEvent.doubleClick(row("Base, grounded"));
    fireEvent.keyDown(row("Base, grounded"), { key: "Enter" });
    expect(busy.onEdit).not.toHaveBeenCalled();
  });

  it("keeps the single relations under a heading of their own", () => {
    const relation = {
      id: "m2",
      mate: {
        type: "concentric",
        a: { instance_id: "base" },
        b: { instance_id: "f2" },
      },
    } as unknown as MateResponse;
    show({ mates: [MATE, relation] });
    expect(names().slice(-4)).toEqual([
      "Joints, 1",
      "Revolute 1, J1, between Base <1>, Foot <1>",
      "Mates, 1",
      "Concentric, M1, between Base <1>, Foot <2>",
    ]);
  });

  it("says by how much a component can still move", () => {
    show({
      freedoms: new Map([
        ["f1", 1],
        ["f2", 1],
        ["base", null],
      ]),
    });
    expect(screen.getByTestId("instance-loose-base")).toHaveAttribute(
      "title",
      expect.stringMatching(/^Can still move: how far depends/),
    );
    expect(
      screen.getByTitle("All can still move: 1 degree of freedom each"),
    ).toBeInTheDocument();
  });

  it("lights the two components of a joint that is picked", () => {
    show();
    fireEvent.click(row("Revolute 1, J1, between Base <1>, Foot <1>"));
    expect(useAssemblyBrowserStore.getState().pickedIds).toEqual([
      "base",
      "f1",
    ]);
  });

  it("deletes all the copies only once they are what is selected", () => {
    const { props } = show();
    const foot = row("Foot, 2 of them");
    fireEvent.keyDown(foot, { key: "Delete" });
    expect(props.onRemove).not.toHaveBeenCalled();
    const key = foot.dataset["rowKey"] as string;
    act(() => useAssemblyBrowserStore.getState().pick(key, ["f1", "f2"]));
    fireEvent.keyDown(foot, { key: "Delete" });
    expect(props.onRemove).toHaveBeenCalledWith(
      expect.objectContaining({ is: "copies", key }),
    );
  });

  it("renames with F2, against the whole name the field opened on", () => {
    const { props } = show({ selectedInstanceId: "base" });
    fireEvent.keyDown(row("Base, grounded"), { key: "F2" });
    const field = screen.getByTestId("instance-rename");
    expect(field).toHaveValue("Base");
    fireEvent.change(field, { target: { value: " Plate " } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(props.onRename).toHaveBeenCalledExactlyOnceWith(
      "base",
      "Base <1>",
      "Plate",
    );
    fireEvent.keyDown(row("Base, grounded"), { key: "F2" });
    fireEvent.keyDown(screen.getByTestId("instance-rename"), { key: "Enter" });
    expect(props.onRename).toHaveBeenCalledTimes(1);
  });

  describe("keys act on what is lit, wherever the keyboard is", () => {
    const base = () => row("Base, grounded");

    it("Delete takes the lit component, not the row with the keyboard", () => {
      const { props } = show({ selectedInstanceId: "f2" });
      act(() => base().focus());
      fireEvent.keyDown(base(), { key: "Delete" });
      expect(props.onRemove).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          is: "component",
          instance: expect.objectContaining({ id: "f2" }) as unknown,
        }),
      );
    });

    it("does nothing with nothing lit", () => {
      const { props } = show();
      act(() => base().focus());
      for (const key of ["Delete", "Backspace", "F2"])
        fireEvent.keyDown(base(), { key });
      expect(props.onRemove).not.toHaveBeenCalled();
      expect(screen.queryByTestId("instance-rename")).toBeNull();
    });

    it("F2 names the lit component", () => {
      show({ selectedInstanceId: "f2" });
      act(() => base().focus());
      fireEvent.keyDown(base(), { key: "F2" });
      expect(screen.getByTestId("instance-rename")).toHaveValue("Foot <2>");
    });

    it("V hides the lit component", () => {
      const { props } = show({ selectedInstanceId: "f2" });
      act(() => base().focus());
      fireEvent.keyDown(base(), { key: "ArrowUp" });
      fireEvent.keyDown(base(), { key: "v" });
      expect(props.onToggleView).toHaveBeenCalledExactlyOnceWith(["f2"]);
    });

    it("Delete takes the copies that were picked and still exist", () => {
      const { props } = show();
      const foot = row("Foot, 2 of them");
      const key = foot.dataset["rowKey"] as string;
      // One was deleted by another window; f2 was added by one.
      act(() => useAssemblyBrowserStore.getState().pick(key, ["f1", "gone"]));
      fireEvent.keyDown(foot, { key: "Delete" });
      const thing = vi.mocked(props.onRemove).mock.calls[0]?.[0];
      expect(
        thing?.is === "copies" ? thing.instances.map((i) => i.id) : thing,
      ).toEqual(["f1"]);
    });

    it("a menu from the 3D view leaves the keyboard where it was", async () => {
      const { props, rerender } = show();
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      const key = base().dataset["rowKey"] as string;
      rerender(<AssemblyBrowser {...props} menuKey={key} />);
      rerender(<AssemblyBrowser {...props} menuKey={null} />);
      await act(frame);
      expect(document.body).toHaveFocus();
      // One opened on the row gives the keyboard back to it.
      fireEvent.keyDown(base(), { key: "F10", shiftKey: true });
      act(() => base().blur());
      rerender(<AssemblyBrowser {...props} menuKey={key} />);
      rerender(<AssemblyBrowser {...props} menuKey={null} />);
      await act(frame);
      expect(base()).toHaveFocus();
    });
  });
});

describe("a sub-assembly opened in place", () => {
  const leaf = (id: string, name: string) =>
    ({
      instance_id: id,
      name,
      part_key: `${name.replace(/ <.*/, "")}@tip`,
    }) as EvaluatedInstance;
  const assembly = (id: string, name: string, instances: EvaluatedInstance[]) =>
    ({
      ...leaf(id, name),
      sub_assembly: { assembly_id: `doc-${id}`, instances },
    }) as unknown as EvaluatedInstance;
  const REQUEST = {
    instances: [
      assembly("w1", "Wheel <1>", [
        leaf("rim", "Rim <1>"),
        assembly("hub", "Hub <1>", [leaf("axle", "Axle <1>")]),
      ]),
    ],
  };
  const SOLVE = {
    instances: [
      { instance_id: "occ-rim", path: ["w1", "rim"] },
      { instance_id: "occ-axle", path: ["w1", "hub", "axle"] },
    ],
  } as unknown as EvaluateAssemblyResult;
  const inner = innerParts(REQUEST, SOLVE);
  const wheel = {
    ...instance("w1", "Wheel <1>"),
    ref_document_kind: "assembly",
  } as InstanceResponse;
  const showWheel = (more: Partial<AssemblyBrowserProps> = {}) =>
    show({
      inner,
      instances: [wheel],
      groups: componentGroups([wheel], () => false),
      mates: [],
      ...more,
    });
  const open = (name: string) =>
    fireEvent.keyDown(row(name), { key: "ArrowRight" });

  it("lists its own components, a level at a time", () => {
    showWheel();
    expect(names().slice(0, 2)).toEqual([
      "Components, 1",
      "Wheel, sub-assembly, linked",
    ]);
    open("Wheel, sub-assembly, linked");
    expect(names().slice(1, 4)).toEqual([
      "Wheel, sub-assembly, linked",
      "Rim",
      "Hub, sub-assembly",
    ]);
    open("Hub, sub-assembly");
    expect(row("Axle")).toHaveAttribute("aria-level", "4");
  });

  it("picks the part and not the sub-assembly, and Delete asks about that part", () => {
    const { props } = showWheel();
    open("Wheel, sub-assembly, linked");
    fireEvent.click(row("Rim"));
    expect(props.onSelect).toHaveBeenLastCalledWith(null);
    expect(row("Rim")).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(row("Rim"), { key: "Delete" });
    expect(props.onRemove).toHaveBeenCalledTimes(1);
    expect(props.onRemove).toHaveBeenCalledWith({
      is: "inner",
      row: inner.rows(["w1"])[0],
    });
  });

  it("opens down to a part picked in the 3D view, and to one a search finds", () => {
    const { unmount } = showWheel();
    act(() =>
      useAssemblyBrowserStore
        .getState()
        .pick(inner.drawnAs("occ-axle")?.key ?? ""),
    );
    expect(row("Axle")).toHaveAttribute("aria-selected", "true");
    unmount();
    useAssemblyBrowserStore.setState({ open: new Map() });
    showWheel();
    act(() => useAssemblyBrowserStore.getState().setQuery("axle"));
    expect(row("Axle")).toBeInTheDocument();
    expect(screen.queryByRole("treeitem", { name: "Rim" })).toBeNull();
  });

  it("says it is still being read, or why it cannot be", () => {
    const { unmount } = showWheel({ inner: NO_INNER_PARTS, innerMissing: "" });
    open("Wheel, sub-assembly, linked");
    expect(screen.getByTestId("inner-empty")).toHaveTextContent("Loading…");
    unmount();
    showWheel({ inner: NO_INNER_PARTS, innerMissing: "Not found." });
    expect(screen.getByTestId("inner-empty")).toHaveTextContent("Not found.");
  });
});
