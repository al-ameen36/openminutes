import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Coins, LogOut } from 'lucide-react';

import { signOut } from '~/client/auth/session';

type UserMenuProps = {
  email: string | null;
  avatarUrl: string | null;
};

/** Avatar with a dropdown menu (email + sign out) for the nav header. */
export function UserMenu({ email, avatarUrl }: UserMenuProps) {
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

  const initial = (email ?? '?').charAt(0).toUpperCase();

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${email ?? 'the signed-in user'}`}
        className="grid size-9 place-items-center overflow-hidden rounded-full border border-desk-line bg-white/5 text-sm font-medium text-white transition-colors hover:border-honey-400/40"
      >
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt=""
            className="size-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span aria-hidden>{initial}</span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-11 z-50 w-60 overflow-hidden rounded-2xl border border-desk-line bg-desk-800 shadow-xl shadow-black/40"
        >
          {email && (
            <div className="flex items-center gap-2 border-b border-desk-line px-4 py-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-honey-400/15 text-sm font-medium text-honey-300">
                {initial}
              </span>
              <span className="min-w-0 truncate text-sm text-desk-300" title={email}>
                {email}
              </span>
            </div>
          )}
          <Link
            to="/billing"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm text-desk-300 transition-colors hover:bg-white/5 hover:text-white"
          >
            <Coins className="size-4 text-desk-500" aria-hidden />
            Add credits
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => signOut()}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm text-desk-300 transition-colors hover:bg-white/5 hover:text-white"
          >
            <LogOut className="size-4 text-desk-500" aria-hidden />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
