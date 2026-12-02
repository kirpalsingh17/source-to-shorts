/** Indeterminate bar: deliberately not a percentage, providers report no real progress. */
export function IndeterminateBar({ label = "Working" }: { label?: string }) {
  return (
    <div className="relative h-1 w-full overflow-hidden rounded-full bg-line" role="progressbar" aria-label={label}>
      <span className="animate-indeterminate absolute inset-y-0 left-0 w-1/2 rounded-full bg-gradient-to-r from-accent to-accent-2" />
    </div>
  );
}
