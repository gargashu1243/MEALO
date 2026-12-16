import type { AccountStatus, UserRole } from '@/types/firestore';

export const SESSION_COOKIE_NAME = 'mealo_session';

export interface MealoSessionPayload {
  uid: string;
  role: UserRole;
  status: AccountStatus;
  email: string;
  exp: number;
}

const VALID_ROLES: UserRole[] = ['student', 'staff', 'collector', 'admin'];
const VALID_STATUSES: AccountStatus[] = [
  'approved',
  'pending',
  'rejected',
  'blocked',
  'ACTIVE',
  'BLOCKED',
  'SUSPENDED',
  'PENDING',
];

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder().encode(secret);
  return globalThis.crypto.subtle.importKey(
    'raw',
    enc,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signSessionToken(
  payload: MealoSessionPayload,
  secret: string
): Promise<string> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const encodedPayload = toBase64Url(jsonBytes);
  const key = await importHmacKey(secret);
  const sig = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(encodedPayload)
  );
  const encodedSig = toBase64Url(new Uint8Array(sig));
  return `${encodedPayload}.${encodedSig}`;
}

export async function verifySessionToken(
  token: string,
  secret: string,
  nowEpochSec = Math.floor(Date.now() / 1000)
): Promise<MealoSessionPayload | null> {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(encodedSig);
    const valid = await globalThis.crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(encodedPayload)
    );
    if (!valid) return null;

    const decoded = new TextDecoder().decode(fromBase64Url(encodedPayload));
    const parsed = JSON.parse(decoded) as Partial<MealoSessionPayload>;
    if (
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      !parsed.role ||
      !VALID_ROLES.includes(parsed.role) ||
      !parsed.status ||
      !VALID_STATUSES.includes(parsed.status) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= nowEpochSec
    ) {
      return null;
    }

    return {
      uid: parsed.uid,
      role: parsed.role,
      status: parsed.status,
      email: typeof parsed.email === 'string' ? parsed.email : '',
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}
