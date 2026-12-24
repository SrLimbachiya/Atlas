/** Chat Page — Folder-backed Conversation History + Space-Isolated Multimodal RAG */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertCircle,
  ArrowUp,
  AtSign,
  Check,
  ChevronDown,
  Compass,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  FileSearch,
  FileText,
  FolderLock,
  Globe,
  History,
  Image as ImageIcon,
  Loader2,
  LogOut,
  MessageSquare,
  MessageSquarePlus,
  Network,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Target,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { AtlasLogo } from '@/components/AtlasLogo';
import { BackgroundJobsChip } from '@/components/BackgroundJobsChip';
import { DocsGuideButton } from '@/components/DocsGuideButton';
import { DocumentViewerSheet } from '@/components/DocumentViewerSheet';
import { PwaInstallButton } from '@/components/PwaInstallControls';
import { RichAnswerRenderer } from '@/components/RichAnswerRenderer';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import {
  streamSSE,
  useAppendMessage,
  useAvailableChatModels,
  useChat,
  useConfig,
  useConversation,
  useConversations,
  useCreateConversation,
  useDeleteConversation,
  useDocumentChunks,
  useDocuments,
  useQueryMultimodalUpload,
  useQueryRAG,
  useRefreshChatModels,
  useSubmitFeedback,
} from '@/lib/api';
import { CHAT_WIDTH_CLASSES } from '@/lib/appearance';
import type { Citation, Message, QueryMode } from '@/lib/types';
import { cn, formatNumber, formatRelativeTime } from '@/lib/utils';
import { useAuthStore, useConfigStore, useUIStore } from '@/stores';

interface QueryModeGuide {
  value: QueryMode;
  label: string;
  badge?: string;
  shortHint: string;
  plainExplanation: string;
  bestFor: string;
  icon: typeof Sparkles;
}

const QUERY_MODE_OPTIONS: QueryModeGuide[] = [
  {
    value: 'mix',
    label: 'ATLAS Mix',
    badge: 'Recommended',
    shortHint: 'Best all-rounder',
    plainExplanation:
      'Combines our Knowledge Graph (how people, policies, and concepts connect) with direct document search for well-rounded answers.',
    bestFor: 'Everyday questions when you want accurate, complete answers across multiple documents.',
    icon: Sparkles,
  },
  {
    value: 'vector',
    label: 'Fast Vector',
    badge: 'Exact Citations',
    shortHint: 'Hybrid BM25 + Reranker',
    plainExplanation:
      'Searches exact keywords and meaning together (BM25 + Vector), smartly re-ranks the best snippets, and gives you clickable source quotes with confidence scores.',
    bestFor: 'Exact numbers, employee IDs, salary/payroll rows, invoice codes, or whenever you want to verify exact quotes.',
    icon: Zap,
  },
  {
    value: 'vlm',
    label: 'VLM Vision',
    badge: 'Charts & Images',
    shortHint: 'Reads visuals & graphs',
    plainExplanation:
      'Pulls relevant images, charts, and scanned pages extracted from your files and lets the Vision AI visually read them before answering.',
    bestFor: 'Questions about bar charts, diagrams, architecture drawings, scanned tables, or PDF figures.',
    icon: Eye,
  },
  {
    value: 'local',
    label: 'Local KG',
    badge: 'Specific Facts',
    shortHint: 'Focused entity lookup',
    plainExplanation:
      'Zooms in on a specific person, product, project, or policy and reads all directly connected facts around it.',
    bestFor: 'Pinpoint questions like "What are the leave rules for contractors?" or "Who approves Project X?"',
    icon: Target,
  },
  {
    value: 'global',
    label: 'Global KG',
    badge: 'Big Picture',
    shortHint: 'High-level summaries',
    plainExplanation:
      'Looks across the entire knowledge base from a bird\'s-eye view to synthesize themes, trends, and cross-document patterns.',
    bestFor: 'Executive summaries like "What are the top risks across all Q4 reports?" or "Summarize our company policies."',
    icon: Globe,
  },
  {
    value: 'hybrid',
    label: 'Hybrid KG',
    badge: 'Deep Research',
    shortHint: 'Details + big picture',
    plainExplanation:
      'Runs both Local KG (specific facts) and Global KG (overall themes) together so you get detail without losing context.',
    bestFor: 'Complex questions that connect a specific fact to broader strategy or compare multiple topics.',
    icon: Network,
  },
  {
    value: 'naive',
    label: 'Naive RAG',
    shortHint: 'Simple direct lookup',
    plainExplanation:
      'Skips the Knowledge Graph and does a straightforward text-chunk lookup inside LightRAG-indexed documents.',
    bestFor: 'Quick, simple lookups when you just want raw matching paragraphs without graph reasoning.',
    icon: FileSearch,
  },
];

const FEEDBACK_REASONS = [
  { id: 'inaccurate', label: 'Inaccurate info' },
  { id: 'outdated_source', label: 'Outdated source' },
  { id: 'missing_context', label: 'Missing context' },
  { id: 'wrong_scope', label: 'Wrong space/scope' },
];

function ThinkingIndicator({
  step,
  history,
  startedAt,
}: {
  step?: { stage: string; label: string; detail?: string };
  history?: Array<{ stage: string; label: string; detail?: string }>;
  startedAt: string;
}) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const origin = new Date(startedAt).getTime() || Date.now();
    const tick = () => setElapsedSec(Math.max(0, (Date.now() - origin) / 1000));
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [startedAt]);

  const active = step || { stage: 'retrieving', label: 'Searching authorized spaces...' };
  const isSearch = active.stage === 'retrieving';
  const completedSteps = (history || []).filter((h) => h.label !== active.label);

  return (
    <div className="space-y-1.5 py-0.5">
      {completedSteps.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground/65">
          {completedSteps.map((s, idx) => (
            <span key={`${s.stage}-${idx}`} className="inline-flex items-center gap-1">
              <Check className="h-2.5 w-2.5 text-emerald-500/80 shrink-0" />
              <span>{s.label.replace(/\.{3}$/, '')}</span>
            </span>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="relative flex h-4 w-4 items-center justify-center shrink-0 text-primary">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary/20" />
          {isSearch ? (
            <Search className="relative h-3 w-3" />
          ) : (
            <Sparkles className="relative h-3 w-3 animate-pulse" />
          )}
        </span>
        <span className="font-medium text-foreground/85 animate-pulse">{active.label}</span>
        {active.detail && (
          <span className="hidden sm:inline text-[11px] text-muted-foreground/75 truncate max-w-[180px]">
            · {active.detail}
          </span>
        )}
        <span className="ml-auto font-mono text-[10px] tabular-nums text-muted-foreground/65 shrink-0">
          {elapsedSec.toFixed(1)}s
        </span>
      </div>
    </div>
  );
}

function ChatModelPicker({
  value,
  defaultModel,
  models,
  providerLabel,
  disabled,
  refreshing,
  onSelect,
  onRefresh,
}: {
  value: string;
  defaultModel: string;
  models: string[];
  providerLabel: string;
  disabled?: boolean;
  refreshing?: boolean;
  onSelect: (model: string) => void;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return models;
    const tokens = q.split(/\s+/).filter(Boolean);
    return models.filter((m) => {
      const low = m.toLowerCase();
      return tokens.every((t) => low.includes(t));
    });
  }, [models, search]);

  const displayShort = value ? value.split('/').pop() || value : 'Select model';

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setOpen((v) => !v);
          setSearch('');
        }}
        className="inline-flex h-8 max-w-[155px] sm:max-w-[215px] items-center gap-1.5 rounded-xl border border-border/60 bg-muted/50 hover:bg-muted px-2.5 text-xs font-medium text-foreground transition-colors disabled:opacity-50"
        title={`AI Model: ${value} (${providerLabel}) — click to switch or re-fetch`}
      >
        <Cpu className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-mono text-[11px]">{displayShort}</span>
        <ChevronDown className={cn('h-3 w-3 shrink-0 opacity-60 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute left-0 sm:left-auto sm:right-0 bottom-[calc(100%+8px)] z-50 w-[300px] sm:w-[350px] overflow-hidden rounded-2xl border border-border/80 bg-popover/95 text-popover-foreground shadow-2xl backdrop-blur-xl atlas-fade-up">
          <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold truncate">{providerLabel}</span>
              <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground shrink-0">
                {models.length}
              </span>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-muted/40 hover:bg-muted px-2 py-1 text-[11px] font-medium text-foreground transition-colors disabled:opacity-50 shrink-0"
              title={`Re-fetch live models from ${providerLabel}`}
            >
              <RefreshCw className={cn('h-3 w-3', refreshing && 'animate-spin')} />
              <span>{refreshing ? 'Fetching...' : 'Re-fetch'}</span>
            </button>
          </div>

          <div className="border-b border-border/60 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                ref={inputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filtered.length > 0) {
                    e.preventDefault();
                    onSelect(filtered[0]);
                    setOpen(false);
                  }
                }}
                placeholder="Search models..."
                className="h-8 w-full rounded-lg border border-border/60 bg-background pl-8 pr-7 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[260px] overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs text-muted-foreground">
                No matching models for &ldquo;{search}&rdquo;
              </div>
            ) : (
              filtered.map((m) => {
                const isSelected = m === value;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      onSelect(m);
                      setOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
                      isSelected
                        ? 'bg-primary/12 text-primary font-medium'
                        : 'hover:bg-muted/70 text-foreground'
                    )}
                  >
                    <span className="font-mono text-[11px] truncate">{m}</span>
                    <span className="flex items-center gap-1 shrink-0">
                      {m === defaultModel && (
                        <span className="text-[10px] text-muted-foreground">default</span>
                      )}
                      {isSelected && <Check className="h-3.5 w-3.5 text-primary" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {models.length <= 1 && (
            <div className="border-t border-border/60 bg-muted/25 px-3 py-2 text-[11px] text-muted-foreground">
              Click <span className="font-medium text-foreground">Re-fetch</span> above to load all live models from {providerLabel}.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SubtleCitationsStrip({
  citations,
  onInspect,
}: {
  citations: Citation[];
  onInspect: (citation: Citation) => void;
}) {
  const grouped = useMemo(() => {
    const map = new Map<string, { key: string; source: string; spaceId?: string; items: Citation[] }>();
    for (const c of citations) {
      const key = c.documentId || c.source;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(c);
      } else {
        map.set(key, { key, source: c.source, spaceId: c.spaceId, items: [c] });
      }
    }
    return Array.from(map.values());
  }, [citations]);

  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
      <span className="text-[11px] text-muted-foreground/65 mr-0.5 select-none">Sources</span>
      {grouped.map((group) => {
        const primary = group.items[0];
        const bestScore = Math.max(
          ...group.items.map((c) =>
            typeof c.finalScore === 'number' && c.finalScore > 0
              ? c.finalScore
              : typeof c.rerankScore === 'number' && c.rerankScore > 0
                ? c.rerankScore
                : c.similarity || 0
          )
        );
        const tooltip = `${group.source}${group.spaceId ? ` · ${group.spaceId}` : ''}${
          bestScore > 0 ? ` · ${Math.round(bestScore * 100)}% match` : ''
        } — click to inspect`;

        if (group.items.length === 1) {
          return (
            <button
              key={group.key}
              type="button"
              onClick={() => onInspect(primary)}
              title={tooltip}
              className="group inline-flex items-center gap-1.5 rounded-full border border-border/45 bg-muted/25 hover:bg-muted/60 hover:border-border/80 px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground transition-colors max-w-[240px]"
            >
              <span className="font-mono text-[10px] text-primary/80 shrink-0">{primary.index}</span>
              <FileText className="h-3 w-3 shrink-0 opacity-55 group-hover:opacity-85" />
              <span className="truncate">{group.source}</span>
            </button>
          );
        }

        return (
          <div
            key={group.key}
            title={tooltip}
            className="inline-flex items-center gap-1 rounded-full border border-border/45 bg-muted/25 hover:border-border/80 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors max-w-[300px]"
          >
            <button
              type="button"
              onClick={() => onInspect(primary)}
              className="inline-flex items-center gap-1.5 min-w-0 hover:text-foreground transition-colors"
            >
              <FileText className="h-3 w-3 shrink-0 opacity-55" />
              <span className="truncate max-w-[180px]">{group.source}</span>
            </button>
            <span className="text-border/80 select-none">·</span>
            <span className="inline-flex items-center gap-0.5 shrink-0">
              {group.items.map((cit) => (
                <button
                  key={cit.index}
                  type="button"
                  onClick={() => onInspect(cit)}
                  title={`Inspect excerpt [${cit.index}] from ${group.source}`}
                  className="rounded px-1 py-0 font-mono text-[10px] text-primary/80 hover:bg-primary/15 hover:text-primary transition-colors"
                >
                  {cit.index}
                </button>
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

const STARTER_CARDS = [
  {
    title: 'Summarize my spaces',
    prompt: 'Summarize the key documents and takeaways across my authorized spaces',
    icon: Sparkles,
    accent: 'text-sky-600 dark:text-sky-400 bg-sky-500/10',
  },
  {
    title: 'Policies & deadlines',
    prompt: 'List the latest policies, rules, or upcoming deadlines in my documents',
    icon: FileSearch,
    accent: 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10',
  },
  {
    title: 'Exact numbers & dates',
    prompt: 'What key figures, totals, or dates appear in my indexed files?',
    icon: Target,
    accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
  },
  {
    title: 'Charts & visual data',
    prompt: 'Explain any tables, charts, or figures extracted from my documents',
    icon: Eye,
    accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
  },
];

function renderUserPromptWithMentions(content: string) {
  const parts = content.split(/(@[\w.-]+\.[A-Za-z0-9]{1,8})/g);
  if (parts.length === 1) return content;
  return parts.map((part, idx) =>
    part.startsWith('@') && part.length > 2 ? (
      <span
        key={idx}
        className="inline-flex items-center rounded-md bg-primary-foreground/15 px-1.5 py-0.5 font-medium text-[13px] align-baseline"
      >
        {part}
      </span>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

function MessageItem({
  message,
  previousUserQuery,
  canInteract,
  onCopy,
  onInspectCitation,
  onSelectPrompt,
  onFeedback,
}: {
  message: Message;
  previousUserQuery: string;
  canInteract: boolean;
  onCopy: (text: string) => void;
  onInspectCitation: (citation: Citation) => void;
  onSelectPrompt: (prompt: string) => void;
  onFeedback: (payload: {
    messageId: string;
    rating: 'up' | 'down';
    reason?: string;
    comment?: string;
    query: string;
    answerPreview: string;
    mode?: string;
    model?: string;
  }) => Promise<void>;
}) {
  const isUser = message.role === 'user';
  const [rated, setRated] = useState<'up' | 'down' | null>(null);
  const [showDownForm, setShowDownForm] = useState(false);
  const [downReason, setDownReason] = useState('');
  const [downComment, setDownComment] = useState('');
  const [submittingFb, setSubmittingFb] = useState(false);

  const handleThumbUp = async () => {
    if (rated === 'up') return;
    setRated('up');
    setShowDownForm(false);
    await onFeedback({
      messageId: message.id,
      rating: 'up',
      query: previousUserQuery,
      answerPreview: message.content.slice(0, 260),
      mode: message.metadata?.mode,
      model: message.metadata?.model,
    });
  };

  const handleSubmitDown = async () => {
    setSubmittingFb(true);
    try {
      await onFeedback({
        messageId: message.id,
        rating: 'down',
        reason: downReason || 'inaccurate',
        comment: downComment.trim(),
        query: previousUserQuery,
        answerPreview: message.content.slice(0, 260),
        mode: message.metadata?.mode,
        model: message.metadata?.model,
      });
      setRated('down');
      setShowDownForm(false);
    } finally {
      setSubmittingFb(false);
    }
  };

  return (
    <div className={cn('flex gap-3 atlas-fade-up', isUser && 'flex-row-reverse')}>
      {isUser ? (
        <Avatar className="h-7 w-7 sm:h-8 sm:w-8 shrink-0 mt-0.5">
          <AvatarFallback className="text-[11px] font-semibold bg-primary/12 text-primary">
            You
          </AvatarFallback>
        </Avatar>
      ) : (
        <div className="shrink-0 mt-0.5">
          <AtlasLogo size="sm" />
        </div>
      )}

      <div
        className={cn(
          'flex-1 min-w-0 max-w-[88%] sm:max-w-[84%] space-y-2',
          isUser && 'flex flex-col items-end'
        )}
      >
        <div
          className={cn(
            'rounded-2xl px-4 py-3 text-sm transition-colors',
            isUser
              ? 'atlas-user-bubble bg-primary text-primary-foreground shadow-sm rounded-tr-md'
              : 'atlas-assistant-bubble bg-card text-foreground border border-border/75 shadow-sm rounded-tl-md'
          )}
        >
          {isUser ? (
            <p className="whitespace-pre-wrap break-words leading-relaxed">
              {renderUserPromptWithMentions(message.content)}
            </p>
          ) : message.isStreaming && !message.content ? (
            <ThinkingIndicator
              step={message.statusStep}
              history={message.statusHistory}
              startedAt={message.createdAt}
            />
          ) : (
            <RichAnswerRenderer
              content={message.content}
              citations={message.citations}
              isStreaming={Boolean(message.isStreaming)}
              interactive={canInteract && !message.isStreaming}
              onInspectCitation={onInspectCitation}
              onSelectPrompt={onSelectPrompt}
            />
          )}

          {message.isStreaming && message.content && (
            <span className="inline-block h-3.5 w-1.5 ml-1 align-middle rounded-sm bg-primary/70 animate-pulse" />
          )}

          {message.error && (
            <div className="mt-2 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{message.error}</span>
            </div>
          )}
        </div>

        {message.citations && message.citations.length > 0 && (
          <SubtleCitationsStrip citations={message.citations} onInspect={onInspectCitation} />
        )}

        {message.visionInputImages && message.visionInputImages.length > 0 && (
          <div className="w-full space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <ImageIcon className="h-3 w-3" />
              Referenced Visuals
            </div>
            <div className="flex flex-wrap gap-2">
              {message.visionInputImages.map((img, i) => (
                <a
                  key={i}
                  href={img.path}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block overflow-hidden rounded-lg border bg-card hover:opacity-90"
                >
                  <img
                    src={img.path}
                    alt={img.id || `Visual ${i + 1}`}
                    className="max-h-32 max-w-[180px] object-cover"
                    loading="lazy"
                  />
                </a>
              ))}
            </div>
          </div>
        )}

        {message.multimodalContext && message.multimodalContext.length > 0 && (
          <details className="w-full rounded-lg border bg-card text-xs">
            <summary className="flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-muted-foreground hover:text-foreground">
              <Sparkles className="h-3 w-3" />
              <span>{message.multimodalContext.length} multimodal context item(s)</span>
            </summary>
            <div className="border-t p-2.5 space-y-2 max-h-48 overflow-auto">
              {message.multimodalContext.map((item, idx) => (
                <pre key={idx} className="text-[11px] font-mono whitespace-pre-wrap break-all text-muted-foreground">
                  {JSON.stringify(item, null, 2)}
                </pre>
              ))}
            </div>
          </details>
        )}

        {!isUser && !message.isStreaming && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
            <span>{formatRelativeTime(message.createdAt)}</span>
            {message.metadata?.model && (
              <>
                <span>·</span>
                <span className="font-mono text-[10px]">{message.metadata.model}</span>
              </>
            )}
            {message.metadata?.mode && (
              <>
                <span>·</span>
                <span className="uppercase">{message.metadata.mode}</span>
              </>
            )}
            {message.metadata?.latencyMs ? (
              <>
                <span>·</span>
                <span>{message.metadata.latencyMs}ms</span>
              </>
            ) : null}
            {message.metadata?.tokens ? (
              <>
                <span>·</span>
                <span>{formatNumber(message.metadata.tokens)} tok</span>
              </>
            ) : null}
            <div className="flex items-center gap-0.5 ml-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => onCopy(message.content)}
                aria-label="Copy response"
                title="Copy response"
              >
                <Copy className="h-3 w-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className={cn('h-6 w-6', rated === 'up' && 'text-emerald-600 dark:text-emerald-400')}
                onClick={handleThumbUp}
                aria-label="Helpful answer"
                title="Helpful answer"
              >
                <ThumbsUp className="h-3 w-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className={cn('h-6 w-6', (rated === 'down' || showDownForm) && 'text-destructive')}
                onClick={() => setShowDownForm((v) => !v)}
                aria-label="Report issue"
                title="Report inaccurate or unhelpful answer"
              >
                <ThumbsDown className="h-3 w-3" />
              </Button>
            </div>
          </div>
        )}

        {showDownForm && !isUser && (
          <div className="w-full rounded-xl border bg-card p-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-medium">What went wrong with this answer?</span>
              <button
                type="button"
                onClick={() => setShowDownForm(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {FEEDBACK_REASONS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setDownReason(r.id)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                    downReason === r.id
                      ? 'border-destructive bg-destructive/10 text-destructive font-medium'
                      : 'hover:bg-muted'
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={downComment}
                onChange={(e) => setDownComment(e.target.value)}
                placeholder="Optional note for the admin..."
                className="flex-1 rounded-md border bg-background px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <Button size="sm" className="h-7 text-xs" onClick={handleSubmitDown} disabled={submittingFb}>
                {submittingFb ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Submit'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function ChatPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, logout } = useAuthStore();
  const { config } = useConfigStore();
  const appearance = useUIStore((s) => s.appearance);
  const chatWidthClass = CHAT_WIDTH_CLASSES[appearance.chatWidth] || 'max-w-3xl';
  const heroWidthClass =
    appearance.chatWidth === 'focused'
      ? 'max-w-xl'
      : appearance.chatWidth === 'standard'
        ? 'max-w-2xl'
        : appearance.chatWidth === 'wide'
          ? 'max-w-4xl'
          : 'max-w-none';
  const { data: serverConfig } = useConfig();
  const { data: chatModelsData } = useAvailableChatModels();
  const refreshChatModels = useRefreshChatModels();
  const { data: accessibleDocs } = useDocuments();

  const { data: convList } = useConversations();
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const { data: activeConv } = useConversation(activeConvId);
  const [historySearch, setHistorySearch] = useState('');

  const createConv = useCreateConversation();
  const appendMsg = useAppendMessage();
  const deleteConv = useDeleteConversation();

  const chatMutation = useChat();
  const queryRAGMutation = useQueryRAG();
  const multimodalUploadMutation = useQueryMultimodalUpload();
  const submitFeedback = useSubmitFeedback();

  const [messages, setMessages] = useState<Message[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [input, setInput] = useState('');
  const [queryMode, setQueryMode] = useState<QueryMode>('mix');
  const [selectedSpace, setSelectedSpace] = useState<string>('all');
  const [mentionedDocs, setMentionedDocs] = useState<Array<{ id: string; name: string; spaceId?: string }>>([]);
  const [mentionTrigger, setMentionTrigger] = useState<{ start: number; end: number; query: string } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [modeGuideOpen, setModeGuideOpen] = useState(false);
  const [inspectedCitation, setInspectedCitation] = useState<Citation | null>(null);
  const [viewerTarget, setViewerTarget] = useState<{ id: string; chunkIndex?: number | null } | null>(null);
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);

  const availableTags = useMemo(() => {
    const s = new Set<string>();
    for (const d of accessibleDocs || []) {
      for (const t of d.tags || []) s.add(t);
    }
    return Array.from(s).sort();
  }, [accessibleDocs]);

  // Accept deep links from Document Viewer ("Chat with Doc" / Suggested Questions)
  useEffect(() => {
    const docId = searchParams.get('docId');
    const docName = searchParams.get('docName');
    const sp = searchParams.get('spaceId');
    const q = searchParams.get('q');
    if (docId) {
      setMentionedDocs([{ id: docId, name: docName || docId, spaceId: sp || undefined }]);
      if (sp) setSelectedSpace(sp);
      if (q) setInput(q);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data: inspectedDocChunks, isLoading: loadingDocChunks } = useDocumentChunks(
    inspectedCitation?.documentId || null
  );

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastLoadedConvIdRef = useRef<string | null>(null);

  const mentionCandidates = useMemo(() => {
    if (!mentionTrigger) return [];
    const q = mentionTrigger.query.trim().toLowerCase();
    const docs = (accessibleDocs || []).filter((d) => {
      if (!q) return true;
      const haystack = `${d.name} ${d.spaceId || ''} ${(d.tags || []).join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
    return [...docs]
      .sort((a, b) => {
        const aInSpace = selectedSpace !== 'all' && a.spaceId === selectedSpace ? 0 : 1;
        const bInSpace = selectedSpace !== 'all' && b.spaceId === selectedSpace ? 0 : 1;
        if (aInSpace !== bInSpace) return aInSpace - bInSpace;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 12);
  }, [accessibleDocs, mentionTrigger, selectedSpace]);

  const updateMentionFromText = useCallback((text: string, caret: number) => {
    const before = text.slice(0, caret);
    const match = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (!match) {
      setMentionTrigger(null);
      return;
    }
    const queryStr = match[1];
    const start = caret - queryStr.length - 1; // position of '@'
    setMentionTrigger({ start, end: caret, query: queryStr });
    setMentionIdx(0);
  }, []);

  const handleInsertMention = useCallback(
    (doc: { id: string; name: string; spaceId?: string }) => {
      const trig = mentionTrigger;
      let nextText = input;
      let nextCaret = input.length;
      if (trig) {
        const insertion = `@${doc.name} `;
        nextText = input.slice(0, trig.start) + insertion + input.slice(trig.end);
        nextCaret = trig.start + insertion.length;
      } else {
        const prefix = input && !/\s$/.test(input) ? ' ' : '';
        nextText = `${input}${prefix}@${doc.name} `;
        nextCaret = nextText.length;
      }
      setInput(nextText);
      setMentionedDocs((prev) => (prev.some((d) => d.id === doc.id) ? prev : [...prev, doc]));
      setMentionTrigger(null);
      setMentionIdx(0);
      window.requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(nextCaret, nextCaret);
        }
      });
    },
    [input, mentionTrigger]
  );

  const handleRemoveMention = useCallback((doc: { id: string; name: string }) => {
    setMentionedDocs((prev) => prev.filter((d) => d.id !== doc.id));
    setInput((prev) => prev.replace(new RegExp(`@${doc.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s?`, 'g'), ''));
  }, []);

  const handleTriggerMentionButton = useCallback(() => {
    const el = textareaRef.current;
    const caret = el ? el.selectionStart ?? input.length : input.length;
    const before = input.slice(0, caret);
    const after = input.slice(caret);
    const needsSpace = before.length > 0 && !/\s$/.test(before);
    const inserted = `${needsSpace ? ' ' : ''}@`;
    const nextText = before + inserted + after;
    const nextCaret = before.length + inserted.length;
    setInput(nextText);
    setMentionTrigger({ start: nextCaret - 1, end: nextCaret, query: '' });
    setMentionIdx(0);
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCaret, nextCaret);
      }
    });
  }, [input]);

  const readableSpaces = useMemo(
    () => (user?.spaces || []).filter((s) => s.permissions.read),
    [user]
  );

  // Sync loaded folder conversation messages into local state only when switching conversations
  useEffect(() => {
    if (!activeConvId || !activeConv || activeConv.id !== activeConvId) return;
    if (lastLoadedConvIdRef.current === activeConvId) return;
    lastLoadedConvIdRef.current = activeConvId;
    setMessages(activeConv.messages || []);
  }, [activeConvId, activeConv]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  const defaultModel = chatModelsData?.defaultModel || serverConfig?.generationModel || config.generationModel;
  const availableModels = useMemo(() => {
    const list = chatModelsData?.models?.length ? [...chatModelsData.models] : [];
    if (defaultModel && !list.includes(defaultModel)) list.unshift(defaultModel);
    return list;
  }, [chatModelsData, defaultModel]);

  const activeModel =
    selectedModel && availableModels.includes(selectedModel) ? selectedModel : defaultModel;
  const activeModeMeta =
    QUERY_MODE_OPTIONS.find((m) => m.value === queryMode) || QUERY_MODE_OPTIONS[0];
  const ActiveModeIcon = activeModeMeta.icon;
  const streamEnabled = serverConfig?.streamEnabled ?? config.streamEnabled;

  const handleNewChat = () => {
    lastLoadedConvIdRef.current = null;
    setActiveConvId(null);
    setMessages([]);
    setHistoryOpen(false);
  };

  const handleSelectConversation = (id: string) => {
    if (id !== activeConvId) {
      lastLoadedConvIdRef.current = null;
    }
    setActiveConvId(id);
    setHistoryOpen(false);
  };

  const handleDeleteConversation = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await deleteConv.mutateAsync(id);
    if (activeConvId === id) {
      setActiveConvId(null);
      setMessages([]);
    }
    toast.info('Conversation deleted');
  };

  const handleCopy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Copied to clipboard');
    } catch {
      toast.error('Failed to copy');
    }
  }, []);

  const handleFeedback = useCallback(
    async (payload: {
      messageId: string;
      rating: 'up' | 'down';
      reason?: string;
      comment?: string;
      query: string;
      answerPreview: string;
      mode?: string;
      model?: string;
    }) => {
      try {
        await submitFeedback.mutateAsync({
          ...payload,
          conversationId: activeConvId || '',
          spaceId: selectedSpace,
        });
        toast.success(
          payload.rating === 'up' ? 'Thanks for the positive feedback!' : 'Feedback recorded for quality review'
        );
      } catch {
        toast.error('Could not save feedback');
      }
    },
    [activeConvId, selectedSpace, submitFeedback]
  );

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  const handleSend = async (overrideQuery?: string | unknown) => {
    const query = (typeof overrideQuery === 'string' ? overrideQuery : input).trim();
    if (!query || isStreaming) return;

    const filesToSend = [...attachedFiles];
    const activeMentions = typeof overrideQuery === 'string' ? [] : [...mentionedDocs];
    const activeDocIds = activeMentions.length > 0 ? activeMentions.map((d) => d.id) : undefined;
    // If the user explicitly @mentioned a doc outside the currently selected space, widen to 'all' allowed spaces so RBAC lookup finds it
    const effectiveSpaceId =
      selectedSpace !== 'all' &&
      activeMentions.some((d) => d.spaceId && d.spaceId !== selectedSpace)
        ? 'all'
        : selectedSpace;
    const displayPrompt =
      filesToSend.length > 0
        ? `${query}\n\n[Attached: ${filesToSend.map((f) => f.name).join(', ')}]`
        : query;

    const nowIso = new Date().toISOString();
    const userMsg: Message = {
      id: `local_u_${Date.now()}`,
      role: 'user',
      content: displayPrompt,
      createdAt: nowIso,
    };
    const tempAssistantId = `local_a_${Date.now()}`;
    const initialStep = {
      stage: 'retrieving',
      label:
        filesToSend.length > 0
          ? 'Analyzing attached files...'
          : activeMentions.length > 0
            ? `Searching ${activeMentions.length === 1 ? activeMentions[0].name : `${activeMentions.length} mentioned docs`}...`
            : 'Searching authorized spaces...',
      detail: effectiveSpaceId === 'all' ? 'All allowed spaces' : effectiveSpaceId,
    };
    const placeholderAssistant: Message = {
      id: tempAssistantId,
      role: 'assistant',
      content: '',
      isStreaming: true,
      statusStep: initialStep,
      statusHistory: [],
      citations: [],
      createdAt: nowIso,
    };

    // Show user prompt + live thinking indicator immediately (zero blank frame)
    setMessages((prev) => [...prev, userMsg, placeholderAssistant]);
    if (typeof overrideQuery !== 'string') {
      setInput('');
      setMentionedDocs([]);
    }
    setMentionTrigger(null);
    setAttachedFiles([]);
    setIsStreaming(true);

    const patchAssistant = (updates: Partial<Message>) => {
      setMessages((prev) => prev.map((m) => (m.id === tempAssistantId ? { ...m, ...updates } : m)));
    };

    const pushStatusStep = (stage: string, label: string, detail?: string) => {
      const nextStep = { stage, label, detail };
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== tempAssistantId) return m;
          const prevStep = m.statusStep;
          const hist = m.statusHistory ? [...m.statusHistory] : [];
          if (prevStep && prevStep.label !== label && !hist.some((h) => h.label === prevStep.label)) {
            hist.push(prevStep);
          }
          return { ...m, statusStep: nextStep, statusHistory: hist };
        })
      );
    };

    // Ensure a folder-backed conversation exists on disk without clobbering local streaming messages
    let convId = activeConvId;
    if (!convId) {
      try {
        const created = await createConv.mutateAsync({
          title: query.slice(0, 60),
          spaceId: selectedSpace,
          mode: queryMode,
        });
        convId = created.id;
        lastLoadedConvIdRef.current = created.id;
        setActiveConvId(created.id);
      } catch (err) {
        setIsStreaming(false);
        patchAssistant({
          isStreaming: false,
          error: err instanceof Error ? err.message : 'Could not create conversation',
        });
        toast.error('Could not create conversation', {
          description: err instanceof Error ? err.message : 'Error',
        });
        return;
      }
    }

    // Persist user message to folder
    appendMsg.mutate({ convId, message: { role: 'user', content: displayPrompt } });

    try {
      let finalContent = '';
      let finalCitations: Citation[] = [];
      let finalMM: Record<string, any>[] = [];
      let finalImgs: Array<{ id: string; path: string }> = [];
      let finalMeta: any = undefined;

      if (filesToSend.length > 0) {
        const fd = new FormData();
        fd.append('query', query);
        fd.append('mode', queryMode === 'vector' || queryMode === 'vlm' ? 'mix' : queryMode);
        fd.append('space_id', selectedSpace);
        filesToSend.forEach((f) => fd.append('files', f));
        const res = await multimodalUploadMutation.mutateAsync(fd);
        finalContent = res.response;
        finalCitations = res.citations || [];
        finalMM = res.multimodalContext || [];
        finalImgs = res.visionInputImages || [];
        finalMeta = res.metadata;
      } else if (queryMode === 'vector') {
        const payload = {
          query,
          spaceId: effectiveSpaceId,
          topK: config.topK,
          rerank: config.rerankTopK > 0,
          stream: streamEnabled,
          temperature: config.temperature,
          maxTokens: config.maxTokens,
          model: activeModel,
          documentIds: activeDocIds,
          tags: selectedTag !== 'all' ? [selectedTag] : undefined,
        };

        if (streamEnabled) {
          const controller = new AbortController();
          abortRef.current = controller;
          await streamSSE(
            '/chat/stream',
            payload,
            (ev) => {
              if (ev.type === 'status' && ev.label) {
                pushStatusStep(ev.stage || 'thinking', ev.label, ev.detail);
              } else if (ev.type === 'content' && ev.content) {
                finalContent += ev.content;
                patchAssistant({ content: finalContent });
              } else if (ev.type === 'citation' && ev.citation) {
                finalCitations = [...finalCitations, ev.citation];
                patchAssistant({ citations: finalCitations });
              } else if (ev.type === 'metadata' && ev.metadata) {
                finalMeta = { ...ev.metadata, mode: 'vector' };
                patchAssistant({ metadata: finalMeta });
              } else if (ev.type === 'error') {
                throw new Error(ev.error || 'Streaming failed');
              }
            },
            controller.signal
          );
        } else {
          const res = await chatMutation.mutateAsync(payload);
          finalContent = res.content;
          finalCitations = res.citations;
          finalMeta = { ...res.metadata, mode: 'vector' };
        }
      } else {
        const atlasPayload = {
          query,
          spaceId: effectiveSpaceId,
          mode: queryMode === 'vlm' ? 'mix' : queryMode,
          vlmEnhanced: queryMode === 'vlm',
          model: activeModel,
          documentIds: activeDocIds,
          tags: selectedTag !== 'all' ? [selectedTag] : undefined,
        };

        if (streamEnabled) {
          const controller = new AbortController();
          abortRef.current = controller;
          await streamSSE(
            '/query/stream',
            atlasPayload,
            (ev) => {
              if (ev.type === 'status' && ev.label) {
                pushStatusStep(ev.stage || 'thinking', ev.label, ev.detail);
              } else if (ev.type === 'content' && ev.content) {
                finalContent += ev.content;
                patchAssistant({ content: finalContent });
              } else if (ev.type === 'citation' && ev.citation) {
                finalCitations = [...finalCitations, ev.citation];
                patchAssistant({ citations: finalCitations });
              } else if (ev.type === 'multimodal_context' && ev.multimodalContext) {
                finalMM = ev.multimodalContext;
                patchAssistant({ multimodalContext: finalMM });
              } else if (ev.type === 'vision_images' && ev.visionInputImages) {
                finalImgs = ev.visionInputImages;
                patchAssistant({ visionInputImages: finalImgs });
              } else if (ev.type === 'metadata' && ev.metadata) {
                finalMeta = ev.metadata;
                patchAssistant({ metadata: finalMeta });
              } else if (ev.type === 'error') {
                throw new Error(ev.error || 'ATLAS query failed');
              }
            },
            controller.signal
          );
        } else {
          const res = await queryRAGMutation.mutateAsync(atlasPayload);
          finalContent = res.response;
          finalCitations = res.citations || [];
          finalMM = res.multimodalContext || [];
          finalImgs = res.visionInputImages || [];
          finalMeta = res.metadata;
        }
      }

      patchAssistant({
        content: finalContent,
        citations: finalCitations,
        multimodalContext: finalMM,
        visionInputImages: finalImgs,
        metadata: finalMeta,
        isStreaming: false,
      });

      // Persist assistant response to folder on disk
      appendMsg.mutate({
        convId,
        message: {
          role: 'assistant',
          content: finalContent,
          citations: finalCitations,
          multimodalContext: finalMM,
          visionInputImages: finalImgs,
          metadata: finalMeta,
        },
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        patchAssistant({ isStreaming: false });
      } else {
        const msg = err instanceof Error ? err.message : 'Request failed';
        patchAssistant({ error: msg, isStreaming: false });
        toast.error('Query failed', { description: msg });
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const filteredConvs = useMemo(() => {
    const list = convList || [];
    if (!historySearch.trim()) return list;
    const q = historySearch.toLowerCase();
    return list.filter((c) => c.title.toLowerCase().includes(q));
  }, [convList, historySearch]);

  const historyListContent = (
    <div className="flex h-full flex-col">
      <div className="p-3 space-y-2 border-b border-border/70">
        <Button size="sm" className="w-full justify-start rounded-xl shadow-sm" onClick={handleNewChat}>
          <MessageSquarePlus className="mr-2 h-4 w-4" />
          New Chat
        </Button>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Search conversations..."
            className="w-full h-8 rounded-lg border bg-background pl-8 pr-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {filteredConvs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
            <div className="h-9 w-9 rounded-xl bg-muted/70 flex items-center justify-center mb-2.5">
              <MessageSquare className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="text-xs font-medium text-foreground">No conversations yet</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Your chats are automatically saved privately on this machine.
            </p>
          </div>
        ) : (
          filteredConvs.map((c) => (
            <div
              key={c.id}
              onClick={() => handleSelectConversation(c.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && handleSelectConversation(c.id)}
              className={cn(
                'group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs cursor-pointer transition-all',
                activeConvId === c.id
                  ? 'bg-primary/10 text-primary font-medium ring-1 ring-primary/20'
                  : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  <span className="truncate">{c.title}</span>
                </div>
                <p className="text-[10px] text-muted-foreground/80 mt-0.5 pl-5">
                  {formatRelativeTime(c.updatedAt)} · {c.messageCount} msg{c.messageCount === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => handleDeleteConversation(c.id, e)}
                className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all"
                aria-label="Delete conversation"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );

  const composerCard = (
    <div className="atlas-composer relative rounded-2xl bg-card">
      {/* Floating @Document Mention Autocomplete Popover */}
      {mentionTrigger && (
        <div className="absolute left-0 right-0 bottom-[calc(100%+8px)] z-50 mx-1 overflow-hidden rounded-2xl border border-border/80 bg-popover/95 text-popover-foreground shadow-2xl backdrop-blur-xl atlas-fade-up">
          <div className="flex items-center justify-between border-b border-border/60 px-3 py-1.5 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground/85">
              <AtSign className="h-3.5 w-3.5 text-primary" />
              Mention a document
              {mentionTrigger.query && (
                <span className="font-mono text-primary">@{mentionTrigger.query}</span>
              )}
            </span>
            <span className="hidden sm:inline text-[10px]">↑↓ navigate · Enter select · Esc close</span>
          </div>
          <div className="max-h-[220px] overflow-y-auto p-1">
            {mentionCandidates.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                {(accessibleDocs || []).length === 0
                  ? 'No indexed documents in your authorized spaces yet.'
                  : `No authorized document matches "@${mentionTrigger.query}"`}
              </div>
            ) : (
              mentionCandidates.map((doc, idx) => {
                const alreadyAdded = mentionedDocs.some((m) => m.id === doc.id);
                const isActive = idx === mentionIdx;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onMouseEnter={() => setMentionIdx(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleInsertMention({ id: doc.id, name: doc.name, spaceId: doc.spaceId });
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors',
                      isActive ? 'bg-primary/12 text-foreground' : 'hover:bg-muted/60 text-foreground/90'
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className={cn('h-3.5 w-3.5 shrink-0', isActive ? 'text-primary' : 'text-muted-foreground')} />
                      <span className="truncate font-medium">{doc.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {doc.spaceId && (
                        <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {doc.spaceId}
                        </span>
                      )}
                      {doc.chunks > 0 && (
                        <span className="hidden sm:inline text-[10px] text-muted-foreground/75 tabular-nums">
                          {doc.chunks} ch
                        </span>
                      )}
                      {alreadyAdded && <Check className="h-3.5 w-3.5 text-primary" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {(mentionedDocs.length > 0 || selectedTag !== 'all' || attachedFiles.length > 0) && (
        <div className="flex flex-wrap gap-1.5 px-3.5 pt-3">
          {mentionedDocs.map((doc) => (
            <Badge
              key={doc.id}
              className="gap-1.5 pr-1 font-normal rounded-full bg-primary/10 text-primary border border-primary/25 hover:bg-primary/15"
            >
              <AtSign className="h-3 w-3 shrink-0" />
              <span className="max-w-[200px] truncate font-medium">{doc.name}</span>
              {doc.spaceId && (
                <span className="hidden sm:inline font-mono text-[10px] opacity-70">{doc.spaceId}</span>
              )}
              <button
                type="button"
                onClick={() => handleRemoveMention(doc)}
                className="rounded-full p-0.5 hover:bg-primary/20"
                aria-label={`Remove @${doc.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
          {selectedTag !== 'all' && (
            <Badge variant="secondary" className="gap-1 pr-1 font-normal rounded-lg">
              <Tag className="h-3 w-3 shrink-0" />
              <span>#{selectedTag}</span>
              <button
                type="button"
                onClick={() => setSelectedTag('all')}
                className="rounded-full p-0.5 hover:bg-muted"
                aria-label="Clear tag filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {attachedFiles.map((file, i) => (
            <Badge key={i} variant="secondary" className="gap-1.5 pr-1 font-normal rounded-lg">
              <Paperclip className="h-3 w-3" />
              <span className="max-w-[160px] truncate">{file.name}</span>
              <button
                type="button"
                onClick={() => setAttachedFiles((prev) => prev.filter((_, idx) => idx !== i))}
                className="rounded-full p-0.5 hover:bg-muted"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.csv,.tsv,.tex,.txt,.md,.json"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length) setAttachedFiles((prev) => [...prev, ...files]);
          e.target.value = '';
        }}
      />

      <Textarea
        ref={textareaRef}
        value={input}
        onChange={(e) => {
          const val = e.target.value;
          setInput(val);
          updateMentionFromText(val, e.target.selectionStart ?? val.length);
        }}
        onClick={(e) => {
          const el = e.currentTarget;
          updateMentionFromText(el.value, el.selectionStart ?? el.value.length);
        }}
        onKeyDown={(e) => {
          if (mentionTrigger) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setMentionIdx((i) => (mentionCandidates.length ? (i + 1) % mentionCandidates.length : 0));
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setMentionIdx((i) =>
                mentionCandidates.length ? (i - 1 + mentionCandidates.length) % mentionCandidates.length : 0
              );
              return;
            }
            if ((e.key === 'Enter' || e.key === 'Tab') && mentionCandidates.length > 0) {
              e.preventDefault();
              const chosen = mentionCandidates[mentionIdx] || mentionCandidates[0];
              if (chosen) {
                handleInsertMention({ id: chosen.id, name: chosen.name, spaceId: chosen.spaceId });
              }
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              setMentionTrigger(null);
              return;
            }
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
          }
        }}
        placeholder="Ask Atlas anything... (type @ to mention a document)"
        rows={messages.length === 0 ? 2 : 1}
        disabled={isStreaming}
        className="min-h-[52px] max-h-40 resize-none border-0 bg-transparent px-4 pt-3.5 pb-1.5 text-[14.5px] placeholder:text-muted-foreground/65 shadow-none focus-visible:ring-0"
      />

      {/* Controls Row Below Input */}
      <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {/* Attach File */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-xl shrink-0 text-muted-foreground hover:text-foreground hover:bg-muted/80"
            disabled={isStreaming}
            onClick={() => fileInputRef.current?.click()}
            title="Attach image or file"
            aria-label="Attach image or file"
          >
            <Paperclip className="h-4 w-4" />
          </Button>

          {/* Quick @ Document Mention Trigger */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              'h-8 w-8 rounded-xl shrink-0 hover:bg-muted/80',
              mentionTrigger || mentionedDocs.length > 0
                ? 'text-primary bg-primary/10'
                : 'text-muted-foreground hover:text-foreground'
            )}
            disabled={isStreaming}
            onClick={handleTriggerMentionButton}
            title="Mention a document (@)"
            aria-label="Mention a document"
          >
            <AtSign className="h-4 w-4" />
          </Button>

          {/* Knowledge Space Selector */}
          <Select value={selectedSpace} onValueChange={setSelectedSpace} disabled={isStreaming}>
            <SelectTrigger
              className="h-8 w-auto max-w-[145px] sm:max-w-[170px] gap-1.5 rounded-xl border border-border/60 bg-muted/50 hover:bg-muted px-2.5 text-xs font-medium shadow-none focus:ring-0 transition-colors"
              title="Choose which Knowledge Spaces to search for the next message"
            >
              <FolderLock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Spaces ({readableSpaces.length})</SelectItem>
              {readableSpaces.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Optional Tag Scope Filter */}
          {availableTags.length > 0 && (
            <Select value={selectedTag} onValueChange={setSelectedTag} disabled={isStreaming}>
              <SelectTrigger
                className="h-8 w-auto max-w-[120px] gap-1 rounded-xl border border-border/60 bg-muted/50 hover:bg-muted px-2.5 text-xs font-medium shadow-none focus:ring-0 transition-colors"
                title="Filter search by document tag"
              >
                <Tag className="h-3 w-3 shrink-0 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Tags</SelectItem>
                {availableTags.map((t) => (
                  <SelectItem key={t} value={t}>
                    #{t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Retrieval Method Popup Trigger */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isStreaming}
            onClick={() => setModeGuideOpen(true)}
            className="h-8 gap-1.5 rounded-xl border border-border/60 bg-muted/50 hover:bg-muted px-2.5 text-xs font-medium transition-colors"
            title="Choose how Atlas searches your documents for the next message"
          >
            <ActiveModeIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate max-w-[105px] sm:max-w-none">{activeModeMeta.label}</span>
            <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
          </Button>

          {/* Chat Model Selector (Searchable + Live Re-fetch) */}
          {availableModels.length > 0 && (
            <ChatModelPicker
              value={activeModel}
              defaultModel={defaultModel}
              models={availableModels}
              providerLabel={chatModelsData?.providerLabel || 'Active Provider'}
              disabled={isStreaming}
              refreshing={refreshChatModels.isPending}
              onSelect={setSelectedModel}
              onRefresh={async () => {
                try {
                  const res = await refreshChatModels.mutateAsync();
                  toast.success(
                    res.message || `Loaded ${res.models.length} models from ${res.providerLabel}`
                  );
                } catch (err) {
                  toast.error('Failed to fetch models', {
                    description: err instanceof Error ? err.message : 'Check provider credentials in Settings',
                  });
                }
              }}
            />
          )}
        </div>

        {/* Send / Stop */}
        {isStreaming ? (
          <Button
            type="button"
            variant="destructive"
            size="icon"
            className="h-9 w-9 rounded-xl shrink-0 shadow-sm"
            onClick={handleStop}
            aria-label="Stop"
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
        ) : (
          <Button
            type="button"
            size="icon"
            className="h-9 w-9 rounded-xl shrink-0 shadow-sm transition-transform active:scale-95"
            disabled={!input.trim()}
            onClick={handleSend}
            aria-label="Send"
          >
            <ArrowUp className="h-4 w-4 stroke-[2.4]" />
          </Button>
        )}
      </div>
    </div>
  );

  const isEmptyState = messages.length === 0;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background atlas-chat-canvas">
      {/* Quiet, Uncluttered Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 sm:px-6 bg-background/80 backdrop-blur-md">
        <div className="flex items-center gap-2 min-w-0">
          {/* Unified Slide-Over History Drawer (works cleanly on Desktop & Mobile — no wasted double sidebar!) */}
          <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
            <SheetTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 rounded-xl border-border/70 bg-card/80 px-2.5 text-xs font-medium shadow-none hover:bg-muted/70"
                aria-label="Conversation history"
              >
                <History className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="hidden sm:inline">History</span>
                {convList && convList.length > 0 && (
                  <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-mono rounded-full">
                    {convList.length}
                  </Badge>
                )}
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-80 p-0">
              <SheetHeader className="px-4 py-3.5 border-b border-border/70 text-left">
                <SheetTitle className="text-sm font-semibold">Conversations</SheetTitle>
              </SheetHeader>
              {historyListContent}
            </SheetContent>
          </Sheet>

          {!isEmptyState && (
            <div className="flex items-center gap-2 min-w-0 pl-1">
              <span className="text-sm font-medium truncate">
                {activeConv?.title || 'Current Chat'}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!isEmptyState && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 rounded-xl border-border/70 bg-card/80 px-2.5 text-xs font-medium"
              onClick={handleNewChat}
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New Chat</span>
            </Button>
          )}
          <BackgroundJobsChip />
          <DocsGuideButton />
          <PwaInstallButton />
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden h-8 w-8 rounded-xl text-muted-foreground hover:text-destructive"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Main Workspace: Centered Editorial Hero (Empty) OR Flowing Conversation */}
      {isEmptyState ? (
        <div className="flex-1 overflow-y-auto atlas-hero-bg px-4 sm:px-6 py-8 sm:py-12">
          <div className={cn('mx-auto flex min-h-full flex-col items-center justify-center', heroWidthClass)}>
            <div className="w-full space-y-6 atlas-fade-up">
              {/* Hero Brand & Greeting */}
              <div className="flex flex-col items-center text-center space-y-3">
                <div className="rounded-3xl p-1.5 bg-primary/[0.06] ring-1 ring-primary/15 shadow-sm">
                  <AtlasLogo size="xl" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="font-display text-3xl sm:text-[38px] leading-[1.15] font-semibold tracking-[-0.03em] text-foreground">
                    {getGreeting()}, {user?.displayName || 'there'}
                  </h1>
                  <p className="text-sm text-muted-foreground max-w-md mx-auto">
                    Explore answers grounded in your authorized Knowledge Spaces.
                  </p>
                </div>

                {/* Interactive Knowledge Space Filter Pills */}
                {readableSpaces.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSelectedSpace('all')}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all border',
                        selectedSpace === 'all'
                          ? 'border-primary/40 bg-primary/10 text-primary shadow-sm'
                          : 'border-border/70 bg-card/70 text-muted-foreground hover:text-foreground hover:bg-card'
                      )}
                    >
                      All Spaces ({readableSpaces.length})
                    </button>
                    {readableSpaces.map((s) => {
                      const active = selectedSpace === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSelectedSpace(active ? 'all' : s.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all border',
                            active
                              ? 'border-primary/40 bg-primary/10 text-primary shadow-sm'
                              : 'border-border/70 bg-card/70 text-muted-foreground hover:text-foreground hover:bg-card'
                          )}
                        >
                          <FolderLock className="h-3 w-3 opacity-75" />
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Centered Elevated Composer */}
              {composerCard}

              {/* 2×2 Refined Starter Prompt Bento Cards */}
              {appearance.showStarterCards && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {STARTER_CARDS.map((card, idx) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.title}
                        type="button"
                        onClick={() => setInput(card.prompt)}
                        style={{ animationDelay: `${80 + idx * 55}ms` }}
                        className="atlas-fade-up group flex items-start gap-3 rounded-2xl border border-border/75 bg-card/85 hover:bg-card p-3.5 text-left transition-all duration-200 ease-spring hover:border-primary/40 hover:shadow-lg hover:shadow-primary/[0.06] hover:-translate-y-0.5 active:scale-[0.99]"
                      >
                        <div className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-110', card.accent)}>
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors">
                            {card.title}
                          </div>
                          <p className="text-[11.5px] text-muted-foreground line-clamp-2 leading-snug">
                            {card.prompt}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Active Conversation Thread */}
          <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-5">
            <div className={cn('mx-auto space-y-6', chatWidthClass)}>
              {messages.map((m, idx) => {
                const prevUser =
                  m.role === 'assistant'
                    ? [...messages.slice(0, idx)].reverse().find((x) => x.role === 'user')?.content || ''
                    : '';
                return (
                  <MessageItem
                    key={m.id}
                    message={m}
                    previousUserQuery={prevUser}
                    canInteract={!isStreaming && idx === messages.length - 1}
                    onCopy={handleCopy}
                    onInspectCitation={setInspectedCitation}
                    onSelectPrompt={(prompt) => handleSend(prompt)}
                    onFeedback={handleFeedback}
                  />
                );
              })}
              <div ref={bottomRef} />
            </div>
          </div>

          {/* Docked Floating Composer */}
          <div className="shrink-0 bg-gradient-to-t from-background via-background/95 to-transparent px-3 sm:px-6 pb-3 pt-2">
            <div className={cn('mx-auto', chatWidthClass)}>{composerCard}</div>
          </div>
        </>
      )}

        {/* Layman-Friendly Retrieval Method Selector Dialog */}
        <Dialog open={modeGuideOpen} onOpenChange={setModeGuideOpen}>
          <DialogContent className="max-w-xl max-h-[85vh] flex flex-col p-0 gap-0 overflow-hidden">
            <DialogHeader className="px-5 pt-5 pb-3 border-b text-left">
              <DialogTitle className="flex items-center gap-2 text-base">
                <Compass className="h-4 w-4 text-primary" />
                Choose Retrieval Method
              </DialogTitle>
              <DialogDescription className="text-xs">
                Pick how ATLAS searches your documents for your <strong>next message</strong>. You can switch anytime mid-conversation.
              </DialogDescription>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
              {QUERY_MODE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const isSelected = queryMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setQueryMode(opt.value);
                      setModeGuideOpen(false);
                    }}
                    className={cn(
                      'w-full text-left rounded-xl border p-3 transition-colors flex items-start gap-3',
                      isSelected
                        ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                        : 'bg-card hover:bg-muted/50'
                    )}
                  >
                    <div
                      className={cn(
                        'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                        isSelected
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-muted/60 text-muted-foreground'
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold">{opt.label}</span>
                        {opt.badge && (
                          <Badge
                            variant={isSelected ? 'default' : 'secondary'}
                            className="text-[10px] px-1.5 py-0 font-medium"
                          >
                            {opt.badge}
                          </Badge>
                        )}
                        <span className="text-[11px] text-muted-foreground">· {opt.shortHint}</span>
                        {isSelected && <Check className="h-4 w-4 text-primary ml-auto shrink-0" />}
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {opt.plainExplanation}
                      </p>
                      <p className="text-[11px] text-foreground/90 leading-snug pt-0.5">
                        <span className="font-semibold text-primary">Best for: </span>
                        {opt.bestFor}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </DialogContent>
        </Dialog>

        {/* Right-Side Enterprise Source Preview Drawer */}
        <Sheet open={Boolean(inspectedCitation)} onOpenChange={(open) => !open && setInspectedCitation(null)}>
          <SheetContent side="right" className="w-full sm:max-w-lg flex flex-col p-0">
            {inspectedCitation && (
              <>
                <SheetHeader className="px-5 py-4 border-b text-left space-y-1.5">
                  <div className="flex items-center justify-between gap-2 pr-6">
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge variant="secondary" className="font-mono text-xs shrink-0">
                        [{inspectedCitation.index}]
                      </Badge>
                      <SheetTitle className="text-sm truncate">{inspectedCitation.source}</SheetTitle>
                    </div>
                    {inspectedCitation.documentId && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 rounded-lg text-[11px] px-2 shrink-0"
                        onClick={() => {
                          const docId = inspectedCitation.documentId!;
                          const chunkIdx = inspectedCitation.chunkIndex;
                          setInspectedCitation(null);
                          setViewerTarget({ id: docId, chunkIndex: chunkIdx });
                        }}
                      >
                        <ExternalLink className="mr-1 h-3 w-3" />
                        Open Doc
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {inspectedCitation.spaceId && (
                      <Badge variant="outline" className="gap-1 font-mono text-[10px]">
                        <FolderLock className="h-3 w-3" />
                        {inspectedCitation.spaceId}
                      </Badge>
                    )}
                    {typeof inspectedCitation.chunkIndex === 'number' && (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        Chunk #{inspectedCitation.chunkIndex}
                      </Badge>
                    )}
                    {typeof inspectedCitation.finalScore === 'number' && inspectedCitation.finalScore > 0 && (
                      <Badge className="font-mono text-[10px]">
                        Match {Math.round(inspectedCitation.finalScore * 100)}%
                      </Badge>
                    )}
                    {typeof inspectedCitation.rerankScore === 'number' && inspectedCitation.rerankScore > 0 && (
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        Rerank {Math.round(inspectedCitation.rerankScore * 100)}%
                      </Badge>
                    )}
                    <Badge variant="outline" className="font-mono text-[10px]">
                      Vec {Math.round(inspectedCitation.similarity * 100)}%
                    </Badge>
                    {typeof inspectedCitation.bm25Score === 'number' && inspectedCitation.bm25Score > 0 && (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        BM25 {inspectedCitation.bm25Score.toFixed(2)}
                      </Badge>
                    )}
                  </div>
                </SheetHeader>

                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-primary">Retrieved Passage</div>
                    <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-sm leading-relaxed whitespace-pre-wrap">
                      {inspectedCitation.fullContent || inspectedCitation.content}
                    </div>
                  </div>

                  {/* Surrounding Context from Document Chunks */}
                  {inspectedCitation.documentId && (
                    <div className="space-y-2 pt-2 border-t">
                      <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                        <span>Surrounding Document Context</span>
                        {loadingDocChunks && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      </div>
                      {inspectedDocChunks && inspectedDocChunks.chunks.length > 0 ? (
                        <div className="space-y-2">
                          {inspectedDocChunks.chunks
                            .filter((ch) =>
                              typeof inspectedCitation.chunkIndex === 'number'
                                ? Math.abs(ch.chunkIndex - inspectedCitation.chunkIndex) === 1
                                : false
                            )
                            .map((neighbor) => (
                              <div key={neighbor.id} className="rounded-lg border bg-muted/30 p-3 text-xs space-y-1">
                                <div className="font-mono text-[10px] text-muted-foreground">
                                  {neighbor.chunkIndex < (inspectedCitation.chunkIndex ?? 0)
                                    ? `Previous · Chunk #${neighbor.chunkIndex}`
                                    : `Next · Chunk #${neighbor.chunkIndex}`}
                                </div>
                                <p className="text-muted-foreground leading-relaxed whitespace-pre-wrap">
                                  {neighbor.content}
                                </p>
                              </div>
                            ))}
                          {typeof inspectedCitation.chunkIndex !== 'number' && (
                            <p className="text-xs text-muted-foreground">
                              {inspectedDocChunks.totalChunks} total chunk(s) indexed in this document.
                            </p>
                          )}
                        </div>
                      ) : (
                        !loadingDocChunks && (
                          <p className="text-xs text-muted-foreground">
                            No neighboring chunks available for this snippet.
                          </p>
                        )
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </SheetContent>
        </Sheet>

        {/* Full In-App Document Viewer launched straight from Citations */}
        <DocumentViewerSheet
          documentId={viewerTarget?.id || null}
          initialTab={typeof viewerTarget?.chunkIndex === 'number' ? 'chunks' : 'preview'}
          highlightChunkIndex={viewerTarget?.chunkIndex ?? null}
          onClose={() => setViewerTarget(null)}
        />
    </div>
  );
}
