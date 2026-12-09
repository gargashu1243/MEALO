import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  generateUniqueTokenNumber,
  signQrToken,
} from '@/lib/auth/qrToken';
import {
  resolveUserAccessFromFirestore,
  verifyFirebaseIdToken,
} from '@/lib/firebase/firebaseJwt';
import type { OrderMode } from '@/types/firestore';

export const runtime = 'nodejs';

interface SignedOrderCredential {
  orderId: string;
  tokenNumber: string;
  qrToken: string;
  createdAtMs: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __mealoRuntimeQrSecret: string | undefined;
  // eslint-disable-next-line no-var
  var __mealoSignedOrderCache: Map<string, SignedOrderCredential> | undefined;
}

function getQrSigningSecret(): string {
  const explicit = process.env.QR_SIGNING_SECRET || process.env.SESSION_SECRET;
  if (explicit && explicit.length >= 16) {
    return explicit;
  }
  if (!globalThis.__mealoRuntimeQrSecret) {
    globalThis.__mealoRuntimeQrSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalThis.__mealoRuntimeQrSecret;
}

function getSignedOrderCache(): Map<string, SignedOrderCredential> {
  if (!globalThis.__mealoSignedOrderCache) {
    globalThis.__mealoSignedOrderCache = new Map();
  }
  const now = Date.now();
  if (globalThis.__mealoSignedOrderCache.size > 500) {
    for (const [k, v] of globalThis.__mealoSignedOrderCache.entries()) {
      if (now - v.createdAtMs > 1000 * 60 * 60) {
        globalThis.__mealoSignedOrderCache.delete(k);
      }
    }
  }
  return globalThis.__mealoSignedOrderCache;
}

const VALID_ID_RE = /^[a-zA-Z0-9_\-]{4,128}$/;

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') ?? '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match || match[1].length < 20) {
      return NextResponse.json(
        { error: 'Missing Bearer authorization token.' },
        { status: 401 }
      );
    }

    const idToken = match[1];
    const claims = await verifyFirebaseIdToken(idToken);
    const access = await resolveUserAccessFromFirestore(idToken, claims);

    if (!access || access.status !== 'ACTIVE') {
      return NextResponse.json(
        { error: 'Active account required to generate order QR token.' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      idempotencyKey?: unknown;
      mode?: unknown;
      slotId?: unknown;
    };

    if (
      typeof body.idempotencyKey !== 'string' ||
      !VALID_ID_RE.test(body.idempotencyKey)
    ) {
      return NextResponse.json(
        { error: 'Valid idempotencyKey is required.' },
        { status: 400 }
      );
    }

    if (body.mode !== 'INSTANT' && body.mode !== 'PRE_ORDER') {
      return NextResponse.json(
        { error: 'Order mode must be INSTANT or PRE_ORDER.' },
        { status: 400 }
      );
    }

    const mode: OrderMode = body.mode;
    const slotId =
      typeof body.slotId === 'string' && VALID_ID_RE.test(body.slotId)
        ? body.slotId
        : undefined;

    if (mode === 'PRE_ORDER' && !slotId) {
      return NextResponse.json(
        { error: 'slotId is required for PRE_ORDER mode.' },
        { status: 400 }
      );
    }

    const cacheKey = `${claims.uid}:${body.idempotencyKey}`;
    const cache = getSignedOrderCache();
    const existing = cache.get(cacheKey);
    if (existing) {
      return NextResponse.json({
        orderId: existing.orderId,
        tokenNumber: existing.tokenNumber,
        qrToken: existing.qrToken,
      });
    }

    const orderId = `ord-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const tokenNumber = generateUniqueTokenNumber();
    const issuedAt = Math.floor(Date.now() / 1000);
    const qrToken = await signQrToken(
      {
        orderId,
        userId: claims.uid,
        tokenNumber,
        mode,
        slotId,
        iat: issuedAt,
      },
      getQrSigningSecret()
    );

    cache.set(cacheKey, {
      orderId,
      tokenNumber,
      qrToken,
      createdAtMs: Date.now(),
    });

    return NextResponse.json({
      orderId,
      tokenNumber,
      qrToken,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to sign QR token.';
    return NextResponse.json({ error: message }, { status: 401 });
  }
}
