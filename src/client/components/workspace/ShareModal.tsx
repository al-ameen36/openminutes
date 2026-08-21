import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Link2, Loader2, Shield, X } from 'lucide-react';

import type { Job } from '~/shared/types';
import { setShareConfig } from '~/client/lib/api';
import { cn } from '~/client/lib/format';
import { copyText } from '~/client/lib/browser';
import { Button } from '~/client/components/ui/Button';

export function ShareModal({
  isOpen,
  job,
  onClose,
  onChanged,
  authEnabled,
}: {
  isOpen: boolean;
  job: Job;
  onClose: () => void;
  /** Fired after a successful share-settings change so the job can be refetched. */
  onChanged: () => void;
  /** Account auth (Supabase) on: editing any link requires a signed-in user. */
  authEnabled: boolean;
}) {
  const shareToken = job.shareToken ?? null;
  const sharing = job.shareEnabled && shareToken !== null;
  const hasPassword = job.shareRequiresPassword;

  const [enabled, setEnabled] = useState(sharing);
  const [password, setPassword] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setEnabled(sharing);
    setPassword('');
    setCopied(false);
    setError(null);
  }, [isOpen, sharing]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, saving, onClose]);

  const shareUrl = useMemo(
    () => (shareToken ? `${window.location.origin}/share/${shareToken}` : null),
    [shareToken],
  );

  if (!isOpen) return null;

  const save = async (nextEnabled: boolean, nextPassword: string | null) => {
    setSaving(true);
    setError(null);
    try {
      const result = await setShareConfig(job.id, {
        enabled: nextEnabled,
        password: nextPassword,
      });
      setEnabled(result.shareEnabled);
      setPassword('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update sharing settings.');
    } finally {
      setSaving(false);
    }
  };

  const toggleSharing = () => {
    if (enabled) {
      void save(false, null);
    } else {
      void save(true, password.trim() ? password.trim() : null);
    }
  };

  const applyPassword = () => {
    void save(true, password.trim() === '' ? null : password.trim());
  };

  const copyLink = () => {
    if (!shareUrl) return;
    void copyText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-desk-950/80 backdrop-blur-sm"
        onClick={() => !saving && onClose()}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
        className="fade-up relative w-full max-w-md overflow-hidden rounded-3xl border border-desk-line bg-desk-900 p-6 text-white shadow-raise"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="grid size-11 shrink-0 place-items-center rounded-2xl border border-leaf-500/30 bg-leaf-500/10 text-leaf-400">
              <Link2 className="size-5" aria-hidden />
            </div>
            <div className="space-y-1">
              <h3 id="share-modal-title" className="font-display text-lg font-medium text-white">
                Share this workspace
              </h3>
              <p className="text-sm leading-relaxed text-desk-400">
                Anyone with the link can view the minutes. Add a password so only people who know it
                can edit.
                {authEnabled &&
                  ' Editing always requires a free account, even when no password is set.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="grid size-8 shrink-0 place-items-center rounded-full text-desk-400 transition-colors hover:bg-white/5 hover:text-white disabled:opacity-40"
            aria-label="Close share dialog"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="mt-6 space-y-5">
          <label className="flex items-center justify-between rounded-2xl border border-desk-line bg-white/[0.03] px-4 py-3">
            <span className="flex items-center gap-3 text-sm font-medium text-white">
              <Shield className="size-4 text-desk-400" aria-hidden />
              Share via link
            </span>
            <div className="flex items-center gap-2">
              {saving && (
                <Loader2 className="size-4 animate-spin text-desk-400" aria-label="Saving" />
              )}
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={toggleSharing}
                disabled={saving}
                className={cn(
                  'relative h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors',
                  enabled ? 'bg-leaf-500/80' : 'bg-desk-700',
                )}
                aria-label="Toggle sharing"
              >
                <span
                  className={cn(
                    'block size-5 rounded-full bg-white shadow-sm transition-transform',
                    enabled ? 'translate-x-5' : 'translate-x-0',
                  )}
                />
              </button>
            </div>
          </label>

          {enabled && shareUrl && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Share link"
                  className="h-10 min-w-0 flex-1 rounded-xl border border-desk-line bg-ink-950 px-3 text-sm text-white/80 focus:outline-none focus:ring-2 focus:ring-honey-400/60"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="shrink-0"
                  onClick={copyLink}
                >
                  {copied ? (
                    <Check className="size-4 text-leaf-400" aria-hidden />
                  ) : (
                    <Copy className="size-4" aria-hidden />
                  )}
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>

              <div className="space-y-2 pt-1">
                <label className="block text-xs font-medium text-desk-400" htmlFor="share-password">
                  Edit password {hasPassword ? '(set)' : '(optional)'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="share-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={hasPassword ? 'Change password' : 'Leave blank for anyone to edit'}
                    className="h-10 min-w-0 flex-1 rounded-xl border border-desk-line bg-ink-950 px-3 text-sm text-white placeholder:text-desk-500 focus:outline-none focus:ring-2 focus:ring-honey-400/60"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="shrink-0"
                    loading={saving}
                    onClick={applyPassword}
                  >
                    Save
                  </Button>
                </div>
                {hasPassword ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() => void save(true, null)}
                  >
                    Remove password
                  </Button>
                ) : (
                  <p className="text-xs text-desk-500">
                    No password set — the link can be edited by{' '}
                    {authEnabled ? 'any signed-in user' : 'anyone who has it'}.
                  </p>
                )}
              </div>
            </div>
          )}

          {enabled && !shareUrl && saving && (
            <div className="flex items-center gap-3 rounded-xl border border-desk-line bg-white/[0.03] px-4 py-3">
              <Loader2 className="size-4 animate-spin text-honey-400" aria-hidden />
              <span className="text-sm text-desk-400">Creating share link…</span>
            </div>
          )}

          {error && (
            <p
              className="rounded-xl border border-berry-500/30 bg-berry-500/10 px-3 py-2 text-xs text-berry-400"
              role="alert"
            >
              {error}
            </p>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
