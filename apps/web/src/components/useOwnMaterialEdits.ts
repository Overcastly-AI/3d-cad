/** What the picker does to the user's own materials: make, change, delete. */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  createOwnMaterial,
  type CustomMaterial,
  deleteOwnMaterial,
  fetchOwnMaterials,
  type MaterialFields,
  OWN_MATERIALS,
  updateOwnMaterial,
  type UserMaterial,
} from "../api/ownMaterials";
import { isStale } from "../api/envelope";
import { changedElsewhere, fieldsOf } from "../features/ownMaterials";

export interface OpenForm {
  start: MaterialFields;
  /** The one being changed; null makes another. */
  editing: UserMaterial | null;
}

const whyOf = (error: unknown) =>
  error instanceof Error ? error.message : "The material could not be saved.";

export function useOwnMaterialEdits() {
  const client = useQueryClient();
  const [form, setForm] = useState<OpenForm | null>(null);
  const [gone, setGone] = useState<UserMaterial | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = () => client.invalidateQueries({ queryKey: OWN_MATERIALS });

  /** Run *write*, then read the list again. Resolves to what it gave. */
  const change = async <T>(write: () => Promise<T>): Promise<T | null> => {
    setError(null);
    try {
      const done = await write();
      await read();
      return done;
    } catch (failed) {
      setError(whyOf(failed));
      return null;
    }
  };
  return {
    form,
    /** The one just deleted, while it can be taken back. */
    gone,
    error,
    open: (next: OpenForm) => {
      setGone(null);
      setError(null);
      setForm(next);
    },
    close: () => setForm(null),
    /** Resolves to why it was not saved, or null; *use* gets a new one. */
    save: async (
      fields: MaterialFields,
      use: (made: UserMaterial) => void,
    ): Promise<string | null> => {
      const editing = form?.editing ?? null;
      try {
        const saved =
          editing === null
            ? await createOwnMaterial(fields)
            : await updateOwnMaterial(editing, fields);
        await read();
        setForm(null);
        if (editing === null) use(saved);
        return null;
      } catch (failed) {
        if (editing === null || !isStale(failed)) return whyOf(failed);
        // What was typed stays. Once the user has read what another window
        // made of it, the next Save is against that version.
        const mine = await client
          .fetchQuery({
            queryKey: OWN_MATERIALS,
            queryFn: () => fetchOwnMaterials(),
          })
          .catch(() => []);
        const latest = mine.find((one) => one.id === editing.id);
        if (latest === undefined) return whyOf(failed);
        setForm((open) =>
          open !== null && open === form ? { ...open, editing: latest } : open,
        );
        return changedElsewhere(editing, latest);
      }
    },
    /** Keep a part's copy as the user's own, under the same id. */
    keep: (copy: CustomMaterial) =>
      change(() => createOwnMaterial(fieldsOf(copy), copy.id)),
    remove: async (material: UserMaterial) => {
      const done = await change(async () => {
        await deleteOwnMaterial(material.id);
        return material;
      });
      setGone(done);
    },
    restore: async () => {
      if (gone === null) return;
      const back = await change(() =>
        createOwnMaterial(fieldsOf(gone), gone.id),
      );
      if (back !== null) setGone(null);
    },
  };
}
