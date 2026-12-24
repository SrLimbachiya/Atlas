/** Top-Right Live Background Activity Chip (Parsing, Indexing, Embedding, Re-ingest & Downloads) */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { queryKeys, useActiveJobs, useClearFinishedJobs, useDismissJob } from '@/lib/api';
import type { ProcessJobRecord } from '@/lib/types';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useAuthStore } from '@/stores';

function inferStageBadge(job: ProcessJobRecord): string {
  const msg = (job.message || job.title || '').toLowerCase();
  if (job.jobType === 'model_download') return 'Downloading';
  if (job.jobType === 'reingest') return 'Re-embedding';
  if (job.jobType === 'optimize') return 'Optimizing';
  if (msg.includes('embed')) return 'Embedding';
  if (msg.includes('rerank') || msg.includes('re-arrang')) return 'Re-arranging';
  if (msg.includes('chunk')) return 'Chunking';
  if (msg.includes('pars') || msg.includes('scan') || msg.includes('ocr')) return 'Parsing';
  return 'Indexing';
}

function JobTypeIcon({ job }: { job: ProcessJobRecord }) {
  if (job.status === 'running') return <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />;
  if (job.status === 'failed') return <AlertCircle className="h-3.5 w-3.5 text-destructive shrink-0" />;
  if (job.jobType === 'model_download') return <Download className="h-3.5 w-3.5 text-emerald-500 shrink-0" />;
  if (job.jobType === 'reingest') return <RefreshCw className="h-3.5 w-3.5 text-emerald-500 shrink-0" />;
  if (job.jobType === 'optimize') return <Cpu className="h-3.5 w-3.5 text-emerald-500 shrink-0" />;
  return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />;
}

export function BackgroundJobsChip() {
  const token = useAuthStore((s) => s.token);
  const qc = useQueryClient();
  const { data } = useActiveJobs(Boolean(token));
  const clearFinished = useClearFinishedJobs();
  const dismissJob = useDismissJob();
  const [open, setOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number }>({ top: 56, right: 16 });
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const prevStatusRef = useRef<Map<string, string>>(new Map());
  const initializedRef = useRef(false);

  const jobs = data?.jobs || [];
  const runningJobs = jobs.filter((j) => j.status === 'running');
  const finishedCount = jobs.length - runningJobs.length;
  const runningCount = runningJobs.length;
  const primaryJob = runningJobs[0];

  const handleClearFinished = async () => {
    try {
      const res = await clearFinished.mutateAsync();
      if (runningCount === 0) setOpen(false);
      if (res.cleared > 0) {
        toast.success(`Cleared ${res.cleared} finished ${res.cleared === 1 ? 'activity' : 'activities'}`);
      }
    } catch (err) {
      toast.error('Failed to clear activities', {
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleDismissOne = async (jobId: string) => {
    try {
      await dismissJob.mutateAsync(jobId);
      if (jobs.length <= 1 && runningCount === 0) setOpen(false);
    } catch (err) {
      toast.error('Failed to dismiss activity', {
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  // Detect live job completion / failure transitions across any page and auto-refresh lists
  useEffect(() => {
    if (!data?.jobs) return;
    if (!initializedRef.current) {
      const m = new Map<string, string>();
      data.jobs.forEach((j) => m.set(j.id, j.status));
      prevStatusRef.current = m;
      initializedRef.current = true;
      return;
    }

    let anyFinished = false;
    for (const j of data.jobs) {
      const prev = prevStatusRef.current.get(j.id);
      if (prev === 'running' && j.status === 'completed') {
        anyFinished = true;
        toast.success(j.title, { description: j.message || 'Completed' });
      } else if (prev === 'running' && j.status === 'failed') {
        anyFinished = true;
        toast.error(`Failed: ${j.title}`, { description: j.error || j.message || 'Job failed' });
      }
      prevStatusRef.current.set(j.id, j.status);
    }

    if (anyFinished) {
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
      qc.invalidateQueries({ queryKey: queryKeys.adminLocalModels });
    }
  }, [data, qc]);

  // Anchor portal popover cleanly below the chip button (never trapped by header backdrop-blur stacking context)
  useLayoutEffect(() => {
    if (!open) return;
    const updatePos = () => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPopoverPos({
        top: Math.round(rect.bottom + 8),
        right: Math.max(12, Math.round(window.innerWidth - rect.right)),
      });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open]);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!token) return null;

  const avgProgress =
    runningCount > 0
      ? Math.round(runningJobs.reduce((sum, j) => sum + (j.progress || 0), 0) / runningCount)
      : 0;

  const latestRecent = jobs[0];
  const hasRecentFailure = runningCount === 0 && latestRecent?.status === 'failed';

  return (
    <div ref={containerRef} className="relative">
      {runningCount > 0 && primaryJob ? (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={cn(
            'group flex h-8 items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-primary shadow-sm backdrop-blur-md transition-all',
            'hover:bg-primary/15 hover:border-primary/60 active:scale-[0.98]'
          )}
          title={primaryJob.message || primaryJob.title}
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
          <span className="max-w-[110px] sm:max-w-[150px] truncate">
            {runningCount > 1 ? `${runningCount} tasks` : inferStageBadge(primaryJob)}
          </span>
          <span className="font-mono text-[11px] opacity-90">{avgProgress}%</span>
          <span className="hidden sm:block h-1.5 w-10 overflow-hidden rounded-full bg-primary/20">
            <span
              className="block h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${Math.max(8, avgProgress)}%` }}
            />
          </span>
        </button>
      ) : jobs.length > 0 ? (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={cn(
            'flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-all hover:bg-muted/70',
            hasRecentFailure
              ? 'border-destructive/35 bg-destructive/5 text-destructive'
              : 'border-border/70 bg-card/80 text-muted-foreground hover:text-foreground'
          )}
          title="Background indexing & processing activity"
        >
          {hasRecentFailure ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Activity className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          )}
          <span className="hidden sm:inline text-[11px]">Activity</span>
        </button>
      ) : null}

      {/* Floating Activity Popover (rendered in document.body portal above all stacking contexts) */}
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: popoverPos.top, right: popoverPos.right }}
            className="fixed z-[100] w-[340px] sm:w-[390px] max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl border border-border/80 bg-popover/95 text-popover-foreground shadow-2xl backdrop-blur-xl atlas-fade-up"
          >
          <div className="flex items-center justify-between border-b border-border/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" />
              <span className="text-xs font-semibold">Background Processing</span>
              {runningCount > 0 && (
                <Badge className="h-4 px-1.5 text-[10px] font-mono">{runningCount} running</Badge>
              )}
            </div>
            <div className="flex items-center gap-1">
              {finishedCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearFinished}
                  disabled={clearFinished.isPending}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                  title="Clear all completed and failed activities"
                >
                  {clearFinished.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Trash2 className="h-3 w-3" />
                  )}
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close activity panel"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-[380px] overflow-y-auto divide-y divide-border/60">
            {jobs.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                No recent background indexing, embedding, or download jobs.
              </div>
            ) : (
              jobs.map((job) => (
                <div key={job.id} className="group p-3 space-y-1.5 hover:bg-muted/30 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <div className="mt-0.5">
                        <JobTypeIcon job={job} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium leading-snug truncate">{job.title}</div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-medium">
                            {inferStageBadge(job)}
                          </Badge>
                          {job.spaceId && job.spaceId !== 'all' && (
                            <span className="text-[10px] font-mono text-muted-foreground">{job.spaceId}</span>
                          )}
                          <span className="text-[10px] text-muted-foreground">
                            · {formatRelativeTime(job.updatedAt || job.createdAt)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={cn(
                          'font-mono text-[11px]',
                          job.status === 'running'
                            ? 'text-primary font-semibold'
                            : job.status === 'failed'
                              ? 'text-destructive'
                              : 'text-emerald-600 dark:text-emerald-400'
                        )}
                      >
                        {job.status === 'running'
                          ? `${Math.round(job.progress)}%`
                          : job.status === 'completed'
                            ? 'Done'
                            : 'Failed'}
                      </span>
                      {job.status !== 'running' && (
                        <button
                          type="button"
                          onClick={() => handleDismissOne(job.id)}
                          disabled={dismissJob.isPending}
                          className="rounded p-0.5 text-muted-foreground/60 opacity-70 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100"
                          aria-label="Dismiss activity"
                          title="Dismiss"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {job.status === 'running' && (
                    <Progress value={Math.max(4, job.progress)} className="h-1.5" />
                  )}

                  {(job.message || job.error) && (
                    <p
                      className={cn(
                        'text-[11px] leading-relaxed pl-5 break-words',
                        job.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'
                      )}
                    >
                      {job.status === 'failed' ? job.error || job.message : job.message}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>,
          document.body
        )}
    </div>
  );
}
