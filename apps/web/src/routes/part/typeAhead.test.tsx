import { render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { typeIntoFocusedField } from "./typeAhead";

const twoFrames = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    ),
  );

it("types into the field the opened command focused", async () => {
  render(
    <div data-editor-card="">
      <input aria-label="Diameter" defaultValue="6" />
    </div>,
  );
  const field = screen.getByLabelText<HTMLInputElement>("Diameter");
  field.focus();
  typeIntoFocusedField("2.5");
  await waitFor(() => expect(field.value).toBe("2.5"));
});

it("drops the text when the focused field is outside a command", async () => {
  render(<input aria-label="Part name" defaultValue="Bracket" />);
  const field = screen.getByLabelText<HTMLInputElement>("Part name");
  field.focus();
  typeIntoFocusedField("2.5");
  await twoFrames();
  expect(field.value).toBe("Bracket");
});
