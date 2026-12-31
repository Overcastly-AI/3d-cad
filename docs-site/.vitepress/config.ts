import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vitepress";
import {
  color,
  drawing,
  font,
  picture,
} from "../../packages/design/src/tokens.ts";
import { GITHUB, REPO, repoLinks } from "./links.ts";
import { shortcutTables } from "./shortcuts.ts";

// Where the site will live. Nothing publishes it yet; set DOCS_SITE_URL when a
// home is chosen. The sitemap and the social preview need the full address.
const SITE_URL = new URL(
  process.env["DOCS_SITE_URL"] ?? "https://overcastly-ai.github.io/3d-cad/",
);
const NAME = "Loft";
const ABOUT =
  "Open-source parametric CAD that runs in your browser and on your own server.";

// Dark is the app's own palette; light is its drawing sheet, blue accent and
// all. The site follows the reader's system setting.
const paint = (p: {
  ground: string;
  raised: string;
  rule: string;
  border: string;
  text: string;
  quiet: string;
  accent: string;
  accentHover: string;
  onAccent: string;
}) => `
  --vp-c-bg: ${p.ground};
  --vp-c-bg-alt: ${p.raised};
  --vp-c-bg-elv: ${p.raised};
  --vp-c-bg-soft: ${p.raised};
  --vp-c-border: ${p.border};
  --vp-c-divider: ${p.rule};
  --vp-c-gutter: ${p.rule};
  --vp-c-text-1: ${p.text};
  --vp-c-text-2: ${p.quiet};
  --vp-c-text-3: ${p.quiet};
  --vp-c-brand-1: ${p.accent};
  --vp-c-brand-2: ${p.accentHover};
  --vp-c-brand-3: ${p.accent};
  --vp-button-brand-text: ${p.onAccent};
  --vp-button-brand-hover-text: ${p.onAccent};
  --vp-button-brand-active-text: ${p.onAccent};
`;

const theme = `:root {
  --vp-font-family-base: ${font.body};
  --vp-font-family-mono: ${font.data};${paint({
    ground: picture.white,
    raised: drawing.paper,
    rule: drawing.paperEdge,
    border: drawing.edgeHidden,
    text: drawing.ink,
    quiet: drawing.label,
    accent: drawing.pickSelected,
    accentHover: drawing.pickHover,
    onAccent: picture.white,
  })}}
.dark {${paint({
  ground: color.carbide,
  raised: color.anvil,
  rule: color.hairline,
  border: color.etch,
  text: color.mist,
  quiet: color.gauge,
  accent: color.brass,
  accentHover: color.brassHover,
  onAccent: color.carbide,
})}}`;

const shortcuts = await shortcutTables();

export default defineConfig({
  title: NAME,
  description: ABOUT,
  lang: "en-US",
  base: SITE_URL.pathname,
  cleanUrls: true,
  srcExclude: ["README.md"],
  ignoreDeadLinks: "localhostLinks",
  markdown: {
    config: (md) => {
      shortcuts(md);
      repoLinks(md);
    },
  },
  sitemap: { hostname: SITE_URL.href },
  head: [
    [
      "link",
      {
        rel: "icon",
        type: "image/svg+xml",
        href: `${SITE_URL.pathname}logo.svg`,
      },
    ],
    ["style", {}, theme],
  ],
  vite: { server: { fs: { allow: [REPO] } } },

  transformPageData(page) {
    const path = page.relativePath.replace(/(^|\/)index\.md$/, "$1");
    const url = new URL(path.replace(/\.md$/, ""), SITE_URL).href;
    const preview = new URL("social-preview.jpg", SITE_URL).href;
    const og = (property: string, content: string): [string, object] => [
      "meta",
      { property, content },
    ];
    page.frontmatter["head"] = [
      ["link", { rel: "canonical", href: url }],
      og("og:type", "website"),
      og("og:site_name", NAME),
      og("og:title", page.title),
      og("og:description", page.description || ABOUT),
      og("og:url", url),
      og("og:image", preview),
      og("og:image:width", "1280"),
      og("og:image:height", "640"),
      ["meta", { name: "twitter:card", content: "summary_large_image" }],
    ];
  },

  buildEnd({ outDir }) {
    copyFileSync(
      join(REPO, "docs/screenshots/social-preview.jpg"),
      join(outDir, "social-preview.jpg"),
    );
  },

  themeConfig: {
    logo: "/logo.svg",
    nav: [
      { text: "Install", link: "/install" },
      { text: "Your first part", link: "/first-part" },
      { text: "Guides", link: "/sketching" },
      { text: "Compare", link: "/comparison" },
    ],
    sidebar: [
      {
        text: "Start here",
        items: [
          { text: "Install", link: "/install" },
          { text: "Your first part", link: "/first-part" },
          { text: "What you can model", link: "/features" },
          { text: "Loft and other CAD", link: "/comparison" },
        ],
      },
      {
        text: "Guides",
        items: [
          { text: "Sketching", link: "/sketching" },
          { text: "Part features", link: "/part-features" },
          { text: "Assemblies", link: "/assemblies" },
          { text: "Drawings", link: "/drawings" },
          { text: "Sheet metal", link: "/sheet-metal" },
          { text: "Import and export", link: "/import-export" },
          { text: "Materials and Render", link: "/materials" },
          { text: "Add-ons", link: "/addons" },
          { text: "Python scripting", link: "/python" },
        ],
      },
      {
        text: "Reference",
        items: [
          { text: "Keyboard shortcuts", link: "/shortcuts" },
          { text: "Your own server", link: "/server" },
          { text: "The .loft file", link: "/file-format" },
        ],
      },
    ],
    outline: { level: [2, 3], label: "On this page" },
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: GITHUB }],
    editLink: {
      pattern: `${GITHUB}/blob/main/docs-site/:path`,
      text: "See this page's source on GitHub",
    },
    footer: {
      message: "MIT license. No tracking on this site.",
      copyright: "© Overcastly AI",
    },
  },
});
