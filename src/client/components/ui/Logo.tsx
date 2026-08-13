import { cn } from '~/client/lib/format';

/** Wordmark with the serif, highlighted "Minutes". */
export function Logo({ onDark = true, className }: { onDark?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-baseline gap-1 font-semibold tracking-tight',
        onDark ? 'text-white' : 'text-ink-950',
        className,
      )}
    >
      <span className="text-[1.05em]">Open</span>
      <span
        className={cn(
          'font-display italic font-medium text-[1.15em]',
          onDark ? 'text-honey-300' : 'text-honey-600',
        )}
      >
        minutes
      </span>
    </span>
  );
}
