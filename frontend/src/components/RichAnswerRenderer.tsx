/**
 * Atlas Dynamic Rich Answer Renderer
 *
 * Composes native, accent-aware interactive components directly inside grounded answers:
 *   - Markdown prose (callouts, tables, bold-lead lists, clickable inline citations)
 *   - ```atlas-metrics   -> KPI stat cards with optional trend/status badges
 *   - ```atlas-chart     -> Proportional horizontal bar chart OR interactive SVG donut ring chart
 *   - ```atlas-table     -> Interactive sortable & searchable data table with semantic badges & CSV copy
 *   - ```atlas-steps     -> Visual timeline / ordered workflow / remediation checklist
 *   - ```atlas-clarify   -> Interactive clarifying question card with 1-click scope options
 *   - ```atlas-followups -> Subtle 1-click drill-down chips
 */

import { useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { toast } from 'sonner';
import {
  ArrowRight,
  ArrowUpDown,
  BarChart3,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  CornerDownRight,
  HelpCircle,
  ListChecks,
  Loader2,
  PieChart,
  Search,
  Sparkles,
  Table2,
} from 'lucide-react';
import type { Citation } from '@/lib/types';
import { cn } from '@/lib/utils';

export type VisualTone = 'default' | 'info' | 'success' | 'warn' | 'danger';

interface MetricItem {
  label: string;
  value: string;
  detail?: string;
  badge?: string;
  tone?: VisualTone;
}

interface ChartData {
  type?: 'bar' | 'donut';
  title?: string;
  unit?: string;
  items: Array<{
    label: string;
    value: number;
    tone?: VisualTone;
  }>;
}

interface TableData {
  title?: string;
  columns: string[];
  rows: string[][];
}

interface StepsData {
  title?: string;
  items: Array<{
    title: string;
    detail?: string;
    tag?: string;
    status?: 'done' | 'active' | 'warn' | 'pending';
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
  | { kind: 'table'; data: TableData }
  | { kind: 'steps'; data: StepsData }
  | { kind: 'clarify'; data: ClarifyData }
  | { kind: 'followups'; items: string[] }
  | { kind: 'pending'; blockType: string };

const BLOCK_REGEX = /```(atlas-(?:metrics|chart|table|steps|clarify|followups))\s*\n([\s\S]*?)```/gi;
const PENDING_TAIL_REGEX = /```(atlas-(?:metrics|chart|table|steps|clarify|followups))[\s\S]*$/i;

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
    if (before) segments.push({ kind: 'markdown', text: before });

    const blockType = match[1].toLowerCase();
    const parsed = tryParseJson(match[2]);

    if (blockType === 'atlas-metrics' && Array.isArray(parsed)) {
      const items: MetricItem[] = parsed
        .filter((x) => x && (x.label || x.value !== undefined))
        .slice(0, 6)
        .map((x) => ({
          label: String(x.label || ''),
          value: String(x.value ?? ''),
          detail: x.detail ? String(x.detail) : undefined,
          badge: x.badge || x.delta ? String(x.badge || x.delta) : undefined,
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
            type: parsed.type === 'donut' || parsed.type === 'pie' ? 'donut' : 'bar',
            title: parsed.title ? String(parsed.title) : undefined,
            unit: parsed.unit ? String(parsed.unit) : undefined,
            items,
          },
        });
      }
    } else if (blockType === 'atlas-table' && parsed && Array.isArray(parsed.columns) && Array.isArray(parsed.rows)) {
      const columns = parsed.columns.map((c: any) => String(c)).filter(Boolean).slice(0, 8);
      const rows = parsed.rows
        .filter((r: any) => Array.isArray(r))
        .slice(0, 50)
        .map((r: any[]) => columns.map((_: string, idx: number) => String(r[idx] ?? '')));
      if (columns.length > 0 && rows.length > 0) {
        segments.push({
          kind: 'table',
          data: {
            title: parsed.title ? String(parsed.title) : undefined,
            columns,
            rows,
          },
        });
      }
    } else if (blockType === 'atlas-steps' && parsed && (Array.isArray(parsed) || Array.isArray(parsed.items))) {
      const rawItems = Array.isArray(parsed) ? parsed : parsed.items;
      const items = rawItems
        .filter((s: any) => s && (typeof s === 'string' || s.title))
        .slice(0, 10)
        .map((s: any) =>
          typeof s === 'string'
            ? { title: s, status: 'pending' as const }
            : {
                title: String(s.title),
                detail: s.detail ? String(s.detail) : undefined,
                tag: s.tag || s.date ? String(s.tag || s.date) : undefined,
                status: (['done', 'active', 'warn', 'pending'].includes(String(s.status || '').toLowerCase())
                  ? String(s.status).toLowerCase()
                  : 'pending') as 'done' | 'active' | 'warn' | 'pending',
              }
        );
      if (items.length > 0) {
        segments.push({
          kind: 'steps',
          data: {
            title: !Array.isArray(parsed) && parsed.title ? String(parsed.title) : undefined,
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
  if (tail) segments.push({ kind: 'markdown', text: tail });
  if (pendingBlockType) segments.push({ kind: 'pending', blockType: pendingBlockType });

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

  safe = safe.replace(
    /<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:<br\s*\/?>|\s)*([\s\S]*?)<\/p>([\s\S]*?)<\/blockquote>/gi,
    (_m, typeRaw: string, firstBody: string, rest: string) => {
      const key = typeRaw.toUpperCase();
      const meta = CALLOUT_META[key] || CALLOUT_META.NOTE;
      return `<div class="atlas-callout ${meta.cls}"><div class="atlas-callout-title">${meta.label}</div><div class="atlas-callout-body"><p>${firstBody}</p>${rest}</div></div>`;
    }
  );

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
  default: 'border-border/75 bg-background/60',
  info: 'border-sky-500/30 bg-sky-500/[0.055]',
  success: 'border-emerald-500/30 bg-emerald-500/[0.055]',
  warn: 'border-amber-500/35 bg-amber-500/[0.065]',
  danger: 'border-rose-500/35 bg-rose-500/[0.065]',
};

const TONE_BADGE_STYLES: Record<VisualTone, string> = {
  default: 'bg-primary/10 text-primary border-primary/20',
  info: 'bg-sky-500/12 text-sky-600 dark:text-sky-400 border-sky-500/25',
  success: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
  warn: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/25',
  danger: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/25',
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

const DONUT_COLORS: Record<VisualTone, string> = {
  default: 'hsl(var(--primary))',
  info: '#0ea5e9',
  success: '#10b981',
  warn: '#f59e0b',
  danger: '#f43f5e',
};

const DONUT_FALLBACK_CYCLE = [
  'hsl(var(--primary))',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#f43f5e',
  '#8b5cf6',
];

function InteractiveDataTable({ data }: { data: TableData }) {
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [filter, setFilter] = useState('');

  const processedRows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    let rows = q
      ? data.rows.filter((r) => r.some((cell) => cell.toLowerCase().includes(q)))
      : [...data.rows];
    if (sortCol !== null) {
      rows.sort((a, b) => {
        const av = a[sortCol] ?? '';
        const bv = b[sortCol] ?? '';
        const an = Number(av.replace(/[^0-9.-]/g, ''));
        const bn = Number(bv.replace(/[^0-9.-]/g, ''));
        if (!Number.isNaN(an) && !Number.isNaN(bn) && av !== '' && bv !== '') {
          return sortAsc ? an - bn : bn - an;
        }
        return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    return rows;
  }, [data.rows, filter, sortCol, sortAsc]);

  const handleSort = (idx: number) => {
    if (sortCol === idx) {
      setSortAsc((a) => !a);
    } else {
      setSortCol(idx);
      setSortAsc(true);
    }
  };

  const handleCopyCsv = async () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = [data.columns.map(esc).join(','), ...processedRows.map((r) => r.map(esc).join(','))].join('\n');
    try {
      await navigator.clipboard.writeText(csv);
      toast.success('Copied table as CSV');
    } catch {
      toast.error('Failed to copy CSV');
    }
  };

  const renderCell = (cell: string) => {
    const low = cell.trim().toLowerCase();
    if (low === 'critical' || low === 'failed' || low === 'error') {
      return <span className="inline-flex rounded-md border border-rose-500/25 bg-rose-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-rose-600 dark:text-rose-400">{cell}</span>;
    }
    if (low === 'high' || low === 'warning' || low === 'warn' || low === 'medium') {
      return <span className="inline-flex rounded-md border border-amber-500/25 bg-amber-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-400">{cell}</span>;
    }
    if (low === 'low' || low === 'info' || low === 'active') {
      return <span className="inline-flex rounded-md border border-sky-500/25 bg-sky-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-sky-600 dark:text-sky-400">{cell}</span>;
    }
    if (low === 'pass' || low === 'passed' || low === 'done' || low === 'completed' || low === 'resolved' || low === 'enabled') {
      return <span className="inline-flex rounded-md border border-emerald-500/25 bg-emerald-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400">{cell}</span>;
    }
    return cell;
  };

  return (
    <div className="overflow-hidden rounded-xl border border-border/75 bg-background/60">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Table2 className="h-3.5 w-3.5 text-primary" />
          {data.title || 'Data Table'}
          <span className="rounded-full bg-muted px-1.5 py-0 font-mono text-[10px] font-normal text-muted-foreground">
            {processedRows.length}
          </span>
        </span>
        <div className="flex items-center gap-1.5">
          {data.rows.length >= 4 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter rows..."
                className="h-6 w-28 sm:w-36 rounded-lg border border-border/70 bg-background pl-6 pr-2 text-[11px] focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          )}
          <button
            type="button"
            onClick={handleCopyCsv}
            className="inline-flex h-6 items-center gap-1 rounded-lg border border-border/70 bg-background px-2 text-[10.5px] text-muted-foreground hover:text-foreground transition-colors"
            title="Copy table as CSV"
          >
            <Copy className="h-3 w-3" />
            <span className="hidden sm:inline">CSV</span>
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-border/60 bg-muted/20">
              {data.columns.map((col, idx) => (
                <th key={idx} className="px-3 py-2 text-left font-medium text-muted-foreground">
                  <button
                    type="button"
                    onClick={() => handleSort(idx)}
                    className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                  >
                    <span>{col}</span>
                    <ArrowUpDown className={cn('h-3 w-3 opacity-45', sortCol === idx && 'opacity-100 text-primary')} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {processedRows.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-muted/25 transition-colors">
                {row.map((cell, cIdx) => (
                  <td key={cIdx} className="px-3 py-2 text-foreground/90 align-top">
                    {renderCell(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function InteractiveChartCard({ data }: { data: ChartData }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const totalVal = data.items.reduce((sum, x) => sum + Math.max(0, x.value), 0);

  if (data.type === 'donut' && totalVal > 0) {
    const r = 44;
    const circumference = 2 * Math.PI * r;
    let accum = 0;

    return (
      <div className="rounded-xl border border-border/75 bg-background/60 p-3.5 space-y-3">
        {data.title && (
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-foreground">
            <span className="inline-flex items-center gap-1.5">
              <PieChart className="h-3.5 w-3.5 text-primary" />
              {data.title}
            </span>
            {data.unit && <span className="text-[10px] font-mono text-muted-foreground">{data.unit}</span>}
          </div>
        )}
        <div className="flex flex-col sm:flex-row items-center gap-4">
          <div className="relative h-28 w-28 shrink-0">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
              <circle cx="60" cy="60" r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth="14" />
              {data.items.map((item, idx) => {
                const frac = Math.max(0, item.value) / totalVal;
                const dash = frac * circumference;
                const offset = -accum * circumference;
                accum += frac;
                const color =
                  item.tone && item.tone !== 'default'
                    ? DONUT_COLORS[item.tone]
                    : DONUT_FALLBACK_CYCLE[idx % DONUT_FALLBACK_CYCLE.length];
                return (
                  <circle
                    key={idx}
                    cx="60"
                    cy="60"
                    r={r}
                    fill="none"
                    stroke={color}
                    strokeWidth={hoveredIdx === idx ? 17 : 14}
                    strokeDasharray={`${Math.max(1, dash - 1.5)} ${circumference}`}
                    strokeDashoffset={offset}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  />
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                {hoveredIdx !== null ? data.items[hoveredIdx].value : totalVal}
              </span>
              <span className="text-[9.5px] text-muted-foreground max-w-[68px] truncate">
                {hoveredIdx !== null ? data.items[hoveredIdx].label : data.unit || 'Total'}
              </span>
            </div>
          </div>

          <div className="flex-1 w-full space-y-1.5">
            {data.items.map((item, idx) => {
              const pct = Math.round((Math.max(0, item.value) / totalVal) * 100);
              const color =
                item.tone && item.tone !== 'default'
                  ? DONUT_COLORS[item.tone]
                  : DONUT_FALLBACK_CYCLE[idx % DONUT_FALLBACK_CYCLE.length];
              return (
                <div
                  key={idx}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors',
                    hoveredIdx === idx && 'bg-muted/60'
                  )}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                    <span className="truncate text-foreground/90">{item.label}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground shrink-0">
                    <span className="font-semibold text-foreground">{item.value}</span> · {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const maxVal = Math.max(...data.items.map((x) => Math.abs(x.value)), 1);
  return (
    <div className="rounded-xl border border-border/75 bg-background/60 p-3.5 space-y-2.5">
      {data.title && (
        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-foreground">
          <span className="inline-flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5 text-primary" />
            {data.title}
          </span>
          {data.unit && <span className="text-[10px] font-mono text-muted-foreground">{data.unit}</span>}
        </div>
      )}
      <div className="space-y-2">
        {data.items.map((item, idx) => {
          const pct = Math.max(4, Math.round((Math.abs(item.value) / maxVal) * 100));
          const share = totalVal > 0 ? Math.round((Math.max(0, item.value) / totalVal) * 100) : null;
          const tone = item.tone || 'default';
          return (
            <div key={idx} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-foreground/90 truncate">{item.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground shrink-0">
                  <span className="font-semibold text-foreground">{item.value}</span>
                  {data.unit ? ` ${data.unit}` : ''}
                  {share !== null && data.items.length > 1 ? ` · ${share}%` : ''}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted/70">
                <div
                  className={cn('h-full rounded-full transition-all duration-500', TONE_BAR_STYLES[tone])}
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
            <div key={i} className={cn('grid gap-2.5', cols)}>
              {seg.items.map((m, idx) => {
                const tone = m.tone || 'default';
                return (
                  <div
                    key={idx}
                    className={cn(
                      'rounded-xl border px-3.5 py-2.5 transition-colors',
                      TONE_CARD_STYLES[tone]
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-muted-foreground truncate">
                        {m.label}
                      </span>
                      {m.badge && (
                        <span
                          className={cn(
                            'rounded-full border px-1.5 py-0 text-[10px] font-medium shrink-0',
                            TONE_BADGE_STYLES[tone]
                          )}
                        >
                          {m.badge}
                        </span>
                      )}
                    </div>
                    <div
                      className={cn(
                        'mt-1 text-xl font-semibold tracking-tight tabular-nums leading-tight',
                        TONE_VALUE_STYLES[tone]
                      )}
                    >
                      {m.value}
                    </div>
                    {m.detail && (
                      <div
                        className="mt-1 text-[11px] text-muted-foreground/85 leading-snug"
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
          return <InteractiveChartCard key={i} data={seg.data} />;
        }

        if (seg.kind === 'table') {
          return <InteractiveDataTable key={i} data={seg.data} />;
        }

        if (seg.kind === 'steps') {
          return (
            <div key={i} className="rounded-xl border border-border/75 bg-background/60 p-3.5 space-y-2.5">
              {seg.data.title && (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <ListChecks className="h-3.5 w-3.5 text-primary" />
                  <span>{seg.data.title}</span>
                </div>
              )}
              <ol className="space-y-2.5">
                {seg.data.items.map((st, idx) => (
                  <li key={idx} className="relative flex gap-2.5 text-xs">
                    <div className="flex flex-col items-center">
                      <span
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold',
                          st.status === 'done'
                            ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                            : st.status === 'warn'
                              ? 'border-amber-500/35 bg-amber-500/12 text-amber-600 dark:text-amber-400'
                              : st.status === 'active'
                                ? 'border-primary/40 bg-primary/12 text-primary'
                                : 'border-border bg-muted/50 text-muted-foreground'
                        )}
                      >
                        {st.status === 'done' ? (
                          <Check className="h-3 w-3" />
                        ) : st.status === 'active' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : st.status === 'warn' ? (
                          '!'
                        ) : (
                          idx + 1
                        )}
                      </span>
                      {idx < seg.data.items.length - 1 && (
                        <span className="mt-1 w-px flex-1 bg-border/70 min-h-[12px]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 pb-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-foreground">{st.title}</span>
                        {st.tag && (
                          <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {st.tag}
                          </span>
                        )}
                      </div>
                      {st.detail && (
                        <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                          {st.detail}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          );
        }

        if (seg.kind === 'clarify') {
          return (
            <div
              key={i}
              className="rounded-xl border border-primary/30 bg-primary/[0.045] p-3.5 space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary mt-0.5">
                  <HelpCircle className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-primary/85">
                    Clarify to narrow down
                  </div>
                  <p className="text-xs font-medium text-foreground mt-0.5 leading-relaxed">
                    {seg.data.question}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 pl-8">
                {seg.data.options.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={!interactive || !onSelectPrompt}
                    onClick={() => onSelectPrompt?.(opt.prompt)}
                    title={opt.prompt}
                    className="group inline-flex items-center gap-1.5 rounded-xl border border-border/80 bg-card hover:border-primary/50 hover:bg-primary/10 px-3 py-1.5 text-left text-xs font-medium text-foreground shadow-sm transition-all disabled:opacity-55 disabled:pointer-events-none"
                  >
                    <Circle className="h-1.5 w-1.5 fill-primary/60 text-primary/60 shrink-0" />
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
            <div key={i} className="pt-1.5 border-t border-border/50 space-y-1.5">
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
                    className="group inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background/70 hover:bg-muted/70 hover:border-primary/40 px-2.5 py-1 text-[11.5px] text-muted-foreground hover:text-foreground transition-colors text-left disabled:opacity-55 disabled:pointer-events-none"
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
                ? 'Building chart...'
                : seg.blockType === 'atlas-table'
                  ? 'Building interactive table...'
                  : seg.blockType === 'atlas-steps'
                    ? 'Formatting timeline steps...'
                    : seg.blockType === 'atlas-metrics'
                      ? 'Formatting key metrics...'
                      : 'Preparing follow-up suggestions...';
          return (
            <div
              key={i}
              className="inline-flex items-center gap-1.5 rounded-full border border-border/55 bg-muted/35 px-2.5 py-1 text-[11px] text-muted-foreground"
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
