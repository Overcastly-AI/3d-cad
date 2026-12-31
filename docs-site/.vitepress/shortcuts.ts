// The keyboard page is written from the table that the app's own keys and its
// `?` sheet read, so it cannot say anything else.
import { join } from "node:path";
import { createServer } from "vite";
import type { MarkdownRenderer } from "vitepress";
import { REPO } from "./links.ts";

/** `shortcutGroups` of apps/web/src/shortcuts/registry.ts, as used here. */
interface Registry {
  shortcutGroups(): {
    title: string;
    note: string | null;
    shortcuts: { keys: string; action: string; when?: string }[];
  }[];
}

const MARK = "<!-- shortcuts -->";
const cell = (text: string) => text.replaceAll("|", "\\|");

/** The app's modules are written for Vite, so Vite loads them. */
async function registry(): Promise<Registry> {
  const vite = await createServer({
    configFile: false,
    root: join(REPO, "apps/web"),
    appType: "custom",
    logLevel: "error",
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  try {
    return (await vite.ssrLoadModule(
      "/src/shortcuts/registry.ts",
    )) as unknown as Registry;
  } finally {
    await vite.close();
  }
}

export async function shortcutTables(): Promise<
  (md: MarkdownRenderer) => void
> {
  const tables = (await registry())
    .shortcutGroups()
    .map(({ title, note, shortcuts }) =>
      [
        `## ${title}`,
        note ?? "",
        [
          "| Key | What it does |",
          "| --- | --- |",
          ...shortcuts.map(
            ({ keys, action, when }) =>
              `| \`${cell(keys)}\` | ${cell(action)}${when === undefined ? "" : ` (${cell(when)})`} |`,
          ),
        ].join("\n"),
      ].join("\n\n"),
    )
    .join("\n\n");
  return (md) =>
    md.core.ruler.before("normalize", "shortcuts", (state) => {
      state.src = state.src.replace(MARK, () => tables);
    });
}
