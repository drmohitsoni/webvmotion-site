// POST /api/admin-seed  { id, name, password }  Header: X-Setup-Key: <ADMIN_SETUP_KEY>
// One-time tool to create employee accounts with a hashed password.
// SECURITY: set ADMIN_SETUP_KEY in Cloudflare env, run once per employee, then
// DELETE the env var (or this file) so the endpoint can no longer be used.
import { hashPassword, json } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  const setupKey = env.ADMIN_SETUP_KEY;
  if (!setupKey) return json({ error: 'Seeding is disabled (no ADMIN_SETUP_KEY set).' }, 403);
  if (request.headers.get('X-Setup-Key') !== setupKey) return json({ error: 'Unauthorized.' }, 401);
  if (!env.WVM_KV) return json({ error: 'WVM_KV namespace not bound.' }, 500);

  let data;
  try { data = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const id = (data.id || '').toString().trim();
  const name = (data.name || '').toString().trim().slice(0, 80);
  const password = (data.password || '').toString();
  if (!id || !name || password.length < 8) return json({ error: 'id, name, and an 8+ char password are required.' }, 400);

  const passwordHash = await hashPassword(password);
  await env.WVM_KV.put(`emp:${id}`, JSON.stringify({ name, role: 'employee', passwordHash, createdAt: Date.now() }));
  return json({ ok: true, message: `Employee "${id}" created. Now remove ADMIN_SETUP_KEY from your environment.` });
}
