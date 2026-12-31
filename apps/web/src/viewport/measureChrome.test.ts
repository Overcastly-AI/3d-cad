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

describe("what a fit keeps clear beside a rail", () => {
  const view = () => {
    const node = document.createElement("div");
    node.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 800);
    return node;
  };
  const card = layout.editorCardWidth;

  it("is a tool's card, before and while one is open", () => {
    for (const width of [layout.inspectorWidth, card]) {
      document.body.replaceChildren();
      box("rail-left", 8, width);
      box("rail-right", 1432 - width, width);
      const { obstructions } = measureChrome(view(), "fit");
      expect(obstructions).toMatchObject([
        { side: "left", x: 8, width: card },
        { side: "right", x: 1432 - card, width: card },
      ]);
    }
  });

  it("is the rail itself when its panel is shut, or wider than a card", () => {
    box("rail-left", 8, 120);
    box("rail-right", 952, 480);
    const { obstructions } = measureChrome(view(), "fit");
    expect(obstructions.map((o) => o.width)).toEqual([120, 480]);
  });

  it("is not what covers the view now", () => {
    box("rail-left", 8, layout.inspectorWidth);
    expect(measureChrome(view()).obstructions[0]?.width).toBe(
      layout.inspectorWidth,
    );
  });
});
