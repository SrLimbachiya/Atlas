/**
 * Dynamic Rich Answer Renderer for ATLAS
 *
 * Renders grounded Markdown (with callouts, tables, clean bullet lists & clickable inline citations)
 * alongside optional structured visual blocks emitted by Atlas:
 *   - ```atlas-metrics   -> KPI / headline figure cards
 *   - ```atlas-chart     -> Proportional horizontal bar comparison chart
 *   - ```atlas-clarify   -> Interactive clarifying question card with 1-click scope/disambiguation options
 *   - ```atlas-followups -> Subtle clickable follow-up question chips
 */

import { useMemo } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import {
  ArrowRight,
  BarChart3,
  CornerDownRight,
  HelpCircle,
  Loader2,
  Sparkles,
} from 'lucide-react';
import type { Citation } from '@/lib/types';
import { cn } from '@/lib/utils';

export type VisualTone = 'default' | 'info' | 'success' | 'warn' | 'danger';

interface MetricItem {
  label: string;
  value: string;
  detail?: string;
  tone?: VisualTone;
}

interface ChartData {
  title?: string;
  unit?: string;
  items: Array<{
    label: string;
    value: number;
    tone?: VisualTone;
  }>;
}

interface ClarifyData {
  question: string;
  options: Array<{
    label: string;
    prompt: string;
    description?: string;
  }>;
}

type Segment =
  | { kind: 'markdown'; text: string }
  | { kind: 'metrics'; items: MetricItem[] }
  | { kind: 'chart'; data: ChartData }
  | { kind: 'clarify'; data: ClarifyData }
  | { kind: 'followups'; items: string[] }
  | { kind: 'pending'; blockType: string };

const BLOCK_REGEX = /```(atlas-(?:metrics|chart|clarify|followups))\s*\n([\s\S]*?)```/gi;
const PENDING_TAIL_REGEX = /```(atlas-(?:metrics|chart|clarify|followups))[\s\S]*$/i;

function normalizeTone(raw?: string): VisualTone {
  const t = (raw || '').toLowerCase();
  if (t === 'info' || t === 'success' || t === 'warn' || t === 'warning' || t === 'danger' || t === 'error') {
    if (t === 'warning') return 'warn';
    if (t === 'error') return 'danger';
    return t as VisualTone;
  }
  return 'default';
}

function tryParseJson(raw: string): any | null {
  try {
    return JSON.parse(raw.trim());
  } catch {
    return null;
  }
}

export function parseRichSegments(content: string, isStreaming = false): Segment[] {
  if (!content) return [];

  let working = content;
  let pendingBlockType: string | null = null;

  // Hide incomplete trailing ```atlas-* block while streaming so raw JSON never flickers
  if (isStreaming) {
    const stripped = working.replace(BLOCK_REGEX, '');
    const tailMatch = stripped.match(PENDING_TAIL_REGEX);
    if (tailMatch) {
      pendingBlockType = tailMatch[1].toLowerCase();
      const idx = working.lastIndexOf('```' + tailMatch[1]);
      if (idx >= 0) {
        working = working.slice(0, idx);
      }
    }
  }

  const segments: Segment[] = [];
  let lastIndex = 0;
  BLOCK_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = BLOCK_REGEX.exec(working)) !== null) {
    const before = working.slice(lastIndex, match.index).trim();
    if (before) {
      segments.push({ kind: 'markdown', text: before });
    }

    const blockType = match[1].toLowerCase();
    const rawBody = match[2];
    const parsed = tryParseJson(rawBody);

    if (blockType === 'atlas-metrics' && Array.isArray(parsed)) {
      const items: MetricItem[] = parsed
        .filter((x) => x && (x.label || x.value !== undefined))
        .slice(0, 6)
        .map((x) => ({
          label: String(x.label || ''),
          value: String(x.value ?? ''),
          detail: x.detail ? String(x.detail) : undefined,
          tone: normalizeTone(x.tone),
        }));
      if (items.length > 0) segments.push({ kind: 'metrics', items });
    } else if (blockType === 'atlas-chart' && parsed && Array.isArray(parsed.items)) {
      const items = parsed.items
        .filter((x: any) => x && x.label !== undefined && !Number.isNaN(Number(x.value)))
        .slice(0, 12)
        .map((x: any) => ({
          label: String(x.label),
          value: Number(x.value),
          tone: normalizeTone(x.tone),
        }));
      if (items.length > 0) {
        segments.push({
          kind: 'chart',
          data: {
            title: parsed.title ? String(parsed.title) : undefined,
            unit: parsed.unit ? String(parsed.unit) : undefined,
            items,
          },
        });
      }
    } else if (blockType === 'atlas-clarify' && parsed && Array.isArray(parsed.options)) {
      const options = parsed.options
        .filter((o: any) => o && (typeof o === 'string' || o.label || o.prompt))
        .slice(0, 6)
        .map((o: any) =>
          typeof o === 'string'
            ? { label: o, prompt: o }
            : {
                label: String(o.label || o.prompt),
                prompt: String(o.prompt || o.label),
                description: o.description ? String(o.description) : undefined,
              }
        );
      if (options.length > 0) {
        segments.push({
          kind: 'clarify',
          data: {
            question: String(parsed.question || 'Which option would you like me to focus on?'),
            options,
          },
        });
      }
    } else if (blockType === 'atlas-followups' && Array.isArray(parsed)) {
      const items = parsed
        .map((x) => (typeof x === 'string' ? x.trim() : String(x?.prompt || x?.label || '').trim()))
        .filter(Boolean)
        .slice(0, 4);
      if (items.length > 0) segments.push({ kind: 'followups', items });
    }

    lastIndex = match.index + match[0].length;
  }

  const tail = working.slice(lastIndex).trim();
  if (tail) {
    segments.push({ kind: 'markdown', text: tail });
  }

  if (pendingBlockType) {
    segments.push({ kind: 'pending', blockType: pendingBlockType });
  }

  return segments;
}

const CALLOUT_META: Record<string, { label: string; cls: string }> = {
  NOTE: { label: 'Note', cls: 'atlas-callout-note' },
  TIP: { label: 'Tip', cls: 'atlas-callout-tip' },
  IMPORTANT: { label: 'Important', cls: 'atlas-callout-important' },
  WARNING: { label: 'Warning', cls: 'atlas-callout-warning' },
  CAUTION: { label: 'Caution', cls: 'atlas-callout-caution' },
};

function renderMarkdownWithCitations(text: string, citations?: Citation[]): string {
  const rawHtml = marked.parse(text || '', { breaks: true });
  let safe = DOMPurify.sanitize(typeof rawHtml === 'string' ? rawHtml : '');

  // Transform GitHub-style alert blockquotes (> [!NOTE], > [!WARNING], etc.)
  safe = safe.replace(
    /<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:<br\s*\/?>|\s)*([\s\S]*?)<\/p>([\s\S]*?)<\/blockquote>/gi,
    (_m, typeRaw: string, firstBody: string, rest: string) => {
      const key = typeRaw.toUpperCase();
      const meta = CALLOUT_META[key] || CALLOUT_META.NOTE;
      return `<div class="atlas-callout ${meta.cls}"><div class="atlas-callout-title">${meta.label}</div><div class="atlas-callout-body"><p>${firstBody}</p>${rest}</div></div>`;
    }
  );

  // Convert inline [1], [2] references into quiet interactive buttons
  if (citations && citations.length > 0) {
    const validIndices = new Set(citations.map((c) => c.index));
    safe = safe.replace(/\[(\d+)\]/g, (match, numStr) => {
      const num = Number(numStr);
      if (!validIndices.has(num)) return match;
      return `<button type="button" data-cite-idx="${num}" class="inline-flex items-center align-baseline mx-0.5 px-1 py-0 rounded bg-primary/10 text-primary/90 hover:bg-primary hover:text-primary-foreground font-mono text-[10px] font-medium cursor-pointer transition-colors" title="Inspect source [${num}]">${num}</button>`;
    });
  }

  return safe;
}

const TONE_CARD_STYLES: Record<VisualTone, string> = {
  default: 'border-border/70 bg-muted/25',
  info: 'border-sky-500/30 bg-sky-500/[0.06]',
  success: 'border-emerald-500/30 bg-emerald-500/[0.06]',
  warn: 'border-amber-500/35 bg-amber-500/[0.07]',
  danger: 'border-rose-500/35 bg-rose-500/[0.07]',
};

const TONE_VALUE_STYLES: Record<VisualTone, string> = {
  default: 'text-foreground',
  info: 'text-sky-600 dark:text-sky-400',
  success: 'text-emerald-600 dark:text-emerald-400',
  warn: 'text-amber-600 dark:text-amber-400',
  danger: 'text-rose-600 dark:text-rose-400',
};

const TONE_BAR_STYLES: Record<VisualTone, string> = {
  default: 'bg-primary',
  info: 'bg-sky-500',
  success: 'bg-emerald-500',
  warn: 'bg-amber-500',
  danger: 'bg-rose-500',
};

export function RichAnswerRenderer({
  content,
  citations,
  isStreaming = false,
  interactive = true,
  onInspectCitation,
  onSelectPrompt,
}: {
  content: string;
  citations?: Citation[];
  isStreaming?: boolean;
  interactive?: boolean;
  onInspectCitation: (citation: Citation) => void;
  onSelectPrompt?: (prompt: string) => void;
}) {
  const segments = useMemo(() => parseRichSegments(content, isStreaming), [content, isStreaming]);

  const handleProseClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-cite-idx]');
    if (!target || !citations) return;
    const idx = Number(target.dataset.citeIdx);
    const match = citations.find((c) => c.index === idx);
    if (match) onInspectCitation(match);
  };

  return (
    <div className="space-y-3">
      {segments.map((seg, i) => {
        if (seg.kind === 'markdown') {
          return (
            <div
              key={i}
              className="atlas-prose"
              onClick={handleProseClick}
              dangerouslySetInnerHTML={{ __html: renderMarkdownWithCitations(seg.text, citations) }}
            />
          );
        }

        if (seg.kind === 'metrics') {
          const cols =
            seg.items.length === 1
              ? 'grid-cols-1'
              : seg.items.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
          return (
            <div key={i} className={cn('grid gap-2', cols)}>
              {seg.items.map((m, idx) => {
                const tone = m.tone || 'default';
                return (
                  <div
                    key={idx}
                    className={cn(
                      'rounded-xl border px-3 py-2.5 transition-colors',
                      TONE_CARD_STYLES[tone]
                    )}
                  >
                    <div className="text-[11px] font-medium text-muted-foreground truncate">
                      {m.label}
                    </div>
                    <div
                      className={cn(
                        'mt-0.5 text-lg font-semibold tracking-tight tabular-nums leading-snug',
                        TONE_VALUE_STYLES[tone]
                      )}
                    >
                      {m.value}
                    </div>
                    {m.detail && (
                      <div
                        className="mt-0.5 text-[11px] text-muted-foreground/85 leading-snug"
                        onClick={handleProseClick}
                        dangerouslySetInnerHTML={{
                          __html: renderMarkdownWithCitations(m.detail, citations).replace(
                            /^<p>([\s\S]*)<\/p>\s*$/,
                            '$1'
                          ),
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          );
        }

        if (seg.kind === 'chart') {
          const maxVal = Math.max(...seg.data.items.map((x) => Math.abs(x.value)), 1);
          const totalVal = seg.data.items.reduce((sum, x) => sum + Math.max(0, x.value), 0);
          return (
            <div key={i} className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2.5">
              {seg.data.title && (
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <BarChart3 className="h-3.5 w-3.5 text-primary/80" />
                    {seg.data.title}
                  </span>
                  {seg.data.unit && (
                    <span className="text-[10px] font-mono text-muted-foreground">
                      {seg.data.unit}
                    </span>
                  )}
                </div>
              )}
              <div className="space-y-2">
                {seg.data.items.map((item, idx) => {
                  const pct = Math.max(4, Math.round((Math.abs(item.value) / maxVal) * 100));
                  const share =
                    totalVal > 0 ? Math.round((Math.max(0, item.value) / totalVal) * 100) : null;
                  const tone = item.tone || 'default';
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="text-foreground/90 truncate">{item.label}</span>
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground shrink-0">
                          <span className="font-semibold text-foreground">{item.value}</span>
                          {seg.data.unit ? ` ${seg.data.unit}` : ''}
                          {share !== null && seg.data.items.length > 1 ? ` · ${share}%` : ''}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted/70">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all duration-500',
                            TONE_BAR_STYLES[tone]
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }

        if (seg.kind === 'clarify') {
          return (
            <div
              key={i}
              className="rounded-xl border border-primary/30 bg-primary/[0.045] p-3 space-y-2.5"
            >
              <div className="flex items-start gap-2">
                <HelpCircle className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-primary/85">
                    Clarify to narrow down
                  </div>
                  <p className="text-xs font-medium text-foreground mt-0.5 leading-relaxed">
                    {seg.data.question}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 pl-6">
                {seg.data.options.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={!interactive || !onSelectPrompt}
                    onClick={() => onSelectPrompt?.(opt.prompt)}
                    title={opt.prompt}
                    className="group inline-flex items-center gap-1.5 rounded-xl border border-border/70 bg-background/90 hover:border-primary/50 hover:bg-primary/10 px-2.5 py-1.5 text-left text-xs font-medium text-foreground transition-all disabled:opacity-55 disabled:pointer-events-none"
                  >
                    <span>{opt.label}</span>
                    <ArrowRight className="h-3 w-3 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          );
        }

        if (seg.kind === 'followups') {
          return (
            <div key={i} className="pt-1 border-t border-border/50 space-y-1.5">
              <div className="inline-flex items-center gap-1 text-[11px] text-muted-foreground/75">
                <Sparkles className="h-3 w-3 text-primary/70" />
                <span>Explore further</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {seg.items.map((prompt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={!interactive || !onSelectPrompt}
                    onClick={() => onSelectPrompt?.(prompt)}
                    className="group inline-flex items-center gap-1.5 rounded-full border border-border/55 bg-muted/25 hover:bg-muted/65 hover:border-primary/40 px-2.5 py-1 text-[11.5px] text-muted-foreground hover:text-foreground transition-colors text-left disabled:opacity-55 disabled:pointer-events-none"
                  >
                    <CornerDownRight className="h-3 w-3 shrink-0 opacity-60 group-hover:text-primary group-hover:opacity-100" />
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        }

        if (seg.kind === 'pending') {
          const label =
            seg.blockType === 'atlas-clarify'
              ? 'Preparing clarifying options...'
              : seg.blockType === 'atlas-chart'
                ? 'Building breakdown chart...'
                : seg.blockType === 'atlas-metrics'
                  ? 'Formatting key metrics...'
                  : 'Preparing follow-up suggestions...';
          return (
            <div
              key={i}
              className="inline-flex items-center gap-1.5 rounded-full border border-border/50 bg-muted/30 px-2.5 py-1 text-[11px] text-muted-foreground"
            >
              <Loader2 className="h-3 w-3 animate-spin text-primary" />
              <span>{label}</span>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
