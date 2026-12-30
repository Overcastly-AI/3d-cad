import type { Page } from "./fixtures";

/** The add-ons the server ships (`packages/loft-plugins` builtin/addons.py). */
export type Addon = "cabinets" | "construction" | "twisted_prism";

/**
 * Turn add-ons on for this account (ADD-ONS: they are off for a new user), so
 * their tools are in the toolbar and the search. Call it before opening the
 * part, with the token `seedSession` returned.
 */
export async function turnOnAddons(
  page: Page,
  token: string,
  ...addons: Addon[]
): Promise<void> {
  for (const addon of addons) {
    const response = await page.request.put(`/api/v1/addons/${addon}`, {
      data: { enabled: true },
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok()) {
      throw new Error(
        `e2e turn on ${addon} failed: ${response.status()} ${await response.text()}`,
      );
    }
  }
}
