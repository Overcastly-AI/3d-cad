/** A browser's word where a row would be: nothing yet, or nothing found. */
export function Quiet({
  children,
  testId,
}: {
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <p
      className="py-1 pl-[38px] pr-3 font-body text-xs text-gauge"
      data-testid={testId}
    >
      {children}
    </p>
  );
}
