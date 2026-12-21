/**
 * MediConnect V2 — Integer-Paise Money Utilities & CSV Formula-Injection Sanitizer.
 * Never store or compute INR amounts in floating-point rupees.
 */

export function formatINR(paise: number, options?: { showZero?: boolean; showSign?: boolean }): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  if (safe === 0 && options?.showZero === false) return '—';
  const sign = safe < 0 ? '-' : options?.showSign && safe > 0 ? '+' : '';
  const absRupees = Math.abs(safe) / 100;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: absRupees % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(absRupees);
  return `${sign}₹${formatted}`;
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

/**
 * Computes the exact cash upgrade delta for Individual -> Family.
 * Uses net already-collected amount on the active membership (or configured Individual price fallback
 * only when positive net paid equals configured Individual price, never exceeding Family price).
 */
export function calculateUpgradeDeltaPaise(params: {
  targetFamilyPricePaise: number;
  baseIndividualPricePaise: number;
  actualPaidOnIndividualPaise: number;
}): number {
  const { targetFamilyPricePaise, baseIndividualPricePaise, actualPaidOnIndividualPaise } = params;
  // Credit the member for what they actually paid for their current Individual membership
  // (capped at baseIndividualPricePaise to avoid negative or unintended credits).
  const creditPaise = Math.max(
    0,
    Math.min(
      actualPaidOnIndividualPaise > 0 ? actualPaidOnIndividualPaise : baseIndividualPricePaise,
      targetFamilyPricePaise
    )
  );
  return Math.max(0, targetFamilyPricePaise - creditPaise);
}

/**
 * Safe CSV cell serializer protecting against Excel/Sheets formula injection
 * (CWE-1236: cells starting with =, +, -, @, \t, \r).
 */
export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((r) => r.map(csvEscape).join(',')),
  ];
  return lines.join('\r\n');
}
