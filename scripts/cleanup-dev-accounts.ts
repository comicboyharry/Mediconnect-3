/**
 * MediConnect V2 — Pre-Launch Dev Account Audit & Cleanup Utility.
 *
 * Usage:
 *   npm run cleanup:dev              (dry-run report only)
 *   npm run cleanup:dev -- --disable (disables all is_dev_account = 1 identities)
 */

import { getDb } from '../src/lib/store/sqlite-store';

const doDisable = process.argv.includes('--disable');

function main() {
  const db = getDb();

  const devUsers = db
    .prepare("SELECT id, email, role, is_active FROM users WHERE is_dev_account = 1 OR email LIKE '%@example.com'")
    .all() as Array<{ id: string; email: string; role: string; is_active: number }>;

  const simPayments = db
    .prepare("SELECT COUNT(*) AS cnt FROM payments WHERE is_simulated = 1 OR source = 'dev_seed'")
    .get() as { cnt: number };

  console.log('=== MediConnect V2 Pre-Launch Hygiene Check ===');
  console.log(`Dev / @example.com accounts found: ${devUsers.length}`);
  for (const u of devUsers) {
    console.log(`  - [${u.is_active ? 'ACTIVE' : 'DISABLED'}] ${u.role} | ${u.email}`);
  }
  console.log(`Simulated / dev_seed payment rows found: ${simPayments.cnt}`);

  if (doDisable) {
    const res = db
      .prepare("UPDATE users SET is_active = 0, updated_at = ? WHERE is_dev_account = 1 OR email LIKE '%@example.com'")
      .run(new Date().toISOString());
    console.log(`\nDisabled ${res.changes} dev/example accounts. Verify with npm run cleanup:dev.`);
  } else if (devUsers.some((u) => u.is_active === 1)) {
    console.log('\nACTION REQUIRED BEFORE LAUNCH: Run with -- --disable (or purge in fresh production Supabase project).');
  } else {
    console.log('\nAll dev accounts are disabled.');
  }
}

main();
