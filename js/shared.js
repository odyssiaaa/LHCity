/**
 * LogHorizon City — Shared Frontend Utilities
 * Consolidated sanitization, formatting, and canonical role helpers used by both index.html and admin.html.
 */
(() => {
  'use strict';

  const OFFICIAL_STAFF_ROLES = [
    { key: 'Founder', division: 'Founder', role: 'Founder', color: 'amber' },
    { key: 'Lead Developer', division: 'Developer', role: 'Lead Developer', color: 'sky' },
    { key: 'Developer', division: 'Developer', role: 'Developer', color: 'sky' },
    { key: 'Head Admin', division: 'Admin', role: 'Head Admin', color: 'purple' },
    { key: 'Admin', division: 'Admin', role: 'Admin', color: 'purple' },
    { key: 'Head Staff & Helper', division: 'Staff & Helper', role: 'Head Staff & Helper', color: 'emerald' },
    { key: 'Staff & Helper', division: 'Staff & Helper', role: 'Staff & Helper', color: 'emerald' },
    { key: 'Official Streamer', division: 'Official Streamer', role: 'Official Streamer', color: 'rose' },
  ];

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeMediaUrl(value, fallback = './assets/logo-fallback.svg') {
    const url = String(value ?? '').trim();
    const localPath = url.split(/[?#]/, 1)[0];
    if (
      /^(?:\/|\.\/)assets\/[A-Za-z0-9._/-]+$/.test(localPath) &&
      !localPath.split('/').includes('..') &&
      /^[A-Za-z0-9._~!$&'()*+,;=:@%/?-]+$/.test(url)
    ) {
      return url;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
        return parsed.href;
      }
    } catch {}
    return fallback;
  }

  function safeLinkUrl(value, fallback = '#') {
    const url = String(value ?? '').trim();
    if (/^#[A-Za-z0-9_-]*$/.test(url)) return url;
    if (/^\/(?!\/)[A-Za-z0-9._~!$&'()*+,;=:@%/?#-]*$/.test(url)) return url;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
        return parsed.href;
      }
    } catch {}
    return fallback;
  }

  function formatRupiah(num) {
    return 'Rp ' + (Number(num) || 0).toLocaleString('id-ID');
  }

  function getJakartaMonthKey(date = new Date()) {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
      }).format(date);
    } catch {
      return date.toISOString().slice(0, 7);
    }
  }

  function formatMonthLabelId(monthKey) {
    const months = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
    ];
    const [y, m] = String(monthKey || getJakartaMonthKey()).split('-');
    const idx = Number(m) - 1;
    return months[idx] ? `${months[idx]} ${y}` : monthKey;
  }

  function calculateSpenderTier(totalAmount) {
    const val = Math.max(0, Number(totalAmount) || 0);
    if (val >= 500000) return '👑 Sultan LogHorizon';
    if (val >= 250000) return '💎 Diamond Donatur';
    if (val >= 125000) return '🥇 Royal Gold Donatur';
    if (val >= 60000) return '🥈 Silver Supporter';
    return '🥉 Bronze Citizen';
  }

  function resolveCanonicalStaffRole(rawRole, rawDivision) {
    const r = String(rawRole || '').trim().toLowerCase();
    const d = String(rawDivision || '').trim().toLowerCase();
    if (/\b(founder|owner)\b/.test(r) || (d === 'founder' && !r)) return { role: 'Founder', division: 'Founder' };
    if (/\b(lead|head|kepala)\b.*\b(dev|developer)\b/.test(r)) return { role: 'Lead Developer', division: 'Developer' };
    if (/\b(dev|developer)\b/.test(r) || (d === 'developer' && !r)) return { role: 'Developer', division: 'Developer' };
    if (/\b(head|lead|kepala)\b.*\badmin\b/.test(r)) return { role: 'Head Admin', division: 'Admin' };
    if (/\badmin\b/.test(r) || (d === 'admin' && !r)) return { role: 'Admin', division: 'Admin' };
    if (/\b(head|lead|kepala)\b.*\b(staff|helper)\b/.test(r)) return { role: 'Head Staff & Helper', division: 'Staff & Helper' };
    if (/\b(streamer|creator|konten)\b/.test(r) || d === 'official streamer' || d === 'streamer') return { role: 'Official Streamer', division: 'Official Streamer' };
    return { role: 'Staff & Helper', division: 'Staff & Helper' };
  }

  const SERVER_UPDATE_CATEGORIES = [
    'Server & Gameplay',
    'Website & Portal',
    'Perbaikan Bug',
    'Event Kota',
  ];

  function formatDateShortId(isoStr) {
    if (!isoStr) return '-';
    try {
      const date = new Date(isoStr);
      if (Number.isNaN(date.getTime())) return String(isoStr).slice(0, 10);
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(date);
    } catch {
      return String(isoStr).slice(0, 10);
    }
  }

  window.LHShared = {
    OFFICIAL_STAFF_ROLES,
    SERVER_UPDATE_CATEGORIES,
    escapeHtml,
    safeMediaUrl,
    safeLinkUrl,
    formatRupiah,
    formatDateShortId,
    getJakartaMonthKey,
    formatMonthLabelId,
    calculateSpenderTier,
    resolveCanonicalStaffRole,
  };
})();
