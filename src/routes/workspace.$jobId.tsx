import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { AlertTriangle, RefreshCcw } from 'lucide-react';

import type { Job, MeetingMinutes, Transcript } from '~/shared/types';
import { isReady, useRequireAuth } from '~/client/auth/session';
import {
  useDeleteJob,
  useDeleteJobPart,
  useJob,
  useRenameJob,
  useRetimeJobPart,
  useRetryJob,
  useSaveSpeakerNames,
  useSaveTranscript,
} from '~/client/hooks/useJob';
import { fetchStructuredMinutes } from '~/client/lib/api';
import { titleFromFilename } from '~/client/lib/format';
import { getAppConfig } from '~/server/appConfig';
import { Button } from '~/client/components/ui/Button';
import { Logo } from '~/client/components/ui/Logo';
import { Modal } from '~/client/components/ui/Modal';
import { JobProgress } from '~/client/components/processing/JobProgress';
import { AuthSkeleton } from '~/client/components/ui/AuthSkeleton';
import { PartPicker } from '~/client/components/upload/PartPicker';
import { WorkspaceView, type Tab } from '~/client/components/workspace/WorkspaceView';
import { CoachMarks } from '~/client/tour/CoachMarks';
import { activeSteps, workspaceTour, type TourStep } from '~/client/tour/steps';
import { isTourDone, resetTour } from '~/client/tour/storage';

export const Route = createFileRoute('/workspace/$jobId')({
  loader: () => getAppConfig(),
  component: WorkspacePage,
});

function WorkspacePage() {
  const { jobId } = Route.useParams();
  const appConfig = Route.useLoaderData();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const jobQuery = useJob(jobId);
  const retry = useRetryJob(jobId);
  const save = useSaveTranscript(jobId);
  const rename = useRenameJob(jobId);
  const saveSpeakers = useSaveSpeakerNames(jobId);
  const deleteJobMutation = useDeleteJob();
  const deletePart = useDeleteJobPart(jobId);
  const retimePart = useRetimeJobPart(jobId);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const [addingRecording, setAddingRecording] = useState(false);
  const [tab, setTab] = useState<Tab>('minutes');
  const auth = useRequireAuth();

  const job = jobQuery.data ?? null;
  // Fall back to the server's copy while the local editing state syncs in, so a
  // completed job never flashes the progress screen on first render.
  const currentTranscript = transcript ?? job?.transcript ?? null;
  const accountKey = auth.status === 'signed-in' ? auth.user.id : 'guest';

  // One-shot workspace tour, triggered once a completed workspace is on
  // screen. Replayable from the header "?" button.
  useEffect(() => {
    if (!isReady(auth)) return;
    if (job?.status !== 'completed' || !transcript) return;
    if (isTourDone('workspace', accountKey)) return;
    const timer = window.setTimeout(() => setTourOpen(true), 650);
    return () => window.clearTimeout(timer);
  }, [auth, accountKey, job?.status, transcript]);

  const replayTour = () => {
    resetTour('workspace', accountKey);
    setTourOpen(true);
  };

  // The tour highlights elements on the transcript tab, so surface them by
  // switching tabs before those steps are shown.
  const handleTourStep = useCallback((step: TourStep) => {
    if (step.tab) setTab(step.tab);
  }, []);

  const handleDeleteWorkspace = useCallback(() => {
    deleteJobMutation.mutate(jobId, {
      onSuccess: () => {
        navigate({ to: '/' });
      },
    });
  }, [deleteJobMutation, jobId, navigate]);

  useEffect(() => {
    if (job?.status === 'completed' && job.transcript && transcript === null) {
      setTranscript(job.transcript);
    }
  }, [job, transcript]);

  // Structured minutes are persisted on the job server-side. We fetch (and
  // generate) them automatically once per job, then only on explicit request.
  const generateMinutes = useMutation({
    mutationFn: (regenerate: boolean) => fetchStructuredMinutes(jobId, { regenerate }),
    onSuccess: (minutes) => {
      queryClient.setQueryData<Job>(['job', jobId], (old) =>
        old ? { ...old, structuredMinutes: minutes, structuredMinutesStale: false } : old,
      );
    },
  });

  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current) return;
    if (!appConfig.aiEnabled || job?.status !== 'completed' || !job.transcript) {
      return;
    }
    if (job.structuredMinutes) return;
    autoStarted.current = true;
    generateMinutes.mutate(false);
  }, [appConfig.aiEnabled, job, generateMinutes]);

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

  const handleGenerateStructured = useCallback(() => {
    const regenerate = Boolean(structuredMinutes);
    generateMinutes.mutate(regenerate);
  }, [structuredMinutes, generateMinutes]);

  const correctWords = useCallback(
    (covered: { segment: number; word: number }[], text: string) => {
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
    [transcript, save],
  );

  const handleRenameTitle = useCallback(
    (rawTitle: string) => {
      setRenameError(null);
      rename.mutate(rawTitle.trim(), {
        onError: (err: unknown) => {
          setRenameError(err instanceof Error ? err.message : 'Could not save the title.');
        },
      });
    },
    [rename],
  );

  const handleRenameSpeaker = useCallback(
    (label: string, name: string) => {
      saveSpeakers.mutate({ [label]: name.trim() });
    },
    [saveSpeakers],
  );

  if (!isReady(auth)) {
    return <AuthSkeleton />;
  }

  if (jobQuery.isPending) {
    return <FullScreenSkeleton />;
  }

  if (jobQuery.isError || !job) {
    return (
      <ErrorScreen
        title="We couldn't find these minutes"
        message={
          jobQuery.error?.message ??
          'This workspace no longer exists. It may have expired or the server restarted.'
        }
        retryLabel="Start over"
        onRetry={() => {
          queryClient.removeQueries({ queryKey: ['job', jobId] });
          navigate({ to: '/' });
        }}
      />
    );
  }

  if (job.status === 'failed') {
    return (
      <ErrorScreen
        title="We couldn't generate your minutes"
        message={job.error?.message ?? 'Something went wrong while processing the audio.'}
        retryable={job.error?.retryable ?? false}
        onRetry={() => retry.mutate()}
        retrying={retry.isPending}
        retryLabel="Try again"
      />
    );
  }

  if (job.status === 'completed' && currentTranscript) {
    return (
      <>
        <WorkspaceView
          job={job}
          minutes={activeMinutes}
          transcript={currentTranscript}
          onCorrectWords={correctWords}
          onRenameTitle={handleRenameTitle}
          onRenameSpeaker={handleRenameSpeaker}
          onDeleteWorkspace={handleDeleteWorkspace}
          isDeletingWorkspace={deleteJobMutation.isPending}
          renameError={renameError}
          aiEnabled={appConfig.aiEnabled}
          aiTemplates={appConfig.aiTemplates}
          structuredMinutesStale={structuredMinutesStale}
          structuredMinutesLoading={generateMinutes.isPending}
          structuredMinutesError={generateMinutes.error?.message ?? null}
          onGenerateStructured={handleGenerateStructured}
          tab={tab}
          onTabChange={setTab}
          onShareConfigChanged={() => queryClient.invalidateQueries({ queryKey: ['job', jobId] })}
          onReplayTour={replayTour}
          onAddRecording={() => setAddingRecording(true)}
          onDeletePart={(partId) => deletePart.mutate(partId)}
          deletingPartId={deletePart.isPending ? deletePart.variables : null}
          onRetimePart={(partId, startOffsetMs) => retimePart.mutate({ partId, startOffsetMs })}
          retimingPartId={retimePart.isPending ? retimePart.variables?.partId : null}
        />
        {addingRecording && (
          <Modal
            isOpen
            onClose={() => setAddingRecording(false)}
            label="Add a recording to this meeting"
          >
            <div className="mb-4 pr-8">
              <h2 className="font-display text-2xl font-medium tracking-tight">Add a recording</h2>
              <p className="mt-1 text-sm leading-relaxed text-desk-400">
                It continues this meeting's timeline. After everything is transcribed you can
                re-arrange where each recording sits.
              </p>
            </div>
            <PartPicker
              maxBytes={appConfig.maxUploadBytes}
              addToJobId={jobId}
              submitLabel="Add to minutes"
              onSubmitted={(id) => {
                setAddingRecording(false);
                queryClient.invalidateQueries({ queryKey: ['job', id] });
              }}
              onCancel={() => setAddingRecording(false)}
            />
          </Modal>
        )}
        {tourOpen && (
          <CoachMarks
            steps={activeSteps(
              workspaceTour({
                aiEnabled: appConfig.aiEnabled,
                canShare: true,
              }),
            )}
            stage="workspace"
            accountKey={accountKey}
            onStepChange={handleTourStep}
            onFinish={() => setTourOpen(false)}
          />
        )}
      </>
    );
  }

  return <JobProgress job={job} />;
}

function FullScreenSkeleton() {
  return (
    <div className="grid min-h-dvh place-items-center bg-desk-900 text-white">
      <div className="flex flex-col items-center gap-4 fade-up">
        <Logo />
        <p className="text-sm text-desk-400">Loading workspace…</p>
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

function ErrorScreen({
  title,
  message,
  retryable = false,
  retrying = false,
  onRetry,
  retryLabel,
}: {
  title: string;
  message: string;
  retryable?: boolean;
  retrying?: boolean;
  onRetry: () => void;
  retryLabel: string;
}) {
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
          <div className="mt-8 flex items-center gap-3">
            <Button size="lg" onClick={onRetry} loading={retrying}>
              {!retrying && <RefreshCcw className="size-4" aria-hidden />}
              {retryLabel}
            </Button>
            {retryable && (
              <Link
                to="/"
                className="rounded-full border border-desk-line px-5 py-3 text-sm font-medium text-desk-400 transition-colors hover:bg-white/5 hover:text-white"
              >
                New transcript
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
