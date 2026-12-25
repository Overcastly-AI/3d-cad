/**
 * EXPORT: one button at the top right of every document, with the formats in
 * its menu. It is the only export button in the product, so what it says is the
 * whole truth about the file: "Export partial" stays on the button while the
 * file would leave something out, and the menu says what.
 */
import { CaretDownIcon, ExportIcon } from "@loft/design";
import { type ReactNode, useEffect } from "react";

import type { ExportedFile, ExportFormat } from "../../api/exportPart";
import {
  EXPORT_FORMATS,
  useExportAction,
  useExportRequestStore,
} from "../../features/exportAction";
import { type ExportFamily, useLastExport } from "../../features/lastExport";
import { ExportConfirm } from "../ExportConfirm";
import { HeaderAlert } from "./HeaderAlert";
import { HeaderMenu } from "./HeaderMenu";

export interface ExportMenuFormat {
  format: string;
  label: string;
  /** What the file is for, in a few words. */
  description: string;
  icon: ReactNode;
  shortcut?: string;
}

/** What the button and the menu say about the file before it is written. */
export interface ExportMenuGate {
  /** Set = no format can be written, and why, in a word or two. */
  blockedReason?: string | undefined;
  /** The file would leave something out: the button says "Export partial". */
  partial?: boolean;
  /** The state in words when it is not simply ready ("Partial · 1 joint"). */
  statusLabel?: string | undefined;
  /** The sentence over the formats. */
  notice?: { text: string; tone: "flag" | "quiet" } | null;
  /** QA hook, `data-export-state`. */
  state?: string | undefined;
}

export interface ExportMenuProps extends ExportMenuGate {
  /** `${prefix}-controls|button|menu|status|notice|<format>`. */
  testIdPrefix: string;
  family: ExportFamily;
  formats: readonly ExportMenuFormat[];
  /** A file is being written. */
  busy: boolean;
  /** The last attempt failed (`children` say how). */
  failed?: boolean;
  onExport: (format: string) => void;
  /** The menu is opening: what hung under the button is over. */
  onOpen?: () => void;
  /** What hangs under the button: a question, or a failure. */
  children?: ReactNode;
}

export function ExportMenu({
  testIdPrefix,
  family,
  formats,
  blockedReason,
  partial = false,
  statusLabel,
  notice = null,
  state,
  busy,
  failed = false,
  onExport,
  onOpen,
  children,
}: ExportMenuProps) {
  const last = useLastExport((store) => store.last[family]);
  const blocked = blockedReason !== undefined;
  const flagged = partial && notice?.tone === "flag";
  const status =
    blockedReason ??
    (busy ? "Writing…" : failed ? "Failed" : (statusLabel ?? "Ready"));
  const note =
    notice ??
    (blockedReason === undefined
      ? null
      : { text: blockedReason, tone: "quiet" as const });
  return (
    <div
      role="group"
      aria-label="Export"
      className="relative flex"
      data-testid={`${testIdPrefix}-controls`}
      data-export-state={state}
    >
      <HeaderMenu
        label="Export"
        nameFromContent
        align="end"
        title={note?.text}
        aria-busy={busy}
        data-testid={`${testIdPrefix}-button`}
        initialKey={last}
        onOpen={onOpen}
        note={
          note === null
            ? undefined
            : { ...note, "data-testid": `${testIdPrefix}-notice` }
        }
        sections={[
          {
            key: "formats",
            items: formats.map(
              ({ format, label, description, icon, shortcut }) => ({
                key: format,
                label,
                description,
                icon,
                shortcut,
                detail: format === last ? "Last used" : undefined,
                disabled: blocked || busy,
                onSelect: () => onExport(format),
                "data-testid": `${testIdPrefix}-${format}`,
              }),
            ),
          },
        ]}
        className={`gap-2 rounded-sm border bg-carbide px-3 font-body text-sm hover:border-gauge ${
          flagged ? "border-flag text-flag" : "border-etch text-mist"
        }`}
      >
        <ExportIcon size={16} />
        <span>
          {busy
            ? "Exporting…"
            : partial
              ? "Export partial"
              : statusLabel === undefined
                ? "Export"
                : `Export · ${statusLabel}`}
        </span>
        <CaretDownIcon size={12} />
      </HeaderMenu>
      {/* The same facts for a screen reader, spoken as they change. */}
      <span
        aria-live="polite"
        className="sr-only"
        data-testid={`${testIdPrefix}-status`}
      >
        {status}
      </span>
      {children}
    </div>
  );
}

export interface ModelExportMenuProps extends ExportMenuGate {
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
}

/** Export for a part or an assembly: STEP, STL, 3MF, GLB. */
export function ModelExportMenu({
  testIdPrefix,
  exporter,
  confirmReason = null,
  confirmLabel = null,
  ...gate
}: ModelExportMenuProps) {
  const { busy, failure, request, armed, confirm, cancel, dismiss } =
    useExportAction(exporter, confirmReason !== null);
  const blocked = gate.blockedReason !== undefined;

  // An export asked for by the search or a right-click runs as a click would.
  const asked = useExportRequestStore((s) => s.format);
  useEffect(() => {
    if (asked === null) return;
    useExportRequestStore.getState().ask(null);
    if (!blocked && busy === null) request(asked);
  }, [asked, blocked, busy, request]);

  return (
    <ExportMenu
      {...gate}
      testIdPrefix={testIdPrefix}
      family="model"
      formats={EXPORT_FORMATS}
      busy={busy !== null}
      failed={failure !== null}
      onExport={(format) => request(format as ExportFormat)}
      onOpen={() => {
        dismiss();
        cancel();
      }}
    >
      {armed !== null && confirmReason !== null ? (
        <ExportConfirm
          format={armed}
          reason={confirmReason}
          label={confirmLabel}
          testIdPrefix={testIdPrefix}
          onConfirm={confirm}
          onCancel={cancel}
          className="absolute right-0 top-full z-menu mt-1 w-[18rem] border border-etch bg-anvil px-3 py-2 shadow-float"
        />
      ) : failure !== null ? (
        <HeaderAlert
          text={failure}
          side="right"
          onDismiss={dismiss}
          data-testid={`${testIdPrefix}-error`}
        />
      ) : null}
    </ExportMenu>
  );
}
