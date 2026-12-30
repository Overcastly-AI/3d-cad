/**
 * The first row of a browser: find by name, and show one kind only. The part's
 * and the assembly's are this one component over their own stores.
 */
import { CheckIcon, CloseIcon, cx, FilterIcon, SearchIcon } from "@loft/design";
import { useState } from "react";

import { RightClickMenu } from "../RightClickMenu";

const BUTTON =
  "flex h-6 w-6 shrink-0 items-center justify-center transition-colors duration-fast hover:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass";

export function BrowserSearch<Filter extends string>({
  name,
  query,
  onQuery,
  filters,
  filter,
  showing,
  onFilter,
  onShowAll,
}: {
  /** The document's. */
  name: string;
  query: string;
  onQuery: (query: string) => void;
  /** Each kind's label, in the menu's order. */
  filters: Readonly<Record<Filter, string>>;
  /** The one ticked in the menu; null while something else is showing. */
  filter: Filter | null;
  /** What is listed, in words; null while everything is. */
  showing: string | null;
  onFilter: (filter: Filter) => void;
  onShowAll: () => void;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <div className="flex h-8 items-center gap-2 pl-3 pr-8">
        <SearchIcon size={14} className="shrink-0 text-gauge" />
        <input
          type="text"
          role="searchbox"
          value={query}
          onChange={(event) => onQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || query === "") return;
            event.preventDefault();
            event.stopPropagation();
            onQuery("");
          }}
          placeholder={name === "" ? "Find" : `Find in ${name}`}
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
            onClick={() => onQuery("")}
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
            onClick={onShowAll}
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
              items: (Object.keys(filters) as Filter[]).map((key) => ({
                key,
                label: filters[key],
                ...(key === filter
                  ? {
                      icon: <CheckIcon size={14} />,
                      "aria-label": `${filters[key]}, showing now`,
                    }
                  : {}),
                onSelect: () => onFilter(key),
                "data-testid": `browser-filter-${key}`,
              })),
            },
          ]}
        />
      )}
    </>
  );
}
