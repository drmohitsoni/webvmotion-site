// _middleware.js — runs on every request.
// Protects /portal.html at the edge: if you are not a logged-in EMPLOYEE,
// you are redirected to the login page before the portal HTML is ever served.
import { verifySession, readCookie, getSecret } from './_lib.js';

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const path = url.pathname;

  const protectedPaths = ['/portal.html', '/portal'];
  const isProtected = protectedPaths.includes(path);

  if (isProtected) {
    let secret;
    try { secret = getSecret(env); } catch { return Response.redirect(url.origin + '/login.html?e=config', 302); }
    const token = readCookie(request, 'wvm_session');
    const session = token ? await verifySession(token, secret) : null;
    if (!session || session.role !== 'employee') {
      return Response.redirect(url.origin + '/login.html?next=/portal.html&tab=employee', 302);
    }
  }

  const response = await next();

  // Security headers on every response
  const h = new Headers(response.headers);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'SAMEORIGIN');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: h });
}
