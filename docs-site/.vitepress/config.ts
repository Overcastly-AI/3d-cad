import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vitepress";
import { color, font } from "../../packages/design/src/tokens.ts";
import { GITHUB, REPO, repoLinks } from "./links.ts";

// Where the site will live. Nothing publishes it yet; set DOCS_SITE_URL when a
// home is chosen. The sitemap and the social preview need the full address.
const SITE_URL = new URL(
  process.env["DOCS_SITE_URL"] ?? "https://overcastly-ai.github.io/3d-cad/",
);
const NAME = "Loft";
const ABOUT =
  "Open-source parametric CAD that runs in your browser and on your own server.";

// The app's palette and fonts, from the one place they are defined.
const theme = `:root {
  --vp-font-family-base: ${font.body};
  --vp-font-family-mono: ${font.data};
  --vp-c-bg: ${color.carbide};
  --vp-c-bg-alt: ${color.anvil};
  --vp-c-bg-elv: ${color.anvil};
  --vp-c-bg-soft: ${color.anvil};
  --vp-c-border: ${color.etch};
  --vp-c-divider: ${color.hairline};
  --vp-c-gutter: ${color.hairline};
  --vp-c-text-1: ${color.mist};
  --vp-c-text-2: ${color.gauge};
  --vp-c-text-3: ${color.gauge};
  --vp-c-brand-1: ${color.brass};
  --vp-c-brand-2: ${color.brassHover};
  --vp-c-brand-3: ${color.brass};
  --vp-button-brand-text: ${color.carbide};
  --vp-button-brand-hover-text: ${color.carbide};
  --vp-button-brand-active-text: ${color.carbide};
}`.replace(/^:root/, ":root, .dark");

export default defineConfig({
  title: NAME,
  description: ABOUT,
  lang: "en-US",
  base: SITE_URL.pathname,
  cleanUrls: true,
  appearance: "force-dark",
  srcExclude: ["README.md"],
  ignoreDeadLinks: "localhostLinks",
  markdown: { config: repoLinks },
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
    const picture = new URL("social-preview.jpg", SITE_URL).href;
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
      og("og:image", picture),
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
    ],
    sidebar: [
      {
        text: "Start here",
        items: [
          { text: "Install", link: "/install" },
          { text: "Your first part", link: "/first-part" },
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
