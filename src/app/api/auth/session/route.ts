import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifySessionToken,
} from '@/lib/auth/sessionToken';
import {
  isAccountApproved,
  isAccountBlocked,
  isAccountPending,
  isAccountRejected,
  PENDING_APPROVAL_MESSAGE,
} from '@/lib/domain/auth';
import {
  resolveUserAccessFromFirestore,
  verifyFirebaseIdToken,
} from '@/lib/firebase/firebaseJwt';

export const runtime = 'nodejs';

declare global {
  // eslint-disable-next-line no-var
  var __mealoRuntimeSessionSecret: string | undefined;
}

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (!globalThis.__mealoRuntimeSessionSecret) {
    globalThis.__mealoRuntimeSessionSecret = crypto
      .randomBytes(32)
      .toString('hex');
  }
  return globalThis.__mealoRuntimeSessionSecret;
}

function isHttpsRequest(req: NextRequest): boolean {
  const protoHeader = (req.headers.get('x-forwarded-proto') ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const sslHeader = (req.headers.get('x-forwarded-ssl') ?? '')
    .trim()
    .toLowerCase();
  const origin = req.headers.get('origin') ?? '';
  const referer = req.headers.get('referer') ?? '';
  return (
    protoHeader === 'https' ||
    sslHeader === 'on' ||
    req.nextUrl.protocol === 'https:' ||
    origin.startsWith('https://') ||
    referer.startsWith('https://')
  );
}

function buildCookieOptions(req: NextRequest, maxAge: number) {
  const https = isHttpsRequest(req);
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    path: '/',
    maxAge,
    secure: https,
    sameSite: (https ? 'none' : 'lax') as 'none' | 'lax',
    ...(https ? { partitioned: true } : {}),
  };
}

export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ valid: false }, { status: 200 });
  }
  const session = await verifySessionToken(token, getSessionSecret());
  if (!session) {
    return NextResponse.json({ valid: false }, { status: 200 });
  }
  return NextResponse.json(
    {
      valid: true,
      uid: session.uid,
      role: session.role,
      status: session.status,
      email: session.email,
    },
    { status: 200 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { idToken?: unknown };
    if (typeof body.idToken !== 'string' || body.idToken.length < 20) {
      return NextResponse.json(
        { error: 'Missing Firebase ID token.' },
        { status: 400 }
      );
    }

    const claims = await verifyFirebaseIdToken(body.idToken);
    const access = await resolveUserAccessFromFirestore(body.idToken, claims);

    if (!access) {
      const res = NextResponse.json(
        {
          authenticated: false,
          needsRegistration: true,
          error: 'User profile not registered yet.',
        },
        { status: 404 }
      );
      res.cookies.set({ ...buildCookieOptions(req, 0), value: '' });
      return res;
    }

    if (isAccountPending(access.status)) {
      const res = NextResponse.json(
        {
          authenticated: false,
          pending: true,
          status: access.status,
          error: PENDING_APPROVAL_MESSAGE,
        },
        { status: 403 }
      );
      res.cookies.set({ ...buildCookieOptions(req, 0), value: '' });
      return res;
    }

    if (isAccountRejected(access.status)) {
      const res = NextResponse.json(
        {
          authenticated: false,
          rejected: true,
          status: access.status,
          ...(access.rejectionReason
            ? { rejectionReason: access.rejectionReason }
            : {}),
          error: access.rejectionReason
            ? `Your account request was rejected: ${access.rejectionReason}`
            : 'Your account request was rejected by an administrator.',
        },
        { status: 403 }
      );
      res.cookies.set({ ...buildCookieOptions(req, 0), value: '' });
      return res;
    }

    if (isAccountBlocked(access.status)) {
      const res = NextResponse.json(
        {
          authenticated: false,
          blocked: true,
          status: access.status,
          error: 'Your account has been blocked by an administrator.',
        },
        { status: 403 }
      );
      res.cookies.set({ ...buildCookieOptions(req, 0), value: '' });
      return res;
    }

    const roleApproved =
      access.role === 'staff' || access.role === 'collector'
        ? access.status === 'approved'
        : isAccountApproved(access.status);

    if (!roleApproved) {
      const res = NextResponse.json(
        {
          authenticated: false,
          pending: true,
          status: access.status,
          error: PENDING_APPROVAL_MESSAGE,
        },
        { status: 403 }
      );
      res.cookies.set({ ...buildCookieOptions(req, 0), value: '' });
      return res;
    }

    const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24;
    const sessionToken = await signSessionToken(
      {
        uid: claims.uid,
        role: access.role,
        status: access.status,
        email: claims.email,
        exp,
      },
      getSessionSecret()
    );

    const res = NextResponse.json({
      authenticated: true,
      uid: claims.uid,
      role: access.role,
      status: access.status,
    });
    res.cookies.set({
      ...buildCookieOptions(req, 60 * 60 * 24),
      value: sessionToken,
    });
    return res;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to verify Firebase session';
    return NextResponse.json({ error: message }, { status: 401 });
  }
}

export async function DELETE(req: NextRequest) {
  const res = NextResponse.json({ cleared: true });
  res.cookies.set({ ...buildCookieOptions(req, 0), value: '' });
  return res;
}
