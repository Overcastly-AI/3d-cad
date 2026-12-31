/** Where the page's tools sit: a place in the row `TopBar` draws. */
import { create } from "zustand";

export const useToolbarSeat = create<{ seat: HTMLElement | null }>(() => ({
  seat: null,
}));

export const takeToolbarSeat = (seat: HTMLElement | null): void =>
  useToolbarSeat.setState({ seat });
