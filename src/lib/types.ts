/**
 * MediConnect V2 — Core Domain Types.
 * All monetary amounts are strictly integer PAISE (₹1 = 100 paise).
 * All timestamps are ISO-8601 UTC strings; bucketing uses Asia/Kolkata (IST).
 */

export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'employee'
  | 'receptionist'
  | 'partner'
  | 'member';

export type PlanCode = 'individual' | 'family';

export type MembershipStatus =
  | 'pending_payment'
  | 'active'
  | 'expired'
  | 'suspended'
  | 'revoked';

export type PaymentMethod = 'razorpay' | 'cash';

export type PaymentKind =
  | 'new_membership'
  | 'upgrade'
  | 'renewal'
  | 'refund'
  | 'reversal';

export type PaymentStatus =
  | 'pending'
  | 'authorized'
  | 'captured'
  | 'failed'
  | 'refunded'
  | 'reversed'
  | 'rejected';

export type ServiceCategory =
  | 'Pathology'
  | 'Radiology'
  | 'Cardiac'
  | 'IPD_Admission'
  | 'Doctor_OPD'
  | 'Other';

export type VerificationResult =
  | 'valid'
  | 'expired'
  | 'pending_payment'
  | 'suspended'
  | 'revoked'
  | 'not_found'
  | 'invalid_signature';

export type RecordSource = 'app' | 'legacy_import' | 'dev_seed';

export interface SafeUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  partnerId: string | null;
  isActive: boolean;
  isDevAccount: boolean;
  createdAt: string;
}

export interface City {
  id: string;
  name: string;
  state: string;
  isActive: boolean;
  isLaunchCity: boolean;
}

export interface MembershipPlan {
  code: PlanCode;
  name: string;
  nameHi: string;
  description: string;
  pricePaise: number;
  validityDays: number;
  maxAdditionalMembers: number;
  onlineCheckoutAllowed: boolean;
  cashAllowed: boolean;
  isActive: boolean;
  updatedAt: string;
}

export interface DiscountPolicy {
  category: ServiceCategory;
  label: string;
  labelHi: string;
  defaultDiscountPct: number;
  notes: string;
  isApproved: boolean;
}

export interface Partner {
  id: string;
  name: string;
  slug: string;
  partnerType: 'hospital' | 'pathology_lab' | 'radiology_centre' | 'cardiac_centre' | 'clinic' | 'multi_specialty';
  city: string;
  address: string;
  phone: string;
  email: string | null;
  contactPerson: string | null;
  timings: string;
  pathologyDiscountPct: number | null;
  radiologyDiscountPct: number | null;
  cardiacDiscountPct: number | null;
  ipdDiscountPct: number | null;
  servicesOffered: string[];
  discountNotes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HealthcareService {
  id: string;
  name: string;
  category: ServiceCategory;
  standardPricePaise: number;
  discountPct: number;
  partnerId: string | null;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FamilyMember {
  id: string;
  membershipId: string;
  fullName: string;
  relation: 'spouse' | 'parent' | 'child' | 'sibling' | 'other';
  age: number | null;
  gender: 'male' | 'female' | 'other' | null;
  phone: string | null;
  bloodGroup: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface MemberProfile {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string | null;
  city: string;
  address: string | null;
  dateOfBirth: string | null;
  age: number | null;
  gender: 'male' | 'female' | 'other' | null;
  bloodGroup: string | null;
  source: RecordSource;
  createdAt: string;
  updatedAt: string;
}

export interface Membership {
  id: string;
  memberId: string;
  cardNumber: string;
  qrToken: string;
  planCode: PlanCode;
  status: MembershipStatus;
  startDate: string | null;
  endDate: string | null;
  totalCollectedPaise: number;
  source: RecordSource;
  isEstimated: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MembershipSummary extends Membership {
  memberName: string;
  memberEmail: string;
  memberPhone: string | null;
  memberCity: string;
  planName: string;
  maxAdditionalMembers: number;
  familyCount: number;
  familyMembers: FamilyMember[];
  daysRemaining: number | null;
  effectiveStatus: MembershipStatus;
  eligibleForCashUpgrade: boolean;
  upgradePayablePaise: number | null;
}

export interface PaymentRecord {
  id: string;
  membershipId: string;
  memberId: string;
  kind: PaymentKind;
  method: PaymentMethod;
  status: PaymentStatus;
  planCode: PlanCode;
  amountPaise: number; // Positive for collections, negative for refunds/reversals
  currency: 'INR';
  idempotencyKey: string | null;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  receiptNumber: string | null;
  referencePaymentId: string | null;
  recordedBy: string | null;
  recordedByName: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  isSimulated: boolean;
  notes: string | null;
  source: RecordSource;
  createdAt: string;
  capturedAt: string | null;
  memberName?: string;
  memberEmail?: string;
  cardNumber?: string;
}

export interface CashReceipt {
  id: string;
  receiptNumber: string;
  paymentId: string;
  membershipId: string;
  memberId: string;
  purpose: 'new_membership' | 'upgrade' | 'renewal';
  planCode: PlanCode;
  amountPaise: number;
  receivedBy: string;
  receivedByName: string;
  notes: string | null;
  issuedAt: string;
}

export interface MembershipUpgrade {
  id: string;
  membershipId: string;
  fromPlan: PlanCode;
  toPlan: PlanCode;
  originalPaymentId: string | null;
  upgradePaymentId: string;
  previousPaidPaise: number;
  targetPlanPricePaise: number;
  incrementalAmountPaise: number;
  preservedEndDate: string | null;
  processedBy: string;
  processedByName: string | null;
  createdAt: string;
}

export interface VerificationLog {
  id: string;
  membershipId: string | null;
  cardNumberInput: string;
  result: VerificationResult;
  partnerId: string | null;
  partnerName: string | null;
  verifiedBy: string | null;
  verifiedByName: string | null;
  channel: 'qr_scan' | 'manual_lookup' | 'partner_portal' | 'reception_desk' | 'public_verify';
  serviceCategory: ServiceCategory | null;
  notes: string | null;
  verifiedAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: UserRole | null;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface SystemSetting {
  key: string;
  value: string;
  description: string;
  updatedBy: string | null;
  updatedAt: string;
}

export interface AnalyticsFilter {
  from?: string; // YYYY-MM-DD in IST
  to?: string;   // YYYY-MM-DD in IST
  city?: string;
  method?: 'all' | PaymentMethod;
  plan?: 'all' | PlanCode;
}

export interface AnalyticsSnapshot {
  period: {
    from: string;
    to: string;
    prevFrom: string;
    prevTo: string;
    timezone: 'Asia/Kolkata';
  };
  membership: {
    totalRegisteredMembers: number;
    activeMemberships: number;
    expiredMemberships: number;
    pendingMemberships: number;
    suspendedOrRevoked: number;
    expiringNext30Days: number;
    individualActive: number;
    familyActive: number;
    totalFamilyDependents: number;
    newRegistrationsInPeriod: number;
    prevNewRegistrations: number;
    upgradesInPeriod: number;
    renewalsInPeriod: number;
    renewalRatePct: number | null;
  };
  financial: {
    grossCollectedPaise: number;
    prevGrossCollectedPaise: number;
    refundsAndReversalsPaise: number;
    netCollectedPaise: number;
    prevNetCollectedPaise: number;
    onlineCollectedPaise: number;
    cashCollectedPaise: number;
    individualNewRevenuePaise: number;
    familyNewRevenuePaise: number;
    upgradeIncrementalRevenuePaise: number;
    renewalRevenuePaise: number;
    pendingAmountPaise: number;
    failedAmountPaise: number;
    activeMembershipFaceValuePaise: number;
    estimatedAnnualRunRatePaise: number;
    paymentSuccessRatePct: number | null;
    simulatedPaymentsCount: number;
    legacyImportedCount: number;
    doubleCountCheckPassed: boolean;
  };
  partner: {
    totalPartners: number;
    activePartners: number;
    inactivePartners: number;
    totalServices: number;
    activeServices: number;
    partnersByCategory: Array<{ type: string; count: number }>;
    avgDiscountsByCategory: Array<{ category: string; avgPct: number; approvedPct: number }>;
    verificationsInPeriod: number;
    validVerificationsInPeriod: number;
    verificationsByPartner: Array<{ partnerId: string | null; partnerName: string; total: number; valid: number }>;
    partnersAddedOverTime: Array<{ month: string; count: number }>;
  };
  operational: {
    cashByEmployee: Array<{ staffId: string; staffName: string; role: string; count: number; totalPaise: number }>;
    recentAdminActionsCount: number;
    failedOperationsCount: number;
    pendingCashApprovalsCount: number;
    anomalies: Array<{ code: string; severity: 'high' | 'medium' | 'low'; message: string; count: number }>;
    verificationResultsBreakdown: Array<{ result: string; count: number }>;
    recentAuditLogs: AuditLog[];
  };
  trends: Array<{
    date: string;
    onlinePaise: number;
    cashNewPaise: number;
    upgradePaise: number;
    renewalPaise: number;
    refundPaise: number;
    netPaise: number;
    registrations: number;
    verifications: number;
  }>;
  metricDefinitions: Array<{
    key: string;
    label: string;
    formula: string;
    includedStatuses: string;
    excludedStatuses: string;
    notes: string;
  }>;
}
