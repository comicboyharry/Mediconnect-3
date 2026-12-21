/**
 * MediConnect V2 — Single Source of Truth RBAC Matrix (6 roles).
 * Every API route and UI dashboard reads from this exact matrix.
 */

import type { UserRole } from './types';

export type Permission =
  | 'admin.access'
  | 'analytics.view_full'
  | 'analytics.view_own'
  | 'analytics.export'
  | 'members.view_all'
  | 'members.view_lookup'
  | 'members.create_cash'
  | 'members.create_pending'
  | 'members.edit'
  | 'members.suspend'
  | 'members.renew'
  | 'payments.view_all'
  | 'payments.view_own_collected'
  | 'payments.cash_confirm'
  | 'payments.cash_upgrade'
  | 'payments.cash_reject'
  | 'payments.reverse_refund'
  | 'partners.view_manage'
  | 'partners.create_edit'
  | 'partners.delete'
  | 'services.create_edit'
  | 'verify.qr'
  | 'verify.history_all'
  | 'verify.history_partner'
  | 'staff.view'
  | 'staff.manage'
  | 'settings.manage'
  | 'audit.view'
  | 'partner.portal'
  | 'member.portal';

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  super_admin: new Set<Permission>([
    'admin.access',
    'analytics.view_full',
    'analytics.view_own',
    'analytics.export',
    'members.view_all',
    'members.view_lookup',
    'members.create_cash',
    'members.create_pending',
    'members.edit',
    'members.suspend',
    'members.renew',
    'payments.view_all',
    'payments.view_own_collected',
    'payments.cash_confirm',
    'payments.cash_upgrade',
    'payments.cash_reject',
    'payments.reverse_refund',
    'partners.view_manage',
    'partners.create_edit',
    'partners.delete',
    'services.create_edit',
    'verify.qr',
    'verify.history_all',
    'staff.view',
    'staff.manage',
    'settings.manage',
    'audit.view',
  ]),
  admin: new Set<Permission>([
    'admin.access',
    'analytics.view_full',
    'analytics.view_own',
    'analytics.export',
    'members.view_all',
    'members.view_lookup',
    'members.create_cash',
    'members.create_pending',
    'members.edit',
    'members.suspend',
    'members.renew',
    'payments.view_all',
    'payments.view_own_collected',
    'payments.cash_confirm',
    'payments.cash_upgrade',
    'payments.cash_reject',
    'payments.reverse_refund',
    'partners.view_manage',
    'partners.create_edit',
    'services.create_edit',
    'verify.qr',
    'verify.history_all',
    'staff.view',
    'audit.view',
  ]),
  employee: new Set<Permission>([
    'admin.access',
    'analytics.view_own',
    'members.view_lookup',
    'members.create_cash',
    'members.create_pending',
    'members.renew',
    'payments.view_own_collected',
    'payments.cash_upgrade',
    'verify.qr',
  ]),
  receptionist: new Set<Permission>([
    'admin.access',
    'analytics.view_own',
    'members.view_lookup',
    'members.create_cash',
    'members.create_pending',
    'payments.view_own_collected',
    'payments.cash_upgrade',
    'verify.qr',
  ]),
  partner: new Set<Permission>([
    'partner.portal',
    'verify.qr',
    'verify.history_partner',
  ]),
  member: new Set<Permission>([
    'member.portal',
  ]),
};

export function hasPermission(role: UserRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function getPermissionsForRole(role: UserRole): Permission[] {
  return Array.from(ROLE_PERMISSIONS[role] ?? []);
}

export function getRoleLabel(role: UserRole): string {
  const labels: Record<UserRole, string> = {
    super_admin: 'Super Administrator',
    admin: 'Administrator',
    employee: 'Employee',
    receptionist: 'Receptionist',
    partner: 'Partner Representative',
    member: 'Member',
  };
  return labels[role] ?? role;
}

export function getHomeRouteForRole(role: UserRole): string {
  switch (role) {
    case 'super_admin':
    case 'admin':
    case 'employee':
    case 'receptionist':
      return '/admin';
    case 'partner':
      return '/partner';
    case 'member':
    default:
      return '/member';
  }
}

export const ALL_ROLES: UserRole[] = [
  'super_admin',
  'admin',
  'employee',
  'receptionist',
  'partner',
  'member',
];

export const STAFF_ROLES: UserRole[] = [
  'super_admin',
  'admin',
  'employee',
  'receptionist',
];
