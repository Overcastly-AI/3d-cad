/**
 * OUTPUT: one button at the top right of every document, and the drawer it
 * opens beside the view. It is the only way a file leaves Loft, so what the
 * button says is the whole truth about the file: "partial" stays on it while
 * the file would leave something out, and the drawer says what.
 *
 * The header mounts it and it holds the export, so an export goes on, and says
 * how it went, whether the drawer is open or not.
 */
import {
  Button,
  CloseIcon,
  cx,
  ExportIcon,
  formatChord,
  Kbd,
} from "@loft/design";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useRef,
} from "react";
import { createPortal } from "react-dom";

import type { ExportedFile, ExportFormat } from "../api/exportPart";
import {
  EXPORT_FORMATS,
  useExportAction,
  useExportRequestStore,
} from "../features/exportAction";
import { type ExportFamily, useLastExport } from "../features/lastExport";
import {
  closeOutput,
  isOutputChord,
  openOutput,
  outputHeld,
  refuseOutput,
  showOutput,
  useOutput,
  useOutputHeld,
} from "../features/output";
import { useGlobalKeys } from "../lib/modalGate";
import { CHORD_OUTPUT } from "../shortcuts/registry";
import { ExportConfirm } from "./ExportConfirm";
import { RenderSection } from "./RenderSection";

export interface OutputFormat {
  format: string;
  label: string;
  /** What the file is for, in a few words. */
  description: string;
  icon: ReactNode;
  shortcut?: string;
}

/** What the button and the drawer say about the file before it is written. */
export interface OutputGate {
  /** Set = no format can be written, and why, in a word or two. */
  blockedReason?: string | undefined;
  /** The file would leave something out: the button says "partial". */
  partial?: boolean;
  /** The state in words when it is not simply ready ("Partial · 1 joint"). */
  statusLabel?: string | undefined;
  /** The sentence over the formats. */
  notice?: { text: string; tone: "flag" | "quiet" } | null;
  /** What can be done about it from here. */
  noticeAction?: { label: string; run: () => void } | null;
  /** QA hook, `data-export-state`. */
  state?: string | undefined;
}

export interface OutputProps extends OutputGate {
  /** `${prefix}-controls|button|status|notice|again|<format>`. */
  testIdPrefix: string;
  family: ExportFamily;
  /** The first is offered until a format has been used. */
  formats: readonly OutputFormat[];
  /** A file is being written. */
  busy: boolean;
  onExport: (format: string) => void;
  /** A question to answer before the file is written. */
  question?: { format: string; reason: string; label?: string | null } | null;
  onAnswer?: (write: boolean) => void;
  /** How the last attempt failed. */
  failure?: string | null;
  onDismiss?: () => void;
  /** The view can be made into a picture. */
  render?: boolean;
}

/** How long a refusal stays: long enough to read twice. */
const REFUSAL_MS = 5_000;

const toDock = (dock: HTMLDivElement | null) => useOutput.setState({ dock });

/** The page's place for the drawer: beside the view, which narrows for it. */
export function OutputDock() {
  useEffect(() => closeOutput, []);
  return <div ref={toDock} className="contents" />;
}

const onEscape = (event: ReactKeyboardEvent) => {
  if (event.key !== "Escape" || !useOutput.getState().open) return;
  event.preventDefault();
  event.stopPropagation();
  closeOutput();
};

export function Output({
  testIdPrefix,
  family,
  formats,
  blockedReason,
  partial = false,
  statusLabel,
  notice = null,
  noticeAction = null,
  state,
  busy,
  onExport,
  question = null,
  onAnswer,
  failure = null,
  onDismiss,
  render = false,
}: OutputProps) {
  const open = useOutput((store) => store.open);
  const dock = useOutput((store) => store.dock);
  const focus = useOutput((store) => store.focus);
  const lock = useOutputHeld();
  const refused = useOutput((store) => store.refused);
  const last = useLastExport((store) => store.last[family]);
  const button = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const blocked = blockedReason !== undefined;
  const failed = failure !== null;
  const flagged = failed || (partial && notice?.tone === "flag");
  const status =
    blockedReason ??
    (busy ? "Writing…" : failed ? "Failed" : (statusLabel ?? "Ready"));
  const note =
    notice ??
    (blockedReason === undefined
      ? null
      : { text: blockedReason, tone: "quiet" as const });
  const again = formats.find(({ format }) => format === last);
  const first = again ?? formats[0];
  const held = blocked || busy;
  const write = (format: string, event: ReactMouseEvent) => {
    // The second click of a double-click is not a second file.
    if (!held && event.detail < 2) onExport(format);
  };

  useGlobalKeys(
    "output",
    (event) => {
      if (!isOutputChord(event)) return;
      // Also when nothing comes of it: a browser would search with it.
      event.preventDefault();
      if (event.repeat) return;
      if (open && drawer.current?.contains(document.activeElement))
        closeOutput();
      else openOutput("export");
    },
    { whileTyping: true },
  );

  // A question or a failure is said in the drawer, wherever the export was
  // asked for: the search and a drawing's keys write without opening it.
  // With a tool open it is said when the tool is done.
  const asking = question?.format ?? null;
  const unsaid = useRef(false);
  useEffect(() => {
    unsaid.current = asking !== null || failure !== null;
  }, [asking, failure]);
  useEffect(() => {
    if (!unsaid.current || lock !== null) return;
    unsaid.current = false;
    showOutput();
  }, [asking, failure, lock]);

  useEffect(() => {
    if (refused === null) return;
    const done = setTimeout(
      () => useOutput.setState({ refused: null }),
      REFUSAL_MS,
    );
    return () => clearTimeout(done);
  }, [refused]);

  const shown = open && dock !== null;
  useEffect(() => {
    if (!shown || focus === null) return;
    const start =
      focus.on === "render"
        ? drawer.current?.querySelector<HTMLElement>("[data-render-start]")
        : null;
    (start ?? main.current)?.focus();
  }, [shown, focus]);

  // Closed with the focus in it: back to the button that opens it.
  const answer = useRef(onAnswer);
  useEffect(() => {
    answer.current = onAnswer;
  });
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !open) {
      answer.current?.(false);
      // A tool that closed it takes the keys itself.
      if (
        document.activeElement === document.body &&
        useOutput.getState().holds.length === 0
      )
        button.current?.focus();
    }
    was.current = open;
  }, [open]);

  const respond = (write: boolean) => {
    onAnswer?.(write);
    main.current?.focus();
  };
  const word = failed ? "failed" : partial ? "partial" : statusLabel;
  const noticeId = `${testIdPrefix}-notice`;
  return (
    <div
      role="group"
      aria-label="Output"
      className="relative flex shrink-0"
      data-testid={`${testIdPrefix}-controls`}
      data-export-state={state}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-busy={busy}
        // Not `disabled`: pressed, it says what has to be finished.
        aria-disabled={lock !== null || undefined}
        title={
          lock ??
          note?.text ??
          `${render ? "Export or render" : "Export"} (${formatChord(CHORD_OUTPUT)})`
        }
        data-testid={`${testIdPrefix}-button`}
        // Held, it leaves the focus with the tool, whose Esc and Enter go on.
        onMouseDown={(event) => {
          if (lock !== null) event.preventDefault();
        }}
        onClick={() => (open ? closeOutput() : openOutput("export"))}
        onKeyDown={onEscape}
        className={cx(
          "inline-flex min-h-target items-center gap-1.5 rounded-sm border bg-carbide px-2.5",
          "whitespace-nowrap font-body text-sm transition-colors duration-fast",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass",
          lock !== null && "opacity-50",
          open
            ? "border-brass text-mist"
            : flagged
              ? "border-flag text-mist hover:border-gauge"
              : "border-etch text-mist hover:border-gauge",
        )}
      >
        <ExportIcon size={16} />
        <span>
          {busy ? "Exporting…" : "Output"}
          {busy || word === undefined ? null : (
            <>
              {" "}
              <span
                className={cx("pl-1", flagged ? "text-flag" : "text-gauge")}
              >
                {word}
              </span>
            </>
          )}
        </span>
      </button>
      {refused === null ? null : (
        <p
          role="alert"
          data-testid={`${testIdPrefix}-held`}
          className="absolute right-0 top-full z-menu mt-1 whitespace-nowrap border border-etch bg-anvil px-3 py-2 font-body text-xs text-mist shadow-float"
        >
          {refused}
        </p>
      )}
      {/* The same facts for a screen reader, spoken as they change. */}
      <span
        aria-live="polite"
        className="sr-only"
        data-testid={`${testIdPrefix}-status`}
      >
        {status}
      </span>
      {shown
        ? createPortal(
            <aside
              ref={drawer}
              aria-label="Output"
              data-testid="output-drawer"
              tabIndex={-1}
              onKeyDown={onEscape}
              className="flex w-output shrink-0 flex-col overflow-y-auto border-l border-hairline bg-anvil outline-none"
            >
              <header className="flex shrink-0 items-center border-b border-hairline py-1 pl-3 pr-1.5">
                <h2 className="grow font-body text-sm font-semibold text-mist">
                  Output
                </h2>
                <button
                  type="button"
                  aria-label="Close Output"
                  title="Close (Esc)"
                  data-testid="output-close"
                  onClick={closeOutput}
                  className="flex min-h-target-dense min-w-target-dense items-center justify-center rounded-sm text-gauge hover:text-mist focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                >
                  <CloseIcon size={14} />
                </button>
              </header>
              <section
                aria-label="Export"
                className="shrink-0 border-b border-hairline px-3 pb-3 pt-2.5"
              >
                <h3 className="font-body text-xs font-semibold text-mist">
                  Export
                </h3>
                {note === null ? null : (
                  <div
                    className={cx(
                      "mt-2 border border-dashed px-2.5 py-2 font-body text-xs",
                      note.tone === "flag"
                        ? "border-flag text-flag"
                        : "border-etch text-mist",
                    )}
                  >
                    {statusLabel === undefined || blocked ? null : (
                      <p className="font-semibold">{statusLabel}</p>
                    )}
                    <p id={noticeId} data-testid={noticeId}>
                      {note.text}
                    </p>
                    {noticeAction === null ? null : (
                      <button
                        type="button"
                        data-testid={`${testIdPrefix}-notice-action`}
                        onClick={noticeAction.run}
                        className="min-h-target-dense font-medium text-brass hover:text-brass-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                      >
                        {noticeAction.label}
                      </button>
                    )}
                  </div>
                )}
                {first === undefined ? null : (
                  <Button
                    ref={main}
                    variant="solid"
                    // Not `disabled`: it keeps the focus while a file is
                    // written, and the reason can be read by key.
                    aria-disabled={held || undefined}
                    aria-describedby={note === null ? undefined : noticeId}
                    data-testid={`${testIdPrefix}-again`}
                    onClick={(event) => write(first.format, event)}
                    className={cx(
                      "mt-2 min-h-target w-full",
                      held && "cursor-not-allowed opacity-50 hover:bg-brass",
                    )}
                  >
                    {busy
                      ? "Exporting…"
                      : `Export ${first.label}${again === undefined ? "" : " again"}`}
                    <Kbd className="border-carbide/40 bg-transparent text-carbide">
                      Enter
                    </Kbd>
                  </Button>
                )}
                {question === null ? null : (
                  <ExportConfirm
                    format={question.format}
                    reason={question.reason}
                    label={question.label ?? null}
                    testIdPrefix={testIdPrefix}
                    onConfirm={() => respond(true)}
                    onCancel={() => respond(false)}
                    className="mt-2 border border-flag px-2.5 py-2"
                  />
                )}
                {failure === null ? null : (
                  <div className="mt-2 border border-flag px-2.5 py-2">
                    <p
                      role="alert"
                      data-testid={`${testIdPrefix}-error`}
                      className="font-body text-xs text-flag"
                    >
                      {failure}
                    </p>
                    <Button
                      size="dense"
                      className="mt-1.5"
                      onClick={() => {
                        onDismiss?.();
                        main.current?.focus();
                      }}
                    >
                      Dismiss
                    </Button>
                  </div>
                )}
                <ul className="-mx-3 mt-2">
                  {formats.map(
                    ({ format, label, description, icon, shortcut }) => (
                      <li key={format}>
                        <button
                          type="button"
                          aria-label={label}
                          aria-description={description}
                          aria-disabled={held || undefined}
                          data-testid={`${testIdPrefix}-${format}`}
                          onClick={(event) => write(format, event)}
                          className={cx(
                            "flex w-full items-center gap-2.5 px-3 py-1 text-left font-body text-sm",
                            "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass",
                            held
                              ? "cursor-not-allowed opacity-50"
                              : "hover:bg-hairline/50",
                          )}
                        >
                          <span aria-hidden className="shrink-0 text-gauge">
                            {icon}
                          </span>
                          <span className="w-10 shrink-0 font-semibold text-mist">
                            {label}
                          </span>
                          <span className="min-w-0 grow truncate text-gauge">
                            {description}
                          </span>
                          {shortcut === undefined ? null : (
                            <Kbd>{shortcut}</Kbd>
                          )}
                        </button>
                      </li>
                    ),
                  )}
                </ul>
              </section>
              {render ? <RenderSection /> : null}
            </aside>,
            dock,
          )
        : null}
    </div>
  );
}

export interface ModelOutputProps extends OutputGate {
  testIdPrefix: string;
  /** Fetch the file for a format; the caller binds the part or assembly. */
  exporter: (format: ExportFormat) => Promise<ExportedFile>;
  /**
   * Set = a format asks once before it writes, and this is why. The assembly
   * sets it while a mate or joint did not solve (QA 2026-10-10).
   */
  confirmReason?: string | null;
  /** The confirm button's words when they are not the pose default. */
  confirmLabel?: string | null;
  render?: boolean;
}

/** Output of a part or an assembly: STEP, STL, 3MF, GLB, and a picture. */
export function ModelOutput({
  exporter,
  confirmReason = null,
  confirmLabel = null,
  ...rest
}: ModelOutputProps) {
  const { busy, failure, request, armed, confirm, cancel, dismiss } =
    useExportAction(exporter, confirmReason !== null);
  const { blockedReason } = rest;

  // An export asked for by the search or a right-click runs as a click would.
  const asked = useExportRequestStore((s) => s.format);
  useEffect(() => {
    if (asked === null) return;
    useExportRequestStore.getState().ask(null);
    if (outputHeld()) return;
    if (blockedReason !== undefined) refuseOutput(blockedReason);
    else if (busy === null) request(asked);
  }, [asked, blockedReason, busy, request]);

  return (
    <Output
      {...rest}
      family="model"
      formats={EXPORT_FORMATS}
      busy={busy !== null}
      onExport={(format) => request(format as ExportFormat)}
      question={
        armed === null || confirmReason === null
          ? null
          : { format: armed, reason: confirmReason, label: confirmLabel }
      }
      onAnswer={(write) => (write ? confirm() : cancel())}
      failure={failure}
      onDismiss={dismiss}
    />
  );
}
