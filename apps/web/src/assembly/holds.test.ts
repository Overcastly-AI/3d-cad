import { describe, expect, it } from "vitest";

import { assemblyHolds, takesAlong } from "./holds";

const holds = (component_count: number, linked_count: number) =>
  assemblyHolds({ component_count, linked_count });
const parts = (...names: string[]) => names.map((name) => ({ id: name, name }));

describe("what an assembly holds", () => {
  it("counts its components and how many are linked", () => {
    expect(holds(0, 0)).toBeNull();
    expect(holds(1, 0)).toBe("1 component");
    expect(holds(7, 1)).toBe("7 components, 1 linked");
    expect(holds(113, 113)).toBe("113 components, all linked");
    expect(holds(1, 1)).toBe("1 component, 1 linked");
  });

  it("names the parts a delete takes along", () => {
    expect(takesAlong(undefined)).toBeNull();
    expect(takesAlong(parts("Leaf"))).toBe("Its part Leaf goes with it.");
    expect(takesAlong(parts("Leaf A", "Leaf B"))).toBe(
      "Its parts go with it: Leaf A and Leaf B.",
    );
    expect(takesAlong(parts("A", "B", "C", "D", "E", "F", "G"))).toBe(
      "Its parts go with it: A, B, C, D, E and 2 more.",
    );
  });
});
