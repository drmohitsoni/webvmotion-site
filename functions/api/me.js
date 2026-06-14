// GET /api/me  -> returns current session (or 401)
import { verifySession, readCookie, json, getSecret } from '../_lib.js';

export async function onRequestGet({ request, env }) {
  let secret;
  try { secret = getSecret(env); } catch { return json({ error: 'not_configured' }, 500); }
  const token = readCookie(request, 'wvm_session');
  const session = token ? await verifySession(token, secret) : null;
  if (!session) return json({ authenticated: false }, 401);
  return json({ authenticated: true, role: session.role, name: session.name || '', sub: session.sub });
}
