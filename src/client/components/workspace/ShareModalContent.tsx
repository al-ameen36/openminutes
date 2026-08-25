import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Shield,
  UserRoundPlus,
  Users,
  X,
} from 'lucide-react';

import type { Job } from '~/shared/types';
import { setShareConfig, setShareEditors } from '~/client/lib/api';
import { cn } from '~/client/lib/format';
import { copyText } from '~/client/lib/browser';

const MAX_EDITORS = 50;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ShareModalContentProps {
  job: Job;
  onChanged: () => void;
  authEnabled: boolean;
}

export function ShareModalContent({ job, onChanged, authEnabled }: ShareModalContentProps) {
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
    setEnabled(sharing);
    setPassword('');
    setCopied(false);
    setError(null);
    setEditors(job.editors ?? []);
    setEditorDraft('');
    setEditorsError(null);
  }, [sharing, job.editors]);

  const shareUrl = useMemo(
    () => (shareToken ? `${window.location.origin}/share/${shareToken}` : null),
    [shareToken],
  );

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
    <div className="relative space-y-4 font-sans text-slate-100">
      {/* Background Radial Glow */}
      <div
        className="pointer-events-none absolute -top-12 left-1/2 h-40 w-full -translate-x-1/2 bg-rose-500/10 blur-[60px]"
        aria-hidden
      />

      {/* Share Toggle Card */}
      <div
        className={cn(
          'relative overflow-hidden rounded-2xl border p-4.5 transition-all duration-300 backdrop-blur-xl',
          enabled
            ? 'border-emerald-500/30 bg-emerald-500/[0.06] shadow-[0_0_25px_-5px_rgba(16,185,129,0.15)]'
            : 'border-white/10 bg-white/[0.03]',
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={cn(
                'grid size-10 shrink-0 place-items-center rounded-xl border transition-all duration-300',
                enabled
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400 shadow-[0_0_15px_-3px_rgba(16,185,129,0.3)]'
                  : 'border-white/10 bg-white/[0.05] text-slate-400',
              )}
            >
              <Shield className="size-4.5" aria-hidden />
            </div>
            <div>
              <span className="block font-sans text-sm font-semibold text-white tracking-tight">
                Share via link
              </span>
              <span className="mt-0.5 block font-sans text-xs text-slate-400">
                {enabled ? 'Anyone with the link can view' : 'Turn on to get a shareable link'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            {saving && (
              <Loader2 className="size-4 animate-spin text-emerald-400" aria-label="Saving" />
            )}
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={toggleSharing}
              disabled={saving}
              className={cn(
                'relative h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors duration-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/40',
                enabled ? 'bg-emerald-500' : 'bg-slate-800 border border-white/10',
              )}
              aria-label="Toggle sharing"
            >
              <span
                className={cn(
                  'block size-5 rounded-full bg-white shadow-md transition-transform duration-300',
                  enabled ? 'translate-x-5' : 'translate-x-0',
                )}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Share URL + Editors + Password — only when enabled */}
      {enabled && shareUrl && (
        <div className="space-y-4 transition-all duration-300">
          {/* Link Card */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-xl">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
                Link Access
              </span>
              <Link2 className="size-3.5 text-slate-500" aria-hidden />
            </div>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Share link"
                className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-3.5 font-mono text-xs text-slate-300 backdrop-blur-xl transition-all focus:border-emerald-500/40 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
              <button
                type="button"
                onClick={copyLink}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold backdrop-blur-xl transition-all duration-300 active:scale-95',
                  copied
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400 shadow-[0_0_15px_-3px_rgba(16,185,129,0.3)]'
                    : 'border-white/10 bg-white/[0.05] text-white hover:border-white/20 hover:bg-white/[0.1]',
                )}
              >
                {copied ? (
                  <Check className="size-3.5 text-emerald-400" aria-hidden />
                ) : (
                  <Copy className="size-3.5" aria-hidden />
                )}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {/* Editors — only when auth enabled */}
          {authEnabled && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-xl">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
                  Editors
                </span>
                <Users className="size-3.5 text-slate-500" aria-hidden />
              </div>
              <p className="mb-3.5 text-xs text-slate-400 leading-relaxed">
                They can correct the transcript with a free account (up to {MAX_EDITORS}).
              </p>
              {editors.length > 0 && (
                <ul className="mb-3.5 flex flex-wrap gap-2" aria-label="Current editors">
                  {editors.map((email) => (
                    <li
                      key={email}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-xs text-slate-200 backdrop-blur-md transition-colors hover:border-white/20"
                    >
                      <span className="truncate">{email}</span>
                      <button
                        type="button"
                        onClick={() => removeEditor(email)}
                        disabled={savingEditors}
                        aria-label={`Remove editor ${email}`}
                        className="grid size-4.5 place-items-center rounded-full text-slate-400 transition-colors hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-40"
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
                  className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-3.5 text-xs text-white placeholder:text-slate-600 backdrop-blur-xl transition-all focus:border-rose-500/40 focus:outline-none focus:ring-2 focus:ring-rose-500/20 disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={addEditor}
                  disabled={savingEditors || editors.length >= MAX_EDITORS}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2 text-xs font-semibold text-white backdrop-blur-xl transition-all duration-300 hover:border-white/20 hover:bg-white/[0.1] active:scale-95 disabled:opacity-50"
                  data-testid="share-add-button"
                >
                  {savingEditors ? (
                    <Loader2 className="size-3.5 animate-spin text-slate-400" />
                  ) : (
                    <UserRoundPlus className="size-3.5 text-rose-400" aria-hidden />
                  )}
                  {savingEditors ? 'Adding…' : 'Add'}
                </button>
              </div>
              {editorsError && (
                <p className="mt-2.5 text-xs font-medium text-rose-400" role="alert">
                  {editorsError}
                </p>
              )}
            </div>
          )}

          {/* Password Card */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
                Password Protection
              </span>
              <KeyRound className="size-3.5 text-slate-500" aria-hidden />
            </div>
            <div className="flex items-center gap-2">
              <input
                id="share-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  hasPassword ? '•••••••• (Change password)' : 'Leave blank for open access'
                }
                className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-3.5 text-xs text-white placeholder:text-slate-600 backdrop-blur-xl transition-all focus:border-rose-500/40 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
              />
              <button
                type="button"
                onClick={applyPassword}
                disabled={saving}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2 text-xs font-semibold text-white backdrop-blur-xl transition-all duration-300 hover:border-white/20 hover:bg-white/[0.1] active:scale-95 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
            <div className="mt-2.5">
              {hasPassword ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save(true, null)}
                  className="text-xs text-rose-400 underline decoration-rose-500/40 underline-offset-4 transition-colors hover:text-rose-300 disabled:opacity-50"
                >
                  Remove password protection
                </button>
              ) : (
                <p className="text-xs text-slate-500 leading-relaxed">
                  {authEnabled
                    ? 'Anyone signed in with the link can view; only added editors can modify.'
                    : 'Anyone with the link can edit.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Loading State */}
      {enabled && !shareUrl && saving && (
        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3.5 backdrop-blur-xl">
          <Loader2 className="size-4 animate-spin text-emerald-400" aria-hidden />
          <span className="text-xs font-medium text-slate-300">Generating secure share link…</span>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div
          className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-300 shadow-[0_0_20px_-5px_rgba(244,63,94,0.2)] backdrop-blur-xl"
          role="alert"
        >
          {error}
        </div>
      )}
    </div>
  );
}
