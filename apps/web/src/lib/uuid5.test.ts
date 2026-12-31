import { expect, it } from "vitest";

import { uuid5 } from "./uuid5";

const DNS = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

it("makes the ids Python's uuid5 makes", () => {
  expect(uuid5(DNS, "python.org")).toBe("886313e1-3b8a-5372-9b90-0c9aee199e5d");
  expect(
    uuid5(
      DNS,
      "11111111-2222-3333-4444-555555555555/12 and past one block of sixty-four bytes",
    ),
  ).toBe("796eca76-58be-5522-a9ab-7e58877f5736");
});
