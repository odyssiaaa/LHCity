/**
 * LogHorizon City — Cloudflare Pages Function: /api/bootstrap
 * Alias Single Source of Truth yang identik dengan /api/site-data dari Cloudflare D1.
 */
export { onRequestGet } from './site-data.js';
