import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import {
  AlertTriangle,
  Eye,
  LockKeyhole,
  RefreshCcw,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react';

import type { MeetingMinutes, Transcript } from '~/shared/types';
import { cn, titleFromFilename } from '~/client/lib/format';
import {
  useGenerateStructuredMinutesShared,
  useRenameShared,
  useSaveSpeakersShared,
  useSaveTranscriptShared,
  useSharedJob,
  useUnlockShare,
} from '~/client/hooks/useShare';
import { useAuth } from '~/client/auth/session';
import { AuthForm } from '~/client/components/auth/AuthForm';
import { getAppConfig } from '~/server/appConfig';
import { Button } from '~/client/components/ui/Button';
import { Logo } from '~/client/components/ui/Logo';
import { JobProgress } from '~/client/components/processing/JobProgress';
import { WorkspaceView } from '~/client/components/workspace/WorkspaceView';

export const Route = createFileRoute('/share/$token')({
  loader: () => getAppConfig(),
  component: SharePage,
});

function SharePage() {
  const { token } = Route.useParams();
  const appConfig = Route.useLoaderData();
  const auth = useAuth();
  const shared = useSharedJob(token);

  const unlock = useUnlockShare(token);
  const save = useSaveTranscriptShared(token);
  const rename = useRenameShared(token);
  const saveSpeakers = useSaveSpeakersShared(token);
  const generateMinutes = useGenerateStructuredMinutesShared(token);

  const job = shared.data?.job ?? null;
  const requiresPassword = shared.data?.requiresPassword ?? true;
  const locked = shared.isSuccess && job === null && requiresPassword;

  // Editing a shared workspace requires an account (password-protected or
  // not). Where account auth is off entirely (self-hosted/legacy) there is no
  // login to demand, so the previous link-based editing is kept.
  const editingAllowed = auth.status === 'signed-in' || auth.status === 'disabled';

  const [signInOpen, setSignInOpen] = useState(false);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);

  useEffect(() => {
    if (job?.status === 'completed' && job.transcript && transcript === null) {
      setTranscript(job.transcript);
    }
  }, [job, transcript]);

  // Editors auto-generate persisted structured minutes once, like the owner
  // page. Guests never trigger LLM work.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current) return;
    if (!editingAllowed || !appConfig.aiEnabled) return;
    if (job?.status !== 'completed' || !job.transcript) return;
    if (job.structuredMinutes) return;
    autoStarted.current = true;
    generateMinutes.mutate(false);
  }, [editingAllowed, appConfig.aiEnabled, job, generateMinutes]);

  const structuredMinutes = job?.structuredMinutes ?? null;
  const structuredMinutesStale = job?.structuredMinutesStale ?? false;

  const displayTitle = useMemo(
    () => job?.title ?? titleFromFilename(job?.audios[0]?.filename ?? ''),
    [job],
  );

  const activeMinutes = useMemo(
    () => structuredMinutes ?? emptyMinutes(displayTitle),
    [structuredMinutes, displayTitle],
  );

  /** Blocks an unsigned edit and opens the inline sign-in card instead. */
  const requireSignIn = useCallback((): boolean => {
    if (editingAllowed) return false;
    setSignInOpen(true);
    return true;
  }, [editingAllowed]);

  const handleGenerateStructured = useCallback(() => {
    if (requireSignIn()) return;
    const regenerate = Boolean(structuredMinutes);
    generateMinutes.mutate(regenerate);
  }, [structuredMinutes, generateMinutes, requireSignIn]);

  const correctWords = useCallback(
    (covered: { segment: number; word: number }[], text: string) => {
      if (requireSignIn()) return;
      if (!transcript || covered.length === 0) return;
      const first = covered[0];
      if (!transcript.segments[first.segment]) return;

      const newWords = text
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => ({ text: t, confidence: 1, corrected: true, punctuation: null }));
      const coveredKeys = new Set(covered.map((c) => `${c.segment}:${c.word}`));
      const affected = new Set(covered.map((c) => c.segment));

      const toText = (words: { text: string; punctuation?: string | null }[]) =>
        words.map((w) => w.text + (w.punctuation ?? '')).join(' ');

      const segments = transcript.segments.map((s, si) => {
        if (!affected.has(si)) return s;
        const words = s.words.filter((_, wi) => !coveredKeys.has(`${si}:${wi}`));
        return { ...s, words, text: toText(words) };
      });
      const target = segments[first.segment];
      target.words.splice(first.word, 0, ...newWords);
      target.text = toText(target.words);

      const updated: Transcript = { ...transcript, segments };
      setTranscript(updated);
      save.mutate(updated);
    },
    [transcript, save, requireSignIn],
  );

  const handleRenameTitle = useCallback(
    (rawTitle: string) => {
      if (requireSignIn()) return;
      setRenameError(null);
      rename.mutate(rawTitle.trim(), {
        onError: (err: unknown) => {
          setRenameError(err instanceof Error ? err.message : 'Could not save the title.');
        },
      });
    },
    [rename, requireSignIn],
  );

  const handleRenameSpeaker = useCallback(
    (label: string, name: string) => {
      if (requireSignIn()) return;
      saveSpeakers.mutate({ [label]: name.trim() });
    },
    [saveSpeakers, requireSignIn],
  );

  if (shared.isPending) {
    return <FullScreenSkeleton />;
  }

  if (shared.isError) {
    return (
      <ErrorScreen
        title="This share link isn't available"
        message={
          shared.error?.message ??
          'The link may be invalid, or sharing was turned off for this workspace.'
        }
      />
    );
  }

  if (locked) {
    return (
      <LockScreen
        unlocking={unlock.isPending}
        error={unlock.error?.message ?? null}
        onUnlock={(password) => unlock.mutate(password)}
      />
    );
  }

  if (!job) {
    return (
      <ErrorScreen
        title="This share link isn't available"
        message="The link may be invalid, or sharing was turned off for this workspace."
      />
    );
  }

  if (job.status !== 'completed' || !transcript) {
    return (
      <div className="min-h-dvh bg-desk-900 text-white">
        <div className="mx-auto max-w-2xl px-6 pb-24 pt-8 sm:px-8">
          <header className="flex items-center justify-between">
            <Link
              to="/"
              className="transition-opacity hover:opacity-80"
              aria-label="OpenMinutes home"
            >
              <Logo />
            </Link>
            <Link
              to="/"
              className="rounded-full border border-desk-line px-4 py-2 text-sm font-medium text-desk-400 transition-colors hover:bg-white/5 hover:text-white"
            >
              Home
            </Link>
          </header>
          <div className="mt-8">
            <ShareStatusBar editable={editingAllowed} onSignIn={() => setSignInOpen(true)} />
          </div>
          <div className="mt-8">
            <JobProgress job={job} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <WorkspaceView
        job={job}
        minutes={activeMinutes}
        transcript={transcript}
        onCorrectWords={correctWords}
        onRenameTitle={handleRenameTitle}
        onRenameSpeaker={handleRenameSpeaker}
        renameError={renameError}
        aiEnabled={appConfig.aiEnabled}
        aiTemplates={appConfig.aiTemplates}
        shareToken={token}
        structuredMinutesStale={structuredMinutesStale}
        structuredMinutesLoading={generateMinutes.isPending}
        structuredMinutesError={generateMinutes.error?.message ?? null}
        onGenerateStructured={handleGenerateStructured}
        banner={<ShareStatusBar editable={editingAllowed} onSignIn={() => setSignInOpen(true)} />}
      />
      <SignInModal isOpen={signInOpen} onClose={() => setSignInOpen(false)} />
    </>
  );
}

/** How much of the workspace is available to the visitor. */
function ShareStatusBar({ editable, onSignIn }: { editable: boolean; onSignIn: () => void }) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3',
        editable ? 'border-leaf-500/30 bg-leaf-500/10' : 'border-desk-line bg-white/[0.03]',
      )}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
        <span
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-full border',
            editable ? 'border-leaf-500/40 text-leaf-400' : 'border-desk-line text-desk-400',
          )}
        >
          {editable ? (
            <ShieldCheck className="size-4" aria-hidden />
          ) : (
            <Eye className="size-4" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-white">
            {editable ? 'You can edit this workspace' : 'Read-only — sign in to edit'}
          </p>
          <p className="text-xs leading-relaxed text-desk-400">
            {editable
              ? 'Your changes save to this shared workspace.'
              : 'Anyone with this link can view. Sign in for free to make changes.'}
          </p>
        </div>
      </div>
      {!editable && (
        <Button size="sm" onClick={onSignIn}>
          <UserRound className="size-3.5" aria-hidden />
          Sign in to edit
        </Button>
      )}
    </div>
  );
}

/** Password wall: hides the workspace until the link's password is unlocked. */
function LockScreen({
  unlocking,
  error,
  onUnlock,
}: {
  unlocking: boolean;
  error: string | null;
  onUnlock: (password: string) => void;
}) {
  const [password, setPassword] = useState('');

  return (
    <div className="min-h-dvh bg-desk-900 text-white">
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-6 py-10">
        <header className="flex items-center justify-between">
          <Logo />
          <Link to="/" className="text-sm text-desk-400 transition-colors hover:text-white">
            Home
          </Link>
        </header>
        <div className="flex flex-1 flex-col items-center justify-center py-12 text-center fade-up">
          <span className="grid size-14 place-items-center rounded-2xl bg-desk-800 text-desk-300 ring-1 ring-desk-line">
            <LockKeyhole className="size-7" aria-hidden />
          </span>
          <h1 className="mt-6 font-display text-3xl font-medium tracking-tight">
            This workspace is private
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-desk-400">
            Enter the share password from whoever shared this workspace with you to view it.
          </p>
          <form
            className="mx-auto mt-8 w-full max-w-xs space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (password.trim()) onUnlock(password.trim());
            }}
          >
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Share password"
              aria-label="Share password"
              autoFocus
              className="h-11 w-full rounded-xl border border-desk-line bg-ink-950 px-3.5 text-sm text-white placeholder:text-desk-500 focus:outline-none focus:ring-2 focus:ring-honey-400/60"
            />
            <Button type="submit" className="w-full" loading={unlocking}>
              {!unlocking && <LockKeyhole className="size-4" aria-hidden />}
              Unlock workspace
            </Button>
            {error && (
              <p className="text-xs text-berry-400" role="alert">
                {error}
              </p>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

/** Inline sign-in/registration so unsigned visitors can unlock editing in place. */
function SignInModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const auth = useAuth();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  // Once a session exists the user can retry the edit, so drop the modal.
  useEffect(() => {
    if (isOpen && (auth.status === 'signed-in' || auth.status === 'disabled')) onClose();
  }, [isOpen, auth.status, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-desk-950/80 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sign in to edit this workspace"
        className="fade-up relative w-full max-w-[420px] rounded-3xl border border-desk-line bg-desk-900 p-6 text-white shadow-raise"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 grid size-8 place-items-center rounded-full text-desk-400 transition-colors hover:bg-white/5 hover:text-white"
        >
          <X className="size-4" aria-hidden />
        </button>
        <div className="mb-6 text-center">
          <h2 className="font-display text-2xl font-medium tracking-tight">Sign in to edit</h2>
          <p className="mx-auto mt-1.5 max-w-xs text-sm leading-relaxed text-desk-400">
            Create a free account or sign in — your edits will apply to this shared workspace.
          </p>
        </div>
        <AuthForm oauthRedirectTo={window.location.href} />
      </div>
    </div>
  );
}

function FullScreenSkeleton() {
  return (
    <div className="grid min-h-dvh place-items-center bg-desk-900 text-white">
      <div className="flex flex-col items-center gap-4 fade-up">
        <Logo />
        <p className="text-sm text-desk-400">Loading shared workspace…</p>
      </div>
    </div>
  );
}

function emptyMinutes(title: string): MeetingMinutes {
  return {
    title,
    date: null,
    durationMs: null,
    language: null,
    participants: [],
    discussionPoints: [],
    decisions: [],
    actionItems: [],
    conclusions: [],
  };
}

function ErrorScreen({ title, message }: { title: string; message: string }) {
  return (
    <div className="min-h-dvh bg-desk-900 text-white">
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-6 py-10">
        <header className="flex items-center justify-between">
          <Logo />
          <Link to="/" className="text-sm text-desk-400 transition-colors hover:text-white">
            Home
          </Link>
        </header>
        <div className="flex flex-1 flex-col items-center justify-center py-12 text-center fade-up">
          <span className="mb-6 grid size-14 place-items-center rounded-2xl bg-berry-500/15 text-berry-500">
            <AlertTriangle className="size-7" aria-hidden />
          </span>
          <h1 className="font-display text-3xl font-medium tracking-tight">{title}</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-desk-400">{message}</p>
          <div className="mt-8">
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-full bg-honey-400 px-6 py-3 text-sm font-semibold text-ink-950 transition-colors hover:bg-honey-300"
            >
              <RefreshCcw className="size-4" aria-hidden />
              Go home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
