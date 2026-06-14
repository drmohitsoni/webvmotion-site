// POST /api/signup  { name, email, password }  -> creates a customer account in KV
import { hashPassword, json, validEmail, rateLimit, getSecret, createSession, sessionCookie } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  let secret;
  try { secret = getSecret(env); } catch { return json({ error: 'Server not configured. Set SESSION_SECRET.' }, 500); }
  if (!env.WVM_KV) return json({ error: 'Account storage not configured. Bind the WVM_KV namespace.' }, 500);

  const ip = request.headers.get('CF-Connecting-IP') || 'anon';
  if (!(await rateLimit(env, `signup:${ip}`, 6, 600))) return json({ error: 'Too many attempts. Please wait a few minutes.' }, 429);

  let data;
  try { data = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const name = (data.name || '').toString().trim().slice(0, 80);
  const email = (data.email || '').toString().trim().toLowerCase();
  const password = (data.password || '').toString();

  if (!name) return json({ error: 'Please enter your name.' }, 400);
  if (!validEmail(email)) return json({ error: 'Please enter a valid email address.' }, 400);
  if (password.length < 8) return json({ error: 'Password must be at least 8 characters.' }, 400);

  const existing = await env.WVM_KV.get(`user:${email}`);
  if (existing) return json({ error: 'An account with this email already exists. Try signing in.' }, 409);

  const passwordHash = await hashPassword(password);
  const record = { name, email, passwordHash, role: 'customer', createdAt: Date.now() };
  await env.WVM_KV.put(`user:${email}`, JSON.stringify(record));

  const token = await createSession({ sub: email, role: 'customer', name }, secret);
  return json({ ok: true, user: { name, email, role: 'customer' } }, 200, { 'Set-Cookie': sessionCookie(token) });
}
