import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateRoleCode,
  generateSequentialRoleCode,
  generateTemporaryPassword,
  getRoleHomePath,
  isAccountApproved,
  isAccountBlocked,
  isAccountPending,
  isAccountRejected,
  isRouteAllowedForRole,
  isRouteStatusAuthorized,
  normalizeUserProfile,
  resolveLoginEmail,
  validateSelfRegistration,
  validateStaffProvision,
  validateStudentRegistration,
} from './auth';

test('generateRoleCode prefixes STF- or ECO- with 6 safe alphanumeric characters', () => {
  const seed = new Uint8Array([0, 1, 2, 3, 4, 5]);
  const staffId = generateRoleCode('staff', seed);
  const collectorId = generateRoleCode('collector', seed);

  assert.match(staffId, /^STF-[A-Z0-9]{6}$/);
  assert.match(collectorId, /^ECO-[A-Z0-9]{6}$/);
});

test('generateSequentialRoleCode increments STF-001 and ECO-001 deterministically', () => {
  assert.equal(generateSequentialRoleCode('staff', []), 'STF-001');
  assert.equal(
    generateSequentialRoleCode('staff', ['STF-001', 'STF-004', 'STF-DEMO01']),
    'STF-005'
  );
  assert.equal(generateSequentialRoleCode('collector', []), 'ECO-001');
  assert.equal(
    generateSequentialRoleCode('collector', ['ECO-001', 'ECO-002', 'COL-99']),
    'ECO-003'
  );
});

test('generateTemporaryPassword enforces complexity and minimum 12 char length', () => {
  const seed = new Uint8Array(12).map((_, idx) => idx * 17 + 3);
  const pw = generateTemporaryPassword(12, seed);

  assert.equal(pw.length, 12);
  assert.match(pw, /[A-Z]/);
  assert.match(pw, /[a-z]/);
  assert.match(pw, /[0-9]/);
  assert.match(pw, /[!@#$%&*]/);
});

test('resolveLoginEmail supports direct emails and generated staff/collector IDs', () => {
  assert.equal(
    resolveLoginEmail('STF-001', 'staff'),
    'stf-001@staff.mealo.app'
  );
  assert.equal(
    resolveLoginEmail('ECO-002', 'collector'),
    'eco-002@collector.mealo.app'
  );
  assert.equal(
    resolveLoginEmail('COL-99XY22', 'collector'),
    'col-99xy22@collector.mealo.app'
  );
  assert.equal(
    resolveLoginEmail('Chef.Rohan@College.edu', 'staff'),
    'chef.rohan@college.edu'
  );
});

test('role home routing, approval status helpers, and route access enforcement isolate portals strictly', () => {
  assert.equal(getRoleHomePath('student'), '/student');
  assert.equal(getRoleHomePath('staff'), '/staff');
  assert.equal(getRoleHomePath('collector'), '/collector');
  assert.equal(getRoleHomePath('admin'), '/admin');

  assert.equal(isRouteAllowedForRole('student', '/student'), true);
  assert.equal(isRouteAllowedForRole('student', '/admin'), false);
  assert.equal(isRouteAllowedForRole('staff', '/staff/queue'), true);
  assert.equal(isRouteAllowedForRole('staff', '/collector'), false);
  assert.equal(isRouteAllowedForRole('collector', '/collector'), true);
  assert.equal(isRouteAllowedForRole('admin', '/admin'), true);
  assert.equal(isRouteAllowedForRole(null, '/student'), false);

  assert.equal(isAccountApproved('approved'), true);
  assert.equal(isAccountApproved('ACTIVE'), true);
  assert.equal(isAccountPending('pending'), true);
  assert.equal(isAccountPending('PENDING'), true);
  assert.equal(isAccountRejected('rejected'), true);
  assert.equal(isAccountBlocked('blocked'), true);

  assert.equal(isRouteStatusAuthorized('staff', 'pending', '/staff'), false);
  assert.equal(isRouteStatusAuthorized('staff', 'approved', '/staff'), true);
  assert.equal(isRouteStatusAuthorized('collector', 'pending', '/collector'), false);
  assert.equal(isRouteStatusAuthorized('collector', 'approved', '/collector'), true);
  assert.equal(isRouteStatusAuthorized('student', 'approved', '/student'), true);
  assert.equal(isRouteStatusAuthorized('student', 'ACTIVE', '/student'), true);
  assert.equal(isRouteStatusAuthorized('admin', 'ACTIVE', '/admin'), true);
  assert.equal(isRouteStatusAuthorized('student', 'blocked', '/student'), false);
});

test('validateSelfRegistration allows only student/staff/collector and blocks admin', () => {
  const adminAttempt = validateSelfRegistration({
    role: 'admin' as unknown as 'student',
    name: 'Test Admin',
    email: 'test@campus.edu',
    phone: '9876543210',
    shift: 1,
    collegeId: 'ADM123',
    password: 'Password!123',
  });
  assert.equal(adminAttempt.valid, false);
  assert.ok(adminAttempt.errors.role);

  const staffOk = validateSelfRegistration({
    role: 'staff',
    name: 'Ramesh Verma',
    email: 'ramesh@campus.edu',
    phone: '9876543210',
    shift: 1,
    departmentOrZone: 'Main Kitchen Counter',
    password: 'Password!123',
  });
  assert.equal(staffOk.valid, true);

  const collectorOk = validateSelfRegistration({
    role: 'collector',
    name: 'Suresh Patel',
    email: 'suresh@campus.edu',
    phone: '9876543211',
    shift: 2,
    departmentOrZone: 'North Compost Yard',
    password: 'Password!123',
  });
  assert.equal(collectorOk.valid, true);
});

test('validateStudentRegistration verifies name, collegeId, email, shift 1/2, phone, and password', () => {
  const ok = validateStudentRegistration({
    name: 'Aarav Sharma',
    collegeId: '2024CSE104',
    email: 'aarav@campus.edu',
    shift: 1,
    phone: '9876543210',
    password: 'Password!123',
  });
  assert.equal(ok.valid, true);

  const bad = validateStudentRegistration({
    name: 'A',
    collegeId: '??',
    email: 'not-an-email',
    shift: 3 as unknown as 1,
    phone: '123',
    password: 'short',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.name);
  assert.ok(bad.errors.collegeId);
  assert.ok(bad.errors.email);
  assert.ok(bad.errors.shift);
  assert.ok(bad.errors.phone);
  assert.ok(bad.errors.password);
});

test('validateStaffProvision validates staff/collector creation fields', () => {
  const ok = validateStaffProvision({
    role: 'collector',
    name: 'Ramesh Verma',
    departmentOrZone: 'Compost Zone A',
    shift: 2,
    email: '',
    tempPassword: 'TempPass!123',
    requireTempPassword: true,
  });
  assert.equal(ok.valid, true);

  const bad = validateStaffProvision({
    role: 'staff',
    name: 'R',
    departmentOrZone: '',
    shift: 1,
    email: 'bad-email',
    tempPassword: '123',
    requireTempPassword: true,
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.name);
  assert.ok(bad.errors.departmentOrZone);
  assert.ok(bad.errors.email);
  assert.ok(bad.errors.tempPassword);
});

test('normalizeUserProfile hydrates partial manually created admin documents with uid and safe defaults', () => {
  const adminProfile = normalizeUserProfile(
    { role: 'admin', status: 'approved' },
    'admin-uid-123',
    {
      uid: 'admin-uid-123',
      email: 'admin@college.edu',
      displayName: null,
    }
  );

  assert.equal(adminProfile.uid, 'admin-uid-123');
  assert.equal(adminProfile.role, 'admin');
  assert.equal(adminProfile.status, 'approved');
  assert.equal(adminProfile.email, 'admin@college.edu');
  assert.equal(adminProfile.displayName, 'Campus Admin');
  assert.equal(adminProfile.preferredLang, 'en');

  const directoryFallback = normalizeUserProfile(
    { role: 'admin', status: 'approved' },
    'dir-admin-1'
  );
  assert.equal(directoryFallback.uid, 'dir-admin-1');
  assert.equal(directoryFallback.displayName, 'Campus Admin');
  assert.equal(directoryFallback.preferredLang, 'en');
});
