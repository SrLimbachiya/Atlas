/** Settings Page — Multi-Provider Task-Specific Model Router, Smart Retrieval & Atlas Multimodal Parser */

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  FlaskConical,
  HardDrive,
  Layers,
  Loader2,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserRound,
  Wand2,
} from 'lucide-react';
import { AboutDeveloperTab, AboutFullPageCanvas } from '@/components/AboutDeveloperTab';
import { AppearanceStudio } from '@/components/AppearanceStudio';
import { BackgroundJobsChip } from '@/components/BackgroundJobsChip';
import { DocsGuideButton } from '@/components/DocsGuideButton';
import { PwaInstallButton } from '@/components/PwaInstallControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ModelCombobox } from '@/components/ui/model-combobox';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  useAdminGovernance,
  useClearCache,
  useConfig,
  useDeleteAllLocalModels,
  useDeleteLocalModel,
  useDownloadLocalModel,
  useFetchProviderModels,
  useLocalModels,
  useModelRouting,
  useRerankSandbox,
  useTestTaskModel,
  useUpdateAdminGovernance,
  useUpdateConfig,
  useUpdateModelRouting,
} from '@/lib/api';
import {
  MODEL_OPTIONS,
  type Config,
  type FetchedProviderModel,
  type GovernanceSettings,
  type LocalModelPreset,
  type LocalModelRecord,
  type RerankSandboxResponse,
  type SmartRetrievalConfig,
  type TaskModelConfig,
} from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAuthStore, useConfigStore } from '@/stores';

const TASK_META: Array<{
  key: 'chat' | 'embedding' | 'retrieval' | 'reranker' | 'vision';
  title: string;
  badge: string;
  description: string;
  whenUsed: string;
}> = [
  {
    key: 'chat',
    title: 'Chat / Answer Generation Model',
    badge: 'Required for Chat & Summaries',
    description: 'Synthesizes final cited answers and generates AI document briefs.',
    whenUsed: 'Used every time a user asks a question or clicks Summarize on a document.',
  },
  {
    key: 'embedding',
    title: 'Embedding Model',
    badge: 'Required for Document Ingestion',
    description: 'Vectorizes uploaded chunks & search queries (re-ingest if changed).',
    whenUsed: 'Only this model is required to upload & index documents in Fast Vector mode — works 100% free & offline with Local SentenceTransformers.',
  },
  {
    key: 'retrieval',
    title: 'Retrieval & KG Extraction Model',
    badge: 'Optional · KG & Query Rewrite',
    description: 'Powers Knowledge Graph entity extraction, Query Rewrite, and HyDE.',
    whenUsed: 'Only used when ATLAS Knowledge Graph ingestion, Query Rewrite, or HyDE is enabled. Can reuse the exact same provider & key as Chat.',
  },
  {
    key: 'reranker',
    title: 'Re-arranger / Reranker Model',
    badge: 'Free Local Default',
    description: 'Re-scores top-K chunks with calibrated confidence & MMR diversity.',
    whenUsed: 'Runs locally for free via Cross-Encoder + BM25 by default — no extra API key required.',
  },
  {
    key: 'vision',
    title: 'Vision (VLM) Model',
    badge: 'Optional · Charts & Images',
    description: 'Analyzes extracted charts, PDF figures, and image attachments.',
    whenUsed: 'Only used when querying in VLM Vision mode or attaching images/charts.',
  },
];

const SINGLE_PROVIDER_PRESETS: Record<
  string,
  {
    label: string;
    note: string;
    needsKey: boolean;
    defaultBaseUrl?: string;
    buildTasks: (apiKey: string, baseUrl: string) => Record<string, Partial<TaskModelConfig>>;
  }
> = {
  openai: {
    label: 'OpenAI (1 Key for Everything)',
    note: 'Uses gpt-4o-mini (Chat/Retrieval/Vision), text-embedding-3-small (Embedding), and free Local Cross-Encoder (Reranker).',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'openai', model: 'gpt-4o-mini', baseUrl: '', apiKey },
      embedding: { provider: 'openai', model: 'text-embedding-3-small', baseUrl: '', apiKey, dimensions: 1536 },
      retrieval: { provider: 'openai', model: 'gpt-4o-mini', baseUrl: '', apiKey },
      vision: { provider: 'openai', model: 'gpt-4o-mini', baseUrl: '', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  gemini: {
    label: 'Google Gemini (1 Key for Everything)',
    note: 'Uses gemini-2.5-flash (Chat/Retrieval/Vision), text-embedding-004 (Embedding), and free Local Cross-Encoder (Reranker).',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'gemini', model: 'gemini-2.5-flash', baseUrl: '', apiKey },
      embedding: { provider: 'gemini', model: 'text-embedding-004', baseUrl: '', apiKey, dimensions: 768 },
      retrieval: { provider: 'gemini', model: 'gemini-2.5-flash', baseUrl: '', apiKey },
      vision: { provider: 'gemini', model: 'gemini-2.5-flash', baseUrl: '', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  anthropic: {
    label: 'Anthropic Claude (+ Free Local Embeddings)',
    note: 'Uses Claude 3.5 Sonnet/Haiku for Chat/Retrieval/Vision, and automatically pairs free Local SentenceTransformers for Embeddings (Anthropic has no embedding API).',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'anthropic', model: 'claude-3-5-sonnet-latest', baseUrl: '', apiKey },
      embedding: { provider: 'local', model: 'intfloat/multilingual-e5-base', baseUrl: '', dimensions: 768 },
      retrieval: { provider: 'anthropic', model: 'claude-3-5-haiku-latest', baseUrl: '', apiKey },
      vision: { provider: 'anthropic', model: 'claude-3-5-sonnet-latest', baseUrl: '', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  lmstudio: {
    label: 'LM Studio (100% Free & Offline Local)',
    note: 'Connects to LM Studio local server (port 1234) for Chat/Retrieval/Embeddings/Vision + Local Cross-Encoder. Auto-detects loaded models!',
    needsKey: false,
    defaultBaseUrl: 'http://localhost:1234/v1',
    buildTasks: (_, baseUrl) => {
      const url = baseUrl.trim() || 'http://localhost:1234/v1';
      return {
        chat: { provider: 'lmstudio', model: 'local-model', baseUrl: url },
        embedding: { provider: 'local', model: 'intfloat/multilingual-e5-base', baseUrl: '', dimensions: 768 },
        retrieval: { provider: 'lmstudio', model: 'local-model', baseUrl: url },
        vision: { provider: 'lmstudio', model: 'local-model', baseUrl: url },
        reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
      };
    },
  },
  ollama: {
    label: 'Ollama (100% Free & Offline Local)',
    note: 'Zero API cost — uses local Ollama models (llama3.2, nomic-embed-text, qwen2.5vl) + Local Cross-Encoder.',
    needsKey: false,
    defaultBaseUrl: 'http://localhost:11434/v1',
    buildTasks: (_, baseUrl) => {
      const url = baseUrl.trim() || 'http://localhost:11434/v1';
      return {
        chat: { provider: 'ollama', model: 'llama3.2', baseUrl: url },
        embedding: { provider: 'ollama', model: 'nomic-embed-text', baseUrl: url, dimensions: 768 },
        retrieval: { provider: 'ollama', model: 'llama3.2', baseUrl: url },
        vision: { provider: 'ollama', model: 'qwen2.5vl', baseUrl: url },
        reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
      };
    },
  },
  nvidia: {
    label: 'NVIDIA NIM (1 Key for All Tasks)',
    note: 'Uses Llama 3.3 70B (Chat/Retrieval), NV-EmbedQA (Embedding), Llama 3.2 Vision, and NVIDIA NIM Reranker.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'nvidia', model: 'meta/llama-3.3-70b-instruct', baseUrl: 'https://integrate.api.nvidia.com/v1', apiKey },
      embedding: { provider: 'nvidia', model: 'nvidia/nv-embedqa-e5-v5', baseUrl: 'https://integrate.api.nvidia.com/v1', apiKey, dimensions: 1024 },
      retrieval: { provider: 'nvidia', model: 'meta/llama-3.1-8b-instruct', baseUrl: 'https://integrate.api.nvidia.com/v1', apiKey },
      vision: { provider: 'nvidia', model: 'meta/llama-3.2-90b-vision-instruct', baseUrl: 'https://integrate.api.nvidia.com/v1', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  groq: {
    label: 'Groq (Ultra-Fast LPU + Free Local Embeddings)',
    note: 'Blazing-fast Llama 3.3 70B & Llama 4 Scout Vision on Groq, paired with free Local SentenceTransformers embeddings & Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'groq', model: 'llama-3.3-70b-versatile', baseUrl: 'https://api.groq.com/openai/v1', apiKey },
      embedding: { provider: 'local', model: 'intfloat/multilingual-e5-base', baseUrl: '', dimensions: 768 },
      retrieval: { provider: 'groq', model: 'llama-3.1-8b-instant', baseUrl: 'https://api.groq.com/openai/v1', apiKey },
      vision: { provider: 'groq', model: 'meta-llama/llama-4-scout-17b-16e-instruct', baseUrl: 'https://api.groq.com/openai/v1', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  deepseek: {
    label: 'DeepSeek (+ Free Local Embeddings)',
    note: 'Uses deepseek-chat for Chat/Retrieval paired with free Local SentenceTransformers embeddings & Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'deepseek', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1', apiKey },
      embedding: { provider: 'local', model: 'intfloat/multilingual-e5-base', baseUrl: '', dimensions: 768 },
      retrieval: { provider: 'deepseek', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  mistral: {
    label: 'Mistral AI (1 Key for Everything)',
    note: 'Uses mistral-large-latest (Chat), mistral-small-latest (Retrieval), mistral-embed (Embeddings), and Pixtral (Vision).',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'mistral', model: 'mistral-large-latest', baseUrl: 'https://api.mistral.ai/v1', apiKey },
      embedding: { provider: 'mistral', model: 'mistral-embed', baseUrl: 'https://api.mistral.ai/v1', apiKey, dimensions: 1024 },
      retrieval: { provider: 'mistral', model: 'mistral-small-latest', baseUrl: 'https://api.mistral.ai/v1', apiKey },
      vision: { provider: 'mistral', model: 'pixtral-large-latest', baseUrl: 'https://api.mistral.ai/v1', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  together: {
    label: 'Together AI (1 Key for Everything)',
    note: 'Uses Llama 3.3 70B Turbo, BGE-Large embeddings, Llama 3.2 Vision, and free Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'together', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', baseUrl: 'https://api.together.xyz/v1', apiKey },
      embedding: { provider: 'together', model: 'BAAI/bge-large-en-v1.5', baseUrl: 'https://api.together.xyz/v1', apiKey, dimensions: 1024 },
      retrieval: { provider: 'together', model: 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo', baseUrl: 'https://api.together.xyz/v1', apiKey },
      vision: { provider: 'together', model: 'meta-llama/Llama-3.2-90B-Vision-Instruct-Turbo', baseUrl: 'https://api.together.xyz/v1', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  fireworks: {
    label: 'Fireworks AI (Fast Open Weights)',
    note: 'Uses Fireworks Llama 3.3 70B, Nomic embeddings, Llama 3.2 Vision, and free Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'fireworks', model: 'accounts/fireworks/models/llama-v3p3-70b-instruct', baseUrl: 'https://api.fireworks.ai/inference/v1', apiKey },
      embedding: { provider: 'fireworks', model: 'nomic-ai/nomic-embed-text-v1.5', baseUrl: 'https://api.fireworks.ai/inference/v1', apiKey, dimensions: 768 },
      retrieval: { provider: 'fireworks', model: 'accounts/fireworks/models/llama-v3p1-8b-instruct', baseUrl: 'https://api.fireworks.ai/inference/v1', apiKey },
      vision: { provider: 'fireworks', model: 'accounts/fireworks/models/llama-v3p2-90b-vision-instruct', baseUrl: 'https://api.fireworks.ai/inference/v1', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  xai: {
    label: 'xAI Grok (+ Free Local Embeddings)',
    note: 'Uses Grok 3 / Grok 3 Mini / Grok 2 Vision with free Local SentenceTransformers embeddings & Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'xai', model: 'grok-3-mini', baseUrl: 'https://api.x.ai/v1', apiKey },
      embedding: { provider: 'local', model: 'intfloat/multilingual-e5-base', baseUrl: '', dimensions: 768 },
      retrieval: { provider: 'xai', model: 'grok-3-mini', baseUrl: 'https://api.x.ai/v1', apiKey },
      vision: { provider: 'xai', model: 'grok-2-vision-latest', baseUrl: 'https://api.x.ai/v1', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  cerebras: {
    label: 'Cerebras (Ultra-Fast + Free Local Embeddings)',
    note: 'Ultra-fast Cerebras Llama 3.3 70B paired with free Local SentenceTransformers embeddings & Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'cerebras', model: 'llama-3.3-70b', baseUrl: 'https://api.cerebras.ai/v1', apiKey },
      embedding: { provider: 'local', model: 'intfloat/multilingual-e5-base', baseUrl: '', dimensions: 768 },
      retrieval: { provider: 'cerebras', model: 'llama3.1-8b', baseUrl: 'https://api.cerebras.ai/v1', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  sambanova: {
    label: 'SambaNova (+ Free Local Embeddings)',
    note: 'Fast SambaNova Llama 3.3 70B & Vision paired with free Local SentenceTransformers embeddings & Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'sambanova', model: 'Meta-Llama-3.3-70B-Instruct', baseUrl: 'https://api.sambanova.ai/v1', apiKey },
      embedding: { provider: 'local', model: 'intfloat/multilingual-e5-base', baseUrl: '', dimensions: 768 },
      retrieval: { provider: 'sambanova', model: 'Meta-Llama-3.1-8B-Instruct', baseUrl: 'https://api.sambanova.ai/v1', apiKey },
      vision: { provider: 'sambanova', model: 'Llama-3.2-90B-Vision-Instruct', baseUrl: 'https://api.sambanova.ai/v1', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
  openrouter: {
    label: 'OpenRouter (1 Key for Multi-Vendor Models)',
    note: 'Routes Chat/Retrieval/Vision/Embeddings through OpenRouter with a single key + free Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'openrouter', model: 'openai/gpt-4o-mini', baseUrl: '', apiKey },
      embedding: { provider: 'openrouter', model: 'openai/text-embedding-3-small', baseUrl: '', apiKey, dimensions: 1536 },
      retrieval: { provider: 'openrouter', model: 'openai/gpt-4o-mini', baseUrl: '', apiKey },
      vision: { provider: 'openrouter', model: 'openai/gpt-4o', baseUrl: '', apiKey },
      reranker: { provider: 'local', model: 'jinaai/jina-reranker-v2-base-multilingual', baseUrl: '' },
    }),
  },
};

export function SettingsPage() {
  const { user } = useAuthStore();
  const isAdmin = Boolean(user?.isSuperAdmin);

  const { data: serverConfig } = useConfig();
  const { data: routingData } = useModelRouting(isAdmin);
  const { data: localModelsData, refetch: refetchLocalModels } = useLocalModels(isAdmin);
  const { data: govData } = useAdminGovernance(isAdmin);
  const updateConfig = useUpdateConfig();
  const updateRouting = useUpdateModelRouting();
  const downloadLocalModel = useDownloadLocalModel();
  const deleteLocalModel = useDeleteLocalModel();
  const deleteAllLocalModels = useDeleteAllLocalModels();
  const updateGovernance = useUpdateAdminGovernance();
  const testTaskModel = useTestTaskModel();
  const fetchProviderModels = useFetchProviderModels();
  const rerankSandbox = useRerankSandbox();
  const clearCache = useClearCache();

  const { config, setConfig } = useConfigStore();

  const [taskDrafts, setTaskDrafts] = useState<Record<string, TaskModelConfig>>({});
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [smartDraft, setSmartDraft] = useState<SmartRetrievalConfig>({
    enableQueryRewrite: false,
    enableHyde: false,
    enableReranking: true,
    enableHybridSearch: true,
    hybridAlpha: 0.7,
    enableDiversity: true,
    diversityLambda: 0.72,
    minRerankScore: 0.15,
    maxChunksPerDoc: 3,
    topK: 10,
    rerankTopK: 5,
    similarityThreshold: 0.0,
  });
  const [testingTask, setTestingTask] = useState<string | null>(null);
  const [fetchingTask, setFetchingTask] = useState<string | null>(null);
  const [fetchedModelsByTask, setFetchedModelsByTask] = useState<
    Record<string, { provider: string; models: FetchedProviderModel[]; hasFetched: boolean }>
  >({});
  const [sandboxQuery, setSandboxQuery] = useState('');
  const [sandboxSpaceId, setSandboxSpaceId] = useState('all');
  const [sandboxResult, setSandboxResult] = useState<RerankSandboxResponse | null>(null);
  const [rerankActiveStep, setRerankActiveStep] = useState<number>(-1);
  const [rerankElapsedMs, setRerankElapsedMs] = useState<number>(0);
  const [activeSettingsTab, setActiveSettingsTab] = useState<string>(isAdmin ? 'router' : 'appearance');
  const [govDraft, setGovDraft] = useState<GovernanceSettings | null>(null);

  // Single-Provider Quick Setup state
  const [quickProvider, setQuickProvider] = useState<string>('openai');
  const [quickApiKey, setQuickApiKey] = useState('');
  const [quickBaseUrl, setQuickBaseUrl] = useState('http://localhost:11434/v1');

  // Local Model Manager (BYOM) state
  const [customModelId, setCustomModelId] = useState('');
  const [customModelTask, setCustomModelTask] = useState<'embedding' | 'reranker'>('embedding');
  const [localLangFilter, setLocalLangFilter] = useState<'all' | 'multilingual' | 'english'>('all');

  const localModels = localModelsData?.models || [];
  const localPresets = localModelsData?.presets || [];
  const systemProfile = localModelsData?.systemProfile;
  const localModelMap = new Map<string, LocalModelRecord>(localModels.map((m) => [m.id, m]));
  const downloadedLocalCount = localModels.filter((m) => m.status === 'downloaded').length;
  const totalDownloadedLocalMb = localModels.reduce((sum, m) => sum + (m.status === 'downloaded' ? m.diskSizeMb : 0), 0);
  const downloadingCount = localModels.filter((m) => m.status === 'downloading').length;

  const handleDeleteAllLocalModels = async () => {
    if (downloadedLocalCount === 0) return;
    const confirmed = window.confirm(
      `Delete all ${downloadedLocalCount} downloaded local model(s) and free ${totalDownloadedLocalMb.toFixed(1)} MB of disk space?\n\nYou can re-download any model anytime.`
    );
    if (!confirmed) return;
    try {
      const res = await deleteAllLocalModels.mutateAsync();
      toast.success(`Deleted ${res.deletedCount} local model(s)`, {
        description: `Reclaimed ${res.freedMb} MB of storage space.`,
      });
    } catch (err) {
      toast.error('Failed to delete local models', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  const handleDeletePresetPair = async (preset: LocalModelPreset) => {
    const targets: string[] = [];
    if (preset.embeddingStatus === 'downloaded') targets.push(preset.embeddingModel);
    if (preset.rerankerStatus === 'downloaded') targets.push(preset.rerankerModel);
    if (targets.length === 0) return;

    const confirmed = window.confirm(
      `Delete downloaded model(s) for "${preset.name}"?\n\n${targets.join('\n')}\n\nThis frees disk space immediately and can be re-downloaded anytime.`
    );
    if (!confirmed) return;

    try {
      let totalFreed = 0;
      for (const mid of targets) {
        const res = await deleteLocalModel.mutateAsync(mid);
        totalFreed += res.freedMb || 0;
      }
      toast.success(`Deleted ${targets.length} model(s) from "${preset.name}"`, {
        description: `Reclaimed ${totalFreed.toFixed(1)} MB of storage space.`,
      });
    } catch (err) {
      toast.error('Failed to delete pair', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  const handleApplyLocalPreset = async (preset: LocalModelPreset) => {
    try {
      const started: string[] = [];
      if (preset.embeddingStatus !== 'downloaded' && preset.embeddingStatus !== 'downloading') {
        await downloadLocalModel.mutateAsync({ modelId: preset.embeddingModel, taskType: 'embedding' });
        started.push(preset.embeddingModel);
      }
      if (preset.rerankerStatus !== 'downloaded' && preset.rerankerStatus !== 'downloading') {
        await downloadLocalModel.mutateAsync({ modelId: preset.rerankerModel, taskType: 'reranker' });
        started.push(preset.rerankerModel);
      }

      await updateRouting.mutateAsync({
        tasks: {
          embedding: {
            ...(taskDrafts.embedding || {}),
            provider: 'local',
            model: preset.embeddingModel,
            baseUrl: '',
            dimensions: preset.embeddingDimensions,
          },
          reranker: {
            ...(taskDrafts.reranker || {}),
            provider: 'local',
            model: preset.rerankerModel,
            baseUrl: '',
          },
        },
      });
      await refetchLocalModels();

      if (started.length > 0) {
        toast.success(`Selected ${preset.name} & started downloading`, {
          description: `Downloading ${started.join(' + ')} into backend/data/models/. Progress updates live.`,
        });
      } else {
        toast.success(`Activated ${preset.name}`, {
          description: `${preset.embeddingModel} (${preset.embeddingDimensions}d) + ${preset.rerankerModel}`,
        });
      }
    } catch (err) {
      toast.error('Failed to apply model preset', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  const handleDownloadLocalModel = async (modelId: string, taskType: 'embedding' | 'reranker') => {
    const clean = modelId.trim();
    if (!clean) {
      toast.error('Enter a HuggingFace model ID first');
      return;
    }
    try {
      await downloadLocalModel.mutateAsync({ modelId: clean, taskType });
      toast.success(`Downloading ${clean}`, {
        description: 'Downloading into backend/data/models/ in the background. Progress updates live.',
      });
    } catch (err) {
      toast.error('Failed to start download', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  const handleDeleteLocalModel = async (m: LocalModelRecord) => {
    const confirmed = window.confirm(
      `Delete local model "${m.id}" (${m.diskSizeMb} MB)?\n\nThis removes the downloaded weights from disk and frees space. You can re-download it anytime.`
    );
    if (!confirmed) return;
    try {
      const res = await deleteLocalModel.mutateAsync(m.id);
      if (res.deleted) {
        toast.success(`Deleted ${m.id}`, {
          description: `Freed ${res.freedMb} MB from disk.`,
        });
      } else {
        toast.info(`${m.id} was not found on disk`);
      }
    } catch (err) {
      toast.error('Failed to delete local model', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  const handleActivateLocalModel = async (m: LocalModelRecord) => {
    const taskKey = m.taskType;
    const current = taskDrafts[taskKey];
    const nextTask: Partial<TaskModelConfig> = {
      ...(current || {}),
      provider: 'local',
      model: m.id,
      baseUrl: '',
      ...(taskKey === 'embedding' && m.dimensions > 0 ? { dimensions: m.dimensions } : {}),
    };
    try {
      await updateRouting.mutateAsync({ tasks: { [taskKey]: nextTask } });
      await refetchLocalModels();
      toast.success(`Activated ${m.id} for ${taskKey === 'embedding' ? 'Embeddings' : 'Re-arranger'}`, {
        description:
          taskKey === 'embedding'
            ? 'Tip: If dimensions changed, run a Re-ingest from Command Center so all documents share the same vector space.'
            : 'Re-arranger will now score search results using this local model.',
      });
    } catch (err) {
      toast.error('Failed to activate model', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  const handleApplySingleProvider = async () => {
    const preset = SINGLE_PROVIDER_PRESETS[quickProvider];
    if (!preset) return;
    if (preset.needsKey && !quickApiKey.trim()) {
      toast.error('Please enter your API key first');
      return;
    }
    try {
      const tasks = preset.buildTasks(quickApiKey.trim(), quickBaseUrl);
      await updateRouting.mutateAsync({ tasks });
      setQuickApiKey('');
      toast.success(`Configured all Atlas tasks using ${preset.label}`);
    } catch (err) {
      toast.error('Failed to apply single-provider setup', {
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  useEffect(() => {
    if (serverConfig) setConfig(serverConfig);
  }, [serverConfig, setConfig]);

  useEffect(() => {
    if (routingData) {
      setTaskDrafts(routingData.tasks);
      setSmartDraft(routingData.smartRetrieval);
    }
  }, [routingData]);

  useEffect(() => {
    if (govData) {
      setGovDraft(govData);
    }
  }, [govData]);

  const handleSaveGovernance = async (next: GovernanceSettings) => {
    setGovDraft(next);
    try {
      await updateGovernance.mutateAsync({
        enablePromptInjectionGuard: next.enablePromptInjectionGuard,
        enableStrictGrounding: next.enableStrictGrounding,
        strictGroundingMinScore: next.strictGroundingMinScore,
        fallbackMessage: next.fallbackMessage,
        enablePiiRedaction: next.enablePiiRedaction,
        activePreset: next.activePreset,
        systemPrompt: next.systemPrompt,
      });
      toast.success('Governance & prompt settings saved');
    } catch (err) {
      toast.error('Failed to save governance settings', {
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const patchConfig = async (updates: Partial<Config>, msg?: string) => {
    setConfig(updates);
    try {
      await updateConfig.mutateAsync(updates);
      if (msg) toast.success(msg);
    } catch (err) {
      toast.error('Failed to save setting', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleSaveTask = async (taskKey: string) => {
    const draft = taskDrafts[taskKey];
    if (!draft) return;
    try {
      await updateRouting.mutateAsync({
        tasks: {
          [taskKey]: {
            ...draft,
            apiKey: keyDrafts[taskKey] || undefined,
          },
        },
      });
      setKeyDrafts((prev) => ({ ...prev, [taskKey]: '' }));
      toast.success(`Saved '${taskKey}' model (${draft.provider}/${draft.model})`);
    } catch (err) {
      toast.error('Failed to save model config', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleFetchModels = async (taskKey: string) => {
    const draft = taskDrafts[taskKey];
    if (!draft) return;
    setFetchingTask(taskKey);
    try {
      const res = await fetchProviderModels.mutateAsync({
        provider: draft.provider,
        taskType: taskKey,
        apiKey: keyDrafts[taskKey]?.trim() || undefined,
        baseUrl: draft.baseUrl?.trim() || undefined,
      });
      if (res.success) {
        setFetchedModelsByTask((prev) => ({
          ...prev,
          [taskKey]: { provider: draft.provider, models: res.models || [], hasFetched: true },
        }));
        if (res.models.length > 0) {
          toast.success(res.message || `Fetched ${res.models.length} models`);
        } else {
          toast.info(res.message || 'No models returned — you can type a custom model ID');
        }
      } else {
        setFetchedModelsByTask((prev) => ({
          ...prev,
          [taskKey]: { provider: draft.provider, models: [], hasFetched: true },
        }));
        toast.error('Could not fetch models', { description: res.error || 'Check your API key or endpoint' });
      }
    } catch (err) {
      toast.error('Fetch models failed', { description: err instanceof Error ? err.message : 'Unknown error' });
    } finally {
      setFetchingTask(null);
    }
  };

  const handleTestTask = async (taskKey: string) => {
    setTestingTask(taskKey);
    try {
      const res = await testTaskModel.mutateAsync(taskKey);
      if (res.success) {
        toast.success(`${taskKey.toUpperCase()} OK`, { description: res.message });
      } else {
        toast.error(`${taskKey.toUpperCase()} failed`, { description: res.error });
      }
    } catch (err) {
      toast.error('Test failed', { description: String(err) });
    } finally {
      setTestingTask(null);
    }
  };

  const handleSaveSmartRetrieval = async (next: SmartRetrievalConfig) => {
    setSmartDraft(next);
    try {
      await updateRouting.mutateAsync({ smartRetrieval: next });
      toast.success('Smart retrieval settings updated');
    } catch (err) {
      toast.error('Failed to update', { description: String(err) });
    }
  };

  const runManualRerank = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? sandboxQuery).trim() || 'Summarize the key findings, numbers, and important details';
    if (!sandboxQuery.trim() && !overrideQuery) {
      setSandboxQuery(q);
    } else if (overrideQuery) {
      setSandboxQuery(overrideQuery);
    }

    const t0 = Date.now();
    setRerankActiveStep(0);
    setRerankElapsedMs(0);

    // Advance live visual stepper while the multi-stage backend pipeline executes
    const stageTimer = window.setInterval(() => {
      const elapsed = Date.now() - t0;
      setRerankElapsedMs(elapsed);
      if (elapsed < 180) setRerankActiveStep(0);
      else if (elapsed < 480) setRerankActiveStep(1);
      else if (elapsed < 900) setRerankActiveStep(2);
      else if (elapsed < 2200) setRerankActiveStep(3);
      else setRerankActiveStep(4);
    }, 80);

    try {
      const res = await rerankSandbox.mutateAsync({
        query: q,
        spaceId: sandboxSpaceId,
        topK: smartDraft.topK,
        rerankTopK: smartDraft.rerankTopK,
      });
      setSandboxResult(res);
      toast.success('Manual re-rank complete', {
        description: `${res.before.length} candidates → ${res.after.length} ranked in ${res.totalLatencyMs ?? res.diagnostics.latencyMs ?? 0}ms`,
      });
    } catch (err) {
      toast.error('Manual re-rank failed', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      window.clearInterval(stageTimer);
      setRerankActiveStep(-1);
    }
  };

  const handleRunSandbox = async (e: React.FormEvent) => {
    e.preventDefault();
    await runManualRerank();
  };

  if (!isAdmin) {
    return (
      <div className="relative flex h-full flex-col overflow-hidden bg-background">
        {activeSettingsTab === 'about' && <AboutFullPageCanvas />}
        <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 sm:px-6 bg-background/80 backdrop-blur-md">
          <div className="min-w-0">
            <h1 className="text-base font-semibold tracking-tight truncate">Appearance &amp; Personalization</h1>
            <p className="text-xs text-muted-foreground truncate">
              Customize Atlas themes, accent colors, fonts, sidebar, tabs, and workspace layout
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <BackgroundJobsChip />
            <DocsGuideButton />
            <PwaInstallButton />
          </div>
        </header>
        <div className="relative z-10 flex-1 overflow-y-auto px-3 sm:px-6 py-4">
          <div className="mx-auto max-w-4xl">
            <Tabs value={activeSettingsTab === 'about' ? 'about' : 'appearance'} onValueChange={setActiveSettingsTab} className="space-y-4">
              <TabsList className="grid w-full max-w-sm grid-cols-2">
                <TabsTrigger value="appearance" className="gap-1.5 text-xs">
                  <Palette className="h-3.5 w-3.5" />
                  Appearance
                </TabsTrigger>
                <TabsTrigger value="about" className="gap-1.5 text-xs">
                  <UserRound className="h-3.5 w-3.5" />
                  About Developer
                </TabsTrigger>
              </TabsList>
              <TabsContent value="appearance">
                <AppearanceStudio />
              </TabsContent>
              <TabsContent value="about">
                <AboutDeveloperTab />
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-background">
      {activeSettingsTab === 'about' && <AboutFullPageCanvas />}
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 sm:px-6 bg-background/80 backdrop-blur-md">
        <div className="min-w-0">
          <h1 className="text-base font-semibold tracking-tight truncate">Settings & Multi-Model Router</h1>
          <p className="text-xs text-muted-foreground truncate">
            20+ providers: OpenAI, Anthropic, Gemini, Ollama, LM Studio, NVIDIA NIM, Groq, OpenRouter, DeepSeek, Mistral, Together, Fireworks, xAI, Voyage &amp; more
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <BackgroundJobsChip />
          <DocsGuideButton />
          <PwaInstallButton />
        </div>
      </header>

      <div className="relative z-10 flex-1 overflow-y-auto px-3 sm:px-6 py-4">
        <div className="mx-auto max-w-4xl">
          <Tabs value={activeSettingsTab} onValueChange={setActiveSettingsTab} className="space-y-4">
            <div className="overflow-x-auto pb-1">
              <TabsList className="inline-flex w-auto sm:grid sm:w-full sm:grid-cols-6">
                <TabsTrigger value="router" className="gap-1.5 text-xs"><Cpu className="h-3.5 w-3.5" />Model Router</TabsTrigger>
                <TabsTrigger value="smart" className="gap-1.5 text-xs"><Sparkles className="h-3.5 w-3.5" />Smart Retrieval</TabsTrigger>
                <TabsTrigger value="governance" className="gap-1.5 text-xs"><ShieldCheck className="h-3.5 w-3.5" />Guardrails</TabsTrigger>
                <TabsTrigger value="multimodal" className="gap-1.5 text-xs"><Layers className="h-3.5 w-3.5" />Multimodal</TabsTrigger>
                <TabsTrigger value="appearance" className="gap-1.5 text-xs"><Palette className="h-3.5 w-3.5" />Appearance</TabsTrigger>
                <TabsTrigger value="about" className="gap-1.5 text-xs"><UserRound className="h-3.5 w-3.5" />About</TabsTrigger>
              </TabsList>
            </div>

            {/* ── TAB 1: MULTI-PROVIDER TASK MODEL ROUTER ────────────── */}
            <TabsContent value="router" className="space-y-4">
              {/* Single-Provider Quick Setup & Model Requirement Guide */}
              <Card className="border-primary/25 bg-primary/[0.03] shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Wand2 className="h-4 w-4 text-primary" />
                    Have Only One Provider or One API Key? (Quick Setup & Usage Guide)
                  </CardTitle>
                  <CardDescription className="text-xs leading-relaxed">
                    You do <strong>not</strong> need 5 different API keys. Use this guide to see what each slot actually does, or apply one provider to every task in a single click.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="rounded-xl border bg-card p-3 space-y-1">
                      <div className="font-semibold text-foreground">1. Uploading Documents</div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        <strong>Only the Embedding Model</strong> is required for Fast Vector ingestion — already works <strong>100% free &amp; offline</strong> via Local SentenceTransformers. (Knowledge Graph mode also uses Retrieval.)
                      </p>
                    </div>
                    <div className="rounded-xl border bg-card p-3 space-y-1">
                      <div className="font-semibold text-foreground">2. Asking Questions</div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Uses the <strong>Chat Model</strong> to synthesize cited answers &amp; AI summaries. Your <strong>Reranker</strong> already runs free &amp; locally via Cross-Encoder + BM25.
                      </p>
                    </div>
                    <div className="rounded-xl border bg-card p-3 space-y-1">
                      <div className="font-semibold text-foreground">3. Optional Add-Ons</div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        <strong>Retrieval</strong> (KG / Query Rewrite) and <strong>Vision</strong> (charts &amp; images) can reuse your exact same Chat provider &amp; key.
                      </p>
                    </div>
                  </div>

                  {/* One-Click Apply Single Provider */}
                  <div className="rounded-xl border bg-card p-3.5 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                      <div className="space-y-1">
                        <Label className="text-xs">Choose Your Single Provider</Label>
                        <Select
                          value={quickProvider}
                          onValueChange={(val) => {
                            setQuickProvider(val);
                            const preset = SINGLE_PROVIDER_PRESETS[val];
                            if (preset?.defaultBaseUrl) setQuickBaseUrl(preset.defaultBaseUrl);
                          }}
                        >
                          <SelectTrigger className="h-9 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries(SINGLE_PROVIDER_PRESETS).map(([id, p]) => (
                              <SelectItem key={id} value={id} className="text-xs">
                                {p.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {SINGLE_PROVIDER_PRESETS[quickProvider]?.needsKey ? (
                        <div className="space-y-1">
                          <Label className="text-xs">Single API Key</Label>
                          <Input
                            type="password"
                            value={quickApiKey}
                            onChange={(e) => setQuickApiKey(e.target.value)}
                            placeholder="Paste your single provider key..."
                            className="h-9 font-mono text-xs"
                          />
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <Label className="text-xs">Local Server Endpoint</Label>
                          <Input
                            value={quickBaseUrl}
                            onChange={(e) => setQuickBaseUrl(e.target.value)}
                            placeholder={SINGLE_PROVIDER_PRESETS[quickProvider]?.defaultBaseUrl || 'http://localhost:11434/v1'}
                            className="h-9 font-mono text-xs"
                          />
                        </div>
                      )}

                      <Button
                        size="sm"
                        className="h-9 text-xs rounded-xl"
                        onClick={handleApplySingleProvider}
                        disabled={updateRouting.isPending}
                      >
                        {updateRouting.isPending ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        Apply to All Tasks
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {SINGLE_PROVIDER_PRESETS[quickProvider]?.note}
                    </p>
                  </div>
                </CardContent>
              </Card>

              {TASK_META.map(({ key, title, badge, description, whenUsed }) => {
                const draft = taskDrafts[key];
                const providers = routingData?.catalog?.[key]?.providers || [];
                const needsKey = draft && !['local', 'ollama', 'lmstudio', 'vllm', 'none', 'llm'].includes(draft.provider);
                const fetchedEntry =
                  draft && fetchedModelsByTask[key]?.provider === draft.provider
                    ? fetchedModelsByTask[key]
                    : undefined;
                const localStatus =
                  draft && draft.provider === 'local' && (key === 'embedding' || key === 'reranker')
                    ? localModelMap.get(draft.model)
                    : undefined;

                if (!draft) return null;

                return (
                  <Card key={key}>
                    <CardHeader className="pb-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <CardTitle className="text-sm">{title}</CardTitle>
                            <Badge variant="outline" className="text-[10px] font-medium px-1.5 py-0 border-primary/30 text-primary bg-primary/5">
                              {badge}
                            </Badge>
                          </div>
                          <CardDescription className="text-xs">{description}</CardDescription>
                          <p className="text-[11px] text-muted-foreground/90">{whenUsed}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {draft.provider === 'local' && (key === 'embedding' || key === 'reranker') && (
                            localStatus?.status === 'downloaded' ? (
                              <Badge variant="outline" className="text-[11px] gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="h-3 w-3" />
                                Downloaded · {localStatus.diskSizeMb} MB
                              </Badge>
                            ) : localStatus?.status === 'downloading' ? (
                              <Badge variant="outline" className="text-[11px] gap-1 border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Downloading · {Math.round(localStatus.progress)}%
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[11px] gap-1 border-muted-foreground/30 text-muted-foreground">
                                <Download className="h-3 w-3" />
                                Not Downloaded
                              </Badge>
                            )
                          )}
                          <Badge variant={draft.apiKeyConfigured ? 'secondary' : 'outline'} className="text-[11px] gap-1">
                            {draft.apiKeyConfigured && <CheckCircle2 className="h-3 w-3 text-emerald-500" />}
                            {draft.provider}/{draft.model || 'select model'}
                          </Badge>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {/* Row 1: Provider + API Key (or Base URL for key-free endpoints) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs">1. Provider</Label>
                          <Select
                            value={draft.provider}
                            onValueChange={(prov) => {
                              const defaultUrl = routingData?.defaultUrls?.[prov] || '';
                              const savedTask = routingData?.tasks?.[key];
                              const restoredModel =
                                savedTask && savedTask.provider === prov
                                  ? savedTask.model
                                  : prov === 'none'
                                    ? 'none'
                                    : prov === 'llm'
                                      ? 'retrieval-llm'
                                      : '';
                              setFetchedModelsByTask((prev) => {
                                const next = { ...prev };
                                delete next[key];
                                return next;
                              });
                              setTaskDrafts((prev) => ({
                                ...prev,
                                [key]: {
                                  ...draft,
                                  provider: prov,
                                  model: restoredModel,
                                  baseUrl: defaultUrl,
                                  dimensions:
                                    key === 'embedding'
                                      ? prov === 'local'
                                        ? 768
                                        : ['ollama', 'gemini', 'fireworks'].includes(prov)
                                          ? 768
                                          : ['nvidia', 'mistral', 'voyage', 'jina', 'cohere', 'together'].includes(prov)
                                            ? 1024
                                            : 1536
                                      : draft.dimensions,
                                },
                              }));
                            }}
                          >
                            <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {providers.map((p) => (
                                <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {needsKey ? (
                          <div className="space-y-1">
                            <Label className="text-xs">
                              2. API Key {draft.apiKeyConfigured ? '(saved — enter to override)' : '(required before fetching)'}
                            </Label>
                            <Input
                              type="password"
                              value={keyDrafts[key] || ''}
                              onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [key]: e.target.value }))}
                              placeholder={draft.apiKeyConfigured ? '•••••••• (saved — ready to fetch)' : 'Paste API key...'}
                              className="h-9 font-mono text-xs"
                            />
                          </div>
                        ) : draft.provider !== 'local' && draft.provider !== 'none' && draft.provider !== 'llm' ? (
                          <div className="space-y-1">
                            <Label className="text-xs">2. Local Server Base URL</Label>
                            <Input
                              value={draft.baseUrl}
                              onChange={(e) =>
                                setTaskDrafts((prev) => ({ ...prev, [key]: { ...draft, baseUrl: e.target.value } }))
                              }
                              placeholder="Default local endpoint"
                              className="h-9 font-mono text-xs"
                            />
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <Label className="text-xs">2. Local Runtime</Label>
                            <div className="flex h-9 items-center rounded-md border border-dashed bg-muted/30 px-3 text-xs text-muted-foreground">
                              {draft.provider === 'local'
                                ? 'Uses models downloaded in Local Model Manager below'
                                : draft.provider === 'none'
                                  ? 'Disabled — Hybrid RRF + BM25 only'
                                  : 'Uses your configured Retrieval LLM'}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Row 2: Fetch Models + Searchable Select2 Model Picker */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <Label className="text-xs">3. Model (Fetch live models, then search &amp; select)</Label>
                          {fetchedEntry?.hasFetched && (
                            <span className="text-[10.5px] font-mono text-emerald-600 dark:text-emerald-400">
                              {fetchedEntry.models.length} live model{fetchedEntry.models.length === 1 ? '' : 's'} loaded
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-9 text-xs shrink-0 gap-1.5"
                            onClick={() => handleFetchModels(key)}
                            disabled={fetchingTask === key}
                          >
                            {fetchingTask === key ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            Fetch Models
                          </Button>
                          <ModelCombobox
                            value={draft.model}
                            options={fetchedEntry?.models || []}
                            hasFetched={Boolean(fetchedEntry?.hasFetched)}
                            isFetching={fetchingTask === key}
                            placeholder={
                              fetchedEntry?.hasFetched
                                ? 'Search & pick a fetched model...'
                                : 'Click "Fetch Models" first (or type model ID)...'
                            }
                            emptyHint={
                              draft.provider === 'local'
                                ? 'Click "Fetch Models" to list your downloaded local models (download models in Local Model Manager below).'
                                : 'Put your API key above and click "Fetch Models" to load live models, or type any model ID.'
                            }
                            onChange={(modelId, opt) => {
                              const matchedLocal =
                                key === 'embedding' && draft.provider === 'local'
                                  ? localModelMap.get(modelId)
                                  : undefined;
                              const nextDim = opt?.dimensions || matchedLocal?.dimensions;
                              setTaskDrafts((prev) => ({
                                ...prev,
                                [key]: {
                                  ...draft,
                                  model: modelId,
                                  ...(key === 'embedding' && nextDim && nextDim > 0
                                    ? { dimensions: nextDim }
                                    : {}),
                                },
                              }));
                            }}
                          />
                        </div>
                      </div>

                      {/* Row 3: Optional Base URL (for cloud providers) & Embedding Dimensions */}
                      {(needsKey || key === 'embedding') && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {needsKey && (
                            <div className="space-y-1">
                              <Label className="text-xs">Custom Base URL (optional)</Label>
                              <Input
                                value={draft.baseUrl}
                                onChange={(e) =>
                                  setTaskDrafts((prev) => ({ ...prev, [key]: { ...draft, baseUrl: e.target.value } }))
                                }
                                placeholder="Default provider URL"
                                className="h-9 font-mono text-xs"
                              />
                            </div>
                          )}

                          {key === 'embedding' && (
                            <div className="space-y-1">
                              <Label className="text-xs">Embedding Dimensions</Label>
                              <Input
                                type="number"
                                value={draft.dimensions}
                                onChange={(e) =>
                                  setTaskDrafts((prev) => ({
                                    ...prev,
                                    [key]: { ...draft, dimensions: Number(e.target.value) || 768 },
                                  }))
                                }
                                className="h-9 text-xs"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {draft.provider === 'local' &&
                        (key === 'embedding' || key === 'reranker') &&
                        localStatus?.status === 'downloading' && (
                          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 space-y-1.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-medium text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                {localStatus.message || 'Downloading local model weights...'}
                              </span>
                              <span className="font-mono text-muted-foreground">{Math.round(localStatus.progress)}%</span>
                            </div>
                            <Progress value={localStatus.progress} className="h-1.5" />
                          </div>
                        )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button size="sm" className="h-8 text-xs" onClick={() => handleSaveTask(key)} disabled={updateRouting.isPending}>
                          <Save className="mr-1.5 h-3.5 w-3.5" />
                          Save {key}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={() => handleTestTask(key)}
                          disabled={testingTask === key}
                        >
                          {testingTask === key ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Play className="mr-1.5 h-3.5 w-3.5" />}
                          Test Connection
                        </Button>
                        {draft.provider === 'local' &&
                          (key === 'embedding' || key === 'reranker') &&
                          (!localStatus || localStatus.status === 'not_downloaded' || localStatus.status === 'error') && (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="h-8 text-xs"
                              onClick={() => handleDownloadLocalModel(draft.model, key)}
                              disabled={downloadLocalModel.isPending}
                            >
                              <Download className="mr-1.5 h-3.5 w-3.5" />
                              Download Model
                            </Button>
                          )}
                        {draft.provider === 'local' &&
                          (key === 'embedding' || key === 'reranker') &&
                          localStatus?.status === 'downloaded' && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                              onClick={() => handleDeleteLocalModel(localStatus)}
                              disabled={deleteLocalModel.isPending}
                            >
                              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                              Delete ({localStatus.diskSizeMb} MB)
                            </Button>
                          )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}

              {/* ── LOCAL MODEL MANAGER (DOWNLOAD / DELETE / BYOM) ────── */}
              <Card className="border-border/80 shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <HardDrive className="h-4 w-4 text-primary" />
                        Local Model Manager (Embeddings &amp; Re-arrangers)
                      </CardTitle>
                      <CardDescription className="text-xs leading-relaxed">
                        Atlas <strong>never downloads local models automatically</strong>. Choose models stored in <code className="font-mono text-[11px]">backend/data/models/</code>, download only what you want, and delete any downloaded model anytime to reclaim storage space.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {downloadingCount > 0 && (
                        <Badge variant="outline" className="text-[11px] gap-1 border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          {downloadingCount} downloading
                        </Badge>
                      )}
                      <Badge variant="secondary" className="text-[11px] font-mono">
                        {downloadedLocalCount} downloaded · {totalDownloadedLocalMb.toFixed(1)} MB
                      </Badge>
                      {downloadedLocalCount > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px] px-2.5 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={handleDeleteAllLocalModels}
                          disabled={deleteAllLocalModels.isPending}
                        >
                          <Trash2 className="mr-1 h-3 w-3" />
                          Delete All ({totalDownloadedLocalMb.toFixed(1)} MB)
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        onClick={() => refetchLocalModels()}
                        title="Refresh local model status"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5">
                  {/* System Hardware Profile + System-Based Local Stack Presets */}
                  <div className="rounded-xl border border-primary/25 bg-primary/[0.03] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-foreground">
                          Choose by Your System Hardware (Default Suggested: Balanced Multilingual)
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Default pair: <code className="font-mono">intfloat/multilingual-e5-base</code> (768d) + <code className="font-mono">jinaai/jina-reranker-v2-base-multilingual</code> — works across Hindi, Gujarati, Bengali, Assamese, English &amp; 100+ languages.
                        </p>
                      </div>
                      {systemProfile && (
                        <Badge variant="outline" className="text-[11px] font-mono bg-background gap-1.5">
                          <Cpu className="h-3 w-3 text-primary" />
                          {systemProfile.accelerator} · {systemProfile.totalRamGb} GB RAM · {systemProfile.freeDiskGb} GB free
                        </Badge>
                      )}
                    </div>

                    {localPresets.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {localPresets.map((preset) => (
                          <div
                            key={preset.id}
                            className={cn(
                              'rounded-xl border bg-card p-3 flex flex-col justify-between gap-2.5 transition-colors',
                              preset.isActivePair
                                ? 'border-emerald-500/50 bg-emerald-500/[0.03]'
                                : preset.isDefault
                                  ? 'border-primary/40 shadow-sm'
                                  : 'border-border/70'
                            )}
                          >
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="text-xs font-semibold">{preset.name}</span>
                                <div className="flex flex-wrap items-center gap-1">
                                  <Badge
                                    variant={preset.isDefault ? 'default' : 'outline'}
                                    className="text-[10px] px-1.5 py-0"
                                  >
                                    {preset.badge}
                                  </Badge>
                                  {preset.fitsSystem ? (
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] px-1.5 py-0 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                                    >
                                      Fits System
                                    </Badge>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] px-1.5 py-0 border-amber-500/40 text-amber-600 dark:text-amber-400"
                                    >
                                      Needs {preset.minRamGb} GB+ RAM
                                    </Badge>
                                  )}
                                </div>
                              </div>
                              <p className="text-[11px] text-muted-foreground leading-relaxed">
                                {preset.description}
                              </p>
                              <div className="rounded-lg bg-muted/40 px-2.5 py-1.5 space-y-0.5 text-[10px] font-mono">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate">Emb: {preset.embeddingModel} ({preset.embeddingDimensions}d)</span>
                                  <span className={cn(
                                    'shrink-0',
                                    preset.embeddingStatus === 'downloaded' ? 'text-emerald-600 dark:text-emerald-400' :
                                    preset.embeddingStatus === 'downloading' ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'
                                  )}>
                                    {preset.embeddingStatus === 'downloaded' ? 'Ready' : preset.embeddingStatus === 'downloading' ? 'Downloading' : 'Not DL'}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate">Rerank: {preset.rerankerModel}</span>
                                  <span className={cn(
                                    'shrink-0',
                                    preset.rerankerStatus === 'downloaded' ? 'text-emerald-600 dark:text-emerald-400' :
                                    preset.rerankerStatus === 'downloading' ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'
                                  )}>
                                    {preset.rerankerStatus === 'downloaded' ? 'Ready' : preset.rerankerStatus === 'downloading' ? 'Downloading' : 'Not DL'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <span className="text-[10px] text-muted-foreground font-mono">
                                {preset.approxTotalSize} · {preset.minRamGb} GB+ RAM
                              </span>
                              <div className="flex items-center gap-1.5">
                                {(preset.embeddingStatus === 'downloaded' || preset.rerankerStatus === 'downloaded') && !preset.anyDownloading && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-[11px] px-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    onClick={() => handleDeletePresetPair(preset)}
                                    disabled={deleteLocalModel.isPending}
                                    title="Delete downloaded model(s) in this pair to reclaim disk space"
                                  >
                                    <Trash2 className="mr-1 h-3 w-3" />
                                    Delete
                                  </Button>
                                )}
                                {preset.isActivePair && preset.bothDownloaded ? (
                                  <Badge className="text-[10px] gap-1 bg-emerald-600 hover:bg-emerald-600 text-white">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Active Pair
                                  </Badge>
                                ) : preset.anyDownloading ? (
                                  <Badge variant="outline" className="text-[10px] gap-1 border-amber-500/40 text-amber-600 dark:text-amber-400">
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    Downloading...
                                  </Badge>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant={preset.isDefault ? 'default' : 'outline'}
                                    className="h-7 text-[11px] px-2.5"
                                    onClick={() => handleApplyLocalPreset(preset)}
                                    disabled={downloadLocalModel.isPending || updateRouting.isPending}
                                  >
                                    <Download className="mr-1 h-3 w-3" />
                                    {preset.bothDownloaded ? 'Activate Pair' : preset.isActivePair ? 'Download Pair' : 'Download & Use'}
                                  </Button>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Language filter for individual models below */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/50">
                      <span className="text-[11px] text-muted-foreground">
                        Or mix &amp; match individual models below (download, switch, or delete anytime):
                      </span>
                      <div className="inline-flex items-center rounded-lg border bg-background p-0.5 text-[11px]">
                        {(
                          [
                            ['all', 'All Models'],
                            ['multilingual', '100+ Languages'],
                            ['english', 'English Only'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setLocalLangFilter(id)}
                            className={cn(
                              'rounded-md px-2 py-1 font-medium transition-colors',
                              localLangFilter === id
                                ? 'bg-primary text-primary-foreground'
                                : 'text-muted-foreground hover:text-foreground'
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {(['embedding', 'reranker'] as const).map((groupTask) => {
                    const groupItems = localModels.filter((m) => {
                      if (m.taskType !== groupTask) return false;
                      if (localLangFilter === 'multilingual') return m.languages.includes('100+');
                      if (localLangFilter === 'english') return !m.languages.includes('100+');
                      return true;
                    });
                    return (
                      <div key={groupTask} className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            {groupTask === 'embedding' ? 'Local Embedding Models' : 'Local Re-arranger (Reranker) Models'}
                          </h4>
                          <span className="text-[11px] text-muted-foreground">
                            {groupItems.filter((m) => m.status === 'downloaded').length} / {groupItems.length} downloaded
                          </span>
                        </div>
                        <div className="divide-y rounded-xl border bg-card">
                          {groupItems.map((m) => (
                            <div key={`${m.taskType}-${m.id}`} className="p-3 space-y-2">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-xs font-semibold truncate">{m.id}</span>
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        'text-[10px] px-1.5 py-0',
                                        m.tier.includes('Top') || m.tier.includes('Best')
                                          ? 'border-primary/40 bg-primary/10 text-primary'
                                          : m.tier === 'Recommended'
                                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                            : 'text-muted-foreground'
                                      )}
                                    >
                                      {m.tier}
                                    </Badge>
                                    {m.dimensions > 0 && (
                                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 font-mono">
                                        {m.dimensions}d
                                      </Badge>
                                    )}
                                    <span className="text-[10px] text-muted-foreground">{m.languages}</span>
                                  </div>
                                  <p className="text-[11px] text-muted-foreground leading-relaxed">{m.description}</p>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                  {/* Status indicator */}
                                  {m.status === 'downloaded' && (
                                    <Badge
                                      variant="outline"
                                      className="text-[11px] gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                    >
                                      <CheckCircle2 className="h-3 w-3" />
                                      Downloaded · {m.diskSizeMb} MB
                                    </Badge>
                                  )}
                                  {m.status === 'downloading' && (
                                    <Badge
                                      variant="outline"
                                      className="text-[11px] gap-1 border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                    >
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                      Downloading · {Math.round(m.progress)}%
                                    </Badge>
                                  )}
                                  {m.status === 'not_downloaded' && (
                                    <Badge variant="outline" className="text-[11px] text-muted-foreground">
                                      Not Downloaded · {m.approxSize}
                                    </Badge>
                                  )}
                                  {m.status === 'error' && (
                                    <Badge variant="destructive" className="text-[11px] gap-1">
                                      <AlertTriangle className="h-3 w-3" />
                                      Failed
                                    </Badge>
                                  )}

                                  {/* Action buttons */}
                                  {m.status === 'downloaded' && (
                                    <>
                                      {m.isActive ? (
                                        <Badge className="text-[11px] px-2 py-0.5">Active</Badge>
                                      ) : (
                                        <Button
                                          size="sm"
                                          variant="secondary"
                                          className="h-7 text-[11px] px-2.5"
                                          onClick={() => handleActivateLocalModel(m)}
                                          disabled={updateRouting.isPending}
                                        >
                                          Use Model
                                        </Button>
                                      )}
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-7 text-[11px] px-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                        onClick={() => handleDeleteLocalModel(m)}
                                        disabled={deleteLocalModel.isPending}
                                        title={`Delete ${m.id} (${m.diskSizeMb} MB) to reclaim disk space`}
                                      >
                                        <Trash2 className="mr-1 h-3 w-3" />
                                        Delete
                                      </Button>
                                    </>
                                  )}

                                  {(m.status === 'not_downloaded' || m.status === 'error') && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 text-[11px] px-2.5"
                                      onClick={() => handleDownloadLocalModel(m.id, m.taskType)}
                                      disabled={downloadLocalModel.isPending}
                                    >
                                      <Download className="mr-1 h-3 w-3" />
                                      {m.status === 'error' ? 'Retry' : 'Download'}
                                    </Button>
                                  )}
                                </div>
                              </div>

                              {/* Live download progress bar */}
                              {m.status === 'downloading' && (
                                <div className="space-y-1 pt-0.5">
                                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                                    <span>{m.message || 'Downloading weights...'}</span>
                                    <span className="font-mono">{Math.round(m.progress)}%</span>
                                  </div>
                                  <Progress value={m.progress} className="h-1.5" />
                                </div>
                              )}

                              {m.status === 'error' && m.error && (
                                <p className="text-[11px] text-destructive font-mono">{m.error}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  {/* Bring Your Own Model (BYOM) */}
                  <div className="rounded-xl border border-dashed bg-muted/20 p-3.5 space-y-2.5">
                    <div>
                      <div className="text-xs font-semibold">Bring Your Own Model (Any HuggingFace Repo)</div>
                      <p className="text-[11px] text-muted-foreground">
                        Download any SentenceTransformers embedding or Cross-Encoder reranker model directly into <code className="font-mono">backend/data/models/</code>.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                      <div className="sm:col-span-3 space-y-1">
                        <Label className="text-[11px]">Model Role</Label>
                        <Select
                          value={customModelTask}
                          onValueChange={(v) => setCustomModelTask(v as 'embedding' | 'reranker')}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="embedding" className="text-xs">Embedding</SelectItem>
                            <SelectItem value="reranker" className="text-xs">Re-arranger (Reranker)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="sm:col-span-6 space-y-1">
                        <Label className="text-[11px]">HuggingFace Model ID</Label>
                        <Input
                          value={customModelId}
                          onChange={(e) => setCustomModelId(e.target.value)}
                          placeholder={
                            customModelTask === 'embedding'
                              ? 'e.g. intfloat/e5-large-v2 or nomic-ai/nomic-embed-text-v1.5'
                              : 'e.g. jinaai/jina-reranker-v2-base-multilingual'
                          }
                          className="h-8 font-mono text-xs"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Button
                          size="sm"
                          className="h-8 w-full text-xs"
                          onClick={async () => {
                            await handleDownloadLocalModel(customModelId, customModelTask);
                            setCustomModelId('');
                          }}
                          disabled={downloadLocalModel.isPending || !customModelId.trim()}
                        >
                          <Plus className="mr-1 h-3.5 w-3.5" />
                          Download BYOM
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── TAB 2: SMART RETRIEVAL & INTELLIGENT RERANKING ─────── */}
            <TabsContent value="smart" className="space-y-4">
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm flex items-center gap-2">
                        <SlidersHorizontal className="h-4 w-4" />
                        Hybrid Retrieval & Intelligent Re-Ranking
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Combine Dense Vector + BM25 lexical search (RRF), calibrated Cross-Encoder/API/LLM scoring, and MMR diversity
                      </CardDescription>
                    </div>
                    <Button
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => handleSaveSmartRetrieval(smartDraft)}
                      disabled={updateRouting.isPending}
                    >
                      <Save className="mr-1.5 h-3.5 w-3.5" />
                      Save Pipeline
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="divide-y">
                    <div className="flex items-center justify-between gap-4 py-3 first:pt-0">
                      <div>
                        <Label className="text-sm">Hybrid Search (Dense Vector + BM25 RRF)</Label>
                        <p className="text-xs text-muted-foreground">
                          Fuse semantic embeddings with exact keyword/code BM25 scoring via Reciprocal Rank Fusion
                        </p>
                      </div>
                      <Switch
                        checked={smartDraft.enableHybridSearch}
                        onCheckedChange={(v) => handleSaveSmartRetrieval({ ...smartDraft, enableHybridSearch: v })}
                      />
                    </div>

                    {smartDraft.enableHybridSearch && (
                      <div className="py-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <Label className="text-xs font-medium">Hybrid Weight (Semantic vs. Lexical BM25)</Label>
                          <span className="font-mono text-muted-foreground">
                            {Math.round(smartDraft.hybridAlpha * 100)}% Vector / {Math.round((1 - smartDraft.hybridAlpha) * 100)}% BM25
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={smartDraft.hybridAlpha}
                          onChange={(e) => setSmartDraft((s) => ({ ...s, hybridAlpha: parseFloat(e.target.value) }))}
                          onMouseUp={() => handleSaveSmartRetrieval(smartDraft)}
                          onTouchEnd={() => handleSaveSmartRetrieval(smartDraft)}
                          className="w-full accent-primary cursor-pointer"
                        />
                        <div className="flex justify-between text-[11px] text-muted-foreground">
                          <span>Exact Keywords / IDs</span>
                          <span>Balanced (0.70)</span>
                          <span>Pure Semantic</span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-4 py-3">
                      <div>
                        <Label className="text-sm">Multi-Stage Re-arranger / Reranking</Label>
                        <p className="text-xs text-muted-foreground">
                          Sigmoid-calibrated Cross-Encoder / Cohere / Jina / LLM scoring with automatic fallback & exact-phrase boost
                        </p>
                      </div>
                      <Switch
                        checked={smartDraft.enableReranking}
                        onCheckedChange={(v) => handleSaveSmartRetrieval({ ...smartDraft, enableReranking: v })}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 py-3">
                      <div>
                        <Label className="text-sm">MMR Diversity & Near-Duplicate Suppression</Label>
                        <p className="text-xs text-muted-foreground">
                          Prevent repetitive chunks from crowding out distinct facts across documents
                        </p>
                      </div>
                      <Switch
                        checked={smartDraft.enableDiversity}
                        onCheckedChange={(v) => handleSaveSmartRetrieval({ ...smartDraft, enableDiversity: v })}
                      />
                    </div>

                    {smartDraft.enableDiversity && (
                      <div className="py-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <Label className="text-xs font-medium">MMR Relevance vs. Diversity Balance (λ)</Label>
                          <span className="font-mono text-muted-foreground">λ = {smartDraft.diversityLambda.toFixed(2)}</span>
                        </div>
                        <input
                          type="range"
                          min={0.3}
                          max={1.0}
                          step={0.04}
                          value={smartDraft.diversityLambda}
                          onChange={(e) => setSmartDraft((s) => ({ ...s, diversityLambda: parseFloat(e.target.value) }))}
                          onMouseUp={() => handleSaveSmartRetrieval(smartDraft)}
                          onTouchEnd={() => handleSaveSmartRetrieval(smartDraft)}
                          className="w-full accent-primary cursor-pointer"
                        />
                        <div className="flex justify-between text-[11px] text-muted-foreground">
                          <span>Max Diversity (0.30)</span>
                          <span>Recommended (0.72)</span>
                          <span>Pure Relevance (1.0)</span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-4 py-3">
                      <div>
                        <Label className="text-sm">Query Rewriting</Label>
                        <p className="text-xs text-muted-foreground">Use the Retrieval model to clarify & expand user queries before search</p>
                      </div>
                      <Switch
                        checked={smartDraft.enableQueryRewrite}
                        onCheckedChange={(v) => handleSaveSmartRetrieval({ ...smartDraft, enableQueryRewrite: v })}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 py-3">
                      <div>
                        <Label className="text-sm">HyDE (Hypothetical Document Embeddings)</Label>
                        <p className="text-xs text-muted-foreground">Generate a synthetic answer snippet first to improve dense semantic recall</p>
                      </div>
                      <Switch
                        checked={smartDraft.enableHyde}
                        onCheckedChange={(v) => handleSaveSmartRetrieval({ ...smartDraft, enableHyde: v })}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 py-3 last:pb-0">
                      <div>
                        <Label className="text-sm">Stream Responses (SSE)</Label>
                        <p className="text-xs text-muted-foreground">Stream tokens progressively in Chat</p>
                      </div>
                      <Switch
                        checked={config.streamEnabled}
                        onCheckedChange={(v) => patchConfig({ streamEnabled: v })}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t">
                    <div className="space-y-1">
                      <Label className="text-xs">Top-K Candidates</Label>
                      <Input
                        type="number"
                        min={1}
                        max={50}
                        value={smartDraft.topK}
                        onChange={(e) => setSmartDraft((s) => ({ ...s, topK: Number(e.target.value) || 10 }))}
                        onBlur={() => handleSaveSmartRetrieval(smartDraft)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Final Top-K</Label>
                      <Input
                        type="number"
                        min={1}
                        max={30}
                        value={smartDraft.rerankTopK}
                        onChange={(e) => setSmartDraft((s) => ({ ...s, rerankTopK: Number(e.target.value) || 5 }))}
                        onBlur={() => handleSaveSmartRetrieval(smartDraft)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Min Confidence</Label>
                      <Input
                        type="number"
                        step={0.05}
                        min={0}
                        max={0.95}
                        value={smartDraft.minRerankScore}
                        onChange={(e) => setSmartDraft((s) => ({ ...s, minRerankScore: parseFloat(e.target.value) || 0 }))}
                        onBlur={() => handleSaveSmartRetrieval(smartDraft)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Max Chunks/Doc</Label>
                      <Input
                        type="number"
                        min={0}
                        max={20}
                        value={smartDraft.maxChunksPerDoc}
                        onChange={(e) => setSmartDraft((s) => ({ ...s, maxChunksPerDoc: Number(e.target.value) || 0 }))}
                        onBlur={() => handleSaveSmartRetrieval(smartDraft)}
                      />
                    </div>
                    <div className="space-y-1 col-span-2 sm:col-span-1">
                      <Label className="text-xs">Min Similarity</Label>
                      <Input
                        type="number"
                        step={0.05}
                        min={0}
                        max={1}
                        value={smartDraft.similarityThreshold}
                        onChange={(e) => setSmartDraft((s) => ({ ...s, similarityThreshold: parseFloat(e.target.value) || 0 }))}
                        onBlur={() => handleSaveSmartRetrieval(smartDraft)}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* ── MANUAL RE-RANK & LIVE PROCESS VISUALIZER ────────── */}
              <Card className="border-primary/20">
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm flex items-center gap-2">
                        <FlaskConical className="h-4 w-4 text-primary" />
                        Manual Re-Rank &amp; Live Pipeline Process
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Manually execute the full 5-stage retrieval &amp; re-ranking pipeline against your authorized spaces and inspect every stage in real time
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 text-xs gap-1.5 shrink-0"
                      disabled={rerankSandbox.isPending}
                      onClick={() => runManualRerank()}
                    >
                      {rerankSandbox.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      {rerankSandbox.isPending ? 'Re-Ranking...' : 'Run Manual Re-Rank'}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <form onSubmit={handleRunSandbox} className="flex flex-col sm:flex-row gap-2">
                    <Input
                      value={sandboxQuery}
                      onChange={(e) => setSandboxQuery(e.target.value)}
                      placeholder="Enter any query (or click Run Manual Re-Rank for a quick diagnostic test)..."
                      className="flex-1 h-9 text-xs"
                    />
                    <Select value={sandboxSpaceId} onValueChange={setSandboxSpaceId}>
                      <SelectTrigger className="h-9 w-full sm:w-44 text-xs">
                        <SelectValue placeholder="Space scope" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Allowed Spaces</SelectItem>
                        {(user?.spaces || [])
                          .filter((sp) => sp.permissions.read)
                          .map((sp) => (
                            <SelectItem key={sp.id} value={sp.id}>
                              {sp.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <Button type="submit" size="sm" variant="secondary" className="h-9 text-xs shrink-0 gap-1.5" disabled={rerankSandbox.isPending}>
                      {rerankSandbox.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Search className="h-3.5 w-3.5" />
                      )}
                      Manual Re-Rank
                    </Button>
                  </form>

                  {/* Quick 1-click test query chips */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-muted-foreground">Quick test:</span>
                    {[
                      'Summarize key findings and takeaways',
                      'Exact numbers, sizes, and dates',
                      'Security risks and vulnerabilities',
                    ].map((presetQ) => (
                      <button
                        key={presetQ}
                        type="button"
                        disabled={rerankSandbox.isPending}
                        onClick={() => runManualRerank(presetQ)}
                        className="rounded-full border border-border/70 bg-muted/35 hover:bg-muted hover:border-primary/40 px-2.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
                      >
                        {presetQ}
                      </button>
                    ))}
                  </div>

                  {/* LIVE RUNNING PROCESS STEPPER */}
                  {rerankSandbox.isPending && (
                    <div className="rounded-xl border border-primary/30 bg-primary/[0.04] p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                          Executing Manual Re-Rank Pipeline...
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {(rerankElapsedMs / 1000).toFixed(1)}s
                        </span>
                      </div>
                      <Progress value={Math.min(92, (rerankActiveStep + 1) * 19)} className="h-1.5" />
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                        {[
                          '1. Query Prep',
                          '2. Vectorize Query',
                          '3. Hybrid Search',
                          '4. Neural Re-Rank',
                          '5. Filter & MMR',
                        ].map((label, idx) => {
                          const isDone = idx < rerankActiveStep;
                          const isCur = idx === rerankActiveStep;
                          return (
                            <div
                              key={label}
                              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition-all ${
                                isCur
                                  ? 'border-primary bg-primary/10 text-primary font-medium'
                                  : isDone
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                    : 'border-border/60 bg-background/50 text-muted-foreground'
                              }`}
                            >
                              {isDone ? (
                                <CheckCircle2 className="h-3 w-3 shrink-0" />
                              ) : isCur ? (
                                <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                              ) : (
                                <span className="h-2 w-2 rounded-full bg-muted-foreground/30 shrink-0" />
                              )}
                              <span className="truncate">{label}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {sandboxResult && !rerankSandbox.isPending && (
                    <div className="space-y-4">
                      {/* Verified 5-Stage Execution Timeline */}
                      {sandboxResult.stages && sandboxResult.stages.length > 0 && (
                        <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                              Re-Ranking Process Breakdown
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="secondary" className="font-mono text-[10.5px]">
                                {sandboxResult.diagnostics.provider || 'none'} / {sandboxResult.diagnostics.model || 'n/a'}
                              </Badge>
                              <Badge variant="outline" className="font-mono text-[10.5px]">
                                Total {sandboxResult.totalLatencyMs ?? sandboxResult.diagnostics.latencyMs ?? 0} ms
                              </Badge>
                              {sandboxResult.diagnostics.fallbackUsed && (
                                <Badge variant="destructive" className="gap-1 text-[10.5px]">
                                  <AlertTriangle className="h-3 w-3" />
                                  Fallback Used
                                </Badge>
                              )}
                            </div>
                          </div>

                          <ol className="space-y-1.5">
                            {sandboxResult.stages.map((st, idx) => (
                              <li
                                key={st.id}
                                className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 text-xs"
                              >
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <span
                                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-mono font-semibold ${
                                      st.status === 'completed'
                                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                        : st.status === 'warning'
                                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                          : 'bg-muted text-muted-foreground'
                                    }`}
                                  >
                                    {idx + 1}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-medium text-foreground">{st.title}</span>
                                      <Badge
                                        variant="outline"
                                        className={`h-4 px-1.5 text-[9.5px] uppercase ${
                                          st.status === 'completed'
                                            ? 'border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                                            : st.status === 'warning'
                                              ? 'border-amber-500/35 text-amber-600 dark:text-amber-400'
                                              : 'text-muted-foreground'
                                        }`}
                                      >
                                        {st.status}
                                      </Badge>
                                    </div>
                                    <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                                      {st.summary}
                                    </p>
                                  </div>
                                </div>
                                <span className="font-mono text-[11px] tabular-nums text-muted-foreground shrink-0">
                                  {st.latencyMs} ms
                                </span>
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}

                      {/* Candidate Funnel Summary */}
                      {sandboxResult.diagnostics.filterStats && (
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                          <div className="rounded-xl border bg-card px-3 py-2">
                            <div className="text-[10.5px] text-muted-foreground">Retrieved</div>
                            <div className="font-mono text-base font-semibold tabular-nums">
                              {sandboxResult.diagnostics.filterStats.inputCandidates ?? sandboxResult.before.length}
                            </div>
                          </div>
                          <div className="rounded-xl border bg-card px-3 py-2">
                            <div className="text-[10.5px] text-muted-foreground">Low-Conf Dropped</div>
                            <div className="font-mono text-base font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                              −{sandboxResult.diagnostics.filterStats.filteredLowConfidence ?? 0}
                            </div>
                          </div>
                          <div className="rounded-xl border bg-card px-3 py-2">
                            <div className="text-[10.5px] text-muted-foreground">Near-Dupes Dropped</div>
                            <div className="font-mono text-base font-semibold tabular-nums text-muted-foreground">
                              −{sandboxResult.diagnostics.filterStats.filteredDuplicates ?? 0}
                            </div>
                          </div>
                          <div className="rounded-xl border bg-card px-3 py-2">
                            <div className="text-[10.5px] text-muted-foreground">Per-Doc Capped</div>
                            <div className="font-mono text-base font-semibold tabular-nums text-muted-foreground">
                              −{sandboxResult.diagnostics.filterStats.filteredPerDocCap ?? 0}
                            </div>
                          </div>
                          <div className="rounded-xl border border-primary/30 bg-primary/[0.06] px-3 py-2 col-span-2 sm:col-span-1">
                            <div className="text-[10.5px] text-primary">Final Ranked</div>
                            <div className="font-mono text-base font-semibold tabular-nums text-primary">
                              {sandboxResult.after.length}
                            </div>
                          </div>
                        </div>
                      )}

                      {sandboxResult.enhancedQuery && sandboxResult.enhancedQuery !== sandboxResult.query && (
                        <div className="rounded-lg border bg-card px-3 py-2 text-xs">
                          <span className="font-medium text-muted-foreground">Enhanced Query: </span>
                          <span>{sandboxResult.enhancedQuery}</span>
                        </div>
                      )}

                      {sandboxResult.before.length === 0 ? (
                        <p className="text-center text-xs text-muted-foreground py-6">
                          No vector chunks matched in the selected space(s). Upload documents first or lower Min Similarity.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                          {/* BEFORE COLUMN */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground px-1">
                              <span>Before Reranking ({sandboxResult.before.length} hybrid candidates)</span>
                            </div>
                            <div className="space-y-2">
                              {sandboxResult.before.map((item) => (
                                <div key={`b-${item.rank}-${item.id}`} className="rounded-xl border bg-card p-2.5 space-y-1.5 text-xs">
                                  <div className="flex items-center gap-1.5">
                                    <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0">
                                      #{item.rank}
                                    </Badge>
                                    <span className="font-medium truncate flex-1">{item.source}</span>
                                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                      {item.spaceId}
                                    </Badge>
                                  </div>
                                  <p className="text-[11px] text-muted-foreground line-clamp-2">{item.content}</p>
                                  <div className="flex flex-wrap gap-1.5 text-[10px] font-mono text-muted-foreground">
                                    <span>Vec {Math.round(item.similarity * 100)}%</span>
                                    {item.bm25Score > 0 && <span>• BM25 {item.bm25Score.toFixed(2)}</span>}
                                    {item.rrfScore > 0 && <span>• RRF {Math.round(item.rrfScore * 100)}%</span>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* AFTER COLUMN */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-xs font-medium text-foreground px-1">
                              <span>After Intelligent Rerank &amp; MMR ({sandboxResult.after.length} selected)</span>
                            </div>
                            <div className="space-y-2">
                              {sandboxResult.after.map((item) => {
                                const beforeMatch = sandboxResult.before.find((b) => b.id && b.id === item.id);
                                const delta = beforeMatch ? beforeMatch.rank - item.rank : 0;
                                const finalPct = Math.max(4, Math.min(100, Math.round(item.finalScore * 100)));
                                return (
                                  <div
                                    key={`a-${item.rank}-${item.id}`}
                                    className="rounded-xl border border-primary/30 bg-primary/[0.045] p-2.5 space-y-1.5 text-xs"
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <Badge className="font-mono text-[10px] px-1.5 py-0">
                                        #{item.rank}
                                      </Badge>
                                      {delta > 0 && (
                                        <span className="inline-flex items-center text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                          <ArrowUp className="h-3 w-3" />
                                          {delta}
                                        </span>
                                      )}
                                      {delta < 0 && (
                                        <span className="inline-flex items-center text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                          <ArrowDown className="h-3 w-3" />
                                          {Math.abs(delta)}
                                        </span>
                                      )}
                                      <span className="font-medium truncate flex-1">{item.source}</span>
                                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                        {item.spaceId}
                                      </Badge>
                                    </div>
                                    <p className="text-[11px] text-muted-foreground line-clamp-2">{item.content}</p>
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                                      <div
                                        className="h-full rounded-full bg-primary transition-all duration-500"
                                        style={{ width: `${finalPct}%` }}
                                      />
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                        Final {finalPct}%
                                      </Badge>
                                      <span className="text-muted-foreground">Rerank {Math.round(item.rerankScore * 100)}%</span>
                                      <span className="text-muted-foreground">• Vec {Math.round(item.similarity * 100)}%</span>
                                      {item.bm25Score > 0 && (
                                        <span className="text-muted-foreground">• BM25 {item.bm25Score.toFixed(2)}</span>
                                      )}
                                      {item.exactBoost > 0 && (
                                        <span className="text-emerald-600 dark:text-emerald-400">
                                          • +{Math.round(item.exactBoost * 100)}% exact
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── TAB 3: ENTERPRISE GUARDRAILS & PROMPT STUDIO ───────── */}
            <TabsContent value="governance" className="space-y-4">
              {govDraft && (
                <>
                  <Card>
                    <CardHeader>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <CardTitle className="text-sm flex items-center gap-2">
                            <ShieldCheck className="h-4 w-4 text-primary" />
                            Runtime Security & Hallucination Guardrails
                          </CardTitle>
                          <CardDescription className="text-xs">
                            Enforce prompt-injection defense, strict grounded "I don't know" fallback, and PII masking before cloud LLM calls
                          </CardDescription>
                        </div>
                        <Button
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => handleSaveGovernance(govDraft)}
                          disabled={updateGovernance.isPending}
                        >
                          <Save className="mr-1.5 h-3.5 w-3.5" />
                          Save Guardrails
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="divide-y">
                        <div className="flex items-center justify-between gap-4 py-3 first:pt-0">
                          <div>
                            <Label className="text-sm">Prompt Injection & RBAC-Bypass Shield</Label>
                            <p className="text-xs text-muted-foreground">
                              Automatically blocks adversarial prompts ("ignore previous instructions", "act as admin") and logs them in the Audit Trail
                            </p>
                          </div>
                          <Switch
                            checked={govDraft.enablePromptInjectionGuard}
                            onCheckedChange={(v) =>
                              handleSaveGovernance({ ...govDraft, enablePromptInjectionGuard: v })
                            }
                          />
                        </div>

                        <div className="flex items-center justify-between gap-4 py-3">
                          <div>
                            <Label className="text-sm">Strict Grounded Mode ("I Don't Know" Gate)</Label>
                            <p className="text-xs text-muted-foreground">
                              Refuses to hallucinate when retrieved chunks score below the minimum grounding confidence threshold
                            </p>
                          </div>
                          <Switch
                            checked={govDraft.enableStrictGrounding}
                            onCheckedChange={(v) =>
                              handleSaveGovernance({ ...govDraft, enableStrictGrounding: v })
                            }
                          />
                        </div>

                        {govDraft.enableStrictGrounding && (
                          <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="space-y-1">
                              <Label className="text-xs">Min Grounding Score (0–0.95)</Label>
                              <Input
                                type="number"
                                step={0.05}
                                min={0}
                                max={0.95}
                                value={govDraft.strictGroundingMinScore}
                                onChange={(e) =>
                                  setGovDraft((g) =>
                                    g ? { ...g, strictGroundingMinScore: parseFloat(e.target.value) || 0 } : g
                                  )
                                }
                              />
                            </div>
                            <div className="space-y-1 sm:col-span-2">
                              <Label className="text-xs">Safe Fallback Message</Label>
                              <Input
                                value={govDraft.fallbackMessage}
                                onChange={(e) =>
                                  setGovDraft((g) => (g ? { ...g, fallbackMessage: e.target.value } : g))
                                }
                                className="text-xs"
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-4 py-3 last:pb-0">
                          <div>
                            <Label className="text-sm">PII Redaction Before External Cloud LLMs</Label>
                            <p className="text-xs text-muted-foreground">
                              Masks SSNs, credit cards, emails & phone numbers before sending prompts to OpenAI/Anthropic/Gemini (skipped for local Ollama)
                            </p>
                          </div>
                          <Switch
                            checked={govDraft.enablePiiRedaction}
                            onCheckedChange={(v) =>
                              handleSaveGovernance({ ...govDraft, enablePiiRedaction: v })
                            }
                          />
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm flex items-center gap-2">
                        <FileCode2 className="h-4 w-4 text-primary" />
                        System Prompt & Enterprise Persona Studio
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Choose a curated enterprise assistant persona or customize the exact grounding instructions sent to the LLM
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {(govDraft.presets || []).map((preset) => {
                          const active = govDraft.activePreset === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() =>
                                setGovDraft((g) =>
                                  g ? { ...g, activePreset: preset.id, systemPrompt: preset.prompt } : g
                                )
                              }
                              className={cn(
                                'text-left rounded-xl border p-3 transition-colors space-y-1',
                                active
                                  ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                                  : 'bg-card hover:bg-muted/50'
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold">{preset.label}</span>
                                {active && <Badge className="text-[10px] px-1.5 py-0">Active</Badge>}
                              </div>
                              <p className="text-[11px] text-muted-foreground leading-snug">
                                {preset.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs">Active System Prompt</Label>
                        <Textarea
                          rows={6}
                          value={govDraft.systemPrompt}
                          onChange={(e) =>
                            setGovDraft((g) =>
                              g ? { ...g, activePreset: 'custom', systemPrompt: e.target.value } : g
                            )
                          }
                          className="font-mono text-xs leading-relaxed"
                        />
                      </div>

                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => handleSaveGovernance(govDraft)}
                          disabled={updateGovernance.isPending}
                        >
                          <Save className="mr-1.5 h-3.5 w-3.5" />
                          Save System Prompt
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </>
              )}
            </TabsContent>

            {/* ── TAB 4: ATLAS MULTIMODAL PARSER ─────────────────────── */}
            <TabsContent value="multimodal" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Atlas Document Parser</CardTitle>
                  <CardDescription className="text-xs">Configure the Atlas multimodal document parsing backend</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Parser Engine</Label>
                    <Select value={config.parserType} onValueChange={(v) => patchConfig({ parserType: v }, `Parser set to ${v}`)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MODEL_OPTIONS.parser.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Parse Method</Label>
                    <Select value={config.parseMethod} onValueChange={(v) => patchConfig({ parseMethod: v }, `Parse method set to ${v}`)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MODEL_OPTIONS.parseMethod.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Multimodal Processors</CardTitle>
                </CardHeader>
                <CardContent className="divide-y">
                  {(
                    [
                      ['enableKnowledgeGraph', 'Knowledge Graph (LightRAG)', 'Extract entities & relationships'],
                      ['enableImageProcessing', 'Image Processing', 'Analyze figures & charts with Vision model'],
                      ['enableTableProcessing', 'Table Processing', 'Parse structured tables & captions'],
                      ['enableEquationProcessing', 'Equation Processing', 'Extract LaTeX math formulas'],
                      ['mergeContinuedTables', 'Merge Continued Tables', 'Join multi-page split tables'],
                      ['enableAudioProcessing', 'Audio Processing', 'Transcribe audio via Whisper ASR'],
                      ['enableVideoProcessing', 'Video Processing', 'Extract keyframes & transcripts'],
                    ] as const
                  ).map(([key, label, desc]) => (
                    <div key={key} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                      <div>
                        <Label className="text-sm font-medium">{label}</Label>
                        <p className="text-xs text-muted-foreground">{desc}</p>
                      </div>
                      <Switch checked={Boolean(config[key])} onCheckedChange={(checked) => patchConfig({ [key]: checked })} />
                    </div>
                  ))}
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── TAB 5: APPEARANCE, PERSONALIZATION & MAINTENANCE ───── */}
            <TabsContent value="appearance" className="space-y-4">
              <AppearanceStudio />

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm">Cache Maintenance</CardTitle>
                  <CardDescription className="text-xs">
                    Clear the local embedding disk cache if you want fresh vector recomputation.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    variant="outline"
                    className="w-full justify-start text-destructive hover:text-destructive"
                    onClick={async () => {
                      if (!window.confirm('Clear embedding cache?')) return;
                      const res = await clearCache.mutateAsync();
                      toast.success('Cache cleared', { description: res.message });
                    }}
                    disabled={clearCache.isPending}
                  >
                    {clearCache.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                    Clear Embedding Cache
                  </Button>
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── TAB 6: ABOUT DEVELOPER & COMMUNITY SUPPORT ─────────── */}
            <TabsContent value="about" className="space-y-4">
              <AboutDeveloperTab />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
