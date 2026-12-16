import { NextRequest, NextResponse } from 'next/server';
import { getQrSigningSecret } from '@/lib/auth/qrSecret';
import { verifyQrToken } from '@/lib/auth/qrToken';
import { isAccountApproved } from '@/lib/domain/auth';
import {
  resolveUserAccessFromFirestore,
  verifyFirebaseIdToken,
} from '@/lib/firebase/firebaseJwt';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') ?? '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match || match[1].length < 20) {
      return NextResponse.json(
        { valid: false, error: 'Missing Bearer authorization token.' },
        { status: 401 }
      );
    }

    const idToken = match[1];
    const claims = await verifyFirebaseIdToken(idToken);
    const access = await resolveUserAccessFromFirestore(idToken, claims);

    const authorizedStaffOrAdmin =
      access &&
      ((access.role === 'staff' && access.status === 'approved') ||
        (access.role === 'admin' && isAccountApproved(access.status)));

    if (!authorizedStaffOrAdmin) {
      return NextResponse.json(
        {
          valid: false,
          error: 'Approved Staff or Admin account required to verify pickup QR tokens.',
        },
        { status: 403 }
      );
    }

    const body = (await req.json()) as { qrToken?: unknown };
    if (
      typeof body.qrToken !== 'string' ||
      body.qrToken.trim().length < 8 ||
      body.qrToken.trim().length > 256
    ) {
      return NextResponse.json(
        { valid: false, error: 'Invalid QR token format.' },
        { status: 400 }
      );
    }

    const verified = await verifyQrToken(
      body.qrToken.trim(),
      getQrSigningSecret()
    );

    if (!verified) {
      return NextResponse.json(
        {
          valid: false,
          error: 'QR signature verification failed or token was tampered.',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      valid: true,
      payload: verified,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to verify QR token.';
    return NextResponse.json({ valid: false, error: message }, { status: 401 });
  }
}
