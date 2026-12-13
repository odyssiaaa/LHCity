(() => {
  'use strict';

  const Shared = window.LHShared || {};
  const escapeHtml = Shared.escapeHtml || ((s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const safeMediaUrl = Shared.safeMediaUrl || ((u, fb = './assets/vehicle-placeholder.svg') => u || fb);
  const safeApiFetch = Shared.safeApiFetch;
  const showToast = (msg, err = false) => Shared.showToast?.(msg, err);

  const $ = (id) => document.getElementById(id);
  const cmsSyncChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lhcity_cms_sync') : null;
  const broadcastNewsSync = () => {
    try { cmsSyncChannel?.postMessage({ type: 'CMS_UPDATED', at: Date.now() }); } catch {}
    try { localStorage.setItem('lh_cms_last_published', String(Date.now())); } catch {}
  };

  let sessionUser = null;
  let isOwner = false;
  let currentDiscordId = '';
  let defaultAuthorIc = '';
  let defaultRoleTitle = 'Pewarta Berita Kota LOGHORIZON CITY';
  let articlesList = [];

  function setAuthGate(mode, msg = '') {
    const gate = $('np-auth-gate');
    const st = $('np-auth-status');
    const err = $('np-auth-error');
    const acts = $('np-auth-actions');
    if (!gate) return;
    if (mode === 'hidden') {
      gate.classList.add('hidden');
      return;
    }
    gate.classList.remove('hidden');
    if (mode === 'error') {
      if (st) st.textContent = 'Akses Redaksi Ditolak';
      if (err) {
        err.textContent = msg || 'Anda tidak memiliki izin Redaksi LHNews.';
        err.classList.remove('hidden');
      }
      acts?.classList.remove('hidden');
    }
  }

  function formatWib(isoStr) {
    const ms = Date.parse(String(isoStr || ''));
    if (!Number.isFinite(ms)) return '-';
    try {
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ms)) + ' WIB';
    } catch {
      return String(isoStr);
    }
  }

  async function verifySession() {
    try {
      const res = await fetch(`/api/me?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.authenticated) {
        setAuthGate('error', 'Silakan login dengan akun Discord resmi terlebih dahulu.');
        return false;
      }
      const canAccess = Boolean(data.canAccessNewsPanel || data.isOwner || data.isLhNews || data.role === 'owner' || data.role === 'lhnews');
      if (!canAccess) {
        setAuthGate('error', 'Akun Anda tidak memiliki izin Redaksi LHNews. Hubungi Founder untuk mengaktifkan akses Pewarta Berita.');
        setTimeout(() => { window.location.href = '/?unauthorized=lhnews'; }, 1600);
        return false;
      }
      sessionUser = data;
      isOwner = Boolean(data.isOwner || data.isFounder || data.role === 'owner');
      currentDiscordId = String(data.user?.id || '');
      defaultAuthorIc = data.profile?.ic_name || data.user?.displayName || data.user?.username || 'Redaksi_LHNews';
      defaultRoleTitle = isOwner ? 'Pemimpin Redaksi / Founder' : 'Pewarta Berita Kota LOGHORIZON CITY';

      if ($('np-user-name')) $('np-user-name').textContent = data.user?.displayName || data.user?.username || 'Jurnalis';
      if ($('np-user-avatar')) $('np-user-avatar').src = safeMediaUrl(data.user?.avatarUrl, './assets/logo-fallback.svg');
      if ($('np-role-pill')) $('np-role-pill').textContent = isOwner ? '👑 Founder' : '🎙️ LHNews';
      if ($('np-admin-link')) $('np-admin-link').classList.toggle('hidden', !Boolean(data.canAccessAdminPanel));
      if ($('np-drawer-user-name')) $('np-drawer-user-name').textContent = data.user?.displayName || data.user?.username || 'Jurnalis';
      if ($('np-drawer-user-avatar')) $('np-drawer-user-avatar').src = safeMediaUrl(data.user?.avatarUrl, './assets/logo-fallback.svg');
      if ($('np-drawer-role-pill')) $('np-drawer-role-pill').textContent = isOwner ? '👑 Founder' : '🎙️ LHNews';
      if ($('np-drawer-admin-link')) $('np-drawer-admin-link').classList.toggle('hidden', !Boolean(data.canAccessAdminPanel));
      if ($('np-permission-hint')) {
        $('np-permission-hint').textContent = isOwner
          ? 'Mode Founder / Pemimpin Redaksi: Anda dapat mengedit dan menghapus artikel dari seluruh jurnalis.'
          : 'Mode Jurnalis LHNews: Anda dapat menulis, menerbitkan, dan mengelola artikel Anda sendiri.';
      }
      if ($('np-author-ic') && !$('np-author-ic').value) $('np-author-ic').value = defaultAuthorIc;
      if ($('np-author-role')) $('np-author-role').value = defaultRoleTitle;
      setAuthGate('hidden');
      return true;
    } catch {
      setAuthGate('error', 'Gagal memverifikasi sesi redaksi.');
      return false;
    }
  }

  function updateStats(stats = {}) {
    if ($('np-stat-published')) $('np-stat-published').textContent = String(stats.published ?? 0);
    if ($('np-stat-draft')) $('np-stat-draft').textContent = String(stats.draft ?? 0);
    if ($('np-stat-views')) $('np-stat-views').textContent = String(stats.totalViews ?? 0);
    if ($('np-stat-total')) $('np-stat-total').textContent = String(stats.total ?? articlesList.length);
  }

  function syncCoverPreview() {
    const val = $('np-cover-url')?.value?.trim() || '';
    if ($('np-cover-preview')) {
      $('np-cover-preview').src = safeMediaUrl(val, './assets/vehicle-placeholder.svg');
    }
  }

  function resetEditor() {
    $('news-editor-form')?.reset();
    if ($('np-edit-id')) $('np-edit-id').value = '';
    if ($('np-editor-title')) $('np-editor-title').textContent = '+ Tulis Berita Baru';
    if ($('np-author-ic')) $('np-author-ic').value = defaultAuthorIc;
    if ($('np-author-role')) $('np-author-role').value = defaultRoleTitle;
    $('np-cancel-edit-btn')?.classList.add('hidden');
    syncCoverPreview();
  }

  async function loadManagedNews() {
    if (!safeApiFetch) return;
    const { res, data } = await safeApiFetch(`/api/news/manage?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok && data?.success) {
      articlesList = Array.isArray(data.articles) ? data.articles : [];
      if (data.stats) updateStats(data.stats);
      renderArticlesList();
    }
  }

  function renderArticlesList() {
    const el = $('np-articles-list');
    if (!el) return;
    const statusFilter = $('np-filter-status')?.value || 'ALL';
    const q = ($('np-search-input')?.value || '').trim().toLowerCase();

    const filtered = articlesList.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (!q) return true;
      return `${a.title} ${a.author_ic_name} ${a.category}`.toLowerCase().includes(q);
    });

    if (filtered.length === 0) {
      el.innerHTML = '<div class="p-8 text-center text-xs text-zinc-500">Belum ada artikel berita yang cocok dengan filter ini.</div>';
      return;
    }

    el.innerHTML = filtered.map((a) => {
      const canModify = isOwner || (Boolean(a.author_discord_id) && a.author_discord_id === currentDiscordId);
      const isPub = a.status === 'published';
      const safeCover = escapeHtml(safeMediaUrl(a.cover_image, './assets/vehicle-placeholder.svg'));
      const reacts = a.reactions || {};

      return `
        <div class="p-3.5 rounded-2xl bg-black/35 border ${a.is_breaking ? 'border-rose-500/35' : 'border-white/10'} flex flex-col sm:flex-row gap-3.5">
          <img src="${safeCover}" onerror="this.onerror=null;this.src='./assets/vehicle-placeholder.svg';" alt="${escapeHtml(a.title)}" loading="lazy" decoding="async" class="w-full sm:w-32 h-24 rounded-xl object-cover bg-[#09090d] border border-white/10 shrink-0" />
          <div class="flex-1 min-w-0 flex flex-col justify-between gap-2">
            <div>
              <div class="flex flex-wrap items-center gap-1.5 mb-1">
                ${a.is_breaking ? '<span class="px-2 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold uppercase">BREAKING</span>' : ''}
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${isPub ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300' : 'bg-zinc-800 border-white/15 text-zinc-300'}">${isPub ? 'Published' : 'Draft'}</span>
                <span class="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-[10px] font-semibold text-amber-200">${escapeHtml(a.category)}</span>
              </div>
              <h3 class="font-bold text-sm text-white leading-snug line-clamp-2">${escapeHtml(a.title)}</h3>
              <div class="text-[11px] text-zinc-400 mt-1">Oleh: <span class="text-zinc-200">${escapeHtml(a.author_ic_name)}</span> • ${escapeHtml(formatWib(a.created_at))}</div>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <div class="text-[11px] font-mono text-zinc-400">👁️ ${a.views || 0} • 👍 ${reacts.like || 0} • 😮 ${reacts.shock || 0} • 😂 ${reacts.laugh || 0}</div>
              <div class="flex flex-wrap items-center gap-1.5">
                ${isPub ? `<a href="/news?slug=${encodeURIComponent(a.slug)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-amber-200">Baca ↗</a>` : ''}
                ${canModify ? `
                  <button type="button" data-np-toggle="${a.id}" class="np-toggle-status-btn px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/30 text-[11px] font-semibold text-indigo-200 cursor-pointer">${isPub ? 'Ke Draft' : 'Terbitkan'}</button>
                  <button type="button" data-np-edit="${a.id}" class="np-edit-btn px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-zinc-200 cursor-pointer">Edit</button>
                  <button type="button" data-np-del="${a.id}" class="np-del-btn px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/25 text-[11px] font-semibold text-rose-300 cursor-pointer">Hapus</button>
                ` : '<span class="text-[10px] text-zinc-500 italic">Milik jurnalis lain</span>'}
              </div>
            </div>
          </div>
        </div>`;
    }).join('');

    el.querySelectorAll('.np-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-np-edit'));
        const item = articlesList.find((x) => Number(x.id) === id);
        if (!item) return;
        if ($('np-edit-id')) $('np-edit-id').value = String(item.id);
        if ($('np-title')) $('np-title').value = item.title || '';
        if ($('np-category')) $('np-category').value = item.category || 'Breaking News';
        if ($('np-status')) $('np-status').value = item.status === 'draft' ? 'draft' : 'published';
        if ($('np-author-ic')) $('np-author-ic').value = item.author_ic_name || defaultAuthorIc;
        if ($('np-author-role')) $('np-author-role').value = item.author_role_title || defaultRoleTitle;
        if ($('np-cover-url')) $('np-cover-url').value = item.cover_image || '';
        if ($('np-summary')) $('np-summary').value = item.summary || '';
        if ($('np-content')) $('np-content').value = item.content || '';
        if ($('np-is-breaking')) $('np-is-breaking').checked = Boolean(item.is_breaking);
        if ($('np-editor-title')) $('np-editor-title').textContent = `Edit Artikel #${item.id}`;
        $('np-cancel-edit-btn')?.classList.remove('hidden');
        syncCoverPreview();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    el.querySelectorAll('.np-toggle-status-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-np-toggle'));
        const item = articlesList.find((x) => Number(x.id) === id);
        if (!item) return;
        btn.disabled = true;
        try {
          const nextStatus = item.status === 'published' ? 'draft' : 'published';
          const { res, data } = await safeApiFetch('/api/news/manage', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...item, status: nextStatus }),
          });
          if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal mengubah status berita.');
          articlesList = Array.isArray(data.articles) ? data.articles : articlesList;
          if (data.stats) updateStats(data.stats);
          renderArticlesList();
          broadcastNewsSync();
          showToast(data.message || 'Status artikel diperbarui.');
        } catch (err) {
          showToast(err?.message || 'Gagal memperbarui status.', true);
        } finally {
          btn.disabled = false;
        }
      });
    });

    el.querySelectorAll('.np-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-np-del'));
        if (!id || !confirm('Hapus artikel berita ini secara permanen?')) return;
        btn.disabled = true;
        try {
          const { res, data } = await safeApiFetch(`/api/news/manage?id=${id}`, { method: 'DELETE' });
          if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal menghapus berita.');
          articlesList = Array.isArray(data.articles) ? data.articles : articlesList;
          if (data.stats) updateStats(data.stats);
          if (Number($('np-edit-id')?.value || 0) === id) resetEditor();
          renderArticlesList();
          broadcastNewsSync();
          showToast('Artikel berita dihapus.');
        } catch (err) {
          showToast(err?.message || 'Gagal menghapus artikel.', true);
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  function bindEvents() {
    $('np-cover-url')?.addEventListener('input', syncCoverPreview);
    $('np-cancel-edit-btn')?.addEventListener('click', resetEditor);
    $('np-refresh-btn')?.addEventListener('click', loadManagedNews);
    $('np-filter-status')?.addEventListener('change', renderArticlesList);
    $('np-search-input')?.addEventListener('input', renderArticlesList);

    const doLogout = async () => {
      try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }); } catch {}
      window.location.href = '/';
    };
    $('np-logout-btn')?.addEventListener('click', doLogout);
    $('np-drawer-logout-btn')?.addEventListener('click', doLogout);

    const npDrawer = $('np-mobile-drawer');
    const npBackdrop = $('np-mobile-backdrop');
    const openNpDrawer = () => {
      npDrawer?.classList.remove('-translate-x-full');
      npDrawer?.setAttribute('aria-hidden', 'false');
      npBackdrop?.classList.remove('hidden');
      document.body.classList.add('modal-open');
    };
    const closeNpDrawer = () => {
      npDrawer?.classList.add('-translate-x-full');
      npDrawer?.setAttribute('aria-hidden', 'true');
      npBackdrop?.classList.add('hidden');
      document.body.classList.remove('modal-open');
    };
    $('np-mobile-menu-btn')?.addEventListener('click', openNpDrawer);
    $('np-mobile-drawer-close')?.addEventListener('click', closeNpDrawer);
    npBackdrop?.addEventListener('click', closeNpDrawer);
    npDrawer?.querySelectorAll('a').forEach((a) => a.addEventListener('click', closeNpDrawer));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && npDrawer && !npDrawer.classList.contains('-translate-x-full')) {
        closeNpDrawer();
      }
    });

    $('news-editor-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = Number($('np-edit-id')?.value || 0);
      const submitBtn = $('np-submit-btn');
      const payload = {
        ...(editId > 0 ? { id: editId } : {}),
        title: $('np-title')?.value?.trim() || '',
        category: $('np-category')?.value || 'Breaking News',
        status: $('np-status')?.value === 'draft' ? 'draft' : 'published',
        author_ic_name: $('np-author-ic')?.value?.trim() || defaultAuthorIc,
        author_role_title: $('np-author-role')?.value?.trim() || defaultRoleTitle,
        cover_image: $('np-cover-url')?.value?.trim() || './assets/vehicle-placeholder.svg',
        summary: $('np-summary')?.value?.trim() || '',
        content: $('np-content')?.value?.trim() || '',
        is_breaking: Boolean($('np-is-breaking')?.checked),
      };
      if (submitBtn) submitBtn.disabled = true;
      try {
        const { res, data } = await safeApiFetch('/api/news/manage', {
          method: editId > 0 ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal menyimpan artikel.');
        articlesList = Array.isArray(data.articles) ? data.articles : articlesList;
        if (data.stats) updateStats(data.stats);
        resetEditor();
        renderArticlesList();
        broadcastNewsSync();
        showToast(data.message || 'Artikel berhasil disimpan!');
      } catch (err) {
        showToast(err?.message || 'Gagal menyimpan artikel.', true);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  async function init() {
    Shared.registerServiceWorker?.();
    bindEvents();
    const ok = await verifySession();
    if (!ok) return;

    if (Shared.mountImageUploader) {
      Shared.mountImageUploader($('np-cover-uploader'), {
        inputEl: '#np-cover-url',
        pasteTarget: '#news-editor-form',
        allowPaste: true,
        compact: true,
        label: 'Upload Foto Liputan (Auto-Kompres)',
        hint: 'Opsional: Drag & drop, pilih foto, atau Ctrl+V screenshot liputan',
      });
    }
    await loadManagedNews();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
