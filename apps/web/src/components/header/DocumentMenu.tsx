/**
 * The document's name, and the menu on it: what Fusion keeps under File. Rename
 * happens in place, because the name is the thing being changed.
 */
import { CaretDownIcon, type ContextMenuSection } from "@loft/design";
import { useEffect, useRef, useState } from "react";

import { HeaderAlert } from "./HeaderAlert";
import { HeaderMenu } from "./HeaderMenu";

/** The server's limit on a document name. */
const NAME_MAX = 200;

export interface DocumentMenuProps {
  name: string;
  /** Test hook on the name itself: `part-name`, `assembly-name`. */
  testId: string;
  /** Save a new name; a refusal is thrown, and shown under the field. */
  onRename: (name: string) => Promise<void>;
  /** Why it cannot be renamed yet ("Loading…"), or null. */
  renameBlocked?: string | null;
  /** The row under Rename, for a document that has settings. */
  onSettings?: (() => void) | undefined;
  sections?: readonly ContextMenuSection[];
  /** A row that failed, said under the name. */
  error?: string | null;
  onDismissError?: () => void;
}

export function DocumentMenu({
  name,
  testId,
  onRename,
  renameBlocked = null,
  onSettings,
  sections = [],
  error = null,
  onDismissError,
}: DocumentMenuProps) {
  const [renaming, setRenaming] = useState(false);
  if (renaming) {
    return (
      <RenameField
        name={name}
        onRename={onRename}
        onClose={() => setRenaming(false)}
      />
    );
  }
  return (
    <span className="relative flex min-w-0">
      <HeaderMenu
        label={`${name}, document menu`}
        data-testid="document-menu"
        onOpen={onDismissError}
        className="min-w-0 gap-1.5 rounded-sm px-2 font-body text-md font-medium text-mist hover:bg-carbide aria-expanded:bg-carbide"
        sections={[
          {
            key: "document",
            items: [
              {
                key: "rename",
                label: "Rename",
                "data-testid": "document-rename",
                disabled: renameBlocked !== null,
                ...(renameBlocked === null
                  ? {}
                  : { disabledReason: renameBlocked }),
                onSelect: () => setRenaming(true),
              },
              ...(onSettings === undefined
                ? []
                : [
                    {
                      key: "settings",
                      label: "Document settings",
                      "data-testid": "document-settings",
                      onSelect: onSettings,
                    },
                  ]),
            ],
          },
          ...sections,
        ]}
      >
        <span data-testid={testId} className="min-w-0 truncate" title={name}>
          {name}
        </span>
        <CaretDownIcon size={12} className="shrink-0 text-gauge" />
      </HeaderMenu>
      {error !== null && onDismissError !== undefined ? (
        <HeaderAlert
          text={error}
          side="left"
          onDismiss={onDismissError}
          data-testid="document-menu-error"
        />
      ) : null}
    </span>
  );
}

/** Enter or a click elsewhere saves; Escape keeps the old name. */
function RenameField({
  name,
  onRename,
  onClose,
}: {
  name: string;
  onRename: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Escape unmounts a focused field, and that must not save it. */
  const settled = useRef(false);

  useEffect(() => {
    settled.current = false;
    inputRef.current?.focus();
    inputRef.current?.select();
    return () => {
      settled.current = true;
    };
  }, []);

  const close = () => {
    settled.current = true;
    onClose();
  };
  const save = async () => {
    if (settled.current || saving) return;
    const next = draft.trim();
    if (next === name) return close();
    if (next === "") {
      setError("Type a name.");
      return;
    }
    setSaving(true);
    try {
      await onRename(next);
      close();
    } catch (failure) {
      setSaving(false);
      setError(
        failure instanceof Error ? failure.message : "The name was not saved.",
      );
      inputRef.current?.focus();
    }
  };

  return (
    <span className="relative flex min-w-0">
      <input
        ref={inputRef}
        aria-label="Document name"
        aria-invalid={error !== null}
        aria-describedby={error === null ? undefined : "document-name-error"}
        data-testid="document-name-input"
        value={draft}
        maxLength={NAME_MAX}
        readOnly={saving}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setDraft(event.target.value);
          setError(null);
        }}
        // With a refusal on screen, leaving gives up: the name is not taken.
        onBlur={() => (error === null ? void save() : close())}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") {
            event.preventDefault();
            void save();
          } else if (event.key === "Escape") {
            event.preventDefault();
            close();
          }
        }}
        className="min-h-target w-[18rem] rounded-sm border border-brass bg-carbide px-2 font-body text-md text-mist outline-none"
      />
      {error === null ? null : (
        <p
          id="document-name-error"
          role="alert"
          data-testid="document-name-error"
          className="absolute left-0 top-full z-menu mt-1 w-[18rem] border border-flag bg-anvil px-3 py-2 font-body text-xs text-flag shadow-float"
        >
          {error}
        </p>
      )}
    </span>
  );
}
