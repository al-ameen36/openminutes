import { useMemo, useState } from 'react';
import { useRequireAuth } from '~/client/auth/session';
import { OmMark } from '~/client/components/ui/OmMark';
import { UserMenu } from '~/client/components/ui/UserMenu';
import { useDeleteJob, useJobs } from '~/client/hooks/useJob';
import { cn, formatDay, formatMs, titleFromFilename } from '~/client/lib/format';
import {
  AlertTriangle,
  Check,
  Clock,
  FileAudio,
  Loader2,
  Mic,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Link } from '@tanstack/react-router';
import type { JobSummary } from '~/shared/types';

export function WorkspacesPage() {
  const auth = useRequireAuth();
  const jobsQuery = useJobs();

  const stats = useMemo(() => {
    const jobs = jobsQuery.data ?? [];
    const totalMs = jobs.reduce((sum, j) => sum + (j.durationMs ?? 0), 0);
    return { count: jobs.length, totalMs };
  }, [jobsQuery.data]);

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-[#f7f8fa]">
      {/* Ambient background: soft brand-red glow + faint dot grid */}
      <div
        className="pointer-events-none absolute -right-24 -top-24 h-[420px] w-[420px] rounded-full bg-[#ED474A]/10 blur-[90px]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.035]"
        style={{
          backgroundImage: 'radial-gradient(#0f172a 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
        aria-hidden
      />

      <div className="relative mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden">
        {/* Header — fixed */}
        <header className="flex shrink-0 items-center justify-between px-6 pt-8">
          <div className="flex items-center gap-2.5">
            <OmMark />
            <span className="font-manrope text-[15px] font-extrabold tracking-tight text-slate-900">
              OpenMinutes
            </span>
          </div>
          <UserMenu
            email={auth.status === 'signed-in' ? auth.user.email : null}
            avatarUrl={auth.status === 'signed-in' ? auth.user.avatarUrl : null}
            signedIn={auth.status === 'signed-in'}
            light
          />
        </header>

        {/* Title + stats — fixed */}
        <div className="shrink-0 px-6 pt-10 pb-6">
          <h1 className="font-manrope text-[30px] font-extrabold leading-[1.1] tracking-tight text-slate-900">
            Your Workspaces
          </h1>
          <p className="mt-2 text-[15px] text-slate-500">
            All your meeting recordings and minutes in one place.
          </p>

          {!jobsQuery.isLoading && stats.count > 0 && (
            <div className="mt-4 flex items-center gap-2">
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

        {/* Content — scrollable */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
          {jobsQuery.isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-[88px] animate-pulse rounded-2xl border border-slate-200/60 bg-white/50"
                />
              ))}
            </div>
          ) : jobsQuery.data && jobsQuery.data.length > 0 ? (
            <div className="space-y-6">
              {groupJobsByDate(jobsQuery.data).map((group) => (
                <section key={group.label}>
                  <div className="mb-2.5 flex items-center gap-1.5 pl-1">
                    <span className="size-1.5 rounded-full bg-[#ED474A]" />
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      {group.label}
                    </p>
                    <span className="text-[11px] font-medium text-slate-300">
                      {group.jobs.length}
                    </span>
                  </div>
                  <ul className="space-y-2">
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
    </div>
  );
}

/* ── Stat chip ────────────────────────────────────────────────────────────── */

function StatChip({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-600 shadow-sm">
      <span className="text-[#ED474A]">{icon}</span>
      <span className="tabular-nums">{label}</span>
    </span>
  );
}

/* ── Empty state ──────────────────────────────────────────────────────────── */

function EmptyState() {
  return (
    <div className="flex flex-col items-center rounded-[22px] border-2 border-dashed border-slate-300 py-16 text-center">
      <div className="relative grid size-16 place-items-center">
        <span className="absolute inset-0 animate-pulse rounded-full bg-[#ED474A]/10" />
        <span className="relative grid size-14 place-items-center rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <Mic className="size-6 text-[#ED474A]" strokeWidth={1.75} />
        </span>
      </div>
      <div className="mt-4 flex items-end gap-[3px]" aria-hidden>
        {[6, 12, 8, 16, 7, 11, 5].map((h, i) => (
          <span
            key={i}
            className="w-[3px] rounded-full bg-slate-200"
            style={{ height: `${h}px` }}
          />
        ))}
      </div>
      <p className="mt-4 text-[15px] font-semibold text-slate-700">No workspaces yet</p>
      <p className="mt-1 text-[13px] text-slate-400">Record or upload a meeting to get started.</p>
      <Link
        to="/record"
        className="mt-5 rounded-full bg-[#ED474A] px-6 py-2.5 text-[13px] font-semibold text-white shadow-md transition-all hover:bg-[#D9383B] active:scale-95"
      >
        Start recording
      </Link>
    </div>
  );
}

/* ── Date grouping ───────────────────────────────────────────────────────── */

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

/* ── Status badge config ─────────────────────────────────────────────────── */

const STATUS_CONFIG = {
  completed: {
    icon: Check,
    bg: 'bg-emerald-50',
    text: 'text-emerald-600',
    ring: 'ring-emerald-100',
  },
  failed: {
    icon: AlertTriangle,
    bg: 'bg-red-50',
    text: 'text-red-500',
    ring: 'ring-red-100',
  },
  queued: {
    icon: Clock,
    bg: 'bg-amber-50',
    text: 'text-amber-600',
    ring: 'ring-amber-100',
  },
  transcribing: {
    icon: Loader2,
    bg: 'bg-amber-50',
    text: 'text-amber-600',
    ring: 'ring-amber-100',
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
    <div className="group relative overflow-hidden rounded-2xl border border-slate-200/60 bg-white transition-all hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_1px_2px_rgba(20,20,30,0.04),0_12px_32px_-8px_rgba(30,20,60,0.12)]">
      <div className="flex items-center gap-3 px-4 py-3.5">
        {/* Status badge */}
        <span
          className={cn(
            'grid size-11 shrink-0 place-items-center rounded-2xl ring-1',
            status.bg,
            status.text,
            status.ring,
          )}
        >
          <StatusIcon
            className={cn('size-[18px]', job.status === 'transcribing' && 'animate-spin')}
            strokeWidth={2}
            aria-hidden
          />
        </span>

        {/* Body */}
        <Link to="/workspace/$jobId" params={{ jobId: job.id }} className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-slate-900 transition-colors group-hover:text-[#ED474A]">
            {title}
          </p>
          <div className="mt-1 flex items-center gap-x-2 gap-y-0.5 text-[12px] text-slate-400">
            <span className="inline-flex items-center gap-1 truncate">
              <FileAudio className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{job.filename}</span>
              {job.parts > 1 && (
                <span className="shrink-0 rounded bg-slate-100 px-1 py-px text-[10px] font-medium text-slate-500">
                  +{job.parts - 1} file{job.parts === 2 ? '' : 's'}
                </span>
              )}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-x-2 text-[11px] text-slate-400">
            {job.durationMs != null && job.durationMs > 0 && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="size-3" aria-hidden />
                {formatMs(job.durationMs)}
              </span>
            )}
            <span>{formatDay(job.updatedAt)}</span>
          </div>
        </Link>

        {/* Delete button */}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            setConfirming(true);
          }}
          title="Delete workspace"
          className="grid size-8 shrink-0 place-items-center rounded-xl border border-transparent text-slate-300 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-400"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>

      {/* Delete confirmation overlay */}
      {confirming && (
        <div
          role="alertdialog"
          aria-label="Confirm delete"
          className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-slate-900/90 backdrop-blur-sm"
        >
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-500/20 text-red-400">
              {deleteJobMutation.isPending ? (
                <Loader2 className="size-5 animate-spin" aria-hidden />
              ) : (
                <Trash2 className="size-5" aria-hidden />
              )}
            </span>
            <span className="text-[13px] font-medium text-white">Delete this workspace?</span>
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
              className="grid size-9 place-items-center rounded-xl bg-white/10 text-slate-400 transition-colors hover:bg-white/20 hover:text-white disabled:opacity-40"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
