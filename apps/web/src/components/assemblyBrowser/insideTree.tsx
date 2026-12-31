/**
 * The rows for what is inside a sub-assembly, under its own row in the
 * assembly's tree. A level is made only once it is opened, or a search looks
 * through it. `AssemblyBrowser` has the tree; this has the part of it that is
 * another document's.
 */
import type { ReactNode } from "react";

import type { InnerParts, InnerRow } from "../../assembly/innerParts";
import type { FailedPart, Unmade } from "../../assembly/partFailures";
import type { AssemblyFilter } from "../../features/assemblyBrowserStore";
import { matchesSearch } from "../../features/partBrowser";
import type { VisibilityMode } from "../../viewport/instanceVisibility";
import { Quiet } from "../partBrowser/Quiet";
import { type ComponentFacts, ComponentRow, sameWord } from "./rows";

type Path = readonly string[];

export interface InsideInput {
  inner: InnerParts;
  /** Why there is nothing to list: "" while it is read, null once it is. */
  missing: string | null;
  query: string;
  filter: AssemblyFilter;
  isOpen: (key: string) => boolean;
  modeOf: (row: InnerRow) => VisibilityMode;
  failedByComponent: ReadonlyMap<string, readonly FailedPart[]>;
  unmade: ReadonlyMap<string, Unmade>;
  clashing: {
    measured: ReadonlySet<string>;
    unverifiedOnly: ReadonlySet<string>;
  };
  picked: InnerRow | null;
  rowState: (
    key: string,
  ) => Pick<
    Parameters<typeof ComponentRow>[0],
    "rowKey" | "selected" | "tabStop" | "lit" | "on"
  >;
}

export function insideTree({
  inner,
  missing,
  query,
  filter,
  isOpen,
  modeOf,
  failedByComponent,
  unmade,
  clashing,
  picked,
  rowState,
}: InsideInput) {
  const searching = query.trim() !== "" || filter !== "all";
  const failed = (row: InnerRow) =>
    (failedByComponent.get(row.componentId) ?? []).some(
      ({ partDocumentId }) =>
        partDocumentId !== null && inner.uses(row, partDocumentId),
    );
  const clash = (row: InnerRow): ComponentFacts["clash"] => {
    const { measured, unverifiedOnly } = clashing;
    if (measured.size + unverifiedOnly.size === 0) return null;
    const drawn = inner.drawn(row);
    return drawn.some((id) => measured.has(id))
      ? "measured"
      : drawn.some((id) => unverifiedOnly.has(id))
        ? "unverified"
        : null;
  };
  /** A search looks inside as well, at any depth. */
  const found = (path: Path) => inner.rows(path).some(matches);
  const matches = (row: InnerRow): boolean =>
    row.is === "set"
      ? row.parts.some(matches)
      : ((filter === "all" ||
          (filter === "wrong" && (failed(row) || clash(row) !== null)) ||
          (filter === "hidden" && modeOf(row) === "hidden")) &&
          matchesSearch(query, row.name, row.kind)) ||
        found(row.path);
  const listed = (rows: readonly InnerRow[]) =>
    searching ? rows.filter(matches) : rows;
  const openAt = (key: string, path: Path) =>
    isOpen(key) || (searching && found(path));
  const openOf = (row: InnerRow): boolean | undefined => {
    if (row.is === "part")
      return row.kind === "sub-assembly"
        ? openAt(row.key, row.path)
        : undefined;
    // The name copies share says it for all of them.
    const some =
      row.kind !== "copies" ||
      !row.parts.every(matches) ||
      row.parts.some((part) => found(part.path));
    return isOpen(row.key) || (searching && some);
  };
  const labelOf = (row: InnerRow) => (row.is === "part" ? row.label : row.name);

  const each = (
    rows: readonly InnerRow[],
    level: number,
    add: (
      row: InnerRow,
      at: { name: string; level: number; open?: boolean },
    ) => void,
  ) => {
    for (const row of listed(rows)) {
      const open = openOf(row);
      add(row, {
        name: labelOf(row),
        level,
        ...(open === undefined ? {} : { open }),
      });
      if (open === true)
        each(
          row.is === "set" ? row.rows : inner.rows(row.path),
          level + 1,
          add,
        );
    }
  };

  const holders = new Set(
    picked === null ? [] : [picked.componentId, ...inner.holders(picked)],
  );
  const draw = (rows: readonly InnerRow[], level: number): ReactNode => (
    <ul role="none">
      {listed(rows).map((row) => {
        const open = openOf(row);
        const view = modeOf(row);
        return (
          <li
            key={row.key}
            role="none"
            data-testid={row.is === "set" ? `inner-${row.kind}` : "inner-row"}
            data-name={row.name}
            data-visibility={view}
          >
            <ComponentRow
              {...rowState(row.key)}
              linked={false}
              unmade={sameWord(
                (row.is === "part" ? [row] : row.parts).map((part) =>
                  unmade.get(part.documentId),
                ),
              )}
              grounded="none"
              loose="none"
              moves={null}
              failed={failed(row)}
              clash={clash(row)}
              outOfDate={null}
              view={view}
              someHidden={0}
              inside
              level={level}
              id={row.key.slice("inner:".length)}
              name={labelOf(row)}
              fullName={row.name}
              kind={
                row.kind === "copies"
                  ? (row.parts[0]?.kind ?? "part")
                  : row.kind
              }
              copies={row.is === "part" ? 1 : row.parts.length}
              open={open}
              holdsSelected={open === false && holders.has(row.key)}
            />
            {open !== true
              ? null
              : row.is === "set"
                ? draw(row.rows, level + 1)
                : drawInside(row.path, level + 1)}
          </li>
        );
      })}
    </ul>
  );
  const drawInside = (path: Path, level: number): ReactNode => {
    const rows = inner.rows(path);
    if (rows.length > 0) return draw(rows, level);
    return (
      <Quiet testId="inner-empty">
        {missing === null ? "Nothing in it." : missing || "Loading…"}
      </Quiet>
    );
  };

  return {
    found,
    openAt,
    /** Every row on screen under *path*, top to bottom. */
    eachRow: (path: Path, level: number, add: Parameters<typeof each>[2]) =>
      each(inner.rows(path), level, add),
    rows: drawInside,
    /** Whether what is picked is inside this top-level component. */
    holdsPicked: (componentId: string) => holders.has(componentId),
  };
}
