/** API client and TanStack Query hooks for ATLAS (Auth + RBAC + Spaces + Conversations) */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/authStore';
import type {
  ActiveJobsResponse,
  ActiveSessionRecord,
  AdminOverview,
  ApiKeyRecord,
  AuditLogRecord,
  AuthUser,
  AvailableChatModelsResponse,
  ChatRequest,
  ChatResponse,
  Config,
  ConversationDetail,
  ConversationSummary,
  Document,
  DocumentChunksResponse,
  DocumentContentResponse,
  EnhancedIngestRequest,
  EnhancedIngestResponse,
  FeedbackSummary,
  FetchProviderModelsResponse,
  GovernanceSettings,
  HealthResponse,
  IngestResponse,
  LocalModelsResponse,
  Message,
  ModelRoutingResponse,
  ProcessJobRecord,
  ProcessPreprocessedRequest,
  QueryWithContextResponse,
  RerankSandboxResponse,
  RoleConflict,
  RoleRecord,
  SmartRetrievalConfig,
  SpacePermissionFlags,
  SpaceRecord,
  Stats,
  TaskModelConfig,
  TestConnectionRequest,
  TestConnectionResponse,
} from './types';

const API_BASE = '/api';

function getAuthHeaders(): Record<string, string> {
  const token = useAuthStore.getState().token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
      ...(options?.headers as Record<string, string>),
    },
  });

  if (response.status === 401 && !url.includes('/auth/login') && !url.includes('/auth/setup')) {
    useAuthStore.getState().logout();
  }

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: `HTTP ${response.status}` }));
    throw new Error(error.detail || `HTTP ${response.status}`);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return response.json();
}

async function fetchMultipart<T>(url: string, formData: FormData): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...getAuthHeaders() },
    body: formData,
  });

  if (response.status === 401) {
    useAuthStore.getState().logout();
  }

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: `HTTP ${response.status}` }));
    throw new Error(error.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export interface StreamEvent {
  type: 'status' | 'content' | 'citation' | 'multimodal_context' | 'vision_images' | 'metadata' | 'done' | 'error';
  stage?: string;
  label?: string;
  detail?: string;
  content?: string;
  citation?: any;
  multimodalContext?: Record<string, any>[];
  visionInputImages?: Array<{ id: string; path: string }>;
  metadata?: any;
  error?: string;
}

export async function streamSSE(
  endpoint: string,
  payload: unknown,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(payload),
    signal,
  });

  if (response.status === 401) {
    useAuthStore.getState().logout();
  }

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: `HTTP ${response.status}` }));
    throw new Error(error.detail || `HTTP ${response.status}`);
  }

  const reader = response.body?.getReader();
  if (!reader) return;

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      if (line.startsWith('data: ')) {
        try {
          onEvent(JSON.parse(line.slice(6)) as StreamEvent);
        } catch {
          // Ignore malformed SSE lines
        }
      }
    }
  }
}

export const queryKeys = {
  health: ['health'] as const,
  authStatus: ['auth', 'status'] as const,
  me: ['auth', 'me'] as const,
  stats: ['stats'] as const,
  config: ['config'] as const,
  documents: ['documents'] as const,
  conversations: ['conversations'] as const,
  conversation: (id: string) => ['conversations', id] as const,
  adminUsers: ['admin', 'users'] as const,
  adminRoles: ['admin', 'roles'] as const,
  adminConflicts: ['admin', 'conflicts'] as const,
  adminSpaces: ['admin', 'spaces'] as const,
  adminApiKeys: ['admin', 'apiKeys'] as const,
  adminOverview: ['admin', 'overview'] as const,
  adminSessions: ['admin', 'sessions'] as const,
  adminJobs: ['admin', 'jobs'] as const,
  activeJobs: ['jobs', 'active'] as const,
  adminModels: ['admin', 'models'] as const,
  adminLocalModels: ['admin', 'localModels'] as const,
  adminGovernance: ['admin', 'governance'] as const,
  adminAuditLogs: ['admin', 'auditLogs'] as const,
  adminFeedback: ['admin', 'feedback'] as const,
  chatModels: ['chat', 'models'] as const,
  documentChunks: (id: string) => ['documents', id, 'chunks'] as const,
  documentContent: (id: string) => ['documents', id, 'content'] as const,
  docsGuide: ['docs', 'guide'] as const,
};

// ─── Auth Hooks ──────────────────────────────────────────────────────────
export function useAuthStatus() {
  return useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: () => fetchJson<{ needsSetup: boolean; superAdminRole: string }>(`${API_BASE}/auth/status`),
    staleTime: 10000,
  });
}

export function useAuthMe(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: () => fetchJson<AuthUser>(`${API_BASE}/auth/me`),
    enabled,
    staleTime: 30000,
  });
}

export function useAuthSetup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { username: string; password: string; displayName?: string; email?: string }) =>
      fetchJson<{ accessToken: string; user: AuthUser }>(`${API_BASE}/auth/setup`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      useAuthStore.getState().setAuth(data.accessToken, data.user);
      qc.invalidateQueries({ queryKey: queryKeys.authStatus });
      qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useAuthLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { username: string; password: string }) =>
      fetchJson<{ accessToken: string; user: AuthUser }>(`${API_BASE}/auth/login`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      useAuthStore.getState().setAuth(data.accessToken, data.user);
      qc.invalidateQueries();
    },
  });
}

// ─── Conversation History Hooks (Folder-Based) ───────────────────────────
export function useConversations() {
  return useQuery({
    queryKey: queryKeys.conversations,
    queryFn: () => fetchJson<ConversationSummary[]>(`${API_BASE}/conversations`),
    staleTime: 5000,
  });
}

export function useConversation(id: string | null) {
  return useQuery({
    queryKey: queryKeys.conversation(id || ''),
    queryFn: () => fetchJson<ConversationDetail>(`${API_BASE}/conversations/${encodeURIComponent(id!)}`),
    enabled: Boolean(id),
    staleTime: 5000,
  });
}

export function useCreateConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { title?: string; spaceId?: string; mode?: string }) =>
      fetchJson<ConversationDetail>(`${API_BASE}/conversations`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
    },
  });
}

export function useUpdateConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string; title?: string; spaceId?: string; mode?: string }) =>
      fetchJson<ConversationDetail>(`${API_BASE}/conversations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
      qc.invalidateQueries({ queryKey: queryKeys.conversation(vars.id) });
    },
  });
}

export function useAppendMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ convId, message }: { convId: string; message: Partial<Message> & { role: string; content: string } }) =>
      fetchJson<Message>(`${API_BASE}/conversations/${encodeURIComponent(convId)}/messages`, {
        method: 'POST',
        body: JSON.stringify(message),
      }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
      qc.invalidateQueries({ queryKey: queryKeys.conversation(vars.convId) });
    },
  });
}

export function useDeleteConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchJson<{ success: boolean }>(`${API_BASE}/conversations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
    },
  });
}

// ─── Admin RBAC Hooks ────────────────────────────────────────────────────
export function useAdminUsers() {
  return useQuery({
    queryKey: queryKeys.adminUsers,
    queryFn: () => fetchJson<AuthUser[]>(`${API_BASE}/admin/users`),
  });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { username: string; password: string; displayName?: string; email?: string; roles: string[] }) =>
      fetchJson<AuthUser>(`${API_BASE}/admin/users`, { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminUsers });
      qc.invalidateQueries({ queryKey: queryKeys.adminRoles });
    },
  });
}

export function useUpdateUserRoles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, roles }: { userId: string; roles: string[] }) =>
      fetchJson<AuthUser>(`${API_BASE}/admin/users/${encodeURIComponent(userId)}/roles`, {
        method: 'PUT',
        body: JSON.stringify({ roles }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminUsers });
      qc.invalidateQueries({ queryKey: queryKeys.adminRoles });
      qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useDeleteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      fetchJson<{ success: boolean }>(`${API_BASE}/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminUsers });
      qc.invalidateQueries({ queryKey: queryKeys.adminRoles });
    },
  });
}

export function useAdminRoles() {
  return useQuery({
    queryKey: queryKeys.adminRoles,
    queryFn: () =>
      fetchJson<{ roles: RoleRecord[]; conflicts: RoleConflict[]; systemPermissions: string[] }>(
        `${API_BASE}/admin/roles`
      ),
  });
}

export function useAddRoleConflict() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { roleAId: string; roleBId: string; reason: string }) =>
      fetchJson<RoleConflict>(`${API_BASE}/admin/conflicts`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminRoles });
      qc.invalidateQueries({ queryKey: queryKeys.adminConflicts });
    },
  });
}

export function useRemoveRoleConflict() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ roleAId, roleBId }: { roleAId: string; roleBId: string }) =>
      fetchJson<{ success: boolean }>(
        `${API_BASE}/admin/conflicts/${encodeURIComponent(roleAId)}/${encodeURIComponent(roleBId)}`,
        { method: 'DELETE' }
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminRoles });
      qc.invalidateQueries({ queryKey: queryKeys.adminConflicts });
    },
  });
}

// ─── Admin Command Center, Sessions, Jobs & Multi-Model Router Hooks ─────
export function useAdminOverview(enabled = true, window = '7d') {
  return useQuery({
    queryKey: [...queryKeys.adminOverview, window],
    queryFn: () => fetchJson<AdminOverview>(`${API_BASE}/admin/overview?window=${encodeURIComponent(window)}`),
    enabled,
    refetchInterval: 10000,
    staleTime: 4000,
  });
}

export function useAdminSessions() {
  return useQuery({
    queryKey: queryKeys.adminSessions,
    queryFn: () => fetchJson<ActiveSessionRecord[]>(`${API_BASE}/admin/sessions`),
    refetchInterval: 15000,
  });
}

export function useRevokeSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) =>
      fetchJson<{ success: boolean }>(`${API_BASE}/admin/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
      qc.invalidateQueries({ queryKey: queryKeys.adminSessions });
    },
  });
}

export function useActiveJobs(enabled = true) {
  return useQuery({
    queryKey: queryKeys.activeJobs,
    queryFn: () => fetchJson<ActiveJobsResponse>(`${API_BASE}/jobs/active`),
    enabled,
    refetchInterval: (query) => {
      const running = query.state.data?.runningCount || 0;
      return running > 0 ? 1500 : 12000;
    },
    staleTime: 1000,
  });
}

export function useClearFinishedJobs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      fetchJson<{ cleared: number }>(`${API_BASE}/jobs/finished`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.activeJobs });
      qc.invalidateQueries({ queryKey: queryKeys.adminJobs });
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
    },
  });
}

export function useDismissJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) =>
      fetchJson<{ deleted: boolean; id: string }>(`${API_BASE}/jobs/${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.activeJobs });
      qc.invalidateQueries({ queryKey: queryKeys.adminJobs });
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
    },
  });
}

export function useStartReingestJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { spaceId?: string; clearCache?: boolean }) =>
      fetchJson<ProcessJobRecord>(`${API_BASE}/admin/jobs/reingest`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
      qc.invalidateQueries({ queryKey: queryKeys.adminJobs });
      qc.invalidateQueries({ queryKey: queryKeys.activeJobs });
    },
  });
}

export function useOptimizeSystem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => fetchJson<ProcessJobRecord>(`${API_BASE}/admin/jobs/optimize`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useModelRouting(enabled = true) {
  return useQuery({
    queryKey: queryKeys.adminModels,
    queryFn: () => fetchJson<ModelRoutingResponse>(`${API_BASE}/admin/models`),
    enabled,
    staleTime: 15000,
  });
}

export function useUpdateModelRouting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      tasks?: Record<string, Partial<TaskModelConfig>>;
      smartRetrieval?: Partial<SmartRetrievalConfig>;
    }) =>
      fetchJson<ModelRoutingResponse>(`${API_BASE}/admin/models`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminModels });
      qc.invalidateQueries({ queryKey: queryKeys.chatModels });
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
      qc.invalidateQueries({ queryKey: queryKeys.config });
      qc.invalidateQueries({ queryKey: queryKeys.health });
    },
  });
}

export function useTestTaskModel() {
  return useMutation({
    mutationFn: (taskType: string) =>
      fetchJson<{ success: boolean; provider: string; model: string; message?: string; error?: string }>(
        `${API_BASE}/admin/models/test`,
        { method: 'POST', body: JSON.stringify({ taskType }) }
      ),
  });
}

export function useFetchProviderModels() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { provider: string; taskType: string; apiKey?: string; baseUrl?: string }) =>
      fetchJson<FetchProviderModelsResponse>(`${API_BASE}/admin/models/fetch`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.chatModels });
    },
  });
}

export function useRerankSandbox() {
  return useMutation({
    mutationFn: (payload: { query: string; spaceId?: string; topK?: number; rerankTopK?: number }) =>
      fetchJson<RerankSandboxResponse>(`${API_BASE}/admin/rerank/test`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  });
}

export function useLocalModels(enabled = true) {
  return useQuery({
    queryKey: queryKeys.adminLocalModels,
    queryFn: () => fetchJson<LocalModelsResponse>(`${API_BASE}/admin/local-models`),
    enabled,
    refetchInterval: (query) => {
      const models = query.state.data?.models;
      return models?.some((m) => m.status === 'downloading') ? 2000 : false;
    },
    staleTime: 5000,
  });
}

export function useDownloadLocalModel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { modelId: string; taskType: 'embedding' | 'reranker' }) =>
      fetchJson<{ modelId: string; status: string; progress: number; message: string }>(
        `${API_BASE}/admin/local-models/download`,
        { method: 'POST', body: JSON.stringify(payload) }
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminLocalModels });
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
      qc.invalidateQueries({ queryKey: queryKeys.activeJobs });
    },
  });
}

export function useDeleteLocalModel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (modelId: string) =>
      fetchJson<{ modelId: string; deleted: boolean; freedMb: number }>(
        `${API_BASE}/admin/local-models`,
        { method: 'DELETE', body: JSON.stringify({ modelId }) }
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminLocalModels });
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
      qc.invalidateQueries({ queryKey: queryKeys.activeJobs });
    },
  });
}

export function useDeleteAllLocalModels() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      fetchJson<{ deletedCount: number; deletedIds: string[]; freedMb: number }>(
        `${API_BASE}/admin/local-models/all`,
        { method: 'DELETE' }
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminLocalModels });
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
      qc.invalidateQueries({ queryKey: queryKeys.activeJobs });
    },
  });
}

export function useCreateRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      name: string;
      description: string;
      systemPermissions: string[];
      spacePermissions: Record<string, SpacePermissionFlags>;
    }) => fetchJson<RoleRecord>(`${API_BASE}/admin/roles`, { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminRoles });
      qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useUpdateRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      roleId,
      ...payload
    }: {
      roleId: string;
      name: string;
      description: string;
      systemPermissions: string[];
      spacePermissions: Record<string, SpacePermissionFlags>;
    }) =>
      fetchJson<RoleRecord>(`${API_BASE}/admin/roles/${encodeURIComponent(roleId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminRoles });
      qc.invalidateQueries({ queryKey: queryKeys.adminUsers });
      qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useDeleteRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (roleId: string) =>
      fetchJson<{ success: boolean }>(`${API_BASE}/admin/roles/${encodeURIComponent(roleId)}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminRoles });
      qc.invalidateQueries({ queryKey: queryKeys.adminUsers });
    },
  });
}

export function useAdminSpaces() {
  return useQuery({
    queryKey: queryKeys.adminSpaces,
    queryFn: () => fetchJson<SpaceRecord[]>(`${API_BASE}/admin/spaces`),
  });
}

export function useCreateSpace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string; description: string }) =>
      fetchJson<SpaceRecord>(`${API_BASE}/admin/spaces`, { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminSpaces });
      qc.invalidateQueries({ queryKey: queryKeys.adminRoles });
      qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useDeleteSpace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (spaceId: string) =>
      fetchJson<{ success: boolean }>(`${API_BASE}/admin/spaces/${encodeURIComponent(spaceId)}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminSpaces });
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useAdminApiKeys() {
  return useQuery({
    queryKey: queryKeys.adminApiKeys,
    queryFn: () => fetchJson<ApiKeyRecord[]>(`${API_BASE}/admin/api-keys`),
  });
}

export function useCreateApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string; userId?: string }) =>
      fetchJson<{ id: string; name: string; keyPrefix: string; apiKey: string; createdAt: string }>(
        `${API_BASE}/admin/api-keys`,
        { method: 'POST', body: JSON.stringify(payload) }
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminApiKeys });
    },
  });
}

export function useDeleteApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (keyId: string) =>
      fetchJson<{ success: boolean }>(`${API_BASE}/admin/api-keys/${encodeURIComponent(keyId)}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminApiKeys });
    },
  });
}

// ─── Core RAG Hooks ──────────────────────────────────────────────────────
export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: () => fetchJson<HealthResponse>(`${API_BASE}/health`),
    refetchInterval: 30000,
    staleTime: 15000,
  });
}

export function useStats() {
  return useQuery({
    queryKey: queryKeys.stats,
    queryFn: () => fetchJson<Stats>(`${API_BASE}/stats`),
    refetchInterval: 30000,
    staleTime: 10000,
  });
}

export function useConfig() {
  return useQuery({
    queryKey: queryKeys.config,
    queryFn: () => fetchJson<Config>(`${API_BASE}/config`),
    staleTime: 30000,
  });
}

export function useUpdateConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (config: Partial<Config>) =>
      fetchJson<Config>(`${API_BASE}/config`, { method: 'PATCH', body: JSON.stringify(config) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.config });
      qc.invalidateQueries({ queryKey: queryKeys.health });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useDocuments() {
  return useQuery({
    queryKey: queryKeys.documents,
    queryFn: () => fetchJson<Document[]>(`${API_BASE}/documents`),
    staleTime: 10000,
  });
}

export function useIngestDocuments() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (formData: FormData) => fetchMultipart<IngestResponse>(`${API_BASE}/documents/ingest`, formData),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.activeJobs });
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useEnhancedIngestUpload() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (formData: FormData) =>
      fetchMultipart<EnhancedIngestResponse>(`${API_BASE}/documents/ingest-enhanced`, formData),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.activeJobs });
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useEnhancedIngestFolder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (request: EnhancedIngestRequest) =>
      fetchJson<EnhancedIngestResponse>(`${API_BASE}/documents/ingest-folder`, {
        method: 'POST',
        body: JSON.stringify(request),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.activeJobs });
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useEnhancedIngestFiles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (request: EnhancedIngestRequest) =>
      fetchJson<EnhancedIngestResponse>(`${API_BASE}/documents/ingest-files`, {
        method: 'POST',
        body: JSON.stringify(request),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.activeJobs });
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useProcessPreprocessed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (request: ProcessPreprocessedRequest) =>
      fetchJson<{ success: boolean; docId: string; contentBlocks: number }>(
        `${API_BASE}/atlas/process-preprocessed`,
        { method: 'POST', body: JSON.stringify(request) }
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useDeleteDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchJson<{ success: boolean }>(`${API_BASE}/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useClearAllDocuments() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => fetchJson<{ success: boolean; message: string }>(`${API_BASE}/documents`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useClearCache() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => fetchJson<{ success: boolean; message: string }>(`${API_BASE}/cache`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useTestConnection() {
  return useMutation({
    mutationFn: (request: TestConnectionRequest) =>
      fetchJson<TestConnectionResponse>(`${API_BASE}/test-connection`, {
        method: 'POST',
        body: JSON.stringify(request),
      }),
  });
}

export function useChat() {
  return useMutation({
    mutationFn: (request: ChatRequest) =>
      fetchJson<ChatResponse>(`${API_BASE}/chat`, { method: 'POST', body: JSON.stringify(request) }),
  });
}

export function useAvailableChatModels() {
  return useQuery({
    queryKey: queryKeys.chatModels,
    queryFn: () => fetchJson<AvailableChatModelsResponse>(`${API_BASE}/chat/models`),
    staleTime: 30000,
  });
}

export function useRefreshChatModels() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      fetchJson<AvailableChatModelsResponse & { success: boolean; message?: string; latencyMs?: number }>(
        `${API_BASE}/chat/models/refresh`,
        { method: 'POST' }
      ),
    onSuccess: (data) => {
      qc.setQueryData<AvailableChatModelsResponse>(queryKeys.chatModels, {
        provider: data.provider,
        providerLabel: data.providerLabel,
        defaultModel: data.defaultModel,
        models: data.models,
        lastFetchedAt: data.lastFetchedAt,
      });
    },
  });
}

export function useDocumentChunks(documentId: string | null) {
  return useQuery({
    queryKey: queryKeys.documentChunks(documentId || ''),
    queryFn: () =>
      fetchJson<DocumentChunksResponse>(`${API_BASE}/documents/${encodeURIComponent(documentId!)}/chunks`),
    enabled: Boolean(documentId),
    staleTime: 15000,
  });
}

export function useDocumentContent(documentId: string | null) {
  return useQuery({
    queryKey: queryKeys.documentContent(documentId || ''),
    queryFn: () =>
      fetchJson<DocumentContentResponse>(`${API_BASE}/documents/${encodeURIComponent(documentId!)}/content`),
    enabled: Boolean(documentId),
    staleTime: 10000,
  });
}

export function useUpdateDocumentTags() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, tags }: { documentId: string; tags: string[] }) =>
      fetchJson<Record<string, any>>(`${API_BASE}/documents/${encodeURIComponent(documentId)}/tags`, {
        method: 'PUT',
        body: JSON.stringify({ tags }),
      }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.documentContent(vars.documentId) });
    },
  });
}

export function useSummarizeDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, force = false }: { documentId: string; force?: boolean }) =>
      fetchJson<Record<string, any>>(
        `${API_BASE}/documents/${encodeURIComponent(documentId)}/summarize?force=${force ? 'true' : 'false'}`,
        { method: 'POST' }
      ),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.documentContent(vars.documentId) });
    },
  });
}

export async function fetchDocumentFileBlob(
  documentId: string,
  download = false
): Promise<{ blobUrl: string; mimeType: string }> {
  const res = await fetch(
    `${API_BASE}/documents/${encodeURIComponent(documentId)}/file${download ? '?download=true' : ''}`,
    { headers: { ...getAuthHeaders() } }
  );
  if (!res.ok) throw new Error(`File preview unavailable (HTTP ${res.status})`);
  const blob = await res.blob();
  return {
    blobUrl: URL.createObjectURL(blob),
    mimeType: res.headers.get('Content-Type') || blob.type || 'application/octet-stream',
  };
}

export function useSubmitFeedback() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      rating: 'up' | 'down';
      conversationId?: string;
      messageId?: string;
      query?: string;
      answerPreview?: string;
      reason?: string;
      comment?: string;
      mode?: string;
      model?: string;
      spaceId?: string;
    }) =>
      fetchJson<{ id: string; rating: string; createdAt: string }>(`${API_BASE}/feedback`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
      qc.invalidateQueries({ queryKey: queryKeys.adminFeedback });
    },
  });
}

export function useAdminGovernance(enabled = true) {
  return useQuery({
    queryKey: queryKeys.adminGovernance,
    queryFn: () => fetchJson<GovernanceSettings>(`${API_BASE}/admin/governance`),
    enabled,
    staleTime: 15000,
  });
}

export function useUpdateAdminGovernance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: Partial<GovernanceSettings>) =>
      fetchJson<GovernanceSettings>(`${API_BASE}/admin/governance`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminGovernance });
      qc.invalidateQueries({ queryKey: queryKeys.adminAuditLogs });
    },
  });
}

export function useAdminAuditLogs(params: { search?: string; status?: string; action?: string; limit?: number }) {
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  if (params.action && params.action !== 'all') qs.set('action', params.action);
  if (params.limit) qs.set('limit', String(params.limit));
  return useQuery({
    queryKey: [...queryKeys.adminAuditLogs, params.search || '', params.status || 'all', params.action || 'all'],
    queryFn: () => fetchJson<AuditLogRecord[]>(`${API_BASE}/admin/audit-logs?${qs.toString()}`),
    refetchInterval: 15000,
  });
}

export async function downloadAuditLogsCsv(): Promise<void> {
  const response = await fetch(`${API_BASE}/admin/audit-logs/export`, {
    headers: { ...getAuthHeaders() },
  });
  if (!response.ok) throw new Error(`Export failed (HTTP ${response.status})`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'atlas-audit-log.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function useAdminFeedback(enabled = true) {
  return useQuery({
    queryKey: queryKeys.adminFeedback,
    queryFn: () => fetchJson<FeedbackSummary>(`${API_BASE}/admin/feedback`),
    enabled,
    staleTime: 15000,
  });
}

export function useProjectDocsGuide(enabled = true) {
  return useQuery({
    queryKey: queryKeys.docsGuide,
    queryFn: () =>
      fetchJson<{ title: string; filename: string; content: string; sections: string[]; updatedAt: string }>(
        `${API_BASE}/docs/guide`
      ),
    enabled,
    staleTime: 60000,
  });
}

export function useIngestDocsGuide() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      fetchJson<{ success: boolean; documentId: string; filename: string; chunksCreated: number; errors: string[] }>(
        `${API_BASE}/docs/ingest-guide`,
        { method: 'POST' }
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
      qc.invalidateQueries({ queryKey: queryKeys.adminOverview });
    },
  });
}

export function useQueryRAG() {
  return useMutation({
    mutationFn: (request: ChatRequest) =>
      fetchJson<QueryWithContextResponse>(`${API_BASE}/query`, { method: 'POST', body: JSON.stringify(request) }),
  });
}

export function useQueryMultimodalUpload() {
  return useMutation({
    mutationFn: (formData: FormData) =>
      fetchMultipart<QueryWithContextResponse>(`${API_BASE}/query/multimodal-upload`, formData),
  });
}
