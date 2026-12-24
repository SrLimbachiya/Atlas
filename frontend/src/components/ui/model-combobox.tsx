/** Searchable Select2-style Model Combobox — type to filter fetched live models or enter a custom ID */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Search, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ComboboxModelOption {
  id: string;
  label?: string;
  dimensions?: number;
}

interface ModelComboboxProps {
  value: string;
  onChange: (modelId: string, option?: ComboboxModelOption) => void;
  options: ComboboxModelOption[];
  hasFetched: boolean;
  isFetching?: boolean;
  placeholder?: string;
  emptyHint?: string;
  className?: string;
}

export function ModelCombobox({
  value,
  onChange,
  options,
  hasFetched,
  isFetching = false,
  placeholder = 'Fetch models first or type model ID...',
  emptyHint = 'Click "Fetch Models" to load live models from this provider, or type any model ID above.',
  className,
}: ModelComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Close when clicking outside
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open]);

  // Focus search box when opened
  useEffect(() => {
    if (open) {
      setQuery('');
      setHighlightIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  // Multi-token case-insensitive filtering (e.g. "llama 70b" matches "meta-llama/Llama-3.3-70B-Instruct")
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const tokens = q.split(/\s+/).filter(Boolean);
    return options.filter((opt) => {
      const hay = `${opt.id} ${opt.label || ''}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [options, query]);

  const trimmedQuery = query.trim();
  const exactMatchExists = useMemo(
    () => Boolean(trimmedQuery && options.some((o) => o.id.toLowerCase() === trimmedQuery.toLowerCase())),
    [options, trimmedQuery]
  );

  const selectOption = (opt: ComboboxModelOption) => {
    onChange(opt.id, opt);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(i + 1, Math.max(filtered.length - 1, 0)));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[highlightIdx]) {
        selectOption(filtered[highlightIdx]);
      } else if (trimmedQuery) {
        onChange(trimmedQuery);
        setOpen(false);
      }
    }
  };

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left text-xs shadow-sm transition-colors',
          'hover:border-primary/45 focus:outline-none focus:ring-1 focus:ring-ring',
          open && 'border-primary/60 ring-1 ring-ring'
        )}
      >
        <span className={cn('truncate font-mono', !value && 'font-sans text-muted-foreground')}>
          {value || placeholder}
        </span>
        <span className="flex items-center gap-1.5 shrink-0">
          {hasFetched && options.length > 0 && (
            <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-mono text-primary">
              {options.length}
            </span>
          )}
          <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
        </span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl">
          {/* Select2 Search Input */}
          <div className="flex items-center gap-2 border-b border-border/70 px-2.5 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightIdx(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder={
                options.length > 0
                  ? `Search ${options.length} fetched models...`
                  : 'Type a model ID and press Enter...'
              }
              className="flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Options List */}
          <div className="max-h-64 overflow-y-auto p-1">
            {isFetching ? (
              <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                Fetching live models from provider...
              </div>
            ) : filtered.length > 0 ? (
              filtered.map((opt, idx) => {
                const isSelected = value === opt.id;
                const isHighlighted = idx === highlightIdx;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => selectOption(opt)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                      isHighlighted ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
                      isSelected && 'font-semibold text-primary'
                    )}
                  >
                    <span className="truncate font-mono">{opt.label || opt.id}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                  </button>
                );
              })
            ) : (
              <div className="px-3 py-4 text-center text-[11px] text-muted-foreground leading-relaxed">
                {hasFetched
                  ? options.length === 0
                    ? 'No models returned for this provider. You can type a custom model ID above.'
                    : `No fetched models matching "${query}".`
                  : emptyHint}
              </div>
            )}

            {/* Always allow using a custom typed model ID */}
            {trimmedQuery && !exactMatchExists && (
              <button
                type="button"
                onClick={() => {
                  onChange(trimmedQuery);
                  setOpen(false);
                }}
                className="mt-1 flex w-full items-center gap-2 rounded-lg border border-dashed border-primary/35 bg-primary/[0.05] px-2.5 py-2 text-left text-xs text-primary hover:bg-primary/10"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  Use custom model: <code className="font-mono font-semibold">{trimmedQuery}</code>
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
