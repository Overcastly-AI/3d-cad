// Pages include regions of README.md and docs/*.md, whose links are written for
// GitHub. This points each one at the page that shows that document here, or at
// the file on GitHub. A link to a file that does not exist fails the build.
import { existsSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { MarkdownRenderer } from "vitepress";

export const SITE = fileURLToPath(new URL("..", import.meta.url));
export const REPO = normalize(join(SITE, ".."));
export const GITHUB = "https://github.com/Overcastly-AI/3d-cad";

/** Repository document (with or without its anchor) -> page of this site. */
const PAGES: Record<string, string> = {
  "docs/QUICKSTART.md": "/install",
  "docs/QUICKSTART.md#your-first-part": "/first-part",
  "docs/TRY-LOFT.md": "/first-part",
  "docs/OPERATIONS.md": "/server",
  "docs/FILE-FORMAT.md": "/file-format",
  "packages/loft-script/README.md": "/python",
};

function resolve(href: string, page: string): string {
  if (/^([a-z]+:|#|\/)/i.test(href)) {
    return href === "#your-first-part" ? "/first-part" : href;
  }
  const [path = "", anchor] = href.split("#");
  const here = join(SITE, dirname(page), path);
  if (existsSync(here) && !relative(SITE, here).startsWith("..")) return href;
  for (const base of ["docs", "."]) {
    const file = normalize(join(REPO, base, path));
    if (!existsSync(file)) continue;
    const name = relative(REPO, file);
    const hash = anchor === undefined ? "" : `#${anchor}`;
    return (
      PAGES[name + hash] ?? PAGES[name] ?? `${GITHUB}/blob/main/${name}${hash}`
    );
  }
  throw new Error(`${page}: the link ${href} leads nowhere`);
}

export function repoLinks(md: MarkdownRenderer): void {
  md.core.ruler.push("repo-links", (state) => {
    const page = (state.env as { relativePath?: string }).relativePath ?? "";
    for (const block of state.tokens) {
      for (const token of block.children ?? []) {
        const href = token.type === "link_open" ? token.attrGet("href") : null;
        if (href !== null) token.attrSet("href", resolve(href, page));
      }
    }
  });
}
