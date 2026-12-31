// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { SavePartOutDialog } from "./SavePartOutDialog";

const FOLDERS = [
  { id: "f1", name: "Hinges", parent_id: null, kind: "part" },
  { id: "f2", name: "Brass", parent_id: "f1", kind: "part" },
];

function show(
  more: Partial<Parameters<typeof SavePartOutDialog>[0]> = {},
  folders: readonly object[] = FOLDERS,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  client.setQueryData(["folders", "part"], folders);
  const props = {
    assemblyName: "Hinge",
    defaultName: "Leaf A",
    count: 2,
    pending: false,
    error: null,
    onSave: vi.fn(),
    onCancel: vi.fn(),
    ...more,
  };
  render(
    <QueryClientProvider client={client}>
      <SavePartOutDialog {...props} />
    </QueryClientProvider>,
  );
  return props;
}

it("keeps the part's name on Enter, and files it where it is told", () => {
  const { onSave } = show();
  const name = screen.getByLabelText("Name");
  expect(name).toHaveFocus();
  expect(name).toHaveValue("Leaf A");
  fireEvent.change(screen.getByLabelText("Folder"), {
    target: { value: "f2" },
  });
  expect(screen.getByRole("option", { name: "Hinges / Brass" })).toBeVisible();
  fireEvent.submit(screen.getByRole("dialog"));
  expect(onSave).toHaveBeenCalledWith("Leaf A", "f2");
  expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
    /Its 2 components in Hinge and their joints stay/,
  );
});

it("says under the name why it was refused, and asks for one", () => {
  const { onSave } = show(
    { error: "There is already a part named Leaf A" },
    [],
  );
  expect(screen.queryByLabelText("Folder")).toBeNull();
  const name = screen.getByLabelText("Name");
  expect(name).toHaveAccessibleDescription(/already a part named Leaf A/);
  fireEvent.change(name, { target: { value: "  " } });
  fireEvent.submit(screen.getByRole("dialog"));
  expect(onSave).not.toHaveBeenCalled();
  expect(name).toHaveAccessibleDescription("Name the part.");
});

it("cannot be closed over a save that has been sent", () => {
  const { onCancel } = show({ pending: true });
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onCancel).not.toHaveBeenCalled();
});
