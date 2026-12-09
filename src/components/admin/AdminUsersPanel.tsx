'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  validateStaffProvision,
  type CampusShift,
} from '@/lib/domain/auth';
import {
  adminCreateStaffOrCollector,
  adminToggleUserBlocked,
  fetchAdminDirectory,
} from '@/lib/firebase/authService';
import type {
  AuditLogDoc,
  CollectorDoc,
  StaffDoc,
  StudentDoc,
  UserDoc,
} from '@/types/firestore';

type DirectoryTab = 'users' | 'students' | 'staff' | 'collectors' | 'audit';

interface ProvisionedCredentials {
  role: 'staff' | 'collector';
  name: string;
  generatedId: string;
  loginEmail: string;
  tempPassword: string;
}

export function AdminUsersPanel({ actorUid }: { actorUid: string }) {
  const [role, setRole] = useState<'staff' | 'collector'>('staff');
  const [name, setName] = useState('');
  const [departmentOrZone, setDepartmentOrZone] = useState('');
  const [shift, setShift] = useState<CampusShift>(1);
  const [email, setEmail] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createdCreds, setCreatedCreds] =
    useState<ProvisionedCredentials | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingUid, setTogglingUid] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DirectoryTab>('users');
  const [searchQuery, setSearchQuery] = useState('');

  const [users, setUsers] = useState<UserDoc[]>([]);
  const [students, setStudents] = useState<StudentDoc[]>([]);
  const [staff, setStaff] = useState<StaffDoc[]>([]);
  const [collectors, setCollectors] = useState<CollectorDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDoc[]>([]);

  const loadDirectory = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await fetchAdminDirectory();
      setUsers(data.users);
      setStudents(data.students);
      setStaff(data.staff);
      setCollectors(data.collectors);
      setAuditLogs(data.auditLogs);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to load user directory.';
      toast.error('Failed to load directory', { description: msg });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDirectory(false);
  }, [loadDirectory]);

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 1800);
      toast.success(`${label} copied`);
    } catch {
      toast.error('Copy failed');
    }
  };

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    setProvisionError(null);

    const validation = validateStaffProvision({
      role,
      name,
      departmentOrZone,
      shift,
      email,
    });
    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }
    setFormErrors({});
    setCreating(true);

    try {
      const result = await adminCreateStaffOrCollector({
        role,
        name,
        departmentOrZone,
        shift,
        email,
        actorUid,
      });
      setCreatedCreds({
        role,
        name: name.trim(),
        generatedId: result.generatedId,
        loginEmail: result.loginEmail,
        tempPassword: result.tempPassword,
      });
      setName('');
      setDepartmentOrZone('');
      setEmail('');
      toast.success(
        `${role === 'staff' ? 'Kitchen Staff' : 'Eco Collector'} ID ${result.generatedId} created`
      );
      await loadDirectory(true);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to provision account.';
      setProvisionError(msg);
      toast.error('Provisioning failed', { description: msg });
    } finally {
      setCreating(false);
    }
  };

  const handleToggleBlock = async (targetUser: UserDoc) => {
    const shouldBlock = targetUser.status !== 'BLOCKED';
    setTogglingUid(targetUser.uid);
    try {
      await adminToggleUserBlocked({
        targetUser,
        block: shouldBlock,
        actorUid,
      });
      toast.success(
        `${targetUser.displayName} is now ${shouldBlock ? 'BLOCKED' : 'ACTIVE'}`
      );
      await loadDirectory(true);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to update user status.';
      toast.error('Status update failed', { description: msg });
    } finally {
      setTogglingUid(null);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredUsers = useMemo(() => {
    if (!normalizedQuery) return users;
    return users.filter((u) =>
      [u.displayName, u.role, u.collegeId, u.staffCode, u.collectorCode, u.department]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(normalizedQuery))
    );
  }, [users, normalizedQuery]);

  const filteredStudents = useMemo(() => {
    if (!normalizedQuery) return students;
    return students.filter((s) =>
      [s.name, s.collegeId, s.email, s.phone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(normalizedQuery))
    );
  }, [students, normalizedQuery]);

  const filteredStaff = useMemo(() => {
    if (!normalizedQuery) return staff;
    return staff.filter((s) =>
      [s.name, s.staffId, s.email, s.department]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(normalizedQuery))
    );
  }, [staff, normalizedQuery]);

  const filteredCollectors = useMemo(() => {
    if (!normalizedQuery) return collectors;
    return collectors.filter((c) =>
      [c.name, c.collectorId, c.email, c.zone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(normalizedQuery))
    );
  }, [collectors, normalizedQuery]);

  const blockedCount = users.filter((u) => u.status === 'BLOCKED').length;

  return (
    <div className="space-y-8">
      {/* Summary KPI cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
            Total Accounts
          </p>
          <p className="mt-2 font-heading text-3xl font-bold">{users.length}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
            Students
          </p>
          <p className="mt-2 font-heading text-3xl font-bold text-[#2F9E44]">
            {students.length}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
            Staff & Collectors
          </p>
          <p className="mt-2 font-heading text-3xl font-bold text-[#FF8A3D]">
            {staff.length + collectors.length}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
            Blocked Accounts
          </p>
          <p className="mt-2 font-heading text-3xl font-bold text-[#EF4444]">
            {blockedCount}
          </p>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column: Provision Staff / Eco Collector */}
        <Card className="lg:col-span-5 p-6">
          <CardHeader className="p-0 pb-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
              <UserPlus className="h-4 w-4" />
              <span>Create Operational ID</span>
            </div>
            <CardTitle className="mt-1 text-xl">
              Provision Staff or Eco Collector
            </CardTitle>
            <p className="text-sm text-[var(--mealo-muted)]">
              Generates a unique role ID and temporary password while keeping your Admin session signed in.
            </p>
          </CardHeader>

          <CardContent className="p-0">
            {provisionError && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{provisionError}</span>
              </div>
            )}

            <form onSubmit={handleProvision} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <Label>Account Role</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRole('staff')}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                      role === 'staff'
                        ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                        : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
                    }`}
                  >
                    Kitchen Staff (STF)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('collector')}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                      role === 'collector'
                        ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                        : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
                    }`}
                  >
                    Eco Collector (COL)
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prov-name">Full Name</Label>
                <Input
                  id="prov-name"
                  placeholder={
                    role === 'staff' ? 'e.g. Rajesh Verma' : 'e.g. Sunita Devi'
                  }
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                {formErrors.name && (
                  <p className="text-xs font-medium text-[#EF4444]">
                    {formErrors.name}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prov-dept">
                  {role === 'staff' ? 'Kitchen Counter / Section' : 'Collection Zone'}
                </Label>
                <Input
                  id="prov-dept"
                  placeholder={
                    role === 'staff'
                      ? 'e.g. Counter 2 · Fresh Meals'
                      : 'e.g. Compost Pit & Plate Return'
                  }
                  value={departmentOrZone}
                  onChange={(e) => setDepartmentOrZone(e.target.value)}
                />
                {formErrors.departmentOrZone && (
                  <p className="text-xs font-medium text-[#EF4444]">
                    {formErrors.departmentOrZone}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>Assigned Shift</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setShift(1)}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                      shift === 1
                        ? 'border-[#FF8A3D] bg-[#FF8A3D] text-[#1F2937]'
                        : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
                    }`}
                  >
                    Shift 1 (Morning)
                  </button>
                  <button
                    type="button"
                    onClick={() => setShift(2)}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                      shift === 2
                        ? 'border-[#FF8A3D] bg-[#FF8A3D] text-[#1F2937]'
                        : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
                    }`}
                  >
                    Shift 2 (Afternoon)
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prov-email">Login Email (Optional)</Label>
                <Input
                  id="prov-email"
                  type="email"
                  placeholder="Leave blank to auto-generate from ID"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                {formErrors.email && (
                  <p className="text-xs font-medium text-[#EF4444]">
                    {formErrors.email}
                  </p>
                )}
              </div>

              <Button type="submit" size="lg" disabled={creating} className="w-full">
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Provisioning Account...</span>
                  </>
                ) : (
                  <span>
                    Generate {role === 'staff' ? 'Staff' : 'Collector'} Account
                  </span>
                )}
              </Button>
            </form>

            {createdCreds && (
              <div className="mt-6 rounded-2xl border border-[#2F9E44]/40 bg-[#2F9E44]/8 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                    <KeyRound className="h-4 w-4" />
                    <span>One-Time Credentials Ready</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCreatedCreds(null)}
                    className="text-xs font-medium text-[var(--mealo-muted)] hover:underline"
                  >
                    Dismiss
                  </button>
                </div>

                <p className="text-xs text-[var(--mealo-muted)]">
                  Share these securely with <strong>{createdCreds.name}</strong>. They will be prompted to set a personal password upon first sign-in.
                </p>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between rounded-xl bg-[var(--mealo-surface)] px-3 py-2 border border-[var(--mealo-border)]">
                    <div>
                      <span className="text-[var(--mealo-muted)]">Role ID: </span>
                      <strong className="font-mono">{createdCreds.generatedId}</strong>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy('Role ID', createdCreds.generatedId)
                      }
                      aria-label="Copy Role ID"
                      className="p-1 text-[#2F9E44]"
                    >
                      {copiedField === 'Role ID' ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-[var(--mealo-surface)] px-3 py-2 border border-[var(--mealo-border)]">
                    <div className="truncate pr-2">
                      <span className="text-[var(--mealo-muted)]">Login Email: </span>
                      <strong className="font-mono">{createdCreds.loginEmail}</strong>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy('Login Email', createdCreds.loginEmail)
                      }
                      aria-label="Copy Login Email"
                      className="p-1 text-[#2F9E44] shrink-0"
                    >
                      {copiedField === 'Login Email' ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-[var(--mealo-surface)] px-3 py-2 border border-[var(--mealo-border)]">
                    <div>
                      <span className="text-[var(--mealo-muted)]">Temp Password: </span>
                      <strong className="font-mono">{createdCreds.tempPassword}</strong>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy('Temp Password', createdCreds.tempPassword)
                      }
                      aria-label="Copy Temporary Password"
                      className="p-1 text-[#2F9E44]"
                    >
                      {copiedField === 'Temp Password' ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right column: Users, Students, Staff, Collectors & Audit Log */}
        <Card className="lg:col-span-7 p-6">
          <CardHeader className="p-0 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-xl">
                  Campus Accounts & Access Control
                </CardTitle>
                <p className="text-sm text-[var(--mealo-muted)]">
                  Inspect users across collections and block or restore access immediately.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={refreshing}
                onClick={() => loadDirectory(true)}
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                />
                <span>Refresh</span>
              </Button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {(
                [
                  { id: 'users', label: `All Users (${users.length})` },
                  { id: 'students', label: `Students (${students.length})` },
                  { id: 'staff', label: `Staff (${staff.length})` },
                  { id: 'collectors', label: `Collectors (${collectors.length})` },
                  { id: 'audit', label: `Audit Logs (${auditLogs.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === tab.id
                      ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                      : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/10'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab !== 'audit' && (
              <div className="relative mt-4">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mealo-muted)]" />
                <Input
                  placeholder="Search by name, ID, email, or department..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>
            )}
          </CardHeader>

          <CardContent className="p-0">
            {loading ? (
              <div className="space-y-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : activeTab === 'users' ? (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {filteredUsers.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                    No matching user records found.
                  </p>
                ) : (
                  filteredUsers.map((u) => {
                    const isSelf = u.uid === actorUid;
                    const isUserBlocked = u.status === 'BLOCKED';
                    const code =
                      u.staffCode || u.collectorCode || u.collegeId || u.department;
                    return (
                      <div
                        key={u.uid}
                        className="flex flex-col gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold truncate">
                              {u.displayName}
                            </p>
                            <Badge variant={isUserBlocked ? 'danger' : 'success'}>
                              {u.status}
                            </Badge>
                          </div>
                          <p className="text-xs text-[var(--mealo-muted)]">
                            Role: <span className="font-semibold uppercase">{u.role}</span>
                            {code ? ` · ${code}` : ''}
                            {u.shift ? ` · Shift ${u.shift}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isSelf ? (
                            <span className="text-xs font-medium text-[var(--mealo-muted)]">
                              Current Admin
                            </span>
                          ) : (
                            <Button
                              type="button"
                              variant={isUserBlocked ? 'default' : 'destructive'}
                              size="sm"
                              disabled={togglingUid === u.uid}
                              onClick={() => handleToggleBlock(u)}
                            >
                              {togglingUid === u.uid ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : isUserBlocked ? (
                                <>
                                  <ShieldCheck className="h-4 w-4" />
                                  <span>Unblock</span>
                                </>
                              ) : (
                                <>
                                  <ShieldAlert className="h-4 w-4" />
                                  <span>Block</span>
                                </>
                              )}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : activeTab === 'students' ? (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {filteredStudents.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                    No student registrations yet.
                  </p>
                ) : (
                  filteredStudents.map((s) => (
                    <div
                      key={s.uid}
                      className="flex flex-col gap-2 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-semibold">{s.name}</p>
                          <Badge variant={s.status === 'BLOCKED' ? 'danger' : 'success'}>
                            {s.status}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                          ID: <span className="font-mono">{s.collegeId}</span> · Shift {s.shift} · {s.email} · {s.phone}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : activeTab === 'staff' ? (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {filteredStaff.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                    No staff accounts provisioned yet.
                  </p>
                ) : (
                  filteredStaff.map((s) => (
                    <div
                      key={s.uid}
                      className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold">
                          {s.name}{' '}
                          <span className="font-mono text-xs text-[#2F9E44]">
                            ({s.staffId})
                          </span>
                        </p>
                        <Badge variant={s.status === 'BLOCKED' ? 'danger' : 'success'}>
                          {s.status}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                        {s.department} · Shift {s.shift} · {s.email}
                      </p>
                    </div>
                  ))
                )}
              </div>
            ) : activeTab === 'collectors' ? (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {filteredCollectors.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                    No collector accounts provisioned yet.
                  </p>
                ) : (
                  filteredCollectors.map((c) => (
                    <div
                      key={c.uid}
                      className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold">
                          {c.name}{' '}
                          <span className="font-mono text-xs text-[#2F9E44]">
                            ({c.collectorId})
                          </span>
                        </p>
                        <Badge variant={c.status === 'BLOCKED' ? 'danger' : 'success'}>
                          {c.status}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                        {c.zone} · Shift {c.shift} · {c.email}
                      </p>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {auditLogs.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                    No audit entries recorded yet.
                  </p>
                ) : (
                  auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3.5 text-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[#2F9E44]">
                          {log.action}
                        </span>
                        <span className="text-xs text-[var(--mealo-muted)]">
                          {log.targetCollection}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[var(--mealo-charcoal)]">
                        {log.summary}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
