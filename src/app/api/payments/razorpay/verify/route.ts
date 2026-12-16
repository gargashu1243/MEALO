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

interface ChallengePayload {
  uid: string;
  razorpayOrderId: string;
  amountPaise: number;
  purpose: 'WALLET_RECHARGE' | 'ORDER_PAYMENT';
  mode: RazorpayMode;
  exp: number;
}

function verifyChallengeToken(
  token: string,
  secret: string
): ChallengePayload {
  const parts = token.split('.');
  if (parts.length !== 2) {
    throw new Error('Malformed payment challenge token.');
  }
  const [b64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(b64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    throw new Error('Payment challenge signature verification failed.');
  }

  const parsed = JSON.parse(
    Buffer.from(b64, 'base64url').toString('utf8')
  ) as ChallengePayload;

  if (parsed.exp <= Math.floor(Date.now() / 1000)) {
    throw new Error('Payment challenge expired. Please initiate again.');
  }

  return parsed;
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
        { error: 'Approved account required to verify payment.' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      challengeToken?: unknown;
      razorpayOrderId?: unknown;
      razorpayPaymentId?: unknown;
      razorpaySignature?: unknown;
      simulatedSuccess?: unknown;
    };

    if (
      typeof body.challengeToken !== 'string' ||
      typeof body.razorpayOrderId !== 'string'
    ) {
      return NextResponse.json(
        { error: 'challengeToken and razorpayOrderId are required.' },
        { status: 400 }
      );
    }

    const envKeySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    const signingSecret = envKeySecret || getQrSigningSecret();
    const challenge = verifyChallengeToken(body.challengeToken, signingSecret);

    if (challenge.uid !== claims.uid) {
      return NextResponse.json(
        { error: 'Payment token does not match authenticated user.' },
        { status: 403 }
      );
    }

    if (challenge.razorpayOrderId !== body.razorpayOrderId) {
      return NextResponse.json(
        { error: 'Order ID mismatch during payment verification.' },
        { status: 400 }
      );
    }

    let gatewayPaymentId: string;

    if (challenge.mode === 'razorpay_live_test') {
      if (
        !envKeySecret ||
        typeof body.razorpayPaymentId !== 'string' ||
        typeof body.razorpaySignature !== 'string'
      ) {
        return NextResponse.json(
          { error: 'Missing Razorpay payment signature credentials.' },
          { status: 400 }
        );
      }

      const expectedHex = crypto
        .createHmac('sha256', envKeySecret)
        .update(`${body.razorpayOrderId}|${body.razorpayPaymentId}`)
        .digest('hex');

      const providedBuf = Buffer.from(body.razorpaySignature, 'utf8');
      const expectedBuf = Buffer.from(expectedHex, 'utf8');
      if (
        providedBuf.length !== expectedBuf.length ||
        !crypto.timingSafeEqual(providedBuf, expectedBuf)
      ) {
        return NextResponse.json(
          { error: 'Razorpay HMAC signature verification failed.' },
          { status: 400 }
        );
      }

      gatewayPaymentId = body.razorpayPaymentId;
    } else {
      if (body.simulatedSuccess !== true) {
        return NextResponse.json(
          { error: 'Test payment was cancelled or declined.' },
          { status: 400 }
        );
      }
      gatewayPaymentId =
        typeof body.razorpayPaymentId === 'string' &&
        /^pay_test_[a-f0-9]{8,32}$/.test(body.razorpayPaymentId)
          ? body.razorpayPaymentId
          : `pay_test_${crypto.randomBytes(8).toString('hex')}`;
    }

    return NextResponse.json({
      verified: true,
      mode: challenge.mode,
      gatewayOrderId: challenge.razorpayOrderId,
      gatewayPaymentId,
      amountInr: challenge.amountPaise / 100,
      purpose: challenge.purpose,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to verify payment.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
