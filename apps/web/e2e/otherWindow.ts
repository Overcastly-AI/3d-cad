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

/** The first such write from here on is saved by the server, and its reply lost.
 * Leave the route in place: a request sent while Playwright takes the page's last
 * route away can be held for good (`full` run of 2026-12-30: "Solving…" for 30 s). */
export async function loseOneReply(
  page: Page,
  glob: string,
  method: "PATCH" | "DELETE" | "PUT" | "POST" = "PATCH",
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

/** Such a write is saved by the server, and then nothing gets through on *glob*:
 * the window can neither hear of it nor look, until `page.unrouteAll()`. */
export async function cutAfterSaving(
  page: Page,
  glob: string,
  method: "PATCH" | "POST",
  /** How many such writes are answered first. */
  answered = 0,
) {
  const state = { saved: 0 };
  let left = answered;
  await page.route(glob, async (route: Route) => {
    if (route.request().method() === method && state.saved === 0) {
      if (left > 0) {
        left -= 1;
        await route.continue();
        return;
      }
      state.saved += 1;
      await route.fetch();
    } else if (state.saved === 0) {
      await route.continue();
      return;
    }
    await route.abort();
  });
  return state;
}
