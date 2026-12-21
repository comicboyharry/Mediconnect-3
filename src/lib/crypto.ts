/**
 * MediConnect V2 — Cryptographic primitives using Node's built-in `node:crypto`.
 * - Password hashing: scrypt with per-user random salt + timingSafeEqual.
 * - Session tokens: HMAC-SHA256 signed payload (expires cleanly).
 * - QR card tokens: HMAC-SHA256 opaque verification token (prevents card enumeration).
 * - Razorpay signature & webhook verification: constant-time HMAC-SHA256.
 */

import crypto from 'node:crypto';
import { isVercelProduction } from './env';

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (isVercelProduction()) {
    throw new Error('SESSION_SECRET (min 16 chars) must be configured in production.');
  }
  return 'mediconnect-v2-local-dev-session-secret-change-in-prod';
}

function getQrSecret(): string {
  const secret = process.env.QR_SIGNING_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (isVercelProduction()) {
    throw new Error('QR_SIGNING_SECRET (min 16 chars) must be configured in production.');
  }
  return 'mediconnect-v2-local-dev-qr-secret-change-in-prod';
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function safeEqualHexOrText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface SessionPayload {
  uid: string;
  exp: number; // epoch seconds
}

export function signSessionToken(userId: string, ttlSeconds = 60 * 60 * 24 * 7): string {
  const payload: SessionPayload = {
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  if (!safeEqualHexOrText(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.uid || typeof payload.exp !== 'number') return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function generateQrToken(cardNumber: string): string {
  const mac = crypto
    .createHmac('sha256', getQrSecret())
    .update(`mc-card:${cardNumber.trim().toUpperCase()}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return `${cardNumber.trim().toUpperCase()}.${mac}`;
}

export function verifyQrTokenFormat(token: string): { cardNumber: string; signatureValid: boolean } {
  const cleaned = token.trim().toUpperCase();
  const parts = cleaned.split('.');
  // Strictly reject missing signatures or extra dot segments (F-04 hardening)
  if (parts.length !== 2) {
    return { cardNumber: parts[0] || cleaned, signatureValid: false };
  }
  const [cardNumber, sig] = parts;
  if (!cardNumber || !sig || sig.length !== 16) return { cardNumber, signatureValid: false };
  const expected = crypto
    .createHmac('sha256', getQrSecret())
    .update(`mc-card:${cardNumber}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return { cardNumber, signatureValid: safeEqualHexOrText(sig, expected) };
}

export function verifyRazorpayPaymentSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret: string
): boolean {
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  return safeEqualHexOrText(expected, signature);
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  webhookSecret: string
): boolean {
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');
  return safeEqualHexOrText(expected, signatureHeader);
}

export function generateId(prefix = ''): string {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

export function generateCardNumber(): string {
  const year = new Date().getFullYear().toString().slice(-2);
  const block1 = crypto.randomInt(1000, 9999);
  const block2 = crypto.randomInt(1000, 9999);
  return `MC-${year}-${block1}-${block2}`;
}

export function generateReceiptNumber(): string {
  const yyyymm = new Date().toISOString().slice(0, 7).replace('-', '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `RCPT-${yyyymm}-${rand}`;
}
