// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { commandEntries, PART_COMMANDS } from "../../shortcuts/commands";
import { publishCommands } from "../../shortcuts/workspaceCommands";
import { useSketchStore } from "../../sketch/store";
import type { MenuRequest } from "../../viewport/useMenuGesture";
import { bodyProbe } from "../../viewport/bodyProbe";
import { useViewportMenu } from "./useViewportMenu";

type Params = Parameters<typeof useViewportMenu>[0];

const PARAMS: Params = {
  mode: "off",
  finishSketch: vi.fn(),
  command: null,
  cancelCommand: vi.fn(),
  escapeTaken: false,
  cancelPlanePick: vi.fn(),
  measuring: false,
  sectioning: false,
  onScreen: true,
  hasBody: true,
  sketchableFace: () => null,
  onMenuFace: vi.fn(),
  sketchOnFace: vi.fn(),
  selectedFace: null,
  colorFace: vi.fn(),
  picker: { openOn: vi.fn() },
};
const flat = (index: number) =>
  ({ index, planar: true, signature: {} }) as ReturnType<
    Params["sketchableFace"]
  >;
const round = (index: number) =>
  ({ index, planar: false, signature: null }) as unknown as ReturnType<
    typeof flat
  >;

const commands = (unavailable: string | null, sketch = vi.fn()) =>
  publishCommands(
    commandEntries(PART_COMMANDS, {
      sketch: { run: sketch, unavailable },
      section: { run: vi.fn(), unavailable: unavailable ?? "needs a body" },
    }),
  );

let ask: (request?: Partial<MenuRequest>) => void;
function Host(props: Partial<Params>) {
  const { openViewportMenu, viewportMenu } = useViewportMenu({
    ...PARAMS,
    ...props,
  });
  ask = (request = {}) =>
    act(() =>
      openViewportMenu({ x: 5, y: 5, target: null, from: "mouse", ...request }),
    );
  return viewportMenu;
}

beforeEach(() => {
  useSketchStore.getState().exit();
  commands(null);
});
afterEach(() => {
  bodyProbe.current = null;
  cleanup();
});

it("rows follow the part while the menu is open", () => {
  const sketch = vi.fn();
  commands("loading the part");
  render(<Host />);
  ask();
  const row = () => screen.getByTestId("ctx-new-sketch");
  expect(row()).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByTestId("ctx-section")).toHaveTextContent("Loading");

  act(() => commands(null, sketch));
  expect(row()).not.toHaveAttribute("aria-disabled");
  expect(screen.getByTestId("ctx-section")).toHaveTextContent("Needs a body");
  act(() => row().click());
  expect(sketch).toHaveBeenCalledOnce();
  expect(screen.queryByRole("menu")).toBeNull();
});

it("closes when what it was about is over", () => {
  const { rerender } = render(<Host command="Fillet" />);
  ask();
  expect(screen.getByRole("menu", { name: "Fillet" })).toBeInTheDocument();
  rerender(<Host command={null} />);
  expect(screen.queryByRole("menu")).toBeNull();
});

it("from the keyboard, New sketch here sits on the flat face it names", () => {
  const sketchOnFace = vi.fn();
  render(
    <Host
      selectedFace={flat(3)}
      sketchableFace={flat}
      sketchOnFace={sketchOnFace}
    />,
  );
  ask({ from: "keyboard" });
  act(() => screen.getByTestId("ctx-sketch-here").click());
  expect(sketchOnFace).toHaveBeenCalledWith(flat(3));
});

it.each(["mouse", "keyboard"] as const)(
  "offers no New sketch here on a round face: %s",
  (from) => {
    bodyProbe.current = () => ({ face: 4, bodyFace: 4 });
    render(<Host selectedFace={round(4)} />);
    ask({ from });
    // It IS about the face, so the row is left out and not merely elsewhere.
    expect(screen.getByRole("menu", { name: "Face" })).toBeInTheDocument();
    expect(screen.queryByTestId("ctx-sketch-here")).toBeNull();
  },
);

it.each([
  ["a face", { face: 7, bodyFace: 7 }, true, { under: 7 }],
  ["a cut face", { face: null, bodyFace: 5 }, true, { under: 5 }],
  [
    "a body that is not known",
    { face: null, bodyFace: null },
    true,
    { bodies: [] },
  ],
  [
    "a mesh that is being replaced",
    { face: 7, bodyFace: 7 },
    false,
    { bodies: [] },
  ],
  ["empty space", null, true, {}],
] as const)("Material is about what is under the pointer: %s", (...row) => {
  const [, hit, onScreen, target] = row;
  const probe = vi.fn(() => hit);
  bodyProbe.current = probe;
  const openOn = vi.fn();
  render(<Host onScreen={onScreen} picker={{ openOn }} />);
  ask({ x: 30, y: 40 });
  expect(probe).toHaveBeenCalledWith(30, 40);
  act(() => screen.getByTestId("ctx-material").click());
  expect(openOn).toHaveBeenCalledWith("material", target);
});
