/**
 * MediConnect V2 — Asia/Kolkata (IST, UTC+05:30) Date & Validity Utilities.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function nowIso(): string {
  return new Date().toISOString();
}

export function addDaysIso(fromIso: string | Date, days: number): string {
  const base = typeof fromIso === 'string' ? new Date(fromIso) : fromIso;
  const next = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
  return next.toISOString();
}

/** Convert any ISO timestamp to YYYY-MM-DD in Asia/Kolkata (IST). */
export function toIstDateKey(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Convert an IST YYYY-MM-DD start date to UTC ISO string (00:00:00.000 IST). */
export function istDayStartUtcIso(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utcMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - IST_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

/** Convert an IST YYYY-MM-DD end date to UTC ISO string (23:59:59.999 IST). */
export function istDayEndUtcIso(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utcMs = Date.UTC(y, m - 1, d, 23, 59, 59, 999) - IST_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

export function getIstTodayKey(): string {
  return toIstDateKey(new Date());
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function daysBetweenDateKeys(fromKey: string, toKey: string): number {
  const [y1, m1, d1] = fromKey.split('-').map(Number);
  const [y2, m2, d2] = toKey.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / (24 * 60 * 60 * 1000));
}

export function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const diffMs = new Date(iso).getTime() - Date.now();
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

export function isExpired(endDateIso: string | null): boolean {
  if (!endDateIso) return false;
  return new Date(endDateIso).getTime() < Date.now();
}

export function formatIstDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatIstDateTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatCardExpiry(iso: string | null): string {
  if (!iso) return '--/--';
  const ist = new Date(new Date(iso).getTime() + IST_OFFSET_MS);
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const yy = String(ist.getUTCFullYear()).slice(-2);
  return `${mm}/${yy}`;
}
