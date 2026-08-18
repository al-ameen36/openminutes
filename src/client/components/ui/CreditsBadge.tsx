import { Link } from '@tanstack/react-router';
import { Coins } from 'lucide-react';

import { useBilling } from '~/client/hooks/useBilling';

/** The user's credit balance as a small pill, hidden until billing is active. */
export function CreditsBadge() {
  const billing = useBilling();
  if (!billing.data?.enabled) return null;

  return (
    <Link
      to="/billing"
      className="inline-flex items-center gap-1.5 rounded-full border border-desk-line bg-white/5 px-3 py-1.5 text-sm font-medium text-desk-200 transition-colors hover:border-honey-400/40 hover:text-white"
      title="Credits — click to add more"
    >
      <Coins className="size-4 text-honey-300" aria-hidden />
      {billing.data.balanceMinutes.toLocaleString()}
    </Link>
  );
}
