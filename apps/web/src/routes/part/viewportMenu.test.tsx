import { describe, expect, it, vi } from "vitest";

import type { CommandEntry } from "../../shortcuts/commandSearch";
import {
  commandEntries,
  PART_COMMANDS,
  viewActions,
} from "../../shortcuts/commands";
import { lastFirst } from "../../shortcuts/lastCommand";
import type { OpenEditor } from "./openEditor";
import { editorCommand } from "./lastPartCommand";
import {
  emptySpaceMenu,
  faceMenu,
  type PartMenu,
  type ViewportMenuInput,
} from "./viewportMenu";

const run = vi.fn();
const NEEDS = { run, unavailable: "needs a body" };

const commands = (body: boolean): CommandEntry[] =>
  commandEntries(PART_COMMANDS, {
    sketch: { run },
    plane: { run },
    hole: body ? { run } : NEEDS,
    measure: body ? { run } : NEEDS,
    section: body ? { run } : NEEDS,
    appearance: body ? { run } : NEEDS,
    ...viewActions(),
  });

const input = (over: Partial<ViewportMenuInput> = {}): ViewportMenuInput => ({
  commands: commands(true),
  last: null,
  projection: "orthographic",
  sectioning: false,
  showAll: null,
  renderView: run,
  picker: { openMaterial: run, openAppearance: run },
  ...over,
});

const labels = (menu: PartMenu) =>
  menu.sections.flatMap((section) => section.items.map((item) => item.label));
const find = (menu: PartMenu, label: string) =>
  menu.sections
    .flatMap((section) => section.items)
    .find((item) => item.label === label);

describe("right-click on empty space in a part", () => {
  it("lists the map's rows in the map's order", () => {
    const menu = emptySpaceMenu(input({ showAll: run }));
    expect(labels(menu)).toEqual([
      "New sketch",
      "Plane",
      "Material",
      "Appearance",
      "Fit",
      "Home",
      "Section view",
      "Show all",
      "Render this view",
      "More",
    ]);
    expect(find(menu, "More")?.submenu?.map((item) => item.label)).toEqual([
      "Front",
      "Top",
      "Right",
      "Isometric",
      "Perspective",
    ]);
  });

  it("keeps a blocked row, with the reason, and drops Show all", () => {
    const menu = emptySpaceMenu(input({ commands: commands(false) }));
    expect(find(menu, "Section view")).toMatchObject({
      disabled: true,
      disabledReason: "Needs a body",
    });
    expect(labels(menu)).not.toContain("Show all");
  });

  it("repeats the last command, in place of its own row", () => {
    expect(labels(emptySpaceMenu(input({ last: "hole" })))[0]).toBe(
      "Repeat Hole",
    );
    const sketch = labels(emptySpaceMenu(input({ last: "sketch" })));
    expect(sketch[0]).toBe("Repeat Sketch");
    expect(sketch).not.toContain("New sketch");
  });

  it("does not repeat a command that cannot start", () => {
    const menu = emptySpaceMenu(
      input({ last: "hole", commands: commands(false) }),
    );
    expect(labels(menu)[0]).toBe("New sketch");
  });

  it("offers to turn a section view off, and does not call that a repeat", () => {
    const menu = emptySpaceMenu(input({ last: "section", sectioning: true }));
    expect(labels(menu)).toContain("Turn section view off");
    expect(labels(menu)).not.toContain("Repeat Section view");
  });

  it("has only the view rows while a command is open", () => {
    const views = commandEntries(PART_COMMANDS, viewActions());
    expect(
      labels(
        emptySpaceMenu(
          input({ commands: views, picker: null, renderView: null }),
        ),
      ),
    ).toEqual(["Fit", "Home", "More"]);
  });
});

describe("right-click on a face", () => {
  it("names it and sketches on that face", () => {
    const sketchHere = vi.fn();
    const menu = faceMenu(input(), { sketchHere, colorFace: run });
    expect(menu.heading?.label).toBe("Face");
    find(menu, "New sketch here")?.onSelect();
    expect(sketchHere).toHaveBeenCalledOnce();
  });

  it("leaves the sketch out on a round face", () => {
    const menu = faceMenu(input(), { sketchHere: null, colorFace: run });
    expect(labels(menu)).toEqual([
      "Measure",
      "Color this face",
      "Material",
      "Appearance",
      "More",
    ]);
  });
});

describe("the last command", () => {
  it("is what an editor was opened to create, not an edit", () => {
    const editor = (mode: string) =>
      ({ kind: "sketch3d", mode }) as unknown as OpenEditor;
    expect(editorCommand(editor("create"))).toBe("sketch-3d");
    expect(editorCommand(editor("edit"))).toBeNull();
  });

  it("leads the search", () => {
    const listed = lastFirst(commands(true), "hole");
    expect(listed[0]?.id).toBe("hole");
    expect(listed).toHaveLength(commands(true).length);
  });
});
