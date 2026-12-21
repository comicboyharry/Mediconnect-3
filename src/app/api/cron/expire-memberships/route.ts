import { NextRequest, NextResponse } from 'next/server';
import { getDataBackend } from '@/lib/env';
import { generateId, safeEqualHexOrText } from '@/lib/crypto';
import { nowIso } from '@/lib/dates';
import { getDb } from '@/lib/store';

function isAuthorizedCronRequest(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || cronSecret.trim().length === 0) {
    return false;
  }
  const authHeader = req.headers.get('authorization') || '';
  const expected = `Bearer ${cronSecret}`;
  return safeEqualHexOrText(authHeader, expected);
}

async function handleExpireMemberships(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json(
      { error: 'Unauthorized cron request.', code: 'UNAUTHORIZED' },
      { status: 401 }
    );
  }

  const ranAt = nowIso();
  const nowMs = new Date(ranAt).getTime();
  const backend = getDataBackend();

  if (backend === 'supabase') {
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } }
    );

    const { data: activeRows, error: selectErr } = await supabase
      .from('memberships')
      .select('id, member_id, card_number, end_date')
      .eq('status', 'active')
      .not('end_date', 'is', null)
      .lt('end_date', ranAt);

    if (selectErr) {
      return NextResponse.json(
        { error: selectErr.message, code: 'CRON_QUERY_FAILED' },
        { status: 500 }
      );
    }

    const overdue = (activeRows || []).filter((r) => {
      if (!r.end_date) return false;
      return new Date(String(r.end_date)).getTime() < nowMs;
    });

    const overdueIds = overdue.map((r) => String(r.id));
    const cardNumbers = overdue.map((r) => String(r.card_number));

    if (overdueIds.length > 0) {
      const { error: updateErr } = await supabase
        .from('memberships')
        .update({ status: 'expired', updated_at: ranAt })
        .in('id', overdueIds)
        .eq('status', 'active');

      if (updateErr) {
        return NextResponse.json(
          { error: updateErr.message, code: 'CRON_UPDATE_FAILED' },
          { status: 500 }
        );
      }
    }

    const summary =
      overdueIds.length === 0
        ? 'Cron expire-memberships completed: 0 overdue active memberships found.'
        : `Cron expire-memberships transitioned ${overdueIds.length} active membership(s) to expired.`;

    await supabase.from('audit_logs').insert({
      id: generateId('aud'),
      actor_id: null,
      actor_email: 'system:cron',
      actor_role: null,
      action: 'CRON_EXPIRE_MEMBERSHIPS',
      entity_type: 'membership',
      entity_id: null,
      summary,
      metadata_json: {
        expiredCount: overdueIds.length,
        membershipIds: overdueIds,
        cardNumbers,
        ranAt,
      },
      created_at: ranAt,
    });

    console.info('[cron/expire-memberships]', summary, { expiredCount: overdueIds.length, ranAt });

    return NextResponse.json({
      ok: true,
      backend: 'supabase',
      expiredCount: overdueIds.length,
      expiredIds: overdueIds,
      ranAt,
      summary,
    });
  }

  // Local SQLite backend (ACID transaction, idempotent)
  const db = getDb();
  const result = (() => {
    db.exec('BEGIN IMMEDIATE TRANSACTION');
    try {
      const activeRows = db
        .prepare(
          `SELECT id, member_id, card_number, end_date
           FROM memberships
           WHERE status = 'active' AND end_date IS NOT NULL`
        )
        .all() as Array<{
          id: string;
          member_id: string;
          card_number: string;
          end_date: string;
        }>;

      const overdue = activeRows.filter((row) => {
        const endMs = new Date(row.end_date).getTime();
        return Number.isFinite(endMs) && endMs < nowMs;
      });

      const updateStmt = db.prepare(
        `UPDATE memberships
         SET status = 'expired', updated_at = ?
         WHERE id = ? AND status = 'active'`
      );

      const expiredIds: string[] = [];
      const cardNumbers: string[] = [];
      for (const row of overdue) {
        const info = updateStmt.run(ranAt, row.id);
        if (Number(info.changes) > 0) {
          expiredIds.push(row.id);
          cardNumbers.push(row.card_number);
        }
      }

      const summary =
        expiredIds.length === 0
          ? 'Cron expire-memberships completed: 0 overdue active memberships found.'
          : `Cron expire-memberships transitioned ${expiredIds.length} active membership(s) to expired.`;

      db.prepare(
        `INSERT INTO audit_logs (
          id, actor_id, actor_email, actor_role, action, entity_type, entity_id, summary, metadata_json, created_at
        ) VALUES (?, NULL, 'system:cron', NULL, 'CRON_EXPIRE_MEMBERSHIPS', 'membership', NULL, ?, ?, ?)`
      ).run(
        generateId('aud'),
        summary,
        JSON.stringify({
          expiredCount: expiredIds.length,
          membershipIds: expiredIds,
          cardNumbers,
          ranAt,
        }),
        ranAt
      );

      db.exec('COMMIT');
      return { expiredIds, cardNumbers, summary };
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  })();

  console.info('[cron/expire-memberships]', result.summary, {
    expiredCount: result.expiredIds.length,
    ranAt,
  });

  return NextResponse.json({
    ok: true,
    backend: 'local',
    expiredCount: result.expiredIds.length,
    expiredIds: result.expiredIds,
    ranAt,
    summary: result.summary,
  });
}

export async function GET(req: NextRequest) {
  return handleExpireMemberships(req);
}

export async function POST(req: NextRequest) {
  return handleExpireMemberships(req);
}
