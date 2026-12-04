import crypto from 'node:crypto';
import { db } from './db.js';

export const SESSION_COOKIE = 'asiste_sid';
const SESSION_HOURS = Number(process.env.SESSION_HOURS || 12);
let sessionKey = process.env.SESSION_SECRET || '';

export async function initAuth() {
  if (sessionKey) return;
  const row = await db.prepare("SELECT valor FROM settings WHERE clave = 'session_secret'").get();
  if (row?.valor) {
    sessionKey = row.valor;
    return;
  }
  const candidate = crypto.randomBytes(32).toString('hex');
  await db.prepare(
    "INSERT INTO settings (clave, valor) VALUES ('session_secret', ?) ON CONFLICT(clave) DO NOTHING",
  ).run(candidate);
  const saved = await db.prepare("SELECT valor FROM settings WHERE clave = 'session_secret'").get();
  sessionKey = saved?.valor || candidate;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  try {
    const [algo, salt, hash] = String(stored).split('$');
    if (algo !== 'scrypt' || !salt || !hash) return false;
    const expected = Buffer.from(hash, 'hex');
    const actual = crypto.scryptSync(String(password), salt, 64);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function sign(payload) {
  if (!sessionKey) throw new Error('initAuth debe ejecutarse antes de usar las sesiones.');
  return crypto.createHmac('sha256', sessionKey).update(payload).digest('base64url');
}

export function createSession(userId) {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + SESSION_HOURS * 3600 * 1000 }),
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifySession(token) {
  if (!token || typeof token !== 'string') return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data?.uid || !data?.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const raw = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(raw);
    } catch {
      out[key] = raw;
    }
  }
  return out;
}

export function sessionCookie(token) {
  const secure = process.env.SECURE_COOKIES === '1' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${
    SESSION_HOURS * 3600
  }${secure}`;
}

export function clearSessionCookie() {
  const secure = process.env.SECURE_COOKIES === '1' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function readSession(req) {
  const cookies = parseCookies(req);
  return verifySession(cookies[SESSION_COOKIE]);
}
