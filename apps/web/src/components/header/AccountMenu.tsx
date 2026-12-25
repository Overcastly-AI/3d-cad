import { useNavigate } from "@tanstack/react-router";

import { useSessionStore } from "../../auth/session";
import { KEY_SHORTCUT_SHEET } from "../../shortcuts/registry";
import { useShortcutSheetStore } from "../../shortcuts/sheetStore";
import { HeaderMenu } from "./HeaderMenu";

/** Your account, at the far right of every page. */
export function AccountMenu() {
  const user = useSessionStore((state) => state.user);
  const signOut = useSessionStore((state) => state.signOut);
  const navigate = useNavigate();
  const email = user?.email;
  return (
    <HeaderMenu
      label="Account"
      nameFromContent
      align="end"
      data-testid="account-button"
      heading={email === undefined ? undefined : { label: email }}
      sections={[
        {
          key: "yours",
          items: [
            {
              key: "settings",
              label: "Settings",
              "data-testid": "account-settings",
              onSelect: () => void navigate({ to: "/settings" }),
            },
            {
              key: "add-ons",
              label: "Add-ons",
              "data-testid": "account-add-ons",
              onSelect: () => void navigate({ to: "/settings/add-ons" }),
            },
            {
              key: "shortcuts",
              label: "Keyboard shortcuts",
              shortcut: KEY_SHORTCUT_SHEET,
              "data-testid": "account-shortcuts",
              onSelect: () => useShortcutSheetStore.getState().setOpen(true),
            },
          ],
        },
        {
          key: "leave",
          items: [
            {
              key: "sign-out",
              label: "Sign out",
              "data-testid": "sign-out",
              onSelect: signOut,
            },
          ],
        },
      ]}
      className="min-w-target shrink-0 justify-center rounded-full border border-etch bg-carbide font-body text-sm font-semibold text-mist hover:border-gauge"
    >
      <span aria-hidden>{email?.charAt(0).toUpperCase() ?? "?"}</span>
      <span className="sr-only">
        Account <span data-testid="session-email">{email}</span>
      </span>
    </HeaderMenu>
  );
}
