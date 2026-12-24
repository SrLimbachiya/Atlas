/** Settings Page — Multi-Provider Task-Specific Model Router, Smart Retrieval & RAG-Anything */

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
  Monitor,
  Moon,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Wand2,
} from 'lucide-react';
import { DocsGuideButton } from '@/components/DocsGuideButton';
import { PwaInstallButton } from '@/components/PwaInstallControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  useDeleteLocalModel,
  useDownloadLocalModel,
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
  type GovernanceSettings,
  type LocalModelRecord,
  type RerankSandboxResponse,
  type SmartRetrievalConfig,
  type TaskModelConfig,
  type Theme,
} from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAuthStore, useConfigStore, useUIStore } from '@/stores';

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
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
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
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
    }),
  },
  anthropic: {
    label: 'Anthropic Claude (+ Free Local Embeddings)',
    note: 'Uses Claude 3.5 Sonnet/Haiku for Chat/Retrieval/Vision, and automatically pairs free Local SentenceTransformers for Embeddings (Anthropic has no embedding API).',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'anthropic', model: 'claude-3-5-sonnet-latest', baseUrl: '', apiKey },
      embedding: { provider: 'local', model: 'all-MiniLM-L6-v2', baseUrl: '', dimensions: 384 },
      retrieval: { provider: 'anthropic', model: 'claude-3-5-haiku-latest', baseUrl: '', apiKey },
      vision: { provider: 'anthropic', model: 'claude-3-5-sonnet-latest', baseUrl: '', apiKey },
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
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
        embedding: { provider: 'local', model: 'all-MiniLM-L6-v2', baseUrl: '', dimensions: 384 },
        retrieval: { provider: 'lmstudio', model: 'local-model', baseUrl: url },
        vision: { provider: 'lmstudio', model: 'local-model', baseUrl: url },
        reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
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
        reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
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
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
    }),
  },
  groq: {
    label: 'Groq (Ultra-Fast LPU + Free Local Embeddings)',
    note: 'Blazing-fast Llama 3.3 70B & Llama 4 Scout Vision on Groq, paired with free Local SentenceTransformers embeddings & Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'groq', model: 'llama-3.3-70b-versatile', baseUrl: 'https://api.groq.com/openai/v1', apiKey },
      embedding: { provider: 'local', model: 'all-MiniLM-L6-v2', baseUrl: '', dimensions: 384 },
      retrieval: { provider: 'groq', model: 'llama-3.1-8b-instant', baseUrl: 'https://api.groq.com/openai/v1', apiKey },
      vision: { provider: 'groq', model: 'meta-llama/llama-4-scout-17b-16e-instruct', baseUrl: 'https://api.groq.com/openai/v1', apiKey },
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
    }),
  },
  deepseek: {
    label: 'DeepSeek (+ Free Local Embeddings)',
    note: 'Uses deepseek-chat for Chat/Retrieval paired with free Local SentenceTransformers embeddings & Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'deepseek', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1', apiKey },
      embedding: { provider: 'local', model: 'all-MiniLM-L6-v2', baseUrl: '', dimensions: 384 },
      retrieval: { provider: 'deepseek', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1', apiKey },
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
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
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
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
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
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
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
    }),
  },
  xai: {
    label: 'xAI Grok (+ Free Local Embeddings)',
    note: 'Uses Grok 3 / Grok 3 Mini / Grok 2 Vision with free Local SentenceTransformers embeddings & Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'xai', model: 'grok-3-mini', baseUrl: 'https://api.x.ai/v1', apiKey },
      embedding: { provider: 'local', model: 'all-MiniLM-L6-v2', baseUrl: '', dimensions: 384 },
      retrieval: { provider: 'xai', model: 'grok-3-mini', baseUrl: 'https://api.x.ai/v1', apiKey },
      vision: { provider: 'xai', model: 'grok-2-vision-latest', baseUrl: 'https://api.x.ai/v1', apiKey },
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
    }),
  },
  cerebras: {
    label: 'Cerebras (Ultra-Fast + Free Local Embeddings)',
    note: 'Ultra-fast Cerebras Llama 3.3 70B paired with free Local SentenceTransformers embeddings & Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'cerebras', model: 'llama-3.3-70b', baseUrl: 'https://api.cerebras.ai/v1', apiKey },
      embedding: { provider: 'local', model: 'all-MiniLM-L6-v2', baseUrl: '', dimensions: 384 },
      retrieval: { provider: 'cerebras', model: 'llama3.1-8b', baseUrl: 'https://api.cerebras.ai/v1', apiKey },
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
    }),
  },
  sambanova: {
    label: 'SambaNova (+ Free Local Embeddings)',
    note: 'Fast SambaNova Llama 3.3 70B & Vision paired with free Local SentenceTransformers embeddings & Local Cross-Encoder.',
    needsKey: true,
    buildTasks: (apiKey) => ({
      chat: { provider: 'sambanova', model: 'Meta-Llama-3.3-70B-Instruct', baseUrl: 'https://api.sambanova.ai/v1', apiKey },
      embedding: { provider: 'local', model: 'all-MiniLM-L6-v2', baseUrl: '', dimensions: 384 },
      retrieval: { provider: 'sambanova', model: 'Meta-Llama-3.1-8B-Instruct', baseUrl: 'https://api.sambanova.ai/v1', apiKey },
      vision: { provider: 'sambanova', model: 'Llama-3.2-90B-Vision-Instruct', baseUrl: 'https://api.sambanova.ai/v1', apiKey },
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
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
      reranker: { provider: 'local', model: 'cross-encoder/ms-marco-MiniLM-L-6-v2', baseUrl: '' },
    }),
  },
};

export function SettingsPage() {
  const { data: serverConfig } = useConfig();
  const { data: routingData } = useModelRouting(true);
  const { data: localModelsData, refetch: refetchLocalModels } = useLocalModels(true);
  const { data: govData } = useAdminGovernance(true);
  const updateConfig = useUpdateConfig();
  const updateRouting = useUpdateModelRouting();
  const downloadLocalModel = useDownloadLocalModel();
  const deleteLocalModel = useDeleteLocalModel();
  const updateGovernance = useUpdateAdminGovernance();
  const testTaskModel = useTestTaskModel();
  const rerankSandbox = useRerankSandbox();
  const clearCache = useClearCache();

  const { user } = useAuthStore();
  const { config, setConfig } = useConfigStore();
  const { theme, setTheme } = useUIStore();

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
  const [sandboxQuery, setSandboxQuery] = useState('');
  const [sandboxSpaceId, setSandboxSpaceId] = useState('all');
  const [sandboxResult, setSandboxResult] = useState<RerankSandboxResponse | null>(null);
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
  const localModelMap = new Map<string, LocalModelRecord>(localModels.map((m) => [m.id, m]));
  const totalDownloadedLocalMb = localModels.reduce((sum, m) => sum + (m.status === 'downloaded' ? m.diskSizeMb : 0), 0);
  const downloadingCount = localModels.filter((m) => m.status === 'downloading').length;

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

  const handleRunSandbox = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = sandboxQuery.trim();
    if (!q) {
      toast.error('Enter a test query to inspect retrieval & reranking');
      return;
    }
    try {
      const res = await rerankSandbox.mutateAsync({
        query: q,
        spaceId: sandboxSpaceId,
        topK: smartDraft.topK,
        rerankTopK: smartDraft.rerankTopK,
      });
      setSandboxResult(res);
    } catch (err) {
      toast.error('Rerank inspection failed', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 sm:px-6 bg-background/80 backdrop-blur-md">
        <div className="min-w-0">
          <h1 className="text-base font-semibold tracking-tight truncate">Settings & Multi-Model Router</h1>
          <p className="text-xs text-muted-foreground truncate">
            20+ providers: OpenAI, Anthropic, Gemini, Ollama, LM Studio, NVIDIA NIM, Groq, OpenRouter, DeepSeek, Mistral, Together, Fireworks, xAI, Voyage &amp; more
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <DocsGuideButton />
          <PwaInstallButton />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4">
        <div className="mx-auto max-w-4xl">
          <Tabs defaultValue="router" className="space-y-4">
            <div className="overflow-x-auto pb-1">
              <TabsList className="inline-flex w-auto sm:grid sm:w-full sm:grid-cols-5">
                <TabsTrigger value="router" className="gap-1.5 text-xs"><Cpu className="h-3.5 w-3.5" />Model Router</TabsTrigger>
                <TabsTrigger value="smart" className="gap-1.5 text-xs"><Sparkles className="h-3.5 w-3.5" />Smart Retrieval</TabsTrigger>
                <TabsTrigger value="governance" className="gap-1.5 text-xs"><ShieldCheck className="h-3.5 w-3.5" />Guardrails</TabsTrigger>
                <TabsTrigger value="raganything" className="gap-1.5 text-xs"><Layers className="h-3.5 w-3.5" />RAG-Anything</TabsTrigger>
                <TabsTrigger value="appearance" className="gap-1.5 text-xs"><Palette className="h-3.5 w-3.5" />Appearance</TabsTrigger>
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
                const activeProvider = providers.find((p) => p.id === draft?.provider);
                const needsKey = draft && !['local', 'ollama', 'lmstudio', 'vllm', 'none', 'llm'].includes(draft.provider);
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
                            {draft.provider}/{draft.model}
                          </Badge>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* Provider */}
                        <div className="space-y-1">
                          <Label className="text-xs">Provider</Label>
                          <Select
                            value={draft.provider}
                            onValueChange={(prov) => {
                              const firstModel = providers.find((p) => p.id === prov)?.models?.[0] || draft.model;
                              const defaultUrl = routingData?.defaultUrls?.[prov] || '';
                              setTaskDrafts((prev) => ({
                                ...prev,
                                [key]: {
                                  ...draft,
                                  provider: prov,
                                  model: firstModel,
                                  baseUrl: ['ollama', 'lmstudio', 'vllm', 'custom'].includes(prov) ? defaultUrl : defaultUrl,
                                  dimensions:
                                    key === 'embedding'
                                      ? prov === 'local'
                                        ? 384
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

                        {/* Model (Preset picker + custom input) */}
                        <div className="space-y-1">
                          <Label className="text-xs">Model Name</Label>
                          <div className="flex gap-1.5">
                            <Input
                              value={draft.model}
                              onChange={(e) =>
                                setTaskDrafts((prev) => ({ ...prev, [key]: { ...draft, model: e.target.value } }))
                              }
                              className="h-9 font-mono text-xs flex-1"
                              placeholder="Model identifier"
                            />
                            {activeProvider && activeProvider.models.length > 0 && (
                              <Select
                                value={activeProvider.models.includes(draft.model) ? draft.model : ''}
                                onValueChange={(m) => {
                                  const matchedLocal = key === 'embedding' && draft.provider === 'local' ? localModelMap.get(m) : undefined;
                                  setTaskDrafts((prev) => ({
                                    ...prev,
                                    [key]: {
                                      ...draft,
                                      model: m,
                                      ...(matchedLocal && matchedLocal.dimensions > 0
                                        ? { dimensions: matchedLocal.dimensions }
                                        : {}),
                                    },
                                  }));
                                }}
                              >
                                <SelectTrigger className="h-9 w-24 text-xs"><SelectValue placeholder="Presets" /></SelectTrigger>
                                <SelectContent>
                                  {activeProvider.models.map((m) => (
                                    <SelectItem key={m} value={m} className="font-mono text-xs">{m}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* Base URL */}
                        {draft.provider !== 'local' && draft.provider !== 'none' && draft.provider !== 'llm' && (
                          <div className="space-y-1">
                            <Label className="text-xs">Base URL (optional / custom endpoint)</Label>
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

                        {/* Task-specific API Key */}
                        {needsKey && (
                          <div className="space-y-1">
                            <Label className="text-xs">
                              API Key {draft.apiKeyConfigured ? '(configured — enter to override)' : '(required)'}
                            </Label>
                            <Input
                              type="password"
                              value={keyDrafts[key] || ''}
                              onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [key]: e.target.value }))}
                              placeholder={draft.apiKeyConfigured ? '•••••••• (saved)' : 'Paste API key...'}
                              className="h-9 font-mono text-xs"
                            />
                          </div>
                        )}

                        {/* Dimensions for Embedding */}
                        {key === 'embedding' && (
                          <div className="space-y-1">
                            <Label className="text-xs">Embedding Dimensions</Label>
                            <Input
                              type="number"
                              value={draft.dimensions}
                              onChange={(e) =>
                                setTaskDrafts((prev) => ({ ...prev, [key]: { ...draft, dimensions: Number(e.target.value) || 1536 } }))
                              }
                              className="h-9 text-xs"
                            />
                          </div>
                        )}
                      </div>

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
                        Manage offline local models stored inside <code className="font-mono text-[11px]">backend/data/models/</code>. Starter defaults (~90 MB) prioritize speed; upgrade to <strong>BGE / Snowflake / BGE-M3</strong> for top retrieval accuracy, delete models to reclaim disk space, or download any custom HuggingFace model.
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {downloadingCount > 0 && (
                        <Badge variant="outline" className="text-[11px] gap-1 border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          {downloadingCount} downloading
                        </Badge>
                      )}
                      <Badge variant="secondary" className="text-[11px] font-mono">
                        {localModels.filter((m) => m.status === 'downloaded').length} ready · {totalDownloadedLocalMb.toFixed(1)} MB
                      </Badge>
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
                  {/* Multilingual & Indic Stack Guidance + Language Filter */}
                  <div className="rounded-xl border border-primary/25 bg-primary/[0.04] p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-foreground">
                        Multilingual &amp; Indic RAG Guide (Hindi, Gujarati, Bengali, Assamese, English &amp; 100+ Languages)
                      </div>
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
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      <strong>Important:</strong> <code className="font-mono">BAAI/bge-base-en-v1.5</code> &amp; <code className="font-mono">Snowflake/snowflake-arctic-embed-m-v1.5</code> are <strong>English-only</strong>. For Hindi (हिन्दी), Gujarati (ગુજરાતી), Bengali (বাংলা), Assamese (অসমীয়া) &amp; cross-lingual search across all world languages, use <strong><code className="font-mono">BAAI/bge-m3</code> + <code className="font-mono">BAAI/bge-reranker-v2-m3</code></strong> (Flagship) or <strong><code className="font-mono">intfloat/multilingual-e5-base</code> + <code className="font-mono">jinaai/jina-reranker-v2-base-multilingual</code></strong> (Faster/Lighter).
                    </p>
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
                                        size="icon"
                                        variant="ghost"
                                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                        onClick={() => handleDeleteLocalModel(m)}
                                        disabled={deleteLocalModel.isPending}
                                        title={`Delete ${m.id} from disk`}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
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

              {/* ── LIVE RERANK INSPECTOR / SANDBOX ─────────────────── */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm flex items-center gap-2">
                    <FlaskConical className="h-4 w-4 text-primary" />
                    Live Rerank Inspector (Before vs. After)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Test any query against your RBAC-accessible spaces to inspect Dense, BM25, calibrated Rerank, MMR diversity & filtering
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <form onSubmit={handleRunSandbox} className="flex flex-col sm:flex-row gap-2">
                    <Input
                      value={sandboxQuery}
                      onChange={(e) => setSandboxQuery(e.target.value)}
                      placeholder="e.g., December 2026 salary breakdown for EMP-9942..."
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
                    <Button type="submit" size="sm" className="h-9 text-xs shrink-0" disabled={rerankSandbox.isPending}>
                      {rerankSandbox.isPending ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Search className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Inspect Ranking
                    </Button>
                  </form>

                  {sandboxResult && (
                    <div className="space-y-4">
                      {/* Diagnostics Summary */}
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-2.5 text-xs">
                        <Badge variant="secondary" className="font-mono text-[11px]">
                          {sandboxResult.diagnostics.provider || 'none'} / {sandboxResult.diagnostics.model || 'n/a'}
                        </Badge>
                        {typeof sandboxResult.diagnostics.latencyMs === 'number' && (
                          <Badge variant="outline" className="font-mono text-[11px]">
                            {sandboxResult.diagnostics.latencyMs} ms
                          </Badge>
                        )}
                        <Badge variant="outline" className="text-[11px]">
                          {sandboxResult.hybridEnabled ? 'Hybrid Vector + BM25' : 'Vector Only'}
                        </Badge>
                        {sandboxResult.diagnostics.fallbackUsed && (
                          <Badge variant="destructive" className="gap-1 text-[11px]">
                            <AlertTriangle className="h-3 w-3" />
                            Fallback Used
                          </Badge>
                        )}
                        {sandboxResult.diagnostics.filterStats && (
                          <div className="flex flex-wrap gap-1.5 sm:ml-auto text-[11px] text-muted-foreground">
                            <span>Candidates: <strong>{sandboxResult.diagnostics.filterStats.inputCandidates ?? 0}</strong></span>
                            <span>•</span>
                            <span>Low-conf dropped: <strong>{sandboxResult.diagnostics.filterStats.filteredLowConfidence ?? 0}</strong></span>
                            <span>•</span>
                            <span>Dupes dropped: <strong>{sandboxResult.diagnostics.filterStats.filteredDuplicates ?? 0}</strong></span>
                            <span>•</span>
                            <span>Per-doc capped: <strong>{sandboxResult.diagnostics.filterStats.filteredPerDocCap ?? 0}</strong></span>
                          </div>
                        )}
                      </div>

                      {sandboxResult.enhancedQuery && sandboxResult.enhancedQuery !== sandboxResult.query && (
                        <div className="rounded-md border bg-card px-3 py-2 text-xs">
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
                                <div key={`b-${item.rank}-${item.id}`} className="rounded-lg border bg-card p-2.5 space-y-1.5 text-xs">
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
                              <span>After Intelligent Rerank & MMR ({sandboxResult.after.length} selected)</span>
                            </div>
                            <div className="space-y-2">
                              {sandboxResult.after.map((item) => {
                                const beforeMatch = sandboxResult.before.find((b) => b.id && b.id === item.id);
                                const delta = beforeMatch ? beforeMatch.rank - item.rank : 0;
                                return (
                                  <div
                                    key={`a-${item.rank}-${item.id}`}
                                    className="rounded-lg border border-primary/30 bg-primary/5 p-2.5 space-y-1.5 text-xs"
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
                                    <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                        Final {Math.round(item.finalScore * 100)}%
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

            {/* ── TAB 4: RAG-ANYTHING PARSER & MULTIMODAL ────────────── */}
            <TabsContent value="raganything" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Document Parser</CardTitle>
                  <CardDescription className="text-xs">Configure RAG-Anything document parsing backend</CardDescription>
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

            {/* ── TAB 4: APPEARANCE & MAINTENANCE ────────────────────── */}
            <TabsContent value="appearance" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Theme</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-3 gap-3">
                  {(
                    [
                      { value: 'light', label: 'Light', icon: Sun },
                      { value: 'system', label: 'System', icon: Monitor },
                      { value: 'dark', label: 'Dark', icon: Moon },
                    ] as const
                  ).map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTheme(value as Theme)}
                      className={cn(
                        'flex flex-col items-center gap-2 rounded-lg border p-4 text-xs font-medium transition-colors',
                        theme === value ? 'border-primary bg-secondary text-foreground' : 'hover:bg-muted/50 text-muted-foreground'
                      )}
                    >
                      <Icon className="h-5 w-5" />
                      {label}
                    </button>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Cache Maintenance</CardTitle>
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
          </Tabs>
        </div>
      </div>
    </div>
  );
}
