import { Notice, Toolbar } from "@loft/design";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useSessionStore } from "../auth/session";
import { AccountMenu } from "./header/AccountMenu";
import { CommandSearchButton } from "./CommandSearch";
import { LoftMark } from "./LoftMark";
import { takeToolbarSeat } from "./toolbarSeat";

export interface TopBarProps {
  /** After the wordmark: the document's name, or the page's. */
  children?: ReactNode;
  /**
   * The document's own action at the right, before the account: Output. With
   * one, the bar is a document's, and has a seat for its tools (`TopToolbar`).
   */
  actions?: ReactNode;
  /** It has actions but names no document: the mark is still the way home. */
  noDocument?: boolean;
}

export function TopBar({ children, actions, noDocument = false }: TopBarProps) {
  const persistError = useSessionStore((state) => state.persistError);
  const dismissPersistError = useSessionStore(
    (state) => state.dismissPersistError,
  );
  // A document's own mark, before its name, leads back to its list.
  const inDocument = actions !== undefined;
  return (
    <>
      <Toolbar data-testid="topbar">
        {inDocument && !noDocument ? null : (
          <h1 className="flex px-1">
            <Link
              to="/"
              data-testid="home-link"
              aria-label="Loft — back to parts"
              className="flex items-center gap-2 rounded-sm outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
            >
              <LoftMark />
              <span className="font-display text-md tracking-[0.32em] text-mist">
                LOFT
              </span>
            </Link>
          </h1>
        )}
        {children}
        {inDocument ? (
          <>
            <div
              ref={takeToolbarSeat}
              className="flex min-w-0 grow basis-0 self-stretch border-l border-hairline"
            />
            <CommandSearchButton />
          </>
        ) : (
          <div className="grow" />
        )}
        {actions}
        <AccountMenu />
      </Toolbar>
      {/* W0REV-3: a sign-in the browser would not store used to fail in
          silence and surface as "logged out on reload". The notice is a row
          IN FLOW under the band (every page stacks the bar in a flex column),
          so it pushes the workspace down rather than sitting over the model,
          and it stays until dismissed or fixed rather than timing out. */}
      {persistError !== null ? (
        <Notice
          role="alert"
          label="Sign-in not saved"
          onDismiss={dismissPersistError}
          data-testid="session-persist-notice"
          dismissTestId="session-persist-notice-dismiss"
        >
          {persistError}
        </Notice>
      ) : null}
    </>
  );
}
