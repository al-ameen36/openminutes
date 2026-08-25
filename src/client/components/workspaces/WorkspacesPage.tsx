import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useRequireAuth } from '~/client/auth/session';
import { OmMark } from '~/client/components/ui/OmMark';
import { UserMenu } from '~/client/components/ui/UserMenu';
import { useDeleteJob, useJobs } from '~/client/hooks/useJob';
import { cn, formatDay, formatMs, titleFromFilename } from '~/client/lib/format';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Clock,
  FileAudio,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Link } from '@tanstack/react-router';
import type { JobSummary } from '~/shared/types';

export function WorkspacesPage() {
  const auth = useRequireAuth();
  const navigate = useNavigate();
  const jobsQuery = useJobs();

  const stats = useMemo(() => {
    const jobs = jobsQuery.data ?? [];
    const totalMs = jobs.reduce((sum, j) => sum + (j.durationMs ?? 0), 0);
    return { count: jobs.length, totalMs };
  }, [jobsQuery.data]);

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-[#090A0F] font-sans text-slate-100 selection:bg-rose-500/30 selection:text-rose-200">
      {/* Dynamic Ambient Background Glows */}
      <div
        className="pointer-events-none absolute -left-32 -top-32 h-[500px] w-[500px] rounded-full bg-rose-600/15 blur-[120px]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-32 top-1/3 h-[500px] w-[500px] rounded-full bg-indigo-600/10 blur-[140px]"
        aria-hidden
      />

      {/* Noise Texture Overlay */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`,
        }}
        aria-hidden
      />

      <div className="relative mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden px-4 sm:px-6">
        {/* Navigation Header */}
        <header className="flex shrink-0 items-center justify-between pt-8 pb-4">
          <div className="flex items-center gap-3">
            <div className="relative grid size-9 place-items-center rounded-xl bg-gradient-to-b from-white/10 to-white/5 p-px shadow-inner backdrop-blur-md">
              <OmMark className="size-5 text-white" />
            </div>
            <span className="font-manrope text-[15px] font-extrabold tracking-tight text-white">
              OpenMinutes
            </span>
          </div>
          <UserMenu
            email={auth.status === 'signed-in' ? auth.user.email : null}
            avatarUrl={auth.status === 'signed-in' ? auth.user.avatarUrl : null}
            signedIn={auth.status === 'signed-in'}
          />
        </header>

        {/* Hero Section */}
        <div className="shrink-0 pt-6 pb-6">
          <h1 className="font-manrope text-[32px] font-black leading-tight tracking-tight text-white">
            Workspaces
          </h1>
          <p className="mt-1 text-[14px] font-medium text-slate-400">
            Your intelligent audio archive.
          </p>

          {!jobsQuery.isLoading && stats.count > 0 && (
            <div className="mt-5 flex items-center gap-2">
              <StatChip
                icon={<Mic className="size-3.5" />}
                label={`${stats.count} workspace${stats.count === 1 ? '' : 's'}`}
              />
              {stats.totalMs > 0 && (
                <StatChip
                  icon={<Sparkles className="size-3.5" />}
                  label={`${formatMs(stats.totalMs)} transcribed`}
                />
              )}
            </div>
          )}
        </div>

        {/* Workspace Feed */}
        <div className="min-h-0 flex-1 overflow-y-auto pb-24 pt-2 scrollbar-none">
          {jobsQuery.isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-[96px] animate-pulse rounded-2xl border border-white/5 bg-white/[0.02]"
                />
              ))}
            </div>
          ) : jobsQuery.data && jobsQuery.data.length > 0 ? (
            <div className="space-y-7">
              {groupJobsByDate(jobsQuery.data).map((group) => (
                <section key={group.label}>
                  <div className="mb-3 flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <span className="size-1.5 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
                      <p className="font-manrope text-[11px] font-bold uppercase tracking-widest text-slate-400">
                        {group.label}
                      </p>
                    </div>
                    <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-bold text-slate-500 border border-white/5">
                      {group.jobs.length}
                    </span>
                  </div>
                  <ul className="space-y-2.5">
                    {group.jobs.map((job) => (
                      <li key={job.id}>
                        <WorkspaceCard job={job} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : (
            <EmptyState />
          )}
        </div>
      </div>

      {/* ── FLOATING TOOLBAR ────────────────────────────────────────── */}
      <WorkspaceToolbar
        onRecord={() => navigate({ to: '/record' })}
        onUpload={() => navigate({ to: '/record', search: { tab: 'upload' } })}
      />
    </div>
  );
}

/* ── Floating Control Toolbar ────────────────────────────────────────────── */

function WorkspaceToolbar({ onRecord, onUpload }: { onRecord: () => void; onUpload: () => void }) {
  const [popupOpen, setPopupOpen] = useState(false);

  const handleRecord = useCallback(() => {
    setPopupOpen(false);
    onRecord();
  }, [onRecord]);

  const handleUpload = useCallback(() => {
    setPopupOpen(false);
    onUpload();
  }, [onUpload]);

  const subFabBtn =
    'grid size-12 place-items-center rounded-2xl border border-white/15 bg-slate-900/80 text-slate-200 shadow-xl backdrop-blur-xl outline-none transition-all duration-300 active:scale-90 hover:border-white/30 hover:bg-slate-800 hover:text-white';

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex shrink-0 flex-col items-center pb-6 pt-12">
      <div className="pointer-events-auto flex flex-col items-center gap-4">
        {/* Popout menu items */}
        <div
          className={`flex items-center gap-3 transition-all duration-300 ease-out ${
            popupOpen
              ? 'translate-y-0 scale-100 opacity-100'
              : 'pointer-events-none translate-y-4 scale-75 opacity-0'
          }`}
        >
          <button
            type="button"
            onClick={handleUpload}
            aria-label="Upload a recording"
            title="Upload audio file"
            className={subFabBtn}
          >
            <Upload className="size-5" />
          </button>
          <button
            type="button"
            onClick={handleRecord}
            aria-label="Start recording"
            title="Start live recording"
            className={subFabBtn}
          >
            <Mic className="size-5 text-rose-400" />
          </button>
        </div>

        {/* Central Toggle Action */}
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

/* ── Glass Pill ───────────────────────────────────────────────────────────── */

function StatChip({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 backdrop-blur-md text-[12px] font-semibold text-slate-300 shadow-sm">
      <span className="text-rose-400">{icon}</span>
      <span className="tabular-nums">{label}</span>
    </span>
  );
}

/* ── Empty State ──────────────────────────────────────────────────────────── */

function EmptyState() {
  return (
    <div className="relative overflow-hidden flex flex-col items-center rounded-3xl border border-white/10 bg-white/[0.02] p-8 text-center backdrop-blur-xl">
      <div className="absolute inset-0 bg-gradient-to-b from-rose-500/5 to-transparent pointer-events-none" />
      <div className="relative grid size-16 place-items-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-rose-500/10 duration-1000" />
        <span className="relative grid size-14 place-items-center rounded-2xl border border-white/10 bg-white/[0.05] text-rose-400 shadow-2xl backdrop-blur-md">
          <Mic className="size-6" strokeWidth={1.75} />
        </span>
      </div>
      <p className="mt-5 font-manrope text-[16px] font-bold text-white">No workspaces created</p>
      <p className="mt-1 max-w-[240px] text-[13px] font-medium leading-relaxed text-slate-400">
        Capture your first live session or upload audio to generate minutes.
      </p>
      <Link
        to="/record"
        className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-6 py-2.5 text-[13px] font-bold text-slate-950 shadow-lg shadow-white/10 transition-all hover:bg-slate-200 active:scale-95"
      >
        <span>Start Recording</span>
        <ArrowUpRight className="size-4" />
      </Link>
    </div>
  );
}

/* ── Date Grouping ───────────────────────────────────────────────────────── */

function groupJobsByDate(jobs: JobSummary[]): { label: string; jobs: JobSummary[] }[] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const weekAgo = new Date(today);
  weekAgo.setDate(weekAgo.getDate() - 7);

  const groups: { label: string; jobs: JobSummary[] }[] = [
    { label: 'Today', jobs: [] },
    { label: 'Yesterday', jobs: [] },
    { label: 'This week', jobs: [] },
    { label: 'Earlier', jobs: [] },
  ];

  for (const job of jobs) {
    const d = new Date(job.updatedAt);
    if (d >= today) groups[0].jobs.push(job);
    else if (d >= yesterday) groups[1].jobs.push(job);
    else if (d >= weekAgo) groups[2].jobs.push(job);
    else groups[3].jobs.push(job);
  }

  return groups.filter((g) => g.jobs.length > 0);
}

/* ── Status Config ────────────────────────────────────────────────────────── */

const STATUS_CONFIG = {
  completed: {
    icon: Check,
    bg: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
  },
  failed: {
    icon: AlertCircle,
    bg: 'bg-rose-500/10 border-rose-500/20 text-rose-400',
  },
  queued: {
    icon: Clock,
    bg: 'bg-amber-500/10 border-amber-500/20 text-amber-400',
  },
  transcribing: {
    icon: Loader2,
    bg: 'bg-indigo-500/10 border-indigo-500/20 text-indigo-400',
  },
} as const;

/* ── Workspace Card ──────────────────────────────────────────────────────── */

function WorkspaceCard({ job }: { job: JobSummary }) {
  const [confirming, setConfirming] = useState(false);
  const deleteJobMutation = useDeleteJob();
  const title = job.title ?? titleFromFilename(job.filename);

  const status = STATUS_CONFIG[job.status as keyof typeof STATUS_CONFIG] ?? STATUS_CONFIG.queued;
  const StatusIcon = status.icon;

  const handleConfirm = () => {
    deleteJobMutation.mutate(job.id, {
      onSuccess: () => setConfirming(false),
    });
  };

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03] transition-all duration-300 hover:border-white/20 hover:bg-white/[0.06] hover:shadow-[0_8px_32px_rgba(0,0,0,0.4)]">
      <div className="flex items-center gap-3.5 p-4">
        {/* Status Indicator */}
        <div
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-xl border backdrop-blur-md transition-transform duration-300 group-hover:scale-105',
            status.bg,
          )}
        >
          <StatusIcon
            className={cn('size-4', job.status === 'transcribing' && 'animate-spin')}
            strokeWidth={2.2}
            aria-hidden
          />
        </div>

        {/* Content Link */}
        <Link to="/workspace/$jobId" params={{ jobId: job.id }} className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate font-manrope text-[15px] font-bold text-white transition-colors group-hover:text-rose-400">
              {title}
            </p>
            <ArrowUpRight className="size-4 shrink-0 text-slate-600 opacity-0 transition-all duration-300 group-hover:opacity-100 group-hover:text-white" />
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-medium text-slate-400">
            <span className="inline-flex items-center gap-1.5 truncate max-w-[180px]">
              <FileAudio className="size-3 shrink-0 text-slate-500" aria-hidden />
              <span className="truncate">{job.filename}</span>
            </span>
            {job.parts > 1 && (
              <span className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.2 text-[10px] font-semibold text-slate-300">
                +{job.parts - 1} files
              </span>
            )}
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              {job.durationMs != null && job.durationMs > 0 && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="size-3 text-slate-500" aria-hidden />
                  {formatMs(job.durationMs)}
                </span>
              )}
              <span>•</span>
              <span>{formatDay(job.updatedAt)}</span>
            </div>
          </div>
        </Link>

        {/* Delete Trigger */}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            setConfirming(true);
          }}
          title="Delete workspace"
          className="grid size-8 shrink-0 place-items-center rounded-lg border border-transparent text-slate-500 transition-all hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>

      {/* Glass Dialog Delete Overlay */}
      {confirming && (
        <div
          role="alertdialog"
          aria-label="Confirm delete"
          className="absolute inset-0 z-10 flex items-center justify-between bg-slate-950/90 px-4 py-3 backdrop-blur-md animate-in fade-in duration-200"
        >
          <div className="flex items-center gap-2.5">
            <div className="grid size-8 place-items-center rounded-lg bg-rose-500/20 text-rose-400">
              {deleteJobMutation.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
            </div>
            <span className="text-[13px] font-bold text-white">Delete workspace?</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleConfirm}
              disabled={deleteJobMutation.isPending}
              className="grid size-8 place-items-center rounded-lg bg-rose-600 text-white shadow-lg transition-transform hover:bg-rose-500 active:scale-95 disabled:opacity-50"
            >
              <Check className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={deleteJobMutation.isPending}
              className="grid size-8 place-items-center rounded-lg border border-white/10 bg-white/5 text-slate-400 transition-transform hover:bg-white/10 hover:text-white active:scale-95 disabled:opacity-50"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
