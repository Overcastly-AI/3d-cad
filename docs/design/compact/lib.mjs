/**
 * Writes mock-up pages as standalone HTML with the real tokens, icons and
 * fonts, and with `--shots` takes and checks the pictures. Used by the build
 * scripts in this folder and in ../timeline.
 */
/* global process, console, document, getComputedStyle, innerWidth, innerHeight */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const web = createRequire(join(root, "apps/web/package.json"));
const vite = createRequire(web.resolve("vite"));
const { build } = vite("esbuild");

const bundled = await build({
  stdin: {
    contents: `
      import { createElement } from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import * as icons from "../../packages/design/src/primitives/icons";
      import { VERB_GLYPHS } from "../../packages/design/src/primitives/verbGlyph";
      export { color, viewport } from "../../packages/design/src/tokens";
      export const glyph = (name, size = 16) => {
        const C = VERB_GLYPHS[name] ?? icons[name + "Icon"];
        if (!C) throw new Error("no icon " + name);
        return renderToStaticMarkup(createElement(C, { size }));
      };`,
    resolveDir: join(root, "apps/web"),
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  jsx: "automatic",
});
const mod = { exports: {} };
new Function("module", "exports", "require", bundled.outputFiles[0].text)(
  mod,
  mod.exports,
  createRequire(import.meta.url),
);
export const { color, viewport, glyph } = mod.exports;

const fonts = [
  ["Hanken Grotesk", 400, "hanken-grotesk"],
  ["Hanken Grotesk", 500, "hanken-grotesk"],
  ["Hanken Grotesk", 600, "hanken-grotesk"],
  ["Fragment Mono", 400, "fragment-mono"],
]
  .map(([family, weight, pkg]) => {
    const file = join(
      root,
      "packages/design/node_modules/@fontsource",
      pkg,
      `files/${pkg}-latin-${weight}-normal.woff2`,
    );
    return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(file).toString("base64")})}`;
  })
  .join("\n");

/** `pages`: { file, title, body, sizes } drawn in `here` with `css`. */
export async function publish(here, pages, css) {
  for (const { file, title, body } of pages)
    writeFileSync(
      join(here, `${file}.html`),
      `<!doctype html>
<html lang="en-US">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>${fonts}
${css}</style>
</head>
<body>
${body}
</body>
</html>
`,
    );
  if (!process.argv.includes("--shots")) return;
  const { chromium } = web("@playwright/test");
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
  mkdirSync(join(here, "shots"), { recursive: true });
  const browser = await chromium.launch();
  let bad = 0;
  for (const { file, sizes = [[1440, 900]] } of pages) {
    if (only && !only.split(",").some((o) => file.startsWith(o))) continue;
    for (const [width, height] of sizes) {
      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: 2,
      });
      await page.goto(`file://${join(here, `${file}.html`)}`);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: join(here, "shots", `${file}.jpg`),
        type: "jpeg",
        quality: 88,
      });
      for (const line of await page.evaluate(check)) {
        bad += 1;
        console.log(`${file}: ${line}`);
      }
      await page.close();
    }
  }
  await browser.close();
  console.log(bad === 0 ? "checks pass" : `${bad} problems`);
}

/** Cut-off text, small targets, low contrast, and things off the frame. */
function check() {
  const out = [];
  for (const el of document.querySelectorAll(".top,.way,.drawer,.panel"))
    if (el.scrollWidth > el.clientWidth + 1)
      out.push(`too wide by ${el.scrollWidth - el.clientWidth}: ${el.className}`);
  const lum = (rgb) => {
    const [r, g, b] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const parse = (c) => (c.match(/[\d.]+/g) ?? []).map(Number);
  const ground = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c.length === 3 || c[3] === 1) return c.slice(0, 3);
    }
    return [15, 20, 26];
  };
  for (const el of document.querySelectorAll("body *")) {
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    if (box.width === 0 || style.visibility === "hidden") continue;
    const text = [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .join("");
    if (text) {
      const range = document.createRange();
      range.selectNodeContents(el);
      if (range.getBoundingClientRect().right > box.right + 1)
        if (style.display !== "inline") out.push(`spills: "${text}"`);
      if (box.right > innerWidth + 1 || box.bottom > innerHeight + 1)
        if (!el.closest("[data-scrolls]")) out.push(`off frame: "${text}"`);
      if (parseFloat(style.fontSize) < 10) out.push(`tiny: "${text}"`);
      if (!el.closest("[aria-disabled=true],:disabled,[data-off]")) {
        const a = lum(parse(style.color).slice(0, 3));
        const b = lum(ground(el));
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < 4.5) out.push(`contrast ${ratio.toFixed(2)}: "${text}"`);
      }
    }
    if (
      el.matches(
        "button,[role=button],[role=treeitem],[role=menuitem],[role=radio],input",
      )
    )
      if (box.height < 24 || box.width < 24)
        out.push(
          `target ${box.width.toFixed(0)}x${box.height.toFixed(0)}: ${el.getAttribute("aria-label") ?? el.textContent.trim()}`,
        );
  }
  return out;
}
