/** What was asked of the assembly and not done, until it is dismissed. */
export function ActionErrorAlert({
  error,
  onDismiss,
}: {
  error: string | null;
  onDismiss: () => void;
}) {
  if (!error) return null;
  return (
    <div
      role="alert"
      data-testid="assembly-action-error"
      className="absolute bottom-3 left-3 max-w-sm border border-flag bg-anvil px-3 py-2"
    >
      <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
        Action failed
      </span>
      <span className="mt-1 block font-body text-xs text-mist">{error}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="mt-2 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
      >
        Dismiss
      </button>
    </div>
  );
}
