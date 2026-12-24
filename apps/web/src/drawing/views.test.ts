import { describe, expect, it } from "vitest";

import { rowKey, viewKey, viewRowsByKey } from "./views";

const row = (id: string, projection: "front" | "top" | "section") => ({
  id,
  projection,
});

describe("viewRowsByKey", () => {
  it("indexes a standard view by its projection", () => {
    const rows = viewRowsByKey([row("v-front", "front"), row("v-top", "top")]);
    expect(rows.get("front")?.id).toBe("v-front");
    expect(rows.get("top")?.id).toBe("v-top");
    expect(rows.size).toBe(2);
  });

  it("keeps every section apart, so a drag moves the one it grabbed", () => {
    const rows = viewRowsByKey([row("a", "section"), row("b", "section")]);
    expect(rows.get(viewKey("section", "a"))?.id).toBe("a");
    expect(rows.get(viewKey("section", "b"))?.id).toBe("b");
    expect(rows.size).toBe(2);
  });

  it("keeps the first row when a legacy sheet repeats a projection", () => {
    const rows = viewRowsByKey([row("one", "front"), row("two", "front")]);
    expect(rows.get("front")?.id).toBe("one");
  });

  it("keys a standard view by projection whatever id it carries", () => {
    expect(rowKey(row("v-front", "front"))).toBe(viewKey("front"));
  });
});
