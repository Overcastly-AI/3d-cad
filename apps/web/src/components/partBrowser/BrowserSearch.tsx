/** The browser's first row: find by name, and show one kind only. */
import { CheckIcon, CloseIcon, cx, FilterIcon, SearchIcon } from "@loft/design";
import { useState } from "react";

import { RightClickMenu } from "../RightClickMenu";
import { FILTER_LABEL, type BrowserFilter } from "../../features/partBrowser";
import { usePartBrowserStore } from "../../features/partBrowserStore";

const BUTTON =
  "flex h-6 w-6 shrink-0 items-center justify-center transition-colors duration-fast hover:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass";

export function BrowserSearch({
  partName,
  usersOfName,
}: {
  partName: string;
  /** Set while only one feature and what uses it is listed. */
  usersOfName: string | null;
}) {
  const query = usePartBrowserStore((state) => state.query);
  const filter = usePartBrowserStore((state) => state.filter);
  const setQuery = usePartBrowserStore((state) => state.setQuery);
  const setFilter = usePartBrowserStore((state) => state.setFilter);
  const clearSearch = usePartBrowserStore((state) => state.clearSearch);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const showing =
    usersOfName !== null
      ? `What uses ${usersOfName}`
      : filter === "all"
        ? null
        : FILTER_LABEL[filter];
  return (
    <>
      <div className="flex h-8 items-center gap-2 pl-3 pr-8">
        <SearchIcon size={14} className="shrink-0 text-gauge" />
        <input
          type="text"
          role="searchbox"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || query === "") return;
            event.preventDefault();
            event.stopPropagation();
            setQuery("");
          }}
          placeholder={partName === "" ? "Find" : `Find in ${partName}`}
          aria-label="Find in the browser"
          autoComplete="off"
          spellCheck={false}
          data-testid="browser-search"
          className="h-6 min-w-0 grow bg-transparent font-body text-xs text-mist placeholder:text-gauge focus-visible:outline focus-visible:outline-1 focus-visible:outline-brass"
        />
        {query !== "" ? (
          <button
            type="button"
            aria-label="Clear the search"
            onClick={() => setQuery("")}
            data-testid="browser-search-clear"
            className={cx(BUTTON, "text-gauge")}
          >
            <CloseIcon size={14} />
          </button>
        ) : null}
        <button
          type="button"
          aria-label={showing === null ? "Filter" : `Filter: ${showing} only`}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          title="Filter"
          data-testid="browser-filter"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setMenu({ x: box.left, y: box.bottom + 2 });
          }}
          className={cx(BUTTON, showing === null ? "text-gauge" : "text-brass")}
        >
          <FilterIcon size={14} />
        </button>
      </div>
      {showing === null ? null : (
        <div className="flex min-h-target-dense items-center gap-2 border-t border-hairline pl-3 pr-1 font-body text-xs">
          <span
            className="min-w-0 grow truncate text-brass"
            data-testid="browser-filter-shown"
          >
            {showing}
          </span>
          <button
            type="button"
            onClick={clearSearch}
            data-testid="browser-filter-clear"
            className="min-h-target-dense shrink-0 px-2 text-gauge hover:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass"
          >
            Show everything
          </button>
        </div>
      )}
      {menu === null ? null : (
        <RightClickMenu
          x={menu.x}
          y={menu.y}
          aria-label="Show in the browser"
          data-testid="browser-filter-menu"
          onClose={() => setMenu(null)}
          sections={[
            {
              key: "show",
              items: (Object.keys(FILTER_LABEL) as BrowserFilter[]).map(
                (key) => ({
                  key,
                  label: FILTER_LABEL[key],
                  ...(usersOfName === null && key === filter
                    ? {
                        icon: <CheckIcon size={14} />,
                        "aria-label": `${FILTER_LABEL[key]}, showing now`,
                      }
                    : {}),
                  onSelect: () => setFilter(key),
                  "data-testid": `browser-filter-${key}`,
                }),
              ),
            },
          ]}
        />
      )}
    </>
  );
}
