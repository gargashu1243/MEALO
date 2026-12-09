import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canRetryPushEvent,
  DEFAULT_NOTIFICATION_TEMPLATES,
  enforceMandatoryPreferences,
  evaluateWasteWeightMismatch,
  getPushRetryDelayMs,
  isEventEnabledForUser,
  isMandatoryNotificationEvent,
  MAX_PUSH_RETRY_ATTEMPTS,
  NOTIFICATION_EVENT_TYPES,
  renderBilingualNotification,
} from './notifications';

test('defines all 12 required Phase 7 notification events with bilingual templates', () => {
  assert.equal(NOTIFICATION_EVENT_TYPES.length, 12);
  for (const evt of NOTIFICATION_EVENT_TYPES) {
    const tpl = DEFAULT_NOTIFICATION_TEMPLATES[evt];
    assert.ok(tpl.titleEn.length > 0, `Missing EN title for ${evt}`);
    assert.ok(tpl.titleHi.length > 0, `Missing HI title for ${evt}`);
    assert.ok(tpl.bodyEn.length > 0, `Missing EN body for ${evt}`);
    assert.ok(tpl.bodyHi.length > 0, `Missing HI body for ${evt}`);
  }
});

test('READY and CANCELLED_REFUND cannot be disabled even when user tries to disable all events', () => {
  assert.equal(isMandatoryNotificationEvent('READY'), true);
  assert.equal(isMandatoryNotificationEvent('CANCELLED_REFUND'), true);
  assert.equal(isMandatoryNotificationEvent('PLACED'), false);

  const sanitized = enforceMandatoryPreferences({
    PLACED: false,
    READY: false,
    CANCELLED_REFUND: false,
    DELAY: false,
  });

  assert.equal(sanitized.PLACED, false);
  assert.equal(sanitized.DELAY, false);
  assert.equal(sanitized.READY, true);
  assert.equal(sanitized.CANCELLED_REFUND, true);

  assert.equal(isEventEnabledForUser('READY', { READY: false }), true);
  assert.equal(
    isEventEnabledForUser('CANCELLED_REFUND', { CANCELLED_REFUND: false }),
    true
  );
  assert.equal(isEventEnabledForUser('PLACED', { PLACED: false }), false);
});

test('renders bilingual notification templates with custom overrides and variable interpolation', () => {
  const rendered = renderBilingualNotification({
    eventType: 'DELAY',
    variables: {
      tokenNumber: 'ML-1209-AB12',
      delayMinutes: 10,
      etaText: '12:55 PM',
    },
    customTemplate: {
      titleEn: 'Heads up! {{tokenNumber}} +{{delayMinutes}}m',
      titleHi: 'ध्यान दें! {{tokenNumber}} +{{delayMinutes}} मिनट',
    },
  });

  assert.equal(rendered.titleEn, 'Heads up! ML-1209-AB12 +10m');
  assert.equal(rendered.titleHi, 'ध्यान दें! ML-1209-AB12 +10 मिनट');
  assert.ok(rendered.bodyEn.includes('+10'));
  assert.ok(rendered.bodyEn.includes('12:55 PM'));
});

test('evaluates waste weight mismatch accurately', () => {
  const minorVariance = evaluateWasteWeightMismatch({
    estimatedKg: 10,
    collectedKg: 10.8,
  });
  assert.equal(minorVariance.isMismatch, false);

  const majorVariance = evaluateWasteWeightMismatch({
    estimatedKg: 10,
    collectedKg: 6.5,
  });
  assert.equal(majorVariance.isMismatch, true);
  assert.equal(majorVariance.varianceKg, 3.5);
  assert.equal(majorVariance.variancePercent, 35);
});

test('push retry logic caps at 3 retries with monotonic backoff', () => {
  assert.equal(MAX_PUSH_RETRY_ATTEMPTS, 3);
  assert.ok(getPushRetryDelayMs(1) < getPushRetryDelayMs(2));
  assert.ok(getPushRetryDelayMs(2) < getPushRetryDelayMs(3));

  assert.equal(
    canRetryPushEvent({ deliveryStatus: 'RETRYING', retryCount: 2 }),
    true
  );
  assert.equal(
    canRetryPushEvent({ deliveryStatus: 'FAILED', retryCount: 3 }),
    false
  );
  assert.equal(
    canRetryPushEvent({ deliveryStatus: 'SENT', retryCount: 1 }),
    false
  );
});
