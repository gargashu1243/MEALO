import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getQrSigningSecret } from '@/lib/auth/qrSecret';
import { isAccountApproved } from '@/lib/domain/auth';
import {
  resolveUserAccessFromFirestore,
  verifyFirebaseIdToken,
} from '@/lib/firebase/firebaseJwt';

export const runtime = 'nodejs';

type RazorpayMode = 'razorpay_live_test' | 'razorpay_sandbox_test';

function signChallengeToken(
  payload: {
    uid: string;
    razorpayOrderId: string;
    amountPaise: number;
    purpose: 'WALLET_RECHARGE' | 'ORDER_PAYMENT';
    mode: RazorpayMode;
    exp: number;
  },
  secret: string
): string {
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(b64)
    .digest('base64url');
  return `${b64}.${sig}`;
}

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
    if (!access || !isAccountApproved(access.status)) {
      return NextResponse.json(
        { error: 'Approved account required to initiate Razorpay payment.' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      amountInr?: unknown;
      purpose?: unknown;
    };

    const amountInr = Number(body.amountInr);
    if (!Number.isFinite(amountInr) || amountInr < 1 || amountInr > 50000) {
      return NextResponse.json(
        { error: 'Amount must be between ₹1 and ₹50,000.' },
        { status: 400 }
      );
    }

    if (
      body.purpose !== 'WALLET_RECHARGE' &&
      body.purpose !== 'ORDER_PAYMENT'
    ) {
      return NextResponse.json(
        { error: 'Purpose must be WALLET_RECHARGE or ORDER_PAYMENT.' },
        { status: 400 }
      );
    }

    const purpose = body.purpose;
    const amountPaise = Math.round(amountInr * 100);
    const receipt = `mealo_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const envKeyId = process.env.RAZORPAY_KEY_ID?.trim();
    const envKeySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

    let mode: RazorpayMode = 'razorpay_sandbox_test';
    let keyId = 'rzp_test_mealo_sandbox';
    let razorpayOrderId = `order_test_${crypto.randomBytes(8).toString('hex')}`;

    if (envKeyId && envKeySecret) {
      const authBasic = Buffer.from(`${envKeyId}:${envKeySecret}`).toString(
        'base64'
      );
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${authBasic}`,
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt,
          notes: {
            uid: claims.uid,
            purpose,
          },
        }),
        cache: 'no-store',
      });

      if (!rzpRes.ok) {
        const errPayload = (await rzpRes.json().catch(() => ({}))) as {
          error?: { description?: string };
        };
        return NextResponse.json(
          {
            error:
              errPayload.error?.description ||
              `Razorpay order creation failed (${rzpRes.status}).`,
          },
          { status: 502 }
        );
      }

      const rzpOrder = (await rzpRes.json()) as { id: string };
      mode = 'razorpay_live_test';
      keyId = envKeyId;
      razorpayOrderId = rzpOrder.id;
    }

    const signingSecret = envKeySecret || getQrSigningSecret();
    const challengeToken = signChallengeToken(
      {
        uid: claims.uid,
        razorpayOrderId,
        amountPaise,
        purpose,
        mode,
        exp: Math.floor(Date.now() / 1000) + 15 * 60,
      },
      signingSecret
    );

    return NextResponse.json({
      mode,
      keyId,
      razorpayOrderId,
      amountPaise,
      amountInr: amountPaise / 100,
      currency: 'INR',
      receipt,
      challengeToken,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to create Razorpay order.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
