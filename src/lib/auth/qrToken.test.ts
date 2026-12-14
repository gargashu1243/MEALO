import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateUniqueTokenNumber,
  signQrToken,
  verifyQrToken,
} from './qrToken';

test('generateUniqueTokenNumber produces Mealo token format', () => {
  const token = generateUniqueTokenNumber(new Date('2026-12-09T10:00:00Z'));
  assert.match(token, /^ML-\d{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
});

test('signQrToken and verifyQrToken validate HMAC integrity for INSTANT and ADVANCE orders and reject tampering', async () => {
  const secret = 'test-mealo-qr-hmac-secret-32-chars';
  const signedAdvance = await signQrToken(
    {
      orderId: 'ord-1234567890abcdef',
      userId: 'stu-uid-001',
      tokenNumber: 'ML-1209-ABCDEF',
      mode: 'ADVANCE',
      iat: 1765274400,
    },
    secret
  );

  assert.ok(signedAdvance.length <= 256);

  const verifiedAdvance = await verifyQrToken(signedAdvance, secret);
  assert.ok(verifiedAdvance);
  assert.equal(verifiedAdvance.orderId, 'ord-1234567890abcdef');
  assert.equal(verifiedAdvance.mode, 'ADVANCE');

  const signedInstant = await signQrToken(
    {
      orderId: 'ord-abcdef1234567890',
      userId: 'stu-uid-002',
      tokenNumber: 'ML-1209-XYZ234',
      mode: 'INSTANT',
      iat: 1765274410,
    },
    secret
  );
  const verifiedInstant = await verifyQrToken(signedInstant, secret);
  assert.ok(verifiedInstant);
  assert.equal(verifiedInstant.mode, 'INSTANT');

  const tampered = `${signedAdvance.slice(0, -2)}zz`;
  assert.equal(await verifyQrToken(tampered, secret), null);
  assert.equal(await verifyQrToken(signedAdvance, 'wrong-secret-value'), null);
});
