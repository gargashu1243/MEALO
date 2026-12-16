import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'student' | 'staff' | 'collector' | 'admin';
export type SelfRegistrationRole = 'student' | 'staff' | 'collector';
export type AccountStatus =
  | 'approved'
  | 'pending'
  | 'rejected'
  | 'blocked'
  | 'ACTIVE'
  | 'BLOCKED'
  | 'SUSPENDED'
  | 'PENDING';
export type CampusShift = 1 | 2;
export type PrepType = 'A' | 'B' | 'C' | 'D';
export type PreBookingType = 'no' | 'optional' | 'recommended' | 'required';
export type CapacityMode = 'slot' | 'dailyLimit' | 'stock';
export type CancelCutoffMode = 'minutes' | 'instant';
export type AvailabilityStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'LIMITED';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'PICKED_UP'
  | 'CANCELLED'
  | 'EXPIRED';

export const MENU_CATEGORIES = [
  'South Indian',
  'Breakfast',
  'Punjabi',
  'Street Food',
  'Meals',
  'Snacks',
  'Beverages',
  'Instant',
] as const;

export type MenuCategory = (typeof MENU_CATEGORIES)[number];

export interface SlotItemAvailability {
  status: AvailabilityStatus;
  limitedQtyRemaining?: number;
}

export interface UserDoc {
  uid: string;
  role: UserRole;
  requestedRole?: SelfRegistrationRole;
  displayName: string;
  email?: string;
  phone?: string;
  status: AccountStatus;
  preferredLang: 'en' | 'hi';
  staffCode?: string;
  collectorCode?: string;
  collegeId?: string;
  shift?: CampusShift;
  department?: string;
  avatarUrl?: string;
  ecoPoints?: number;
  mustChangePassword?: boolean;
  rejectionReason?: string;
  approvedAt?: Timestamp;
  approvedBy?: string;
  rejectedAt?: Timestamp;
  rejectedBy?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PublicMetricsDoc {
  id: string;
  totalOrders: number;
  readyOrdersCount: number;
  totalReadyMinutes: number;
  updatedAt: Timestamp;
}

export interface StudentDoc {
  uid: string;
  name: string;
  collegeId: string;
  email: string;
  shift: CampusShift;
  phone: string;
  status: AccountStatus;
  ecoPoints: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StaffDoc {
  uid: string;
  staffId: string;
  name: string;
  email: string;
  phone?: string;
  department: string;
  shift: CampusShift;
  status: AccountStatus;
  mustChangePassword: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface CollectorDoc {
  uid: string;
  collectorId: string;
  name: string;
  email: string;
  phone?: string;
  zone: string;
  shift: CampusShift;
  status: AccountStatus;
  mustChangePassword: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AuditLogDoc {
  id: string;
  actorId: string;
  actorName?: string;
  actorRole: UserRole | 'system';
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  beforeStatus?: string;
  afterStatus?: string;
  oldValue?: string;
  newValue?: string;
  isDemo?: boolean;
  createdAt: Timestamp;
}

export interface MenuItemDoc {
  id: string;
  name: string;
  nameHi: string;
  description?: string;
  descriptionHi?: string;
  category: MenuCategory;
  price: number;
  prepType: PrepType;
  preBookingType: PreBookingType;
  preBookingRequired: boolean;
  batchSize: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
  slotCapacity: number;
  capacityMode: CapacityMode;
  dailyLimit?: number;
  cancelCutoffMinutes: number;
  cancelCutoffMode: CancelCutoffMode;
  availabilityStatus: AvailabilityStatus;
  limitedQtyRemaining?: number;
  slotAvailability?: Record<string, SlotItemAvailability>;
  isVeg: boolean;
  featured?: boolean;
  imageKeyword: string;
  imageUrl: string;
  calories?: number;
  allergens?: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface TimeSlotDoc {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  startTimestamp?: Timestamp;
  endTimestamp?: Timestamp;
  shift?: CampusShift;
  totalCapacity: number;
  walkInReserveCount: number;
  onlineCapacity: number;
  bookedCount: number;
  walkInCount: number;
  status: 'OPEN' | 'CLOSED';
  alertLevel: 'NORMAL' | 'WARNING_80' | 'FULL_100';
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface SlotWindowConfig {
  shift: CampusShift;
  startTime: string;
  endTime: string;
  capacity: number;
}

export interface CanteenSettingsDoc {
  id: string;
  slotIntervalMinutes: number;
  walkInReservePercent: number;
  readyExpiryMinutes: number;
  staffUndoSeconds: number;
  alertThreshold80: number;
  alertThreshold100: number;
  manualActiveLimit?: number;
  defaultSlotCapacity?: number;
  defaultBatchTimeMinutes?: number;
  defaultCancelCutoffMinutes?: number;
  refundPercent?: number;
  shift1Start?: string;
  shift1End?: string;
  shift2Start?: string;
  shift2End?: string;
  emergencyOrdersPaused?: boolean;
  shift1Windows?: SlotWindowConfig[];
  shift2Windows?: SlotWindowConfig[];
  updatedBy: string;
  updatedAt: Timestamp;
}

export type OrderMode = 'INSTANT' | 'ADVANCE' | 'PRE_ORDER';
export type AdvanceApprovalStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
export type QueueStatus = 'ACCEPTING' | 'BUSY';
export type OrderChannel = 'ONLINE' | 'WALK_IN';
export type PaymentMethod =
  | 'CAMPUS_WALLET'
  | 'UPI'
  | 'COUNTER_HOLD'
  | 'CASH'
  | 'RAZORPAY_TEST';
export type PaymentStatus = 'PAID' | 'HOLD_CONFIRMED';
export type RefundStatus = 'NONE' | 'REFUNDED' | 'NOT_APPLICABLE';

export interface OrderItemSnapshot {
  itemId: string;
  name: string;
  qty: number;
  unitPrice: number;
  prepType: PrepType;
  batchSize: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
  cancelCutoffMinutes?: number;
  cancelCutoffMode?: CancelCutoffMode;
}

export interface OrderDoc {
  id: string;
  userId: string;
  studentName: string;
  tokenNumber: string;
  qrToken: string;
  mode: OrderMode;
  orderChannel?: OrderChannel;
  items: OrderItemSnapshot[];
  totalAmount: number;
  status: OrderStatus;
  shift?: CampusShift;
  idempotencyKey?: string;
  paymentHoldId?: string;
  paymentId?: string;
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  refundId?: string;
  refundStatus?: RefundStatus;
  cancellationRequestId?: string;
  neededByTime?: Timestamp;
  advanceApprovalStatus?: AdvanceApprovalStatus;
  advanceApprovedBy?: string;
  advanceApprovedAt?: Timestamp;
  advanceRejectionNote?: string;
  slotId?: string;
  slotStartTime?: Timestamp;
  slotEndTime?: Timestamp;
  kitchenStartTime?: Timestamp;
  readyByTime?: Timestamp;
  etaMinMinutes?: number;
  etaMaxMinutes?: number;
  delayMinutes?: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  acceptedAt?: Timestamp;
  preparingAt?: Timestamp;
  readyAt?: Timestamp;
  pickedUpAt?: Timestamp;
  expiresAt?: Timestamp;
  cancelledAt?: Timestamp;
  expiredAt?: Timestamp;
  previousStatus?: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'READY';
  undoDeadlineAt?: Timestamp;
  lastStatusChangedBy?: string;
  cancelledBy?: string;
  cancelReason?: string;
  isDemo?: boolean;
}

export type PaymentHoldStatus = 'HELD' | 'COMPLETED' | 'RELEASED' | 'EXPIRED';

export interface PaymentHoldDoc {
  id: string;
  userId: string;
  idempotencyKey: string;
  mode: OrderMode;
  shift: CampusShift;
  slotId?: string;
  neededByTime?: Timestamp;
  items: OrderItemSnapshot[];
  totalAmount: number;
  status: PaymentHoldStatus;
  orderId?: string;
  holdExpiresAt: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface WalletDoc {
  uid: string;
  balance: number;
  totalRecharged: number;
  totalSpent: number;
  totalRefunded: number;
  lastPaymentId?: string;
  lastOrderId?: string;
  lastRefundId?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type WalletTransactionType =
  | 'RECHARGE'
  | 'ORDER_PAYMENT'
  | 'REFUND'
  | 'ADMIN_ADJUSTMENT';

export interface WalletTransactionDoc {
  id: string;
  userId: string;
  type: WalletTransactionType;
  amount: number;
  balanceAfter: number;
  referenceId: string;
  description: string;
  isDemo?: boolean;
  createdAt: Timestamp;
}

export type PaymentPurpose = 'ORDER_PAYMENT' | 'WALLET_RECHARGE';
export type PaymentRecordStatus =
  | 'PAID'
  | 'PENDING_COUNTER'
  | 'REFUNDED'
  | 'CANCELLED'
  | 'FAILED';

export interface PaymentDoc {
  id: string;
  userId: string;
  userName: string;
  purpose: PaymentPurpose;
  method: PaymentMethod;
  status: PaymentRecordStatus;
  amount: number;
  orderId?: string;
  tokenNumber?: string;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  isDemo?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface RefundDoc {
  id: string;
  orderId: string;
  tokenNumber: string;
  userId: string;
  studentName: string;
  paymentId?: string;
  originalMethod: PaymentMethod;
  refundMethod: 'CAMPUS_WALLET';
  amount: number;
  reason: string;
  status: 'COMPLETED';
  processedBy: string;
  processedByRole: UserRole;
  isDemo?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type CancellationRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface CancellationRequestDoc {
  id: string;
  orderId: string;
  tokenNumber: string;
  userId: string;
  studentName: string;
  orderStatus: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'READY';
  orderMode: OrderMode;
  totalAmount: number;
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  reason: string;
  status: CancellationRequestStatus;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: Timestamp;
  adminNote?: string;
  isDemo?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface IdempotencyKeyDoc {
  key: string;
  userId: string;
  holdId?: string;
  orderId?: string;
  status: 'PENDING' | 'COMPLETED';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface QueueStateDoc {
  id: string;
  activeOrderCount: number;
  totalPendingPrepMinutes: number;
  pendingQtyByItem?: Record<string, number>;
  queueStatus?: QueueStatus;
  busyReason?: string;
  manualActiveLimit?: number;
  kitchenDelayMinutes?: number;
  delayNote?: string;
  statusUpdatedBy?: string;
  updatedAt: Timestamp;
}

export type WasteMealPeriod = 'BREAKFAST' | 'LUNCH' | 'SNACKS' | 'DINNER';
export type WasteCategory =
  | 'PREP_WASTE'
  | 'PLATE_WASTE'
  | 'SURPLUS_DONATED'
  | 'PACKAGING'
  | 'SPOILAGE'
  | 'OTHER';
export type WasteDestinationType = 'COMPOST' | 'VERMICOMPOST' | 'GARDEN';

export interface WasteLogDoc {
  id: string;
  date: string;
  slotId?: string;
  mealPeriod: WasteMealPeriod;
  category: WasteCategory;
  weightKg: number;
  wastewaterLitres?: number;
  wastewaterTreatedLitres?: number;
  wastewaterReusedLitres?: number;
  compostProducedKg?: number;
  destination?: WasteDestinationType;
  binTankCode?: string;
  co2SavedKg: number;
  reason?: string;
  notes?: string;
  loggedBy: string;
  loggedByName?: string;
  loggedByRole?: UserRole;
  isDemo?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type WastePickupStatus = 'PENDING' | 'ASSIGNED' | 'RECEIVED' | 'COLLECTED';

export interface WastePickupRequestDoc {
  id: string;
  date: string;
  requestedBy: string;
  requestedByName: string;
  requestedByRole: UserRole;
  shift: CampusShift;
  estimatedFoodWasteKg: number;
  estimatedWastewaterLitres: number;
  notes?: string;
  status: WastePickupStatus;
  assignedCollectorId?: string;
  assignedCollectorName?: string;
  binTankCode?: string;
  destination?: WasteDestinationType;
  photoDataUrl?: string;
  collectedFoodWasteKg?: number;
  collectedWastewaterLitres?: number;
  compostProducedKg?: number;
  wastewaterTreatedLitres?: number;
  wastewaterReusedLitres?: number;
  weightVarianceKg?: number;
  weightVariancePercent?: number;
  weightMismatchFlag?: boolean;
  receivedAt?: Timestamp;
  collectedAt?: Timestamp;
  isDemo?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface DailyEcoSummaryDoc {
  date: string;
  totalWasteKg: number;
  compostProducedKg: number;
  vermicompostKg: number;
  gardenMulchKg: number;
  wastewaterCollectedLitres: number;
  wastewaterTreatedLitres: number;
  wastewaterReusedLitres: number;
  surplusDonatedKg: number;
  co2SavedKg: number;
  totalOrdersCompleted: number;
  zeroWasteBonusCount: number;
  isDemo?: boolean;
  updatedAt: Timestamp;
}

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

export interface PushAttemptLog {
  attempt: number;
  status: 'SENT' | 'FAILED';
  error?: string;
  attemptedAtMs: number;
}

export interface NotificationEventDoc {
  id: string;
  dedupeKey: string;
  eventType: NotificationEventType;
  targetRole: NotificationTargetRole;
  recipientUid: string;
  orderId?: string;
  tokenNumber?: string;
  linkPath?: string;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  deliveryStatus: NotificationDeliveryStatus;
  retryCount: number;
  maxRetries: number;
  attemptLogs?: PushAttemptLog[];
  lastError?: string;
  nextRetryAt?: Timestamp;
  createdBy: string;
  isDemo?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface NotificationDoc {
  id: string;
  eventId: string;
  eventType: NotificationEventType;
  targetRole: NotificationTargetRole;
  userId: string;
  orderId?: string;
  tokenNumber?: string;
  status?: OrderStatus;
  linkPath?: string;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  isRead: boolean;
  readByUids?: string[];
  readAt?: Timestamp;
  isDemo?: boolean;
  createdAt: Timestamp;
}

export interface NotificationTemplateDoc {
  eventType: NotificationEventType;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  mandatory: boolean;
  updatedBy: string;
  updatedAt: Timestamp;
}

export interface NotificationPreferencesDoc {
  uid: string;
  enabledEvents: Record<NotificationEventType, boolean>;
  pushEnabled: boolean;
  updatedAt: Timestamp;
}

export interface CounterDisplayDoc {
  orderId: string;
  tokenNumber: string;
  mode: OrderMode;
  status: 'READY' | 'PICKED_UP' | 'CANCELLED' | 'EXPIRED';
  readyAt: Timestamp;
  expiresAt?: Timestamp;
  isDemo?: boolean;
  updatedAt: Timestamp;
}

export type AnnouncementSeverity = 'INFO' | 'WARNING' | 'EMERGENCY';
export type AnnouncementTargetRole = 'ALL' | 'student' | 'staff' | 'collector';

export interface AnnouncementDoc {
  id: string;
  title: string;
  message: string;
  severity: AnnouncementSeverity;
  targetRole: AnnouncementTargetRole;
  active: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface RatingDoc {
  id: string;
  orderId: string;
  tokenNumber: string;
  userId: string;
  studentName: string;
  itemIds: string[];
  itemNames: string[];
  stars: number;
  comment?: string;
  isDemo?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
