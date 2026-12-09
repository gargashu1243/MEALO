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

test('signQrToken and verifyQrToken validate HMAC integrity and reject tampering', async () => {
  const secret = 'test-mealo-qr-hmac-secret-32-chars';
  const signed = await signQrToken(
    {
      orderId: 'ord-1234567890abcdef',
      userId: 'stu-uid-001',
      tokenNumber: 'ML-1209-ABCDEF',
      mode: 'PRE_ORDER',
      slotId: '2026-12-09_1030',
      iat: 1765274400,
    },
    secret
  );

  assert.ok(signed.length <= 256);

  const verified = await verifyQrToken(signed, secret);
  assert.ok(verified);
  assert.equal(verified.orderId, 'ord-1234567890abcdef');
  assert.equal(verified.mode, 'PRE_ORDER');
  assert.equal(verified.slotId, '2026-12-09_1030');

  const tampered = `${signed.slice(0, -2)}zz`;
  assert.equal(await verifyQrToken(tampered, secret), null);
  assert.equal(await verifyQrToken(signed, 'wrong-secret-value'), null);
});
