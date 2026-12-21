/**
 * MediConnect V2 — Unified Data Store Export.
 * In development without Supabase credentials, exposes the ACID SQLite ledger.
 * In production (or when DATA_BACKEND=supabase), Supabase client modules must handle reads/writes
 * via RLS and atomic SECURITY DEFINER RPCs (see supabase/migrations/001..004).
 */

export * from './sqlite-store';
export { getDataBackend, getIntegrationStatus } from '../env';
