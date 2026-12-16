'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertTriangle,
  BarChart3,
  KeyRound,
  LayoutGrid,
  Loader2,
  LogOut,
  Monitor,
  PackageCheck,
  QrCode,
  Recycle,
  Sliders,
  Utensils,
} from 'lucide-react';
import { toast } from 'sonner';
import { StaffMenuBoard } from '@/components/menu/StaffMenuBoard';
import { StaffKanbanBoard } from '@/components/staff/StaffKanbanBoard';
import { StaffQrAndWalkInPanel } from '@/components/staff/StaffQrAndWalkInPanel';
import { StaffQueueControls } from '@/components/staff/StaffQueueControls';
import { StaffWastePanel } from '@/components/staff/StaffWastePanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { formatAccountStatusLabel } from '@/lib/domain/auth';
import { getLocalDateKey, type CampusShiftNum } from '@/lib/domain/slots';
import { completeTemporaryPasswordChange } from '@/lib/firebase/authService';
import {
  subscribeKitchenOrders,
  type StaffActor,
} from '@/lib/firebase/kitchenService';
import { subscribeMenuItems } from '@/lib/firebase/menuService';
import { subscribeQueueState } from '@/lib/firebase/orderService';
import {
  DEFAULT_MANUAL_ACTIVE_LIMIT,
  resolveEffectiveQueueState,
} from '@/lib/firebase/queueHelpers';
import { subscribeCanteenSettings } from '@/lib/firebase/slotService';
import type {
  CanteenSettingsDoc,
  MenuItemDoc,
  OrderDoc,
  QueueStateDoc,
  StaffDoc,
  UserDoc,
} from '@/types/firestore';

type StaffTab = 'kanban' | 'qr_walkin' | 'queue' | 'menu' | 'waste';

export function StaffDashboard({
  firebaseUser,
  profile,
  staffDoc,
  onLogout,
  onRefreshProfile,
  onStaffPasswordUpdated,
}: {
  firebaseUser: FirebaseUser;
  profile: UserDoc;
  staffDoc: StaffDoc | null;
  onLogout: () => Promise<void>;
  onRefreshProfile: () => Promise<unknown>;
  onStaffPasswordUpdated: () => void;
}) {
  const [activeTab, setActiveTab] = useState<StaffTab>('kanban');
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [menuItems, setMenuItems] = useState<MenuItemDoc[]>([]);
  const [queueState, setQueueState] = useState<QueueStateDoc | null>(null);
  const [settings, setSettings] = useState<CanteenSettingsDoc | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  const shift: CampusShiftNum =
    (staffDoc?.shift ?? profile.shift ?? 1) === 2 ? 2 : 1;

  const actor: StaffActor = useMemo(
    () => ({
      uid: profile.uid,
      name: staffDoc?.name ?? profile.displayName,
      role: 'staff',
    }),
    [profile.uid, profile.displayName, staffDoc?.name]
  );

  useEffect(() => {
    const unsubOrders = subscribeKitchenOrders(
      (docs) => {
        setOrders(docs);
        setOrdersLoading(false);
      },
      (err) => {
        toast.error('Failed to subscribe to kitchen orders', {
          description: err.message,
        });
        setOrdersLoading(false);
      }
    );

    const unsubMenu = subscribeMenuItems(setMenuItems, (err) => {
      toast.error('Failed to load menu catalog', {
        description: err.message,
      });
    });

    const unsubQueue = subscribeQueueState(setQueueState, () => {});
    const unsubSettings = subscribeCanteenSettings(setSettings, () => {});

    return () => {
      unsubOrders();
      unsubMenu();
      unsubQueue();
      unsubSettings();
    };
  }, []);

  const counters = useMemo(() => {
    const todayKey = getLocalDateKey();
    let newCount = 0;
    let preparingCount = 0;
    let readyCount = 0;
    let handedOverToday = 0;

    for (const o of orders) {
      if (o.status === 'PLACED' || o.status === 'ACCEPTED') {
        newCount += 1;
      } else if (o.status === 'PREPARING') {
        preparingCount += 1;
      } else if (o.status === 'READY') {
        readyCount += 1;
      } else if (o.status === 'PICKED_UP') {
        const ms = o.pickedUpAt?.toMillis?.() ?? o.createdAt?.toMillis?.();
        if (!ms || getLocalDateKey(new Date(ms)) === todayKey) {
          handedOverToday += 1;
        }
      }
    }

    return {
      newCount,
      preparingCount,
      readyCount,
      handedOverToday,
      activeTotal: newCount + preparingCount + readyCount,
    };
  }, [orders]);

  const resolvedQueue = useMemo(
    () =>
      resolveEffectiveQueueState(
        queueState,
        settings?.manualActiveLimit ?? DEFAULT_MANUAL_ACTIVE_LIMIT
      ),
    [queueState, settings?.manualActiveLimit]
  );

  const isQueueBusy = resolvedQueue.queueStatus === 'BUSY';
  const isOverActiveLimit = counters.activeTotal >= resolvedQueue.manualActiveLimit;

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match.');
      return;
    }
    setUpdatingPw(true);
    try {
      await completeTemporaryPasswordChange(newPassword, 'staff');
      await onRefreshProfile();
      onStaffPasswordUpdated();
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Personal password saved.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to update password.';
      toast.error('Password update failed', { description: msg });
    } finally {
      setUpdatingPw(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Kitchen Header */}
      <Card className="p-4 sm:p-6 space-y-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#FF8A3D]">
              <Utensils className="h-4 w-4" />
              <span>Kitchen Staff Console</span>
              <Badge variant="success" className="px-2.5 py-0.5 text-xs">
                {formatAccountStatusLabel(profile.status)}
              </Badge>
            </div>
            <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
              {staffDoc?.name ?? profile.displayName}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[var(--mealo-muted)]">
              Staff ID:{' '}
              <strong className="font-mono text-[var(--mealo-charcoal)]">
                {staffDoc?.staffId ?? profile.staffCode ?? '—'}
              </strong>{' '}
              · {staffDoc?.department ?? profile.department ?? 'Kitchen'} · Shift{' '}
              {shift}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <Button asChild variant="outline" size="sm" className="min-h-[42px]">
              <Link href="/display" target="_blank">
                <Monitor className="h-4 w-4 text-[#2F9E44]" />
                <span>Counter Display</span>
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="min-h-[42px]">
              <Link href="/sustainability">
                <BarChart3 className="h-4 w-4 text-[#FF8A3D]" />
                <span>Eco Impact</span>
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="col-span-2 sm:col-span-1 min-h-[42px]"
              onClick={onLogout}
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </Button>
          </div>
        </div>

        {/* Live Kitchen Metrics Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3.5">
            <p className="text-xs font-semibold text-[#B45309] dark:text-[#FBBF24]">
              New Queue
            </p>
            <p className="mt-0.5 font-heading text-2xl font-bold tabular-nums">
              {counters.newCount}
            </p>
          </div>

          <div className="rounded-2xl border border-[#3B82F6]/30 bg-[#3B82F6]/10 p-3.5">
            <p className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA]">
              Preparing
            </p>
            <p className="mt-0.5 font-heading text-2xl font-bold tabular-nums">
              {counters.preparingCount}
            </p>
          </div>

          <div className="rounded-2xl border border-[#2F9E44]/30 bg-[#2F9E44]/10 p-3.5">
            <p className="text-xs font-semibold text-[#15803D] dark:text-[#4ADE80]">
              Ready for Pickup
            </p>
            <p className="mt-0.5 font-heading text-2xl font-bold tabular-nums">
              {counters.readyCount}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mealo-muted)]">
              <PackageCheck className="h-3.5 w-3.5 text-[#2F9E44]" />
              <span>Handed Over Today</span>
            </div>
            <p className="mt-0.5 font-heading text-2xl font-bold tabular-nums">
              {counters.handedOverToday}
            </p>
          </div>
        </div>
      </Card>

      {/* Temporary Password Alert Banner */}
      {(profile.mustChangePassword || staffDoc?.mustChangePassword) && (
        <Card className="border-[#FF8A3D]/40 p-6">
          <CardHeader className="p-0 pb-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#FF8A3D]">
              <KeyRound className="h-4 w-4" />
              <span>Temporary Password Active</span>
            </div>
            <CardTitle className="text-lg">
              Set your personal kitchen password
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <form
              onSubmit={handlePasswordUpdate}
              className="grid gap-4 sm:grid-cols-3 sm:items-end"
            >
              <div className="space-y-1.5">
                <Label htmlFor="staff-new-pw">New Password</Label>
                <Input
                  id="staff-new-pw"
                  type="password"
                  placeholder="Min 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="staff-confirm-pw">Confirm Password</Label>
                <Input
                  id="staff-confirm-pw"
                  type="password"
                  placeholder="Re-enter password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <Button type="submit" size="staff" disabled={updatingPw}>
                {updatingPw ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <span>Save Password</span>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Queue Busy / Active-Limit Visual Warning Banner */}
      {(isQueueBusy || isOverActiveLimit) && (
        <div
          role="alert"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
            isQueueBusy
              ? 'border-[#EF4444]/45 bg-[#EF4444]/10 text-[#991B1B] dark:text-[#FCA5A5]'
              : 'border-[#F59E0B]/50 bg-[#F59E0B]/10 text-[#B45309] dark:text-[#FBBF24]'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {isQueueBusy
                ? `Queue is currently set to Busy — new online orders are paused.${
                    resolvedQueue.busyReason ? ` (${resolvedQueue.busyReason})` : ''
                  }`
                : `Active orders (${counters.activeTotal}) reached the soft limit (${resolvedQueue.manualActiveLimit}). Switch to Busy manually if needed.`}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setActiveTab('queue')}
          >
            Queue Controls
          </Button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-2.5 mealo-card-shadow sm:flex sm:flex-wrap">
        <Button
          type="button"
          size="sm"
          variant={activeTab === 'kanban' ? 'default' : 'outline'}
          onClick={() => setActiveTab('kanban')}
          className="min-h-[44px] sm:flex-1 sm:min-w-[155px]"
        >
          <LayoutGrid className="h-4 w-4" />
          <span>Orders Board</span>
          {counters.activeTotal > 0 && (
            <Badge
              variant={activeTab === 'kanban' ? 'neutral' : 'warning'}
              className="ml-1 tabular-nums"
            >
              {counters.activeTotal}
            </Badge>
          )}
        </Button>

        <Button
          type="button"
          size="sm"
          variant={activeTab === 'qr_walkin' ? 'accent' : 'outline'}
          onClick={() => setActiveTab('qr_walkin')}
          className="min-h-[44px] sm:flex-1 sm:min-w-[155px]"
        >
          <QrCode className="h-4 w-4" />
          <span>QR &amp; Walk-In</span>
          {counters.readyCount > 0 && (
            <Badge variant="success" className="ml-1 tabular-nums">
              {counters.readyCount} Ready
            </Badge>
          )}
        </Button>

        <Button
          type="button"
          size="sm"
          variant={activeTab === 'queue' ? 'default' : 'outline'}
          onClick={() => setActiveTab('queue')}
          className="min-h-[44px] sm:flex-1 sm:min-w-[155px]"
        >
          <Sliders className="h-4 w-4" />
          <span>Queue Controls</span>
          <Badge
            variant={isQueueBusy ? 'danger' : isOverActiveLimit ? 'warning' : 'success'}
            className="ml-1 tabular-nums"
          >
            {isQueueBusy ? 'Busy' : `${counters.activeTotal}/${resolvedQueue.manualActiveLimit}`}
          </Badge>
        </Button>

        <Button
          type="button"
          size="sm"
          variant={activeTab === 'menu' ? 'default' : 'outline'}
          onClick={() => setActiveTab('menu')}
          className="min-h-[44px] sm:flex-1 sm:min-w-[130px]"
        >
          <Utensils className="h-4 w-4" />
          <span>Menu Items</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant={activeTab === 'waste' ? 'default' : 'outline'}
          onClick={() => setActiveTab('waste')}
          className="col-span-2 min-h-[44px] sm:col-span-1 sm:flex-1 sm:min-w-[140px]"
        >
          <Recycle className="h-4 w-4" />
          <span>Waste &amp; Pickup</span>
        </Button>
      </div>

      {/* Active Workspace Tab */}
      {activeTab === 'kanban' &&
        (ordersLoading ? (
          <div className="grid gap-4 lg:grid-cols-3">
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-80 w-full" />
          </div>
        ) : (
          <StaffKanbanBoard orders={orders} actor={actor} />
        ))}

      {activeTab === 'qr_walkin' && (
        <StaffQrAndWalkInPanel
          firebaseUser={firebaseUser}
          actor={actor}
          orders={orders}
          menuItems={menuItems}
          defaultShift={shift}
        />
      )}

      {activeTab === 'queue' && (
        <StaffQueueControls actor={actor} activeOrdersCount={counters.activeTotal} />
      )}

      {activeTab === 'menu' && <StaffMenuBoard actor={actor} />}

      {activeTab === 'waste' && (
        <StaffWastePanel actor={actor} defaultShift={shift} />
      )}
    </div>
  );
}
