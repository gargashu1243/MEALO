import type { OrderMode } from '@/types/firestore';

export interface QrTokenPayload {
  orderId: string;
  userId: string;
  tokenNumber: string;
  mode: OrderMode;
  slotId?: string;
  iat: number;
}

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

async function importQrHmacKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder().encode(secret);
  return globalThis.crypto.subtle.importKey(
    'raw',
    enc,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export function generateUniqueTokenNumber(date = new Date()): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(6));
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `ML-${mm}${dd}-${suffix}`;
}

export async function signQrToken(
  payload: QrTokenPayload,
  secret: string
): Promise<string> {
  const modeCode =
    payload.mode === 'ADVANCE' ? 'A' : payload.mode === 'PRE_ORDER' ? 'P' : 'I';
  const compact = {
    o: payload.orderId,
    u: payload.userId,
    t: payload.tokenNumber,
    m: modeCode,
    ...(payload.slotId ? { s: payload.slotId } : {}),
    i: payload.iat,
  };
  const encodedPayload = toBase64Url(
    new TextEncoder().encode(JSON.stringify(compact))
  );
  const key = await importQrHmacKey(secret);
  const sig = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(encodedPayload)
  );
  const encodedSig = toBase64Url(new Uint8Array(sig));
  return `${encodedPayload}.${encodedSig}`;
}

export async function verifyQrToken(
  token: string,
  secret: string
): Promise<QrTokenPayload | null> {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  try {
    const key = await importQrHmacKey(secret);
    const sigBytes = fromBase64Url(encodedSig);
    const valid = await globalThis.crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(encodedPayload)
    );
    if (!valid) return null;

    const decoded = new TextDecoder().decode(fromBase64Url(encodedPayload));
    const parsed = JSON.parse(decoded) as {
      o?: string;
      u?: string;
      t?: string;
      m?: string;
      s?: string;
      i?: number;
    };
    if (
      typeof parsed.o !== 'string' ||
      typeof parsed.u !== 'string' ||
      typeof parsed.t !== 'string' ||
      (parsed.m !== 'P' && parsed.m !== 'I' && parsed.m !== 'A') ||
      typeof parsed.i !== 'number'
    ) {
      return null;
    }

    const mode: OrderMode =
      parsed.m === 'A'
        ? 'ADVANCE'
        : parsed.m === 'P'
          ? 'PRE_ORDER'
          : 'INSTANT';

    return {
      orderId: parsed.o,
      userId: parsed.u,
      tokenNumber: parsed.t,
      mode,
      ...(typeof parsed.s === 'string' ? { slotId: parsed.s } : {}),
      iat: parsed.i,
    };
  } catch {
    return null;
  }
}
