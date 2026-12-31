/**
 * The material picker's swatches: found by eye, by family, or by name. Pointing
 * at one, or walking to it with the arrow keys, tries it on the model; a click
 * or Enter applies it.
 */
import { cx, ScrollRegion, TextField } from "@loft/design";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useLookPreview } from "../features/lookPreview";
import {
  groupItems,
  type PickItem,
  type PickKind,
  recentPicks,
  rememberPick,
} from "../features/materialPick";
import type { DensityUnit } from "../api/ownMaterials";
import { densityIn, densitySymbol } from "../features/ownMaterials";
import { LookSwatch } from "./LookSwatch";

/** Crossing the grid tries nothing; resting on a swatch does. */
const REST_MS = 70;

const trying = () => useLookPreview.getState().shown?.phase === "trying";

const HEADING = "pt-2 pb-1 font-body text-xs text-gauge";

const buttonsOf = (grid: HTMLElement) =>
  Array.from(grid.querySelectorAll<HTMLButtonElement>("button[data-pick]"));

/** The swatch *key* leads to from *from*: beside it, or in the next row. */
function next(
  all: readonly HTMLButtonElement[],
  from: HTMLButtonElement,
  key: string,
): HTMLButtonElement | undefined {
  const at = all.indexOf(from);
  if (key === "ArrowRight") return all[at + 1];
  if (key === "ArrowLeft") return all[at - 1];
  if (key === "Home") return all[0];
  if (key === "End") return all[all.length - 1];
  const down = key === "ArrowDown";
  if (!down && key !== "ArrowUp") return undefined;
  const here = from.getBoundingClientRect();
  const beyond = (down ? all.slice(at + 1) : all.slice(0, at).reverse()).filter(
    (one) => one.getBoundingClientRect().top !== here.top,
  );
  const row = beyond[0]?.getBoundingClientRect().top;
  return beyond
    .filter((one) => one.getBoundingClientRect().top === row)
    .sort(
      (a, b) =>
        Math.abs(a.getBoundingClientRect().left - here.left) -
        Math.abs(b.getBoundingClientRect().left - here.left),
    )[0];
}

export interface LookGridProps<K extends string> {
  kind: PickKind;
  items: readonly PickItem<K>[];
  /** What every target has now. */
  current: K | null;
  /** Nothing to apply it to. */
  disabled: boolean;
  /** A choice is being saved. */
  busy: boolean;
  onTry: (item: PickItem<K>) => void;
  onPutBack: () => void;
  onPick: (item: PickItem<K>) => void;
  /** Take back one step (Escape typed in the search). */
  onEscape: () => void;
  /** A right-click on a swatch, at the pointer. */
  onMenu?: (item: PickItem<K>, at: { x: number; y: number }) => void;
  /** The unit densities are listed in. */
  densityUnit?: DensityUnit;
  /** Off where another field is typed in first. */
  autoFocus?: boolean;
  /** What is said when there is nothing to list. */
  empty: string;
  /** What is said when *query* finds nothing, when there is more to say. */
  missing?: (query: string) => string | null;
  children?: ReactNode;
}

export function LookGrid<K extends string>({
  kind,
  items,
  current,
  disabled,
  busy,
  onTry,
  onPutBack,
  onPick,
  onEscape,
  onMenu,
  densityUnit = "kg/m3",
  autoFocus = true,
  empty,
  missing,
  children,
}: LookGridProps<K>) {
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState(() => recentPicks(kind));
  const grid = useRef<HTMLDivElement | null>(null);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(rest.current), []);
  // It opens at what is chosen now, and stays there while the list is still
  // coming in; once the user moves in it, it is theirs.
  const moved = useRef(false);
  useLayoutEffect(() => {
    const chosen = grid.current?.querySelector<HTMLElement>("[data-chosen]");
    const view = grid.current?.closest<HTMLElement>(".overflow-y-auto");
    if (moved.current || chosen == null || view == null) return;
    const [at, frame] = [chosen, view].map((one) =>
      one.getBoundingClientRect(),
    ) as [DOMRect, DOMRect];
    view.scrollTop += at.top - frame.top - (frame.height - at.height) / 2;
  }, [items]);
  const leave = () => {
    clearTimeout(rest.current);
    onPutBack();
  };

  const groups = groupItems(items, query);
  const used =
    query.trim() === ""
      ? recent.flatMap((key) => items.find((item) => item.key === key) ?? [])
      : [];
  // One Tab stop: on what is applied now, else on the first swatch.
  const stop = groups.some((group) =>
    group.items.some((i) => i.key === current),
  )
    ? current
    : groups[0]?.items[0]?.key;

  const swatch = (item: PickItem<K>, again: boolean) => (
    <button
      key={item.key}
      type="button"
      data-pick={item.key}
      data-chosen={!again && current === item.key ? "" : undefined}
      data-testid={
        again
          ? `${kind}-recent-${item.key}`
          : kind === "material"
            ? `material-option-${item.key}`
            : `appearance-look-${item.key}`
      }
      aria-label={
        item.density === null
          ? item.name
          : `${item.name}, ${densityIn(item.density, densityUnit)} ${densitySymbol(densityUnit)}`
      }
      title={item.name}
      aria-pressed={current === item.key}
      aria-disabled={busy || undefined}
      disabled={disabled}
      tabIndex={!again && item.key === stop ? 0 : -1}
      onPointerEnter={() => {
        clearTimeout(rest.current);
        rest.current = setTimeout(() => onTry(item), REST_MS);
      }}
      onPointerLeave={() => clearTimeout(rest.current)}
      onFocus={(event) => {
        // A click focuses too, and is about to apply it.
        if (event.currentTarget.matches(":focus-visible")) onTry(item);
      }}
      onContextMenu={(event) => {
        if (onMenu === undefined) return;
        event.preventDefault();
        clearTimeout(rest.current);
        onMenu(item, { x: event.clientX, y: event.clientY });
      }}
      onClick={() => {
        if (busy) return;
        clearTimeout(rest.current);
        setRecent(rememberPick(kind, item.key));
        onPick(item);
      }}
      className={cx(
        "flex min-w-0 flex-col items-center gap-1 rounded-sm border px-1 py-1.5 text-center outline-none transition-colors duration-fast hover:bg-carbide focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass disabled:opacity-40",
        current === item.key ? "border-brass bg-carbide" : "border-transparent",
        busy && "cursor-progress opacity-50",
      )}
    >
      <LookSwatch look={item.look} size="tile" />
      <span className="line-clamp-3 max-w-full break-words font-body text-2xs leading-tight text-mist">
        {item.name}
      </span>
      {item.density === null ? null : (
        <span className="font-data text-2xs leading-none tabular-nums text-gauge">
          {densityIn(item.density, densityUnit)}
        </span>
      )}
    </button>
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    moved.current = true;
    const from = event.target;
    if (grid.current === null || !(from instanceof HTMLButtonElement)) return;
    if (from.dataset["pick"] === undefined) return;
    const to = next(buttonsOf(grid.current), from, event.key);
    if (!/^(Arrow|Home$|End$)/.test(event.key)) return;
    // The arrows and Home also turn the view; here they walk the swatches.
    event.preventDefault();
    event.stopPropagation();
    to?.focus();
    to?.scrollIntoView?.({ block: "nearest" });
  };

  return (
    <>
      <div className="px-3 pt-2 pb-1">
        <TextField
          label={kind === "material" ? "Find a material" : "Find a look"}
          hideLabel
          autoFocus={autoFocus}
          type="text"
          placeholder={kind === "material" ? "Find a material" : "Find a look"}
          value={query}
          data-testid="picker-search"
          onChange={(event) => {
            moved.current = true;
            setQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              // The look being tried first, then what was typed.
              event.preventDefault();
              event.stopPropagation();
              if (query === "" || trying()) onEscape();
              else setQuery("");
            } else if (event.key === "ArrowDown" && grid.current !== null) {
              event.preventDefault();
              buttonsOf(grid.current)[0]?.focus();
            }
          }}
        />
      </div>
      <ScrollRegion
        label={kind === "material" ? "Materials" : "Looks"}
        className="min-h-0 grow"
      >
        <div
          ref={grid}
          role="group"
          aria-label={kind === "material" ? "Materials" : "Looks"}
          data-testid="picker-grid"
          className="px-3 pb-2"
          onWheel={() => (moved.current = true)}
          onPointerDown={() => (moved.current = true)}
          onKeyDown={onKeyDown}
          onPointerLeave={leave}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) leave();
          }}
        >
          {used.length > 0 ? (
            <section aria-label="Recently used">
              <h3 className={HEADING}>Recently used</h3>
              <div className="grid grid-cols-4 gap-1">
                {used.map((item) => swatch(item, true))}
              </div>
            </section>
          ) : null}
          {groups.map(({ family, items: own }) => (
            <section key={family} aria-label={family}>
              <h3 className={HEADING}>{family}</h3>
              <div className="grid grid-cols-4 gap-1">
                {own.map((item) => swatch(item, false))}
              </div>
            </section>
          ))}
          {groups.length === 0 ? (
            <p className="py-3 font-body text-xs text-gauge" role="status">
              {items.length === 0
                ? empty
                : (missing?.(query) ?? `Nothing matches “${query}”.`)}
            </p>
          ) : null}
        </div>
        {children}
      </ScrollRegion>
    </>
  );
}
