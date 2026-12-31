import { Chip } from "@loft/design";
import { Link } from "@tanstack/react-router";

import { AddonsSheet } from "../components/AddonsSheet";
import { SettingsSheet } from "../components/SettingsSheet";
import { SheetGrid } from "../components/SheetGrid";
import { TopBar } from "../components/TopBar";
import { UnitsSheet } from "../components/UnitsSheet";
import { WorkspaceNav } from "../components/WorkspaceNav";
import { useShortcutSheetStore } from "../shortcuts/sheetStore";

const PAGES = [
  { page: "preferences", to: "/settings", label: "Preferences" },
  { page: "units", to: "/settings/units", label: "Units" },
  { page: "add-ons", to: "/settings/add-ons", label: "Add-ons" },
] as const;

/**
 * The settings surface (#58) — a sibling of the three registers, not a modal:
 * it is a place you go and come back from, and the workspace switch stays on
 * screen so it is one step out again. Its pages are listed down the side, as
 * in Fusion's Preferences; each sheet is its own component.
 */
export function SettingsPage({
  page = "preferences",
}: {
  page?: (typeof PAGES)[number]["page"];
}) {
  return (
    <div className="flex h-full flex-col">
      <TopBar>
        <Chip data-testid="status-chip">Settings</Chip>
      </TopBar>
      {/* The frame is as tall as the sheet in it, so a long one scrolls whole. */}
      <main className="flex min-h-0 grow flex-col overflow-y-auto bg-carbide">
        <div className="relative flex shrink-0 grow flex-col">
          <SheetGrid />
          <div
            className="pointer-events-none absolute inset-3 border border-hairline"
            aria-hidden="true"
          />
          <div className="relative mx-auto flex w-full max-w-5xl grow flex-col px-4 py-6 sm:px-8">
            <WorkspaceNav active="settings" />
            <div className="mt-4 flex grow flex-col gap-4 sm:flex-row sm:items-start">
              <nav
                aria-label="Settings"
                className="flex shrink-0 border border-hairline bg-anvil sm:w-[11rem] sm:flex-col"
                data-testid="settings-nav"
              >
                {PAGES.map((item) => (
                  <Link
                    key={item.page}
                    to={item.to}
                    aria-current={item.page === page ? "page" : undefined}
                    className={`border-l-2 px-3 py-2 font-body text-sm outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass ${
                      item.page === page
                        ? "border-brass bg-carbide text-mist"
                        : "border-transparent text-gauge hover:text-mist"
                    }`}
                    data-testid={`settings-nav-${item.page}`}
                  >
                    {item.label}
                  </Link>
                ))}
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => useShortcutSheetStore.getState().setOpen(true)}
                  className="border-l-2 border-transparent px-3 py-2 text-left font-body text-sm text-gauge outline-none hover:text-mist focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass"
                  data-testid="settings-nav-shortcuts"
                >
                  Keyboard shortcuts
                </button>
              </nav>
              {page === "add-ons" ? (
                <AddonsSheet />
              ) : page === "units" ? (
                <UnitsSheet />
              ) : (
                <SettingsSheet />
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
