import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { AlertTriangle, Eye, LockKeyhole, RefreshCcw, ShieldCheck } from 'lucide-react';

import type { MeetingMinutes, Transcript } from '~/shared/types';
import { cn, titleFromFilename } from '~/client/lib/format';
import {
  useGenerateStructuredMinutesShared,
  useRenameShared,
  useSaveSpeakersShared,
  useSaveTranscriptShared,
  useSharedJob,
  useUnlockShare,
  sharedCanEdit,
} from '~/client/hooks/useShare';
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
  const shared = useSharedJob(token);

  const unlock = useUnlockShare(token);
  const save = useSaveTranscriptShared(token);
  const rename = useRenameShared(token);
  const saveSpeakers = useSaveSpeakersShared(token);
  const generateMinutes = useGenerateStructuredMinutesShared(token);

  const job = shared.data?.job ?? null;
  const requiresPassword = shared.data?.requiresPassword ?? true;
  const canEdit = sharedCanEdit(job, requiresPassword, token);
  const readOnly = !canEdit;

  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);

  useEffect(() => {
    if (job?.status === 'completed' && job.transcript && transcript === null) {
      setTranscript(job.transcript);
    }
  }, [job, transcript]);

  // Editors auto-generate persisted structured minutes once, like the owner
  // page. Read-only viewers never trigger LLM work.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current) return;
    if (!canEdit || !appConfig.aiEnabled) return;
    if (job?.status !== 'completed' || !job.transcript) return;
    if (job.structuredMinutes) return;
    autoStarted.current = true;
    generateMinutes.mutate(false);
  }, [appConfig.aiEnabled, canEdit, job, generateMinutes]);

  const structuredMinutes = job?.structuredMinutes ?? null;
  const structuredMinutesStale = job?.structuredMinutesStale ?? false;

  const displayTitle = useMemo(
    () => job?.title ?? titleFromFilename(job?.audio.filename ?? ''),
    [job],
  );

  const activeMinutes = useMemo(
    () => structuredMinutes ?? emptyMinutes(displayTitle),
    [structuredMinutes, displayTitle],
  );

  const handleGenerateStructured = useCallback(() => {
    const regenerate = Boolean(structuredMinutes);
    generateMinutes.mutate(regenerate);
  }, [structuredMinutes, generateMinutes]);

  const correctWords = useCallback(
    (covered: { segment: number; word: number }[], text: string) => {
      if (!transcript || covered.length === 0 || !canEdit) return;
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
    [transcript, save, canEdit],
  );

  const handleRenameTitle = useCallback(
    (rawTitle: string) => {
      if (!canEdit) return;
      setRenameError(null);
      rename.mutate(rawTitle.trim(), {
        onError: (err: unknown) => {
          setRenameError(err instanceof Error ? err.message : 'Could not save the title.');
        },
      });
    },
    [rename, canEdit],
  );

  const handleRenameSpeaker = useCallback(
    (label: string, name: string) => {
      if (!canEdit) return;
      saveSpeakers.mutate({ [label]: name.trim() });
    },
    [saveSpeakers, canEdit],
  );

  if (shared.isPending) {
    return <FullScreenSkeleton />;
  }

  if (shared.isError || !job) {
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
            <ShareAccessBar
              readOnly={!canEdit}
              requiresPassword={requiresPassword}
              unlocking={unlock.isPending}
              error={unlock.error?.message ?? null}
              onUnlock={(password) => unlock.mutate(password)}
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
    <WorkspaceView
      job={job}
      minutes={activeMinutes}
      transcript={transcript}
      onCorrectWords={correctWords}
      onRenameTitle={handleRenameTitle}
      onRenameSpeaker={handleRenameSpeaker}
      renameError={renameError}
      aiEnabled={canEdit && appConfig.aiEnabled}
      aiTemplates={appConfig.aiTemplates}
      shareToken={token}
      structuredMinutesStale={structuredMinutesStale}
      structuredMinutesLoading={generateMinutes.isPending}
      structuredMinutesError={generateMinutes.error?.message ?? null}
      onGenerateStructured={canEdit ? handleGenerateStructured : undefined}
      readOnly={readOnly}
      banner={
        <ShareAccessBar
          readOnly={readOnly}
          requiresPassword={requiresPassword}
          unlocking={unlock.isPending}
          error={unlock.error?.message ?? null}
          onUnlock={(password) => unlock.mutate(password)}
        />
      }
    />
  );
}

function ShareAccessBar({
  readOnly,
  requiresPassword,
  unlocking,
  error,
  onUnlock,
}: {
  readOnly: boolean;
  requiresPassword: boolean;
  unlocking: boolean;
  error: string | null;
  onUnlock: (password: string) => void;
}) {
  const [password, setPassword] = useState('');

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3',
        readOnly ? 'border-desk-line bg-white/[0.03]' : 'border-leaf-500/30 bg-leaf-500/10',
      )}
    >
      {readOnly ? (
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-full border border-desk-line text-desk-400">
            <Eye className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-white">Read-only view</p>
            <p className="text-xs leading-relaxed text-desk-400">
              {requiresPassword
                ? 'Enter the share password to unlock editing.'
                : 'Anyone with this link can view this workspace.'}
            </p>
          </div>
          {requiresPassword && (
            <form
              className="flex items-center gap-2"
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
                className="h-9 w-40 rounded-full border border-desk-line bg-desk-800 px-3 text-sm text-white placeholder:text-desk-500 focus:outline-none focus:ring-2 focus:ring-honey-400/60"
              />
              <Button type="submit" size="sm" loading={unlocking}>
                {!unlocking && <LockKeyhole className="size-3.5" aria-hidden />}
                Unlock
              </Button>
            </form>
          )}
          {error && (
            <p className="w-full text-xs text-berry-400" role="alert">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <span className="grid size-8 place-items-center rounded-full border border-leaf-500/40 text-leaf-400">
            <ShieldCheck className="size-4" aria-hidden />
          </span>
          <p className="text-sm font-medium text-white">
            {requiresPassword
              ? 'Unlocked — you can edit this workspace'
              : 'Shared editing — you can edit this workspace'}
          </p>
        </div>
      )}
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
