/** Documents Page — Space-Scoped RBAC Ingestion & Knowledge Base Manager */

import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Eye,
  FileText,
  FolderLock,
  FolderOpen,
  FolderPlus,
  Loader2,
  MessageSquare,
  MoreVertical,
  PackageOpen,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BackgroundJobsChip } from '@/components/BackgroundJobsChip';
import { DocsGuideButton } from '@/components/DocsGuideButton';
import { DocumentViewerSheet } from '@/components/DocumentViewerSheet';
import { PwaInstallButton } from '@/components/PwaInstallControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  useClearAllDocuments,
  useDeleteDocument,
  useDocuments,
  useEnhancedIngestFiles,
  useEnhancedIngestFolder,
  useEnhancedIngestUpload,
  useIngestDocuments,
  useProcessPreprocessed,
} from '@/lib/api';
import { ACCEPTED_FILE_EXTENSIONS, DOC_TYPES, type Document } from '@/lib/types';
import { cn, formatFileSize, formatRelativeTime, isSupportedFileType } from '@/lib/utils';
import { useAuthStore } from '@/stores';

const ACCEPT_ATTR = ACCEPTED_FILE_EXTENSIONS.join(',');

export function DocumentsPage() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { data: documents, isLoading } = useDocuments();
  const ingestStd = useIngestDocuments();
  const ingestAtlas = useEnhancedIngestUpload();
  const ingestFolder = useEnhancedIngestFolder();
  const ingestPaths = useEnhancedIngestFiles();
  const importPreprocessed = useProcessPreprocessed();
  const deleteDoc = useDeleteDocument();
  const clearAll = useClearAllDocuments();

  const readableSpaces = useMemo(() => (user?.spaces || []).filter((s) => s.permissions.read), [user]);
  const uploadableSpaces = useMemo(() => (user?.spaces || []).filter((s) => s.permissions.upload), [user]);
  const defaultUploadSpace = uploadableSpaces[0]?.id || 'general';

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [search, setSearch] = useState('');
  const [spaceFilter, setSpaceFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');

  // Upload Dialog state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [uploadCfg, setUploadCfg] = useState({
    spaceId: defaultUploadSpace,
    useAtlas: true,
    extractKG: true,
    forceReprocess: false,
    docType: 'reference',
    chunkSize: 500,
    chunkOverlap: 50,
    tags: '',
  });

  // Folder / Paths / Preprocessed Dialog states
  const [folderOpen, setFolderOpen] = useState(false);
  const [folderPath, setFolderPath] = useState('');
  const [folderSpaceId, setFolderSpaceId] = useState(defaultUploadSpace);
  const [folderRecursive, setFolderRecursive] = useState(true);
  const [folderUseAtlas, setFolderUseAtlas] = useState(true);

  const [pathsOpen, setPathsOpen] = useState(false);
  const [pathsText, setPathsText] = useState('');
  const [pathsSpaceId, setPathsSpaceId] = useState(defaultUploadSpace);

  const [preprocessedOpen, setPreprocessedOpen] = useState(false);
  const [preprocessedDir, setPreprocessedDir] = useState('');
  const [preprocessedSpaceId, setPreprocessedSpaceId] = useState(defaultUploadSpace);

  // Unified In-App Document Viewer / AI Summarizer / Chunk Inspector
  const [viewerDocId, setViewerDocId] = useState<string | null>(null);
  const [viewerTab, setViewerTab] = useState<'preview' | 'summary' | 'chunks'>('preview');

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of documents || []) {
      for (const t of d.tags || []) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [documents]);

  const isUploading = ingestStd.isPending || ingestAtlas.isPending;
  const canUpload = uploadableSpaces.length > 0;
  const canClearAll = Boolean(user?.isSuperAdmin || user?.systemPermissions?.includes('manage_spaces'));

  const canDeleteDoc = (doc: Document) => {
    if (user?.isSuperAdmin) return true;
    return Boolean(user?.spacePermissions?.[doc.spaceId]?.delete);
  };

  const queueFiles = (incoming: File[]) => {
    if (!canUpload) {
      toast.error('Your role has read-only access and cannot upload documents.');
      return;
    }
    const valid = incoming.filter((f) => isSupportedFileType(f.name));
    if (incoming.length - valid.length > 0) {
      toast.warning(`Skipped ${incoming.length - valid.length} unsupported file(s)`);
    }
    if (valid.length > 0) {
      setPendingFiles((prev) => [...prev, ...valid]);
      setUploadCfg((c) => ({ ...c, spaceId: uploadableSpaces.some((s) => s.id === c.spaceId) ? c.spaceId : defaultUploadSpace }));
      setUploadOpen(true);
    }
  };

  const handleUploadSubmit = async () => {
    if (pendingFiles.length === 0) return;
    const filesCount = pendingFiles.length;
    const targetSpace = uploadCfg.spaceId;

    try {
      const fd = new FormData();
      pendingFiles.forEach((f) => fd.append('files', f));
      fd.append('space_id', targetSpace);
      fd.append('doc_type', uploadCfg.docType);
      fd.append('chunk_size', String(uploadCfg.chunkSize));
      fd.append('chunk_overlap', String(uploadCfg.chunkOverlap));
      fd.append('run_in_background', 'true');
      if (uploadCfg.tags.trim()) fd.append('tags', uploadCfg.tags.trim());

      if (uploadCfg.useAtlas) {
        fd.append('use_atlas', 'true');
        fd.append('extract_knowledge_graph', String(uploadCfg.extractKG));
        fd.append('force_multimodal_reprocess', String(uploadCfg.forceReprocess));
        const res = await ingestAtlas.mutateAsync(fd);
        setPendingFiles([]);
        setUploadOpen(false);
        if (res.queued) {
          toast.success(`Parsing & indexing ${filesCount} file(s) in background`, {
            description: `Target space '${targetSpace}'. Track live progress in the top-right chip.`,
          });
        } else {
          toast.success(`Indexed ${res.filesProcessed} file(s) into '${targetSpace}'`, {
            description: `${res.chunksCreated} chunks · ${res.multimodalItemsProcessed} multimodal`,
          });
        }
      } else {
        const res = await ingestStd.mutateAsync(fd);
        setPendingFiles([]);
        setUploadOpen(false);
        if (res.queued) {
          toast.success(`Indexing ${filesCount} file(s) in background`, {
            description: `Target space '${targetSpace}'. Track live progress in the top-right chip.`,
          });
        } else {
          toast.success(`Indexed ${res.filesProcessed} file(s) into '${targetSpace}'`, {
            description: `${res.chunksCreated} vector chunks created`,
          });
        }
      }
    } catch (err) {
      toast.error('Upload failed', { description: err instanceof Error ? err.message : 'Unknown error' });
    }
  };

  const handleFolderSubmit = async () => {
    if (!folderPath.trim()) return;
    const pathLabel = folderPath.trim();
    try {
      const res = await ingestFolder.mutateAsync({
        folderPath: pathLabel,
        spaceId: folderSpaceId,
        docType: 'reference',
        useAtlas: folderUseAtlas,
        extractKnowledgeGraph: folderUseAtlas,
        forceMultimodalReprocess: false,
        recursive: folderRecursive,
      });
      setFolderPath('');
      setFolderOpen(false);
      if (res.queued) {
        toast.success(`Folder parsing started in background`, {
          description: `Scanning '${pathLabel}' -> '${folderSpaceId}'. Track progress in the top-right chip.`,
        });
      } else {
        toast.success(`Processed ${res.filesProcessed} file(s) into '${folderSpaceId}'`);
      }
    } catch (err) {
      toast.error('Folder ingest failed', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handlePathsSubmit = async () => {
    const filePaths = pathsText.split('\n').map((s) => s.trim()).filter(Boolean);
    if (filePaths.length === 0) return;
    try {
      const res = await ingestPaths.mutateAsync({
        filePaths,
        spaceId: pathsSpaceId,
        docType: 'reference',
        useAtlas: true,
        extractKnowledgeGraph: true,
        forceMultimodalReprocess: false,
        recursive: false,
      });
      setPathsText('');
      setPathsOpen(false);
      if (res.queued) {
        toast.success(`Queued ${filePaths.length} file(s) for background parsing`, {
          description: `Track live progress in the top-right chip.`,
        });
      } else {
        toast.success(`Processed ${res.filesProcessed} file(s) into '${pathsSpaceId}'`);
      }
    } catch (err) {
      toast.error('File path ingest failed', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handlePreprocessedSubmit = async () => {
    if (!preprocessedDir.trim()) return;
    try {
      const res = await importPreprocessed.mutateAsync({
        outputDir: preprocessedDir.trim(),
        spaceId: preprocessedSpaceId,
        parseMethod: 'auto',
      });
      toast.success(`Imported MinerU output (${res.contentBlocks} blocks) into '${preprocessedSpaceId}'`);
      setPreprocessedDir('');
      setPreprocessedOpen(false);
    } catch (err) {
      toast.error('Import failed', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleDelete = async (doc: Document) => {
    if (!window.confirm(`Delete "${doc.name}" from space '${doc.spaceId}'?`)) return;
    try {
      await deleteDoc.mutateAsync(doc.id);
      toast.success(`Deleted ${doc.name}`);
    } catch (err) {
      toast.error('Delete failed', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const filteredDocs = useMemo(() => {
    return (documents || []).filter((d) => {
      if (spaceFilter !== 'all' && d.spaceId !== spaceFilter) return false;
      if (tagFilter !== 'all' && !(d.tags || []).includes(tagFilter)) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        d.name.toLowerCase().includes(q) ||
        d.spaceId.toLowerCase().includes(q) ||
        d.sampleContent.toLowerCase().includes(q) ||
        (d.summary || '').toLowerCase().includes(q) ||
        (d.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [documents, spaceFilter, tagFilter, search]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 sm:px-6 bg-background/80 backdrop-blur-md">
        <div className="min-w-0">
          <h1 className="text-base font-semibold tracking-tight truncate">Documents</h1>
          <p className="text-xs text-muted-foreground">
            {documents?.length || 0} visible across {readableSpaces.length} authorized space(s)
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canUpload ? (
            <>
              <Button size="sm" onClick={() => setUploadOpen(true)}>
                <Upload className="mr-1.5 h-4 w-4" />
                Upload
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" className="h-9 w-9" aria-label="More import options">
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem onClick={() => setFolderOpen(true)}>
                    <FolderPlus className="mr-2 h-4 w-4" />
                    Ingest Local Folder
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setPathsOpen(true)}>
                    <FileText className="mr-2 h-4 w-4" />
                    Ingest File Paths
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setPreprocessedOpen(true)}>
                    <PackageOpen className="mr-2 h-4 w-4" />
                    Import MinerU Output
                  </DropdownMenuItem>
                  {canClearAll && documents && documents.length > 0 && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={async () => {
                          if (!window.confirm('Delete ALL documents across all spaces?')) return;
                          const res = await clearAll.mutateAsync();
                          toast.success('Cleared', { description: res.message });
                        }}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Clear All Documents
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <Badge variant="secondary" className="text-xs">
              Read-only role
            </Badge>
          )}
          <BackgroundJobsChip />
          <DocsGuideButton />
          <PwaInstallButton />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4">
        <div className="mx-auto max-w-5xl space-y-4">
          {canUpload && (
            <div
              onDragEnter={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => { e.preventDefault(); setDragActive(false); queueFiles(Array.from(e.dataTransfer.files)); }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInputRef.current?.click()}
              className={cn(
                'flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 sm:p-6 text-center cursor-pointer transition-colors',
                dragActive ? 'border-primary bg-muted/60' : 'border-border hover:border-foreground/40 hover:bg-muted/30'
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPT_ATTR}
                className="hidden"
                onChange={(e) => { queueFiles(Array.from(e.target.files || [])); e.target.value = ''; }}
              />
              <Upload className="h-5 w-5 text-muted-foreground mb-1.5" />
              <p className="text-sm font-medium">Tap to browse or drag & drop files</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                PDF, Office (DOCX/PPTX/XLSX), Images, Text/Code, Audio, Video
              </p>
            </div>
          )}

          {/* Search & Space Filter */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search authorized documents..."
                className="pl-9"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto rounded-lg border p-1">
              <Button
                type="button"
                size="sm"
                variant={spaceFilter === 'all' ? 'secondary' : 'ghost'}
                className="h-7 px-2.5 text-xs shrink-0"
                onClick={() => setSpaceFilter('all')}
              >
                All Spaces
              </Button>
              {readableSpaces.map((s) => (
                <Button
                  key={s.id}
                  type="button"
                  size="sm"
                  variant={spaceFilter === s.id ? 'secondary' : 'ghost'}
                  className="h-7 px-2.5 text-xs shrink-0"
                  onClick={() => setSpaceFilter(s.id)}
                >
                  {s.name}
                </Button>
              ))}
            </div>
          </div>

          {/* Tag Filter Strip */}
          {allTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Tag className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <button
                type="button"
                onClick={() => setTagFilter('all')}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                  tagFilter === 'all'
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                )}
              >
                All Tags
              </button>
              {allTags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setTagFilter(tagFilter === tag ? 'all' : tag)}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                    tagFilter === tag
                      ? 'border-primary/40 bg-primary/10 text-primary'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  )}
                >
                  #{tag} <span className="opacity-65">({count})</span>
                </button>
              ))}
            </div>
          )}

          {/* Document Grid */}
          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[1, 2, 3].map((i) => (
                <Card key={i}>
                  <CardHeader className="pb-3"><Skeleton className="h-4 w-3/4" /></CardHeader>
                  <CardContent><Skeleton className="h-10 w-full" /></CardContent>
                </Card>
              ))}
            </div>
          ) : filteredDocs.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <FolderOpen className="h-8 w-8 text-muted-foreground mb-3" />
                <p className="text-sm font-medium">No documents found</p>
                <p className="mt-1 text-xs text-muted-foreground max-w-xs">
                  {canUpload ? 'Upload files into any Space you have access to.' : 'No documents are available in your assigned Spaces yet.'}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredDocs.map((doc) => (
                <Card
                  key={doc.id}
                  className="group flex flex-col justify-between shadow-sm hover:border-primary/35 hover:shadow-md transition-all"
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setViewerTab('preview');
                          setViewerDocId(doc.id);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <CardTitle className="text-sm font-semibold truncate group-hover:text-primary transition-colors" title={doc.name}>
                          {doc.name}
                        </CardTitle>
                        <CardDescription className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 gap-1 font-mono">
                            <FolderLock className="h-2.5 w-2.5" />
                            {doc.spaceId}
                          </Badge>
                          <Badge variant={doc.engine === 'atlas' ? 'default' : 'secondary'} className="text-[10px] px-1.5 py-0">
                            {doc.engine === 'atlas' ? 'ATLAS' : 'Vector'}
                          </Badge>
                          <span>{doc.chunks} chunks</span>
                        </CardDescription>
                      </button>
                      {canDeleteDoc(doc) && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDelete(doc)}
                          disabled={deleteDoc.isPending}
                          aria-label={`Delete ${doc.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="pt-0 space-y-2.5">
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                      {doc.summary || doc.sampleContent || 'Indexed document content'}
                    </p>

                    {(doc.tags && doc.tags.length > 0) && (
                      <div className="flex flex-wrap gap-1">
                        {doc.tags.slice(0, 4).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setTagFilter(t)}
                            className="rounded-full bg-primary/10 text-primary px-2 py-0.5 text-[10px] font-medium hover:bg-primary/20 transition-colors"
                          >
                            #{t}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Quick Document Actions: View · AI Summary · Chat with Doc */}
                    <div className="flex items-center gap-1.5 pt-2 border-t">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 flex-1 rounded-lg text-[11px] px-2"
                        onClick={() => {
                          setViewerTab('preview');
                          setViewerDocId(doc.id);
                        }}
                      >
                        <Eye className="mr-1 h-3 w-3" />
                        View
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 flex-1 rounded-lg text-[11px] px-2"
                        onClick={() => {
                          setViewerTab('summary');
                          setViewerDocId(doc.id);
                        }}
                      >
                        <Sparkles className="mr-1 h-3 w-3 text-primary" />
                        {doc.summary ? 'Brief' : 'Summary'}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-7 rounded-lg text-[11px] px-2.5"
                        onClick={() =>
                          navigate(
                            `/?docId=${encodeURIComponent(doc.id)}&docName=${encodeURIComponent(doc.name)}&spaceId=${encodeURIComponent(doc.spaceId)}`
                          )
                        }
                        title="Chat directly with this document"
                      >
                        <MessageSquare className="h-3 w-3" />
                      </Button>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>{formatFileSize(doc.size)}</span>
                      <span>{formatRelativeTime(doc.createdAt)}</span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Upload Dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Upload & Index Documents</DialogTitle>
            <DialogDescription>Choose the target Knowledge Space to enforce role-based access.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Target Space */}
            <div className="space-y-1.5">
              <Label className="text-xs">Target Knowledge Space (Access Control)</Label>
              <Select
                value={uploadCfg.spaceId}
                onValueChange={(v) => setUploadCfg((c) => ({ ...c, spaceId: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {uploadableSpaces.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} ({s.slug})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Optional Document Tags */}
            <div className="space-y-1.5">
              <Label className="text-xs">Tags (optional, comma-separated)</Label>
              <Input
                value={uploadCfg.tags}
                onChange={(e) => setUploadCfg((c) => ({ ...c, tags: e.target.value }))}
                placeholder="e.g. payroll, dec-2026, hr-policy"
                className="h-9 text-xs"
              />
            </div>

            {/* Selected Files */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Selected Files ({pendingFiles.length})</Label>
                <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => fileInputRef.current?.click()}>
                  + Add files
                </Button>
              </div>
              {pendingFiles.length === 0 ? (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground cursor-pointer hover:bg-muted/40"
                >
                  Click to choose files
                </div>
              ) : (
                <div className="max-h-32 overflow-y-auto space-y-1.5 rounded-lg border p-2">
                  {pendingFiles.map((f, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate flex-1">{f.name}</span>
                      <span className="text-muted-foreground shrink-0">{formatFileSize(f.size)}</span>
                      <button type="button" onClick={() => setPendingFiles((p) => p.filter((_, idx) => idx !== i))}>
                        <X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Engine Options */}
            <div className="space-y-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label className="text-sm">Atlas Multimodal Pipeline</Label>
                  <p className="text-xs text-muted-foreground">Isolated Knowledge Graph + multimodal parser</p>
                </div>
                <Switch
                  checked={uploadCfg.useAtlas}
                  onCheckedChange={(v) => setUploadCfg((c) => ({ ...c, useAtlas: v }))}
                />
              </div>
              {uploadCfg.useAtlas && (
                <div className="flex items-center justify-between gap-3 pt-2 border-t">
                  <Label className="text-xs">Extract Knowledge Graph</Label>
                  <Switch
                    checked={uploadCfg.extractKG}
                    onCheckedChange={(v) => setUploadCfg((c) => ({ ...c, extractKG: v }))}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Category</Label>
                <Select value={uploadCfg.docType} onValueChange={(v) => setUploadCfg((c) => ({ ...c, docType: v }))}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {DOC_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Chunk Size</Label>
                <Input type="number" className="h-9" value={uploadCfg.chunkSize} onChange={(e) => setUploadCfg((c) => ({ ...c, chunkSize: Number(e.target.value) || 500 }))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Overlap</Label>
                <Input type="number" className="h-9" value={uploadCfg.chunkOverlap} onChange={(e) => setUploadCfg((c) => ({ ...c, chunkOverlap: Number(e.target.value) || 50 }))} />
              </div>
            </div>

            <p className="text-[11px] text-muted-foreground rounded-lg bg-muted/40 px-3 py-2">
              Parsing, embedding &amp; indexing run in the background — this dialog closes right away and live progress stays visible in the top-right chip.
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)} disabled={isUploading}>Cancel</Button>
            <Button onClick={handleUploadSubmit} disabled={isUploading || pendingFiles.length === 0}>
              {isUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
              {isUploading ? 'Queueing...' : `Start Indexing ${pendingFiles.length || ''} File${pendingFiles.length === 1 ? '' : 's'}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Folder Ingest Dialog */}
      <Dialog open={folderOpen} onOpenChange={setFolderOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ingest Local Folder</DialogTitle>
            <DialogDescription>Batch-index supported files into a specific Space.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Target Space</Label>
              <Select value={folderSpaceId} onValueChange={setFolderSpaceId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {uploadableSpaces.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Folder Path</Label>
              <Input value={folderPath} onChange={(e) => setFolderPath(e.target.value)} placeholder="/path/to/folder" className="font-mono text-xs" />
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-xs">Recursive</Label>
              <Switch checked={folderRecursive} onCheckedChange={setFolderRecursive} />
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-xs">Atlas Multimodal Pipeline</Label>
              <Switch checked={folderUseAtlas} onCheckedChange={setFolderUseAtlas} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFolderOpen(false)}>Cancel</Button>
            <Button onClick={handleFolderSubmit} disabled={!folderPath.trim() || ingestFolder.isPending}>Ingest</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* File Paths Dialog */}
      <Dialog open={pathsOpen} onOpenChange={setPathsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ingest Local File Paths</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Select value={pathsSpaceId} onValueChange={setPathsSpaceId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {uploadableSpaces.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Textarea value={pathsText} onChange={(e) => setPathsText(e.target.value)} rows={4} className="font-mono text-xs" placeholder="/path/to/file.pdf" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPathsOpen(false)}>Cancel</Button>
            <Button onClick={handlePathsSubmit} disabled={!pathsText.trim() || ingestPaths.isPending}>Ingest</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preprocessed MinerU Dialog */}
      <Dialog open={preprocessedOpen} onOpenChange={setPreprocessedOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Import Preprocessed MinerU Output</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Select value={preprocessedSpaceId} onValueChange={setPreprocessedSpaceId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {uploadableSpaces.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input value={preprocessedDir} onChange={(e) => setPreprocessedDir(e.target.value)} placeholder="/path/to/mineru_output" className="font-mono text-xs" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreprocessedOpen(false)}>Cancel</Button>
            <Button onClick={handlePreprocessedSubmit} disabled={!preprocessedDir.trim() || importPreprocessed.isPending}>Import</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unified Document Viewer, AI Summarizer, Tag Manager & Chunk Inspector */}
      <DocumentViewerSheet
        documentId={viewerDocId}
        initialTab={viewerTab}
        onClose={() => setViewerDocId(null)}
      />
    </div>
  );
}
