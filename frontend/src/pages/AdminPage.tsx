/** Admin RBAC Page — Strict 2-Tier Roles (Single Admin 'sagar' + Consumer Roles) & Conflict Enforcement */

import { useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileClock,
  FolderLock,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { BackgroundJobsChip } from '@/components/BackgroundJobsChip';
import { DocsGuideButton } from '@/components/DocsGuideButton';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  downloadAuditLogsCsv,
  useAddRoleConflict,
  useAdminApiKeys,
  useAdminAuditLogs,
  useAdminRoles,
  useAdminSpaces,
  useAdminUsers,
  useCreateApiKey,
  useCreateRole,
  useCreateSpace,
  useCreateUser,
  useDeleteApiKey,
  useDeleteRole,
  useDeleteSpace,
  useDeleteUser,
  useRemoveRoleConflict,
  useUpdateRole,
  useUpdateUserRoles,
} from '@/lib/api';
import type { AuthUser, RoleRecord, SpacePermissionFlags } from '@/lib/types';
import { formatRelativeTime } from '@/lib/utils';

export function AdminPage() {
  const [auditSearch, setAuditSearch] = useState('');
  const [auditStatus, setAuditStatus] = useState('all');
  const [exportingCsv, setExportingCsv] = useState(false);

  const { data: users } = useAdminUsers();
  const { data: rolesData } = useAdminRoles();
  const { data: spaces } = useAdminSpaces();
  const { data: apiKeys } = useAdminApiKeys();
  const { data: auditLogs } = useAdminAuditLogs({ search: auditSearch, status: auditStatus, limit: 150 });

  const createUser = useCreateUser();
  const updateUserRoles = useUpdateUserRoles();
  const deleteUser = useDeleteUser();
  const createRole = useCreateRole();
  const updateRole = useUpdateRole();
  const deleteRole = useDeleteRole();
  const addConflict = useAddRoleConflict();
  const removeConflict = useRemoveRoleConflict();
  const createSpace = useCreateSpace();
  const deleteSpace = useDeleteSpace();
  const createApiKey = useCreateApiKey();
  const deleteApiKey = useDeleteApiKey();

  const roles = rolesData?.roles || [];
  const conflicts = rolesData?.conflicts || [];
  const adminRole = roles.find((r) => r.roleType === 'admin');
  const consumerRoles = roles.filter((r) => r.roleType !== 'admin');

  // Helper: check if adding `candidateName` conflicts with `selectedNames`
  const findConflictReason = (candidateName: string, selectedNames: string[]): string | null => {
    const candidate = roles.find((r) => r.name === candidateName);
    if (!candidate) return null;
    for (const sel of selectedNames) {
      if (sel === candidateName) continue;
      const other = roles.find((r) => r.name === sel);
      if (!other) continue;
      if (candidate.roleType !== other.roleType) {
        return `Admin and consumer roles cannot be mixed`;
      }
      const c = (candidate.conflictsWith || []).find((x) => x.roleName === sel);
      if (c) return c.reason || `Conflicts with '${sel}'`;
    }
    return null;
  };

  // Create Consumer User dialog
  const [userDialogOpen, setUserDialogOpen] = useState(false);
  const [newUser, setNewUser] = useState({
    username: '',
    displayName: '',
    email: '',
    password: '',
    roles: ['employee'] as string[],
  });

  // Assign/Remove Roles dialog
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [selectedUserRoles, setSelectedUserRoles] = useState<string[]>([]);

  // Create/Edit Consumer Role dialog
  const [roleDialogOpen, setRoleDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleRecord | null>(null);
  const [roleForm, setRoleForm] = useState<{
    name: string;
    description: string;
    spacePermissions: Record<string, SpacePermissionFlags>;
  }>({ name: '', description: '', spacePermissions: {} });

  // Add Conflict dialog
  const [conflictDialogOpen, setConflictDialogOpen] = useState(false);
  const [conflictA, setConflictA] = useState('');
  const [conflictB, setConflictB] = useState('');
  const [conflictReason, setConflictReason] = useState('');

  // Create Space dialog
  const [spaceDialogOpen, setSpaceDialogOpen] = useState(false);
  const [newSpace, setNewSpace] = useState({ name: '', description: '' });

  // Create API Key dialog
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyUserId, setKeyUserId] = useState('');
  const [createdKeySecret, setCreatedKeySecret] = useState<string | null>(null);

  const openNewConsumerRole = () => {
    setEditingRole(null);
    const defaultPerms: Record<string, SpacePermissionFlags> = {};
    (spaces || []).forEach((s) => {
      defaultPerms[s.id] = { read: s.isDefault, upload: false, delete: false };
    });
    setRoleForm({ name: '', description: '', spacePermissions: defaultPerms });
    setRoleDialogOpen(true);
  };

  const openEditRole = (role: RoleRecord) => {
    setEditingRole(role);
    const merged: Record<string, SpacePermissionFlags> = {};
    (spaces || []).forEach((s) => {
      merged[s.id] = role.spacePermissions[s.id] || { read: false, upload: false, delete: false };
    });
    setRoleForm({ name: role.name, description: role.description, spacePermissions: merged });
    setRoleDialogOpen(true);
  };

  const handleSaveRole = async () => {
    try {
      if (editingRole) {
        await updateRole.mutateAsync({
          roleId: editingRole.id,
          name: roleForm.name,
          description: roleForm.description,
          systemPermissions: editingRole.roleType === 'admin' ? editingRole.systemPermissions : [],
          spacePermissions: roleForm.spacePermissions,
        });
        toast.success(`Consumer role '${roleForm.name}' updated`);
      } else {
        await createRole.mutateAsync({
          name: roleForm.name,
          description: roleForm.description,
          systemPermissions: [],
          spacePermissions: roleForm.spacePermissions,
        });
        toast.success(`Consumer role '${roleForm.name}' created`);
      }
      setRoleDialogOpen(false);
    } catch (err) {
      toast.error('Failed to save role', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleCreateUser = async () => {
    try {
      await createUser.mutateAsync({
        username: newUser.username,
        password: newUser.password,
        displayName: newUser.displayName || newUser.username,
        email: newUser.email || undefined,
        roles: newUser.roles,
      });
      toast.success(`Consumer user '@${newUser.username}' created`);
      setNewUser({ username: '', displayName: '', email: '', password: '', roles: ['employee'] });
      setUserDialogOpen(false);
    } catch (err) {
      toast.error('Failed to create user', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleSaveUserRoles = async () => {
    if (!editingUser) return;
    try {
      await updateUserRoles.mutateAsync({ userId: editingUser.id, roles: selectedUserRoles });
      toast.success(`Updated roles for @${editingUser.username}`);
      setEditingUser(null);
    } catch (err) {
      toast.error('Conflict / Role Error', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleAddConflict = async () => {
    if (!conflictA || !conflictB || conflictA === conflictB) {
      toast.error('Choose two different consumer roles');
      return;
    }
    try {
      await addConflict.mutateAsync({ roleAId: conflictA, roleBId: conflictB, reason: conflictReason });
      toast.success('Role conflict rule added');
      setConflictA('');
      setConflictB('');
      setConflictReason('');
      setConflictDialogOpen(false);
    } catch (err) {
      toast.error('Failed to add conflict rule', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleCreateSpace = async () => {
    try {
      await createSpace.mutateAsync(newSpace);
      toast.success(`Space '${newSpace.name}' created`);
      setNewSpace({ name: '', description: '' });
      setSpaceDialogOpen(false);
    } catch (err) {
      toast.error('Failed to create space', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleCreateApiKey = async () => {
    try {
      const res = await createApiKey.mutateAsync({
        name: keyName.trim() || 'MCP Client Key',
        userId: keyUserId || undefined,
      });
      setCreatedKeySecret(res.apiKey);
      setKeyName('');
      toast.success('API key generated — copy it now');
    } catch (err) {
      toast.error('Failed to create API key', { description: err instanceof Error ? err.message : 'Error' });
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 sm:px-6 bg-background/80 backdrop-blur-md">
        <div className="min-w-0">
          <h1 className="text-base font-semibold tracking-tight truncate">Access Control (2-Tier RBAC)</h1>
          <p className="text-xs text-muted-foreground truncate">
            Sole Admin role (`sagar`) + conflict-checked Consumer roles & isolated Spaces
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <BackgroundJobsChip />
          <DocsGuideButton />
          <PwaInstallButton />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4">
        <div className="mx-auto max-w-5xl">
          <Tabs defaultValue="users" className="space-y-4">
            <div className="overflow-x-auto pb-1">
              <TabsList className="inline-flex w-auto sm:grid sm:w-full sm:grid-cols-6">
                <TabsTrigger value="users" className="gap-1.5 text-xs"><Users className="h-3.5 w-3.5" />Users</TabsTrigger>
                <TabsTrigger value="roles" className="gap-1.5 text-xs"><Shield className="h-3.5 w-3.5" />Roles</TabsTrigger>
                <TabsTrigger value="conflicts" className="gap-1.5 text-xs"><ShieldAlert className="h-3.5 w-3.5" />Conflicts</TabsTrigger>
                <TabsTrigger value="spaces" className="gap-1.5 text-xs"><FolderLock className="h-3.5 w-3.5" />Spaces</TabsTrigger>
                <TabsTrigger value="keys" className="gap-1.5 text-xs"><KeyRound className="h-3.5 w-3.5" />MCP Keys</TabsTrigger>
                <TabsTrigger value="audit" className="gap-1.5 text-xs"><FileClock className="h-3.5 w-3.5" />Audit Log</TabsTrigger>
              </TabsList>
            </div>

            {/* ── USERS TAB ──────────────────────────────────────────── */}
            <TabsContent value="users" className="space-y-3">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <p className="text-xs text-muted-foreground">
                  Only one Admin account exists. New accounts are Consumer users with conflict-checked roles.
                </p>
                <Button size="sm" onClick={() => setUserDialogOpen(true)}>
                  <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                  Add Consumer User
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(users || []).map((u) => (
                  <Card key={u.id}>
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <CardTitle className="text-sm flex items-center gap-2">
                            <span className="truncate">{u.displayName}</span>
                            <Badge variant={u.isSuperAdmin ? 'default' : 'outline'} className="text-[10px]">
                              {u.isSuperAdmin ? 'Admin (Single)' : 'Consumer'}
                            </Badge>
                          </CardTitle>
                          <CardDescription className="text-xs font-mono">
                            @{u.username} {u.email ? `· ${u.email}` : ''}
                          </CardDescription>
                        </div>
                        {!u.isSuperAdmin && (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => {
                                setEditingUser(u);
                                setSelectedUserRoles([...u.roles]);
                              }}
                            >
                              <Pencil className="mr-1 h-3 w-3" />
                              Roles
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              onClick={() => {
                                if (window.confirm(`Delete consumer user @${u.username}?`)) {
                                  deleteUser.mutate(u.id);
                                }
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent className="pt-0 flex flex-wrap gap-1.5">
                      {u.roles.length === 0 ? (
                        <span className="text-xs text-muted-foreground">No roles assigned</span>
                      ) : (
                        u.roles.map((r) => (
                          <Badge key={r} variant="secondary" className="font-mono text-[11px]">
                            {r}
                          </Badge>
                        ))
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </TabsContent>

            {/* ── ROLES TAB (2-Tier Separation) ──────────────────────── */}
            <TabsContent value="roles" className="space-y-5">
              {/* Tier 1: Single Locked Admin Role */}
              {adminRole && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Lock className="h-3.5 w-3.5" />
                    Type 1 · Sole Admin Role (Locked)
                  </div>
                  <Card className="border-primary/40">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <CardTitle className="text-sm font-mono flex items-center gap-2">
                            {adminRole.name}
                            <Badge variant="default" className="font-sans text-[10px]">Single Admin</Badge>
                          </CardTitle>
                          <CardDescription className="text-xs mt-0.5">{adminRole.description}</CardDescription>
                        </div>
                        <Badge variant="outline" className="text-[11px]">{adminRole.userCount} admin</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-0 text-xs text-muted-foreground">
                      Full access to all Knowledge Spaces, Analytics, Model Router, and Consumer Role management. No additional Admin roles can be created.
                    </CardContent>
                  </Card>
                </div>
              )}

              {/* Tier 2: Consumer Roles */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Type 2 · Consumer / User Roles ({consumerRoles.length})
                  </div>
                  <Button size="sm" onClick={openNewConsumerRole}>
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    New Consumer Role
                  </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {consumerRoles.map((r) => (
                    <Card key={r.id}>
                      <CardHeader className="pb-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <CardTitle className="text-sm font-mono flex items-center gap-2">
                              {r.name}
                              <Badge variant="secondary" className="font-sans text-[10px]">Consumer</Badge>
                            </CardTitle>
                            <CardDescription className="text-xs mt-0.5">{r.description}</CardDescription>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => openEditRole(r)}>
                              <Pencil className="mr-1 h-3 w-3" />
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              onClick={() => {
                                if (window.confirm(`Delete consumer role '${r.name}'?`)) deleteRole.mutate(r.id);
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="pt-0 space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {Object.entries(r.spacePermissions).map(([sid, p]) => {
                            if (!p.read && !p.upload && !p.delete) return null;
                            const flags = [p.read && 'R', p.upload && 'U', p.delete && 'D'].filter(Boolean).join('/');
                            return (
                              <Badge key={sid} variant="outline" className="text-[11px] font-mono">
                                {sid}: {flags}
                              </Badge>
                            );
                          })}
                        </div>
                        {r.conflictsWith && r.conflictsWith.length > 0 && (
                          <div className="flex flex-wrap gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            <span>Conflicts with: {r.conflictsWith.map((c) => c.roleName).join(', ')}</span>
                          </div>
                        )}
                        <p className="text-[11px] text-muted-foreground">{r.userCount} assigned user(s)</p>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </div>
            </TabsContent>

            {/* ── CONFLICTS TAB ──────────────────────────────────────── */}
            <TabsContent value="conflicts" className="space-y-3">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <p className="text-xs text-muted-foreground">
                  Define mutually exclusive consumer role pairs. Conflicting roles are strictly blocked at assignment time.
                </p>
                <Button size="sm" onClick={() => setConflictDialogOpen(true)}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Add Conflict Rule
                </Button>
              </div>

              <div className="space-y-2">
                {conflicts.length === 0 ? (
                  <Card className="border-dashed">
                    <CardContent className="py-10 text-center text-xs text-muted-foreground">
                      No custom consumer role conflict rules configured yet.
                    </CardContent>
                  </Card>
                ) : (
                  conflicts.map((c) => (
                    <Card key={`${c.roleAId}-${c.roleBId}`}>
                      <CardContent className="flex items-center justify-between gap-3 py-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 text-xs">
                            <Badge variant="secondary" className="font-mono">{c.roleAName}</Badge>
                            <span className="text-destructive font-semibold">✕ conflicts with</span>
                            <Badge variant="secondary" className="font-mono">{c.roleBName}</Badge>
                          </div>
                          <p className="text-[11px] text-muted-foreground">{c.reason}</p>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => removeConflict.mutate({ roleAId: c.roleAId, roleBId: c.roleBId })}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </CardContent>
                    </Card>
                  ))
                )}
              </div>
            </TabsContent>

            {/* ── SPACES TAB ─────────────────────────────────────────── */}
            <TabsContent value="spaces" className="space-y-3">
              <div className="flex justify-between items-center">
                <p className="text-xs text-muted-foreground">
                  Each Space has its own isolated LightRAG Knowledge Graph folder—zero cross-space leakage.
                </p>
                <Button size="sm" onClick={() => setSpaceDialogOpen(true)}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  New Space
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(spaces || []).map((s) => (
                  <Card key={s.id}>
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="text-sm flex items-center gap-1.5">
                            {s.name}
                            {s.isDefault && <Badge variant="secondary" className="text-[10px]">Default</Badge>}
                          </CardTitle>
                          <CardDescription className="text-xs font-mono">{s.slug}</CardDescription>
                        </div>
                        {!s.isDefault && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                            onClick={() => {
                              if (window.confirm(`Delete space '${s.name}' and all its indexed files?`)) {
                                deleteSpace.mutate(s.id);
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent className="pt-0 text-xs text-muted-foreground">
                      {s.description || 'Isolated knowledge vault'}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </TabsContent>

            {/* ── MCP API KEYS TAB ───────────────────────────────────── */}
            <TabsContent value="keys" className="space-y-3">
              <div className="flex justify-between items-center">
                <p className="text-xs text-muted-foreground">
                  Generate user-scoped API keys (`atlas_sk_...`) for connecting MCP servers with inherited RBAC.
                </p>
                <Button size="sm" onClick={() => { setCreatedKeySecret(null); setKeyDialogOpen(true); }}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Generate Key
                </Button>
              </div>

              <div className="space-y-2">
                {(apiKeys || []).length === 0 ? (
                  <Card className="border-dashed">
                    <CardContent className="py-10 text-center text-xs text-muted-foreground">
                      No MCP API keys generated yet.
                    </CardContent>
                  </Card>
                ) : (
                  (apiKeys || []).map((k) => (
                    <Card key={k.id}>
                      <CardContent className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium truncate">{k.name}</span>
                            <Badge variant="outline" className="font-mono text-[11px]">{k.keyPrefix}...</Badge>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            User: @{k.username} · Created {formatRelativeTime(k.createdAt)}
                            {k.lastUsedAt ? ` · Last used ${formatRelativeTime(k.lastUsedAt)}` : ''}
                          </p>
                        </div>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => deleteApiKey.mutate(k.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </CardContent>
                    </Card>
                  ))
                )}
              </div>
            </TabsContent>

            {/* ── IMMUTABLE SECURITY & QUERY AUDIT LOG TAB ───────────── */}
            <TabsContent value="audit" className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter by user, query, space, or details..."
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1 rounded-lg border p-0.5">
                    {(['all', 'allowed', 'blocked', 'denied'] as const).map((st) => (
                      <Button
                        key={st}
                        type="button"
                        size="sm"
                        variant={auditStatus === st ? 'secondary' : 'ghost'}
                        className="h-7 px-2 text-xs capitalize"
                        onClick={() => setAuditStatus(st)}
                      >
                        {st}
                      </Button>
                    ))}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs shrink-0"
                  disabled={exportingCsv}
                  onClick={async () => {
                    setExportingCsv(true);
                    try {
                      await downloadAuditLogsCsv();
                      toast.success('Exported audit log CSV');
                    } catch (err) {
                      toast.error('CSV export failed', {
                        description: err instanceof Error ? err.message : 'Error',
                      });
                    } finally {
                      setExportingCsv(false);
                    }
                  }}
                >
                  {exportingCsv ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Export CSV
                </Button>
              </div>

              <Card>
                <CardContent className="p-0">
                  {!auditLogs || auditLogs.length === 0 ? (
                    <p className="py-10 text-center text-xs text-muted-foreground">
                      No audit events recorded yet. Queries, guardrail blocks, deletes & role changes appear here automatically.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b bg-muted/40 text-left text-muted-foreground">
                            <th className="py-2.5 px-3 font-medium">When</th>
                            <th className="py-2.5 px-3 font-medium">User / Roles</th>
                            <th className="py-2.5 px-3 font-medium">Action</th>
                            <th className="py-2.5 px-3 font-medium">Space / Model</th>
                            <th className="py-2.5 px-3 font-medium">Query / Details</th>
                            <th className="py-2.5 px-3 font-medium text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {auditLogs.map((log) => (
                            <tr key={log.id} className="hover:bg-muted/20">
                              <td className="py-2 px-3 whitespace-nowrap text-muted-foreground">
                                {formatRelativeTime(log.createdAt)}
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-mono font-medium">@{log.username}</div>
                                {log.roles.length > 0 && (
                                  <div className="text-[10px] text-muted-foreground">{log.roles.join(', ')}</div>
                                )}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                <Badge variant="outline" className="font-mono text-[10px]">
                                  {log.action}
                                </Badge>
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-mono text-[11px]">{log.spaceId}</div>
                                {(log.mode || log.model) && (
                                  <div className="text-[10px] text-muted-foreground font-mono">
                                    {[log.mode, log.model].filter(Boolean).join(' · ')}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 max-w-xs">
                                {log.queryPreview && (
                                  <div className="truncate font-medium" title={log.queryPreview}>
                                    {log.queryPreview}
                                  </div>
                                )}
                                {log.details && (
                                  <div className="truncate text-[11px] text-muted-foreground" title={log.details}>
                                    {log.details}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                <Badge
                                  variant={
                                    log.status === 'blocked' || log.status === 'denied'
                                      ? 'destructive'
                                      : 'secondary'
                                  }
                                  className="text-[10px] capitalize"
                                >
                                  {log.status}
                                </Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Create Consumer User Dialog (with Live Conflict Blocking) */}
      <Dialog open={userDialogOpen} onOpenChange={setUserDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Consumer User</DialogTitle>
            <DialogDescription>Assign non-conflicting consumer roles. Admin role cannot be duplicated.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Username</Label>
                <Input value={newUser.username} onChange={(e) => setNewUser((u) => ({ ...u, username: e.target.value }))} placeholder="alice" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Display Name</Label>
                <Input value={newUser.displayName} onChange={(e) => setNewUser((u) => ({ ...u, displayName: e.target.value }))} placeholder="Alice" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Password</Label>
              <Input type="password" value={newUser.password} onChange={(e) => setNewUser((u) => ({ ...u, password: e.target.value }))} placeholder="••••••••" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Consumer Roles (Conflicting Roles Automatically Blocked)</Label>
              <div className="space-y-1.5">
                {consumerRoles.map((r) => {
                  const active = newUser.roles.includes(r.name);
                  const conflictReason = !active ? findConflictReason(r.name, newUser.roles) : null;
                  return (
                    <div key={r.id} className="flex items-center justify-between rounded-lg border p-2">
                      <div className="min-w-0 pr-2">
                        <div className="text-xs font-mono font-medium">{r.name}</div>
                        {conflictReason ? (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400">{conflictReason}</div>
                        ) : (
                          <div className="text-[11px] text-muted-foreground truncate">{r.description}</div>
                        )}
                      </div>
                      <Switch
                        checked={active}
                        disabled={Boolean(conflictReason)}
                        onCheckedChange={(v) =>
                          setNewUser((u) => ({
                            ...u,
                            roles: v ? [...u.roles, r.name] : u.roles.filter((x) => x !== r.name),
                          }))
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUserDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateUser} disabled={!newUser.username || !newUser.password || createUser.isPending}>
              {createUser.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create Consumer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Consumer Roles Dialog (with Live Conflict Prevention) */}
      <Dialog open={Boolean(editingUser)} onOpenChange={(o) => !o && setEditingUser(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Assign / Remove Consumer Roles</DialogTitle>
            <DialogDescription>
              Toggle roles for <span className="font-mono font-semibold">@{editingUser?.username}</span>. Conflicting roles are disabled automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            {consumerRoles.map((r) => {
              const checked = selectedUserRoles.includes(r.name);
              const conflictReason = !checked ? findConflictReason(r.name, selectedUserRoles) : null;
              return (
                <div key={r.id} className="flex items-center justify-between rounded-lg border p-2.5">
                  <div className="min-w-0 pr-2">
                    <div className="text-sm font-mono font-medium">{r.name}</div>
                    {conflictReason ? (
                      <div className="text-[11px] text-amber-600 dark:text-amber-400">{conflictReason}</div>
                    ) : (
                      <div className="text-[11px] text-muted-foreground">{r.description}</div>
                    )}
                  </div>
                  <Switch
                    checked={checked}
                    disabled={Boolean(conflictReason)}
                    onCheckedChange={(v) =>
                      setSelectedUserRoles((prev) => (v ? [...prev, r.name] : prev.filter((x) => x !== r.name)))
                    }
                  />
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingUser(null)}>Cancel</Button>
            <Button onClick={handleSaveUserRoles} disabled={updateUserRoles.isPending}>Save Roles</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Consumer Role Permission Matrix Dialog */}
      <Dialog open={roleDialogOpen} onOpenChange={setRoleDialogOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingRole ? `Edit Consumer Role: ${editingRole.name}` : 'Create Consumer Role'}</DialogTitle>
            <DialogDescription>
              Consumer roles only govern Space access (`Read` / `Upload` / `Delete`). Admin permissions stay exclusive to `sagar`.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Role Name</Label>
                <Input value={roleForm.name} onChange={(e) => setRoleForm((f) => ({ ...f, name: e.target.value }))} placeholder="finance" className="font-mono text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Description</Label>
                <Input value={roleForm.description} onChange={(e) => setRoleForm((f) => ({ ...f, description: e.target.value }))} placeholder="Finance department consumer role" />
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Space Permissions</Label>
              <div className="rounded-lg border divide-y">
                {(spaces || []).map((s) => {
                  const p = roleForm.spacePermissions[s.id] || { read: false, upload: false, delete: false };
                  const setFlag = (flag: keyof SpacePermissionFlags, val: boolean) =>
                    setRoleForm((f) => ({
                      ...f,
                      spacePermissions: { ...f.spacePermissions, [s.id]: { ...p, [flag]: val } },
                    }));
                  return (
                    <div key={s.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5">
                      <div className="min-w-0">
                        <div className="text-xs font-medium">{s.name}</div>
                        <div className="text-[11px] font-mono text-muted-foreground">{s.slug}</div>
                      </div>
                      <div className="flex items-center gap-3 text-xs">
                        <label className="flex items-center gap-1.5"><Switch checked={p.read} onCheckedChange={(v) => setFlag('read', v)} />Read</label>
                        <label className="flex items-center gap-1.5"><Switch checked={p.upload} onCheckedChange={(v) => setFlag('upload', v)} />Upload</label>
                        <label className="flex items-center gap-1.5"><Switch checked={p.delete} onCheckedChange={(v) => setFlag('delete', v)} />Delete</label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRoleDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveRole} disabled={!roleForm.name.trim()}>Save Consumer Role</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Role Conflict Dialog */}
      <Dialog open={conflictDialogOpen} onOpenChange={setConflictDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Add Role Conflict Rule</DialogTitle>
            <DialogDescription>Prevent two consumer roles from ever being assigned to the same user.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Consumer Role A</Label>
              <select className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-xs" value={conflictA} onChange={(e) => setConflictA(e.target.value)}>
                <option value="">Select role...</option>
                {consumerRoles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Conflicts With Role B</Label>
              <select className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-xs" value={conflictB} onChange={(e) => setConflictB(e.target.value)}>
                <option value="">Select role...</option>
                {consumerRoles.filter((r) => r.id !== conflictA).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Reason</Label>
              <Input value={conflictReason} onChange={(e) => setConflictReason(e.target.value)} placeholder="Separation of duties" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConflictDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleAddConflict} disabled={!conflictA || !conflictB || addConflict.isPending}>
              <Check className="mr-1.5 h-3.5 w-3.5" />
              Save Conflict Rule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Space Dialog */}
      <Dialog open={spaceDialogOpen} onOpenChange={setSpaceDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Create Knowledge Space</DialogTitle>
            <DialogDescription>Creates an isolated LightRAG graph & vector namespace.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1"><Label className="text-xs">Space Name</Label><Input value={newSpace.name} onChange={(e) => setNewSpace((s) => ({ ...s, name: e.target.value }))} placeholder="Finance 2026" /></div>
            <div className="space-y-1"><Label className="text-xs">Description</Label><Input value={newSpace.description} onChange={(e) => setNewSpace((s) => ({ ...s, description: e.target.value }))} placeholder="Confidential reports" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSpaceDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateSpace} disabled={!newSpace.name.trim()}>Create Space</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create MCP API Key Dialog */}
      <Dialog open={keyDialogOpen} onOpenChange={setKeyDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Generate MCP API Key</DialogTitle>
            <DialogDescription>MCP clients using this key inherit the bound user's exact role & Space restrictions.</DialogDescription>
          </DialogHeader>
          {createdKeySecret ? (
            <div className="space-y-3 py-2">
              <p className="text-xs text-muted-foreground">Copy this key now—it won't be shown again:</p>
              <div className="flex items-center gap-2 rounded-lg border bg-muted p-2.5">
                <code className="text-xs font-mono break-all flex-1">{createdKeySecret}</code>
                <Button size="icon" variant="outline" className="h-8 w-8 shrink-0" onClick={() => { navigator.clipboard.writeText(createdKeySecret); toast.success('API key copied'); }}>
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
              <DialogFooter><Button onClick={() => setKeyDialogOpen(false)}>Done</Button></DialogFooter>
            </div>
          ) : (
            <>
              <div className="space-y-3 py-2">
                <div className="space-y-1"><Label className="text-xs">Key Label</Label><Input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Antigravity MCP Client" /></div>
                <div className="space-y-1">
                  <Label className="text-xs">Bind to User</Label>
                  <select className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-xs" value={keyUserId} onChange={(e) => setKeyUserId(e.target.value)}>
                    <option value="">Current Admin User</option>
                    {(users || []).map((u) => <option key={u.id} value={u.id}>@{u.username} ({u.roles.join(', ')})</option>)}
                  </select>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setKeyDialogOpen(false)}>Cancel</Button>
                <Button onClick={handleCreateApiKey} disabled={createApiKey.isPending}>Generate Key</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
