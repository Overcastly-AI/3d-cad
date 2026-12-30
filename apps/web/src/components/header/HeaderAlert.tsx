import { Button } from "@loft/design";

/**
 * A header action that failed, said under the button that asked for it. It
 * stays until it is dismissed or the action is tried again.
 */
export function HeaderAlert({
  text,
  side,
  onDismiss,
  "data-testid": testid,
}: {
  text: string;
  /** Which edge of the button it hangs from. */
  side: "left" | "right";
  onDismiss: () => void;
  "data-testid"?: string;
}) {
  return (
    <div
      className={`absolute top-full z-menu mt-1 flex w-[18rem] items-start gap-3 border border-flag bg-anvil px-3 py-2 shadow-float ${
        side === "right" ? "right-0" : "left-0"
      }`}
    >
      <p
        role="alert"
        data-testid={testid}
        className="min-w-0 grow font-body text-xs text-flag"
      >
        {text}
      </p>
      <Button size="dense" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  );
}
