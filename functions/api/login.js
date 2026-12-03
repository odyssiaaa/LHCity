/**
 * LogHorizon City — Cloudflare Pages Function: /api/login
 */

import { buildAdminCookieHeader, getAdminAccounts, jsonResponse, signToken } from '../_auth.js';

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Format JSON tidak valid.' }, 400);
  }

  const username = String((body && body.username) || '').trim();
  const password = String((body && body.password) || '');

  const accounts = getAdminAccounts(env);
  if (accounts.length === 0) {
    return jsonResponse(
      {
        success: false,
        message: 'ADMIN_USERNAME dan ADMIN_PASSWORD belum dikonfigurasi di Cloudflare Pages Environment Variables.',
      },
      500
    );
  }

  const matchedAdmin = accounts.find(
    (acc) => acc.username === username && acc.password === password
  );

  if (!matchedAdmin) {
    return jsonResponse(
      {
        success: false,
        message: 'Nama Admin atau Password salah. Silakan periksa kembali.',
      },
      401
    );
  }

  const token = await signToken(
    {
      username: matchedAdmin.username,
      role: 'founder',
      isFounder: true,
      iat: Date.now(),
      exp: Date.now() + 12 * 60 * 60 * 1000, // 12 jam
    },
    env
  );

  return jsonResponse(
    {
      success: true,
      username: matchedAdmin.username,
      role: 'founder',
      isFounder: true,
      token,
    },
    200,
    { 'Set-Cookie': buildAdminCookieHeader(token, request.url) }
  );
}
