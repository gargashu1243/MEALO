import { NextRequest, NextResponse } from 'next/server';
import { getQrSigningSecret } from '@/lib/auth/qrSecret';
import { signQrToken } from '@/lib/auth/qrToken';
import { isAccountApproved } from '@/lib/domain/auth';
import {
  resolveUserAccessFromFirestore,
  verifyFirebaseIdToken,
} from '@/lib/firebase/firebaseJwt';
import type { OrderMode } from '@/types/firestore';

export const runtime = 'nodejs';

interface DemoSignRequestItem {
  orderId?: unknown;
  userId?: unknown;
  tokenNumber?: unknown;
  mode?: unknown;
}

const VALID_ID_RE = /^[a-zA-Z0-9_\-]{3,128}$/;
const VALID_TOKEN_RE = /^[A-Z0-9\-]{3,24}$/;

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

    if (!access || access.role !== 'admin' || !isAccountApproved(access.status)) {
      return NextResponse.json(
        { error: 'Approved admin account required to sign demo QR tokens.' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as { orders?: DemoSignRequestItem[] };
    if (!Array.isArray(body.orders) || body.orders.length === 0 || body.orders.length > 30) {
      return NextResponse.json(
        { error: 'Provide 1 to 30 demo order records to sign.' },
        { status: 400 }
      );
    }

    const secret = getQrSigningSecret();
    const issuedAt = Math.floor(Date.now() / 1000);
    const tokens: Array<{ orderId: string; qrToken: string }> = [];

    for (const item of body.orders) {
      if (
        typeof item.orderId !== 'string' ||
        !VALID_ID_RE.test(item.orderId) ||
        typeof item.userId !== 'string' ||
        !VALID_ID_RE.test(item.userId) ||
        typeof item.tokenNumber !== 'string' ||
        !VALID_TOKEN_RE.test(item.tokenNumber)
      ) {
        return NextResponse.json(
          { error: 'Invalid demo order payload in sign-demo-tokens request.' },
          { status: 400 }
        );
      }

      const mode: OrderMode = item.mode === 'ADVANCE' ? 'ADVANCE' : 'INSTANT';
      const qrToken = await signQrToken(
        {
          orderId: item.orderId,
          userId: item.userId,
          tokenNumber: item.tokenNumber,
          mode,
          iat: issuedAt,
        },
        secret
      );
      tokens.push({ orderId: item.orderId, qrToken });
    }

    return NextResponse.json({ tokens });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to sign demo QR tokens.';
    return NextResponse.json({ error: message }, { status: 401 });
  }
}
