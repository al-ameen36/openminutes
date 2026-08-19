import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';

import type { Job, Transcript, TranscriptNote, TranscriptWord } from '~/shared/types';
import { emptyMinutes } from '~/shared/types';
import { applyCorrectedWords } from '~/shared/transcriptModel';
import { isReady, useRequireAuth } from '~/client/auth/session';
import { trackJobCompleted } from '~/client/analytics';
import {
  useDeleteJob,
  useDeleteJobPart,
  useJob,
  useRenameJob,
  useReorderJobParts,
  useRetimeJobPart,
  useRetryJob,
  useSaveNotes,
  useSaveSpeakerNames,
  useSaveTranscript,
} from '~/client/hooks/useJob';
import { withStructuredMinutes } from '~/client/hooks/jobCache';
import { fetchStructuredMinutes } from '~/client/lib/api';
import { titleFromFilename } from '~/client/lib/format';
import { getAppConfig } from '~/server/appConfig';
import { Modal } from '~/client/components/ui/Modal';
import { FullScreenSkeleton } from '~/client/components/ui/FullScreenSkeleton';
import { ErrorScreen } from '~/client/components/ui/ErrorScreen';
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
  const saveNotes = useSaveNotes(jobId);
  const rename = useRenameJob(jobId);
  const saveSpeakers = useSaveSpeakerNames(jobId);
  const deleteJobMutation = useDeleteJob();
  const deletePart = useDeleteJobPart(jobId);
  const retimePart = useRetimeJobPart(jobId);
  const reorderParts = useReorderJobParts(jobId);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const adoptedTranscript = useRef<Transcript | null>(null);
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

  // Structured minutes are persisted on the job server-side. We fetch (and
  // generate) them automatically once per job, then only on explicit request.
  const generateMinutes = useMutation({
    mutationFn: (regenerate: boolean) => fetchStructuredMinutes(jobId, { regenerate }),
    onSuccess: (minutes) => {
      queryClient.setQueryData<Job>(['job', jobId], (old) =>
        old ? withStructuredMinutes(old, minutes) : old,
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

  const handleSaveNotes = useCallback(
    (notes: TranscriptNote[]) => {
      saveNotes.mutate(notes);
    },
    [saveNotes],
  );

  if (!isReady(auth)) {
    return <AuthSkeleton />;
  }

  if (jobQuery.isPending) {
    return <FullScreenSkeleton label="Loading workspace…" />;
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
          notes={job.notes ?? []}
          onSaveNotes={handleSaveNotes}
          noteAuthor={auth.status === 'signed-in' ? auth.user.email : null}
          onShareConfigChanged={() => queryClient.invalidateQueries({ queryKey: ['job', jobId] })}
          authEnabled={appConfig.auth.enabled}
          onReplayTour={replayTour}
          onAddRecording={() => setAddingRecording(true)}
          onDeletePart={(partId) => deletePart.mutate(partId)}
          deletingPartId={deletePart.isPending ? deletePart.variables : null}
          onRetimePart={(partId, startOffsetMs) => retimePart.mutate({ partId, startOffsetMs })}
          retimingPartId={retimePart.isPending ? retimePart.variables?.partId : null}
          onReorderPart={(orderedIds) => reorderParts.mutate(orderedIds)}
          reorderingParts={reorderParts.isPending}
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
                hasEdits: (job.transcriptEdits?.length ?? 0) > 0,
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
