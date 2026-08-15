/** The billing view served by /api/billing and shown on the /billing page. */
export type BillingSnapshot = {
  enabled: boolean;
  balanceMinutes: number;
  currency: string;
  /** Effective Naira-per-USD rate (raw + margin), or null when unavailable. */
  fxRateNgn: number | null;
  creditsPerUsd: number;
  aiRunCredits: number;
  minPurchaseUsd: number;
  bundlesUsd: { usd: number; minutes: number; naira: number | null }[];
};
