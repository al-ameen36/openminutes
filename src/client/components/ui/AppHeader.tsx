import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useAuth } from '~/client/auth/session';
import { Logo } from '~/client/components/ui/Logo';
import { UserMenu } from '~/client/components/ui/UserMenu';

export function AppHeader({ rightSlot }: { rightSlot?: ReactNode }) {
  const auth = useAuth();
  return (
    <header className="relative z-20 flex shrink-0 items-center justify-between pt-8 pb-4">
      <Link to="/" aria-label="OpenMinutes home">
        <Logo />
      </Link>
      <div className="flex items-center gap-2">
        {rightSlot}
        <UserMenu
          email={auth.status === 'signed-in' ? auth.user.email : null}
          avatarUrl={auth.status === 'signed-in' ? auth.user.avatarUrl : null}
          signedIn={auth.status === 'signed-in'}
        />
      </div>
    </header>
  );
}
