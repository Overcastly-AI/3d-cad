import { expect, it, vi } from "vitest";

import { loadStage } from "./RenderLoader";

const stage = { default: () => null };
const lost = new TypeError(
  "Failed to fetch dynamically imported module: https://loft.test/assets/RenderStage-abc.js",
);

it("asks for a file that did not come under a new name the next time", async () => {
  const first = vi.fn().mockRejectedValue(lost);
  const again = vi.fn().mockResolvedValue(stage);
  await expect(loadStage(0, first, again)).rejects.toBe(lost);
  expect(again).not.toHaveBeenCalled();
  await expect(loadStage(2, first, again)).resolves.toBe(stage);
  expect(again).toHaveBeenCalledWith(
    "https://loft.test/assets/RenderStage-abc.js?retry=2",
  );
});

it("takes the file itself when it comes after all", async () => {
  const again = vi.fn();
  await expect(loadStage(1, () => Promise.resolve(stage), again)).resolves.toBe(
    stage,
  );
  expect(again).not.toHaveBeenCalled();
});
