/** In-App Document Viewer, Tag Manager, AI Summarizer & Chunk Inspector Sheet */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  FolderLock,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  fetchDocumentFileBlob,
  useDocumentContent,
  useSummarizeDocument,
  useUpdateDocumentTags,
} from '@/lib/api';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useAuthStore } from '@/stores';

interface DocumentViewerSheetProps {
  documentId: string | null;
  initialTab?: 'preview' | 'summary' | 'chunks';
  highlightChunkIndex?: number | null;
  onClose: () => void;
}

function parseCsvRows(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 60);
  return lines.map((line) => line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((cell) => cell.replace(/^"|"$/g, '').trim()));
}

export function DocumentViewerSheet({
  documentId,
  initialTab = 'preview',
  highlightChunkIndex = null,
  onClose,
}: DocumentViewerSheetProps) {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { data: doc, isLoading, error } = useDocumentContent(documentId);
  const updateTags = useUpdateDocumentTags();
  const summarizeDoc = useSummarizeDocument();

  const [activeTab, setActiveTab] = useState<'preview' | 'summary' | 'chunks'>(initialTab);
  const [chunkSearch, setChunkSearch] = useState('');
  const [newTag, setNewTag] = useState('');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadingBinary, setLoadingBinary] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
    setChunkSearch('');
    setNewTag('');
  }, [documentId, initialTab]);

  // Fetch authenticated inline blob URL when viewing PDF or Image
  const isPdf = Boolean(doc?.mimeType?.includes('pdf') || doc?.documentName?.toLowerCase().endsWith('.pdf'));
  const isImage = Boolean(doc?.mimeType?.startsWith('image/'));
  const isMarkdown = Boolean(doc?.documentName?.toLowerCase().endsWith('.md'));
  const isCsv = Boolean(doc?.documentName?.toLowerCase().endsWith('.csv'));

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    if (!documentId || !doc?.hasOriginalFile || (!isPdf && !isImage)) {
      setBlobUrl(null);
      return;
    }
    setLoadingBinary(true);
    fetchDocumentFileBlob(documentId, false)
      .then(({ blobUrl: url }) => {
        createdUrl = url;
        if (active) setBlobUrl(url);
      })
      .catch(() => {
        if (active) setBlobUrl(null);
      })
      .finally(() => {
        if (active) setLoadingBinary(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [documentId, doc?.hasOriginalFile, isPdf, isImage]);

  const canEditTags = Boolean(
    user?.isSuperAdmin || (doc && user?.spacePermissions?.[doc.spaceId]?.upload)
  );

  const visibleChunks = useMemo(() => {
    const list = doc?.chunks || [];
    if (!chunkSearch.trim()) return list;
    const q = chunkSearch.toLowerCase();
    return list.filter((c) => c.content.toLowerCase().includes(q));
  }, [doc?.chunks, chunkSearch]);

  const renderedMarkdown = useMemo(() => {
    if (!isMarkdown || !doc?.fullText) return '';
    const html = marked.parse(doc.fullText, { breaks: true });
    return DOMPurify.sanitize(typeof html === 'string' ? html : '');
  }, [isMarkdown, doc?.fullText]);

  const csvRows = useMemo(() => {
    if (!isCsv || !doc?.fullText) return [];
    return parseCsvRows(doc.fullText);
  }, [isCsv, doc?.fullText]);

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doc || !newTag.trim()) return;
    const next = Array.from(new Set([...(doc.tags || []), newTag.trim()]));
    try {
      await updateTags.mutateAsync({ documentId: doc.documentId, tags: next });
      setNewTag('');
      toast.success('Tag added');
    } catch (err) {
      toast.error('Could not update tags', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    if (!doc) return;
    const next = (doc.tags || []).filter((t) => t !== tagToRemove);
    try {
      await updateTags.mutateAsync({ documentId: doc.documentId, tags: next });
    } catch (err) {
      toast.error('Could not remove tag', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleSummarize = async (force = false) => {
    if (!doc) return;
    try {
      await summarizeDoc.mutateAsync({ documentId: doc.documentId, force });
      toast.success(force ? 'Summary regenerated' : 'Document summarized');
    } catch (err) {
      toast.error('Summarization failed', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleDownload = async () => {
    if (!doc) return;
    try {
      const { blobUrl: dlUrl } = await fetchDocumentFileBlob(doc.documentId, true);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = doc.documentName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(dlUrl);
    } catch (err) {
      toast.error('Download failed', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleChatWithDoc = (prefillQuestion?: string) => {
    if (!doc) return;
    const params = new URLSearchParams({
      docId: doc.documentId,
      docName: doc.documentName,
      spaceId: doc.spaceId,
    });
    if (prefillQuestion) params.set('q', prefillQuestion);
    onClose();
    navigate(`/?${params.toString()}`);
  };

  return (
    <Sheet open={Boolean(documentId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-3xl flex flex-col p-0 gap-0">
        {isLoading ? (
          <div className="p-6 space-y-4">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        ) : error || !doc ? (
          <div className="p-6 text-sm text-destructive">
            {error instanceof Error ? error.message : 'Could not load document.'}
          </div>
        ) : (
          <>
            {/* Top Viewer Header */}
            <SheetHeader className="px-5 pt-4 pb-3 border-b border-border/70 text-left space-y-2.5 bg-card/60">
              <div className="flex flex-wrap items-start justify-between gap-2 pr-7">
                <div className="min-w-0 space-y-1">
                  <SheetTitle className="text-base font-semibold truncate flex items-center gap-2">
                    <FileText className="h-4 w-4 text-primary shrink-0" />
                    <span className="truncate">{doc.documentName}</span>
                  </SheetTitle>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <Badge variant="outline" className="font-mono text-[10px] gap-1">
                      <FolderLock className="h-3 w-3" />
                      {doc.spaceId}
                    </Badge>
                    <Badge variant="secondary" className="text-[10px]">
                      {doc.engine === 'atlas' ? 'ATLAS KG' : 'Vector Store'}
                    </Badge>
                    <span className="text-muted-foreground">{doc.totalChunks} chunks</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {doc.hasOriginalFile && (
                    <Button variant="outline" size="sm" className="h-8 text-xs rounded-xl" onClick={handleDownload}>
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      Download
                    </Button>
                  )}
                  <Button size="sm" className="h-8 text-xs rounded-xl" onClick={() => handleChatWithDoc()}>
                    <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                    Chat with Doc
                  </Button>
                </div>
              </div>

              {/* Inline Tag Bar */}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <Tag className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                {(doc.tags || []).length === 0 && !canEditTags && (
                  <span className="text-[11px] text-muted-foreground">No tags</span>
                )}
                {(doc.tags || []).map((t) => (
                  <Badge
                    key={t}
                    variant="secondary"
                    className="gap-1 text-[11px] font-normal rounded-full px-2 py-0 bg-primary/10 text-primary border-0"
                  >
                    #{t}
                    {canEditTags && (
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(t)}
                        className="hover:text-destructive ml-0.5"
                        aria-label={`Remove tag ${t}`}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </Badge>
                ))}
                {canEditTags && (
                  <form onSubmit={handleAddTag} className="inline-flex items-center gap-1">
                    <input
                      type="text"
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      placeholder="+ add tag"
                      className="h-6 w-24 rounded-full border border-dashed bg-background px-2 text-[11px] focus:outline-none focus:border-primary focus:w-32 transition-all"
                    />
                    {newTag.trim() && (
                      <Button type="submit" size="icon" variant="ghost" className="h-6 w-6 rounded-full" disabled={updateTags.isPending}>
                        <Plus className="h-3 w-3" />
                      </Button>
                    )}
                  </form>
                )}
              </div>
            </SheetHeader>

            {/* 3-Tab Viewer Body */}
            <Tabs
              value={activeTab}
              onValueChange={(v) => setActiveTab(v as 'preview' | 'summary' | 'chunks')}
              className="flex-1 flex flex-col min-h-0"
            >
              <div className="px-5 pt-2.5 pb-2 border-b border-border/60 bg-background">
                <TabsList className="grid w-full grid-cols-3 h-9">
                  <TabsTrigger value="preview" className="text-xs gap-1.5">
                    <Eye className="h-3.5 w-3.5" />
                    Document View
                  </TabsTrigger>
                  <TabsTrigger value="summary" className="text-xs gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" />
                    AI Summary
                  </TabsTrigger>
                  <TabsTrigger value="chunks" className="text-xs gap-1.5">
                    <Layers className="h-3.5 w-3.5" />
                    Chunks ({doc.totalChunks})
                  </TabsTrigger>
                </TabsList>
              </div>

              {/* TAB 1: DOCUMENT PREVIEW */}
              <TabsContent value="preview" className="flex-1 overflow-y-auto p-5 mt-0">
                {loadingBinary ? (
                  <div className="flex flex-col items-center justify-center py-20 gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin text-primary" />
                    Loading original document preview...
                  </div>
                ) : isPdf && blobUrl ? (
                  <iframe
                    src={blobUrl}
                    title={doc.documentName}
                    className="w-full h-[68vh] rounded-xl border bg-white"
                  />
                ) : isImage && blobUrl ? (
                  <div className="flex justify-center rounded-xl border bg-muted/30 p-4">
                    <img
                      src={blobUrl}
                      alt={doc.documentName}
                      className="max-h-[68vh] rounded-lg object-contain shadow-sm"
                    />
                  </div>
                ) : isMarkdown && renderedMarkdown ? (
                  <div
                    className="atlas-prose rounded-xl border bg-card p-5"
                    dangerouslySetInnerHTML={{ __html: renderedMarkdown }}
                  />
                ) : isCsv && csvRows.length > 0 ? (
                  <div className="rounded-xl border bg-card overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 border-b">
                        <tr>
                          {csvRows[0].map((h, i) => (
                            <th key={i} className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {csvRows.slice(1).map((row, ri) => (
                          <tr key={ri} className="hover:bg-muted/20">
                            {row.map((cell, ci) => (
                              <td key={ci} className="px-3 py-1.5 whitespace-nowrap">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : doc.fullText ? (
                  <div className="rounded-xl border bg-card p-5 text-sm leading-relaxed whitespace-pre-wrap break-words font-sans">
                    {doc.fullText}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-16 text-center text-xs text-muted-foreground space-y-2">
                    <FileText className="h-7 w-7 opacity-50" />
                    <p>No inline preview text available for this file.</p>
                    {doc.hasOriginalFile && (
                      <Button size="sm" variant="outline" onClick={handleDownload}>
                        <Download className="mr-1.5 h-3.5 w-3.5" />
                        Download Original File
                      </Button>
                    )}
                  </div>
                )}
              </TabsContent>

              {/* TAB 2: NOTEBOOKLM-STYLE AI SUMMARY & INSIGHTS */}
              <TabsContent value="summary" className="flex-1 overflow-y-auto p-5 mt-0 space-y-4">
                {!doc.summary ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed bg-muted/20 py-14 px-6 text-center space-y-3">
                    <div className="h-11 w-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <div className="space-y-1 max-w-sm">
                      <h3 className="text-sm font-semibold">Generate AI Document Brief</h3>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Creates a cached executive summary, key factual takeaways, auto-tags, and smart starter questions for <strong>{doc.documentName}</strong>.
                      </p>
                    </div>
                    <Button size="sm" className="rounded-xl" onClick={() => handleSummarize(false)} disabled={summarizeDoc.isPending}>
                      {summarizeDoc.isPending ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      {summarizeDoc.isPending ? 'Analyzing Document...' : 'Summarize Document'}
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="rounded-2xl border border-primary/25 bg-primary/[0.04] p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-primary flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5" />
                          Executive Summary
                        </span>
                        <div className="flex items-center gap-2">
                          {doc.summaryModel && (
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {doc.summaryModel}
                            </Badge>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-[11px] px-2"
                            onClick={() => handleSummarize(true)}
                            disabled={summarizeDoc.isPending}
                          >
                            <RefreshCw className={cn('h-3 w-3 mr-1', summarizeDoc.isPending && 'animate-spin')} />
                            Regenerate
                          </Button>
                        </div>
                      </div>
                      <p className="text-sm leading-relaxed text-foreground">{doc.summary}</p>
                      {doc.summarizedAt && (
                        <p className="text-[11px] text-muted-foreground">
                          Generated {formatRelativeTime(doc.summarizedAt)}
                        </p>
                      )}
                    </div>

                    {doc.keyPoints.length > 0 && (
                      <div className="rounded-2xl border bg-card p-4 space-y-2.5">
                        <h4 className="text-xs font-semibold">Key Takeaways</h4>
                        <ul className="space-y-2">
                          {doc.keyPoints.map((pt, i) => (
                            <li key={i} className="flex items-start gap-2 text-xs leading-relaxed text-foreground/90">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                              <span>{pt}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {doc.suggestedQuestions.length > 0 && (
                      <div className="rounded-2xl border bg-card p-4 space-y-2.5">
                        <h4 className="text-xs font-semibold">Ask About This Document</h4>
                        <div className="space-y-1.5">
                          {doc.suggestedQuestions.map((q, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => handleChatWithDoc(q)}
                              className="w-full text-left flex items-center justify-between gap-2 rounded-xl border bg-muted/30 hover:bg-primary/10 hover:border-primary/30 px-3 py-2 text-xs transition-colors"
                            >
                              <span>{q}</span>
                              <MessageSquare className="h-3.5 w-3.5 text-primary shrink-0" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </TabsContent>

              {/* TAB 3: SEARCHABLE INDEXED CHUNKS */}
              <TabsContent value="chunks" className="flex-1 flex flex-col min-h-0 mt-0">
                <div className="px-5 pt-3 pb-2">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      value={chunkSearch}
                      onChange={(e) => setChunkSearch(e.target.value)}
                      placeholder="Filter indexed chunks by keyword..."
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto px-5 pb-5 space-y-2.5">
                  {visibleChunks.length === 0 ? (
                    <p className="text-center text-xs text-muted-foreground py-12">
                      No matching chunks found.
                    </p>
                  ) : (
                    visibleChunks.map((ch) => {
                      const highlighted =
                        typeof highlightChunkIndex === 'number' && ch.chunkIndex === highlightChunkIndex;
                      return (
                        <div
                          key={ch.id}
                          className={cn(
                            'rounded-xl border p-3.5 space-y-1.5 text-xs',
                            highlighted
                              ? 'border-primary bg-primary/10 ring-1 ring-primary/30'
                              : 'bg-card'
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1.5">
                              <Badge variant={highlighted ? 'default' : 'secondary'} className="font-mono text-[10px] px-1.5 py-0">
                                Chunk #{ch.chunkIndex}
                              </Badge>
                              {highlighted && (
                                <span className="text-[10px] font-semibold text-primary">Cited passage</span>
                              )}
                            </div>
                            <span className="font-mono text-[10px] text-muted-foreground">
                              {ch.wordCount} words · {ch.charCount} chars
                            </span>
                          </div>
                          <p className="text-foreground/90 leading-relaxed whitespace-pre-wrap break-words">
                            {ch.content}
                          </p>
                        </div>
                      );
                    })
                  )}
                </div>
              </TabsContent>
            </Tabs>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
