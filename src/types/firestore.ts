import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'student' | 'staff' | 'collector' | 'admin';
export type AccountStatus = 'ACTIVE' | 'BLOCKED' | 'SUSPENDED' | 'PENDING';
export type CampusShift = 1 | 2;
export type PrepType = 'A' | 'B' | 'C' | 'D';
export type AvailabilityStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'LIMITED';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'PICKED_UP'
  | 'CANCELLED'
  | 'EXPIRED';

export interface UserDoc {
  uid: string;
  role: UserRole;
  displayName: string;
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
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StudentDoc {
  uid: string;
  name: string;
  collegeId: string;
  email: string;
  shift: CampusShift;
  phone: string;
  status: 'ACTIVE' | 'BLOCKED';
  ecoPoints: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StaffDoc {
  uid: string;
  staffId: string;
  name: string;
  email: string;
  department: string;
  shift: CampusShift;
  status: 'ACTIVE' | 'BLOCKED';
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
  zone: string;
  shift: CampusShift;
  status: 'ACTIVE' | 'BLOCKED';
  mustChangePassword: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AuditLogDoc {
  id: string;
  actorId: string;
  actorRole: UserRole | 'system';
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  beforeStatus?: string;
  afterStatus?: string;
  createdAt: Timestamp;
}

export interface MenuItemDoc {
  id: string;
  name: string;
  nameHi: string;
  description?: string;
  descriptionHi?: string;
  category: 'BREAKFAST' | 'LUNCH' | 'SNACKS' | 'BEVERAGES' | 'COMBO';
  price: number;
  prepType: PrepType;
  batchSize: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
  slotCapacity: number;
  cancelCutoffMinutes: number;
  preBookingRequired: boolean;
  availabilityStatus: AvailabilityStatus;
  limitedQtyRemaining?: number;
  isVeg: boolean;
  imageUrl?: string;
  calories?: number;
  allergens?: string[];
}

export interface TimeSlotDoc {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  totalCapacity: number;
  walkInReserveCount: number;
  onlineCapacity: number;
  bookedCount: number;
  walkInCount: number;
  status: 'OPEN' | 'CLOSED';
  alertLevel: 'NORMAL' | 'WARNING_80' | 'FULL_100';
}
