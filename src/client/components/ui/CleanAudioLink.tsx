import { Link, useLocation } from '@tanstack/react-router';
import { ArrowUpRight, Sparkles } from 'lucide-react';

import { cn } from '~/client/lib/format';

/**
 * The primary action in the app header. Everywhere except the clean page it
 * points to the cleaning studio; on the clean page itself it becomes a "New
 * recording" link back home so the header never links to the page you are on.
 */
export function CleanAudioLink({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const onCleanPage = pathname.startsWith('/clean');

  return (
    <Link
      to={onCleanPage ? '/' : '/clean'}
      data-tour="clean-audio"
      className={cn(
        'inline-flex items-center gap-2 rounded-full border border-desk-line px-4 py-2 text-sm font-medium text-desk-400 transition-colors hover:border-honey-400/40 hover:bg-honey-400/10 hover:text-honey-300',
        className,
      )}
    >
      {onCleanPage ? (
        <>
          <ArrowUpRight className="size-4" aria-hidden />
          New recording
        </>
      ) : (
        <>
          <Sparkles className="size-4" aria-hidden />
          Clean audio
        </>
      )}
    </Link>
  );
}
