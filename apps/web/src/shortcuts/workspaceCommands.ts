/**
 * The workspace's commands as its right-click menu offers them, published by
 * the command band each time it renders. A store and not a ref, so an open menu
 * follows a command that becomes ready, such as when the part finishes loading.
 */
import { create } from "zustand";

import type { CommandEntry } from "./commandSearch";

export const useWorkspaceCommands = create<{
  commands: readonly CommandEntry[];
}>(() => ({ commands: [] }));

export const publishCommands = (commands: readonly CommandEntry[]): void =>
  useWorkspaceCommands.setState({ commands });
