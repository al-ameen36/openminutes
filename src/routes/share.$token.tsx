import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Eye, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';

import type { Transcript, TranscriptNote, TranscriptWord } from '~/shared/types';
import { emptyMinutes } from '~/shared/types';
import { applyCorrectedWords } from '~/shared/transcriptModel';
import { cn, titleFromFilename } from '~/client/lib/format';
import { ApiError } from '~/client/lib/api';
import {
  useGenerateStructuredMinutesShared,
  useRenameShared,
  useSaveNotesShared,
  useSaveSpeakersShared,
  useSaveTranscriptShared,
  useSharedJob,
  useUnlockShare,
} from '~/client/hooks/useShare';
import { useAuth } from '~/client/auth/session';
import { trackJobCompleted } from '~/client/analytics';
import { AuthForm } from '~/client/components/auth/AuthForm';
import { getAppConfig } from '~/server/appConfig';
import { Button } from '~/client/components/ui/Button';
import { Logo } from '~/client/components/ui/Logo';
import { Modal } from '~/client/components/ui/Modal';
import { FullScreenSkeleton } from '~/client/components/ui/FullScreenSkeleton';
import { ErrorScreen } from '~/client/components/ui/ErrorScreen';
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
  const saveNotes = useSaveNotesShared(token);
  const rename = useRenameShared(token);
  const saveSpeakers = useSaveSpeakersShared(token);
  const generateMinutes = useGenerateStructuredMinutesShared(token);

  const job = shared.data?.job ?? null;
  const requiresPassword = shared.data?.requiresPassword ?? true;
  const locked = shared.isSuccess && job === null && requiresPassword;

  // Account auth (Supabase) on: viewing itself requires a session, and what
  // the visitor may change follows from their role on this workspace.
  const accountMode = appConfig.auth.enabled;
  const role = shared.data?.role ?? null;
  const redirectTo = shared.data?.redirectTo ?? null;

  // Editing a shared workspace requires an account (password-protected or
  // not). Where account auth is off entirely (self-hosted/legacy) there is no
  // login to demand, so the previous link-based editing is kept.
  const editingAllowed = auth.status === 'signed-in' || auth.status === 'disabled';
  const canEditTranscript = editingAllowed && (!accountMode || role === 'editor');

  // The owner opening their own link belongs in their workspace, not the
  // public view.
  useEffect(() => {
    if (redirectTo) window.location.replace(redirectTo);
  }, [redirectTo]);

  // The share API refuses anonymous reads; once a session exists, retry.
  const needsSignIn =
    !redirectTo && shared.error instanceof ApiError && shared.error.code === 'auth_required';
  useEffect(() => {
    if (needsSignIn && auth.status === 'signed-in') void shared.refetch();
  }, [needsSignIn, auth.status, shared]);

  const [signInOpen, setSignInOpen] = useState(false);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const adoptedTranscript = useRef<Transcript | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);

  useEffect(() => {
    if (job?.status !== 'completed') {
      adoptedTranscript.current = null;
      setTranscript(null);
      return;
    }
    trackJobCompleted(job.id);
    const server = job.transcript ?? null;
    if (server && server !== adoptedTranscript.current) {
      adoptedTranscript.current = server;
      setTranscript(server);
    }
  }, [job]);

  // Editors generate structured minutes on demand (they are billed to the
  // workspace owner, so never auto-triggered from a share view).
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
      // Capture the exact words being replaced so the edit is reversible and
      // the pristine transcript stays reconstructible.
      const before: TranscriptWord[] = [];
      for (const c of covered) {
        const word = transcript.segments[c.segment]?.words[c.word];
        if (!word) return;
        before.push(word);
      }
      const updated = applyCorrectedWords(transcript, covered, text);
      setTranscript(updated);
      save.mutate({ transcript: updated, change: { covered, before, after: text } });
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

  const handleSaveNotes = useCallback(
    (notes: TranscriptNote[]) => {
      if (requireSignIn()) return;
      saveNotes.mutate(notes);
    },
    [saveNotes, requireSignIn],
  );

  if (shared.isPending) {
    return <FullScreenSkeleton label="Loading shared workspace…" />;
  }

  if (needsSignIn) {
    return <ShareSignInGate signedIn={auth.status === 'signed-in'} />;
  }

  // Owner redirect in flight — hold the skeleton so the "link isn't
  // available" error never flashes for a perfectly valid link.
  if (redirectTo) {
    return <FullScreenSkeleton label="Opening your workspace…" />;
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
            <ShareStatusBar
              editable={canEditTranscript}
              transcriptOnly={accountMode && canEditTranscript}
              onSignIn={() => setSignInOpen(true)}
            />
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
        readOnly={accountMode && !canEditTranscript}
        transcriptOnlyEdit={accountMode && canEditTranscript}
        structuredMinutesStale={structuredMinutesStale}
        structuredMinutesLoading={generateMinutes.isPending}
        structuredMinutesError={generateMinutes.error?.message ?? null}
        onGenerateStructured={handleGenerateStructured}
        notes={job.notes ?? []}
        onSaveNotes={handleSaveNotes}
        noteAuthor={auth.status === 'signed-in' ? auth.user.email : null}
        banner={
          <ShareStatusBar
            editable={canEditTranscript}
            transcriptOnly={accountMode && canEditTranscript}
            onSignIn={() => setSignInOpen(true)}
          />
        }
      />
      <SignInModal isOpen={signInOpen} onClose={() => setSignInOpen(false)} />
    </>
  );
}

/** How much of the workspace is available to the visitor. */
function ShareStatusBar({
  editable,
  transcriptOnly,
  onSignIn,
}: {
  editable: boolean;
  /** Account mode: editors correct words only; the rest stays with the owner. */
  transcriptOnly: boolean;
  onSignIn: () => void;
}) {
  const title = editable
    ? transcriptOnly
      ? 'You can correct this transcript'
      : 'You can edit this workspace'
    : 'Read-only';
  const detail = editable
    ? transcriptOnly
      ? 'Your corrections save here. Titles, speakers, notes and AI minutes stay with the owner.'
      : 'Your changes save to this shared workspace.'
    : 'Ask the workspace owner to add you as an editor.';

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
          <p className="text-sm font-medium text-white">{title}</p>
          <p className="text-xs leading-relaxed text-desk-400">{detail}</p>
        </div>
      </div>
      {!editable && (
        <Button size="compact" onClick={onSignIn}>
          <UserRound className="size-3.5" aria-hidden />
          Sign in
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

  // Once a session exists the user can retry the edit, so drop the modal.
  useEffect(() => {
    if (isOpen && (auth.status === 'signed-in' || auth.status === 'disabled')) onClose();
  }, [isOpen, auth.status, onClose]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      label="Sign in to edit this workspace"
      maxWidth="max-w-[420px]"
    >
      <div className="mb-6 text-center">
        <h2 className="font-display text-2xl font-medium tracking-tight">Sign in to edit</h2>
        <p className="mx-auto mt-1.5 max-w-xs text-sm leading-relaxed text-desk-400">
          Create a free account or sign in — your edits will apply to this shared workspace.
        </p>
      </div>
      <AuthForm
        oauthRedirectTo={typeof window !== 'undefined' ? window.location.href : undefined}
      />
    </Modal>
  );
}

/** Account mode: the share API only answers signed-in visitors, so this gate
 * replaces the workspace until a session exists. */
function ShareSignInGate({ signedIn }: { signedIn: boolean }) {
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
          {signedIn ? (
            <>
              <h1 className="font-display text-3xl font-medium tracking-tight">Just a moment…</h1>
              <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-desk-400">
                Checking your access to this shared workspace.
              </p>
            </>
          ) : (
            <div className="w-full max-w-sm">
              <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-desk-800 text-desk-300 ring-1 ring-desk-line">
                <UserRound className="size-7" aria-hidden />
              </span>
              <h1 className="mt-6 font-display text-3xl font-medium tracking-tight">
                Sign in to view
              </h1>
              <p className="mx-auto mb-8 mt-3 max-w-md text-sm leading-relaxed text-desk-400">
                Shared workspaces are private to their viewers. Sign in — or create a free account —
                with the email this link was shared with.
              </p>
              <AuthForm
                oauthRedirectTo={typeof window !== 'undefined' ? window.location.href : undefined}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
