// @vitest-environment jsdom
import { layout } from "@loft/design/tokens";
import { afterEach, describe, expect, it } from "vitest";

import { measureChrome } from "./fitFraming";

afterEach(() => document.body.replaceChildren());

function box(name: string, x: number, width: number): HTMLElement {
  const node = document.createElement("div");
  node.dataset["viewportChrome"] = name;
  node.getBoundingClientRect = () => new DOMRect(x, 0, width, 600);
  document.body.append(node);
  return node;
}

describe("what a fit reads of an open rail", () => {
  const view = () => {
    const node = document.createElement("div");
    node.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 800);
    return node;
  };
  const panel = layout.inspectorWidth;
  const card = layout.editorCardWidth;
  const widths = (what: "boxes" | "panels" | "cards") =>
    measureChrome(view(), what).obstructions.map((o) => o.width);

  it("is the same before and while a tool is open", () => {
    const rail = box("rail-left", 8, panel);
    expect([widths("panels"), widths("cards")]).toEqual([[panel], [card]]);

    rail.innerHTML = "<div data-rail-seat><div data-editor-card></div></div>";
    rail.getBoundingClientRect = () => new DOMRect(8, 0, card, 600);
    expect([widths("panels"), widths("cards")]).toEqual([[panel], [card]]);
    expect(widths("boxes")).toEqual([card]);
  });

  it("ends at the frame's side on the right too", () => {
    box("rail-right", 1432 - panel, panel);
    expect(measureChrome(view(), "cards").obstructions).toMatchObject([
      { side: "right", x: 1432 - card, width: card },
    ]);
  });

  it("is the rail itself when its panel is shut, or wider than a card", () => {
    box("rail-left", 8, 120);
    box("rail-right", 952, 480);
    expect(widths("cards")).toEqual([120, 480]);
  });
});
