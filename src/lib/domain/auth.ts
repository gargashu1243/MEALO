import type { UserRole } from '@/types/firestore';

export type CampusShift = 1 | 2;

export interface StudentRegistrationInput {
  name: string;
  collegeId: string;
  email: string;
  shift: CampusShift;
  phone: string;
  password?: string;
  requirePassword?: boolean;
}

export interface StaffProvisionInput {
  role: 'staff' | 'collector';
  name: string;
  departmentOrZone: string;
  shift: CampusShift;
  email?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLLEGE_ID_RE = /^[A-Za-z0-9\-_]{3,32}$/;
const PHONE_RE = /^\+?[0-9]{10,15}$/;

export function getRoleHomePath(role: UserRole): string {
  switch (role) {
    case 'admin':
      return '/admin';
    case 'staff':
      return '/staff';
    case 'collector':
      return '/collector';
    case 'student':
    default:
      return '/student';
  }
}

export function isRouteAllowedForRole(
  role: UserRole | null | undefined,
  pathname: string
): boolean {
  if (!role) return false;
  if (pathname === '/student' || pathname.startsWith('/student/')) {
    return role === 'student';
  }
  if (pathname === '/staff' || pathname.startsWith('/staff/')) {
    return role === 'staff';
  }
  if (pathname === '/collector' || pathname.startsWith('/collector/')) {
    return role === 'collector';
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return role === 'admin';
  }
  return true;
}

export function getProtectedPrefixRole(pathname: string): UserRole | null {
  if (pathname === '/student' || pathname.startsWith('/student/')) {
    return 'student';
  }
  if (pathname === '/staff' || pathname.startsWith('/staff/')) {
    return 'staff';
  }
  if (pathname === '/collector' || pathname.startsWith('/collector/')) {
    return 'collector';
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return 'admin';
  }
  return null;
}

export function generateRoleCode(
  role: 'staff' | 'collector',
  randomBytes?: Uint8Array
): string {
  const prefix = role === 'staff' ? 'STF' : 'COL';
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes =
    randomBytes && randomBytes.length >= 6
      ? randomBytes
      : globalThis.crypto.getRandomValues(new Uint8Array(6));

  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `${prefix}-${suffix}`;
}

export function generateTemporaryPassword(
  length = 12,
  randomBytes?: Uint8Array
): string {
  const safeLen = Math.max(12, Math.min(32, length));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const bytes =
    randomBytes && randomBytes.length >= safeLen
      ? randomBytes
      : globalThis.crypto.getRandomValues(new Uint8Array(safeLen));

  const chars: string[] = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];

  for (let i = 4; i < safeLen; i++) {
    chars.push(all[bytes[i] % all.length]);
  }

  // Deterministic shuffle using bytes so the first 4 positions are not fixed
  for (let i = chars.length - 1; i > 0; i--) {
    const j = bytes[i % bytes.length] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export function resolveLoginEmail(
  identifier: string,
  selectedRole: UserRole
): string {
  const trimmed = identifier.trim();
  if (!trimmed) return '';
  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }
  const normalizedCode = trimmed.toLowerCase().replace(/[^a-z0-9\-]/g, '');
  if (!normalizedCode) return '';
  if (selectedRole === 'staff' || normalizedCode.startsWith('stf-')) {
    return `${normalizedCode}@staff.mealo.app`;
  }
  if (selectedRole === 'collector' || normalizedCode.startsWith('col-')) {
    return `${normalizedCode}@collector.mealo.app`;
  }
  return trimmed.toLowerCase();
}

export function validateStudentRegistration(
  input: StudentRegistrationInput
): ValidationResult {
  const errors: Record<string, string> = {};
  const name = input.name.trim();
  const collegeId = input.collegeId.trim();
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim().replace(/[\s\-()]/g, '');

  if (name.length < 2 || name.length > 80) {
    errors.name = 'Full name must be between 2 and 80 characters.';
  }
  if (!COLLEGE_ID_RE.test(collegeId)) {
    errors.collegeId =
      'College ID must be 3–32 letters, numbers, dashes, or underscores.';
  }
  if (!EMAIL_RE.test(email) || email.length > 254) {
    errors.email = 'Enter a valid college email address.';
  }
  if (input.shift !== 1 && input.shift !== 2) {
    errors.shift = 'Select Shift 1 or Shift 2.';
  }
  if (!PHONE_RE.test(phone)) {
    errors.phone = 'Enter a valid 10–15 digit phone number.';
  }
  if (input.requirePassword !== false) {
    const pw = input.password ?? '';
    if (pw.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateStaffProvision(
  input: StaffProvisionInput
): ValidationResult {
  const errors: Record<string, string> = {};
  const name = input.name.trim();
  const dept = input.departmentOrZone.trim();
  const email = input.email?.trim().toLowerCase() ?? '';

  if (input.role !== 'staff' && input.role !== 'collector') {
    errors.role = 'Role must be Kitchen Staff or Eco Collector.';
  }
  if (name.length < 2 || name.length > 80) {
    errors.name = 'Name must be between 2 and 80 characters.';
  }
  if (dept.length < 2 || dept.length > 64) {
    errors.departmentOrZone =
      'Counter / zone must be between 2 and 64 characters.';
  }
  if (input.shift !== 1 && input.shift !== 2) {
    errors.shift = 'Select Shift 1 or Shift 2.';
  }
  if (email && (!EMAIL_RE.test(email) || email.length > 254)) {
    errors.email = 'Provide a valid email address or leave blank to auto-generate.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
