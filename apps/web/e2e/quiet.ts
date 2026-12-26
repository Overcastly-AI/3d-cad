/**
 * THE PAGE HAS HEARD BACK FROM THE SERVER, AND DRAWN IT.
 *
 * Not `waitForLoadState("networkidle")`: that is about the page's first load,
 * and returns at once ever after. A two-window test that waited on it
 * right-clicked a dimension 60 ms before the sheet was drawn with it moved
 * (`full`, shard 2, 2026-12-26).
 */
import type { BrowserContext, Page, Request } from "@playwright/test";

/** How long nothing may be asked: the next request follows a reply at once. */
const STILL_MS = 300;

const flights = new WeakMap<
  BrowserContext,
  { open: Set<Request>; last: number }
>();

/** Count the API requests of every page of a context. */
export function watchRequests(context: BrowserContext): void {
  if (flights.has(context)) return;
  const seen = { open: new Set<Request>(), last: Date.now() };
  flights.set(context, seen);
  context.on("request", (request) => {
    if (!new URL(request.url()).pathname.startsWith("/api/")) return;
    seen.open.add(request);
    seen.last = Date.now();
  });
  const over = (request: Request) => {
    if (seen.open.delete(request)) seen.last = Date.now();
  };
  context.on("requestfinished", over);
  context.on("requestfailed", over);
}

/** Wait until every request is answered and the answer is on screen. */
export async function quiet(page: Page, timeout = 30_000): Promise<void> {
  const seen = flights.get(page.context());
  if (seen === undefined) throw new Error("this context is not watched");
  const deadline = Date.now() + timeout;
  while (seen.open.size > 0 || Date.now() - seen.last < STILL_MS) {
    if (Date.now() > deadline) {
      const waiting = [...seen.open].map((r) => `${r.method()} ${r.url()}`);
      throw new Error(`still waiting for the server: ${waiting.join(", ")}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}
