import { useEffect, useState } from 'react';
import { createFileRoute, Link, useLocation, useNavigate } from '@tanstack/react-router';
import {
  AlertTriangle,
  AudioLines,
  Check,
  CheckCircle2,
  Clock,
  FileAudio,
  Loader2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';

import { SUPPORTED_AUDIO_UPPER } from '~/shared/types';
import type { JobSummary } from '~/shared/types';
import { getAppConfig } from '~/server/appConfig';
import { isReady, useRequireAuth } from '~/client/auth/session';
import { Dropzone } from '~/client/components/upload/Dropzone';
import { Logo } from '~/client/components/ui/Logo';
import { Badge } from '~/client/components/ui/Badge';
import { AuthSkeleton } from '~/client/components/ui/AuthSkeleton';
import { UserMenu } from '~/client/components/ui/UserMenu';
import { CleanAudioLink } from '~/client/components/ui/CleanAudioLink';
import { useDeleteJob, useJobs } from '~/client/hooks/useJob';
import { cn, formatDay, formatMs, titleFromFilename } from '~/client/lib/format';
import { CoachMarks } from '~/client/tour/CoachMarks';
import { TourReplayButton } from '~/client/tour/TourReplayButton';
import { activeSteps, homeTour } from '~/client/tour/steps';
import { isReorderTipSeen, isTourDone, markReorderTipSeen, resetTour } from '~/client/tour/storage';

export const Route = createFileRoute('/')({
  loader: () => getAppConfig(),
  component: LandingPage,
});

function LandingPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const search = location.search as Record<string, unknown>;
  // Resume the page requested before sign-in: the sign-in page forwards Google
  // OAuth here with ?next=, so we don't bounce the code exchange through the
  // login form. Only a local, non-root path is accepted.
  const next =
    typeof search.next === 'string' &&
    search.next.startsWith('/') &&
    !search.next.startsWith('/sign-in') &&
    search.next !== '/'
      ? search.next
      : null;
  const { maxUploadBytes } = Route.useLoaderData();
  const auth = useRequireAuth();
  const jobsQuery = useJobs();
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStartIndex, setTourStartIndex] = useState(0);
  const [selectedParts, setSelectedParts] = useState(0);

  const accountKey = auth.status === 'signed-in' ? auth.user.id : 'guest';
  const hasRecordings = (jobsQuery.data?.length ?? 0) > 0;
  const processingCount =
    jobsQuery.data?.filter((j) => j.status === 'queued' || j.status === 'transcribing').length ?? 0;

  useEffect(() => {
    if (!isReady(auth)) return;
    if (isTourDone('home', accountKey)) return;
    // Let the fade-up entrance animations settle before pointing at elements.
    const timer = window.setTimeout(() => setTourOpen(true), 650);
    return () => window.clearTimeout(timer);
  }, [auth, accountKey]);

  // The home tour runs on load, before any files are selected, so the "order
  // your recordings" step can't reach its target then. Re-open the tour at that
  // step the moment the first file lands in the picker — one time per account.
  useEffect(() => {
    if (!isReady(auth)) return;
    if (tourOpen || selectedParts <= 0) return;
    if (isReorderTipSeen(accountKey)) return;
    markReorderTipSeen(accountKey);
    const steps = activeSteps(homeTour(hasRecordings));
    setTourStartIndex(
      Math.max(
        0,
        steps.findIndex((s) => s.target === 'upload-reorder'),
      ),
    );
    setTourOpen(true);
  }, [auth, accountKey, selectedParts, hasRecordings, tourOpen]);

  // Forward to the pre-sign-in destination once the session is resolved
  // (Google OAuth lands here with ?next= to skip the sign-in page flash).
  useEffect(() => {
    if (!next || !isReady(auth)) return;
    window.location.assign(next);
  }, [auth, next]);

  const replayTour = () => {
    resetTour('home', accountKey);
    setTourOpen(true);
  };

  if (!isReady(auth)) {
    return <AuthSkeleton />;
  }

  return (
    <div className="relative min-h-dvh overflow-hidden bg-desk-900 text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 45% at 50% -5%, rgb(233 171 68 / 0.13), transparent 70%), radial-gradient(40% 35% at 85% 100%, rgb(96 105 140 / 0.16), transparent 70%)',
        }}
      />

      <div className="relative mx-auto flex min-h-dvh max-w-2xl flex-col px-6 pb-16 pt-8 sm:px-8">
        <header className="fade-up relative z-50 flex items-center justify-between">
          <Logo />
          <div className="flex items-center gap-3">
            <TourReplayButton onClick={replayTour} />
            <CleanAudioLink />
            <UserMenu
              email={auth.status === 'signed-in' ? auth.user.email : null}
              avatarUrl={auth.status === 'signed-in' ? auth.user.avatarUrl : null}
              signedIn={auth.status === 'signed-in'}
            />
          </div>
        </header>

        <main className="flex flex-1 flex-col justify-center py-14">
          <p
            className="fade-up mb-5 inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-desk-400"
            style={{ animationDelay: '60ms' }}
          >
            <span className="h-px w-6 bg-honey-400/60" aria-hidden />
            From recording to minutes
          </p>

          <h1
            className="fade-up max-w-xl font-display text-[2.6rem] font-medium leading-[1.05] tracking-tight sm:text-6xl"
            style={{ animationDelay: '120ms' }}
          >
            Turn meeting recordings into <span className="highlight-sweep">useful minutes.</span>
          </h1>

          <p
            className="fade-up mt-6 max-w-lg text-[15px] leading-relaxed text-desk-400 sm:text-base"
            style={{ animationDelay: '200ms' }}
          >
            Upload a recording and get the minutes written for you — decisions, action items and key
            discussion points, with a clean transcript to match. Ready to share when the meeting
            ends.
          </p>

          <div className="fade-up mt-10" style={{ animationDelay: '280ms' }}>
            <Dropzone
              maxBytes={maxUploadBytes}
              onJobCreated={(jobId) => navigate({ to: '/workspace/$jobId', params: { jobId } })}
              tourTarget="dropzone"
              onPartsChange={setSelectedParts}
            />
          </div>
        </main>

        <section
          data-tour="recordings"
          className="fade-up mb-10"
          style={{ animationDelay: '340ms' }}
        >
          <p className="mb-4 inline-flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-desk-500">
            <span className="h-px w-6 bg-honey-400/60" aria-hidden />
            Your recordings
            {jobsQuery.isFetching && (
              <Loader2
                className="size-3.5 animate-spin text-desk-400"
                aria-label="Refreshing recordings"
              />
            )}
            {processingCount > 0 && (
              <span className="inline-flex items-center gap-1.5 normal-case tracking-normal text-honey-400">
                <AudioLines className="size-3.5 animate-pulse" aria-hidden />
                {processingCount} processing…
              </span>
            )}
          </p>

          {jobsQuery.isLoading ? (
            <ul className="space-y-2.5">
              {[0, 1, 2].map((i) => (
                <li
                  key={i}
                  className="h-[89px] animate-pulse rounded-2xl border border-desk-line bg-white/[0.03]"
                />
              ))}
            </ul>
          ) : jobsQuery.data && jobsQuery.data.length > 0 ? (
            <ul className="space-y-2.5">
              {jobsQuery.data.map((job) => (
                <li key={job.id}>
                  <RecordingItem job={job} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-dashed border-desk-line px-4 py-6 text-center text-sm text-desk-500">
              No recordings yet — upload your first meeting above.
            </p>
          )}
        </section>

        <footer
          className="fade-up flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs text-desk-500"
          style={{ animationDelay: '360ms' }}
        >
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-3.5" aria-hidden />
            Audio processed on the server
          </span>
          <span className="inline-flex items-center gap-1.5">
            <FileAudio className="size-3.5" aria-hidden />
            {SUPPORTED_AUDIO_UPPER}
          </span>
        </footer>
      </div>

      {tourOpen && (
        <CoachMarks
          steps={activeSteps(homeTour(hasRecordings))}
          startIndex={tourStartIndex}
          stage="home"
          accountKey={accountKey}
          onFinish={() => setTourOpen(false)}
        />
      )}
    </div>
  );
}

function RecordingItem({ job }: { job: JobSummary }) {
  const [confirming, setConfirming] = useState(false);
  const deleteJobMutation = useDeleteJob();
  const title = job.title ?? titleFromFilename(job.filename);

  const handleConfirm = () => {
    deleteJobMutation.mutate(job.id, {
      onSuccess: () => setConfirming(false),
    });
  };

  return (
    <div className="group relative flex items-center justify-between rounded-2xl border border-desk-line bg-white/[0.03] p-1.5 transition-colors hover:border-honey-400/40 hover:bg-white/5">
      <Link
        to="/workspace/$jobId"
        params={{ jobId: job.id }}
        className="flex min-w-0 flex-1 items-center gap-4 px-2.5 py-2"
      >
        <StatusIcon status={job.status} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium text-white transition-colors group-hover:text-honey-300">
            {title}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 truncate text-xs text-desk-500">
            <span className="inline-flex items-center gap-1">
              <FileAudio className="size-3" aria-hidden />
              {job.filename}
              {job.parts > 1 && (
                <span className="rounded bg-white/10 px-1 py-px text-[10px] text-desk-400">
                  +{job.parts - 1} file{job.parts === 2 ? '' : 's'}
                </span>
              )}
            </span>
            {formatMs(job.durationMs) && (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3" aria-hidden />
                {formatMs(job.durationMs)}
              </span>
            )}
            <span>{formatDay(job.updatedAt)}</span>
          </p>
        </div>
      </Link>

      <div className="flex items-center gap-2 pr-2.5">
        <StatusBadge status={job.status} />
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setConfirming(true);
          }}
          title="Delete recording"
          className="grid size-8 place-items-center rounded-xl border border-transparent text-desk-500 transition-colors hover:border-berry-500/30 hover:bg-berry-500/10 hover:text-berry-400"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>

      {confirming && (
        <div
          role="alertdialog"
          aria-label="Confirm delete"
          className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-desk-800/90 backdrop-blur-sm"
        >
          <div className="fade-in flex items-center gap-3 px-4 py-3 h-full shadow-raise">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-500/25 text-red-400">
              {deleteJobMutation.isPending ? (
                <Loader2 className="size-5 animate-spin" aria-hidden />
              ) : (
                <Trash2 className="size-5" aria-hidden />
              )}
            </span>
            <span className="text-sm font-medium text-white">Permanently delete recording?</span>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={deleteJobMutation.isPending}
              aria-label="Confirm delete"
              title="Confirm delete"
              className="grid size-9 place-items-center rounded-xl bg-red-500/30 text-red-300 transition-colors hover:bg-red-500/50 hover:text-white disabled:opacity-40"
            >
              <Check className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={deleteJobMutation.isPending}
              aria-label="Cancel delete"
              title="Cancel"
              className="grid size-9 place-items-center rounded-xl bg-white/5 text-desk-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusIcon({ status }: { status: JobSummary['status'] }) {
  const className = cn('size-5 shrink-0', {
    'text-leaf-500': status === 'completed',
    'text-berry-500': status === 'failed',
    'text-honey-400': status === 'queued' || status === 'transcribing',
  });
  if (status === 'completed') return <CheckCircle2 className={className} aria-hidden />;
  if (status === 'failed') return <AlertTriangle className={className} aria-hidden />;
  return <AudioLines className={cn(className, 'animate-pulse')} aria-hidden />;
}

function StatusBadge({ status }: { status: JobSummary['status'] }) {
  const label =
    status === 'completed' ? 'Completed' : status === 'failed' ? 'Failed' : 'Processing';
  return (
    <Badge
      className={cn(
        'shrink-0',
        status === 'completed' && 'border-leaf-500/30 bg-leaf-500/10 text-leaf-500',
        status === 'failed' && 'border-berry-500/30 bg-berry-500/10 text-berry-500',
        (status === 'queued' || status === 'transcribing') &&
          'border-honey-400/30 bg-honey-400/10 text-honey-400',
      )}
    >
      {label}
    </Badge>
  );
}
