/** Document settings: opened from the document's menu and from its unit, which
 * is the last word of the view bar. */
import { create } from "zustand";

export const useDocumentSettingsOpen = create<{
  /** A document with settings is open, so its unit can be shown and changed. */
  offered: boolean;
  open: boolean;
}>(() => ({ offered: false, open: false }));

export const openDocumentSettings = () =>
  useDocumentSettingsOpen.setState({ open: true });
export const closeDocumentSettings = () =>
  useDocumentSettingsOpen.setState({ open: false });
