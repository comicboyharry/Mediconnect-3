/**
 * MediConnect V2 — Zod validation schemas for API payloads.
 */

import { z } from 'zod';

export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s\-()]/g, ''))
  .refine((v) => /^(\+91)?[6-9]\d{9}$/.test(v), {
    message: 'Enter a valid 10-digit Indian mobile number.',
  })
  .transform((v) => (v.startsWith('+91') ? v.slice(3) : v));

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email is required').max(180).transform((e) => e.toLowerCase()),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  phone: phoneSchema,
  city: z.string().trim().min(2).max(80).default('Indore'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').transform((e) => e.toLowerCase()),
  password: z.string().min(1, 'Password is required'),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: phoneSchema.optional(),
  city: z.string().trim().min(2).max(80).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  dateOfBirth: z.string().trim().max(20).nullable().optional(),
  age: z.number().int().min(1).max(120).nullable().optional(),
  gender: z.enum(['male', 'female', 'other']).nullable().optional(),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).nullable().optional(),
});

export const familyMemberSchema = z.object({
  fullName: z.string().trim().min(2, 'Name is required').max(120),
  relation: z.enum(['spouse', 'parent', 'child', 'sibling', 'other']),
  age: z.number().int().min(0).max(120).nullable().optional(),
  gender: z.enum(['male', 'female', 'other']).nullable().optional(),
  phone: phoneSchema.nullable().optional(),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).nullable().optional(),
});

/**
 * Online Razorpay checkout validation.
 * NOTE: We intentionally accept any string for `planCode` in schema so the route handler
 * can return a clear HTTP 403 `FAMILY_PLAN_CASH_ONLY` audit-logged error when tampered!
 */
export const createRazorpayOrderSchema = z.object({
  planCode: z.string().trim().toLowerCase(),
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: phoneSchema.optional(),
  city: z.string().trim().min(2).max(80).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const verifyRazorpayPaymentSchema = z.object({
  razorpayOrderId: z.string().trim().min(4).max(120),
  razorpayPaymentId: z.string().trim().min(4).max(120),
  razorpaySignature: z.string().trim().min(4).max(200),
  planCode: z.string().trim().toLowerCase().optional(),
  simulated: z.boolean().optional(),
});

export const cashRegisterSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180).transform((e) => e.toLowerCase()),
  phone: phoneSchema,
  city: z.string().trim().min(2).max(80).default('Indore'),
  planCode: z.enum(['individual', 'family']),
  paymentMode: z.enum(['cash_confirmed', 'pending_cash']),
  amountPaise: z.number().int().positive().optional(),
  notes: z.string().trim().max(400).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const cashUpgradeSchema = z.object({
  membershipId: z.string().trim().min(3).max(120),
  cashConfirmed: z.boolean(),
  collectedAmountPaise: z.number().int().positive().optional(),
  notes: z.string().trim().max(400).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const cashConfirmSchema = z.object({
  paymentId: z.string().trim().min(3).max(120),
  collectedAmountPaise: z.number().int().positive().optional(),
  notes: z.string().trim().max(400).optional(),
});

export const cashRejectSchema = z.object({
  paymentId: z.string().trim().min(3).max(120),
  reason: z.string().trim().min(3, 'Rejection reason is required').max(400),
});

export const paymentReverseSchema = z.object({
  paymentId: z.string().trim().min(3).max(120),
  kind: z.enum(['refund', 'reversal']),
  amountPaise: z.number().int().positive().optional(),
  reason: z.string().trim().min(5, 'Detailed audit reason is required').max(400),
});

export const renewMembershipSchema = z.object({
  planCode: z.enum(['individual', 'family']).optional(),
  paymentMode: z.enum(['cash_confirmed', 'pending_cash']),
  notes: z.string().trim().max(400).optional(),
});

export const verifyQrSchema = z.object({
  code: z.string().trim().min(3, 'Enter a card number or scan a QR code').max(200),
  channel: z.enum(['qr_scan', 'manual_lookup', 'partner_portal', 'reception_desk', 'public_verify']).default('manual_lookup'),
  serviceCategory: z.enum(['Pathology', 'Radiology', 'Cardiac', 'IPD_Admission', 'Doctor_OPD', 'Other']).nullable().optional(),
  partnerId: z.string().trim().nullable().optional(),
  notes: z.string().trim().max(300).optional(),
});

export const partnerUpsertSchema = z.object({
  name: z.string().trim().min(2).max(160),
  partnerType: z.enum(['hospital', 'pathology_lab', 'radiology_centre', 'cardiac_centre', 'clinic', 'multi_specialty']),
  city: z.string().trim().min(2).max(80).default('Indore'),
  address: z.string().trim().min(4).max(300),
  phone: z.string().trim().min(6).max(40),
  email: z.string().trim().email().nullable().optional(),
  contactPerson: z.string().trim().max(120).nullable().optional(),
  timings: z.string().trim().max(120).default('09:00 AM - 08:00 PM'),
  pathologyDiscountPct: z.number().int().min(0).max(80).nullable().optional(),
  radiologyDiscountPct: z.number().int().min(0).max(80).nullable().optional(),
  cardiacDiscountPct: z.number().int().min(0).max(80).nullable().optional(),
  ipdDiscountPct: z.number().int().min(0).max(80).nullable().optional(),
  servicesOffered: z.array(z.string().trim().min(1).max(80)).default([]),
  discountNotes: z.string().trim().max(400).nullable().optional(),
  isActive: z.boolean().default(true),
});

export const serviceUpsertSchema = z.object({
  name: z.string().trim().min(2).max(160),
  category: z.enum(['Pathology', 'Radiology', 'Cardiac', 'IPD_Admission', 'Doctor_OPD', 'Other']),
  standardPricePaise: z.number().int().min(0).max(50000000),
  discountPct: z.number().int().min(0).max(80),
  partnerId: z.string().trim().nullable().optional(),
  description: z.string().trim().max(400).nullable().optional(),
  isActive: z.boolean().default(true),
});

export const staffCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().transform((e) => e.toLowerCase()),
  phone: phoneSchema.nullable().optional(),
  role: z.enum(['super_admin', 'admin', 'employee', 'receptionist', 'partner']),
  partnerId: z.string().trim().nullable().optional(),
  password: z.string().min(8).max(100),
});

export const settingUpdateSchema = z.object({
  planIndividualPricePaise: z.number().int().min(1000).max(10000000).optional(),
  planFamilyPricePaise: z.number().int().min(1000).max(20000000).optional(),
  settings: z.record(z.string().max(500)).optional(),
});
