import { NextRequest, NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type MealoSessionPayload,
} from '@/lib/auth/sessionToken';
import {
  getRoleHomePath,
  isAccountBlocked,
  isAccountPending,
  isAccountRejected,
  isRouteStatusAuthorized,
} from '@/lib/domain/auth';

async function readVerifiedSession(
  req: NextRequest
): Promise<MealoSessionPayload | null> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.length >= 16) {
    return verifySessionToken(token, envSecret);
  }

  // Delegate signature verification to the Node runtime session endpoint when
  // an explicit SESSION_SECRET is not set in environment variables.
  const rawPorts = [process.env.PORT, req.nextUrl.port, '3000', '8080'].filter(
    (p): p is string =>
      typeof p === 'string' && /^\d+$/.test(p) && p !== '80' && p !== '443'
  );
  const candidatePorts = Array.from(new Set(rawPorts));

  for (const port of candidatePorts) {
    const verifyUrl = `http://127.0.0.1:${port}/api/auth/session?verify=1`;
    try {
      const res = await fetch(verifyUrl, {
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        valid?: boolean;
        uid?: string;
        role?: MealoSessionPayload['role'];
        status?: MealoSessionPayload['status'];
        email?: string;
      };
      if (!data.valid || !data.uid || !data.role || !data.status) {
        return null;
      }
      return {
        uid: data.uid,
        role: data.role,
        status: data.status,
        email: data.email ?? '',
        exp: Math.floor(Date.now() / 1000) + 60,
      };
    } catch {
      // Try next loopback port if this port refused connection or timed out
    }
  }

  return null;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const session = await readVerifiedSession(req);

  if (!session) {
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (isAccountPending(session.status)) {
    const pendingUrl = req.nextUrl.clone();
    pendingUrl.pathname = '/login';
    pendingUrl.searchParams.set('pending', '1');
    return NextResponse.redirect(pendingUrl);
  }

  if (isAccountRejected(session.status)) {
    const rejectedUrl = req.nextUrl.clone();
    rejectedUrl.pathname = '/login';
    rejectedUrl.searchParams.set('rejected', '1');
    return NextResponse.redirect(rejectedUrl);
  }

  if (isAccountBlocked(session.status)) {
    const blockedUrl = req.nextUrl.clone();
    blockedUrl.pathname = '/login';
    blockedUrl.searchParams.set('blocked', '1');
    return NextResponse.redirect(blockedUrl);
  }

  if (
    (session.role === 'staff' || session.role === 'collector') &&
    session.status !== 'approved'
  ) {
    const pendingUrl = req.nextUrl.clone();
    pendingUrl.pathname = '/login';
    pendingUrl.searchParams.set('pending', '1');
    return NextResponse.redirect(pendingUrl);
  }

  if (!isRouteStatusAuthorized(session.role, session.status, pathname)) {
    const redirectUrl = req.nextUrl.clone();
    redirectUrl.pathname = getRoleHomePath(session.role);
    redirectUrl.searchParams.set('denied', '1');
    return NextResponse.redirect(redirectUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/student',
    '/student/:path*',
    '/staff',
    '/staff/:path*',
    '/collector',
    '/collector/:path*',
    '/admin',
    '/admin/:path*',
  ],
};
