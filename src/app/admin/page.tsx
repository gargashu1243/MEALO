'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bell,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Leaf,
  Loader2,
  LogOut,
  Megaphone,
  Monitor,
  Receipt,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  Utensils,
} from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { toast } from 'sonner';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { AdminAnnouncementsPanel } from '@/components/admin/AdminAnnouncementsPanel';
import { AdminAuditLogPanel } from '@/components/admin/AdminAuditLogPanel';
import { AdminFinanceAndCancellationsPanel } from '@/components/admin/AdminFinanceAndCancellationsPanel';
import { AdminLiveOrdersPanel } from '@/components/admin/AdminLiveOrdersPanel';
import { AdminNotificationsPanel } from '@/components/admin/AdminNotificationsPanel';
import { AdminRulesSettingsPanel } from '@/components/admin/AdminRulesSettingsPanel';
import { AdminUsersPanel } from '@/components/admin/AdminUsersPanel';
import { AdminWasteMatchPanel } from '@/components/admin/AdminWasteMatchPanel';
import { SustainabilityDashboard } from '@/components/sustainability/SustainabilityDashboard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  formatAccountStatusLabel,
  getRoleHomePath,
  isAccountApproved,
} from '@/lib/domain/auth';
import {
  exportAdminExcelReport,
  exportAdminPdfReport,
} from '@/lib/export/adminReports';
import {
  fetchAuditLogsAdmin,
  subscribeAllOrdersAdmin,
} from '@/lib/firebase/adminOpsService';
import { db } from '@/lib/firebase/client';
import {
  clearDemoData,
  seedDemoEnvironment,
} from '@/lib/firebase/demoSeedService';
import { subscribeCanteenSettings } from '@/lib/firebase/slotService';
import {
  fetchAllPayments,
  fetchAllRefunds,
} from '@/lib/firebase/walletService';
import {
  fetchAllWasteLogs,
  fetchWastePickupRequests,
} from '@/lib/firebase/wasteService';
import type {
  AuditLogDoc,
  CanteenSettingsDoc,
  OrderDoc,
  PaymentDoc,
  RefundDoc,
  WasteLogDoc,
  WastePickupRequestDoc,
} from '@/types/firestore';

type AdminSection =
  | 'orders'
  | 'approvals'
  | 'users'
  | 'rules'
  | 'finance'
  | 'waste'
  | 'announcements'
  | 'notifications'
  | 'audit';

const ADMIN_TABS: Array<{
  id: AdminSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'orders', label: 'Live Orders & Overrides', icon: Sparkles },
  { id: 'approvals', label: 'Pending Approvals', icon: UserCheck },
  { id: 'users', label: 'Users & Staff IDs', icon: Users },
  { id: 'rules', label: 'Rules Settings', icon: Sliders },
  { id: 'finance', label: 'Payments & Daily Collection', icon: Receipt },
  { id: 'waste', label: 'Waste Match & Eco', icon: Leaf },
  { id: 'announcements', label: 'Announcements', icon: Megaphone },
  { id: 'notifications', label: 'Notifications & Report', icon: Bell },
  { id: 'audit', label: 'Audit Log Viewer', icon: FileText },
];

export default function AdminPortalPage() {
  const router = useRouter();
  const { user, profile, authReady, logout } = useFirebase();
  const [section, setSection] = useState<AdminSection>('orders');
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);

  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [settings, setSettings] = useState<CanteenSettingsDoc | null>(null);
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [refunds, setRefunds] = useState<RefundDoc[]>([]);
  const [wasteLogs, setWasteLogs] = useState<WasteLogDoc[]>([]);
  const [pickupRequests, setPickupRequests] = useState<WastePickupRequestDoc[]>(
    []
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogDoc[]>([]);
  const [auditLoading, setAuditLoading] = useState(true);
  const [demoBusy, setDemoBusy] = useState<'seed' | 'clear' | null>(null);

  const adminUid = profile?.uid;
  const adminRole = profile?.role;
  const adminStatus = profile?.status;
  const authUid = user?.uid;

  useEffect(() => {
    if (!authReady) return;
    if (!authUid || !adminUid || !adminRole) {
      router.replace('/login?redirect=/admin');
    } else if (adminRole !== 'admin' || !isAccountApproved(adminStatus)) {
      router.replace(`${getRoleHomePath(adminRole)}?denied=1`);
    }
  }, [authReady, authUid, adminUid, adminRole, adminStatus, router]);

  const loadSecondaryAdminData = useCallback(async () => {
    if (!adminUid || adminRole !== 'admin' || !isAccountApproved(adminStatus)) {
      return;
    }

    const [
      usersRes,
      paymentsRes,
      refundsRes,
      wasteRes,
      pickupsRes,
      auditRes,
    ] = await Promise.allSettled([
      getDocs(query(collection(db, 'users'), limit(150))),
      fetchAllPayments(120),
      fetchAllRefunds(120),
      fetchAllWasteLogs(150),
      fetchWastePickupRequests(60),
      fetchAuditLogsAdmin(200),
    ]);

    if (usersRes.status === 'fulfilled') {
      const count = usersRes.value.docs.filter((d) => {
        const data = d.data();
        const st = String(data?.status ?? '').toLowerCase();
        const role = data?.role;
        const req = data?.requestedRole;
        return (
          st === 'pending' &&
          (role === 'staff' ||
            role === 'collector' ||
            req === 'staff' ||
            req === 'collector')
        );
      }).length;
      setPendingApprovalsCount(count);
    } else {
      setPendingApprovalsCount(0);
    }

    if (paymentsRes.status === 'fulfilled') setPayments(paymentsRes.value);
    if (refundsRes.status === 'fulfilled') setRefunds(refundsRes.value);
    if (wasteRes.status === 'fulfilled') setWasteLogs(wasteRes.value);
    if (pickupsRes.status === 'fulfilled') setPickupRequests(pickupsRes.value);
    if (auditRes.status === 'fulfilled') setAuditLogs(auditRes.value);
    setAuditLoading(false);
  }, [adminUid, adminRole, adminStatus]);

  useEffect(() => {
    if (!adminUid || adminRole !== 'admin' || !isAccountApproved(adminStatus)) {
      return;
    }

    void loadSecondaryAdminData();

    const unsubOrders = subscribeAllOrdersAdmin(
      (rows) => {
        setOrders(rows);
        setOrdersLoading(false);
      },
      () => setOrdersLoading(false)
    );
    const unsubSettings = subscribeCanteenSettings(setSettings, () => {});

    return () => {
      unsubOrders();
      unsubSettings();
    };
  }, [adminUid, adminRole, adminStatus, loadSecondaryAdminData]);

  const buildRulesSummary = () => {
    if (!settings) return 'Default Mealo canteen rules active';
    return `Manual Limit ${settings.manualActiveLimit ?? settings.defaultSlotCapacity ?? 30} | Refund ${settings.refundPercent ?? 100}% | Cutoff ${settings.defaultCancelCutoffMinutes ?? 20}m | Batch ${settings.defaultBatchTimeMinutes ?? 5}m`;
  };

  const handleExportPdf = () => {
    try {
      exportAdminPdfReport({
        orders,
        payments,
        refunds,
        wasteLogs,
        pickupRequests,
        auditLogs,
        rulesSummary: buildRulesSummary(),
      });
      toast.success('PDF report downloaded');
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to generate PDF report'
      );
    }
  };

  const handleExportExcel = () => {
    try {
      exportAdminExcelReport({
        orders,
        payments,
        refunds,
        wasteLogs,
        pickupRequests,
        auditLogs,
        rulesSummary: buildRulesSummary(),
      });
      toast.success('Excel workbook (.xls) downloaded');
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to generate Excel report'
      );
    }
  };

  const handleSeedDemo = async () => {
    if (!profile) return;
    setDemoBusy('seed');
    try {
      const summary = await seedDemoEnvironment(
        profile.uid,
        profile.displayName
      );
      await loadSecondaryAdminData();
      toast.success('Faculty demo dataset seeded', {
        description: `${summary.seededOrders} today orders, ${summary.seededWasteLogs} waste logs (18 kg food + 320 L water), ${summary.seededPickups} pickups, ${summary.seededRatings} ratings & ${summary.seededNotifications} notifications.`,
      });
    } catch (err) {
      toast.error('Failed to seed demo data', {
        description:
          err instanceof Error ? err.message : 'Unable to seed demo records.',
      });
    } finally {
      setDemoBusy(null);
    }
  };

  const handleClearDemo = async () => {
    setDemoBusy('clear');
    try {
      const res = await clearDemoData();
      await loadSecondaryAdminData();
      toast.success(`Cleared ${res.deletedDocs} demo record(s)`, {
        description:
          'Deleted only isDemo: true records. Menu items, users, and canteen settings were preserved.',
      });
    } catch (err) {
      toast.error('Failed to clear demo data', {
        description:
          err instanceof Error ? err.message : 'Unable to clear demo records.',
      });
    } finally {
      setDemoBusy(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8"
      >
        {!authReady ||
        !profile ||
        profile.role !== 'admin' ||
        !isAccountApproved(profile.status) ? (
          <div className="space-y-6">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Skeleton className="h-24 rounded-2xl" />
              <Skeleton className="h-24 rounded-2xl" />
              <Skeleton className="h-24 rounded-2xl" />
              <Skeleton className="h-24 rounded-2xl" />
            </div>
            <Skeleton className="h-96 w-full rounded-2xl" />
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col gap-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-5 sm:p-6 mealo-card-shadow xl:flex-row xl:items-center xl:justify-between">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                  <Shield className="h-4 w-4" />
                  <span>Admin Console</span>
                  <Badge variant="success">
                    {formatAccountStatusLabel(profile.status)}
                  </Badge>
                </div>
                <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
                  Welcome, {profile.displayName}
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-[var(--mealo-muted)]">
                  {user?.email} · Manage staff approvals, menu, live orders, and reports.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={demoBusy !== null}
                  onClick={() => void handleSeedDemo()}
                >
                  {demoBusy === 'seed' ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#2F9E44]" />
                  ) : (
                    <Database className="h-4 w-4 text-[#2F9E44]" />
                  )}
                  <span>Seed Demo</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={demoBusy !== null}
                  onClick={() => void handleClearDemo()}
                  className="border-[#EF4444]/40 text-[#B91C1C] hover:bg-[#EF4444]/10 dark:text-[#FCA5A5]"
                >
                  {demoBusy === 'clear' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  <span>Clear Demo</span>
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleExportPdf}>
                  <Download className="h-4 w-4 text-[#2F9E44]" />
                  <span>Export PDF</span>
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleExportExcel}>
                  <FileSpreadsheet className="h-4 w-4 text-[#2F9E44]" />
                  <span>Export Excel</span>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link href="/display">
                    <Monitor className="h-4 w-4" />
                    <span>Display Board</span>
                  </Link>
                </Button>
                <Button asChild variant="accent" size="sm">
                  <Link href="/admin/menu">
                    <Utensils className="h-4 w-4" />
                    <span>Manage Menu</span>
                  </Link>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="col-span-2 sm:col-span-1"
                  onClick={async () => {
                    await logout();
                    router.push('/login');
                  }}
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </Button>
              </div>
            </div>

            {settings?.emergencyOrdersPaused && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#EF4444]/45 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#991B1B] dark:text-[#FCA5A5]"
              >
                <span className="font-semibold">
                  Emergency Ordering Pause is ACTIVE — New student checkouts are
                  currently paused.
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSection('rules')}
                >
                  Open Rules Settings
                </Button>
              </div>
            )}

            <nav
              aria-label="Admin sections"
              className="flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap"
            >
              {ADMIN_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = section === tab.id;
                const showPendingCount =
                  tab.id === 'approvals' && pendingApprovalsCount > 0;
                return (
                  <Button
                    key={tab.id}
                    type="button"
                    size="sm"
                    variant={active ? 'default' : 'outline'}
                    onClick={() => setSection(tab.id)}
                    className="shrink-0"
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                    {showPendingCount && (
                      <span className="ml-1 inline-flex min-w-[20px] items-center justify-center rounded-full bg-[#F59E0B] px-1.5 py-0.5 text-[11px] font-bold text-[#1F2937]">
                        {pendingApprovalsCount}
                      </span>
                    )}
                  </Button>
                );
              })}
            </nav>

            {section === 'orders' ? (
              <AdminLiveOrdersPanel
                orders={orders}
                loading={ordersLoading}
                settings={settings}
                adminUid={profile.uid}
                adminName={profile.displayName}
              />
            ) : section === 'approvals' || section === 'users' ? (
              <AdminUsersPanel
                actorUid={profile.uid}
                initialTab={section === 'approvals' ? 'pending' : 'users'}
                onPendingCountChange={setPendingApprovalsCount}
              />
            ) : section === 'rules' ? (
              <AdminRulesSettingsPanel
                adminUid={profile.uid}
                adminName={profile.displayName}
              />
            ) : section === 'finance' ? (
              <AdminFinanceAndCancellationsPanel
                adminUid={profile.uid}
                adminName={profile.displayName}
              />
            ) : section === 'waste' ? (
              <div className="space-y-8">
                <AdminWasteMatchPanel />
                <SustainabilityDashboard role="admin" />
              </div>
            ) : section === 'announcements' ? (
              <AdminAnnouncementsPanel
                adminUid={profile.uid}
                adminName={profile.displayName}
              />
            ) : section === 'notifications' ? (
              <AdminNotificationsPanel
                adminUid={profile.uid}
                adminName={profile.displayName}
              />
            ) : (
              <AdminAuditLogPanel logs={auditLogs} loading={auditLoading} />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
