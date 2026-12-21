import { NextResponse } from 'next/server';
import { getIntegrationStatus } from '@/lib/env';
import { getDb } from '@/lib/store';

export async function GET() {
  const status = getIntegrationStatus();
  let dbHealthy = false;
  try {
    if (status.dataBackend === 'local') {
      const db = getDb();
      db.prepare('SELECT 1 AS ok').get();
      dbHealthy = true;
    } else {
      dbHealthy = status.supabaseConfigured;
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
      integrations: {
        supabaseConfigured: status.supabaseConfigured,
        razorpayConfigured: status.razorpayConfigured,
        razorpayWebhookConfigured: status.razorpayWebhookConfigured,
        paymentSimulatorActive: status.paymentSimulatorActive,
      },
    },
    { status: dbHealthy ? 200 : 503 }
  );
}
