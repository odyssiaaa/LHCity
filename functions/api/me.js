import { onRequestGet as sessionGet } from './auth/session.js';

export const onRequestGet = sessionGet;

export async function onRequestHead(ctx) {
  const res = await sessionGet(ctx);
  return new Response(null, { status: res.status, headers: res.headers });
}
