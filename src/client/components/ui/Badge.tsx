import { cn } from '~/client/lib/format'

export function Badge({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        'border-desk-line bg-white/5 text-desk-400',
        className,
      )}
    >
      {children}
    </span>
  )
}
