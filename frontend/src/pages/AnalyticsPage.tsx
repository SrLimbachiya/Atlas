/** Admin Command Center — 4-Pillar RAG Observability: Latency (p95), Unit Cost, Retrieval Gaps, Guardrails & Infra */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  DollarSign,
  FolderLock,
  Gauge,
  HardDrive,
  Info,
  Loader2,
  LogOut,
  Play,
  RefreshCw,
  SearchX,
  Server,
  ShieldAlert,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Upload,
} from 'lucide-react';
import { BackgroundJobsChip } from '@/components/BackgroundJobsChip';
import { DocsGuideButton } from '@/components/DocsGuideButton';
import { PwaInstallButton } from '@/components/PwaInstallControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useAdminOverview,
  useClearFinishedJobs,
  useOptimizeSystem,
  useRevokeSession,
  useStartReingestJob,
} from '@/lib/api';
import type { AnalyticsWindow } from '@/lib/types';
import { cn, formatFileSize, formatNumber, formatRelativeTime } from '@/lib/utils';

const WINDOW_OPTIONS: Array<{ value: AnalyticsWindow; label: string }> = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: 'all', label: 'All' },
];

const STAGE_LABELS: Record<string, { label: string; color: string }> = {
  embedding: { label: 'Embedding', color: 'bg-sky-500' },
  retrieval: { label: 'KG / Query Rewrite', color: 'bg-indigo-500' },
  reranker: { label: 'Reranker', color: 'bg-violet-500' },
  chat: { label: 'Chat Generation', color: 'bg-primary' },
  vision: { label: 'Vision (VLM)', color: 'bg-amber-500' },
};

function formatUptime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  return `${Math.floor(sec / 86400)}d ${Math.floor((sec % 86400) / 3600)}h`;
}

function formatUsd(val: number): string {
  if (!val) return '$0.00';
  if (val < 0.01) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(3)}`;
}

export function AnalyticsPage() {
  const navigate = useNavigate();
  const [timeWindow, setTimeWindow] = useState<AnalyticsWindow>('7d');
  const { data: overview, isLoading, isFetching, refetch } = useAdminOverview(true, timeWindow);
  const startReingest = useStartReingestJob();
  const optimizeSystem = useOptimizeSystem();
  const clearFinishedJobs = useClearFinishedJobs();
  const revokeSession = useRevokeSession();

  const [reingestSpace, setReingestSpace] = useState('all');

  const handleReingest = async () => {
    try {
      await startReingest.mutateAsync({ spaceId: reingestSpace, clearCache: true });
      toast.success(`Started re-ingestion job for '${reingestSpace}'`);
    } catch (err) {
      toast.error('Failed to start re-ingestion', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleOptimize = async () => {
    try {
      const job = await optimizeSystem.mutateAsync();
      toast.success('System optimized', { description: job.message });
    } catch (err) {
      toast.error('Optimization failed', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleRevoke = async (sid: string, username: string) => {
    if (!window.confirm(`Force sign-out session for @${username}?`)) return;
    try {
      await revokeSession.mutateAsync(sid);
      toast.success(`Revoked session for @${username}`);
    } catch (err) {
      toast.error('Failed to revoke session', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const server = overview?.server;
  const storage = overview?.storage;
  const sessions = overview?.activeSessions || [];
  const jobs = overview?.jobs || [];
  const usageByModel = overview?.usageByModel || [];
  const usageByUser = overview?.usageByUser || [];
  const obs = overview?.observability;
  const ret = overview?.retrievalHealth;
  const insights = overview?.insights || [];
  const feedback = overview?.feedbackSummary;
  const runningJobs = jobs.filter((j) => j.status === 'running');

  const dailySeries = obs?.dailySeries || [];
  const maxDailyCalls = Math.max(...dailySeries.map((d) => d.calls), 1);
  const stageBreakdown = obs?.stageBreakdown || [];
  const maxStageMs = Math.max(...stageBreakdown.map((s) => s.p95Ms || s.avgMs), 1);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 sm:px-6 bg-background/80 backdrop-blur-md">
        <div className="min-w-0">
          <h1 className="text-base font-semibold tracking-tight truncate">Command Center</h1>
          <p className="text-xs text-muted-foreground hidden sm:block">
            Latency percentiles, unit economics, retrieval gaps, safety guardrails & infrastructure
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Time Window Selector */}
          <div className="flex items-center rounded-xl border border-border/70 bg-muted/50 p-0.5">
            {WINDOW_OPTIONS.map((w) => (
              <button
                key={w.value}
                type="button"
                onClick={() => setTimeWindow(w.value)}
                className={cn(
                  'rounded-lg px-2 sm:px-2.5 py-1 text-[11px] font-medium transition-all',
                  timeWindow === w.value
                    ? 'bg-card text-primary shadow-sm ring-1 ring-border/60'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {w.label}
              </button>
            ))}
          </div>

          {runningJobs.length > 0 && (
            <Badge variant="default" className="hidden md:inline-flex gap-1.5 text-xs">
              <Loader2 className="h-3 w-3 animate-spin" />
              {runningJobs.length} running
            </Badge>
          )}

          <BackgroundJobsChip />
          <Button variant="outline" size="sm" className="h-8 rounded-xl px-2.5" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={cn('h-3.5 w-3.5 sm:mr-1.5', isFetching && 'animate-spin')} />
            <span className="hidden sm:inline text-xs">Refresh</span>
          </Button>
          <DocsGuideButton />
          <PwaInstallButton />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-5">
        <div className="mx-auto max-w-6xl space-y-5">
          {/* 1. Actionable Insights Strip */}
          {insights.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {insights.map((ins, idx) => {
                const isWarn = ins.severity === 'warning' || ins.severity === 'critical';
                const isHealthy = ins.severity === 'healthy';
                return (
                  <div
                    key={idx}
                    className={cn(
                      'flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs',
                      isWarn
                        ? 'border-amber-500/30 bg-amber-500/[0.06]'
                        : isHealthy
                          ? 'border-emerald-500/25 bg-emerald-500/[0.05]'
                          : 'border-primary/25 bg-primary/[0.05]'
                    )}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {isWarn ? (
                        <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                      ) : isHealthy ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground leading-snug">{ins.title}</p>
                        <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                          {ins.description}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 shrink-0 rounded-lg text-[11px] px-2.5 bg-card/80"
                      onClick={() => navigate(ins.actionRoute)}
                    >
                      {ins.actionLabel}
                      <ArrowRight className="ml-1 h-3 w-3" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}

          {/* 2. Executive 4-Pillar KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {/* Latency p95 */}
            <Card className="shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
                <CardTitle className="text-[11px] font-medium text-muted-foreground">Tail Latency (p95)</CardTitle>
                <Gauge className="h-3.5 w-3.5 text-primary" />
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <Skeleton className="h-6 w-20" />
                ) : (
                  <>
                    <div className="text-xl font-bold tabular-nums">
                      {obs?.latency.p95Ms ? `${formatNumber(obs.latency.p95Ms)}ms` : '—'}
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      p50 {obs?.latency.p50Ms ?? 0}ms · Err {obs?.errorRate ?? 0}%
                    </p>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Unit Cost & Context Inflation */}
            <Card className="shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
                <CardTitle className="text-[11px] font-medium text-muted-foreground">Est. Spend ({timeWindow})</CardTitle>
                <DollarSign className="h-3.5 w-3.5 text-emerald-500" />
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <Skeleton className="h-6 w-20" />
                ) : (
                  <>
                    <div className="text-xl font-bold tabular-nums">
                      {formatUsd(obs?.cost.estimatedTotalUsd ?? 0)}
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      {formatUsd(obs?.cost.costPerQueryUsd ?? 0)}/q · In:Out {obs?.cost.contextInflationRatio ?? 0}x
                    </p>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Retrieval Quality & Citation Rate */}
            <Card className="shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
                <CardTitle className="text-[11px] font-medium text-muted-foreground">Citation Coverage</CardTitle>
                <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <Skeleton className="h-6 w-20" />
                ) : (
                  <>
                    <div className="text-xl font-bold tabular-nums">
                      {ret && ret.totalQueries > 0 ? `${ret.citationCoverageRate}%` : '—'}
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      Miss {ret?.missRate ?? 0}% · {ret?.avgSourcesPerQuery ?? 0} src/q
                    </p>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Safety & Satisfaction */}
            <Card className="shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
                <CardTitle className="text-[11px] font-medium text-muted-foreground">Safety & Quality</CardTitle>
                <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <Skeleton className="h-6 w-20" />
                ) : (
                  <>
                    <div className="text-xl font-bold tabular-nums">
                      {feedback && feedback.total > 0 ? `${feedback.satisfactionRate}%` : '100%'}
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      {ret?.guardrailBlocks ?? 0} blocked · {ret?.accessDenials ?? 0} denied
                    </p>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Corpus & Embedding Cache Hit Rate */}
            <Card className="shadow-sm col-span-2 lg:col-span-1">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
                <CardTitle className="text-[11px] font-medium text-muted-foreground">Corpus & Cache</CardTitle>
                <Database className="h-3.5 w-3.5 text-sky-500" />
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <Skeleton className="h-6 w-20" />
                ) : (
                  <>
                    <div className="text-xl font-bold tabular-nums">
                      {formatNumber(storage?.totalDocuments ?? 0)} <span className="text-xs font-normal text-muted-foreground">files</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      {formatNumber(storage?.totalChunks ?? 0)} chunks · Cache {storage?.embeddingCacheHitRate ?? 0}% hit
                    </p>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {/* 3. Activity Trend & RAG Pipeline Stage Latency */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Daily Query & Error Trend */}
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm flex items-center gap-2">
                      <BarChart3 className="h-4 w-4 text-primary" />
                      Daily Pipeline Activity
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {formatNumber(obs?.totalEvents ?? 0)} calls · {formatNumber(overview?.usageTotals?.totalTokens ?? 0)} tokens in window
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    p99: {obs?.latency.p99Ms ?? 0}ms
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                {dailySeries.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-12 text-center">No activity recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-end gap-1.5 h-36 pt-4">
                      {dailySeries.map((day) => {
                        const heightPct = day.calls > 0 ? Math.max((day.calls / maxDailyCalls) * 100, 8) : 3;
                        const label = day.date.slice(5); // MM-DD
                        return (
                          <div
                            key={day.date}
                            className="group relative flex-1 flex flex-col items-center justify-end h-full"
                            title={`${day.date}: ${day.calls} calls, ${day.errors} errors, avg ${day.avgLatencyMs}ms, ${formatUsd(day.costUsd)}`}
                          >
                            <span className="text-[10px] font-mono text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity mb-1">
                              {day.calls}
                            </span>
                            <div
                              className={cn(
                                'w-full max-w-[34px] rounded-t-md transition-all',
                                day.calls === 0
                                  ? 'bg-muted/70'
                                  : day.errors > 0
                                    ? 'bg-amber-500/80 group-hover:bg-amber-500'
                                    : 'bg-primary/80 group-hover:bg-primary'
                              )}
                              style={{ height: `${heightPct}%` }}
                            />
                            <span className="mt-1.5 text-[10px] font-mono text-muted-foreground">
                              {label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-2 border-t">
                      <span>Prompt tokens: <strong>{formatNumber(obs?.cost.promptTokens ?? 0)}</strong></span>
                      <span>Completion tokens: <strong>{formatNumber(obs?.cost.completionTokens ?? 0)}</strong></span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Pipeline Stage Latency Breakdown & Mode Mix */}
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Activity className="h-4 w-4 text-primary" />
                  Pipeline Stage Latency & Mode Mix
                </CardTitle>
                <CardDescription className="text-xs">
                  Spot bottlenecks across Embedding, Reranking, KG Retrieval & Generation
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {stageBreakdown.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">
                    Run queries in Chat or Rerank Inspector to populate per-stage latency spans.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {stageBreakdown.map((st) => {
                      const meta = STAGE_LABELS[st.stage] || { label: st.stage, color: 'bg-primary' };
                      const widthPct = Math.max((st.avgMs / maxStageMs) * 100, 6);
                      return (
                        <div key={st.stage} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium flex items-center gap-1.5">
                              <span className={cn('h-2 w-2 rounded-full', meta.color)} />
                              {meta.label}
                              <span className="text-[10px] text-muted-foreground">({st.calls})</span>
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              avg <strong className="text-foreground">{st.avgMs}ms</strong> · p95 {st.p95Ms}ms
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                            <div className={cn('h-full rounded-full transition-all', meta.color)} style={{ width: `${widthPct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Retrieval Mode Share */}
                <div className="pt-3 border-t space-y-1.5">
                  <div className="text-[11px] font-medium text-muted-foreground">Retrieval Mode Usage ({ret?.totalQueries ?? 0} queries)</div>
                  {!ret || ret.modeBreakdown.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No queries recorded in this window yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {ret.modeBreakdown.map((m) => (
                        <Badge key={m.mode} variant="secondary" className="font-mono text-[11px] gap-1">
                          <span className="uppercase">{m.mode}</span>
                          <span className="text-muted-foreground">{m.sharePercent}% ({m.count})</span>
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* 4. Knowledge Gaps Queue & Answer Quality Feedback */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Knowledge Gaps Queue (Unanswered / Fallback Queries) */}
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm flex items-center gap-2">
                      <SearchX className="h-4 w-4 text-amber-500" />
                      Knowledge Gaps Queue
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Queries that returned zero chunks or triggered Strict Grounding fallback
                    </CardDescription>
                  </div>
                  <Button variant="outline" size="sm" className="h-7 text-[11px] rounded-lg" onClick={() => navigate('/documents')}>
                    <Upload className="mr-1 h-3 w-3" />
                    Add Docs
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {!ret || ret.knowledgeGaps.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <CheckCircle2 className="h-6 w-6 text-emerald-500 mb-1.5" />
                    <p className="text-xs font-medium">No unanswered knowledge gaps</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Queries with zero results or low-confidence fallbacks will surface here automatically.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {ret.knowledgeGaps.map((gap) => (
                      <div key={gap.id} className="rounded-xl border bg-muted/25 p-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-600 dark:text-amber-400">
                              {gap.reason}
                            </Badge>
                            <Badge variant="secondary" className="font-mono text-[10px]">
                              {gap.spaceId}
                            </Badge>
                            <span className="font-mono text-[10px] text-muted-foreground">@{gap.username}</span>
                          </div>
                          <span className="text-[10px] text-muted-foreground shrink-0">{formatRelativeTime(gap.createdAt)}</span>
                        </div>
                        <p className="font-medium text-foreground leading-snug">&ldquo;{gap.query}&rdquo;</p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Answer Quality & User Feedback Loop */}
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm flex items-center gap-2">
                      <ThumbsUp className="h-4 w-4 text-primary" />
                      Answer Quality & Feedback
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Live user ratings & structured issue tags from Chat
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs">
                    <Badge variant="outline" className="gap-1 font-mono text-emerald-600 dark:text-emerald-400">
                      <ThumbsUp className="h-3 w-3" /> {feedback?.thumbsUp ?? 0}
                    </Badge>
                    <Badge variant="outline" className="gap-1 font-mono text-destructive">
                      <ThumbsDown className="h-3 w-3" /> {feedback?.thumbsDown ?? 0}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {feedback && feedback.reasons.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-muted-foreground text-[11px]">Top issues:</span>
                    {feedback.reasons.map((r) => (
                      <Badge key={r.reason} variant="outline" className="text-[10px] font-normal">
                        {r.reason.replace('_', ' ')} ({r.count})
                      </Badge>
                    ))}
                  </div>
                )}

                {!feedback || feedback.recent.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-8 text-center">
                    No user ratings recorded yet. Users can rate answers directly in Chat with 👍 / 👎.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {feedback.recent.map((fb) => (
                      <div key={fb.id} className="rounded-xl border p-2.5 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <Badge
                              variant={fb.rating === 'up' ? 'secondary' : 'destructive'}
                              className="text-[10px] gap-1"
                            >
                              {fb.rating === 'up' ? <ThumbsUp className="h-2.5 w-2.5" /> : <ThumbsDown className="h-2.5 w-2.5" />}
                              {fb.rating === 'up' ? 'Helpful' : fb.reason || 'Issue'}
                            </Badge>
                            <span className="font-mono text-muted-foreground">@{fb.username}</span>
                            {fb.model && <span className="font-mono text-[10px] text-muted-foreground">· {fb.model}</span>}
                          </div>
                          <span className="text-[10px] text-muted-foreground">{formatRelativeTime(fb.createdAt)}</span>
                        </div>
                        {fb.query && <p className="font-medium truncate">Q: {fb.query}</p>}
                        {fb.comment && <p className="text-muted-foreground italic">&ldquo;{fb.comment}&rdquo;</p>}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* 5. Financial & Token Attribution (By Model & By User) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Model Usage & Cost Attribution</CardTitle>
                <CardDescription className="text-xs">Calls, tokens, avg latency & estimated USD spend per model</CardDescription>
              </CardHeader>
              <CardContent>
                {usageByModel.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">No model events in this window.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b text-muted-foreground text-left">
                          <th className="pb-2 font-medium">Task / Model</th>
                          <th className="pb-2 font-medium text-right">Calls</th>
                          <th className="pb-2 font-medium text-right">Tokens</th>
                          <th className="pb-2 font-medium text-right">Avg ms</th>
                          <th className="pb-2 font-medium text-right">Est. Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {usageByModel.map((m, i) => (
                          <tr key={`${m.taskType}-${m.model}-${i}`}>
                            <td className="py-2 pr-2">
                              <div className="font-mono text-[11px] font-medium truncate max-w-[180px]">{m.model}</div>
                              <div className="text-[10px] text-muted-foreground capitalize">{m.taskType} · {m.provider}</div>
                            </td>
                            <td className="py-2 text-right tabular-nums">{m.calls}</td>
                            <td className="py-2 text-right tabular-nums">{formatNumber(m.totalTokens)}</td>
                            <td className="py-2 text-right tabular-nums font-mono">{m.avgLatencyMs}</td>
                            <td className="py-2 text-right tabular-nums font-mono font-medium">
                              {formatUsd(m.estimatedCostUsd ?? 0)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Usage & Spend by User</CardTitle>
                <CardDescription className="text-xs">Queries, uploads, token consumption & cost per account</CardDescription>
              </CardHeader>
              <CardContent>
                {usageByUser.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">No user activity in this window.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b text-muted-foreground text-left">
                          <th className="pb-2 font-medium">User</th>
                          <th className="pb-2 font-medium text-right">Queries</th>
                          <th className="pb-2 font-medium text-right">Tokens</th>
                          <th className="pb-2 font-medium text-right">Est. Cost</th>
                          <th className="pb-2 font-medium text-right">Active</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {usageByUser.map((u) => (
                          <tr key={u.userId}>
                            <td className="py-2 font-mono font-medium">@{u.username}</td>
                            <td className="py-2 text-right tabular-nums">{u.queryCalls}</td>
                            <td className="py-2 text-right tabular-nums">{formatNumber(u.totalTokens)}</td>
                            <td className="py-2 text-right tabular-nums font-mono font-medium">
                              {formatUsd(u.estimatedCostUsd ?? 0)}
                            </td>
                            <td className="py-2 text-right text-muted-foreground">{formatRelativeTime(u.lastActiveAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* 6. Server Health & Ongoing Re-Ingestion / Maintenance */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="shadow-sm">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Server className="h-4 w-4 text-primary" />
                      Server Health & Resources
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {server ? `${server.platform} · Python ${server.pythonVersion} · Up ${formatUptime(server.uptimeSeconds)}` : 'Loading...'}
                    </CardDescription>
                  </div>
                  <Badge
                    variant="outline"
                    className={
                      overview?.health?.overall === 'healthy'
                        ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                        : 'border-amber-500/40 text-amber-600 dark:text-amber-400'
                    }
                  >
                    {overview?.health?.overall || 'checking'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3.5">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground flex items-center gap-1.5"><Cpu className="h-3 w-3" /> CPU Load</span>
                    <span className="font-mono">{server?.cpuPercent ?? 0}%</span>
                  </div>
                  <Progress value={server?.cpuPercent ?? 0} />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground flex items-center gap-1.5"><Activity className="h-3 w-3" /> Memory</span>
                    <span className="font-mono">{server?.memoryUsedGb ?? 0} / {server?.memoryTotalGb ?? 0} GB ({server?.memoryPercent ?? 0}%)</span>
                  </div>
                  <Progress value={server?.memoryPercent ?? 0} />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground flex items-center gap-1.5"><HardDrive className="h-3 w-3" /> Disk</span>
                    <span className="font-mono">{server?.diskUsedGb ?? 0} / {server?.diskTotalGb ?? 0} GB ({server?.diskPercent ?? 0}%)</span>
                  </div>
                  <Progress value={server?.diskPercent ?? 0} />
                </div>
                <div className="flex flex-wrap gap-1.5 pt-2 border-t">
                  {Object.entries(overview?.health?.components || {}).map(([name, val]) => {
                    const ok = val === 'healthy' || val === 'configured';
                    return (
                      <Badge key={name} variant={ok ? 'secondary' : 'outline'} className="gap-1 text-[11px]">
                        {ok ? <CheckCircle2 className="h-3 w-3 text-emerald-500" /> : <AlertCircle className="h-3 w-3 text-amber-500" />}
                        <span className="capitalize">{name.replace('_', ' ')}</span>
                      </Badge>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Ongoing Processes & Smart Re-Ingestion
                </CardTitle>
                <CardDescription className="text-xs">
                  Re-embed spaces after changing embedding models or optimize caches
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={reingestSpace} onValueChange={setReingestSpace}>
                    <SelectTrigger className="h-8 w-[150px] text-xs rounded-xl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Spaces</SelectItem>
                      {(storage?.spaces || []).map((s) => (
                        <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" className="h-8 text-xs rounded-xl" onClick={handleReingest} disabled={startReingest.isPending}>
                    {startReingest.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Play className="mr-1.5 h-3.5 w-3.5" />}
                    Re-ingest / Re-embed
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 text-xs rounded-xl" onClick={handleOptimize} disabled={optimizeSystem.isPending}>
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    Optimize Cache
                  </Button>
                  {jobs.some((j) => j.status !== 'running') && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-xs rounded-xl text-muted-foreground hover:text-foreground"
                      disabled={clearFinishedJobs.isPending}
                      onClick={async () => {
                        try {
                          const res = await clearFinishedJobs.mutateAsync();
                          toast.success(`Cleared ${res.cleared} finished ${res.cleared === 1 ? 'job' : 'jobs'}`);
                        } catch (err) {
                          toast.error('Failed to clear jobs', {
                            description: err instanceof Error ? err.message : 'Error',
                          });
                        }
                      }}
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                      Clear Finished
                    </Button>
                  )}
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto pt-1">
                  {jobs.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-6 text-center">
                      No background jobs recorded yet. Uploads and re-ingestion tasks appear live here.
                    </p>
                  ) : (
                    jobs.map((job) => (
                      <div key={job.id} className="rounded-xl border p-2.5 text-xs space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium truncate">{job.title}</span>
                          <Badge
                            variant={job.status === 'completed' ? 'secondary' : job.status === 'failed' ? 'destructive' : 'default'}
                            className="text-[10px] shrink-0"
                          >
                            {job.status}
                          </Badge>
                        </div>
                        {job.status === 'running' && <Progress value={job.progress} />}
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span className="truncate">{job.message}</span>
                          <span className="shrink-0 ml-2">{formatRelativeTime(job.updatedAt)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* 7. Active Sessions & Storage by Space */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Clock className="h-4 w-4 text-primary" />
                  Logged-In Users ({sessions.length})
                </CardTitle>
                <CardDescription className="text-xs">Active authenticated sessions</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 max-h-60 overflow-y-auto">
                {sessions.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">No active sessions.</p>
                ) : (
                  sessions.map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold">{s.displayName}</span>
                          <span className="font-mono text-muted-foreground">@{s.username}</span>
                          <Badge variant={s.accountType === 'admin' ? 'default' : 'secondary'} className="text-[10px]">
                            {s.accountType}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                          Roles: {s.roles.join(', ') || 'none'} · Seen {formatRelativeTime(s.lastSeenAt)} · {s.ipAddress || 'local'}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                        onClick={() => handleRevoke(s.id, s.username)}
                        title="Revoke session"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FolderLock className="h-4 w-4 text-primary" />
                  Storage & Files by Space
                </CardTitle>
                <CardDescription className="text-xs">
                  VectorDB: {(storage?.vectorStoreSizeMb ?? 0).toFixed(2)} MB · KG: {(storage?.lightragStorageSizeMb ?? 0).toFixed(2)} MB · Text: {formatFileSize(storage?.totalSizeBytes ?? 0)}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b text-muted-foreground text-left">
                        <th className="pb-2 font-medium">Space</th>
                        <th className="pb-2 font-medium text-right">Files</th>
                        <th className="pb-2 font-medium text-right">Chunks</th>
                        <th className="pb-2 font-medium text-right">Entities</th>
                        <th className="pb-2 font-medium text-right">KG MB</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(storage?.spaces || []).map((sp) => (
                        <tr key={sp.id}>
                          <td className="py-2 font-medium">
                            {sp.name} <span className="font-mono text-[10px] text-muted-foreground">({sp.id})</span>
                          </td>
                          <td className="py-2 text-right tabular-nums">{sp.documents}</td>
                          <td className="py-2 text-right tabular-nums">{sp.chunks}</td>
                          <td className="py-2 text-right tabular-nums">{sp.entities}</td>
                          <td className="py-2 text-right tabular-nums font-mono">{sp.storageMb.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
