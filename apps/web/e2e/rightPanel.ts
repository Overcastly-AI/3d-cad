/**
 * The right panel, as a user works it: the fold with the whole part under a
 * selection, and the materials, which are chosen in the material picker.
 */
import { expect, type Locator, type Page } from "@playwright/test";

/** The row that opens the picker on the whole part, or on body *n* (from 1). */
export const materialRow = (page: Page, body?: number): Locator =>
  page.getByTestId(
    body === undefined ? "material-pick" : `material-body-pick-${body}`,
  );

/** Give the part, or one of its bodies, a material; null takes it off. */
export async function chooseMaterial(
  page: Page,
  material: string | null,
  body?: number,
): Promise<void> {
  await materialRow(page, body).click();
  const panel = page.getByTestId("appearance-panel");
  await panel
    .getByTestId(
      material === null
        ? "picker-clear-material"
        : `material-option-${material}`,
    )
    .click();
  await expect(materialRow(page, body)).toHaveAttribute(
    "data-value",
    material ?? "",
    { timeout: 30_000 },
  );
  await panel.getByTestId("appearance-close").click();
  await expect(panel).toHaveCount(0);
}

/** Open or close a fold of the panel. */
export async function setFold(
  page: Page,
  fold: "whole-part" | "whole-assembly" | "part-details" | "assembly-details",
  open: boolean,
): Promise<void> {
  const button = page.getByTestId(fold);
  if ((await button.getAttribute("aria-expanded")) !== String(open)) {
    await button.click();
  }
  await expect(button).toHaveAttribute("aria-expanded", String(open));
}
