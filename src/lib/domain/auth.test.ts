import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateRoleCode,
  generateTemporaryPassword,
  getRoleHomePath,
  isRouteAllowedForRole,
  resolveLoginEmail,
  validateStaffProvision,
  validateStudentRegistration,
} from './auth';

test('generateRoleCode prefixes STF- or COL- with 6 safe alphanumeric characters', () => {
  const seed = new Uint8Array([0, 1, 2, 3, 4, 5]);
  const staffId = generateRoleCode('staff', seed);
  const collectorId = generateRoleCode('collector', seed);

  assert.match(staffId, /^STF-[A-Z0-9]{6}$/);
  assert.match(collectorId, /^COL-[A-Z0-9]{6}$/);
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
    resolveLoginEmail('STF-AB12CD', 'staff'),
    'stf-ab12cd@staff.mealo.app'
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

test('role home routing and route access enforcement isolate portals strictly', () => {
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
  });
  assert.equal(ok.valid, true);

  const bad = validateStaffProvision({
    role: 'staff',
    name: 'R',
    departmentOrZone: '',
    shift: 1,
    email: 'bad-email',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.name);
  assert.ok(bad.errors.departmentOrZone);
  assert.ok(bad.errors.email);
});
