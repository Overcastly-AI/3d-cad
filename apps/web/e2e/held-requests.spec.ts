import { expect, test } from "./fixtures";

/** About the tests themselves: see `keepRouting` in `fixtures.ts`. */
test("taking a route away loses none of the requests on their way", async ({
  page,
}) => {
  await page.goto("/");
  let lost = 0;
  for (let round = 0; round < 40 && lost === 0; round += 1) {
    await page.route(/never$/, (route) => route.continue());
    // Sent one after another, so that some are on their way at any moment.
    const unanswered = page.evaluate(async () => {
      const one = async (_: unknown, n: number) => {
        await new Promise((next) => setTimeout(next, n * 2));
        return Promise.race([
          fetch("/").then(() => 0),
          new Promise<number>((next) => setTimeout(() => next(1), 4000)),
        ]);
      };
      const all = await Promise.all(Array.from({ length: 30 }, one));
      return all.reduce((sum, n) => sum + n, 0);
    });
    await new Promise((next) => setTimeout(next, 20));
    if (round % 2 === 0) await page.unroute(/never$/);
    else await page.unrouteAll();
    lost += await unanswered;
  }
  expect(lost).toBe(0);
});
