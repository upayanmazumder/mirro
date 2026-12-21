/** A placeholder block with the size of the content that loads into it, so the page does not shift. */
export function Skeleton({ className }: { className: string }) {
  return <span aria-hidden className={`skeleton block ${className}`} />;
}

type SkeletonRowsProps = {
  /** Tells screen readers what is loading. */
  label: string;
  count: number;
  /** The size and shape of one row, matching the loaded row. */
  rowClassName: string;
};

/** A loading list. Screen readers hear the label once instead of empty blocks. */
export function SkeletonRows({
  label,
  count,
  rowClassName,
}: SkeletonRowsProps) {
  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className={rowClassName} />
      ))}
    </div>
  );
}
