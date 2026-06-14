// POST /api/login  { identifier, password, mode }  mode = 'customer' | 'employee'
// One endpoint, one login experience. Customers are looked up by email (user:<email>),
// employees by Employee ID (emp:<id>). Both verify a hashed password from KV.
import { verifyPassword, json, validEmail, rateLimit, getSecret, createSession, sessionCookie } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  let secret;
  try { secret = getSecret(env); } catch { return json({ error: 'Server not configured. Set SESSION_SECRET.' }, 500); }
  if (!env.WVM_KV) return json({ error: 'Account storage not configured. Bind the WVM_KV namespace.' }, 500);

  const ip = request.headers.get('CF-Connecting-IP') || 'anon';
  let data;
  try { data = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  const mode = data.mode === 'employee' ? 'employee' : 'customer';
  const identifier = (data.identifier || '').toString().trim();
  const password = (data.password || '').toString();

  if (!(await rateLimit(env, `login:${ip}`, 10, 300))) return json({ error: 'Too many attempts. Please wait a few minutes.' }, 429);
  if (!identifier || !password) return json({ error: 'Enter your details to continue.' }, 400);

  let key, record;
  if (mode === 'employee') {
    key = `emp:${identifier}`;
  } else {
    const email = identifier.toLowerCase();
    if (!validEmail(email)) return json({ error: 'Enter a valid email address.' }, 400);
    key = `user:${email}`;
  }

  const raw = await env.WVM_KV.get(key);
  // Generic message + always run a hash to reduce user-enumeration / timing leaks
  if (!raw) {
    await verifyPassword(password, 'pbkdf2$210000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    return json({ error: mode === 'employee' ? 'Invalid Employee ID or password.' : 'Invalid email or password.' }, 401);
  }

  try { record = JSON.parse(raw); } catch { return json({ error: 'Account error. Contact support.' }, 500); }
  const ok = await verifyPassword(password, record.passwordHash);
  if (!ok) return json({ error: mode === 'employee' ? 'Invalid Employee ID or password.' : 'Invalid email or password.' }, 401);

  const role = mode === 'employee' ? 'employee' : 'customer';
  const maxAge = role === 'employee' ? 60 * 60 * 8 : 60 * 60 * 24 * 7;
  const token = await createSession({ sub: identifier, role, name: record.name || '' }, secret, maxAge);

  return json(
    { ok: true, role, name: record.name || '', redirect: role === 'employee' ? '/portal.html' : '/account.html' },
    200,
    { 'Set-Cookie': sessionCookie(token, maxAge) }
  );
}
