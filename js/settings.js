/**
 * LogHorizon City — Account Settings Page Logic (/settings)
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const SESSION_KEY = 'lh_user_session';
  const { escapeHtml, safeMediaUrl, safeLinkUrl, formatRupiah } = window.LHShared;

  const BANNER_CLASSES = {
    obsidian: 'bg-[#16161d]',
    'indigo-slate': 'bg-[#17192b]',
    'midnight-steel': 'bg-[#121922]',
    'amber-noir': 'bg-[#1d1812]',
  };

  const FRAME_CATALOG = [
    { id: 'default', label: 'Klasik', hint: 'Terbuka', cls: 'avatar-frame-default' },
    { id: 'indigo', label: 'Indigo', hint: 'Terbuka', cls: 'avatar-frame-indigo' },
    { id: 'silver', label: 'Silver', hint: 'Donasi Rp60rb+', cls: 'avatar-frame-silver' },
    { id: 'bronze', label: 'Royal', hint: 'Donasi Rp125rb+', cls: 'avatar-frame-bronze' },
    { id: 'sultan', label: 'Sultan Emas', hint: 'Donasi Rp500rb+', cls: 'avatar-frame-sultan' },
    { id: 'founder', label: 'Staff / Founder', hint: 'Khusus Pengurus', cls: 'avatar-frame-founder' },
  ];

  let activeTab = 'profil';
  let authState = null;
  let profileData = null;
  let unlockedFrames = ['default', 'indigo'];
  let savedSnapshot = null;
  let draftState = null;
  let toastTimer = null;

  function showToast(msg, isError = false) {
    const t = $('toast');
    const m = $('toast-message');
    if (!t || !m) return;
    m.textContent = msg;
    const dot = t.querySelector('span.rounded-full');
    if (dot) {
      dot.classList.toggle('bg-emerald-400', !isError);
      dot.classList.toggle('bg-rose-400', isError);
    }
    t.classList.toggle('border-rose-500/60', isError);
    t.classList.toggle('border-indigo-500/40', !isError);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), isError ? 4200 : 3000);
  }

  function showErrorBanner(msg) {
    const el = $('settings-error-banner');
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function snapshotFromProfile(p) {
    return {
      custom_avatar_url: String(p?.custom_avatar_url || ''),
      banner_preset: String(p?.banner_preset || 'obsidian'),
      avatar_frame: String(p?.avatar_frame || 'default'),
      bio: String(p?.bio || ''),
      ucp_name: String(p?.ucp_name || ''),
      ic_name: String(p?.ic_name || ''),
      platform: p?.platform === 'Android' ? 'Android' : 'PC',
      faction_name: String(p?.faction_name || ''),
      is_anonymous_spender: Boolean(p?.is_anonymous_spender),
      show_online_status: p?.show_online_status === undefined ? true : Boolean(p?.show_online_status),
      notify_popup: p?.notify_popup === undefined ? true : Boolean(p?.notify_popup),
      notify_sound: p?.notify_sound === undefined ? true : Boolean(p?.notify_sound),
      compact_mobile_ui: Boolean(p?.compact_mobile_ui),
    };
  }

  function isDirty() {
    if (!savedSnapshot || !draftState) return false;
    return JSON.stringify(savedSnapshot) !== JSON.stringify(draftState);
  }

  function updateSaveBar() {
    const bar = $('settings-save-bar');
    if (!bar) return;
    bar.classList.toggle('visible', isDirty());
  }

  function switchTab(tabId) {
    const valid = ['profil', 'keamanan', 'donasi', 'privasi'].includes(tabId) ? tabId : 'profil';
    activeTab = valid;

    document.querySelectorAll('.settings-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `panel-${valid}`);
    });

    document.querySelectorAll('.settings-tab-btn').forEach((btn) => {
      const selected = btn.getAttribute('data-settings-tab') === valid;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (btn.closest('aside')) {
        btn.classList.toggle('bg-white/[0.07]', selected);
        btn.classList.toggle('border-white/10', selected);
        btn.classList.toggle('text-white', selected);
        btn.classList.toggle('font-semibold', selected);
        btn.classList.toggle('border-transparent', !selected);
        btn.classList.toggle('text-zinc-400', !selected);
        btn.classList.toggle('font-medium', !selected);
      } else {
        btn.classList.toggle('border-indigo-400/50', selected);
        btn.classList.toggle('bg-indigo-500/20', selected);
        btn.classList.toggle('text-white', selected);
        btn.classList.toggle('border-white/10', !selected);
        btn.classList.toggle('bg-white/[0.03]', !selected);
        btn.classList.toggle('text-zinc-400', !selected);
      }
    });

    if (window.location.hash !== `#${valid}`) {
      try {
        history.replaceState(null, '', `#${valid}`);
      } catch {}
    }
  }

  function renderFrameGrid() {
    const grid = $('set-frame-grid');
    if (!grid || !draftState) return;
    const avatarSrc = safeMediaUrl(draftState.custom_avatar_url || profileData?.avatar_url, './assets/logo-fallback.svg');

    grid.innerHTML = FRAME_CATALOG.map((fr) => {
      const unlocked = unlockedFrames.includes(fr.id);
      const selected = draftState.avatar_frame === fr.id;
      return `
        <button
          type="button"
          data-frame-id="${escapeHtml(fr.id)}"
          ${unlocked ? '' : 'disabled'}
          class="frame-opt-btn p-3 rounded-xl border text-left transition-colors flex items-center gap-3 ${
            selected
              ? 'bg-indigo-500/15 border-indigo-400/50 text-white'
              : unlocked
                ? 'bg-[#16161b] border-white/10 hover:border-white/25 text-zinc-200 cursor-pointer'
                : 'bg-[#111114] border-white/5 text-zinc-500 opacity-60 cursor-not-allowed'
          }"
        >
          <div class="size-9 rounded-full overflow-hidden bg-[#18181b] shrink-0 ${fr.cls}">
            <img src="${escapeHtml(avatarSrc)}" alt="" onerror="this.onerror=null;this.src='./assets/logo-fallback.svg';" class="w-full h-full object-cover" />
          </div>
          <div class="min-w-0">
            <div class="text-xs font-semibold truncate">${escapeHtml(fr.label)}</div>
            <div class="text-[10px] ${unlocked ? 'text-zinc-400' : 'text-violet-300/80'} truncate">${unlocked ? escapeHtml(fr.hint) : `🔒 ${escapeHtml(fr.hint)}`}</div>
          </div>
        </button>`;
    }).join('');

    grid.querySelectorAll('.frame-opt-btn:not([disabled])').forEach((btn) => {
      btn.addEventListener('click', () => {
        draftState.avatar_frame = btn.getAttribute('data-frame-id') || 'default';
        renderFrameGrid();
        renderLivePreview();
        updateSaveBar();
      });
    });
  }

  function renderBannerButtons() {
    if (!draftState) return;
    document.querySelectorAll('.banner-opt-btn').forEach((btn) => {
      const active = btn.getAttribute('data-banner') === draftState.banner_preset;
      btn.classList.toggle('border-indigo-400/60', active);
      btn.classList.toggle('bg-indigo-500/15', active);
      btn.classList.toggle('border-white/10', !active);
      btn.classList.toggle('bg-[#16161b]', !active);
    });
  }

  function renderSwitches() {
    if (!draftState) return;
    document.querySelectorAll('.lh-switch[data-switch]').forEach((sw) => {
      const key = sw.getAttribute('data-switch');
      sw.setAttribute('aria-checked', draftState[key] ? 'true' : 'false');
    });
  }

  function renderLivePreview() {
    if (!draftState || !profileData) return;
    const avatarSrc = safeMediaUrl(draftState.custom_avatar_url || profileData.avatar_url, './assets/logo-fallback.svg');
    const frameMeta = FRAME_CATALOG.find((f) => f.id === draftState.avatar_frame) || FRAME_CATALOG[0];

    if ($('preview-avatar')) $('preview-avatar').src = avatarSrc;
    if ($('side-avatar')) $('side-avatar').src = avatarSrc;
    if ($('preview-avatar-frame')) {
      const isFounder = Boolean(authState?.isFounder);
      $('preview-avatar-frame').className = `size-18 sm:size-20 rounded-full overflow-hidden bg-[#18181b] shrink-0 ${isFounder ? 'founder-avatar-ring' : frameMeta.cls}`;
    }
    const bannerEl = $('preview-banner');
    if (bannerEl) {
      Object.values(BANNER_CLASSES).forEach((c) => bannerEl.classList.remove(c));
      bannerEl.classList.add(BANNER_CLASSES[draftState.banner_preset] || BANNER_CLASSES.obsidian);
    }

    if ($('preview-display-name')) $('preview-display-name').textContent = profileData.global_name || profileData.username || 'Warga LogHorizon';
    if ($('preview-username')) $('preview-username').textContent = `@${profileData.username || '-'}`;
    if ($('preview-ic-name')) $('preview-ic-name').textContent = draftState.ic_name.trim() || 'Belum atur karakter IC';
    if ($('preview-faction-pill')) $('preview-faction-pill').textContent = draftState.faction_name.trim() || 'Warga Sipil';
    if ($('preview-bio')) $('preview-bio').textContent = draftState.bio.trim() || 'Belum ada bio singkat.';
    if ($('set-bio-count')) $('set-bio-count').textContent = `${draftState.bio.length}/160`;
  }

  function applyDraftToInputs() {
    if (!draftState) return;
    if ($('set-bio')) $('set-bio').value = draftState.bio;
    if ($('set-ucp-name')) $('set-ucp-name').value = draftState.ucp_name;
    if ($('set-ic-name')) $('set-ic-name').value = draftState.ic_name;
    if ($('set-platform')) $('set-platform').value = draftState.platform;
    if ($('set-faction')) $('set-faction').value = draftState.faction_name;
    renderBannerButtons();
    renderFrameGrid();
    renderSwitches();
    renderLivePreview();
    updateSaveBar();
  }

  function renderDonationPanel(data) {
    const summary = data?.summary || {};
    const orders = Array.isArray(data?.orders) ? data.orders : [];
    const history = Array.isArray(data?.history) ? data.history : [];

    if ($('set-don-tier')) $('set-don-tier').textContent = summary.currentTier || 'Warga Reguler';
    if ($('set-don-monthly')) $('set-don-monthly').textContent = formatRupiah(summary.monthlyTotal || 0);
    if ($('set-don-alltime')) $('set-don-alltime').textContent = formatRupiah(summary.allTimeTotal || 0);

    const listEl = $('set-orders-list');
    if (!listEl) return;
    if (orders.length === 0 && history.length === 0) {
      listEl.innerHTML = '<div class="p-6 text-xs text-zinc-400 text-center">Belum ada riwayat order atau transaksi donasi.</div>';
      return;
    }

    const historyRows = history.map((h) => `
      <div class="px-5 py-3.5 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="text-xs sm:text-sm font-semibold text-white truncate">${escapeHtml(h.item_name)}</div>
          <div class="text-[11px] text-zinc-400 truncate">IC: ${escapeHtml(h.ic_name)} &bull; ${h.created_at ? new Date(h.created_at).toLocaleDateString('id-ID') : '-'}</div>
        </div>
        <div class="flex items-center gap-2.5 shrink-0">
          <span class="text-xs sm:text-sm font-bold text-emerald-300 tabular-nums">${formatRupiah(h.amount)}</span>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">Berhasil</span>
        </div>
      </div>`).join('');

    const orderRows = orders
      .filter((o) => o.status !== 'approved')
      .map((o) => {
        const badge = o.status === 'rejected'
          ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/25">Ditolak</span>'
          : '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-violet-500/15 text-violet-300 border border-violet-500/25">Pending</span>';
        return `
          <div class="px-5 py-3.5 flex items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="text-xs sm:text-sm font-semibold text-white truncate">${escapeHtml(o.vehicle_name)}</div>
              <div class="text-[11px] text-zinc-400 truncate">IC: ${escapeHtml(o.ic_name)} &bull; ${o.created_at ? new Date(o.created_at).toLocaleDateString('id-ID') : '-'}</div>
            </div>
            <div class="flex items-center gap-2.5 shrink-0">
              <span class="text-xs sm:text-sm font-bold text-indigo-300 tabular-nums">${formatRupiah(o.price)}</span>
              ${badge}
            </div>
          </div>`;
      }).join('');

    listEl.innerHTML = historyRows + orderRows;
  }

  function renderSessions(sessions) {
    const listEl = $('set-sessions-list');
    if (!listEl) return;
    if (!Array.isArray(sessions) || sessions.length === 0) {
      listEl.innerHTML = '<div class="p-4 text-xs text-zinc-400 text-center">Belum ada sesi perangkat tercatat.</div>';
      return;
    }

    listEl.innerHTML = sessions.map((s) => {
      const when = s.last_active_at ? new Date(s.last_active_at).toLocaleString('id-ID') : '-';
      return `
        <div class="p-4 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-xs sm:text-sm font-semibold text-white">${escapeHtml(s.device_label)} &bull; ${escapeHtml(s.browser_label)}</span>
              ${s.isCurrent ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">Perangkat Ini</span>' : ''}
            </div>
            <div class="text-[11px] text-zinc-400 mt-0.5 truncate">IP: ${escapeHtml(s.ip_hint || '-')} &bull; Aktif: ${escapeHtml(when)}</div>
          </div>
        </div>`;
    }).join('');
  }

  async function loadSessions() {
    try {
      const res = await fetch('/api/auth/sessions', { credentials: 'include', cache: 'no-store' });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success) renderSessions(json.sessions);
    } catch {}
  }

  function handleUnauthorized() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {}
    $('settings-loading')?.classList.add('hidden');
    $('settings-workspace')?.classList.add('hidden');
    $('settings-auth-gate')?.classList.remove('hidden');
  }

  async function resizeImageToDataUrl(file) {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.readAsDataURL(file);
    });
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('File bukan gambar yang valid.'));
      image.src = String(dataUrl);
    });
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const minSide = Math.min(img.width, img.height);
    const sx = (img.width - minSide) / 2;
    const sy = (img.height - minSide) / 2;
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
    const webp = canvas.toDataURL('image/webp', 0.84);
    if (webp.startsWith('data:image/webp') && webp.length <= 200000) return webp;
    return canvas.toDataURL('image/jpeg', 0.82);
  }

  async function saveChanges() {
    if (!draftState || !isDirty()) return;
    showErrorBanner('');
    const btn = $('settings-save-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Menyimpan...';
    }
    try {
      const res = await fetch('/api/profile', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draftState),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const parsed = window.LHShared?.safeParseResponse
        ? await window.LHShared.safeParseResponse(res)
        : { data: await res.json().catch(() => ({})) };
      const data = parsed.data;
      if (!res.ok || !data?.success) throw new Error(data?.message || data?.error || 'Gagal menyimpan pengaturan.');
      profileData = data.profile;
      unlockedFrames = Array.isArray(data.unlockedFrames) ? data.unlockedFrames : unlockedFrames;
      savedSnapshot = snapshotFromProfile(profileData);
      draftState = snapshotFromProfile(profileData);
      try {
        localStorage.setItem('lh_compact_mobile', draftState.compact_mobile_ui ? '1' : '0');
        document.body.classList.toggle('compact-mobile', Boolean(draftState.compact_mobile_ui));
      } catch {}
      applyDraftToInputs();
      showToast('Pengaturan akun berhasil disimpan!');
    } catch (err) {
      showErrorBanner(err.message || 'Gagal menyimpan perubahan.');
      showToast(err.message || 'Gagal menyimpan perubahan.', true);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Simpan Perubahan';
      }
    }
  }

  async function doLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {}
    try {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem('lhc_discord_session');
      localStorage.removeItem('discord_user');
      sessionStorage.removeItem('lhc_admin_session');
    } catch {}
    window.location.href = '/';
  }

  function bindEvents() {
    document.querySelectorAll('.settings-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-settings-tab')));
    });

    const handleAvatarFile = async (file) => {
      if (!file || !draftState) return;
      try {
        if (file.size > 10 * 1024 * 1024) throw new Error('Ukuran gambar awal maksimal 10 MB.');
        showToast('Mengompres & mengunggah foto profil...');
        let avatarVal = '';
        if (window.LHShared?.uploadCompressedImage) {
          try {
            const uploaded = await window.LHShared.uploadCompressedImage(file, { maxDim: 512, quality: 0.82 });
            avatarVal = uploaded.url;
          } catch {
            avatarVal = await resizeImageToDataUrl(file);
          }
        } else {
          avatarVal = await resizeImageToDataUrl(file);
        }
        draftState.custom_avatar_url = avatarVal;
        renderFrameGrid();
        renderLivePreview();
        updateSaveBar();
        showToast('Foto profil terkompresi! Klik Simpan Perubahan untuk menerapkan.');
      } catch (err) {
        showToast(err.message || 'Gagal memproses foto.', true);
      }
    };

    $('set-avatar-upload-btn')?.addEventListener('click', () => $('set-avatar-file')?.click());
    $('set-avatar-file')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      await handleAvatarFile(file);
      e.target.value = '';
    });
    const dropzone = $('set-avatar-dropzone');
    if (dropzone) {
      dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('border-indigo-400', 'bg-indigo-500/5'); });
      dropzone.addEventListener('dragleave', () => { dropzone.classList.remove('border-indigo-400', 'bg-indigo-500/5'); });
      dropzone.addEventListener('drop', async (e) => {
        e.preventDefault();
        dropzone.classList.remove('border-indigo-400', 'bg-indigo-500/5');
        const file = e.dataTransfer?.files?.[0];
        if (file) await handleAvatarFile(file);
      });
    }

    $('set-avatar-reset-btn')?.addEventListener('click', () => {
      if (!draftState) return;
      draftState.custom_avatar_url = '';
      renderFrameGrid();
      renderLivePreview();
      updateSaveBar();
      showToast('Avatar dikembalikan ke foto Discord.');
    });

    document.querySelectorAll('.banner-opt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!draftState) return;
        draftState.banner_preset = btn.getAttribute('data-banner') || 'obsidian';
        renderBannerButtons();
        renderLivePreview();
        updateSaveBar();
      });
    });

    $('set-bio')?.addEventListener('input', (e) => {
      if (!draftState) return;
      draftState.bio = e.target.value.slice(0, 160);
      renderLivePreview();
      updateSaveBar();
    });
    $('set-ucp-name')?.addEventListener('input', (e) => {
      if (!draftState) return;
      draftState.ucp_name = e.target.value;
      updateSaveBar();
    });
    $('set-ic-name')?.addEventListener('input', (e) => {
      if (!draftState) return;
      draftState.ic_name = e.target.value;
      renderLivePreview();
      updateSaveBar();
    });
    $('set-platform')?.addEventListener('change', (e) => {
      if (!draftState) return;
      draftState.platform = e.target.value === 'Android' ? 'Android' : 'PC';
      updateSaveBar();
    });
    $('set-faction')?.addEventListener('change', (e) => {
      if (!draftState) return;
      draftState.faction_name = e.target.value || '';
      renderLivePreview();
      updateSaveBar();
    });

    document.querySelectorAll('.lh-switch[data-switch]').forEach((sw) => {
      sw.addEventListener('click', () => {
        if (!draftState) return;
        const key = sw.getAttribute('data-switch');
        draftState[key] = !draftState[key];
        renderSwitches();
        updateSaveBar();
      });
    });

    $('settings-reset-btn')?.addEventListener('click', () => {
      if (!savedSnapshot) return;
      draftState = { ...savedSnapshot };
      showErrorBanner('');
      applyDraftToInputs();
      showToast('Perubahan dibatalkan.');
    });
    $('settings-save-btn')?.addEventListener('click', saveChanges);

    $('set-sync-role-btn')?.addEventListener('click', async () => {
      const btn = $('set-sync-role-btn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Menyinkronkan...';
      }
      try {
        const res = await fetch('/api/profile', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sync_role' }),
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = await res.json();
        if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal sinkronisasi role.');
        const badgeLabel = data.roleInfo?.roleBadgeLabel || 'WARGA KOTA LHRP';
        if ($('sync-role-badge')) $('sync-role-badge').textContent = badgeLabel;
        if ($('preview-role-pill')) $('preview-role-pill').textContent = badgeLabel;
        if ($('side-role-label')) $('side-role-label').textContent = badgeLabel;
        if (Array.isArray(data.unlockedFrames)) {
          unlockedFrames = data.unlockedFrames;
          renderFrameGrid();
        }
        showToast(data.message || 'Status role diperbarui!');
      } catch (err) {
        showToast(err.message || 'Gagal sinkronisasi role.', true);
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Sync Ulang Role';
        }
      }
    });

    $('set-revoke-others-btn')?.addEventListener('click', async () => {
      const btn = $('set-revoke-others-btn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Memproses...';
      }
      try {
        const res = await fetch('/api/auth/sessions', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'revoke_others' }),
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = await res.json();
        if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal mengeluarkan perangkat lain.');
        renderSessions(data.sessions || []);
        showToast(data.message || 'Semua sesi perangkat lain telah dikeluarkan.');
      } catch (err) {
        showToast(err.message || 'Gagal memproses pencabutan sesi.', true);
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Keluar dari Semua Perangkat Lain';
        }
      }
    });

    $('set-logout-btn')?.addEventListener('click', doLogout);
    $('side-logout-btn')?.addEventListener('click', doLogout);

    window.addEventListener('beforeunload', (e) => {
      if (isDirty()) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  async function init() {
    bindEvents();
    const initialHash = String(window.location.hash || '').replace(/^#/, '');
    if (['profil', 'keamanan', 'donasi', 'privasi'].includes(initialHash)) {
      activeTab = initialHash;
    }

    try {
      const authRes = await fetch('/api/me', { credentials: 'include', cache: 'no-store' });
      if (authRes.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!authRes.ok) {
        throw new Error(`HTTP ${authRes.status}`);
      }
      authState = await authRes.json();
      if (!authState?.authenticated) {
        handleUnauthorized();
        return;
      }

      if (authState.canAccessAdminPanel || authState.canAccessStaffPanel || authState.isStaff) {
        const admBtn = $('settings-admin-btn');
        if (admBtn) {
          admBtn.classList.remove('hidden');
          if (authState.canAccessAdminPanel) {
            admBtn.setAttribute('href', '/admin');
            admBtn.textContent = 'Admin Panel';
          } else {
            admBtn.setAttribute('href', '/staff');
            admBtn.textContent = 'Staff Panel';
          }
        }
      }

      const profRes = await fetch('/api/profile', { credentials: 'include', cache: 'no-store' });
      if (profRes.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await profRes.json();
      if (!profRes.ok || !data?.success || !data.profile) {
        throw new Error(data?.message || 'Gagal memuat profil warga.');
      }

      profileData = data.profile;
      unlockedFrames = Array.isArray(data.unlockedFrames) ? data.unlockedFrames : ['default', 'indigo'];
      const badgeLabel = authState.isFounder
        ? '👑 FOUNDER / OWNER'
        : (data.roleInfo?.roleBadgeLabel || 'WARGA KOTA LHRP');

      if ($('side-display-name')) {
        $('side-display-name').textContent = profileData.global_name || profileData.username || 'Warga';
        $('side-display-name').classList.toggle('founder-name-gold', Boolean(authState.isFounder));
      }
      if ($('side-role-label')) {
        $('side-role-label').textContent = badgeLabel;
        if (authState.isFounder) {
          $('side-role-label').className = 'text-[10px] font-extrabold text-violet-300 truncate tracking-wider';
        }
      }
      if (authState.isFounder) {
        $('side-avatar')?.classList.add('founder-avatar-ring');
        $('side-founder-crown')?.classList.remove('hidden');
        $('side-identity-card')?.classList.add('founder-card-surface');
        $('preview-card-surface')?.classList.add('founder-card-surface');
        $('preview-founder-crown')?.classList.remove('hidden');
        $('preview-founder-badge')?.classList.remove('hidden');
        $('preview-display-name')?.classList.add('founder-name-gold');
        if ($('preview-role-pill')) {
          $('preview-role-pill').className = 'absolute top-3 right-3 founder-badge-pill inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider';
        }
      }
      if ($('sync-role-badge')) $('sync-role-badge').textContent = badgeLabel;
      if ($('preview-role-pill')) $('preview-role-pill').textContent = badgeLabel;
      if ($('sync-discord-avatar')) $('sync-discord-avatar').src = safeMediaUrl(profileData.avatar_url, './assets/logo-fallback.svg');
      if ($('sync-discord-user')) $('sync-discord-user').textContent = `@${profileData.username || '-'}`;
      if ($('sync-discord-id')) $('sync-discord-id').textContent = `Discord ID: ${profileData.discord_id || '-'}`;

      const factionSel = $('set-faction');
      if (factionSel && Array.isArray(data.factions)) {
        const opts = ['<option value="">Warga Sipil</option>'];
        data.factions.forEach((name) => {
          opts.push(`<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`);
        });
        factionSel.innerHTML = opts.join('');
      }

      savedSnapshot = snapshotFromProfile(profileData);
      draftState = snapshotFromProfile(profileData);
      try {
        document.body.classList.toggle('compact-mobile', Boolean(draftState.compact_mobile_ui));
      } catch {}

      applyDraftToInputs();
      renderDonationPanel(data);
      loadSessions();

      $('settings-loading')?.classList.add('hidden');
      $('settings-auth-gate')?.classList.add('hidden');
      $('settings-workspace')?.classList.remove('hidden');
      switchTab(activeTab);
    } catch (err) {
      $('settings-loading')?.classList.add('hidden');
      $('settings-workspace')?.classList.remove('hidden');
      showErrorBanner(`Koneksi sementara bermasalah saat memuat data akun (${err?.message || 'Network Error'}). Muat ulang halaman untuk mencoba lagi.`);
    }
  }

  async function syncGlobalDiscordLinks() {
    try {
      const res = await fetch(`/api/site-data?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const cfg = window.LHShared?.DEFAULT_GLOBAL_CONFIG || {};
      const invite = safeLinkUrl(data?.globalSettings?.discordInviteUrl || data?.server?.discordUrl, cfg.discordInviteUrl || 'https://discord.gg/XkyGGmVaH3');
      document.querySelectorAll('.discord-link').forEach((el) => el.setAttribute('href', invite));
    } catch {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      init();
      syncGlobalDiscordLinks();
    });
  } else {
    init();
    syncGlobalDiscordLinks();
  }
})();
