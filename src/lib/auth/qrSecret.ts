import crypto from 'node:crypto';

declare global {
  // eslint-disable-next-line no-var
  var __mealoRuntimeQrSecret: string | undefined;
}

export function getQrSigningSecret(): string {
  const explicit = process.env.QR_SIGNING_SECRET || process.env.SESSION_SECRET;
  if (explicit && explicit.length >= 16) {
    return explicit;
  }
  if (!globalThis.__mealoRuntimeQrSecret) {
    globalThis.__mealoRuntimeQrSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalThis.__mealoRuntimeQrSecret;
}
