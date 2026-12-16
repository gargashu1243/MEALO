import crypto from 'node:crypto';
import firebaseConfig from '../../../firebase-applet-config.json';
import type { AccountStatus, UserRole } from '@/types/firestore';

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

async function getFirebasePublicCerts(
  forceRefresh = false
): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }

  const res = await fetch(FIREBASE_CERTS_URL, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${res.status})`);
  }

  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') ?? '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  certCache = {
    certs,
    expiresAtMs: now + Math.max(60, ttlSec) * 1000,
  };
  return certs;
}

export interface VerifiedFirebaseClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  adminClaim: boolean;
  name?: string;
}

export async function verifyFirebaseIdToken(
  idToken: string
): Promise<VerifiedFirebaseClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(
    Buffer.from(headerB64, 'base64url').toString('utf8')
  ) as { alg?: string; kid?: string };
  const payload = JSON.parse(
    Buffer.from(payloadB64, 'base64url').toString('utf8')
  ) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    admin?: boolean;
    name?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Firebase token header');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (
    payload.aud !== firebaseConfig.projectId ||
    payload.iss !== expectedIssuer ||
    !payload.sub ||
    typeof payload.sub !== 'string' ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300
  ) {
    throw new Error('Invalid Firebase token claims');
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Unknown Firebase signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = Buffer.from(sigB64, 'base64url');

  if (!verifier.verify(certPem, signature)) {
    throw new Error('Invalid Firebase ID token signature');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: payload.email_verified === true,
    adminClaim: payload.admin === true,
    name: typeof payload.name === 'string' ? payload.name : undefined,
  };
}

interface FirestoreField {
  stringValue?: string;
}

export interface ResolvedUserAccess {
  role: UserRole;
  status: AccountStatus;
  rejectionReason?: string;
}

async function fetchFirestoreDocumentFields(
  idToken: string,
  collectionName: string,
  docId: string
): Promise<Record<string, FirestoreField> | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/${collectionName}/${encodeURIComponent(docId)}`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    cache: 'no-store',
  });

  if (res.status === 404 || res.status === 403) {
    return null;
  }

  if (!res.ok) {
    throw new Error(`Firestore profile check failed (${res.status})`);
  }

  const docJson = (await res.json()) as {
    fields?: Record<string, FirestoreField>;
  };
  return docJson.fields ?? null;
}

export async function resolveUserAccessFromFirestore(
  idToken: string,
  claims: VerifiedFirebaseClaims
): Promise<ResolvedUserAccess | null> {
  const userFields = await fetchFirestoreDocumentFields(
    idToken,
    'users',
    claims.uid
  );

  const roleVal = userFields?.role?.stringValue?.trim() as UserRole | undefined;
  const statusVal = userFields?.status?.stringValue?.trim() as
    | AccountStatus
    | undefined;
  const rejectionReason = userFields?.rejectionReason?.stringValue;

  if (roleVal && statusVal) {
    return {
      role: roleVal,
      status: statusVal,
      ...(rejectionReason ? { rejectionReason } : {}),
    };
  }

  if (claims.adminClaim) {
    return {
      role: 'admin',
      status: 'approved',
    };
  }

  if (claims.emailVerified) {
    const adminFields = await fetchFirestoreDocumentFields(
      idToken,
      'admins',
      claims.uid
    );
    if (adminFields) {
      return {
        role: 'admin',
        status: 'approved',
      };
    }
  }

  return null;
}
