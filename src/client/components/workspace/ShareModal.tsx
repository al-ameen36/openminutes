import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Link2, Loader2, Shield, UserRoundPlus, X } from 'lucide-react';

import type { Job } from '~/shared/types';
import { setShareConfig, setShareEditors } from '~/client/lib/api';
import { cn } from '~/client/lib/format';
import { copyText } from '~/client/lib/browser';
import { Button } from '~/client/components/ui/Button';

const MAX_EDITORS = 50;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  onChanged: () => void;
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

  const [editors, setEditors] = useState<string[]>(job.editors ?? []);
  const [editorDraft, setEditorDraft] = useState('');
  const [editorsError, setEditorsError] = useState<string | null>(null);
  const [savingEditors, setSavingEditors] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setEnabled(sharing);
    setPassword('');
    setCopied(false);
    setError(null);
    setEditors(job.editors ?? []);
    setEditorDraft('');
    setEditorsError(null);
  }, [isOpen, sharing, job.editors]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !savingEditors) onClose();
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, saving, savingEditors, onClose]);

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

  const addEditor = () => {
    const email = editorDraft.trim().toLowerCase();
    setEditorsError(null);
    if (!EMAIL_PATTERN.test(email)) {
      setEditorsError('Enter a valid email address.');
      return;
    }
    if (editors.includes(email)) {
      setEditorsError('That person is already on the list.');
      return;
    }
    if (editors.length >= MAX_EDITORS) {
      setEditorsError(`Up to ${MAX_EDITORS} editors per workspace.`);
      return;
    }
    const next = [...editors, email];
    setEditors(next);
    setEditorDraft('');
    void saveEditors(editors, next);
  };

  const removeEditor = (email: string) => {
    setEditorsError(null);
    const next = editors.filter((e) => e !== email);
    setEditors(next);
    void saveEditors(editors, next);
  };

  const saveEditors = async (previous: string[], next: string[]) => {
    setSavingEditors(true);
    setEditorsError(null);
    try {
      const result = await setShareEditors(job.id, next);
      setEditors(result.editors);
      onChanged();
    } catch (err) {
      setEditors(previous);
      setEditorsError(err instanceof Error ? err.message : 'Could not update editors.');
    } finally {
      setSavingEditors(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 glass"
        onClick={() => !(saving || savingEditors) && onClose()}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
        className="animate-fade-up relative w-full max-w-md overflow-hidden glass-strong p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-tertiary/30 bg-tertiary-container text-on-tertiary-container">
              <Link2 className="size-5" aria-hidden />
            </div>
            <div className="space-y-1">
              <h3
                id="share-modal-title"
                className="font-display text-lg font-medium text-on-surface"
              >
                Share this workspace
              </h3>
              <p className="text-sm leading-relaxed text-label-tertiary">
                Anyone with the link can view. Add a password so only people who know it can open
                it.
                {authEnabled &&
                  ' Viewing and editing always require a free account — the owner is never locked out.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving || savingEditors}
            className="touch-target grid place-items-center rounded-full text-label-tertiary transition-colors hover:text-on-surface hover:bg-surface-container-high disabled:opacity-40"
            aria-label="Close share dialog"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="mt-6 space-y-5">
          <label className="flex items-center justify-between rounded-xl border border-outline bg-surface-container px-4 py-3">
            <span className="flex items-center gap-3 text-sm font-medium text-on-surface">
              <Shield className="size-4 text-label-tertiary" aria-hidden />
              Share via link
            </span>
            <div className="flex items-center gap-2">
              {saving && (
                <Loader2 className="size-4 animate-spin text-label-tertiary" aria-label="Saving" />
              )}
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={toggleSharing}
                disabled={saving}
                className={cn(
                  'relative h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors',
                  enabled ? 'bg-tertiary' : 'bg-surface-container-high',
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
                  className="h-10 min-w-0 flex-1 rounded-input border border-outline bg-surface-container-highest px-3 text-sm text-on-surface/80 focus:outline-none focus:ring-2 focus:ring-primary/60"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  className="shrink-0"
                  onClick={copyLink}
                >
                  {copied ? (
                    <Check className="size-4 text-tertiary" aria-hidden />
                  ) : (
                    <Copy className="size-4" aria-hidden />
                  )}
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>

              {enabled && shareUrl && authEnabled && (
                <div className="space-y-2 pt-1">
                  <label
                    className="block text-label-small font-medium text-label-tertiary"
                    htmlFor="share-editor-email"
                  >
                    Editors — they can correct the transcript with a free account (up to{' '}
                    {MAX_EDITORS})
                  </label>
                  {editors.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5" aria-label="Current editors">
                      {editors.map((email) => (
                        <li
                          key={email}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-chip border border-outline bg-surface-container px-1.5 pl-3 pr-1 text-label-small text-on-surface"
                        >
                          <span className="truncate">{email}</span>
                          <button
                            type="button"
                            onClick={() => removeEditor(email)}
                            disabled={savingEditors}
                            aria-label={`Remove editor ${email}`}
                            className="touch-target grid place-items-center rounded-full text-label-tertiary transition-colors hover:bg-error/10 hover:text-error disabled:opacity-40"
                          >
                            <X className="size-3" aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex items-center gap-2">
                    <input
                      id="share-editor-email"
                      type="email"
                      value={editorDraft}
                      onChange={(e) => setEditorDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (!savingEditors) addEditor();
                        }
                      }}
                      placeholder="name@example.com"
                      disabled={savingEditors || editors.length >= MAX_EDITORS}
                      className="h-10 min-w-0 flex-1 rounded-input border border-outline bg-surface-container-highest px-3 text-sm text-on-surface placeholder:text-label-tertiary focus:outline-none focus:ring-2 focus:ring-primary/60 disabled:opacity-50"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="compact"
                      className="shrink-0"
                      loading={savingEditors}
                      onClick={addEditor}
                      disabled={editors.length >= MAX_EDITORS}
                    >
                      {!savingEditors && <UserRoundPlus className="size-4" aria-hidden />}
                      Add
                    </Button>
                  </div>
                  {editorsError && (
                    <p className="text-label-small text-error" role="alert">
                      {editorsError}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <label
              className="block text-label-small font-medium text-label-tertiary"
              htmlFor="share-password"
            >
              Edit password {hasPassword ? '(set)' : '(optional)'}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="share-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={hasPassword ? 'Change password' : 'Leave blank for anyone to edit'}
                className="h-10 min-w-0 flex-1 rounded-input border border-outline bg-surface-container-highest px-3 text-sm text-on-surface placeholder:text-label-tertiary focus:outline-none focus:ring-2 focus:ring-primary/60"
              />
              <Button
                type="button"
                variant="secondary"
                size="compact"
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
                variant="tertiary"
                size="compact"
                disabled={saving}
                onClick={() => void save(true, null)}
              >
                Remove password
              </Button>
            ) : (
              <p className="text-label-small text-label-tertiary">
                {authEnabled
                  ? 'No password set — anyone signed in with the link can view; only editors above can correct.'
                  : 'No password set — the link can be edited by anyone who has it.'}
              </p>
            )}
          </div>

          {enabled && !shareUrl && saving && (
            <div className="flex items-center gap-3 rounded-xl border border-outline bg-surface-container px-4 py-3">
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
              <span className="text-sm text-label-secondary">Creating share link…</span>
            </div>
          )}

          {error && (
            <p
              className="rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-label-small text-error"
              role="alert"
            >
              {error}
            </p>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="tertiary"
            disabled={saving || savingEditors}
            onClick={onClose}
          >
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
