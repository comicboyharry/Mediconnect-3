import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { listMembersAdmin, listPaymentsAdmin, listVerifications } from '@/lib/store';
import { buildCsv, paiseToRupees } from '@/lib/money';
import { formatIstDateTime } from '@/lib/dates';

export async function GET(req: NextRequest) {
  const auth = await requirePermission('analytics.export');
  if (auth.error) return auth.error;

  const type = req.nextUrl.searchParams.get('type') || 'payments';
  let csv = '';
  let filename = `mediconnect-${type}-${new Date().toISOString().slice(0, 10)}.csv`;

  if (type === 'members') {
    const rows = listMembersAdmin({ limit: 5000 }).map((m) => [
      m.cardNumber,
      m.memberName,
      m.memberEmail,
      m.memberPhone || '',
      m.memberCity,
      m.planCode,
      m.effectiveStatus,
      m.familyCount,
      formatIstDateTime(m.startDate),
      formatIstDateTime(m.endDate),
      paiseToRupees(m.totalCollectedPaise),
      m.source,
    ]);
    csv = buildCsv(
      ['Card Number', 'Name', 'Email', 'Phone', 'City', 'Plan', 'Status', 'Dependents', 'Start (IST)', 'End (IST)', 'Net Collected (INR)', 'Source'],
      rows
    );
  } else if (type === 'verifications') {
    const rows = listVerifications({ limit: 5000 }).map((v) => [
      v.id,
      v.cardNumberInput,
      v.result,
      v.partnerName || 'Public / Desk',
      v.verifiedByName || 'Public',
      v.channel,
      v.serviceCategory || '',
      formatIstDateTime(v.verifiedAt),
    ]);
    csv = buildCsv(
      ['Log ID', 'Card Input', 'Result', 'Partner', 'Verified By', 'Channel', 'Category', 'Timestamp (IST)'],
      rows
    );
  } else {
    filename = `mediconnect-payments-${new Date().toISOString().slice(0, 10)}.csv`;
    const rows = listPaymentsAdmin({ limit: 5000 }).map((p) => [
      p.id,
      p.cardNumber || '',
      p.memberName || '',
      p.kind,
      p.method,
      p.planCode,
      p.status,
      paiseToRupees(p.amountPaise),
      p.receiptNumber || p.razorpayPaymentId || '',
      p.recordedByName || '',
      p.isSimulated ? 'YES' : 'NO',
      p.source,
      formatIstDateTime(p.capturedAt || p.createdAt),
      p.notes || '',
    ]);
    csv = buildCsv(
      ['Payment ID', 'Card Number', 'Member', 'Kind', 'Method', 'Plan', 'Status', 'Amount (INR)', 'Receipt / Gateway Ref', 'Recorded By', 'Simulated', 'Source', 'Timestamp (IST)', 'Notes'],
      rows
    );
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
