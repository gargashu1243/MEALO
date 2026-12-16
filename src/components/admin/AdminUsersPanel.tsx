'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  formatAccountStatusLabel,
  generateTemporaryPassword,
  isAccountApproved,
  isAccountBlocked,
  isAccountPending,
  isAccountRejected,
  validateStaffProvision,
  type CampusShift,
} from '@/lib/domain/auth';
import {
  adminApprovePendingUser,
  adminCreateStaffOrCollector,
  adminRejectPendingUser,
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

export type DirectoryTab =
  | 'pending'
  | 'users'
  | 'students'
  | 'staff'
  | 'collectors'
  | 'audit';

interface ProvisionedCredentials {
  role: 'staff' | 'collector';
  name: string;
  generatedId: string;
  loginEmail: string;
  tempPassword: string;
}

function getStatusBadgeVariant(status: string): 'success' | 'warning' | 'danger' {
  if (isAccountApproved(status)) return 'success';
  if (isAccountPending(status)) return 'warning';
  return 'danger';
}

export function AdminUsersPanel({
  actorUid,
  initialTab = 'users',
  onPendingCountChange,
}: {
  actorUid: string;
  initialTab?: DirectoryTab;
  onPendingCountChange?: (count: number) => void;
}) {
  const [role, setRole] = useState<'staff' | 'collector'>('staff');
  const [name, setName] = useState('');
  const [departmentOrZone, setDepartmentOrZone] = useState('');
  const [shift, setShift] = useState<CampusShift>(1);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createdCreds, setCreatedCreds] =
    useState<ProvisionedCredentials | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [togglingUid, setTogglingUid] = useState<string | null>(null);
  const [approvingUid, setApprovingUid] = useState<string | null>(null);
  const [rejectTargetUid, setRejectTargetUid] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectingUid, setRejectingUid] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DirectoryTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');

  const [users, setUsers] = useState<UserDoc[]>([]);
  const [students, setStudents] = useState<StudentDoc[]>([]);
  const [staff, setStaff] = useState<StaffDoc[]>([]);
  const [collectors, setCollectors] = useState<CollectorDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDoc[]>([]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadDirectory = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setDirectoryError(null);
    try {
      const data = await fetchAdminDirectory();
      setUsers(data.users);
      setStudents(data.students);
      setStaff(data.staff);
      setCollectors(data.collectors);
      setAuditLogs(data.auditLogs);
    } catch (err) {
      const raw =
        err instanceof Error ? err.message : 'Unable to load user directory.';
      const isPerm = raw.includes('Missing or insufficient permissions');
      const friendly = isPerm
        ? 'Firestore denied directory listing. Publish the updated firestore.rules to your Firestore database in Firebase Console and ensure your admin document has role: "admin" and status: "approved".'
        : raw;
      setDirectoryError(friendly);
      toast.error('Failed to load directory', { description: friendly });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDirectory(false);
  }, [loadDirectory]);

  const pendingUsers = useMemo(
    () =>
      users.filter(
        (u) =>
          isAccountPending(u.status) &&
          (u.role === 'staff' ||
            u.role === 'collector' ||
            u.requestedRole === 'staff' ||
            u.requestedRole === 'collector')
      ),
    [users]
  );

  useEffect(() => {
    onPendingCountChange?.(pendingUsers.length);
  }, [pendingUsers.length, onPendingCountChange]);

  const userByUid = useMemo(() => {
    const map = new Map<string, UserDoc>();
    for (const u of users) {
      map.set(u.uid, u);
    }
    return map;
  }, [users]);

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
      phone,
      tempPassword: tempPassword || undefined,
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
        phone,
        tempPassword,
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
      setPhone('');
      setTempPassword('');
      toast.success(
        `${role === 'staff' ? 'Kitchen Staff' : 'Eco Collector'} ID ${result.generatedId} created (Approved)`
      );
      await loadDirectory(true);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to create account.';
      setProvisionError(msg);
      toast.error('Account creation failed', { description: msg });
    } finally {
      setCreating(false);
    }
  };

  const handleApprovePending = async (targetUser: UserDoc) => {
    setApprovingUid(targetUser.uid);
    try {
      const { generatedId } = await adminApprovePendingUser({
        targetUser,
        actorUid,
      });
      toast.success(
        `Approved ${targetUser.displayName} with ID ${generatedId}`
      );
      await loadDirectory(true);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to approve request.';
      toast.error('Approval failed', { description: msg });
    } finally {
      setApprovingUid(null);
    }
  };

  const handleRejectPending = async (targetUser: UserDoc) => {
    if (rejectReason.trim().length < 3) {
      toast.error('Enter a rejection reason (at least 3 characters).');
      return;
    }
    setRejectingUid(targetUser.uid);
    try {
      await adminRejectPendingUser({
        targetUser,
        reason: rejectReason,
        actorUid,
      });
      toast.success(`Rejected request for ${targetUser.displayName}`);
      setRejectTargetUid(null);
      setRejectReason('');
      await loadDirectory(true);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reject request.';
      toast.error('Rejection failed', { description: msg });
    } finally {
      setRejectingUid(null);
    }
  };

  const handleToggleBlock = async (targetUser: UserDoc) => {
    const shouldBlock = !isAccountBlocked(targetUser.status);
    setTogglingUid(targetUser.uid);
    try {
      await adminToggleUserBlocked({
        targetUser,
        block: shouldBlock,
        actorUid,
      });
      toast.success(
        `${targetUser.displayName} is now ${shouldBlock ? 'Blocked' : 'Approved'}`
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

  const filteredPending = useMemo(() => {
    if (!normalizedQuery) return pendingUsers;
    return pendingUsers.filter((u) =>
      [u.displayName, u.email, u.phone, u.requestedRole, u.role, u.department]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(normalizedQuery))
    );
  }, [pendingUsers, normalizedQuery]);

  const filteredUsers = useMemo(() => {
    if (!normalizedQuery) return users;
    return users.filter((u) =>
      [
        u.displayName,
        u.email,
        u.phone,
        u.role,
        u.collegeId,
        u.staffCode,
        u.collectorCode,
        u.department,
      ]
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
      [s.name, s.staffId, s.email, s.phone, s.department]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(normalizedQuery))
    );
  }, [staff, normalizedQuery]);

  const filteredCollectors = useMemo(() => {
    if (!normalizedQuery) return collectors;
    return collectors.filter((c) =>
      [c.name, c.collectorId, c.email, c.phone, c.zone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(normalizedQuery))
    );
  }, [collectors, normalizedQuery]);

  const blockedCount = users.filter((u) => isAccountBlocked(u.status)).length;

  return (
    <div className="space-y-8">
      {/* Summary KPI cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Card className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
            Pending Approvals
          </p>
          <p className="mt-2 font-heading text-3xl font-bold text-[#F59E0B]">
            {pendingUsers.length}
          </p>
        </Card>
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
            Staff &amp; Collectors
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
        {/* Left column: Create Staff / Collector directly as Approved */}
        <Card className="lg:col-span-5 p-6">
          <CardHeader className="p-0 pb-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
              <UserPlus className="h-4 w-4" />
              <span>Direct Operational Account</span>
            </div>
            <CardTitle className="mt-1 text-xl">
              Create Staff / Collector
            </CardTitle>
            <p className="text-sm text-[var(--mealo-muted)]">
              Directly creates an approved account with an official STF-001 or
              ECO-001 ID and temporary password while keeping your Admin session
              signed in.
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
                    Eco Collector (ECO)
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
                  {role === 'staff'
                    ? 'Kitchen Counter / Section'
                    : 'Collection Zone'}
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

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prov-email">Email (Optional)</Label>
                  <Input
                    id="prov-email"
                    type="email"
                    placeholder="Auto from ID if blank"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  {formErrors.email && (
                    <p className="text-xs font-medium text-[#EF4444]">
                      {formErrors.email}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prov-phone">Phone (Optional)</Label>
                  <Input
                    id="prov-phone"
                    type="tel"
                    placeholder="9876543210"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                  {formErrors.phone && (
                    <p className="text-xs font-medium text-[#EF4444]">
                      {formErrors.phone}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="prov-temp-pw">
                    Temporary Password (Optional)
                  </Label>
                  <button
                    type="button"
                    onClick={() => setTempPassword(generateTemporaryPassword(12))}
                    className="text-xs font-semibold text-[#2F9E44] hover:underline"
                  >
                    Generate Secure
                  </button>
                </div>
                <Input
                  id="prov-temp-pw"
                  type="text"
                  placeholder="Min 8 chars (leave blank to auto-generate)"
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                />
                {formErrors.tempPassword && (
                  <p className="text-xs font-medium text-[#EF4444]">
                    {formErrors.tempPassword}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                size="lg"
                disabled={creating}
                className="w-full"
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Creating Approved Account...</span>
                  </>
                ) : (
                  <span>
                    Create Approved{' '}
                    {role === 'staff' ? 'Staff' : 'Collector'} Account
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
                  Share these securely with{' '}
                  <strong>{createdCreds.name}</strong>. Their account is already{' '}
                  <strong>approved</strong> and will prompt for a personal
                  password on first sign-in.
                </p>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 py-2">
                    <div>
                      <span className="text-[var(--mealo-muted)]">
                        Assigned ID:{' '}
                      </span>
                      <strong className="font-mono">
                        {createdCreds.generatedId}
                      </strong>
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

                  <div className="flex items-center justify-between rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 py-2">
                    <div className="truncate pr-2">
                      <span className="text-[var(--mealo-muted)]">
                        Login Email:{' '}
                      </span>
                      <strong className="font-mono">
                        {createdCreds.loginEmail}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy('Login Email', createdCreds.loginEmail)
                      }
                      aria-label="Copy Login Email"
                      className="shrink-0 p-1 text-[#2F9E44]"
                    >
                      {copiedField === 'Login Email' ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 py-2">
                    <div>
                      <span className="text-[var(--mealo-muted)]">
                        Temp Password:{' '}
                      </span>
                      <strong className="font-mono">
                        {createdCreds.tempPassword}
                      </strong>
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

        {/* Right column: Pending Approvals, Users, Students, Staff, Collectors & Audit Log */}
        <Card className="lg:col-span-7 p-6">
          <CardHeader className="p-0 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-xl">
                  {activeTab === 'pending'
                    ? 'Pending Staff & Collector Approvals'
                    : 'Campus Accounts & Access Control'}
                </CardTitle>
                <p className="text-sm text-[var(--mealo-muted)]">
                  {activeTab === 'pending'
                    ? 'Review pending signups, issue sequential STF/ECO IDs, or reject with a reason.'
                    : 'Approve pending signups, inspect directory records, and block or unblock access.'}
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
                  {
                    id: 'pending',
                    label: `Pending Approvals (${pendingUsers.length})`,
                  },
                  { id: 'users', label: `All Users (${users.length})` },
                  { id: 'students', label: `Students (${students.length})` },
                  { id: 'staff', label: `Staff (${staff.length})` },
                  {
                    id: 'collectors',
                    label: `Collectors (${collectors.length})`,
                  },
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
                      : tab.id === 'pending' && pendingUsers.length > 0
                        ? 'border-[#F59E0B]/50 bg-[#F59E0B]/10 text-[#B45309] dark:text-[#FCD34D] hover:bg-[#F59E0B]/20'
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
                  placeholder="Search by name, email, phone, ID, or department..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>
            )}
          </CardHeader>

          <CardContent className="p-0">
            {directoryError && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-2xl border border-[#EF4444]/35 bg-[#EF4444]/10 p-4 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{directoryError}</span>
              </div>
            )}
            {loading ? (
              <div className="space-y-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : activeTab === 'pending' ? (
              <div className="max-h-[540px] space-y-3 overflow-y-auto pr-1">
                {filteredPending.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--mealo-border)] p-8 text-center">
                    <Clock3 className="mx-auto h-7 w-7 text-[#2F9E44]" />
                    <p className="mt-2 font-semibold">No pending approvals</p>
                    <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                      New Staff and Eco Collector registrations appear here for review.
                    </p>
                  </div>
                ) : (
                  filteredPending.map((u) => {
                    const reqRole =
                      u.requestedRole === 'collector' || u.role === 'collector'
                        ? 'Eco Collector'
                        : 'Kitchen Staff';
                    const isRejectingThis = rejectTargetUid === u.uid;
                    const busyThis =
                      approvingUid === u.uid || rejectingUid === u.uid;
                    return (
                      <div
                        key={u.uid}
                        className="space-y-3 rounded-2xl border border-[#F59E0B]/35 bg-[var(--mealo-cream)] p-4"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold">{u.displayName}</p>
                              <Badge variant="warning">Pending</Badge>
                              <Badge variant="neutral">{reqRole}</Badge>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--mealo-muted)]">
                              <span className="inline-flex items-center gap-1">
                                <Mail className="h-3.5 w-3.5" />
                                <span>{u.email || 'Email not provided'}</span>
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Phone className="h-3.5 w-3.5" />
                                <span>{u.phone || 'Phone not provided'}</span>
                              </span>
                            </div>
                            <p className="text-xs text-[var(--mealo-muted)]">
                              {u.department || 'Campus Operations'}
                              {u.shift ? ` · Shift ${u.shift}` : ''}
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              disabled={busyThis}
                              onClick={() => void handleApprovePending(u)}
                            >
                              {approvingUid === u.uid ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4" />
                              )}
                              <span>Approve</span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              disabled={busyThis}
                              onClick={() => {
                                setRejectTargetUid(
                                  isRejectingThis ? null : u.uid
                                );
                                setRejectReason('');
                              }}
                            >
                              <XCircle className="h-4 w-4" />
                              <span>Reject</span>
                            </Button>
                          </div>
                        </div>

                        {isRejectingThis && (
                          <div className="rounded-xl border border-[#EF4444]/30 bg-[var(--mealo-surface)] p-3 space-y-2">
                            <Label htmlFor={`reject-reason-${u.uid}`}>
                              Rejection Reason (sent to applicant)
                            </Label>
                            <Input
                              id={`reject-reason-${u.uid}`}
                              placeholder="e.g. Shift capacity is currently full or unverified college ID."
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                            />
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setRejectTargetUid(null);
                                  setRejectReason('');
                                }}
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="destructive"
                                disabled={rejectingUid === u.uid}
                                onClick={() => void handleRejectPending(u)}
                              >
                                {rejectingUid === u.uid ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : null}
                                <span>Confirm Rejection</span>
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : activeTab === 'users' ? (
              <div className="max-h-[540px] space-y-3 overflow-y-auto pr-1">
                {filteredUsers.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                    No matching user records found.
                  </p>
                ) : (
                  filteredUsers.map((u) => {
                    const isSelf = u.uid === actorUid;
                    const isUserBlocked = isAccountBlocked(u.status);
                    const isPending = isAccountPending(u.status);
                    const code =
                      u.staffCode ||
                      u.collectorCode ||
                      u.collegeId ||
                      u.department;
                    return (
                      <div
                        key={u.uid}
                        className="flex flex-col gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate font-semibold">
                              {u.displayName}
                            </p>
                            <Badge variant={getStatusBadgeVariant(u.status)}>
                              {formatAccountStatusLabel(u.status)}
                            </Badge>
                          </div>
                          <p className="text-xs text-[var(--mealo-muted)]">
                            Role:{' '}
                            <span className="font-semibold uppercase">
                              {u.role}
                            </span>
                            {code ? ` · ${code}` : ''}
                            {u.email ? ` · ${u.email}` : ''}
                            {u.phone ? ` · ${u.phone}` : ''}
                            {u.shift ? ` · Shift ${u.shift}` : ''}
                          </p>
                          {isAccountRejected(u.status) && u.rejectionReason && (
                            <p className="text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
                              Rejection reason: {u.rejectionReason}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {isSelf ? (
                            <span className="text-xs font-medium text-[var(--mealo-muted)]">
                              Current Admin
                            </span>
                          ) : isPending ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setActiveTab('pending')}
                            >
                              Review Pending
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant={isUserBlocked ? 'default' : 'destructive'}
                              size="sm"
                              disabled={togglingUid === u.uid}
                              onClick={() => void handleToggleBlock(u)}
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
              <div className="max-h-[540px] space-y-3 overflow-y-auto pr-1">
                {filteredStudents.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                    No student registrations yet.
                  </p>
                ) : (
                  filteredStudents.map((s) => {
                    const userRec = userByUid.get(s.uid);
                    const blocked = isAccountBlocked(s.status);
                    return (
                      <div
                        key={s.uid}
                        className="flex flex-col gap-2 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-semibold">{s.name}</p>
                            <Badge variant={getStatusBadgeVariant(s.status)}>
                              {formatAccountStatusLabel(s.status)}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                            ID:{' '}
                            <span className="font-mono">{s.collegeId}</span> ·
                            Shift {s.shift} · {s.email} · {s.phone}
                          </p>
                        </div>
                        {userRec && (
                          <Button
                            type="button"
                            variant={blocked ? 'default' : 'destructive'}
                            size="sm"
                            disabled={togglingUid === s.uid}
                            onClick={() => void handleToggleBlock(userRec)}
                          >
                            {togglingUid === s.uid ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : blocked ? (
                              <span>Unblock</span>
                            ) : (
                              <span>Block</span>
                            )}
                          </Button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : activeTab === 'staff' ? (
              <div className="max-h-[540px] space-y-3 overflow-y-auto pr-1">
                {filteredStaff.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                    No approved staff accounts yet.
                  </p>
                ) : (
                  filteredStaff.map((s) => {
                    const userRec = userByUid.get(s.uid);
                    const blocked = isAccountBlocked(s.status);
                    return (
                      <div
                        key={s.uid}
                        className="flex flex-col gap-2 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-semibold">
                              {s.name}{' '}
                              <span className="font-mono text-xs text-[#2F9E44]">
                                ({s.staffId})
                              </span>
                            </p>
                            <Badge variant={getStatusBadgeVariant(s.status)}>
                              {formatAccountStatusLabel(s.status)}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                            {s.department} · Shift {s.shift} · {s.email}
                            {s.phone ? ` · ${s.phone}` : ''}
                          </p>
                        </div>
                        {userRec && (
                          <Button
                            type="button"
                            variant={blocked ? 'default' : 'destructive'}
                            size="sm"
                            disabled={togglingUid === s.uid}
                            onClick={() => void handleToggleBlock(userRec)}
                          >
                            {togglingUid === s.uid ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : blocked ? (
                              <span>Unblock</span>
                            ) : (
                              <span>Block</span>
                            )}
                          </Button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : activeTab === 'collectors' ? (
              <div className="max-h-[540px] space-y-3 overflow-y-auto pr-1">
                {filteredCollectors.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                    No approved collector accounts yet.
                  </p>
                ) : (
                  filteredCollectors.map((c) => {
                    const userRec = userByUid.get(c.uid);
                    const blocked = isAccountBlocked(c.status);
                    return (
                      <div
                        key={c.uid}
                        className="flex flex-col gap-2 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-semibold">
                              {c.name}{' '}
                              <span className="font-mono text-xs text-[#2F9E44]">
                                ({c.collectorId})
                              </span>
                            </p>
                            <Badge variant={getStatusBadgeVariant(c.status)}>
                              {formatAccountStatusLabel(c.status)}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                            {c.zone} · Shift {c.shift} · {c.email}
                            {c.phone ? ` · ${c.phone}` : ''}
                          </p>
                        </div>
                        {userRec && (
                          <Button
                            type="button"
                            variant={blocked ? 'default' : 'destructive'}
                            size="sm"
                            disabled={togglingUid === c.uid}
                            onClick={() => void handleToggleBlock(userRec)}
                          >
                            {togglingUid === c.uid ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : blocked ? (
                              <span>Unblock</span>
                            ) : (
                              <span>Block</span>
                            )}
                          </Button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="max-h-[540px] space-y-2.5 overflow-y-auto pr-1">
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
