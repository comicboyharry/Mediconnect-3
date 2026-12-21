-- =============================================================================
-- MediConnect V2 — Migration 004: Production-Safe Catalog Seed
-- =============================================================================
-- STRICTLY PRODUCTION-SAFE:
--   * Seeds ONLY approved pricing plans, launch cities, approved discount
--     policies (30/20/20/10), and baseline system settings.
--   * ZERO test passwords, ZERO dev user accounts, ZERO synthetic transactions!
--   * Idempotent via ON CONFLICT ... DO UPDATE / DO NOTHING.
-- =============================================================================

-- 1. Membership Plans (Individual ₹499 online+cash; Family ₹999 cash-only!)
INSERT INTO membership_plans (
  code, name, name_hi, description, price_paise, validity_days,
  max_additional_members, online_checkout_allowed, cash_allowed, is_active, updated_at
) VALUES
  (
    'individual',
    'Individual Membership',
    'इंडिविजुअल सदस्यता',
    'Annual healthcare discount pass for 1 primary member across participating MediConnect partners.',
    49900,
    365,
    0,
    TRUE,
    TRUE,
    TRUE,
    now()
  ),
  (
    'family',
    'Family Membership',
    'फैमिली सदस्यता',
    'Annual healthcare discount pass covering 1 primary member plus up to 4 additional family members (5 total). Available via cash-assisted onboarding or cash upgrade.',
    99900,
    365,
    4,
    FALSE, -- HARD RULE: Family checkout is NEVER online
    TRUE,
    TRUE,
    now()
  )
ON CONFLICT (code) DO UPDATE SET
  name                    = EXCLUDED.name,
  name_hi                 = EXCLUDED.name_hi,
  description             = EXCLUDED.description,
  price_paise             = EXCLUDED.price_paise,
  validity_days           = EXCLUDED.validity_days,
  max_additional_members  = EXCLUDED.max_additional_members,
  online_checkout_allowed = EXCLUDED.online_checkout_allowed,
  cash_allowed            = EXCLUDED.cash_allowed,
  is_active               = EXCLUDED.is_active,
  updated_at              = now();

-- 2. Launch & Expansion Cities (Indore = Launch City)
INSERT INTO cities (id, name, state, is_active, is_launch_city, created_at) VALUES
  ('city_indore', 'Indore', 'Madhya Pradesh', TRUE,  TRUE,  now()),
  ('city_bhopal', 'Bhopal', 'Madhya Pradesh', TRUE,  FALSE, now()),
  ('city_ujjain', 'Ujjain', 'Madhya Pradesh', TRUE,  FALSE, now())
ON CONFLICT (id) DO UPDATE SET
  name           = EXCLUDED.name,
  state          = EXCLUDED.state,
  is_active      = EXCLUDED.is_active,
  is_launch_city = EXCLUDED.is_launch_city;

-- 3. Four Approved Baseline Discount Policies (30 / 20 / 20 / 10)
INSERT INTO discount_policies (
  category, label, label_hi, default_discount_pct, notes, is_approved, updated_at
) VALUES
  (
    'Pathology',
    'Pathology Lab Tests',
    'पैथोलॉजी जांच',
    30,
    'Approved baseline discount on eligible pathology tests.',
    TRUE,
    now()
  ),
  (
    'Radiology',
    'Radiology & Imaging',
    'रेडियोलॉजी एवं इमेजिंग',
    20,
    'Approved baseline discount on X-Ray, CT, MRI, USG.',
    TRUE,
    now()
  ),
  (
    'Cardiac',
    'Cardiac Diagnostics',
    'हृदय जांच',
    20,
    'Approved baseline discount on ECG, 2D Echo, TMT.',
    TRUE,
    now()
  ),
  (
    'IPD_Admission',
    'Hospital / IPD Admission (listed as LPD)',
    'अस्पताल भर्ती (IPD/LPD)',
    10,
    'Approved baseline discount on eligible hospital admission bills. Terminology confirmation tracked in BUSINESS_DISCREPANCIES.md.',
    TRUE,
    now()
  )
ON CONFLICT (category) DO UPDATE SET
  label                = EXCLUDED.label,
  label_hi             = EXCLUDED.label_hi,
  default_discount_pct = EXCLUDED.default_discount_pct,
  notes                = EXCLUDED.notes,
  is_approved          = EXCLUDED.is_approved,
  updated_at           = now();

-- 4. Operational System Settings
INSERT INTO system_settings (key, value, description, updated_by, updated_at) VALUES
  ('upgrade_validity_policy', 'preserve_remaining', 'Keep existing Individual expiry date when upgrading to Family via cash.', NULL, now()),
  ('renewal_grace_days',      '15',                 'Days after expiry during which renewal is highlighted as grace-window.', NULL, now()),
  ('launch_city',             'Indore',             'Primary active launch city for public directory.', NULL, now()),
  ('target_member_goal',      '1000',               'Initial 4-month member launch target.', NULL, now()),
  ('target_partner_goal',     '20',                 'Initial partner onboarding target.', NULL, now()),
  ('gst_note',                'Pending CA/business confirmation (displayed transparently in Terms).', 'GST/tax classification note.', NULL, now())
ON CONFLICT (key) DO NOTHING;
