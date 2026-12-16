import {
  collection,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { reportFirestoreError } from '@/lib/firebase/errors';
import type { OrderDoc, RatingDoc } from '@/types/firestore';

export interface ItemRatingSummary {
  average: number;
  count: number;
}

export function subscribeAllRatings(
  onUpdate: (ratings: RatingDoc[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'ratings'),
    where('stars', '>=', 1),
    orderBy('stars', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as RatingDoc)
        .sort(
          (a, b) =>
            (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
      onUpdate(rows);
    },
    (err) => reportFirestoreError('subscribeAllRatings', err)
  );
}

export function subscribeStudentRatings(
  uid: string,
  onUpdate: (ratings: RatingDoc[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'ratings'),
    where('stars', '>=', 1),
    orderBy('stars', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as RatingDoc)
        .filter((r) => r.userId === uid)
        .sort(
          (a, b) =>
            (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
      onUpdate(rows);
    },
    (err) => reportFirestoreError('subscribeStudentRatings', err)
  );
}

export function buildItemRatingMap(
  ratings: RatingDoc[]
): Record<string, ItemRatingSummary> {
  const buckets = new Map<string, { sum: number; count: number }>();
  for (const rating of ratings) {
    if (!Array.isArray(rating.itemIds)) continue;
    for (const itemId of rating.itemIds) {
      const current = buckets.get(itemId) ?? { sum: 0, count: 0 };
      current.sum += rating.stars;
      current.count += 1;
      buckets.set(itemId, current);
    }
  }
  const result: Record<string, ItemRatingSummary> = {};
  for (const [itemId, stats] of buckets.entries()) {
    result[itemId] = {
      average: Math.round((stats.sum / stats.count) * 10) / 10,
      count: stats.count,
    };
  }
  return result;
}

export async function submitOrderRating(params: {
  order: OrderDoc;
  stars: number;
  comment?: string;
}): Promise<RatingDoc> {
  const stars = Math.min(5, Math.max(1, Math.round(params.stars)));
  const cleanComment = params.comment?.trim().slice(0, 300) ?? '';
  const ratingId = `rat-${params.order.id}`;
  const ratingRef = doc(db, 'ratings', ratingId);
  const existing = await getDoc(ratingRef);

  if (existing.exists()) {
    await updateDoc(ratingRef, {
      stars,
      comment: cleanComment ? cleanComment : deleteField(),
      updatedAt: serverTimestamp(),
    });
    const updatedSnap = await getDoc(ratingRef);
    return updatedSnap.data() as RatingDoc;
  }

  const payload = {
    id: ratingId,
    orderId: params.order.id,
    tokenNumber: params.order.tokenNumber,
    userId: params.order.userId,
    studentName: params.order.studentName,
    itemIds: params.order.items.map((item) => item.itemId),
    itemNames: params.order.items.map((item) => item.name),
    stars,
    ...(cleanComment ? { comment: cleanComment } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(ratingRef, payload);
  return payload as unknown as RatingDoc;
}
