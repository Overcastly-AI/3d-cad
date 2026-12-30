import { section } from "@loft/design/tokens";
import { Color } from "three";
import { expect, it } from "vitest";

import { beforeTone } from "./pathTracer";

/** `LOOK_TONE` for a color below its shoulder. */
const tone = (c: number[]) => {
  const x = Math.min(...c);
  return c.map((v) => v - (x < 0.08 ? x - 6.25 * x * x : 0.04));
};

it("gives a cut face the light that comes out as its own color", () => {
  for (const hex of [section.capFill, section.capHatch, "#101418"]) {
    const seen = tone(beforeTone(hex).toArray());
    new Color(hex)
      .toArray()
      .forEach((want, i) => expect(seen[i]).toBeCloseTo(want as number, 6));
  }
});
