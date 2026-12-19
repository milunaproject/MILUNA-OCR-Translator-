import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export type ServerApiProvider = 'sumopod' | 'custom';
export type CustomApiFormat = 'openai_compatible' | 'gemini' | 'anthropic';

export interface StoredApiConfig {
  provider: ServerApiProvider;
  apiKey: string;
  model: string;
  customEndpoint: string;
  customFormat: CustomApiFormat;
  maskedKey: string;
  lastTestedAt: string;
  updatedAt: string;
}

export interface PublicApiConfigSummary {
  configured: boolean;
  provider: ServerApiProvider;
  model: string;
  customEndpoint: string;
  customFormat: CustomApiFormat;
  maskedKey: string;
  lastTestedAt: string | null;
  updatedAt: string | null;
  storageNotice: string;
}

interface EncryptedRecord {
  iv: string;
  tag: string;
  ciphertext: string;
}

const SESSION_COOKIE_NAME = 'miluna_sid';
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

// Derive 32-byte AES-256 key from MILUNA_VAULT_SECRET if provided,
// otherwise use an ephemeral cryptographically random key in memory.
const rawSecret = process.env.MILUNA_VAULT_SECRET?.trim();
const VAULT_KEY: Buffer = rawSecret
  ? crypto.createHash('sha256').update(rawSecret).digest()
  : crypto.randomBytes(32);

export const IS_PERSISTENT_SECRET_CONFIGURED = Boolean(rawSecret);

const encryptedSessionVault = new Map<string, EncryptedRecord>();

interface VerifiedTestStamp {
  fingerprint: string;
  verifiedAtMs: number;
  verifiedAtIso: string;
}

const verifiedTestsBySession = new Map<string, VerifiedTestStamp>();
const VERIFICATION_TTL_MS = 10 * 60 * 1000;

export function buildConfigFingerprint(params: {
  provider: ServerApiProvider;
  apiKey: string;
  model: string;
  customEndpoint: string;
  customFormat: CustomApiFormat;
}): string {
  const raw = [
    params.provider,
    params.customEndpoint.trim(),
    params.customFormat,
    params.model.trim().toLowerCase(),
    params.apiKey.trim(),
  ].join('|');
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function markSessionTestVerified(
  sessionId: string,
  params: {
    provider: ServerApiProvider;
    apiKey: string;
    model: string;
    customEndpoint: string;
    customFormat: CustomApiFormat;
  }
): string {
  const verifiedAtIso = new Date().toISOString();
  verifiedTestsBySession.set(sessionId, {
    fingerprint: buildConfigFingerprint(params),
    verifiedAtMs: Date.now(),
    verifiedAtIso,
  });
  return verifiedAtIso;
}

export function consumeSessionVerifiedStamp(
  sessionId: string,
  params: {
    provider: ServerApiProvider;
    apiKey: string;
    model: string;
    customEndpoint: string;
    customFormat: CustomApiFormat;
  }
): string | null {
  const stamp = verifiedTestsBySession.get(sessionId);
  if (!stamp) return null;
  if (Date.now() - stamp.verifiedAtMs > VERIFICATION_TTL_MS) {
    verifiedTestsBySession.delete(sessionId);
    return null;
  }
  const expected = buildConfigFingerprint(params);
  if (stamp.fingerprint !== expected) {
    return null;
  }
  return stamp.verifiedAtIso;
}

export function clearSessionVerification(sessionId: string | null): void {
  if (!sessionId) return;
  verifiedTestsBySession.delete(sessionId);
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 4) {
    return '••••';
  }
  if (trimmed.length <= 8) {
    return `••••${trimmed.slice(-2)}`;
  }
  const prefix = trimmed.startsWith('sk-') ? 'sk-' : '';
  return `${prefix}••••${trimmed.slice(-4)}`;
}

function encryptConfig(config: StoredApiConfig): EncryptedRecord {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_KEY, iv);
  const plaintext = Buffer.from(JSON.stringify(config), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

function decryptConfig(record: EncryptedRecord): StoredApiConfig | null {
  try {
    const iv = Buffer.from(record.iv, 'base64');
    const tag = Buffer.from(record.tag, 'base64');
    const ciphertext = Buffer.from(record.ciphertext, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', VAULT_KEY, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8')) as StoredApiConfig;
  } catch {
    return null;
  }
}

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isHttpsRequest(req: IncomingMessage): boolean {
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  const socket = req.socket as { encrypted?: boolean };
  return Boolean(socket?.encrypted);
}

export function getOrCreateSessionId(req: IncomingMessage, res: ServerResponse): string {
  const cookies = parseCookies(req);
  const existing = cookies[SESSION_COOKIE_NAME];
  if (existing && /^[a-f0-9]{48}$/.test(existing)) {
    return existing;
  }

  const sessionId = crypto.randomBytes(24).toString('hex');
  const isHttps = isHttpsRequest(req);
  const attributes = [
    `${SESSION_COOKIE_NAME}=${sessionId}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    attributes.push('Secure', 'Partitioned');
  }

  res.setHeader('Set-Cookie', attributes.join('; '));
  return sessionId;
}

export function readSessionIdOnly(req: IncomingMessage): string | null {
  const cookies = parseCookies(req);
  const existing = cookies[SESSION_COOKIE_NAME];
  if (existing && /^[a-f0-9]{48}$/.test(existing)) {
    return existing;
  }
  return null;
}

export function getSessionApiConfig(sessionId: string | null): StoredApiConfig | null {
  if (!sessionId) return null;
  const record = encryptedSessionVault.get(sessionId);
  if (!record) return null;
  return decryptConfig(record);
}

export function saveSessionApiConfig(
  sessionId: string,
  input: Omit<StoredApiConfig, 'maskedKey' | 'updatedAt'>
): StoredApiConfig {
  const fullConfig: StoredApiConfig = {
    ...input,
    maskedKey: maskApiKey(input.apiKey),
    updatedAt: new Date().toISOString(),
  };
  encryptedSessionVault.set(sessionId, encryptConfig(fullConfig));
  return fullConfig;
}

export function deleteSessionApiConfig(sessionId: string | null): void {
  if (!sessionId) return;
  encryptedSessionVault.delete(sessionId);
  verifiedTestsBySession.delete(sessionId);
}

export function toPublicSummary(config: StoredApiConfig | null): PublicApiConfigSummary {
  const storageNotice = IS_PERSISTENT_SECRET_CONFIGURED
    ? 'API Key terenkripsi di server per sesi pengguna.'
    : 'API Key terenkripsi di memori server per sesi (akan direset bila server dimulai ulang).';

  if (!config) {
    return {
      configured: false,
      provider: 'sumopod',
      model: 'gpt-4o-mini',
      customEndpoint: '',
      customFormat: 'openai_compatible',
      maskedKey: '',
      lastTestedAt: null,
      updatedAt: null,
      storageNotice,
    };
  }

  return {
    configured: true,
    provider: config.provider,
    model: config.model,
    customEndpoint: config.customEndpoint,
    customFormat: config.customFormat,
    maskedKey: config.maskedKey,
    lastTestedAt: config.lastTestedAt,
    updatedAt: config.updatedAt,
    storageNotice,
  };
}
