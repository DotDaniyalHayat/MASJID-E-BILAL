import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb } from './db.ts';

const COOKIE_NAME = 'masjid_bilal_admin';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

declare global {
  var __masjidSessionSecret: string | undefined;
}

export function isSessionSecretConfigured(): boolean {
  return Boolean(process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.length >= 16);
}

function getSessionSecret(): string {
  if (isSessionSecretConfigured()) {
    return process.env.ADMIN_SESSION_SECRET!;
  }
  // Stable per-process fallback when ADMIN_SESSION_SECRET env var is omitted
  if (!globalThis.__masjidSessionSecret) {
    globalThis.__masjidSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalThis.__masjidSessionSecret;
}

export interface SessionPayload {
  userId: number;
  username: string;
  email?: string;
  role: string;
  jti: string;
  exp: number;
}

export async function createSessionToken(payload: {
  userId: number;
  username: string;
  email?: string;
  role: string;
}): Promise<string> {
  const jti = crypto.randomUUID();
  const exp = Date.now() + SESSION_TTL_MS;
  const fullPayload: SessionPayload = {
    ...payload,
    jti,
    exp,
  };

  const db = await getDb();
  await db.run(
    `INSERT INTO admin_sessions (token_id, user_id, expires_at, revoked) VALUES (?, ?, ?, 0)`,
    jti,
    payload.userId,
    exp,
  );
  // Best-effort cleanup of expired sessions
  db.run(`DELETE FROM admin_sessions WHERE expires_at < ?`, Date.now()).catch(() => {});

  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    if (!parsed.userId || !parsed.jti) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function extractRequestToken(req: Request): { token: string; source: 'bearer' | 'cookie' | 'none' } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }

  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[COOKIE_NAME];
  if (cookieToken) return { token: cookieToken, source: 'cookie' };

  return { token: '', source: 'none' };
}

export async function getAuthenticatedAdmin(req: Request): Promise<SessionPayload | null> {
  const { token } = extractRequestToken(req);
  if (!token) return null;

  const session = verifySessionToken(token);
  if (!session) return null;

  const db = await getDb();
  const user = await db.get<{ id: number; username: string; email: string; role: string }>(
    `SELECT id, username, email, role FROM admin_users WHERE id = ?`,
    session.userId,
  );
  if (!user) return null;

  const sessionRecord = await db.get<{ revoked: number | string; expires_at: number | string }>(
    `SELECT revoked, expires_at FROM admin_sessions WHERE token_id = ? AND user_id = ?`,
    session.jti,
    user.id,
  );

  if (db.isPersistent) {
    if (!sessionRecord || Number(sessionRecord.revoked) === 1 || Number(sessionRecord.expires_at) < Date.now()) {
      return null;
    }
  } else if (sessionRecord && (Number(sessionRecord.revoked) === 1 || Number(sessionRecord.expires_at) < Date.now())) {
    return null;
  }

  return {
    ...session,
    username: user.username,
    email: user.email,
    role: user.role,
  };
}

export async function revokeRequestSession(req: Request): Promise<void> {
  const { token } = extractRequestToken(req);
  if (!token) return;
  const session = verifySessionToken(token);
  if (!session?.jti) return;
  try {
    const db = await getDb();
    await db.run(`UPDATE admin_sessions SET revoked = 1 WHERE token_id = ?`, session.jti);
  } catch {
    // Best-effort revocation
  }
}

export function getPublicAppUrl(): string {
  const raw = (process.env.VITE_APP_URL || process.env.APP_URL || '').trim();
  if (!raw || raw === 'MY_APP_URL') return '';
  try {
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const parsed = new URL(withProtocol);
    if (
      parsed.protocol === 'http:' &&
      parsed.hostname !== 'localhost' &&
      parsed.hostname !== '127.0.0.1'
    ) {
      parsed.protocol = 'https:';
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath === '/' ? '' : cleanPath}`;
  } catch {
    return '';
  }
}

export function getRequestHost(req: Request): string {
  const fwdHost = req.headers['x-forwarded-host'];
  const raw = Array.isArray(fwdHost) ? fwdHost[0] : fwdHost || req.headers.host || '';
  return String(raw).split(',')[0].trim();
}

export function isAllowedCorsOrigin(origin: string, reqHost?: string): boolean {
  try {
    const parsed = new URL(origin);
    const appUrl = getPublicAppUrl();
    if (appUrl && parsed.origin === new URL(appUrl).origin) {
      return true;
    }
    if (reqHost && parsed.host === reqHost) {
      return true;
    }
    const vercelHosts = [
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_URL,
    ]
      .map((h) => String(h || '').trim())
      .filter(Boolean);
    if (vercelHosts.includes(parsed.host)) {
      return true;
    }
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isRequestHttps(req: Request): boolean {
  const host = getRequestHost(req);
  const isLocalhost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const fwdProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (req.secure || fwdProto === 'https') return true;
  const appUrl = getPublicAppUrl();
  return !isLocalhost && appUrl.startsWith('https://');
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = isRequestHttps(req);
  const attrs = isHttps
    ? 'HttpOnly; Path=/; SameSite=None; Secure; Partitioned'
    : 'HttpOnly; Path=/; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  );
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = isRequestHttps(req);
  const attrs = isHttps
    ? 'HttpOnly; Path=/; SameSite=None; Secure; Partitioned'
    : 'HttpOnly; Path=/; SameSite=Lax';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; ${attrs}; Max-Age=0`);
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { source } = extractRequestToken(req);

    // CSRF protection for cookie-authenticated state-changing requests
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
    if (isMutation && source === 'cookie') {
      const origin = String(req.headers.origin || '').trim();
      const referer = String(req.headers.referer || '').trim();
      const hasCustomHeader = Boolean(req.headers['x-requested-with']);
      const reqHost = getRequestHost(req);

      let originOk = false;
      if (origin) {
        originOk = isAllowedCorsOrigin(origin, reqHost);
      } else if (referer) {
        try {
          originOk = isAllowedCorsOrigin(new URL(referer).origin, reqHost);
        } catch {
          originOk = false;
        }
      }

      if (!originOk && !hasCustomHeader) {
        res.status(403).json({ error: 'Cross-site request validation failed' });
        return;
      }
    }

    const admin = await getAuthenticatedAdmin(req);
    if (!admin) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    (req as Request & { admin?: SessionPayload }).admin = admin;
    next();
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'Authentication check failed' });
  }
}
