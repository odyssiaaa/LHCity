/**
 * Alias endpoint /api/server-status -> /api/status
 */
import { onRequestGet as statusGet } from './status.js';

export const onRequestGet = statusGet;

export async function onRequestHead(ctx) {
  const res = await statusGet(ctx);
  return new Response(null, { status: res.status, headers: res.headers });
}
