import test from 'node:test';
import assert from 'node:assert/strict';
import { signSessionToken, verifySessionToken } from './sessionToken';

const SECRET = 'test-mealo-session-secret-key-for-unit-tests';

test('signSessionToken and verifySessionToken accept valid non-expired token', async () => {
  const token = await signSessionToken(
    {
      uid: 'uid-123',
      role: 'admin',
      status: 'ACTIVE',
      email: 'gargashu148@gmail.com',
      exp: 2000,
    },
    SECRET
  );

  const verified = await verifySessionToken(token, SECRET, 1500);
  assert.ok(verified);
  assert.equal(verified.uid, 'uid-123');
  assert.equal(verified.role, 'admin');
  assert.equal(verified.status, 'ACTIVE');
});

test('verifySessionToken rejects tampered payload or wrong secret or expired token', async () => {
  const token = await signSessionToken(
    {
      uid: 'uid-123',
      role: 'student',
      status: 'ACTIVE',
      email: 'student@campus.edu',
      exp: 2000,
    },
    SECRET
  );

  // Tampered role
  const [payloadB64, sigB64] = token.split('.');
  const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  parsed.role = 'admin';
  const tamperedToken = `${Buffer.from(JSON.stringify(parsed)).toString('base64url')}.${sigB64}`;

  assert.equal(await verifySessionToken(tamperedToken, SECRET, 1500), null);
  assert.equal(await verifySessionToken(token, 'wrong-secret', 1500), null);
  assert.equal(await verifySessionToken(token, SECRET, 2500), null);
});
