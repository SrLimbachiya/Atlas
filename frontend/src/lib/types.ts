/** Type definitions for ATLAS frontend (aligned with FastAPI camelCase API) */

export interface SpacePermissionFlags {
  read: boolean;
  upload: boolean;
  delete: boolean;
}

export interface SpaceAccess {
  id: string;
  slug: string;
  name: string;
  description: string;
  isDefault: boolean;
  permissions: SpacePermissionFlags;
}

export interface AuthUser {
  id: string;
  username: string;
  email?: string | null;
  displayName: string;
  isActive: boolean;
  isSuperAdmin: boolean;
  accountType?: 'admin' | 'consumer';
  roles: string[];
  roleIds: string[];
  systemPermissions: string[];
  spacePermissions: Record<string, SpacePermissionFlags>;
  spaces: SpaceAccess[];
  createdAt: string;
}

export interface RoleConflict {
  roleAId: string;
  roleAName: string;
  roleBId: string;
  roleBName: string;
  reason: string;
  createdAt: string;
}

export interface RoleRecord {
  id: string;
  name: string;
  description: string;
  roleType: 'admin' | 'consumer';
  isSystem: boolean;
  systemPermissions: string[];
  spacePermissions: Record<string, SpacePermissionFlags>;
  conflictsWith?: Array<{ roleId: string; roleName: string; reason: string }>;
  userCount: number;
  createdAt: string;
}

export interface ActiveSessionRecord {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  roles: string[];
  accountType: 'admin' | 'consumer';
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
}

export interface ProcessJobRecord {
  id: string;
  jobType: string;
  title: string;
  spaceId: string;
  initiatedBy: string;
  status: 'running' | 'completed' | 'failed';
  progress: number;
  totalItems: number;
  processedItems: number;
  message: string;
  error?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface ActiveJobsResponse {
  runningCount: number;
  jobs: ProcessJobRecord[];
}

export interface TaskModelConfig {
  taskType: 'chat' | 'embedding' | 'retrieval' | 'reranker' | 'vision';
  provider: string;
  model: string;
  baseUrl: string;
  apiKeyConfigured: boolean;
  apiKey?: string;
  temperature: number;
  maxTokens: number;
  dimensions: number;
}

export interface SmartRetrievalConfig {
  enableQueryRewrite: boolean;
  enableHyde: boolean;
  enableReranking: boolean;
  enableHybridSearch: boolean;
  hybridAlpha: number;
  enableDiversity: boolean;
  diversityLambda: number;
  minRerankScore: number;
  maxChunksPerDoc: number;
  topK: number;
  rerankTopK: number;
  similarityThreshold: number;
}

export interface RerankSandboxItem {
  rank: number;
  id: string;
  source: string;
  spaceId: string;
  content: string;
  similarity: number;
  bm25Score: number;
  denseRank?: number | null;
  bm25Rank?: number | null;
  rrfScore: number;
  rerankScore: number;
  exactBoost: number;
  finalScore: number;
}

export interface RerankStageStep {
  id: string;
  title: string;
  status: 'completed' | 'warning' | 'skipped';
  latencyMs: number;
  summary: string;
}

export interface RerankSandboxResponse {
  query: string;
  enhancedQuery: string;
  hybridEnabled: boolean;
  totalLatencyMs?: number;
  stages?: RerankStageStep[];
  before: RerankSandboxItem[];
  after: RerankSandboxItem[];
  diagnostics: {
    provider?: string;
    model?: string;
    fallbackUsed?: boolean;
    latencyMs?: number;
    message?: string;
    filterStats?: {
      inputCandidates?: number;
      filteredLowConfidence?: number;
      filteredDuplicates?: number;
      filteredPerDocCap?: number;
    };
  };
}

export interface ModelRoutingResponse {
  tasks: Record<string, TaskModelConfig>;
  smartRetrieval: SmartRetrievalConfig;
  catalog: Record<string, { providers: Array<{ id: string; label: string; models: string[] }> }>;
  defaultUrls?: Record<string, string>;
}

export interface FetchedProviderModel {
  id: string;
  label?: string;
  dimensions?: number;
}

export interface FetchProviderModelsResponse {
  success: boolean;
  provider: string;
  models: FetchedProviderModel[];
  message?: string;
  error?: string;
  latencyMs?: number;
}

export interface LocalModelRecord {
  id: string;
  hfRepo: string;
  taskType: 'embedding' | 'reranker';
  tier: string;
  approxSize: string;
  minRamGb?: number;
  dimensions: number;
  languages: string;
  description: string;
  status: 'not_downloaded' | 'downloading' | 'downloaded' | 'error';
  progress: number;
  message: string;
  error?: string | null;
  diskSizeMb: number;
  location: string;
  isActive: boolean;
}

export interface LocalSystemProfile {
  totalRamGb: number;
  availableRamGb: number;
  freeDiskGb: number;
  cpuCores: number;
  accelerator: string;
  platformLabel: string;
  recommendedPresetId: string;
  defaultPresetId: string;
}

export interface LocalModelPreset {
  id: string;
  name: string;
  badge: string;
  isDefault: boolean;
  minRamGb: number;
  approxTotalSize: string;
  languages: string;
  embeddingModel: string;
  embeddingDimensions: number;
  rerankerModel: string;
  description: string;
  embeddingStatus: 'not_downloaded' | 'downloading' | 'downloaded' | 'error';
  rerankerStatus: 'not_downloaded' | 'downloading' | 'downloaded' | 'error';
  bothDownloaded: boolean;
  anyDownloading: boolean;
  isActivePair: boolean;
  fitsSystem: boolean;
  isRecommendedForSystem: boolean;
}

export interface LocalModelsResponse {
  modelsDir: string;
  systemProfile?: LocalSystemProfile;
  defaultPair?: {
    embedding: string;
    embeddingDimensions: number;
    reranker: string;
  };
  presets?: LocalModelPreset[];
  models: LocalModelRecord[];
}

export interface AvailableChatModelsResponse {
  provider: string;
  providerLabel: string;
  defaultModel: string;
  models: string[];
  lastFetchedAt?: string | null;
}

export type AnalyticsWindow = '24h' | '7d' | '30d' | 'all';

export interface ObservabilityMetrics {
  window: AnalyticsWindow | string;
  totalEvents: number;
  queryCalls: number;
  errorCount: number;
  errorRate: number;
  latency: {
    avgMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
  };
  stageBreakdown: Array<{
    stage: string;
    calls: number;
    avgMs: number;
    p95Ms: number;
  }>;
  cost: {
    estimatedTotalUsd: number;
    costPerQueryUsd: number;
    promptTokens: number;
    completionTokens: number;
    contextInflationRatio: number;
  };
  dailySeries: Array<{
    date: string;
    calls: number;
    errors: number;
    tokens: number;
    avgLatencyMs: number;
    costUsd: number;
  }>;
}

export interface RetrievalHealthMetrics {
  totalQueries: number;
  citedQueries: number;
  citationCoverageRate: number;
  zeroResultQueries: number;
  fallbackQueries: number;
  missRate: number;
  avgSourcesPerQuery: number;
  guardrailBlocks: number;
  accessDenials: number;
  guardrailBlockRate: number;
  modeBreakdown: Array<{
    mode: string;
    count: number;
    sharePercent: number;
  }>;
  knowledgeGaps: Array<{
    id: string;
    username: string;
    query: string;
    spaceId: string;
    mode: string;
    reason: string;
    createdAt: string;
  }>;
}

export interface ActionableInsight {
  severity: 'healthy' | 'info' | 'warning' | 'critical';
  title: string;
  description: string;
  actionLabel: string;
  actionRoute: string;
}

export interface AdminOverview {
  window?: AnalyticsWindow | string;
  server: {
    platform: string;
    pythonVersion: string;
    uptimeSeconds: number;
    cpuPercent: number;
    memoryPercent: number;
    memoryUsedGb: number;
    memoryTotalGb: number;
    diskPercent: number;
    diskUsedGb: number;
    diskTotalGb: number;
  };
  health: {
    overall: string;
    components: Record<string, string>;
  };
  storage: {
    totalDocuments: number;
    totalChunks: number;
    totalEntities: number;
    totalRelationships: number;
    totalSizeBytes: number;
    vectorStoreSizeMb: number;
    lightragStorageSizeMb: number;
    embeddingCacheSize: number;
    embeddingCacheHits?: number;
    embeddingCacheMisses?: number;
    embeddingCacheHitRate?: number;
    spaces: Array<{
      id: string;
      name: string;
      documents: number;
      chunks: number;
      entities: number;
      relationships: number;
      storageMb: number;
    }>;
  };
  activeSessions: ActiveSessionRecord[];
  jobs: ProcessJobRecord[];
  usageTotals: { totalEvents: number; totalTokens: number; avgLatencyMs: number };
  usageByModel: Array<{
    taskType: string;
    provider: string;
    model: string;
    calls: number;
    promptTokens?: number;
    completionTokens?: number;
    totalTokens: number;
    estimatedCostUsd?: number;
    avgLatencyMs: number;
    errors: number;
    lastUsedAt: string;
  }>;
  usageByUser: Array<{
    userId: string;
    username: string;
    totalCalls: number;
    queryCalls: number;
    ingestCalls: number;
    totalTokens: number;
    estimatedCostUsd?: number;
    avgLatencyMs: number;
    lastActiveAt: string;
  }>;
  observability?: ObservabilityMetrics;
  retrievalHealth?: RetrievalHealthMetrics;
  insights?: ActionableInsight[];
  activeModels: Record<string, TaskModelConfig>;
  smartRetrieval: SmartRetrievalConfig;
  feedbackSummary?: FeedbackSummary;
}

export interface SpaceRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  isDefault: boolean;
  createdAt: string;
}

export interface ApiKeyRecord {
  id: string;
  userId: string;
  username: string;
  name: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt?: string | null;
}

export interface ConversationSummary {
  id: string;
  title: string;
  spaceId: string;
  mode: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
  preview: string;
}

export interface ConversationDetail {
  id: string;
  userId: string;
  title: string;
  spaceId: string;
  mode: string;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
}

export type QueryMode = 'mix' | 'hybrid' | 'local' | 'global' | 'naive' | 'vlm' | 'vector';

export interface MessageStatusStep {
  stage: string;
  label: string;
  detail?: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  multimodalContext?: Record<string, any>[];
  visionInputImages?: VisionInputImage[];
  metadata?: MessageMetadata;
  isStreaming?: boolean;
  statusStep?: MessageStatusStep;
  statusHistory?: MessageStatusStep[];
  error?: string;
  createdAt: string;
}

export interface Citation {
  index: number;
  documentId?: string;
  chunkIndex?: number | null;
  source: string;
  spaceId?: string;
  content: string;
  fullContent?: string;
  similarity: number;
  bm25Score?: number;
  rerankScore?: number;
  finalScore?: number;
  rerankerProvider?: string;
}

export interface DocumentChunkItem {
  id: string;
  chunkIndex: number;
  content: string;
  charCount: number;
  wordCount: number;
  spaceId: string;
  sourceName: string;
}

export interface DocumentChunksResponse {
  documentId: string;
  documentName: string;
  spaceId: string;
  engine: string;
  totalChunks: number;
  chunks: DocumentChunkItem[];
}

export interface PromptPreset {
  id: string;
  label: string;
  description: string;
  prompt: string;
}

export interface GovernanceSettings {
  enablePromptInjectionGuard: boolean;
  enableStrictGrounding: boolean;
  strictGroundingMinScore: number;
  fallbackMessage: string;
  enablePiiRedaction: boolean;
  activePreset: string;
  systemPrompt: string;
  updatedAt: string;
  presets: PromptPreset[];
}

export interface AuditLogRecord {
  id: string;
  userId: string;
  username: string;
  roles: string[];
  action: string;
  spaceId: string;
  mode: string;
  model: string;
  queryPreview: string;
  sourcesCount: number;
  status: 'allowed' | 'blocked' | 'denied' | 'error' | string;
  details: string;
  createdAt: string;
}

export interface FeedbackSummary {
  total: number;
  thumbsUp: number;
  thumbsDown: number;
  satisfactionRate: number;
  reasons: Array<{ reason: string; count: number }>;
  recent: Array<{
    id: string;
    username: string;
    rating: 'up' | 'down';
    reason: string;
    comment: string;
    query: string;
    answerPreview: string;
    mode: string;
    model: string;
    spaceId: string;
    createdAt: string;
  }>;
}

export interface MessageMetadata {
  model: string;
  tokens: number;
  latencyMs: number;
  mode?: string;
}

export interface VisionInputImage {
  id: string;
  path: string;
}

export interface Document {
  id: string;
  name: string;
  type: string;
  size: number;
  chunks: number;
  createdAt: string;
  sampleContent: string;
  status: string;
  engine: 'atlas' | 'vector' | string;
  spaceId: string;
  multimodalItems: number;
  errorMsg?: string | null;
  tags?: string[];
  hasOriginalFile?: boolean;
  mimeType?: string;
  summary?: string;
  keyPoints?: string[];
  suggestedQuestions?: string[];
  summarizedAt?: string | null;
}

export interface DocumentContentResponse {
  documentId: string;
  documentName: string;
  spaceId: string;
  engine: string;
  hasOriginalFile: boolean;
  mimeType: string;
  tags: string[];
  summary: string;
  keyPoints: string[];
  suggestedQuestions: string[];
  summaryModel: string;
  summarizedAt?: string | null;
  totalChunks: number;
  fullText: string;
  chunks: DocumentChunkItem[];
}

export interface Stats {
  totalDocuments: number;
  totalChunks: number;
  totalEntities: number;
  totalRelationships: number;
  totalSizeBytes: number;
  embeddingCacheSize: number;
  vectorStoreSizeMb: number;
  lightragStorageSizeMb: number;
  vectorStoreStatus: 'healthy' | 'degraded' | 'unhealthy' | 'unknown';
  embeddingServiceStatus: 'healthy' | 'degraded' | 'unhealthy' | 'unknown';
  generationServiceStatus: 'healthy' | 'degraded' | 'unhealthy' | 'unknown';
  atlasPipelineStatus: 'healthy' | 'degraded' | 'unhealthy' | 'unknown';
}

export interface Config {
  embeddingModel: string;
  generationModel: string;
  rerankerModel: string;
  topK: number;
  rerankTopK: number;
  similarityThreshold: number;
  temperature: number;
  maxTokens: number;
  streamEnabled: boolean;
  openaiApiKeyConfigured?: boolean;
  openaiApiKey?: string;
  parserType: 'mineru' | 'docling' | 'paddleocr' | string;
  parseMethod: 'auto' | 'ocr' | 'txt' | string;
  enableImageProcessing: boolean;
  enableTableProcessing: boolean;
  enableEquationProcessing: boolean;
  enableAudioProcessing: boolean;
  enableVideoProcessing: boolean;
  mergeContinuedTables: boolean;
  enableKnowledgeGraph: boolean;
  contextWindow: number;
  maxContextTokens: number;
  supportedFileExtensions?: string[];
}

export interface HealthResponse {
  status: string;
  version: string;
  components: Record<string, string>;
}

export interface ChatRequest {
  query: string;
  mode?: string;
  spaceId?: string;
  conversationId?: string;
  topK?: number;
  rerank?: boolean;
  stream?: boolean;
  temperature?: number;
  maxTokens?: number;
  model?: string;
  systemPrompt?: string;
  vlmEnhanced?: boolean;
  documentIds?: string[];
  tags?: string[];
}

export interface ChatResponse {
  content: string;
  citations: Citation[];
  metadata: MessageMetadata;
}

export interface QueryWithContextResponse {
  response: string;
  citations: Citation[];
  multimodalContext: Record<string, any>[];
  visionInputImages: VisionInputImage[];
  metadata: MessageMetadata;
}

export interface IngestResponse {
  filesProcessed: number;
  chunksCreated: number;
  errors: string[];
  jobId?: string;
  status?: string;
  queued?: boolean;
}

export interface EnhancedIngestRequest {
  filePaths?: string[];
  folderPath?: string;
  spaceId?: string;
  docType: string;
  chunkSize?: number;
  chunkOverlap?: number;
  embeddingProvider?: string;
  useAtlas: boolean;
  extractKnowledgeGraph: boolean;
  forceMultimodalReprocess: boolean;
  recursive: boolean;
  fileExtensions?: string[];
}

export interface EnhancedIngestResponse {
  filesProcessed: number;
  chunksCreated: number;
  multimodalItemsProcessed: number;
  knowledgeGraphEntities: number;
  errors: string[];
  processingTime: number;
  documents: DocumentProcessingResult[];
  jobId?: string;
  status?: string;
  queued?: boolean;
}

export interface DocumentProcessingResult {
  docId: string;
  filePath: string;
  success: boolean;
  contentBlocks: number;
  multimodalItems: number;
  textLength: number;
  processingTime: number;
  error?: string;
}

export interface TestConnectionRequest {
  apiKey: string;
}

export interface TestConnectionResponse {
  success: boolean;
  model?: string;
  response?: string;
  error?: string;
}

export interface ProcessPreprocessedRequest {
  outputDir: string;
  spaceId?: string;
  filePath?: string;
  fileStem?: string;
  parseMethod?: string;
  forceMultimodalReprocess?: boolean;
}

export interface Toast {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
  duration?: number;
}

export type Page = 'chat' | 'documents' | 'analytics' | 'settings';
export type Theme = 'light' | 'dark' | 'system';

export const DOC_TYPES = [
  { value: 'reference', label: 'Reference', description: 'Technical docs, manuals, specs' },
  { value: 'tutorial', label: 'Tutorial', description: 'Step-by-step guides, how-to' },
  { value: 'faq', label: 'FAQ', description: 'Questions & answers' },
  { value: 'code', label: 'Code', description: 'Source code & configs' },
  { value: 'research', label: 'Research', description: 'Papers, reports, tables' },
];

export const MODEL_OPTIONS = {
  embedding: [
    { value: 'text-embedding-3-small', label: 'text-embedding-3-small (1536d)' },
    { value: 'text-embedding-3-large', label: 'text-embedding-3-large (3072d)' },
    { value: 'text-embedding-ada-002', label: 'text-embedding-ada-002 (1536d)' },
  ],
  generation: [
    { value: 'gpt-4o-mini', label: 'GPT-4o Mini' },
    { value: 'gpt-4o', label: 'GPT-4o' },
    { value: 'gpt-4-turbo', label: 'GPT-4 Turbo' },
    { value: 'gpt-3.5-turbo', label: 'GPT-3.5 Turbo' },
  ],
  reranker: [
    { value: 'cross-encoder/ms-marco-MiniLM-L-6-v2', label: 'MS MARCO MiniLM L6 v2' },
    { value: 'cross-encoder/ms-marco-MiniLM-L-12-v2', label: 'MS MARCO MiniLM L12 v2' },
    { value: 'cross-encoder/stsb-distilroberta-base', label: 'STS-B DistilRoBERTa' },
  ],
  parser: [
    { value: 'omni', label: 'Atlas Omni-Parse (Universal · PDF, Scans, Screenshots, Plans, Equations, Office)' },
    { value: 'mineru', label: 'MinerU (PDF / Layout / Equations)' },
    { value: 'docling', label: 'Docling (Office / PDF / Tables)' },
    { value: 'paddleocr', label: 'PaddleOCR (Scanned / Images)' },
  ],
  parseMethod: [
    { value: 'auto', label: 'Auto (Recommended)' },
    { value: 'ocr', label: 'OCR (Force optical recognition)' },
    { value: 'txt', label: 'Text (Fast embedded text)' },
  ],
};

export const ACCEPTED_FILE_EXTENSIONS = [
  '.pdf', '.txt', '.md', '.rst', '.log', '.csv', '.tsv', '.json', '.yaml', '.yml', '.toml',
  '.html', '.htm', '.xml', '.svg',
  '.py', '.js', '.ts', '.jsx', '.tsx', '.go', '.rs', '.java', '.c', '.cpp', '.sql', '.sh', '.css',
  '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx',
  '.jpg', '.jpeg', '.png', '.bmp', '.tiff', '.tif', '.gif', '.webp', '.heic',
  '.mp3', '.wav', '.flac', '.m4a', '.ogg', '.wma', '.aac', '.opus',
  '.mp4', '.mov', '.webm', '.avi', '.mkv', '.flv', '.wmv', '.m4v',
];
