/** Legacy password login is intentionally disabled; use Discord OAuth2. */
import { jsonResponse } from '../_auth.js';
export async function onRequestPost() { return jsonResponse({ success: false, message: 'Login password telah dinonaktifkan. Gunakan Discord OAuth.' }, 410); }
