interface LineBarProps {
  /** Without points, the line is still empty. */
  lines: { key: string | number; max: number; points: number | null }[];
  className?: string;
}

/** The rubric as one bar. Each line is as wide as its maximum, and fills with the points it gets. */
export function LineBar({ lines, className = 'h-3' }: LineBarProps) {
  return (
    <div className={`flex gap-[3px] ${className}`} aria-hidden="true">
      {lines.map((line) => (
        <span key={line.key} className="min-w-0 basis-0 border-2 border-current" style={{ flexGrow: line.max }}>
          <span
            className="block h-full bg-current motion-safe:transition-[width] motion-safe:duration-200"
            style={{ width: `${Math.min(100, ((line.points ?? 0) / line.max) * 100)}%` }}
          />
        </span>
      ))}
    </div>
  );
}
