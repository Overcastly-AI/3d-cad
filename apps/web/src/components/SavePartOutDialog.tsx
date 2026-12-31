/**
 * Save as its own part: a name and a folder for a part that belongs to an
 * assembly so far. A name that is taken is said under the field, with what was
 * typed still in it.
 */
import { Button, Kbd, SelectField, TextField } from "@loft/design";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { fetchFolders, folderOptions } from "../api/folders";
import { useModalLayer } from "../lib/modalGate";
import { containFocus } from "./dialogKeys";

/** The wire's limit (loft_wire.parts). */
const PART_NAME_MAX = 200;

/** Why a save was refused, in a sentence, and the field it is about. */
export interface SaveOutRefusal {
  field: "name" | "folder";
  message: string;
}

export function SavePartOutDialog({
  assemblyName,
  defaultName,
  count,
  pending,
  error,
  onSave,
  onCancel,
}: {
  assemblyName: string;
  /** The part's name in the assembly, selected, so Enter alone keeps it. */
  defaultName: string;
  /** How many components show the part. */
  count: number;
  pending: boolean;
  /** Why the last try was refused. */
  error: SaveOutRefusal | null;
  onSave: (name: string, folderId: string | null) => void;
  onCancel: () => void;
}) {
  const panelRef = useRef<HTMLFormElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLSelectElement>(null);
  const [name, setName] = useState(defaultName);
  /** "" is unfiled. */
  const [folder, setFolder] = useState("");
  const [empty, setEmpty] = useState(false);
  /** The refusal that choosing another folder has answered. */
  const [answered, setAnswered] = useState<SaveOutRefusal | null>(null);
  const folders =
    useQuery({
      queryKey: ["folders", "part"],
      queryFn: () => fetchFolders("part"),
    }).data ?? [];
  const folderError =
    error?.field === "folder" && error !== answered ? error.message : null;
  // One that is gone from the list is not chosen any more.
  const chosen = folders.some(({ id }) => id === folder) ? folder : "";

  useEffect(() => {
    const before = document.activeElement;
    nameRef.current?.focus();
    nameRef.current?.select();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  useEffect(() => {
    if (error === null) return;
    (error.field === "folder" ? folderRef : nameRef).current?.focus();
  }, [error]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent, insidePanel: boolean) => {
      if (event.key === "Escape") {
        event.preventDefault();
        // What was sent cannot be called back.
        if (!pending) onCancel();
        return;
      }
      containFocus(panelRef.current, event, insidePanel);
    },
    [onCancel, pending],
  );
  useModalLayer("save as its own part", panelRef, onKeyDown);

  const submit = () => {
    if (pending) return;
    const trimmed = name.trim();
    setEmpty(trimmed === "");
    if (trimmed === "") nameRef.current?.focus();
    else onSave(trimmed, chosen === "" ? null : chosen);
  };

  return (
    <div
      onClick={pending ? undefined : onCancel}
      className="fixed inset-0 z-menu flex items-center justify-center bg-carbide/85 p-4"
    >
      <form
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-part-out-title"
        aria-describedby="save-part-out-note"
        tabIndex={-1}
        noValidate
        data-testid="save-part-out-dialog"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="w-full max-w-md border border-etch bg-anvil text-mist shadow-float outline-none"
      >
        <header className="flex items-baseline gap-x-4 border-b border-hairline bg-carbide px-4 py-2.5">
          <h2
            id="save-part-out-title"
            className="shrink-0 font-display text-2xs uppercase tracking-[0.2em] text-gauge"
          >
            Save as its own part
          </h2>
          <span className="grow" />
          <span className="min-w-0 truncate font-data text-xs text-brass">
            {defaultName}
          </span>
        </header>
        <div className="flex flex-col gap-3 px-4 pt-3">
          <TextField
            ref={nameRef}
            label="Name"
            value={name}
            maxLength={PART_NAME_MAX}
            autoComplete="off"
            readOnly={pending}
            error={
              empty
                ? "Name the part."
                : error?.field === "name"
                  ? error.message
                  : null
            }
            data-testid="save-part-out-name"
            onChange={(event) => {
              setName(event.target.value);
              setEmpty(false);
            }}
          />
          {/* An account without folders has nowhere to choose from. */}
          {folders.length === 0 && folderError === null ? null : (
            <SelectField
              ref={folderRef}
              label="Folder"
              value={chosen}
              error={folderError}
              options={folderOptions(folders)}
              disabled={pending}
              data-testid="save-part-out-folder"
              onChange={(event) => {
                setFolder(event.currentTarget.value);
                setAnswered(error);
              }}
            />
          )}
          <p id="save-part-out-note" className="font-body text-xs text-gauge">
            {`It gets a place in Parts, and other assemblies can link it. ${
              count === 1 ? "Its component" : `Its ${count} components`
            } in ${assemblyName} and their joints stay as they are.`}
          </p>
        </div>
        <footer className="mt-4 flex items-center justify-end gap-2 border-t border-hairline px-4 py-2.5">
          <Button
            onClick={onCancel}
            disabled={pending}
            data-testid="save-part-out-cancel"
            className="gap-2"
          >
            Cancel
            <Kbd aria-hidden="true">Esc</Kbd>
          </Button>
          <Button
            type="submit"
            variant="solid"
            disabled={pending}
            aria-busy={pending}
            data-testid="save-part-out-submit"
          >
            {pending ? "Saving…" : "Save"}
          </Button>
        </footer>
      </form>
    </div>
  );
}
