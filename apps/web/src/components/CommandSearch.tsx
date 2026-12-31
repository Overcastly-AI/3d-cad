import { formatChord, Kbd, SearchIcon, ToolButton } from "@loft/design";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  closeCommandSearch,
  openCommandSearch,
  useCommandSearch,
} from "../features/commandSearch";
import { useGlobalKeys, useModalLayer } from "../lib/modalGate";
import { rankCommands, type CommandEntry } from "../shortcuts/commandSearch";
import {
  CHORD_COMMAND_SEARCH_KEY,
  KEY_COMMAND_SEARCH,
} from "../shortcuts/registry";

/**
 * COMMAND SEARCH (benchmark 2026-12, top-15 item 14): `/` or Ctrl+K, type a
 * few letters of any command, Enter runs it. Fusion's S box and SolidWorks'
 * command search; `S` itself has been Sweep since it shipped here, and a moved
 * shortcut is worse than a missing one (`registry.ts`), so the search takes
 * `/`, the key every search box on the web answers to, and Ctrl+K.
 *
 * Each row prints the command's own shortcut, so the search also teaches the
 * keyboard; a command that cannot run now is listed, dimmed, with the reason
 * (Fusion greys it the same way) rather than hidden, so "where is Draft" has an
 * answer even before there is a body.
 *
 * It holds the keyboard while open (a modal layer, as the key card does), so
 * the letters typed into it never reach the workspace's own shortcuts.
 */
export function CommandSearchHost({
  commands,
  footer,
}: {
  /** The workspace's commands; null while it takes no commands (sketching). */
  commands: readonly CommandEntry[] | null;
  /** A line under the results, for what the search cannot run. */
  footer?: ((query: string) => ReactNode) | undefined;
}) {
  const open = useCommandSearch((store) => store.open);
  const offered = commands === null ? "held" : "ready";
  useLayoutEffect(() => {
    useCommandSearch.setState(
      offered === "ready" ? { offered } : { offered, open: false },
    );
  }, [offered]);
  useLayoutEffect(
    () => () => useCommandSearch.setState({ offered: null, open: false }),
    [],
  );
  useGlobalKeys(
    "the command search",
    commands === null
      ? null
      : (event: KeyboardEvent) => {
          if (event.altKey) return;
          const chord =
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === CHORD_COMMAND_SEARCH_KEY;
          const slash =
            !event.ctrlKey &&
            !event.metaKey &&
            event.key === KEY_COMMAND_SEARCH;
          if (!chord && !slash) return;
          event.preventDefault();
          openCommandSearch();
        },
  );
  if (!open || commands === null) return null;
  return (
    <CommandSearch
      commands={commands}
      footer={footer}
      onClose={closeCommandSearch}
    />
  );
}

/** The search as a button, for the hand that is on the mouse. */
export function CommandSearchButton() {
  const offered = useCommandSearch((store) => store.offered);
  if (offered === null) return null;
  return (
    <ToolButton
      icon={<SearchIcon size={16} />}
      label="Search commands"
      shortcut={KEY_COMMAND_SEARCH}
      aria-label="Search commands"
      aria-haspopup="dialog"
      disabled={offered === "held"}
      caption={offered === "held" ? "Finish what is open first" : undefined}
      data-testid="command-search-button"
      onClick={openCommandSearch}
    />
  );
}

export function CommandSearch({
  commands,
  footer,
  onClose,
}: {
  commands: readonly CommandEntry[];
  footer?: ((query: string) => ReactNode) | undefined;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocusTo = useRef<Element | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const results = rankCommands(commands, query);
  const current = results[Math.min(active, results.length - 1)];

  useEffect(() => {
    returnFocusTo.current = document.activeElement;
    inputRef.current?.focus();
    return () => {
      const target = returnFocusTo.current;
      if (target instanceof HTMLElement && target.isConnected) target.focus();
    };
  }, []);

  const run = useCallback(
    (entry: CommandEntry | undefined) => {
      if (entry === undefined || entry.unavailable !== null) return;
      // Close FIRST: the command may open an editor that wants the focus, and
      // the close hands focus back to where it was before the search.
      onClose();
      entry.run();
    },
    [onClose],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent, insidePanel: boolean) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        const count = Math.max(1, results.length);
        setActive(
          (index) => (Math.min(index, count - 1) + step + count) % count,
        );
        return;
      }
      if (event.key === "Enter") {
        // A button under the results takes its own Enter.
        if (event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        run(current);
        return;
      }
      if (!insidePanel) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    },
    [current, onClose, results.length, run],
  );
  useModalLayer("the command search", panelRef, onKeyDown);

  return (
    <div
      className="fixed inset-0 z-menu flex items-start justify-center bg-carbide/60 p-4 pt-[14vh]"
      data-testid="command-search-backdrop"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command search"
        data-testid="command-search"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md border border-hairline bg-anvil text-mist"
      >
        <div className="flex items-center gap-2 border-b border-hairline bg-carbide px-3 py-2">
          <Kbd aria-hidden="true">{KEY_COMMAND_SEARCH}</Kbd>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={
              current === undefined ? undefined : `${listId}-${current.id}`
            }
            aria-label="Search commands"
            placeholder="Search commands…"
            spellCheck={false}
            autoComplete="off"
            data-testid="command-search-input"
            className="w-full min-w-0 bg-transparent font-data text-md text-mist outline-none placeholder:text-gauge"
          />
        </div>
        <ul
          id={listId}
          role="listbox"
          aria-label="Commands"
          className="max-h-[50vh] overflow-y-auto py-1"
        >
          {results.length === 0 ? (
            <li
              className="px-3 py-2 font-body text-xs text-gauge"
              data-testid="command-search-empty"
            >
              No command matches “{query}”.
            </li>
          ) : (
            results.map((entry) => {
              const selected = entry === current;
              const disabled = entry.unavailable !== null;
              return (
                <li
                  key={entry.id}
                  id={`${listId}-${entry.id}`}
                  role="option"
                  aria-selected={selected}
                  aria-disabled={disabled || undefined}
                  data-testid={`command-${entry.id}`}
                  onMouseEnter={() =>
                    setActive(results.findIndex((r) => r.id === entry.id))
                  }
                  onClick={() => run(entry)}
                  className={`flex min-h-target-dense cursor-default items-center gap-3 border-l-2 px-3 py-1 ${
                    selected ? "border-brass bg-carbide" : "border-transparent"
                  }`}
                >
                  <span
                    className={`min-w-0 grow truncate font-body text-sm ${
                      disabled ? "text-gauge" : "text-mist"
                    }`}
                  >
                    {entry.label}
                    {disabled ? (
                      <span className="text-gauge"> — {entry.unavailable}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 font-display text-2xs uppercase tracking-[0.14em] text-gauge">
                    {entry.group}
                  </span>
                  {entry.keys === undefined ? null : (
                    <Kbd>{formatChord(entry.keys)}</Kbd>
                  )}
                </li>
              );
            })
          )}
        </ul>
        {footer?.(query)}
      </div>
    </div>
  );
}
