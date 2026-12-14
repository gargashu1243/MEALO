'use client';

import React, { useMemo, useState } from 'react';
import { FileCheck2, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import type { AuditLogDoc } from '@/types/firestore';

type RoleFilter = 'ALL' | 'admin' | 'staff' | 'collector' | 'student' | 'system';
type CategoryFilter =
  | 'ALL'
  | 'ORDERS'
  | 'MENU_SLOTS'
  | 'FINANCE'
  | 'WASTE'
  | 'ADMIN_RULES';

function formatLogTs(ts?: { toDate: () => Date }): string {
  if (!ts?.toDate) return '—';
  return ts.toDate().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function matchesCategory(action: string, cat: CategoryFilter): boolean {
  if (cat === 'ALL') return true;
  if (cat === 'ORDERS') {
    return action.startsWith('ORDER_') || action.includes('UNDO') || action.includes('EMERGENCY');
  }
  if (cat === 'MENU_SLOTS') {
    return action.startsWith('MENU_') || action.startsWith('SLOT_') || action === 'WALKIN_RECORDED';
  }
  if (cat === 'FINANCE') {
    return action.includes('REFUND') || action.includes('CANCELLATION');
  }
  if (cat === 'WASTE') {
    return action.includes('WASTE') || action.includes('WEIGHT');
  }
  return (
    action.includes('USER') ||
    action.includes('SETTINGS') ||
    action.includes('ANNOUNCEMENT') ||
    action.includes('TEMPLATE')
  );
}

export function AdminAuditLogPanel({
  logs,
  loading,
}: {
  logs: AuditLogDoc[];
  loading: boolean;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (roleFilter !== 'ALL' && log.actorRole !== roleFilter) return false;
      if (!matchesCategory(log.action, categoryFilter)) return false;
      if (!q) return true;
      return (
        log.summary.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        (log.actorName ?? log.actorId).toLowerCase().includes(q) ||
        log.targetCollection.toLowerCase().includes(q) ||
        log.targetId.toLowerCase().includes(q)
      );
    });
  }, [logs, roleFilter, categoryFilter, searchQuery]);

  if (loading) {
    return <Skeleton className="h-96 w-full rounded-2xl" />;
  }

  return (
    <Card className="p-6 space-y-5">
      <CardHeader className="p-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <FileCheck2 className="h-5 w-5 text-[#2F9E44]" />
              <span>Immutable Audit Log Viewer</span>
            </CardTitle>
            <p className="mt-1 text-xs text-[var(--mealo-muted)]">
              Tamper-proof ledger of staff overrides, queue status toggles, refunds, menu edits, waste weight flags, and rule changes ({filtered.length} shown).
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mealo-muted)]" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search action, actor, summary..."
              className="pl-9"
            />
          </div>
        </div>
      </CardHeader>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(['ALL', 'admin', 'staff', 'collector', 'student'] as RoleFilter[]).map(
            (r) => (
              <Button
                key={r}
                type="button"
                size="sm"
                variant={roleFilter === r ? 'default' : 'outline'}
                onClick={() => setRoleFilter(r)}
              >
                {r === 'ALL' ? 'All Actors' : r.toUpperCase()}
              </Button>
            )
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['ALL', 'All Categories'],
              ['ORDERS', 'Orders'],
              ['MENU_SLOTS', 'Menu & Queue'],
              ['FINANCE', 'Finance'],
              ['WASTE', 'Waste & Eco'],
              ['ADMIN_RULES', 'Admin & Rules'],
            ] as Array<[CategoryFilter, string]>
          ).map(([cat, label]) => (
            <Button
              key={cat}
              type="button"
              size="sm"
              variant={categoryFilter === cat ? 'accent' : 'outline'}
              onClick={() => setCategoryFilter(cat)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <CardContent className="p-0">
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--mealo-border)] py-12 text-center text-sm text-[var(--mealo-muted)]">
            No audit records match your current filters.
          </div>
        ) : (
          <div className="divide-y divide-[var(--mealo-border)] rounded-2xl border border-[var(--mealo-border)]">
            {filtered.map((log) => (
              <div
                key={log.id}
                className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="neutral">{log.actorRole.toUpperCase()}</Badge>
                    <span className="font-mono text-xs font-semibold text-[#2F9E44]">
                      {log.action}
                    </span>
                    <span className="text-xs text-[var(--mealo-muted)]">
                      by {log.actorName || log.actorId} · {log.targetCollection}/
                      {log.targetId}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-[var(--mealo-charcoal)]">
                    {log.summary}
                  </p>
                  {(log.beforeStatus || log.oldValue) && (
                    <p className="text-xs text-[var(--mealo-muted)]">
                      {log.beforeStatus && log.afterStatus
                        ? `Transition: ${log.beforeStatus} → ${log.afterStatus}`
                        : `Change: ${log.oldValue ?? '—'} → ${log.newValue ?? '—'}`}
                    </p>
                  )}
                </div>

                <span className="shrink-0 text-xs text-[var(--mealo-muted)] tabular-nums">
                  {formatLogTs(log.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
