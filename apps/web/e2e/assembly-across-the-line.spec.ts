/**
 * ONE-FILE slice 2: a part goes out of an assembly as a file, and a linked one
 * comes in as a copy, from the right-click menu of the tree and the 3D view.
 *
 * Two hinges: the leaf shown twice in one is saved out, linked by another
 * assembly, and stays a file when the save is undone, which is said once.
 */
import { waitForSolved } from "./assemblyFlow";
import { expect, type Page, test } from "./fixtures";
import { seedCube } from "./partSeed";
import { createPartViaApi, seedSession } from "./support";

interface Graph {
  doc_version: number;
  instances: { id: string; ref_document_id: string }[];
  own_parts?: { id: string; name: string }[];
}

const row = (page: Page, name: RegExp) =>
  page.getByRole("tree").getByRole("treeitem", { name });

test("a part is saved out of an assembly, stays out once it is used elsewhere, and a copy comes back", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const { token } = await seedSession(page);
  const headers = { Authorization: `Bearer ${token}` };
  const send = async (path: string, data: object) => {
    const answer = await page.request.post(`/api/v1${path}`, { data, headers });
    expect(answer.ok(), await answer.text()).toBe(true);
    return (await answer.json()) as unknown;
  };
  const graphOf = async (id: string) =>
    (await (
      await page.request.get(`/api/v1/assemblies/${id}`, { headers })
    ).json()) as Graph;
  const make = async (name: string) =>
    ((await send("/assemblies", { name })) as { id: string }).id;
  const place = async (assembly: string, part: string, name: string, x = 0) =>
    send(`/assemblies/${assembly}/instances`, {
      expected_version: (await graphOf(assembly)).doc_version,
      ref_document_id: part,
      ref_document_kind: "part",
      name,
      placement: {
        position: { x, y: 0, z: 0 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      },
    });

  // Leaf A, the hinge's own, shown twice; a pin linked from Parts.
  const hinge = await make("Hinge");
  const made = (await send(`/assemblies/${hinge}/components`, {
    expected_version: 0,
    name: "Leaf A",
  })) as { part: { id: string } };
  const leaf = made.part.id;
  await seedCube(page, token, leaf);
  await place(hinge, leaf, "Leaf A <2>", 40);
  const pin = await createPartViaApi(page, token, "Pin");
  await seedCube(page, token, pin.id);
  await place(hinge, pin.id, "Pin <1>", 80);

  await page.goto(`/assemblies/${hinge}`);
  await waitForSolved(page);
  await expect(row(page, /^Leaf A, 2 of them(?!.*linked)/)).toBeVisible();
  await expect(row(page, /^Pin.*linked/)).toBeVisible();

  // --- Out: a name that is taken is said in the field ----------------------
  await row(page, /^Leaf A/).click({ button: "right" });
  await page.getByTestId("copies-ctx-save-out").click();
  const dialog = page.getByRole("dialog", { name: "Save as its own part" });
  const name = dialog.getByLabel("Name");
  await expect(name).toHaveValue("Leaf A");
  await expect(name).toBeFocused();
  await name.fill("Pin");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText(
    "There is already a part named Pin",
  );
  await expect(page.getByTestId("assembly-action-error")).toHaveCount(0);
  await name.fill("Hinge leaf");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(row(page, /^Hinge leaf, 2 of them.*linked/)).toBeVisible();
  const saved = await graphOf(hinge);
  expect(saved.own_parts ?? []).toEqual([]);
  expect(saved.instances.map((i) => i.ref_document_id)).toEqual([
    leaf,
    leaf,
    pin.id,
  ]);

  // --- Undone while another assembly uses it -------------------------------
  const mount = await make("Motor mount");
  await place(mount, leaf, "Hinge leaf <1>");
  await waitForSolved(page);
  await page.keyboard.press("Control+z");
  const kept = page.getByTestId("history-kept");
  await expect(kept).toContainText(
    "Hinge leaf stays its own part: Motor mount uses it.",
  );
  await expect(row(page, /^Hinge leaf, 2 of them.*linked/)).toBeVisible();
  await waitForSolved(page);
  // The step before it still goes: the pin.
  await page.keyboard.press("Control+z");
  await expect(row(page, /^Pin/)).toHaveCount(0);
  await expect(kept).toHaveCount(1);
  await kept.getByRole("button", { name: "Dismiss" }).click();
  await expect(kept).toHaveCount(0);
  await waitForSolved(page);
  await page.keyboard.press("Control+Shift+z");
  await expect(row(page, /^Pin/)).toBeVisible();

  // --- In: every component of the part, from one of them -------------------
  await waitForSolved(page);
  await row(page, /^Hinge leaf/).click();
  await row(page, /<2>/).click({ button: "right" });
  await expect(page.getByTestId("instance-context-menu")).toContainText(
    "Linked",
  );
  await expect(page.getByTestId("instance-ctx-copy-here")).toContainText(
    "Make a copy here (2 components)",
  );
  await page.keyboard.press("Escape");
  // The right panel has it for the selected component.
  await row(page, /<2>/).click();
  await page
    .getByTestId("selected-component")
    .getByRole("button", { name: "Make a copy here (2 components)" })
    .click();
  await expect(row(page, /^Hinge leaf, 2 of them(?!.*linked)/)).toBeVisible();
  const copied = await graphOf(hinge);
  const [copy] = copied.own_parts ?? [];
  expect(copy?.id).not.toBe(leaf);
  expect(copied.instances.map((i) => i.ref_document_id)).toEqual([
    copy?.id,
    copy?.id,
    pin.id,
  ]);
  await waitForSolved(page);

  await page.keyboard.press("Control+z");
  await expect(row(page, /^Hinge leaf, 2 of them.*linked/)).toBeVisible();
  await waitForSolved(page);
  await expect(page.getByTestId("history-error")).toHaveCount(0);
  await expect(page.getByTestId("history-kept")).toHaveCount(0);
});

test("another window's save, a folder that is gone, and an undo pressed while a copy saves", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { token } = await seedSession(page);
  const headers = { Authorization: `Bearer ${token}` };
  const send = async (path: string, data: object) => {
    const answer = await page.request.post(`/api/v1${path}`, { data, headers });
    expect(answer.ok(), await answer.text()).toBe(true);
    return (await answer.json()) as { id: string; doc_version: number };
  };
  const hinge = (await send("/assemblies", { name: "Hinge" })).id;
  const own = async (name: string, version: number) => {
    const made = (await send(`/assemblies/${hinge}/components`, {
      expected_version: version,
      name,
    })) as unknown as { part: { id: string } };
    await seedCube(page, token, made.part.id);
    return made.part.id;
  };
  const leaf = await own("Leaf", 0);
  await own("Pin", 1);
  const folder = await send("/folders", { name: "Brass", kind: "part" });
  await page.goto(`/assemblies/${hinge}`);
  await waitForSolved(page);
  const dialog = page.getByRole("dialog", { name: "Save as its own part" });
  const ask = async (name: RegExp) => {
    await row(page, name).click({ button: "right" });
    await page.getByTestId("instance-ctx-save-out").click();
  };

  // --- The folder is deleted elsewhere while the dialog is open -------------
  await ask(/^Pin/);
  await dialog.getByLabel("Folder").selectOption({ label: "Brass" });
  const gone = await page.request.delete(`/api/v1/folders/${folder.id}`, {
    headers,
  });
  expect(gone.ok()).toBe(true);
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toHaveText("Folder not found.");
  await expect(dialog.getByLabel("Folder")).toBeFocused();
  await expect(dialog.getByRole("option", { name: "Brass" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, /^Pin.*linked/)).toBeVisible();
  await waitForSolved(page);

  // --- The part is saved out elsewhere while a name is typed ----------------
  await ask(/^Leaf/);
  await dialog.getByLabel("Name").fill("Brass leaf");
  const graph = (await (
    await page.request.get(`/api/v1/assemblies/${hinge}`, { headers })
  ).json()) as Graph;
  await send(`/assemblies/${hinge}/parts/${leaf}/save-out`, {
    expected_version: graph.doc_version,
    name: "Hinge leaf",
  });
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText(
    "already saved in another window, as Hinge leaf",
  );
  await expect(dialog.getByLabel("Name")).toHaveValue("Brass leaf");
  await page.keyboard.press("Escape");
  await waitForSolved(page);

  // --- Undo while a copy is being saved -------------------------------------
  await page.route("**/copy-here", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  const sent = page.waitForRequest("**/copy-here");
  const undone = page.waitForResponse(/\/undo$/);
  await row(page, /^Pin/).click({ button: "right" });
  await page.getByTestId("instance-ctx-copy-here").click();
  await sent;
  await page.keyboard.press("Control+z");
  expect((await undone).ok()).toBe(true);
  await expect(row(page, /^Pin.*linked/)).toBeVisible();
  await expect(page.getByTestId("history-resynced")).toHaveCount(0);
});
