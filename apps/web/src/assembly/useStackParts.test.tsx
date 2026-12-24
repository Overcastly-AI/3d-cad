import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { PLATE } from "./fastenerFixture";
import { type FastenerToolInput, useStackParts } from "./useStackParts";

it("reads the holes of a hidden part: a joint clamps it all the same", () => {
  const ids = ["shown", "hidden"];
  const input = {
    instances: ids.map((id) => ({ id, ref_document_id: "plate" })),
    sceneInstances: ids.map((id) => ({
      id,
      transform: { position: [0, 0, 0], quaternion: [0, 0, 0, 1] },
      visibility: id === "hidden" ? "hidden" : "solid",
    })),
    overlays: { byInstance: new Map(ids.map((id) => [id, PLATE])) },
    partTrees: undefined,
    nested: new Map(),
  } as unknown as FastenerToolInput;
  const { result } = renderHook(() => useStackParts(true, input));
  expect(result.current.map((part) => part.id)).toEqual(ids);
});
