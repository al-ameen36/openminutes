import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { AudioLines, ChevronDown, Mic, Sparkles } from 'lucide-react';

import { cn } from '~/client/lib/format';

/**
 * A dropdown menu for audio tools (clean, transcribe). Designed to
 * accommodate future tools without cluttering the nav header.
 */
export function ToolsMenu({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Audio tools"
        className="inline-flex items-center gap-2 rounded-full border border-desk-line px-4 py-2 text-sm font-medium text-desk-400 transition-colors hover:border-honey-400/40 hover:bg-honey-400/10 hover:text-honey-300"
      >
        <Sparkles className="size-4" aria-hidden />
        <span className="hidden sm:inline">Tools</span>
        <ChevronDown
          className={cn('size-3.5 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-11 z-50 w-52 overflow-hidden rounded-xl border border-desk-line bg-desk-800 shadow-xl shadow-black/40"
        >
          <Link
            to="/record"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm text-desk-300 transition-colors hover:bg-white/5 hover:text-white"
          >
            <Mic className="size-4 text-desk-500" aria-hidden />
            Record a meeting
          </Link>
          <Link
            to="/clean"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm text-desk-300 transition-colors hover:bg-white/5 hover:text-white"
          >
            <Sparkles className="size-4 text-desk-500" aria-hidden />
            Clean audio
          </Link>
          <Link
            to="/"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm text-desk-300 transition-colors hover:bg-white/5 hover:text-white"
          >
            <AudioLines className="size-4 text-desk-500" aria-hidden />
            Transcribe
          </Link>
        </div>
      )}
    </div>
  );
}
