import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { SectionPanel } from "./SectionPanel";

afterEach(cleanup);

function open(offsetMm: number) {
  const onOffset = vi.fn();
  render(
    <SectionPanel
      source={{ kind: "origin", plane: "XZ" }}
      offsetMm={offsetMm}
      flip={false}
      datums={[]}
      sweepMm={[-3000, 0]}
      unresolved={false}
      pickingFace={false}
      facePickRefusal={null}
      documentUnit="in"
      onSource={vi.fn()}
      onOffset={onOffset}
      onFlip={vi.fn()}
      onTogglePickFace={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  return { onOffset, field: screen.getByRole("textbox", { name: /offset/i }) };
}

it("leaving the offset untouched does not move the cut", () => {
  const { onOffset, field } = open(-27.505);
  fireEvent.focus(field);
  fireEvent.blur(field);
  expect(onOffset).not.toHaveBeenCalled();
});

it("commits a typed offset, including one over a metre", () => {
  const { onOffset, field } = open(-27.505);
  fireEvent.change(field, { target: { value: "-1234.5 mm" } });
  fireEvent.blur(field);
  expect(onOffset).toHaveBeenCalledWith(-1234.5);
});
