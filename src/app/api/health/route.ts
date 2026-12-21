import { NextResponse } from 'next/server';
import { getIntegrationStatus } from '@/lib/env';
import { getDb } from '@/lib/store';
import { probeSupabaseHealth } from '@/lib/store/supabase-store';

export async function GET() {
  const status = getIntegrationStatus();
  let dbHealthy = false;
  try {
    if (status.dataBackend === 'local') {
      const db = getDb();
      db.prepare('SELECT 1 AS ok').get();
      dbHealthy = true;
    } else if (status.dataBackend === 'supabase') {
      // Real lightweight probe against Supabase instead of blindly trusting env-var presence
      dbHealthy = await probeSupabaseHealth();
    }
  } catch {
    dbHealthy = false;
  }

  return NextResponse.json(
    {
      ok: dbHealthy && status.dataBackend !== 'misconfigured',
      service: 'mediconnect-v2',
      version: '2.0.0',
      timestamp: new Date().toISOString(),
      backend: status.dataBackend,
      dbHealthy,
    },
    { status: dbHealthy ? 200 : 503 }
  );
}
