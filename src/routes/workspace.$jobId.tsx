import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { FolderOpen, Mic, Plus, Upload } from 'lucide-react';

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
  const currentTranscript = transcript ?? job?.transcript ?? null;
  const accountKey = auth.status === 'signed-in' ? auth.user.id : 'guest';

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
      const before: TranscriptWord[] = [];
      for (const c of covered) {
        const word = transcript.segments[c.segment]?.words[c.word];
        if (!word) return;
        before.push(word);
      }
      const updated = applyCorrectedWords(transcript, covered, text);
      setTranscript(updated);
      save.mutate({
        transcript: updated,
        change: { covered, before, after: text },
      });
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
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-6 font-sans text-slate-100">
        <AmbientBackgroundGlows />
        <div className="relative z-10 w-full max-w-md rounded-3xl p-8">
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
        </div>
      </div>
    );
  }

  if (job.status === 'failed') {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#090A0F] p-6 font-sans text-slate-100">
        <AmbientBackgroundGlows />
        <div className="relative z-10 w-full max-w-md rounded-3xl border border-rose-500/30 bg-white/[0.03] p-8 backdrop-blur-xl">
          <ErrorScreen
            title="We couldn't generate your minutes"
            message={job.error?.message ?? 'Something went wrong while processing the audio.'}
            retryable={job.error?.retryable ?? false}
            onRetry={() => retry.mutate()}
            retrying={retry.isPending}
            retryLabel="Try again"
          />
        </div>
      </div>
    );
  }

  if (job.status === 'completed' && currentTranscript) {
    return (
      <div className="relative min-h-screen overflow-hidden bg-[#090A0F] font-sans text-slate-100 selection:bg-rose-500/30 selection:text-rose-200">
        <AmbientBackgroundGlows />

        <div className="relative z-10 min-h-screen">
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
        </div>

        {/* ── FLOATING TOOLBAR ─────────────────────────────────────── */}
        <WorkspaceToolbar
          onRecord={() => navigate({ to: '/record' })}
          onUpload={() => setAddingRecording(true)}
          onWorkspaces={() => navigate({ to: '/workspaces' })}
        />

        {addingRecording && (
          <Modal
            isOpen
            onClose={() => setAddingRecording(false)}
            label="Add a recording to this meeting"
          >
            <div className="relative flex flex-col rounded-3xl border border-white/10 bg-[#090A0F]/90 p-6 shadow-2xl backdrop-blur-2xl ring-1 ring-white/10">
              <div className="mb-5 border-b border-white/5 pb-4">
                <span className="font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
                  Timeline Extension
                </span>
                <h2 className="mt-1 font-sans text-xl font-extrabold tracking-tight text-white">
                  Add a recording
                </h2>
                <p className="mt-1 font-sans text-xs font-medium leading-relaxed text-slate-400">
                  Appends audio to this meeting's timeline. You can reorder clips after
                  transcription completes.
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
            </div>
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
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#090A0F] p-6 font-sans text-slate-100">
      <AmbientBackgroundGlows />
      <div className="relative z-10 w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.03] p-8 backdrop-blur-xl">
        <JobProgress job={job} />
      </div>
    </div>
  );
}

/* ── Ambient Glows & Noise Backdrop ───────────────────────────────────────── */

function AmbientBackgroundGlows() {
  return (
    <>
      <div
        className="pointer-events-none absolute -left-32 -top-32 h-[500px] w-[500px] rounded-full bg-rose-600/15 blur-[120px]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-32 top-1/3 h-[500px] w-[500px] rounded-full bg-indigo-600/10 blur-[140px]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`,
        }}
        aria-hidden
      />
    </>
  );
}

/* ── Floating Control Toolbar ────────────────────────────────────────────── */

function WorkspaceToolbar({
  onRecord,
  onUpload,
  onWorkspaces,
}: {
  onRecord: () => void;
  onUpload: () => void;
  onWorkspaces: () => void;
}) {
  const [popupOpen, setPopupOpen] = useState(false);

  const handleRecord = useCallback(() => {
    setPopupOpen(false);
    onRecord();
  }, [onRecord]);

  const handleUpload = useCallback(() => {
    setPopupOpen(false);
    onUpload();
  }, [onUpload]);

  const handleWorkspaces = useCallback(() => {
    setPopupOpen(false);
    onWorkspaces();
  }, [onWorkspaces]);

  const subFabBtn =
    'grid size-12 place-items-center rounded-2xl border border-white/15 bg-slate-900/80 text-slate-200 shadow-xl backdrop-blur-xl outline-none transition-all duration-300 active:scale-90 hover:border-white/30 hover:bg-slate-800 hover:text-white';

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex shrink-0 flex-col items-center pb-6 pt-12">
      <div className="pointer-events-auto flex flex-col items-center gap-4">
        <div
          className={`flex items-center gap-3 transition-all duration-300 ease-out ${
            popupOpen
              ? 'translate-y-0 scale-100 opacity-100'
              : 'pointer-events-none translate-y-4 scale-75 opacity-0'
          }`}
        >
          <button
            type="button"
            onClick={handleWorkspaces}
            aria-label="Go to workspaces"
            title="View workspaces"
            className={subFabBtn}
          >
            <FolderOpen className="size-5" />
          </button>
          <button
            type="button"
            onClick={handleUpload}
            aria-label="Add a recording"
            title="Add recording to this meeting"
            className={subFabBtn}
          >
            <Upload className="size-5" />
          </button>
          <button
            type="button"
            onClick={handleRecord}
            aria-label="Start new recording"
            title="Start live recording"
            className={subFabBtn}
          >
            <Mic className="size-5 text-rose-400" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setPopupOpen((v) => !v)}
          aria-label={popupOpen ? 'Close actions' : 'Open actions'}
          aria-expanded={popupOpen}
          className="relative z-10 grid size-16 place-items-center rounded-2xl bg-gradient-to-b from-rose-500 to-rose-600 text-white shadow-[0_0_30px_rgba(244,63,94,0.4)] outline-none transition-all duration-300 active:scale-90 hover:scale-105"
        >
          <Plus
            className="size-7 transition-transform duration-300"
            strokeWidth={2.5}
            style={{
              transform: popupOpen ? 'rotate(45deg)' : 'rotate(0deg)',
            }}
          />
        </button>
      </div>
    </div>
  );
}
