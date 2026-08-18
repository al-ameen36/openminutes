export type TourStage = 'home' | 'workspace' | 'clean' | 'clean-config' | 'clean-done';

/**
 * One-shot onboarding gating, per stage and per account, stored in the
 * browser. The tour runs the first time a stage is shown and never again
 * unless the user asks for a replay. Key namespaces the account id so each
 * account on a shared browser gets its own tour.
 */

const KEY_PREFIX = 'openminutes:tour:v1';

function key(stage: TourStage, accountKey: string): string {
  return `${KEY_PREFIX}:${stage}:${accountKey}`;
}

/** True when the stage tour has been finished or skipped before. */
export function isTourDone(stage: TourStage, accountKey: string): boolean {
  return localStorage.getItem(key(stage, accountKey)) === '1';
}

/** Marks the stage tour as seen (finished or skipped). */
export function completeTour(stage: TourStage, accountKey: string): void {
  localStorage.setItem(key(stage, accountKey), '1');
}

/** Clears the marker so the tour runs again (the "?" replay button). */
export function resetTour(stage: TourStage, accountKey: string): void {
  localStorage.removeItem(key(stage, accountKey));
}

const REORDER_TIP_PREFIX = 'openminutes:reorder-tip:v1';

function reorderTipKey(accountKey: string): string {
  return `${REORDER_TIP_PREFIX}:${accountKey}`;
}

/** Whether the home "order your recordings" tip has been shown before. */
export function isReorderTipSeen(accountKey: string): boolean {
  return localStorage.getItem(reorderTipKey(accountKey)) === '1';
}

/** Marks the home reorder tip as seen so it only fires once per account. */
export function markReorderTipSeen(accountKey: string): void {
  localStorage.setItem(reorderTipKey(accountKey), '1');
}
