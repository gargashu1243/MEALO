'use client';

import { jsPDF } from 'jspdf';
import type {
  AuditLogDoc,
  OrderDoc,
  PaymentDoc,
  RefundDoc,
  WasteLogDoc,
  WastePickupRequestDoc,
} from '@/types/firestore';

export interface DailyCollectionRow {
  date: string;
  paidCount: number;
  grossCollected: number;
  walletAmount: number;
  upiRazorpayAmount: number;
  cashAmount: number;
  pendingCounterAmount: number;
  failedCount: number;
  refundedAmount: number;
  netCollected: number;
}

export function buildDailyCollectionRows(
  payments: PaymentDoc[],
  refunds: RefundDoc[]
): DailyCollectionRow[] {
  const byDate = new Map<string, DailyCollectionRow>();

  const ensureRow = (dateKey: string): DailyCollectionRow => {
    const existing = byDate.get(dateKey);
    if (existing) return existing;
    const fresh: DailyCollectionRow = {
      date: dateKey,
      paidCount: 0,
      grossCollected: 0,
      walletAmount: 0,
      upiRazorpayAmount: 0,
      cashAmount: 0,
      pendingCounterAmount: 0,
      failedCount: 0,
      refundedAmount: 0,
      netCollected: 0,
    };
    byDate.set(dateKey, fresh);
    return fresh;
  };

  for (const p of payments) {
    const d = p.createdAt?.toDate ? p.createdAt.toDate() : new Date();
    const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const row = ensureRow(dateKey);

    if (p.status === 'FAILED') {
      row.failedCount += 1;
    } else if (p.status === 'PENDING_COUNTER') {
      row.pendingCounterAmount += p.amount;
    } else if (p.status === 'PAID' || p.status === 'REFUNDED') {
      row.paidCount += 1;
      row.grossCollected += p.amount;
      if (p.method === 'CAMPUS_WALLET') row.walletAmount += p.amount;
      else if (p.method === 'CASH') row.cashAmount += p.amount;
      else row.upiRazorpayAmount += p.amount;
    }
  }

  for (const r of refunds) {
    const d = r.createdAt?.toDate ? r.createdAt.toDate() : new Date();
    const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const row = ensureRow(dateKey);
    row.refundedAmount += r.amount;
  }

  return Array.from(byDate.values())
    .map((row) => ({
      ...row,
      grossCollected: Math.round(row.grossCollected * 100) / 100,
      walletAmount: Math.round(row.walletAmount * 100) / 100,
      upiRazorpayAmount: Math.round(row.upiRazorpayAmount * 100) / 100,
      cashAmount: Math.round(row.cashAmount * 100) / 100,
      pendingCounterAmount: Math.round(row.pendingCounterAmount * 100) / 100,
      refundedAmount: Math.round(row.refundedAmount * 100) / 100,
      netCollected:
        Math.round((row.grossCollected - row.refundedAmount) * 100) / 100,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSpreadsheetWorksheet(
  name: string,
  headers: string[],
  rows: Array<Array<string | number>>
): string {
  const safeName = name.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet';
  const headerXml = `<Row>${headers
    .map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
    .join('')}</Row>`;

  const bodyXml = rows
    .map(
      (row) =>
        `<Row>${row
          .map((cell) =>
            typeof cell === 'number' && Number.isFinite(cell)
              ? `<Cell><Data ss:Type="Number">${cell}</Data></Cell>`
              : `<Cell><Data ss:Type="String">${escapeXml(cell)}</Data></Cell>`
          )
          .join('')}</Row>`
    )
    .join('');

  return `<Worksheet ss:Name="${escapeXml(safeName)}"><Table>${headerXml}${bodyXml}</Table></Worksheet>`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface AdminReportPayload {
  orders: OrderDoc[];
  payments: PaymentDoc[];
  refunds: RefundDoc[];
  wasteLogs: WasteLogDoc[];
  pickupRequests: WastePickupRequestDoc[];
  auditLogs: AuditLogDoc[];
  rulesSummary?: string;
}

export function exportAdminExcelReport(data: AdminReportPayload): void {
  const dailyRows = buildDailyCollectionRows(data.payments, data.refunds);
  const todayStr = new Date().toISOString().slice(0, 10);

  const ordersSheet = buildSpreadsheetWorksheet(
    'Orders',
    [
      'Token',
      'Student',
      'Mode',
      'Needed By / ETA',
      'Channel',
      'Status',
      'Amount (INR)',
      'Payment Status',
      'Method',
      'Created',
    ],
    data.orders.map((o) => [
      o.tokenNumber,
      o.studentName,
      o.mode,
      o.neededByTime?.toDate
        ? o.neededByTime.toDate().toISOString()
        : o.slotStartTime?.toDate
          ? o.slotStartTime.toDate().toISOString()
          : o.etaMinMinutes
            ? `${o.etaMinMinutes}-${o.etaMaxMinutes ?? o.etaMinMinutes} min`
            : '',
      o.orderChannel ?? 'ONLINE',
      o.status,
      o.totalAmount,
      o.paymentStatus ?? 'PAID',
      o.paymentMethod ?? 'CAMPUS_WALLET',
      o.createdAt?.toDate ? o.createdAt.toDate().toISOString() : '',
    ])
  );

  const collectionSheet = buildSpreadsheetWorksheet(
    'Daily Collection',
    [
      'Date',
      'Paid Txns',
      'Gross INR',
      'Wallet INR',
      'UPI / Razorpay INR',
      'Cash INR',
      'Pending Counter INR',
      'Failed Txns',
      'Refunded INR',
      'Net Collection INR',
    ],
    dailyRows.map((r) => [
      r.date,
      r.paidCount,
      r.grossCollected,
      r.walletAmount,
      r.upiRazorpayAmount,
      r.cashAmount,
      r.pendingCounterAmount,
      r.failedCount,
      r.refundedAmount,
      r.netCollected,
    ])
  );

  const wasteMatchSheet = buildSpreadsheetWorksheet(
    'Waste vs Collector',
    [
      'Date',
      'Shift',
      'Status',
      'Staff Est Food (kg)',
      'Collector Food (kg)',
      'Variance %',
      'Mismatch >10%',
      'Staff Est Water (L)',
      'Collector Water (L)',
      'Destination',
      'Bin/Tank QR',
    ],
    data.pickupRequests.map((w) => [
      w.date,
      w.shift,
      w.status,
      w.estimatedFoodWasteKg,
      w.collectedFoodWasteKg ?? 0,
      w.weightVariancePercent ?? 0,
      w.weightMismatchFlag ? 'YES' : 'NO',
      w.estimatedWastewaterLitres,
      w.collectedWastewaterLitres ?? 0,
      w.destination ?? '',
      w.binTankCode ?? '',
    ])
  );

  const auditSheet = buildSpreadsheetWorksheet(
    'Audit Logs',
    ['Timestamp', 'Actor Role', 'Actor Name', 'Action', 'Collection', 'Summary'],
    data.auditLogs.map((l) => [
      l.createdAt?.toDate ? l.createdAt.toDate().toISOString() : '',
      l.actorRole,
      l.actorName ?? l.actorId,
      l.action,
      l.targetCollection,
      l.summary,
    ])
  );

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Header">
      <Font ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#2F9E44" ss:Pattern="Solid"/>
    </Style>
  </Styles>
  ${ordersSheet}
  ${collectionSheet}
  ${wasteMatchSheet}
  ${auditSheet}
</Workbook>`;

  const blob = new Blob([workbookXml], {
    type: 'application/vnd.ms-excel;charset=utf-8;',
  });
  triggerBlobDownload(blob, `mealo-admin-report-${todayStr}.xls`);
}

export function exportAdminPdfReport(data: AdminReportPayload): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const dailyRows = buildDailyCollectionRows(data.payments, data.refunds);
  const todayStr = new Date().toISOString().slice(0, 10);

  let y = 48;
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = 40;
  const lineGap = 15;

  const ensureSpace = (needed = 40) => {
    if (y + needed > pageHeight - 40) {
      doc.addPage();
      y = 48;
    }
  };

  // Header Banner
  doc.setFillColor(47, 158, 68);
  doc.rect(left, y - 24, 515, 42, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text('Mealo — Admin Operations & Sustainability Report', left + 12, y);
  doc.setFontSize(9);
  doc.text(`Generated: ${new Date().toLocaleString()}`, left + 12, y + 12);

  y += 38;
  doc.setTextColor(31, 41, 55);

  if (data.rulesSummary) {
    doc.setFontSize(9);
    doc.text(`Active Rules: ${data.rulesSummary.slice(0, 105)}`, left, y);
    y += 18;
  }

  // Executive KPIs
  const totalGross = dailyRows.reduce((s, r) => s + r.grossCollected, 0);
  const totalRefunds = dailyRows.reduce((s, r) => s + r.refundedAmount, 0);
  const mismatchCount = data.pickupRequests.filter((p) => p.weightMismatchFlag).length;
  const readyCount = data.orders.filter((o) => o.status === 'READY').length;

  doc.setFontSize(12);
  doc.text('1. Executive Summary', left, y);
  y += 16;
  doc.setFontSize(9.5);
  doc.text(
    `Orders Tracked: ${data.orders.length} (Ready: ${readyCount}) | Gross Settled: INR ${totalGross.toFixed(2)} | Refunded: INR ${totalRefunds.toFixed(2)}`,
    left,
    y
  );
  y += lineGap;
  doc.text(
    `Waste Logs: ${data.wasteLogs.length} | Pickup Requests: ${data.pickupRequests.length} (Mismatch >10%: ${mismatchCount}) | Audit Entries: ${data.auditLogs.length}`,
    left,
    y
  );
  y += 24;

  // Daily Collection Table
  ensureSpace(60);
  doc.setFontSize(12);
  doc.text('2. Daily Payment Collection Summary', left, y);
  y += 16;
  doc.setFontSize(8.5);
  if (dailyRows.length === 0) {
    doc.text('No daily collection transactions recorded yet.', left, y);
    y += 16;
  } else {
    for (const row of dailyRows.slice(0, 12)) {
      ensureSpace(20);
      doc.text(
        `${row.date} | Txns: ${row.paidCount} | Gross: INR ${row.grossCollected} | Refunded: INR ${row.refundedAmount} | Net: INR ${row.netCollected} | Failed: ${row.failedCount}`,
        left,
        y
      );
      y += lineGap;
    }
  }
  y += 14;

  // Waste vs Collector Reconciliation
  ensureSpace(60);
  doc.setFontSize(12);
  doc.text('3. Waste vs. Eco Collector Reconciliation', left, y);
  y += 16;
  doc.setFontSize(8.5);
  if (data.pickupRequests.length === 0) {
    doc.text('No waste pickup dispatches recorded yet.', left, y);
    y += 16;
  } else {
    for (const p of data.pickupRequests.slice(0, 15)) {
      ensureSpace(20);
      const alertTag = p.weightMismatchFlag ? ' [MISMATCH >10%]' : '';
      doc.text(
        `${p.date} S${p.shift} [${p.status}] | Food: Est ${p.estimatedFoodWasteKg}kg / Col ${p.collectedFoodWasteKg ?? 0}kg | Water: Est ${p.estimatedWastewaterLitres}L / Col ${p.collectedWastewaterLitres ?? 0}L${alertTag}`,
        left,
        y
      );
      y += lineGap;
    }
  }
  y += 14;

  // Recent Orders Snapshot
  ensureSpace(60);
  doc.setFontSize(12);
  doc.text('4. Recent Orders Snapshot (Latest 20)', left, y);
  y += 16;
  doc.setFontSize(8.5);
  for (const ord of data.orders.slice(0, 20)) {
    ensureSpace(20);
    doc.text(
      `${ord.tokenNumber} | ${ord.studentName.slice(0, 20)} | ${ord.mode} | ${ord.status} | INR ${ord.totalAmount} | ${ord.paymentStatus ?? 'PAID'}`,
      left,
      y
    );
    y += lineGap;
  }
  y += 14;

  // Audit Log Summary
  ensureSpace(60);
  doc.setFontSize(12);
  doc.text('5. Recent Audit Trail (Latest 20)', left, y);
  y += 16;
  doc.setFontSize(8.5);
  for (const log of data.auditLogs.slice(0, 20)) {
    ensureSpace(20);
    doc.text(
      `[${log.actorRole.toUpperCase()}] ${log.action} — ${log.summary.slice(0, 78)}`,
      left,
      y
    );
    y += lineGap;
  }

  doc.save(`mealo-admin-report-${todayStr}.pdf`);
}
