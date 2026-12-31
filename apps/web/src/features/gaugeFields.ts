/**
 * A gauge's cell and the panel's field are two views of one text.
 *
 * The open editor's `<ValueField gauge="...">` publishes what it shows here;
 * typing on the gauge in the view writes into that field. So a typed value is
 * read, checked, refused and explained once, by the panel, and a formula works
 * in both. Only a drag or an arrow key gives an editor a number (`onChange`).
 */
import { useRef } from "react";
import { create } from "zustand";

export interface GaugeField {
  /** The field's text: the number as typed, or its formula. */
  text: string;
  /** Why the panel does not take it, in the panel's words. */
  error: string | null;
  /** What it comes to, when that is not what it says: `= 11.46875 in`. */
  hint: string | null;
  /** Type *text* into the field. */
  write: (text: string) => void;
}

interface GaugeFieldState {
  fields: Readonly<Record<string, GaugeField | undefined>>;
  /** The gauge whose cell is open. */
  typing: string | null;
}

export const useGaugeFieldStore = create<GaugeFieldState>(() => ({
  fields: {},
  typing: null,
}));

export function publishGaugeField(id: string, field: GaugeField | undefined) {
  useGaugeFieldStore.setState((state) => ({
    fields: { ...state.fields, [id]: field },
  }));
}

export const gaugeField = (id: string): GaugeField | undefined =>
  useGaugeFieldStore.getState().fields[id];

/** Say that *gauge*'s cell is open, or that it no longer is. */
export function setGaugeTyping(gauge: string, open: boolean) {
  useGaugeFieldStore.setState((state) =>
    open
      ? { typing: gauge }
      : state.typing === gauge
        ? { typing: null }
        : state,
  );
}

/**
 * An editor's live value for its gauge, kept while the gauge's cell is open. A
 * form that is not valid has none, and the gauge would go, cell and all, on
 * the `0` of `0.5`.
 */
export function useHeldWhileTyping<T>(value: T | null): T | null {
  const typing = useGaugeFieldStore((state) => state.typing !== null);
  const last = useRef(value);
  if (value !== null || !typing) last.current = value;
  return last.current;
}
