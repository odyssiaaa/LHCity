/**
 * LogHorizon City — Shared Frontend Utilities
 * Consolidated sanitization, formatting, and canonical role helpers used by both index.html and admin.html.
 */
(() => {
  'use strict';

  const OFFICIAL_STAFF_ROLES = [
    { key: 'Founder', division: 'Founder', role: 'Founder', color: 'violet' },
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

  function safeMediaUrl(value, fallback = '/assets/Logo%20LHC.png') {
    const url = String(value ?? '').trim();
    if (/^\/api\/media\?id=img_[A-Za-z0-9_-]{6,60}(?:&[A-Za-z0-9_=&.-]*)?$/.test(url)) {
      return url;
    }
    if (/^data:image\/(?:webp|jpeg|jpg|png|gif);base64,[A-Za-z0-9+/=]{16,1200000}$/i.test(url)) {
      return url;
    }
    const normalized = url.replace(/^\.\/assets\//, '/assets/').replace(/ /g, '%20');
    const localPath = normalized.split(/[?#]/, 1)[0];
    if (
      /^\/assets\/[A-Za-z0-9._/%-]+$/.test(localPath) &&
      !localPath.split('/').includes('..') &&
      !/\.html?$/i.test(localPath) &&
      /^[A-Za-z0-9._~!$&'()*+,;=:@%/?-]+$/.test(normalized)
    ) {
      if (
        !normalized.includes('?') &&
        /^\/assets\/(?:news-night-crowd|news-car-meet|news-pd-patrol|house-high-class|gallery-vinewood|gallery-san-fierro|gallery-dock-harbor)\.jpg$/i.test(localPath)
      ) {
        return `${normalized}?v=20261223-gtasa`;
      }
      return normalized;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
        return parsed.href;
      }
    } catch {}
    return fallback;
  }

  function safeEvidenceImageUrl(value, fallback = '/assets/vehicle-placeholder.svg') {
    const direct = safeMediaUrl(value, '');
    if (direct) return direct;
    const url = String(value ?? '').trim();
    try {
      const parsed = new URL(url);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password) {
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

  function safeIosInstallUrl(value, fallback = 'https://resa-mp.com') {
    const url = String(value ?? '').trim();
    if (/^itms-services:\/\/\?action=download-manifest&url=/i.test(url)) {
      try {
        const query = url.slice(url.indexOf('?') + 1);
        const params = new URLSearchParams(query);
        const manifestUrl = params.get('url') || '';
        const parsedManifest = new URL(manifestUrl);
        if (parsedManifest.protocol === 'https:' && !parsedManifest.username && !parsedManifest.password) {
          return url;
        }
      } catch {}
    }
    return safeLinkUrl(url, fallback);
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
    if (/\b(founder|owner)\b/.test(r) || (/\b(founder|owner)\b/.test(d) && !r)) return { role: 'Founder', division: 'Founder' };
    if (/\b(lead|head|kepala)\b.*\b(dev|developer)\b/.test(r)) return { role: 'Lead Developer', division: 'Developer' };
    if (/\b(dev|developer|scripter)\b/.test(r) || (d === 'developer' && !r)) return { role: 'Developer', division: 'Developer' };
    if (/\b(head|lead|kepala)\b.*\badmin\b/.test(r)) return { role: 'Head Admin', division: 'Admin' };
    if (/\badmin\b/.test(r) || (d === 'admin' && !r)) return { role: 'Admin', division: 'Admin' };
    if (/\b(pengurus|management)\b/.test(r) || /\b(pengurus|management|developer & admin)\b/.test(d)) {
      return /\b(dev|developer|scripter)\b/.test(r)
        ? { role: 'Developer', division: 'Developer' }
        : { role: 'Admin', division: 'Admin' };
    }
    if (/\b(head|lead|kepala)\b.*\b(staff|helper)\b/.test(r)) return { role: 'Head Staff & Helper', division: 'Staff & Helper' };
    if (/\b(streamer|creator|konten)\b/.test(r) || d === 'official streamer' || d === 'streamer') return { role: 'Official Streamer', division: 'Official Streamer' };
    return { role: 'Staff & Helper', division: 'Staff & Helper' };
  }

  function isImageUrl(value) {
    const url = String(value ?? '').trim();
    if (!url) return false;
    if (/^\/api\/media\?id=img_[A-Za-z0-9_-]{6,60}(?:&[A-Za-z0-9_=&.-]*)?$/.test(url)) return true;
    if (/^data:image\/(?:webp|jpeg|jpg|png|gif);base64,/i.test(url)) return true;
    if (/^(?:\/|\.\/)assets\/[A-Za-z0-9._/% -]+\.(?:png|jpe?g|webp|gif|avif|svg)(?:[?#].*)?$/i.test(url)) return true;
    try {
      const parsed = new URL(url);
      if (/\.(?:png|jpe?g|webp|gif|avif|bmp)(?:$|\?)/i.test(parsed.pathname + parsed.search)) return true;
      if (/(?:imgur\.com|discordapp\.net|discordapp\.com|discord\.com|ibb\.co|postimg\.cc|postimg\.org|gyazo\.com|googleusercontent\.com|githubusercontent\.com|r2\.dev|logcity\.web\.id|open\.mp)$/i.test(parsed.hostname)) return true;
      if (parsed.protocol === 'https:' && /\/(?:media|uploads|images|img|attachments|files|screenshots?)\//i.test(parsed.pathname)) return true;
    } catch {}
    return false;
  }

  function formatBytesCompact(bytes) {
    const num = Number(bytes) || 0;
    if (num < 1024) return `${num} B`;
    if (num < 1024 * 1024) return `${Math.round(num / 1024)} KB`;
    return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function compressImageFile(file, { maxDim = 1280, quality = 0.78 } = {}) {
    if (!file) throw new Error('File gambar tidak ditemukan.');
    const mime = String(file.type || '').toLowerCase();
    const looksLikeImg = mime.startsWith('image/') || /\.(?:png|jpe?g|webp|gif)$/i.test(String(file.name || ''));
    if (!looksLikeImg || mime === 'image/svg+xml') {
      throw new Error('Pilih file foto berformat PNG, JPG, WebP, atau GIF.');
    }

    const readViaFileReader = () =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.readAsDataURL(file);
      });

    const loadImage = (src) =>
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('File bukan gambar valid atau rusak.'));
        img.src = src;
      });

    let objectUrl = '';
    try {
      objectUrl = URL.createObjectURL(file);
      const img = await loadImage(objectUrl);
      const srcW = Math.max(1, img.naturalWidth || img.width || 1);
      const srcH = Math.max(1, img.naturalHeight || img.height || 1);
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const targetW = Math.max(1, Math.round(srcW * scale));
      const targetH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        const raw = await readViaFileReader();
        return { dataUrl: raw, mimeType: mime || 'image/png', width: srcW, height: srcH, byteSize: file.size || 0 };
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      let outMime = 'image/webp';
      let dataUrl = canvas.toDataURL('image/webp', quality);
      if (!dataUrl.startsWith('data:image/webp')) {
        outMime = 'image/jpeg';
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }
      const b64 = dataUrl.split(',')[1] || '';
      const byteSize = Math.floor((b64.length * 3) / 4);
      return {
        dataUrl,
        mimeType: outMime,
        width: targetW,
        height: targetH,
        byteSize,
      };
    } finally {
      if (objectUrl) {
        try { URL.revokeObjectURL(objectUrl); } catch {}
      }
    }
  }

  async function uploadCompressedImage(file, { maxDim = 1280, quality = 0.78 } = {}) {
    const compressed = await compressImageFile(file, { maxDim, quality });
    const res = await fetch('/api/media', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dataUrl: compressed.dataUrl,
        mimeType: compressed.mimeType,
        filename: String(file.name || 'screenshot.webp').slice(0, 120),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !data?.url) {
      throw new Error(data?.message || 'Gagal mengunggah gambar (pastikan sudah login Discord).');
    }
    return {
      id: data.id,
      url: data.url,
      mimeType: data.mimeType || compressed.mimeType,
      size: Number(data.size) || compressed.byteSize,
      width: compressed.width,
      height: compressed.height,
      dataUrl: compressed.dataUrl,
    };
  }

  function renderHandlerBadgeHtml(reportOrHandler = {}) {
    const name = String(reportOrHandler?.handled_by_name || reportOrHandler?.name || '').trim();
    if (!name) {
      return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-800/80 text-zinc-400 border border-white/10"><span class="w-1.5 h-1.5 rounded-full bg-zinc-500"></span>Menunggu Penanganan Staff</span>';
    }
    const role = String(reportOrHandler?.handled_by_role || reportOrHandler?.role || 'Staff').trim();
    const isFounder = Boolean(reportOrHandler?.handled_by_is_founder) || /\b(founder|owner)\b/i.test(role);
    const avatarUrl = safeMediaUrl(reportOrHandler?.handled_by_avatar || reportOrHandler?.avatar || '', '');
    const avatarHtml = avatarUrl
      ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" class="w-5 h-5 rounded-full object-cover shrink-0 ${isFounder ? 'ring-1 ring-violet-400' : 'ring-1 ring-white/20'}" />`
      : '';
    if (isFounder) {
      return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-violet-500/15 border border-violet-400/45 text-zinc-100 shadow-[0_0_12px_rgba(139,92,246,0.18)]">${avatarHtml}${renderFounderCrownSvg('w-3.5 h-3.5 text-violet-300')}<span class="text-[10px] uppercase tracking-wider font-extrabold text-violet-300">Founder</span><span class="founder-name-gold font-bold">${escapeHtml(name)}</span></span>`;
    }
    let roleTone = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    if (/dev/i.test(role)) roleTone = 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    else if (/admin/i.test(role)) roleTone = 'bg-purple-500/15 text-purple-300 border-purple-500/30';
    else if (/pengurus/i.test(role)) roleTone = 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-900/90 border border-white/15 text-zinc-200">${avatarHtml}<span class="px-1.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${roleTone}">${escapeHtml(role)}</span><span class="font-semibold text-white">${escapeHtml(name)}</span></span>`;
  }

  function mountImageUploader(container, opts = {}) {
    if (!container) return null;
    if (container._lhUploader && typeof container._lhUploader.destroy === 'function') {
      container._lhUploader.destroy();
    }
    const linkedInput = typeof opts.inputEl === 'string' ? document.querySelector(opts.inputEl) : opts.inputEl || null;
    const allowPaste = opts.allowPaste !== false;
    const compact = Boolean(opts.compact);
    const labelText = String(opts.label || 'Upload Foto (Auto-Kompres WebP)');
    const hintText = String(
      opts.hint || (allowPaste ? 'Drag & drop, pilih file, atau Ctrl+V paste screenshot' : 'Drag & drop atau pilih foto (maks 1280px)')
    );
    const maxDim = Number(opts.maxDim) || 1280;
    const quality = Number(opts.quality) || 0.78;
    const urlFallbackTarget = typeof opts.urlContainerEl === 'string'
      ? document.querySelector(opts.urlContainerEl)
      : opts.urlContainerEl || null;

    container.innerHTML = `
      <div class="lh-uploader-box rounded-xl border border-dashed border-white/15 bg-zinc-950/65 hover:border-violet-400/40 transition-colors ${compact ? 'p-2.5' : 'p-3.5'}">
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden" data-uploader-file />
        <div class="flex items-center gap-3 flex-wrap">
          <div class="hidden shrink-0 relative" data-uploader-thumb-wrap>
            <img data-uploader-thumb alt="Preview" class="${compact ? 'w-11 h-11' : 'w-14 h-14'} rounded-lg object-cover border border-white/15 bg-zinc-900 cursor-zoom-in" />
          </div>
          <div class="flex-1 min-w-[160px]">
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" data-uploader-pick class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white transition-colors min-h-[34px]">
                <svg class="w-3.5 h-3.5 text-violet-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12"/></svg>
                <span>${escapeHtml(labelText)}</span>
              </button>
              <button type="button" data-uploader-clear class="hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-xs font-semibold text-red-300 transition-colors min-h-[34px]">Hapus Foto</button>
              ${urlFallbackTarget ? '<button type="button" data-uploader-toggle-url class="text-[11px] text-zinc-400 hover:text-zinc-200 underline underline-offset-2 ml-auto">Atau tempel URL</button>' : ''}
            </div>
            <p data-uploader-status class="text-[11px] text-zinc-400 mt-1.5 leading-snug">${escapeHtml(hintText)}</p>
          </div>
        </div>
      </div>
    `;

    const boxEl = container.querySelector('.lh-uploader-box');
    const fileInput = container.querySelector('[data-uploader-file]');
    const pickBtn = container.querySelector('[data-uploader-pick]');
    const clearBtn = container.querySelector('[data-uploader-clear]');
    const toggleUrlBtn = container.querySelector('[data-uploader-toggle-url]');
    const thumbWrap = container.querySelector('[data-uploader-thumb-wrap]');
    const thumbImg = container.querySelector('[data-uploader-thumb]');
    const statusEl = container.querySelector('[data-uploader-status]');

    let currentUrl = linkedInput ? String(linkedInput.value || '').trim() : '';

    const setStatus = (msg, tone = 'muted') => {
      if (!statusEl) return;
      statusEl.textContent = msg;
      statusEl.className = 'text-[11px] mt-1.5 leading-snug ' + (
        tone === 'error'
          ? 'text-red-400 font-medium'
          : tone === 'success'
            ? 'text-emerald-400 font-medium'
            : tone === 'busy'
              ? 'text-violet-300 font-medium'
              : 'text-zinc-400'
      );
    };

    const syncPreview = (url) => {
      currentUrl = String(url || '').trim();
      const showImg = isImageUrl(currentUrl);
      if (thumbWrap && thumbImg) {
        if (showImg) {
          thumbImg.src = safeMediaUrl(currentUrl, '');
          thumbWrap.classList.remove('hidden');
        } else {
          thumbImg.removeAttribute('src');
          thumbWrap.classList.add('hidden');
        }
      }
      if (clearBtn) {
        clearBtn.classList.toggle('hidden', !currentUrl);
      }
    };

    const emitValue = (url, meta = null) => {
      const next = String(url || '').trim();
      if (linkedInput) {
        linkedInput.value = next;
        linkedInput.dispatchEvent(new Event('input', { bubbles: true }));
        linkedInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      syncPreview(next);
      if (typeof opts.onChange === 'function') {
        opts.onChange(next, meta);
      }
    };

    const handleFile = async (file) => {
      if (!file) return;
      pickBtn.disabled = true;
      setStatus('Mengompres & mengunggah foto ke server...', 'busy');
      try {
        const result = await uploadCompressedImage(file, { maxDim, quality });
        emitValue(result.url, result);
        setStatus(`Foto terkompresi (${formatBytesCompact(result.size)} • ${result.width}x${result.height}px) siap dikirim.`, 'success');
      } catch (err) {
        setStatus(err?.message || 'Gagal memproses foto.', 'error');
      } finally {
        pickBtn.disabled = false;
        if (fileInput) fileInput.value = '';
      }
    };

    const onPick = () => fileInput && fileInput.click();
    const onFileChange = () => {
      const file = fileInput?.files?.[0];
      if (file) handleFile(file);
    };
    const onClear = () => {
      emitValue('');
      setStatus(hintText, 'muted');
    };
    const onDragOver = (e) => {
      e.preventDefault();
      boxEl.classList.add('border-violet-400', 'bg-violet-500/5');
    };
    const onDragLeave = () => {
      boxEl.classList.remove('border-violet-400', 'bg-violet-500/5');
    };
    const onDrop = (e) => {
      e.preventDefault();
      boxEl.classList.remove('border-violet-400', 'bg-violet-500/5');
      const file = e.dataTransfer?.files?.[0];
      if (file) handleFile(file);
    };
    const onPaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.kind === 'file' && String(item.type || '').startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            handleFile(blob);
            break;
          }
        }
      }
    };
    const onInputSync = () => syncPreview(linkedInput.value);
    const onToggleUrl = () => {
      if (urlFallbackTarget) {
        urlFallbackTarget.classList.toggle('hidden');
      }
    };
    const onThumbClick = () => {
      if (currentUrl && typeof opts.onPreview === 'function') {
        opts.onPreview(currentUrl);
      } else if (currentUrl && typeof window.openLightboxMedia === 'function') {
        window.openLightboxMedia(currentUrl, 'Preview Foto');
      }
    };

    pickBtn?.addEventListener('click', onPick);
    fileInput?.addEventListener('change', onFileChange);
    clearBtn?.addEventListener('click', onClear);
    toggleUrlBtn?.addEventListener('click', onToggleUrl);
    thumbImg?.addEventListener('click', onThumbClick);
    boxEl?.addEventListener('dragover', onDragOver);
    boxEl?.addEventListener('dragleave', onDragLeave);
    boxEl?.addEventListener('drop', onDrop);
    if (linkedInput) linkedInput.addEventListener('input', onInputSync);

    const pasteHost = allowPaste
      ? (typeof opts.pasteTarget === 'string' ? document.querySelector(opts.pasteTarget) : opts.pasteTarget || container)
      : null;
    if (pasteHost) pasteHost.addEventListener('paste', onPaste);

    syncPreview(currentUrl);

    const controller = {
      setValue(url) {
        syncPreview(url);
        if (url && isImageUrl(url)) {
          setStatus('Foto lampiran aktif. Klik Hapus Foto atau unggah ulang untuk mengganti.', 'muted');
        } else {
          setStatus(hintText, 'muted');
        }
      },
      getValue() {
        return linkedInput ? String(linkedInput.value || '').trim() : currentUrl;
      },
      clear: onClear,
      uploadFile: handleFile,
      destroy() {
        pickBtn?.removeEventListener('click', onPick);
        fileInput?.removeEventListener('change', onFileChange);
        clearBtn?.removeEventListener('click', onClear);
        toggleUrlBtn?.removeEventListener('click', onToggleUrl);
        thumbImg?.removeEventListener('click', onThumbClick);
        boxEl?.removeEventListener('dragover', onDragOver);
        boxEl?.removeEventListener('dragleave', onDragLeave);
        boxEl?.removeEventListener('drop', onDrop);
        if (linkedInput) linkedInput.removeEventListener('input', onInputSync);
        if (pasteHost) pasteHost.removeEventListener('paste', onPaste);
      },
    };
    container._lhUploader = controller;
    return controller;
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

  function resolveVehiclePricing(vehicle, nowMs = Date.now()) {
    const rawPrice = Math.max(0, Math.round(Number(vehicle && vehicle.price) || 0));
    const rawOriginal = Math.max(0, Math.round(Number((vehicle && vehicle.original_price) ?? (vehicle && vehicle.price)) || 0));
    const basePrice = rawOriginal > 0 ? Math.max(rawOriginal, rawPrice) : rawPrice;
    const rawPromoBadge = String((vehicle && vehicle.promo_badge) || '').trim();
    const isFlashFlag = Boolean(vehicle && vehicle.is_flash_sale);
    const flashEndStr = String((vehicle && vehicle.flash_sale_end_at) || '').trim();
    const flashEndMs = flashEndStr ? Date.parse(flashEndStr) : NaN;
    const flashExpired = isFlashFlag && Number.isFinite(flashEndMs) && flashEndMs <= nowMs;

    if (flashExpired) {
      return {
        originalPrice: basePrice,
        effectivePrice: basePrice,
        discountPercent: 0,
        discountType: 'percent',
        discountAmount: 0,
        savedAmount: 0,
        isDiscountActive: false,
        isFlashSaleActive: false,
        flashSaleEndAt: '',
        promoBadge: '',
        remainingMs: 0,
      };
    }

    let effectivePrice = basePrice;
    let discountPercent = 0;
    let discountType = 'percent';
    let savedAmount = 0;
    const rawType = String(vehicle && vehicle.discount_type || '').toLowerCase().trim();
    const rawFixedAmount = Number(vehicle && vehicle.discount_amount);
    const rawPercent = Number(vehicle && vehicle.discount_percent);
    const rawDiscountPrice = Number(vehicle && vehicle.discount_price);

    if (rawType === 'fixed' && Number.isFinite(rawFixedAmount) && rawFixedAmount > 0 && basePrice > 0) {
      const cut = Math.min(basePrice, Math.max(0, Math.round(rawFixedAmount)));
      effectivePrice = Math.max(0, basePrice - cut);
      savedAmount = Math.max(0, basePrice - effectivePrice);
      discountPercent = savedAmount > 0 ? Math.min(99, Math.max(1, Math.round((savedAmount / basePrice) * 100))) : 0;
      discountType = 'fixed';
    } else if (rawType !== 'fixed' && Number.isFinite(rawPercent) && rawPercent > 0 && rawPercent < 100 && basePrice > 0) {
      discountPercent = Math.min(95, Math.max(1, Math.round(rawPercent)));
      const roundedThousand = Math.round((basePrice * (100 - discountPercent)) / 100000) * 1000;
      effectivePrice = roundedThousand >= 1000 && roundedThousand < basePrice
        ? roundedThousand
        : Math.max(0, Math.round((basePrice * (100 - discountPercent)) / 100));
      savedAmount = Math.max(0, basePrice - effectivePrice);
      discountType = 'percent';
    } else if (Number.isFinite(rawDiscountPrice) && rawDiscountPrice >= 0 && rawDiscountPrice < basePrice) {
      effectivePrice = Math.max(0, Math.round(rawDiscountPrice));
      savedAmount = Math.max(0, basePrice - effectivePrice);
      discountPercent = savedAmount > 0 ? Math.min(99, Math.max(1, Math.round((savedAmount / basePrice) * 100))) : 0;
      discountType = rawType === 'fixed' ? 'fixed' : 'percent';
    }

    const isDiscountActive = effectivePrice < basePrice && savedAmount > 0;
    const isFlashSaleActive = isFlashFlag && (!Number.isFinite(flashEndMs) || flashEndMs > nowMs);
    const remainingMs = isFlashSaleActive && Number.isFinite(flashEndMs) ? Math.max(0, flashEndMs - nowMs) : 0;

    return {
      originalPrice: basePrice,
      effectivePrice: isDiscountActive ? effectivePrice : basePrice,
      discountPercent: isDiscountActive ? discountPercent : 0,
      discountType: isDiscountActive ? discountType : 'percent',
      discountAmount: isDiscountActive ? savedAmount : 0,
      savedAmount: isDiscountActive ? savedAmount : 0,
      isDiscountActive,
      isFlashSaleActive,
      flashSaleEndAt: isFlashSaleActive ? flashEndStr : '',
      promoBadge: isDiscountActive ? rawPromoBadge : '',
      remainingMs,
    };
  }

  function formatCountdown(remainingMs) {
    const totalSec = Math.max(0, Math.floor((Number(remainingMs) || 0) / 1000));
    const days = Math.floor(totalSec / 86400);
    const hrs = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (days > 0) return `${days}h ${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
    return `${pad(hrs)} : ${pad(mins)} : ${pad(secs)}`;
  }

  function renderFounderCrownSvg(sizeClass = 'w-4 h-4') {
    return `<svg viewBox="0 0 24 24" class="founder-crown-anim ${sizeClass} shrink-0" fill="currentColor" aria-hidden="true"><path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm0 2h14v2a1 1 0 01-1 1H6a1 1 0 01-1-1v-2z"/></svg>`;
  }

  async function safeParseResponse(res) {
    const rawText = await res.text();
    const cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!cleaned) {
      return {
        ok: res.ok,
        status: res.status,
        isHtml: false,
        data: res.ok
          ? { success: true }
          : { success: false, error: `HTTP ${res.status}`, message: `Server tidak mengembalikan data (HTTP ${res.status}).` },
      };
    }
    const looksHtml = /^<(?:!doctype|html|head|body|title|h1|div|p)\b/i.test(cleaned);
    if (!looksHtml) {
      try {
        const jsonText = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
        const parsed = JSON.parse(jsonText);
        return {
          ok: res.ok,
          status: res.status,
          isHtml: false,
          data: parsed,
        };
      } catch {
        // Fall through to clean human-readable error message
      }
    }
    const friendlyMsg = res.status === 503 || res.status === 502 || res.status === 504
      ? `Layanan server sementara sibuk atau timeout (HTTP ${res.status}). Silakan coba lagi beberapa detik.`
      : `Respons server tidak valid (HTTP ${res.status}). Silakan coba muat ulang halaman.`;
    return {
      ok: false,
      status: res.status,
      isHtml: looksHtml,
      data: {
        success: false,
        error: `HTTP ${res.status}`,
        message: friendlyMsg,
      },
    };
  }

  async function safeApiFetch(url, options = {}) {
    const method = String(options.method || 'GET').toUpperCase();
    const fetchOptions = {
      credentials: options.credentials || 'include',
      ...options,
    };
    if (method === 'GET' && fetchOptions.cache === undefined) {
      fetchOptions.cache = 'no-store';
    }
    const res = await fetch(url, fetchOptions);
    const parsed = await safeParseResponse(res);
    return {
      res,
      ok: res.ok && !parsed.isHtml,
      status: res.status,
      isHtml: parsed.isHtml,
      data: parsed.data,
    };
  }

  async function fetchJSON(url, options = {}) {
    const result = await safeApiFetch(url, options);
    if (!result.ok || result.data?.success === false) {
      throw new Error(result.data?.message || result.data?.error || `HTTP ${result.status}`);
    }
    return result.data;
  }

  let sharedToastTimer = null;
  function showToast(message, isErrorOrTone = false, durationMs) {
    const isError = isErrorOrTone === true || isErrorOrTone === 'error';
    const timeout = Number.isFinite(durationMs) ? durationMs : (isError ? 4400 : 3000);

    const toast = document.getElementById('toast') || document.getElementById('staff-toast');
    if (!toast) return false;

    const toastMsg =
      document.getElementById('toast-message') ||
      document.getElementById('staff-toast-msg') ||
      toast.querySelector('[data-toast-message]');
    if (!toastMsg) return false;

    toastMsg.textContent = String(message || '');
    const toastIcon = document.getElementById('toast-icon');
    if (toastIcon) {
      toastIcon.textContent = isError ? '⚠️' : '✓';
      toastIcon.className = isError ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold';
    }
    const dot = document.getElementById('staff-toast-dot') || toast.querySelector('span.rounded-full');
    if (dot) {
      dot.classList.toggle('bg-rose-400', isError);
      dot.classList.toggle('bg-emerald-400', !isError);
    }

    if (toast.id === 'staff-toast') {
      toast.classList.remove('hidden');
      if (sharedToastTimer) clearTimeout(sharedToastTimer);
      sharedToastTimer = setTimeout(() => toast.classList.add('hidden'), timeout);
      return true;
    }

    toast.classList.toggle('border-rose-500/70', isError);
    toast.classList.toggle('bg-rose-950/90', isError);
    toast.classList.toggle('border-indigo-500/40', !isError);
    toast.classList.add('show');
    if (sharedToastTimer) clearTimeout(sharedToastTimer);
    sharedToastTimer = setTimeout(() => toast.classList.remove('show'), timeout);
    return true;
  }

  async function copyText(text, successMsg = 'Disalin ke clipboard!') {
    const value = String(text ?? '');
    if (!value) return false;
    try {
      await navigator.clipboard.writeText(value);
      if (successMsg) showToast(successMsg);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        if (successMsg) showToast(successMsg);
        return true;
      } catch {
        return false;
      }
    }
  }

  const THEME_STORAGE_KEY = 'lhrp_theme';

  function getTheme() {
    try {
      const saved = String(localStorage.getItem(THEME_STORAGE_KEY) || '').toLowerCase();
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {}
    return document.documentElement.classList.contains('light') ? 'light' : 'dark';
  }

  function renderThemeButtonIcon(theme) {
    const isLight = theme === 'light';
    const sunSvg =
      '<svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m12.728 0l-.707-.707M6.343 6.343l-.707-.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>';
    const moonSvg =
      '<svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>';
    document.querySelectorAll('.lh-theme-toggle-btn').forEach((btn) => {
      const iconSlot = btn.querySelector('[data-theme-icon]') || btn;
      iconSlot.innerHTML = isLight ? moonSvg : sunSvg;
      const labelSlot = btn.querySelector('[data-theme-label]');
      if (labelSlot) labelSlot.textContent = isLight ? 'Mode Gelap' : 'Mode Terang';
      const title = isLight ? 'Beralih ke Mode Gelap' : 'Beralih ke Mode Terang';
      btn.setAttribute('aria-label', title);
      btn.setAttribute('title', title);
      btn.setAttribute('aria-pressed', isLight ? 'true' : 'false');
    });
  }

  function applyTheme(theme = 'dark', persist = true) {
    const normalized = theme === 'light' ? 'light' : 'dark';
    const root = document.documentElement;
    root.classList.toggle('dark', normalized === 'dark');
    root.classList.toggle('light', normalized === 'light');
    root.setAttribute('data-theme', normalized);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', normalized === 'light' ? '#f4f5f8' : '#0b0c10');
    }
    if (persist) {
      try { localStorage.setItem(THEME_STORAGE_KEY, normalized); } catch {}
    }
    renderThemeButtonIcon(normalized);
    return normalized;
  }

  function initThemeSwitcher() {
    applyTheme(getTheme(), false);
    document.querySelectorAll('.lh-theme-toggle-btn').forEach((btn) => {
      if (btn.dataset.themeBound === '1') return;
      btn.dataset.themeBound = '1';
      btn.addEventListener('click', () => {
        const next = getTheme() === 'light' ? 'dark' : 'light';
        applyTheme(next, true);
      });
    });
  }

  if (!window.__lhThemeStorageBound) {
    window.__lhThemeStorageBound = true;
    window.addEventListener('storage', (e) => {
      if (e.key === THEME_STORAGE_KEY && (e.newValue === 'light' || e.newValue === 'dark')) {
        applyTheme(e.newValue, false);
      }
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initThemeSwitcher);
  } else {
    initThemeSwitcher();
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const isSecure = window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (!isSecure) return;
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  }

  const DEFAULT_GLOBAL_CONFIG = Object.freeze({
    serverName: 'LogHorizon City',
    serverHost: '82.25.36.26',
    serverPort: 7035,
    serverIp: '82.25.36.26:7035',
    serverMode: 'N:RP V0.1.6',
    discordInviteUrl: 'https://discord.gg/XkyGGmVaH3',
    discordUpdateChannelId: '1575522888981946473',
  });

  const FOUNDER_BADGE_HTML =
    '<span class="founder-badge-pill inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider shrink-0">👑 FOUNDER / OWNER</span>';

  window.LHShared = {
    DEFAULT_GLOBAL_CONFIG,
    OFFICIAL_STAFF_ROLES,
    SERVER_UPDATE_CATEGORIES,
    FOUNDER_BADGE_HTML,
    escapeHtml,
    escapeHTML: escapeHtml,
    safeMediaUrl,
    safeEvidenceImageUrl,
    safeLinkUrl,
    safeIosInstallUrl,
    formatRupiah,
    formatDateShortId,
    getJakartaMonthKey,
    formatMonthLabelId,
    calculateSpenderTier,
    resolveCanonicalStaffRole,
    resolveVehiclePricing,
    formatCountdown,
    renderFounderCrownSvg,
    isImageUrl,
    compressImageFile,
    uploadCompressedImage,
    renderHandlerBadgeHtml,
    mountImageUploader,
    safeParseResponse,
    safeApiFetch,
    fetchJSON,
    showToast,
    copyText,
    getTheme,
    applyTheme,
    initThemeSwitcher,
    registerServiceWorker,
  };
})();
