/** Top-Right Documentation Button & Full In-App Atlas Documentation Reader Sheet */

import { useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { toast } from 'sonner';
import { BookOpen, Database, Loader2, Search, X } from 'lucide-react';
import { AtlasLogo } from '@/components/AtlasLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useIngestDocsGuide, useProjectDocsGuide } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores';

export function DocsGuideButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { user } = useAuthStore();
  const contentRef = useRef<HTMLDivElement>(null);

  const { data: guide, isLoading } = useProjectDocsGuide(open);
  const ingestGuide = useIngestDocsGuide();

  const canIngestGeneral = Boolean(
    user?.isSuperAdmin || user?.spacePermissions?.general?.upload
  );

  // Filter markdown sections when searching, or show full rendered guide
  const displayMarkdown = useMemo(() => {
    const raw = guide?.content || '';
    if (!raw) return '';
    if (!search.trim()) return raw;
    const q = search.toLowerCase();
    const blocks = raw.split(/\n(?=## )/);
    const matched = blocks.filter((b) => b.toLowerCase().includes(q));
    return matched.length > 0
      ? matched.join('\n\n')
      : `_No documentation sections matched "${search}"._`;
  }, [guide?.content, search]);

  const renderedHtml = useMemo(() => {
    if (!displayMarkdown) return '';
    const html = marked.parse(displayMarkdown, { breaks: true });
    return DOMPurify.sanitize(typeof html === 'string' ? html : '');
  }, [displayMarkdown]);

  const scrollToHeading = (headingText: string) => {
    setSearch('');
    window.setTimeout(() => {
      const container = contentRef.current;
      if (!container) return;
      const headings = Array.from(container.querySelectorAll('h2'));
      const target = headings.find(
        (h) => h.textContent?.trim().toLowerCase() === headingText.trim().toLowerCase()
      );
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handleIngestGuide = async () => {
    try {
      const res = await ingestGuide.mutateAsync();
      toast.success(`Indexed ${res.filename} into 'general' space`, {
        description: `${res.chunksCreated} chunks ready to query in Chat`,
      });
    } catch (err) {
      toast.error('Could not ingest guide', {
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className={cn(
          'h-8 gap-1.5 rounded-xl border-border/70 bg-card/85 px-2.5 text-xs font-medium shadow-none hover:bg-muted/70 shrink-0',
          className
        )}
        title="Read Atlas Documentation"
        aria-label="Read Atlas Documentation"
      >
        <BookOpen className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span className="hidden sm:inline">Docs</span>
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full sm:max-w-3xl flex flex-col p-0 gap-0">
          <SheetHeader className="px-5 pt-4 pb-3 border-b border-border/70 text-left space-y-2.5 bg-card/60">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-7">
              <div className="flex items-center gap-2.5 min-w-0">
                <AtlasLogo size="sm" />
                <div className="min-w-0">
                  <SheetTitle className="text-base font-semibold truncate flex items-center gap-2">
                    <span>Atlas Documentation</span>
                    <Badge variant="secondary" className="font-mono text-[10px] font-normal">
                      ATLAS_GUIDE.md
                    </Badge>
                  </SheetTitle>
                  <p className="text-[11px] text-muted-foreground">
                    Architecture, Single-Provider Model Guide, RBAC, Retrieval Modes & Operations
                  </p>
                </div>
              </div>

              {canIngestGeneral && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-xl text-xs shrink-0"
                  onClick={handleIngestGuide}
                  disabled={ingestGuide.isPending}
                >
                  {ingestGuide.isPending ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Database className="mr-1.5 h-3.5 w-3.5 text-primary" />
                  )}
                  Re-index in General
                </Button>
              )}
            </div>

            {/* Search + Quick Section Jump Pills */}
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search documentation (e.g. single provider, embedding, RBAC, reranker)..."
                className="h-8 pl-8 pr-8 text-xs"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {guide?.sections && guide.sections.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {guide.sections.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => scrollToHeading(sec)}
                    className="shrink-0 rounded-full border border-border/70 bg-background hover:border-primary/40 hover:text-primary px-2.5 py-0.5 text-[11px] text-muted-foreground transition-colors"
                  >
                    {sec}
                  </button>
                ))}
              </div>
            )}
          </SheetHeader>

          <div ref={contentRef} className="flex-1 overflow-y-auto px-5 sm:px-7 py-5">
            {isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-7 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-32 w-full rounded-xl" />
              </div>
            ) : (
              <div
                className="atlas-prose max-w-none pb-8"
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
