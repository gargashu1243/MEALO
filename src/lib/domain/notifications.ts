export type NotificationEventType =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'PICKUP_REMINDER_10M'
  | 'PICKED_UP'
  | 'CANCELLED_REFUND'
  | 'ITEM_UNAVAILABLE'
  | 'DELAY'
  | 'WASTE_PICKUP'
  | 'WASTE_RECEIVED'
  | 'WEIGHT_MISMATCH'
  | 'ACCOUNT_APPROVED'
  | 'ACCOUNT_REJECTED';

export type NotificationTargetRole =
  | 'user'
  | 'staff'
  | 'collector'
  | 'admin'
  | 'student_broadcast';

export type NotificationDeliveryStatus =
  | 'PENDING'
  | 'RETRYING'
  | 'SENT'
  | 'FAILED'
  | 'SKIPPED_DISABLED';

export const NOTIFICATION_EVENT_TYPES: readonly NotificationEventType[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'PICKUP_REMINDER_10M',
  'PICKED_UP',
  'CANCELLED_REFUND',
  'ITEM_UNAVAILABLE',
  'DELAY',
  'WASTE_PICKUP',
  'WASTE_RECEIVED',
  'WEIGHT_MISMATCH',
  'ACCOUNT_APPROVED',
  'ACCOUNT_REJECTED',
] as const;

export const MANDATORY_NOTIFICATION_EVENTS: readonly NotificationEventType[] = [
  'READY',
  'CANCELLED_REFUND',
] as const;

export const MAX_PUSH_RETRY_ATTEMPTS = 3;

export interface NotificationTemplateDefaults {
  eventType: NotificationEventType;
  labelEn: string;
  labelHi: string;
  descriptionEn: string;
  descriptionHi: string;
  mandatory: boolean;
  defaultTargetRole: NotificationTargetRole;
  placeholders: string[];
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
}

export const DEFAULT_NOTIFICATION_TEMPLATES: Record<
  NotificationEventType,
  NotificationTemplateDefaults
> = {
  PLACED: {
    eventType: 'PLACED',
    labelEn: 'Order Placed',
    labelHi: 'ऑर्डर दर्ज',
    descriptionEn: 'Sent immediately when an instant or advance order is confirmed.',
    descriptionHi: 'तुरंत या अग्रिम ऑर्डर कन्फर्म होते ही भेजा जाता है।',
    mandatory: false,
    defaultTargetRole: 'user',
    placeholders: ['tokenNumber', 'mode', 'totalAmount', 'etaText'],
    titleEn: 'Order {{tokenNumber}} Placed',
    titleHi: 'ऑर्डर {{tokenNumber}} दर्ज हो गया',
    bodyEn:
      'Your {{mode}} order (₹{{totalAmount}}) is confirmed. {{etaText}}',
    bodyHi:
      'आपका {{mode}} ऑर्डर (₹{{totalAmount}}) कन्फर्म है। {{etaText}}',
  },
  ACCEPTED: {
    eventType: 'ACCEPTED',
    labelEn: 'Order Accepted',
    labelHi: 'ऑर्डर स्वीकृत',
    descriptionEn: 'Sent when kitchen staff accepts the order into the batch queue.',
    descriptionHi: 'जब रसोई स्टाफ ऑर्डर को बैच कतार में स्वीकार करता है।',
    mandatory: false,
    defaultTargetRole: 'user',
    placeholders: ['tokenNumber', 'etaText'],
    titleEn: 'Kitchen Accepted {{tokenNumber}}',
    titleHi: 'रसोई ने {{tokenNumber}} स्वीकार किया',
    bodyEn:
      'Staff confirmed your order in the kitchen schedule. {{etaText}}',
    bodyHi: 'स्टाफ ने आपका ऑर्डर शेड्यूल में जोड़ लिया है। {{etaText}}',
  },
  PREPARING: {
    eventType: 'PREPARING',
    labelEn: 'Preparing Meal',
    labelHi: 'भोजन तैयार हो रहा है',
    descriptionEn: 'Sent when your cooking batch starts at the counter.',
    descriptionHi: 'जब आपका कुकिंग बैच रसोई में शुरू होता है।',
    mandatory: false,
    defaultTargetRole: 'user',
    placeholders: ['tokenNumber', 'itemName'],
    titleEn: 'Cooking Started · {{tokenNumber}}',
    titleHi: 'तैयारी शुरू · {{tokenNumber}}',
    bodyEn: 'Your meal ({{itemName}}) is now actively being prepared.',
    bodyHi: 'आपका भोजन ({{itemName}}) अभी रसोई में बन रहा है।',
  },
  READY: {
    eventType: 'READY',
    labelEn: 'Order Ready (Mandatory)',
    labelHi: 'ऑर्डर तैयार (अनिवार्य)',
    descriptionEn:
      'Mandatory alert when meal is ready on the pickup counter. Cannot be disabled.',
    descriptionHi:
      'पिकअप काउंटर पर भोजन तैयार होने की अनिवार्य सूचना। इसे बंद नहीं किया जा सकता।',
    mandatory: true,
    defaultTargetRole: 'user',
    placeholders: ['tokenNumber', 'slotTime'],
    titleEn: 'Token {{tokenNumber}} is READY!',
    titleHi: 'टोकन {{tokenNumber}} तैयार है!',
    bodyEn:
      'Collect at the pickup counter within 20 minutes ({{slotTime}}) before token expiry.',
    bodyHi:
      'टोकन समाप्त होने से पहले 20 मिनट ({{slotTime}}) के भीतर काउंटर से प्राप्त करें।',
  },
  PICKUP_REMINDER_10M: {
    eventType: 'PICKUP_REMINDER_10M',
    labelEn: '10-Min Pickup Reminder',
    labelHi: '10-मिनट पिकअप रिमाइंडर',
    descriptionEn:
      'Sent 10 minutes before your scheduled advance pickup time.',
    descriptionHi:
      'आपके निर्धारित अग्रिम पिकअप समय से 10 मिनट पहले भेजा जाता है।',
    mandatory: false,
    defaultTargetRole: 'user',
    placeholders: ['tokenNumber', 'slotTime'],
    titleEn: '10-Min Pickup Reminder · {{tokenNumber}}',
    titleHi: '10-मिनट पिकअप रिमाइंडर · {{tokenNumber}}',
    bodyEn:
      'Your advance pickup ({{slotTime}}) is in ~10 minutes. Head near the canteen counter.',
    bodyHi:
      'आपका अग्रिम पिकअप समय ({{slotTime}}) लगभग 10 मिनट में है। कैंटीन काउंटर के पास पहुँचें।',
  },
  PICKED_UP: {
    eventType: 'PICKED_UP',
    labelEn: 'Order Picked Up',
    labelHi: 'ऑर्डर प्राप्त हुआ',
    descriptionEn: 'Sent when QR handover completes at the counter.',
    descriptionHi: 'काउंटर पर QR सत्यापन के बाद भोजन सौंपे जाने पर।',
    mandatory: false,
    defaultTargetRole: 'user',
    placeholders: ['tokenNumber'],
    titleEn: 'Order {{tokenNumber}} Picked Up',
    titleHi: 'ऑर्डर {{tokenNumber}} प्राप्त हुआ',
    bodyEn:
      'Handover verified at counter. Enjoy your fresh meal and sort any scraps into compost bins!',
    bodyHi:
      'काउंटर पर हैंडओवर सत्यापित हुआ। ताज़ा भोजन का आनंद लें और अपशिष्ट कम्पोस्ट बिन में डालें!',
  },
  CANCELLED_REFUND: {
    eventType: 'CANCELLED_REFUND',
    labelEn: 'Cancelled & Refund (Mandatory)',
    labelHi: 'रद्द व रिफंड (अनिवार्य)',
    descriptionEn:
      'Mandatory confirmation of order cancellation and instant wallet refund. Cannot be disabled.',
    descriptionHi:
      'ऑर्डर रद्द होने और तुरंत वॉलेट रिफंड की अनिवार्य सूचना। इसे बंद नहीं किया जा सकता।',
    mandatory: true,
    defaultTargetRole: 'user',
    placeholders: ['tokenNumber', 'refundAmount', 'reason'],
    titleEn: 'Order {{tokenNumber}} Cancelled · ₹{{refundAmount}} Refunded',
    titleHi: 'ऑर्डर {{tokenNumber}} रद्द · ₹{{refundAmount}} रिफंड',
    bodyEn:
      'Reason: {{reason}}. ₹{{refundAmount}} refund status updated in your Campus Wallet.',
    bodyHi:
      'कारण: {{reason}}। ₹{{refundAmount}} रिफंड स्थिति आपके कैंपस वॉलेट में अपडेट की गई।',
  },
  ITEM_UNAVAILABLE: {
    eventType: 'ITEM_UNAVAILABLE',
    labelEn: 'Item Unavailable Alert',
    labelHi: 'व्यंजन अनुपलब्ध सूचना',
    descriptionEn:
      'Broadcast when kitchen staff marks a dish unavailable for upcoming orders.',
    descriptionHi:
      'जब रसोई स्टाफ किसी व्यंजन को नए ऑर्डर के लिए अनुपलब्ध करता है।',
    mandatory: false,
    defaultTargetRole: 'student_broadcast',
    placeholders: ['itemName', 'slotTime'],
    titleEn: '{{itemName}} Marked Unavailable',
    titleHi: '{{itemName}} अभी अनुपलब्ध है',
    bodyEn:
      'Kitchen marked {{itemName}} unavailable ({{slotTime}}). Existing active orders remain unaffected.',
    bodyHi:
      'रसोई ने {{itemName}} को अनुपलब्ध किया है ({{slotTime}})। मौजूदा सक्रिय ऑर्डर प्रभावित नहीं होंगे।',
  },
  DELAY: {
    eventType: 'DELAY',
    labelEn: 'Kitchen Delay Update',
    labelHi: 'रसोई देरी सूचना',
    descriptionEn:
      'Sent when kitchen staff adds +5 or +10 minutes to order preparation ETA.',
    descriptionHi: 'जब रसोई स्टाफ ऑर्डर के समय में +5 या +10 मिनट की देरी जोड़ता है।',
    mandatory: false,
    defaultTargetRole: 'user',
    placeholders: ['tokenNumber', 'delayMinutes', 'etaText'],
    titleEn: 'Token {{tokenNumber}} Delayed +{{delayMinutes}}m',
    titleHi: 'टोकन {{tokenNumber}} में +{{delayMinutes}} मिनट की देरी',
    bodyEn:
      'Kitchen extended prep time by +{{delayMinutes}} minutes. Updated window: {{etaText}}',
    bodyHi:
      'रसोई ने तैयारी समय +{{delayMinutes}} मिनट बढ़ाया है। नया समय: {{etaText}}',
  },
  WASTE_PICKUP: {
    eventType: 'WASTE_PICKUP',
    labelEn: 'Waste Pickup Requested',
    labelHi: 'अपशिष्ट पिकअप अनुरोध',
    descriptionEn:
      'Dispatched to Eco Collectors and Admins when kitchen requests bin/greywater collection.',
    descriptionHi:
      'जब रसोई स्टाफ इको कलेक्टर से अपशिष्ट और ग्रेवाटर पिकअप का अनुरोध करता है।',
    mandatory: false,
    defaultTargetRole: 'collector',
    placeholders: ['foodWasteKg', 'wastewaterLitres', 'shift'],
    titleEn: 'New Waste Pickup · Shift {{shift}}',
    titleHi: 'नया अपशिष्ट पिकअप · शिफ्ट {{shift}}',
    bodyEn:
      'Kitchen requested pickup: ~{{foodWasteKg}} kg food waste & {{wastewaterLitres}} L wastewater.',
    bodyHi:
      'रसोई ने पिकअप मांगा है: ~{{foodWasteKg}} किग्रा अपशिष्ट व {{wastewaterLitres}} लीटर ग्रेवाटर।',
  },
  WASTE_RECEIVED: {
    eventType: 'WASTE_RECEIVED',
    labelEn: 'Waste Received by Collector',
    labelHi: 'कलेक्टर द्वारा अपशिष्ट प्राप्त',
    descriptionEn:
      'Sent to Kitchen Staff and Admin when an Eco Collector confirms collection.',
    descriptionHi:
      'जब इको कलेक्टर पिकअप संग्रह और वज़न सत्यापन पूरा करता है।',
    mandatory: false,
    defaultTargetRole: 'staff',
    placeholders: ['collectedWeightKg', 'collectedLitres', 'collectorName'],
    titleEn: 'Waste Collected · {{collectedWeightKg}} kg Logged',
    titleHi: 'अपशिष्ट संग्रह पूर्ण · {{collectedWeightKg}} किग्रा',
    bodyEn:
      '{{collectorName}} collected {{collectedWeightKg}} kg food waste and {{collectedLitres}} L wastewater.',
    bodyHi:
      '{{collectorName}} ने {{collectedWeightKg}} किग्रा अपशिष्ट और {{collectedLitres}} लीटर जल प्राप्त किया।',
  },
  WEIGHT_MISMATCH: {
    eventType: 'WEIGHT_MISMATCH',
    labelEn: 'Waste Weight Mismatch Alert',
    labelHi: 'अपशिष्ट वज़न अंतर चेतावनी',
    descriptionEn:
      'High-priority alert to Admin & Staff when weighed collection differs materially from kitchen estimate.',
    descriptionHi:
      'जब अनुमानित और तौले गए अपशिष्ट वज़न में बड़ा अंतर पाया जाता है।',
    mandatory: false,
    defaultTargetRole: 'admin',
    placeholders: [
      'estimatedWeightKg',
      'collectedWeightKg',
      'varianceKg',
      'variancePercent',
    ],
    titleEn: 'Weight Mismatch Alert ({{varianceKg}} kg diff)',
    titleHi: 'वज़न अंतर चेतावनी ({{varianceKg}} किग्रा अंतर)',
    bodyEn:
      'Estimated {{estimatedWeightKg}} kg vs collected {{collectedWeightKg}} kg ({{variancePercent}}% variance). Review waste logs.',
    bodyHi:
      'अनुमानित {{estimatedWeightKg}} किग्रा बनाम प्राप्त {{collectedWeightKg}} किग्रा ({{variancePercent}}% अंतर)। लॉग की जांच करें।',
  },
  ACCOUNT_APPROVED: {
    eventType: 'ACCOUNT_APPROVED',
    labelEn: 'Account Approved',
    labelHi: 'खाता स्वीकृत',
    descriptionEn:
      'Sent when an administrator approves a pending Staff or Eco Collector account.',
    descriptionHi:
      'जब एडमिन लंबित स्टाफ या इको कलेक्टर खाते को स्वीकृत करता है।',
    mandatory: true,
    defaultTargetRole: 'user',
    placeholders: ['name', 'roleLabel', 'roleCode'],
    titleEn: 'Account Approved · {{roleCode}}',
    titleHi: 'खाता स्वीकृत · {{roleCode}}',
    bodyEn:
      'Welcome {{name}}! Your {{roleLabel}} account is approved with ID {{roleCode}}. Sign in to access your portal.',
    bodyHi:
      'स्वागत है {{name}}! आपका {{roleLabel}} खाता ID {{roleCode}} के साथ स्वीकृत है। पोर्टल खोलने के लिए साइन इन करें।',
  },
  ACCOUNT_REJECTED: {
    eventType: 'ACCOUNT_REJECTED',
    labelEn: 'Account Rejected',
    labelHi: 'खाता अस्वीकृत',
    descriptionEn:
      'Sent when an administrator rejects a pending Staff or Eco Collector registration.',
    descriptionHi:
      'जब एडमिन लंबित स्टाफ या इको कलेक्टर पंजीकरण को अस्वीकार करता है।',
    mandatory: true,
    defaultTargetRole: 'user',
    placeholders: ['name', 'roleLabel', 'reason'],
    titleEn: 'Account Registration Rejected',
    titleHi: 'खाता पंजीकरण अस्वीकृत',
    bodyEn:
      'Hello {{name}}, your {{roleLabel}} registration could not be approved: {{reason}}',
    bodyHi:
      'नमस्ते {{name}}, आपका {{roleLabel}} आवेदन स्वीकृत नहीं हो सका: {{reason}}',
  },
};

export type NotificationEnabledMap = Record<NotificationEventType, boolean>;

export function createDefaultEnabledMap(): NotificationEnabledMap {
  return {
    PLACED: true,
    ACCEPTED: true,
    PREPARING: true,
    READY: true,
    PICKUP_REMINDER_10M: true,
    PICKED_UP: true,
    CANCELLED_REFUND: true,
    ITEM_UNAVAILABLE: true,
    DELAY: true,
    WASTE_PICKUP: true,
    WASTE_RECEIVED: true,
    WEIGHT_MISMATCH: true,
    ACCOUNT_APPROVED: true,
    ACCOUNT_REJECTED: true,
  };
}

export function isMandatoryNotificationEvent(
  eventType: NotificationEventType
): boolean {
  return MANDATORY_NOTIFICATION_EVENTS.includes(eventType);
}

/**
 * Ensures mandatory notifications (READY and CANCELLED_REFUND) can NEVER be disabled.
 */
export function enforceMandatoryPreferences(
  input?: Partial<Record<NotificationEventType, boolean>> | null
): NotificationEnabledMap {
  const defaults = createDefaultEnabledMap();
  const merged: NotificationEnabledMap = { ...defaults };

  if (input) {
    for (const evt of NOTIFICATION_EVENT_TYPES) {
      if (typeof input[evt] === 'boolean') {
        merged[evt] = Boolean(input[evt]);
      }
    }
  }

  for (const mandatoryEvt of MANDATORY_NOTIFICATION_EVENTS) {
    merged[mandatoryEvt] = true;
  }

  return merged;
}

export function isEventEnabledForUser(
  eventType: NotificationEventType,
  prefs?: Partial<Record<NotificationEventType, boolean>> | null
): boolean {
  if (isMandatoryNotificationEvent(eventType)) {
    return true;
  }
  const normalized = enforceMandatoryPreferences(prefs);
  return normalized[eventType];
}

export function interpolateTemplate(
  template: string,
  variables: Record<string, string | number | undefined | null>
): string {
  return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_match, key: string) => {
    const raw = variables[key];
    if (raw === undefined || raw === null || raw === '') {
      return '—';
    }
    return String(raw);
  });
}

export function renderBilingualNotification(params: {
  eventType: NotificationEventType;
  variables: Record<string, string | number | undefined | null>;
  customTemplate?: {
    titleEn?: string;
    titleHi?: string;
    bodyEn?: string;
    bodyHi?: string;
  } | null;
}): {
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
} {
  const base = DEFAULT_NOTIFICATION_TEMPLATES[params.eventType];
  const titleEnTpl = params.customTemplate?.titleEn?.trim() || base.titleEn;
  const titleHiTpl = params.customTemplate?.titleHi?.trim() || base.titleHi;
  const bodyEnTpl = params.customTemplate?.bodyEn?.trim() || base.bodyEn;
  const bodyHiTpl = params.customTemplate?.bodyHi?.trim() || base.bodyHi;

  return {
    titleEn: interpolateTemplate(titleEnTpl, params.variables).slice(0, 120),
    titleHi: interpolateTemplate(titleHiTpl, params.variables).slice(0, 120),
    bodyEn: interpolateTemplate(bodyEnTpl, params.variables).slice(0, 300),
    bodyHi: interpolateTemplate(bodyHiTpl, params.variables).slice(0, 300),
  };
}

export interface WeightMismatchResult {
  isMismatch: boolean;
  estimatedKg: number;
  collectedKg: number;
  varianceKg: number;
  variancePercent: number;
}

/**
 * Flags a waste weight mismatch when collector weight differs from
 * staff estimate by more than 10% (> 10%), or > 0 kg when staff entered 0.
 */
export function evaluateWasteWeightMismatch(params: {
  estimatedKg: number;
  collectedKg: number;
}): WeightMismatchResult {
  const est = Math.max(0, Number(params.estimatedKg) || 0);
  const col = Math.max(0, Number(params.collectedKg) || 0);
  const diff = Number(Math.abs(col - est).toFixed(2));
  const pct =
    est > 0
      ? Number(((diff / est) * 100).toFixed(1))
      : col > 0
        ? 100
        : 0;

  const isMismatch = est > 0 ? diff > est * 0.1 : col > 0;

  return {
    isMismatch,
    estimatedKg: Number(est.toFixed(2)),
    collectedKg: Number(col.toFixed(2)),
    varianceKg: diff,
    variancePercent: pct,
  };
}

/**
 * Exponential backoff delays for the 3-attempt FCM push retry pipeline.
 * Attempt 1 -> 2000ms, Attempt 2 -> 6000ms, Attempt 3 -> 15000ms
 */
export function getPushRetryDelayMs(attemptNumber: number): number {
  if (attemptNumber <= 1) return 2_000;
  if (attemptNumber === 2) return 6_000;
  return 15_000;
}

export function canRetryPushEvent(params: {
  deliveryStatus: NotificationDeliveryStatus;
  retryCount: number;
  maxRetries?: number;
}): boolean {
  const max = params.maxRetries ?? MAX_PUSH_RETRY_ATTEMPTS;
  if (params.deliveryStatus === 'SENT' || params.deliveryStatus === 'SKIPPED_DISABLED') {
    return false;
  }
  return params.retryCount < max;
}
