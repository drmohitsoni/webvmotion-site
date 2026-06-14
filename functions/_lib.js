// ════════════════════════════════════════════════════════════════
//  WEBVMOTION · shared auth helpers (Cloudflare Pages Functions)
//  Real password hashing (PBKDF2-HMAC-SHA256) + signed session cookies.
//  No secrets ever reach the browser.
// ════════════════════════════════════════════════════════════════

const enc = new TextEncoder();
const dec = new TextDecoder();

// ---- base64url helpers ----
export function b64urlEncode(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---- password hashing (PBKDF2, 210k iterations) ----
const PBKDF2_ITERATIONS = 100000;

export async function hashPassword(password, saltBytes) {
  const salt = saltBytes || crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial, 256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64urlEncode(salt)}$${b64urlEncode(bits)}`;
}

// constant-time compare
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyPassword(password, stored) {
  try {
    const [scheme, iterStr, saltB64] = stored.split('$');
    if (scheme !== 'pbkdf2') return false;
    const salt = b64urlDecode(saltB64);
    const recomputed = await hashPassword(password, salt);
    return timingSafeEqual(recomputed, stored);
  } catch { return false; }
}

// ---- signed session token (stateless, HMAC-SHA256) ----
async function hmacKey(secret) {
  return crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']
  );
}

export async function createSession(payload, secret, maxAgeSec = 60 * 60 * 8) {
  const body = { ...payload, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + maxAgeSec };
  const data = b64urlEncode(enc.encode(JSON.stringify(body)));
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return `${data}.${b64urlEncode(sig)}`;
}

export async function verifySession(token, secret) {
  if (!token || token.indexOf('.') < 0) return null;
  const [data, sigB64] = token.split('.');
  const key = await hmacKey(secret);
  const ok = await crypto.subtle.verify('HMAC', key, b64urlDecode(sigB64), enc.encode(data));
  if (!ok) return null;
  let body;
  try { body = JSON.parse(dec.decode(b64urlDecode(data))); } catch { return null; }
  if (!body.exp || body.exp < Math.floor(Date.now() / 1000)) return null;
  return body;
}

// ---- cookie helpers ----
export function sessionCookie(token, maxAgeSec = 60 * 60 * 8) {
  return `wvm_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}
export function clearCookie() {
  return `wvm_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
export function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  const m = header.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? m[1] : null;
}

// ---- responses ----
export function json(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extraHeaders }
  });
}

// ---- session secret (must be set in Cloudflare env) ----
export function getSecret(env) {
  const s = env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error('SESSION_SECRET is not configured');
  return s;
}

// ---- simple per-IP rate limiting using KV (best-effort) ----
export async function rateLimit(env, key, limit = 8, windowSec = 300) {
  if (!env.WVM_KV) return true; // if KV missing, don't block (fail open in dev)
  const k = `rl:${key}`;
  const cur = parseInt((await env.WVM_KV.get(k)) || '0', 10);
  if (cur >= limit) return false;
  await env.WVM_KV.put(k, String(cur + 1), { expirationTtl: windowSec });
  return true;
}

export function validEmail(e) {
  return typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;
}
