/** The other window, as the API sees it, and a reply lost on its way back. */
import type { Route } from "@playwright/test";

import { expect, type Page } from "./fixtures";

export function api(page: Page, token: string, root: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const url = (path: string) => `/api/v1${root}${path}`;
  return {
    get: async (path = "") => {
      const response = await page.request.get(url(path), { headers });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    },
    send: async (
      method: "PATCH" | "POST" | "PUT",
      path: string,
      data: unknown,
    ) => {
      const response = await page.request.fetch(url(path), {
        method,
        headers,
        data: data as object,
      });
      expect(response.ok(), await response.text()).toBe(true);
    },
  };
}

/** The first such write from here on is saved by the server, and its reply lost. */
export async function loseOneReply(
  page: Page,
  glob: string,
  method: "PATCH" | "DELETE" | "PUT" = "PATCH",
) {
  const state = { lost: 0 };
  await page.route(glob, async (route: Route) => {
    if (route.request().method() !== method || state.lost > 0) {
      await route.continue();
      return;
    }
    state.lost += 1;
    await route.fetch();
    await route.abort();
  });
  return state;
}
