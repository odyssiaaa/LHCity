(() => {
  'use strict';

  const Shared = window.LHShared || {};
  const escapeHtml = Shared.escapeHtml || ((s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const safeMediaUrl = Shared.safeMediaUrl || ((v, f = './assets/logo-fallback.svg') => v || f);
  const safeLinkUrl = Shared.safeLinkUrl || ((v, f = '#') => v || f);
  const cmsSyncChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lhcity_cms_sync') : null;
  const broadcastStaffSync = () => {
    try { cmsSyncChannel?.postMessage({ type: 'CMS_UPDATED', at: Date.now() }); } catch {}
    try { localStorage.setItem('lh_cms_last_published', String(Date.now())); } catch {}
  };

  let sessionUser = null;
  let staffReports = [];
  let activeReportId = null;
  let factionsList = [];
  let updatesList = [];
  let faqList = [];
  let citizensList = [];
  let citizensLoaded = false;
  let replyUploader = null;

  const showToast = (message, tone = 'success') => Shared.showToast?.(message, tone, 3400);
  const apiFetch = (url, options = {}) => Shared.safeApiFetch(url, options);

  function openLightbox(url, caption = 'Lampiran Foto') {
    const lb = document.getElementById('staff-lightbox');
    const img = document.getElementById('staff-lightbox-img');
    const cap = document.getElementById('staff-lightbox-caption');
    const openLink = document.getElementById('staff-lightbox-open-link');
    const fallbackNote = document.getElementById('staff-lightbox-fallback');
    if (!lb || !img || !url) return;
    const resolved = Shared.safeEvidenceImageUrl
      ? Shared.safeEvidenceImageUrl(url, './assets/vehicle-placeholder.svg')
      : safeMediaUrl(url, './assets/vehicle-placeholder.svg');
    if (fallbackNote) fallbackNote.classList.add('hidden');
    if (openLink) {
      const extUrl = safeLinkUrl(url, '');
      if (extUrl && !/^data:/i.test(extUrl)) {
        openLink.href = extUrl;
        openLink.classList.remove('hidden');
      } else {
        openLink.href = '#';
        openLink.classList.add('hidden');
      }
    }
    img.onerror = () => {
      img.onerror = null;
      img.src = './assets/vehicle-placeholder.svg';
      if (fallbackNote) fallbackNote.classList.remove('hidden');
    };
    img.src = resolved;
    if (cap) cap.textContent = caption || 'Lampiran Foto';
    lb.classList.remove('hidden');
  }
  window.openLightboxMedia = openLightbox;

  document.getElementById('staff-lightbox-close')?.addEventListener('click', () => {
    document.getElementById('staff-lightbox')?.classList.add('hidden');
  });
  document.getElementById('staff-lightbox')?.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'staff-lightbox') {
      document.getElementById('staff-lightbox')?.classList.add('hidden');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const lb = document.getElementById('staff-lightbox');
      if (lb && !lb.classList.contains('hidden')) lb.classList.add('hidden');
    }
  });

  function setDrawerOpen(open) {
    const sidebar = document.getElementById('staff-sidebar');
    const backdrop = document.getElementById('staff-drawer-backdrop');
    if (!sidebar || !backdrop) return;
    sidebar.classList.toggle('-translate-x-full', !open);
    backdrop.classList.toggle('hidden', !open);
  }

  document.getElementById('staff-drawer-open')?.addEventListener('click', () => setDrawerOpen(true));
  document.getElementById('staff-drawer-close')?.addEventListener('click', () => setDrawerOpen(false));
  document.getElementById('staff-drawer-backdrop')?.addEventListener('click', () => setDrawerOpen(false));

  function getStatusMeta(status) {
    const map = {
      OPEN: { label: 'Menunggu', cls: 'bg-violet-500/15 text-violet-300 border-violet-400/35' },
      IN_PROGRESS: { label: 'Diproses Staff', cls: 'bg-sky-500/15 text-sky-300 border-sky-400/35' },
      ESCALATED_TO_DEV: { label: 'Eskalasi Dev', cls: 'bg-purple-500/15 text-purple-300 border-purple-400/35' },
      RESOLVED: { label: 'Selesai', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35' },
      REJECTED: { label: 'Ditolak', cls: 'bg-rose-500/15 text-rose-300 border-rose-400/35' },
    };
    return map[status] || map.OPEN;
  }

  function switchStaffTab(tabKey) {
    document.querySelectorAll('.staff-tab-panel').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `staff-tab-${tabKey}`);
    });
    document.querySelectorAll('.staff-nav-btn').forEach((btn) => {
      const active = btn.getAttribute('data-staff-tab') === tabKey;
      btn.classList.toggle('active', active);
    });
    const titles = {
      dashboard: 'Dashboard Operasional Staff',
      tickets: 'Pusat Tiket & Bug Tracker Warga',
      factions: 'Manajemen Rekrutmen 11 Faction',
      'updates-faq': 'Catatan Pembaruan, Event & FAQ Warga',
      events: 'Kalender Event & Jadwal Kota',
      citizens: 'Direktori Warga & Bantuan UCP',
    };
    const titleEl = document.getElementById('staff-topbar-title');
    if (titleEl) titleEl.textContent = titles[tabKey] || 'Staff Panel';
    setDrawerOpen(false);

    if (tabKey === 'citizens' && !citizensLoaded) loadCitizens();
  }

  document.querySelectorAll('.staff-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchStaffTab(btn.getAttribute('data-staff-tab') || 'dashboard'));
  });
  document.querySelectorAll('[data-jump-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchStaffTab(btn.getAttribute('data-jump-tab') || 'dashboard'));
  });

  function setStaffGate(mode, msg = '') {
    const gate = document.getElementById('staff-auth-gate');
    const loadEl = document.getElementById('staff-auth-loading');
    const errEl = document.getElementById('staff-auth-error');
    const stEl = document.getElementById('staff-auth-status-text');
    const errMsgEl = document.getElementById('staff-auth-error-msg');
    if (!gate) return;
    if (mode === 'hidden') {
      gate.classList.add('hidden');
      return;
    }
    gate.classList.remove('hidden');
    if (mode === 'error') {
      loadEl?.classList.add('hidden');
      errEl?.classList.remove('hidden');
      if (errMsgEl && msg) errMsgEl.textContent = msg;
    } else {
      errEl?.classList.add('hidden');
      loadEl?.classList.remove('hidden');
      if (stEl) stEl.textContent = msg || 'Memverifikasi sesi & izin Staff...';
    }
  }

  document.getElementById('staff-auth-retry-btn')?.addEventListener('click', () => init());

  async function verifySession(attempt = 0) {
    setStaffGate('loading', attempt === 0 ? 'Memverifikasi sesi & izin Staff...' : `Server sibuk, mencoba ulang (${attempt + 1}/3)...`);
    try {
      const { res, data, isHtml } = await apiFetch(`/api/me?t=${Date.now()}`, { cache: 'no-store' });
      if (res.status === 401) {
        window.location.replace('/api/auth/discord?next=/staff');
        return false;
      }
      if (res.status === 403) {
        window.location.replace('/?unauthorized=1');
        return false;
      }
      if (!res.ok || isHtml || !data) {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
          return verifySession(attempt + 1);
        }
        setStaffGate('error', data?.message || data?.error || `Gagal memverifikasi sesi (HTTP ${res.status}).`);
        return false;
      }
      if (!data.authenticated || !data.canAccessStaffPanel) {
        window.location.replace('/?unauthorized=1');
        return false;
      }

      const role = data.role || (data.isOwner ? 'owner' : data.isAdmin ? 'admin' : 'staff');
      const canAccessAdminPanel = Boolean(data.canAccessAdminPanel);
      sessionUser = {
        id: data.user?.id || '',
        username: data.user?.displayName || data.user?.username || 'Staff',
        avatar: data.user?.avatarUrl || './assets/logo-fallback.svg',
        role,
        isOwner: Boolean(data.isOwner || data.isFounder),
        canAccessAdminPanel,
        staffRole: data.staffRole || 'Staff',
      };

      const nameEl = document.getElementById('staff-name');
      const roleEl = document.getElementById('staff-role-badge');
      const avatarEl = document.getElementById('staff-avatar');
      const crownEl = document.getElementById('staff-crown');
      const adminLink = document.getElementById('staff-switch-admin-link');

      if (nameEl) {
        nameEl.textContent = sessionUser.username;
        nameEl.classList.toggle('founder-name-gold', sessionUser.isOwner);
      }
      if (roleEl) {
        roleEl.textContent = sessionUser.isOwner
          ? '👑 OWNER / FOUNDER'
          : role === 'admin' && !canAccessAdminPanel
            ? 'ADMIN (STAFF MODE)'
            : sessionUser.staffRole || 'STAFF';
        roleEl.classList.toggle('text-violet-300', sessionUser.isOwner);
      }
      if (avatarEl) {
        avatarEl.src = safeMediaUrl(sessionUser.avatar);
        avatarEl.classList.toggle('founder-avatar-ring', sessionUser.isOwner);
      }
      crownEl?.classList.toggle('hidden', !sessionUser.isOwner);
      adminLink?.classList.toggle('hidden', !canAccessAdminPanel);
      if (sessionUser.isOwner) {
        document.getElementById('staff-profile-card')?.classList.add('founder-card-surface');
      }

      setStaffGate('hidden');
      return true;
    } catch (err) {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        return verifySession(attempt + 1);
      }
      setStaffGate('error', err?.message || 'Koneksi terganggu saat memverifikasi sesi Staff Panel.');
      return false;
    }
  }

  function handleQueryNotice() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('notice') === 'admin_access_disabled') {
        document.getElementById('staff-admin-disabled-banner')?.classList.remove('hidden');
        showToast('Izin Admin Panel dinonaktifkan Owner. Anda diarahkan ke Staff Panel.', 'error');
        params.delete('notice');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch {}
  }

  document.getElementById('staff-dismiss-notice-btn')?.addEventListener('click', () => {
    document.getElementById('staff-admin-disabled-banner')?.classList.add('hidden');
  });

  document.getElementById('staff-logout-btn')?.addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {}
    try {
      localStorage.removeItem('lh_user_session');
    } catch {}
    window.location.replace('/');
  });

  // =========================================================================
  // SERVER STATUS REAL-TIME (82.25.36.26:7035)
  // =========================================================================
  async function loadServerStatus() {
    const hdrDot = document.getElementById('staff-hdr-dot');
    const hdrPlayers = document.getElementById('staff-hdr-players');
    const hdrPing = document.getElementById('staff-hdr-ping');
    const srvDot = document.getElementById('staff-srv-dot');
    const srvHostname = document.getElementById('staff-srv-hostname');
    const srvPlayers = document.getElementById('staff-srv-players');
    const srvPing = document.getElementById('staff-srv-ping');
    const srvMode = document.getElementById('staff-srv-mode');

    try {
      const res = await fetch(`/api/server-status?t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      const online = data?.online !== false;
      const players = Number(data?.players ?? 0);
      const maxPlayers = Number(data?.maxPlayers ?? 100);
      const ping = Number.isFinite(Number(data?.ping)) ? Number(data.ping) : 64;
      const hostname = data?.hostname || 'LOGHORIZON CITY Roleplay';
      const modeTxt = `${data?.gamemode || 'N:RP V0.1.5'} • ${data?.language || 'Indonesia'}`;

      if (hdrDot) hdrDot.className = `size-2 rounded-full ${online ? 'bg-emerald-400' : 'bg-rose-400'}`;
      if (hdrPlayers) hdrPlayers.textContent = `${players} / ${maxPlayers}`;
      if (hdrPing) hdrPing.textContent = online ? `${ping} ms` : 'Offline';

      if (srvDot) srvDot.className = `relative inline-flex rounded-full h-2.5 w-2.5 ${online ? 'bg-emerald-500' : 'bg-rose-500'}`;
      if (srvHostname) srvHostname.textContent = hostname;
      if (srvPlayers) srvPlayers.textContent = `${players} / ${maxPlayers} Pemain`;
      if (srvPing) srvPing.textContent = online ? `${ping} ms` : 'Offline';
      if (srvMode) srvMode.textContent = modeTxt;
    } catch {
      if (srvPing) srvPing.textContent = '64 ms';
      if (hdrPing) hdrPing.textContent = '64 ms';
    }
  }

  document.getElementById('staff-copy-ip-btn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText('82.25.36.26:7035');
      showToast('IP Server 82.25.36.26:7035 disalin!');
    } catch {
      showToast('Gagal menyalin IP.', 'error');
    }
  });

  // =========================================================================
  // BUG TRACKER & TIKET WARGA (ANTREAN AKTIF vs HISTORY)
  // =========================================================================
  const isHistoryStatus = (s) => /resolved|selesai|fixed|closed|ditolak|rejected/i.test(String(s || ''));
  let staffTicketScope = 'active'; // 'active' | 'history'

  const isHistoryTicket = (r) => isHistoryStatus(r?.status);

  function syncStaffTicketScopeUI() {
    const activeCount = staffReports.filter((r) => !isHistoryTicket(r)).length;
    const historyCount = staffReports.filter((r) => isHistoryTicket(r)).length;
    const badgeEl = document.getElementById('staff-bug-open-badge');
    if (badgeEl) badgeEl.textContent = String(activeCount);
    const activePill = document.getElementById('s-ticket-count-active');
    if (activePill) activePill.textContent = String(activeCount);
    const historyPill = document.getElementById('s-ticket-count-history');
    if (historyPill) historyPill.textContent = String(historyCount);

    document.querySelectorAll('.s-ticket-scope-btn').forEach((btn) => {
      const isSelected = btn.getAttribute('data-s-ticket-scope') === staffTicketScope;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.classList.toggle('bg-white/10', isSelected);
      btn.classList.toggle('text-white', isSelected);
      btn.classList.toggle('text-zinc-400', !isSelected);
    });

    const stSelect = document.getElementById('staff-bug-status-filter');
    if (stSelect) {
      const prev = stSelect.value;
      stSelect.innerHTML =
        staffTicketScope === 'history'
          ? '<option value="ALL">Semua Riwayat</option><option value="RESOLVED">Selesai</option><option value="REJECTED">Ditolak</option>'
          : '<option value="ALL">Semua Aktif</option><option value="OPEN">Menunggu</option><option value="IN_PROGRESS">Diproses Staff</option><option value="ESCALATED_TO_DEV">Eskalasi ke Dev</option>';
      if (Array.from(stSelect.options).some((o) => o.value === prev)) {
        stSelect.value = prev;
      } else {
        stSelect.value = 'ALL';
      }
    }
  }

  async function loadBugReports() {
    try {
      const { res, data } = await apiFetch(`/api/bug-reports?scope=all&t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(data?.message || 'Gagal memuat tiket laporan.');
      staffReports = Array.isArray(data?.reports) ? data.reports : [];
      const sum = data?.summary || {};
      const openCount = Number(sum.open) || 0;
      const progressCount = Number(sum.inProgress) || 0;

      const kpiOpen = document.getElementById('dash-kpi-open');
      if (kpiOpen) kpiOpen.textContent = String(openCount);
      const kpiProg = document.getElementById('dash-kpi-progress');
      if (kpiProg) kpiProg.textContent = String(progressCount);

      syncStaffTicketScopeUI();
      renderDashboardRecentTickets();
      renderBugList();

      const scopedList = staffReports.filter((r) => (staffTicketScope === 'history' ? isHistoryTicket(r) : !isHistoryTicket(r)));
      if (activeReportId && scopedList.some((r) => Number(r.id) === Number(activeReportId))) {
        selectBugReport(activeReportId);
      } else if (scopedList.length > 0) {
        selectBugReport(scopedList[0].id);
      } else {
        activeReportId = null;
        document.getElementById('staff-bug-detail')?.classList.add('hidden');
        document.getElementById('staff-bug-empty')?.classList.remove('hidden');
      }
    } catch (err) {
      const listEl = document.getElementById('staff-bug-list');
      if (listEl) listEl.innerHTML = `<div class="staff-card rounded-2xl p-6 text-center text-xs text-rose-300">${escapeHtml(err?.message || 'Gagal memuat tiket')}</div>`;
    }
  }

  function renderDashboardRecentTickets() {
    const el = document.getElementById('dash-recent-tickets');
    if (!el) return;
    const activeOnly = staffReports.filter((r) => !isHistoryTicket(r));
    if (activeOnly.length === 0) {
      el.innerHTML = '<div class="py-4 text-center text-zinc-500">Semua tiket aktif sudah terselesaikan.</div>';
      return;
    }
    el.innerHTML = activeOnly.slice(0, 5).map((r) => {
      const st = getStatusMeta(r.status);
      return `
        <button type="button" data-open-ticket="${r.id}" class="dash-ticket-jump w-full text-left p-3 rounded-xl bg-black/35 hover:bg-white/[0.04] border border-white/10 flex items-center justify-between gap-3 cursor-pointer">
          <div class="min-w-0">
            <div class="font-bold text-white truncate">${escapeHtml(r.ticket_code)} — ${escapeHtml(r.title)}</div>
            <div class="text-[11px] text-zinc-400 truncate">@${escapeHtml(r.user_discord_name || '-')} • ${escapeHtml(r.category)}</div>
          </div>
          <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${st.cls}">${escapeHtml(st.label)}</span>
        </button>`;
    }).join('');
    el.querySelectorAll('.dash-ticket-jump').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-open-ticket'));
        staffTicketScope = 'active';
        syncStaffTicketScopeUI();
        switchStaffTab('tickets');
        selectBugReport(id);
      });
    });
  }

  function renderBugList() {
    const listEl = document.getElementById('staff-bug-list');
    if (!listEl) return;
    const q = (document.getElementById('staff-bug-search')?.value || '').trim().toLowerCase();
    const stFilter = document.getElementById('staff-bug-status-filter')?.value || 'ALL';
    const catFilter = document.getElementById('staff-bug-cat-filter')?.value || 'ALL';

    const filtered = staffReports.filter((r) => {
      const inHistory = isHistoryTicket(r);
      if (staffTicketScope === 'active' && inHistory) return false;
      if (staffTicketScope === 'history' && !inHistory) return false;
      if (stFilter !== 'ALL' && r.status !== stFilter) return false;
      if (catFilter !== 'ALL' && r.category !== catFilter) return false;
      if (q) {
        const hay = `${r.ticket_code} ${r.title} ${r.user_discord_name} ${r.character_name} ${r.ucp_name} ${r.handled_by_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      const emptyMsg =
        staffTicketScope === 'history'
          ? 'Belum ada tiket selesai atau ditolak di History.'
          : 'Tidak ada tiket aktif di antrean saat ini.';
      listEl.innerHTML = `<div class="staff-card rounded-2xl p-6 text-center text-xs text-zinc-400">${emptyMsg}</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((r) => {
      const st = getStatusMeta(r.status);
      const selected = Number(activeReportId) === Number(r.id);
      const handlerLine = r.handled_by_name
        ? `<span class="text-[10px] font-semibold ${r.handled_by_is_founder ? 'text-violet-300' : 'text-emerald-300'}">${r.handled_by_is_founder ? '👑 ' : ''}Ditangani: ${escapeHtml(r.handled_by_name)}</span>`
        : '<span class="text-[10px] text-zinc-500">Belum diambil</span>';
      return `
        <button type="button" data-s-bug-id="${r.id}" class="s-bug-item w-full text-left staff-card rounded-2xl p-3.5 space-y-1.5 transition-colors cursor-pointer ${selected ? 'border-emerald-400/65 bg-emerald-500/10' : 'hover:border-white/25'}">
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <span class="font-mono text-[11px] font-bold text-emerald-300">${escapeHtml(r.ticket_code)}</span>
            <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${st.cls}">${escapeHtml(st.label)}</span>
          </div>
          <div class="text-xs sm:text-sm font-bold text-white line-clamp-1">${escapeHtml(r.title)}</div>
          <div class="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span class="truncate">@${escapeHtml(r.user_discord_name || '-')} • ${escapeHtml(r.category)}</span>
            <span class="shrink-0 font-mono">${r.reply_count || 0} balasan</span>
          </div>
          <div class="pt-0.5">${handlerLine}</div>
        </button>`;
    }).join('');

    listEl.querySelectorAll('.s-bug-item').forEach((btn) => {
      btn.addEventListener('click', () => selectBugReport(Number(btn.getAttribute('data-s-bug-id'))));
    });
  }

  function selectBugReport(reportId) {
    const r = staffReports.find((x) => Number(x.id) === Number(reportId));
    if (!r) return;
    activeReportId = r.id;
    renderBugList();

    document.getElementById('staff-bug-empty')?.classList.add('hidden');
    document.getElementById('staff-bug-detail')?.classList.remove('hidden');

    document.getElementById('s-detail-code').textContent = r.ticket_code;
    document.getElementById('s-detail-priority').textContent = r.priority;
    document.getElementById('s-detail-category').textContent = r.category;
    document.getElementById('s-detail-title').textContent = r.title;
    document.getElementById('s-detail-reporter').textContent = `Pelapor: @${r.user_discord_name || '-'} | UCP: ${r.ucp_name || '-'} | IC: ${r.character_name || '-'}`;
    document.getElementById('s-detail-desc').textContent = r.description;
    document.getElementById('s-detail-status-select').value = r.status || 'OPEN';
    const reopenBtn = document.getElementById('s-detail-reopen-btn');
    if (reopenBtn) {
      reopenBtn.classList.toggle('hidden', !isHistoryTicket(r));
    }

    const handlerWrap = document.getElementById('s-detail-handler-wrap');
    if (handlerWrap) {
      const badge = Shared.renderHandlerBadgeHtml ? Shared.renderHandlerBadgeHtml(r) : escapeHtml(r.handled_by_name || 'Menunggu');
      handlerWrap.innerHTML = `<span class="text-[11px] font-semibold text-zinc-400">Ditangani oleh:</span> ${badge}`;
    }

    const claimBtn = document.getElementById('s-detail-claim-btn');
    if (claimBtn) {
      const claimedByMe = Boolean(r.handled_by_discord_id && sessionUser?.id && String(r.handled_by_discord_id) === String(sessionUser.id));
      claimBtn.disabled = claimedByMe;
      if (claimedByMe) {
        claimBtn.textContent = '✓ Anda Sedang Menangani';
        claimBtn.className = 'min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-bold text-emerald-300 opacity-85 cursor-default';
      } else {
        claimBtn.textContent = r.handled_by_name ? 'Ambil Alih Kasus Ini' : 'Ambil / Tangani Kasus Ini';
        claimBtn.className = 'min-h-[38px] px-3.5 py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/45 text-xs font-bold text-zinc-200 transition-colors cursor-pointer';
      }
    }

    const evWrap = document.getElementById('s-detail-evidence-wrap');
    const evImgBtn = document.getElementById('s-detail-evidence-img-btn');
    const evThumb = document.getElementById('s-detail-evidence-thumb');
    const evLink = document.getElementById('s-detail-evidence-link');
    if (r.evidence_url && evWrap) {
      evWrap.classList.remove('hidden');
      const isImg = Shared.isImageUrl ? Shared.isImageUrl(r.evidence_url) : false;
      const thumbSrc = Shared.safeEvidenceImageUrl
        ? Shared.safeEvidenceImageUrl(r.evidence_url, '')
        : safeMediaUrl(r.evidence_url, '');
      if (isImg && evImgBtn && evThumb && thumbSrc) {
        evThumb.onerror = () => {
          evThumb.onerror = null;
          evImgBtn.classList.add('hidden');
        };
        evThumb.src = thumbSrc;
        evImgBtn.classList.remove('hidden');
        evImgBtn.onclick = () => openLightbox(r.evidence_url, `Bukti ${r.ticket_code}`);
      } else if (evImgBtn) {
        evImgBtn.classList.add('hidden');
      }
      if (evLink) evLink.href = safeLinkUrl(r.evidence_url, '#');
    } else if (evWrap) {
      evWrap.classList.add('hidden');
    }

    const repliesEl = document.getElementById('staff-bug-replies');
    if (repliesEl) {
      const replies = Array.isArray(r.replies) ? r.replies : [];
      repliesEl.innerHTML = replies.length
        ? replies.map((rep) => {
            const isFounderRep = Boolean(rep.is_founder);
            const cls = isFounderRep
              ? 'founder-card-surface border border-violet-400/50'
              : rep.is_staff
                ? 'bg-emerald-950/35 border border-emerald-500/30'
                : 'bg-black/35 border border-white/10';
            const roleBadge = isFounderRep
              ? '<span class="founder-badge-pill inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider">👑 OWNER</span>'
              : rep.is_staff
                ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[9px] font-bold uppercase text-emerald-200">${escapeHtml(rep.sender_role || 'Staff')}</span>`
                : '<span class="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[9px] font-semibold uppercase text-zinc-400">Warga</span>';
            const attachHtml = rep.attachment_url
              ? `<div class="mt-2"><button type="button" data-lb-url="${escapeHtml(rep.attachment_url)}" class="s-reply-lb inline-block rounded-lg overflow-hidden border border-white/15 bg-black/40 cursor-zoom-in"><img src="${escapeHtml(safeMediaUrl(rep.attachment_url))}" alt="Lampiran Balasan" class="h-20 w-auto object-cover" /></button></div>`
              : '';
            return `
              <div class="rounded-xl p-3 text-xs ${cls}">
                <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span class="font-bold truncate ${isFounderRep ? 'founder-text-gold' : 'text-white'}">${escapeHtml(rep.sender_name || 'User')}</span>
                    ${roleBadge}
                  </div>
                  <span class="text-[10px] font-mono text-zinc-500">${escapeHtml((rep.created_at || '').slice(0, 16).replace('T', ' '))}</span>
                </div>
                <p class="text-zinc-200 whitespace-pre-line leading-relaxed">${escapeHtml(rep.message)}</p>
                ${attachHtml}
              </div>`;
          }).join('')
        : '<div class="text-xs text-zinc-500 italic">Belum ada balasan pada tiket ini.</div>';

      repliesEl.querySelectorAll('.s-reply-lb').forEach((btn) => {
        btn.addEventListener('click', () => openLightbox(btn.getAttribute('data-lb-url'), `Lampiran Tiket ${r.ticket_code}`));
      });
    }
  }

  async function mutateBugStatus(payloadBody, successMsg) {
    if (!activeReportId) return;
    const targetId = activeReportId;
    const nextStatus = String(payloadBody?.status || '');
    const nextIsHistory = isHistoryStatus(nextStatus);
    const movingAcrossTab =
      (staffTicketScope === 'active' && nextIsHistory) ||
      (staffTicketScope === 'history' && Boolean(nextStatus) && !nextIsHistory);
    try {
      const { res, data: json } = await apiFetch('/api/bug-reports', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: targetId, ...payloadBody }),
      });
      if (!res.ok || !json?.success) throw new Error(json?.message || json?.error || 'Gagal memperbarui tiket.');
      const targetRow = staffReports.find((r) => Number(r.id) === Number(targetId));
      if (targetRow && nextStatus) targetRow.status = nextStatus;

      if (movingAcrossTab) {
        const cardEl = document.querySelector(`.s-bug-item[data-s-bug-id="${targetId}"]`);
        if (cardEl && window.LHMotion?.hideWithExit) {
          await window.LHMotion.hideWithExit(cardEl, { duration: 180 });
        }
        if (Number(activeReportId) === Number(targetId)) activeReportId = null;
        syncStaffTicketScopeUI();
        renderBugList();
        const movedMsg = nextIsHistory
          ? `Tiket ditandai ${getStatusMeta(nextStatus).label} & dipindahkan ke tab History.`
          : 'Tiket dibuka kembali & dipindahkan ke Antrean Aktif.';
        showToast(movedMsg);
      } else {
        showToast(successMsg || json.message || 'Tiket diperbarui.');
      }
      await loadBugReports();
    } catch (err) {
      showToast(err?.message || 'Gagal memperbarui tiket.', 'error');
    }
  }

  document.querySelectorAll('.s-ticket-scope-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      staffTicketScope = btn.getAttribute('data-s-ticket-scope') === 'history' ? 'history' : 'active';
      syncStaffTicketScopeUI();
      renderBugList();
      const scoped = staffReports.filter((r) => (staffTicketScope === 'history' ? isHistoryTicket(r) : !isHistoryTicket(r)));
      if (scoped.length > 0) {
        selectBugReport(scoped[0].id);
      } else {
        activeReportId = null;
        document.getElementById('staff-bug-detail')?.classList.add('hidden');
        document.getElementById('staff-bug-empty')?.classList.remove('hidden');
      }
    });
  });

  document.getElementById('s-detail-reopen-btn')?.addEventListener('click', () => {
    mutateBugStatus({ status: 'IN_PROGRESS' }, 'Tiket dibuka kembali ke Antrean Aktif.');
  });

  document.getElementById('s-detail-claim-btn')?.addEventListener('click', () => mutateBugStatus({ action: 'claim' }, 'Anda sekarang menangani kasus ini.'));
  document.getElementById('s-detail-status-save')?.addEventListener('click', () => {
    const nextSt = document.getElementById('s-detail-status-select')?.value || 'OPEN';
    mutateBugStatus({ status: nextSt }, `Status diperbarui: ${getStatusMeta(nextSt).label}`);
  });
  document.querySelectorAll('.s-quick-status-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = btn.getAttribute('data-s-quick-status') || 'IN_PROGRESS';
      mutateBugStatus({ status: st }, `Status diperbarui: ${getStatusMeta(st).label}`);
    });
  });

  document.getElementById('staff-bug-refresh')?.addEventListener('click', loadBugReports);
  document.getElementById('staff-bug-search')?.addEventListener('input', renderBugList);
  document.getElementById('staff-bug-status-filter')?.addEventListener('change', renderBugList);
  document.getElementById('staff-bug-cat-filter')?.addEventListener('change', renderBugList);

  document.getElementById('staff-bug-reply-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeReportId) return;
    const inp = document.getElementById('staff-bug-reply-input');
    const attInp = document.getElementById('staff-bug-reply-attachment');
    const btn = document.getElementById('staff-bug-reply-submit');
    const msg = inp?.value.trim() || '';
    const att = attInp?.value.trim() || '';
    if (msg.length < 2) return;
    if (btn) btn.disabled = true;
    try {
      const { res, data: json } = await apiFetch('/api/bug-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reply', report_id: activeReportId, message: msg, attachment_url: att }),
      });
      if (!res.ok || !json?.success) throw new Error(json?.message || json?.error || 'Gagal mengirim balasan.');
      if (inp) inp.value = '';
      if (replyUploader) replyUploader.clear();
      showToast('Balasan berhasil dikirim.');
      await loadBugReports();
    } catch (err) {
      showToast(err?.message || 'Gagal mengirim balasan.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // =========================================================================
  // MANAJEMEN REKRUTMEN 11 FACTION & BISNIS
  // =========================================================================
  async function loadFactions() {
    try {
      const { res, data } = await apiFetch(`/api/staff/factions?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(data?.message || 'Gagal memuat daftar faction.');
      factionsList = Array.isArray(data?.factions) ? data.factions : [];
      renderFactions();
    } catch (err) {
      const grid = document.getElementById('staff-factions-grid');
      if (grid) grid.innerHTML = `<div class="staff-card rounded-2xl p-6 text-center text-xs text-rose-300 md:col-span-2 xl:col-span-3">${escapeHtml(err?.message || 'Gagal memuat faction')}</div>`;
    }
  }

  function renderFactions() {
    const openCount = factionsList.filter((f) => /open/i.test(String(f.status || ''))).length;
    const total = factionsList.length || 11;
    const badge = document.getElementById('staff-factions-open-badge');
    if (badge) badge.textContent = `${openCount}/${total}`;
    const kpi = document.getElementById('dash-kpi-factions');
    if (kpi) kpi.textContent = `${openCount} / ${total}`;

    const dashSum = document.getElementById('dash-faction-summary');
    if (dashSum) {
      dashSum.innerHTML = factionsList.slice(0, 6).map((f) => {
        const isOpen = /open/i.test(String(f.status || ''));
        return `
          <div class="p-2.5 rounded-xl bg-black/35 border border-white/10 flex items-center justify-between gap-2">
            <span class="truncate text-white font-semibold">${escapeHtml(f.icon || '🏛️')} ${escapeHtml(f.name)}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 border ${isOpen ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35' : 'bg-rose-500/15 text-rose-300 border-rose-400/35'}">${isOpen ? 'Open' : 'Closed'}</span>
          </div>`;
      }).join('');
    }

    const grid = document.getElementById('staff-factions-grid');
    if (!grid) return;
    if (factionsList.length === 0) {
      grid.innerHTML = '<div class="staff-card rounded-2xl p-6 text-center text-xs text-zinc-400 md:col-span-2 xl:col-span-3">Belum ada data faction.</div>';
      return;
    }

    grid.innerHTML = factionsList.map((f, idx) => {
      const isOpen = /open/i.test(String(f.status || ''));
      const nextStatus = isOpen ? 'Closed Recruitment' : 'Open Recruitment';
      const thumbUrl = safeMediaUrl(f.image_url || f.skinImage, '');
      return `
        <div class="staff-card rounded-2xl p-4 flex flex-col justify-between gap-3">
          <div class="flex items-start gap-3">
            <img data-sfac-thumb="${idx}" src="${escapeHtml(thumbUrl || './assets/logo-fallback.svg')}" onerror="this.onerror=null;this.src='./assets/logo-fallback.svg';" alt="${escapeHtml(f.name)}" loading="lazy" decoding="async" class="w-14 h-14 rounded-xl object-cover bg-zinc-900 border border-white/10 shrink-0 ${thumbUrl ? '' : 'p-2 opacity-60'}" />
            <div class="min-w-0 flex-1">
              <div class="text-[10px] font-bold uppercase tracking-wider text-indigo-300">${escapeHtml(f.category || 'Instansi')}</div>
              <h3 class="text-sm font-bold text-white leading-snug mt-0.5">${escapeHtml(f.icon || '')} ${escapeHtml(f.name)}</h3>
              <p class="text-[11px] text-zinc-400 mt-1 line-clamp-2">${escapeHtml(f.description || '')}</p>
            </div>
          </div>
          <div class="pt-2 border-t border-white/10 space-y-2">
            <div class="flex items-center gap-1.5">
              <input type="text" data-sfac-img-input="${idx}" value="${escapeHtml(f.image_url || '')}" placeholder="URL Foto / Logo Markas (https://...)" class="s-faction-img-input staff-input flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-[11px] font-mono text-white" />
              <button type="button" data-sfac-save-img="${idx}" class="s-faction-save-img-btn min-h-[32px] px-2.5 py-1 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-400/35 text-[11px] font-bold text-indigo-200 cursor-pointer shrink-0">Simpan Foto</button>
            </div>
            <div class="flex items-center justify-between gap-2 pt-1">
              <span class="px-2.5 py-1 rounded-full text-[11px] font-bold border ${isOpen ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35' : 'bg-rose-500/15 text-rose-300 border-rose-400/35'}">
                ${isOpen ? 'Open Recruitment' : 'Closed Recruitment'}
              </span>
              <button type="button" data-faction-idx="${idx}" data-next-status="${nextStatus}" class="s-faction-toggle-btn min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${isOpen ? 'bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200' : 'bg-emerald-600 hover:bg-emerald-500 text-white'}">
                ${isOpen ? 'Tutup Rekrutmen' : 'Buka Rekrutmen'}
              </button>
            </div>
          </div>
        </div>`;
    }).join('');

    grid.querySelectorAll('.s-faction-img-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.getAttribute('data-sfac-img-input'));
        const f = factionsList[idx];
        const imgEl = grid.querySelector(`[data-sfac-thumb="${idx}"]`);
        if (!imgEl || !f) return;
        const safeSrc = safeMediaUrl(inp.value || f.skinImage, '');
        imgEl.src = safeSrc || './assets/logo-fallback.svg';
        imgEl.className = `w-14 h-14 rounded-xl object-cover bg-zinc-900 border border-white/10 shrink-0 ${safeSrc ? '' : 'p-2 opacity-60'}`;
      });
    });

    grid.querySelectorAll('.s-faction-save-img-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-sfac-save-img'));
        const f = factionsList[idx];
        const inp = grid.querySelector(`[data-sfac-img-input="${idx}"]`);
        if (!f || !inp) return;
        btn.disabled = true;
        try {
          const { res, data } = await apiFetch('/api/staff/factions', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: f.id, index: idx, image_url: inp.value.trim(), imageUrl: inp.value.trim() }),
          });
          if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal menyimpan foto faction.');
          factionsList = Array.isArray(data.factions) ? data.factions : factionsList;
          renderFactions();
          broadcastStaffSync();
          showToast(data.message || 'Foto faction tersimpan!');
        } catch (err) {
          showToast(err?.message || 'Gagal menyimpan foto faction.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    grid.querySelectorAll('.s-faction-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-faction-idx'));
        const f = factionsList[idx];
        const nextStatus = btn.getAttribute('data-next-status') || 'Open Recruitment';
        if (!f) return;
        btn.disabled = true;
        try {
          const { res, data } = await apiFetch('/api/staff/factions', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: f.id, index: idx, status: nextStatus }),
          });
          if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal mengubah status rekrutmen.');
          factionsList = Array.isArray(data.factions) ? data.factions : factionsList;
          renderFactions();
          broadcastStaffSync();
          showToast(data.message || 'Status rekrutmen diperbarui!');
        } catch (err) {
          showToast(err?.message || 'Gagal mengubah status faction.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  document.getElementById('staff-factions-refresh')?.addEventListener('click', loadFactions);

  // =========================================================================
  // CATATAN PEMBARUAN, EVENT & FAQ WARGA
  // =========================================================================
  async function loadUpdatesAndFaq() {
    const [updRes, faqRes] = await Promise.all([
      apiFetch(`/api/server-updates?limit=50&t=${Date.now()}`, { cache: 'no-store' }),
      apiFetch(`/api/staff/faq?t=${Date.now()}`, { cache: 'no-store' }),
    ]);
    if (updRes.ok && Array.isArray(updRes.data?.items)) {
      updatesList = updRes.data.items;
      renderUpdatesList();
    }
    if (faqRes.ok && Array.isArray(faqRes.data?.faq)) {
      faqList = faqRes.data.faq;
      renderFaqList();
    }
  }

  function bindStaffMediaPreview({ inputId, wrapId, imgId, uploaderId, label, hint, pasteTarget }) {
    const inputEl = document.getElementById(inputId);
    const wrapEl = document.getElementById(wrapId);
    const imgEl = document.getElementById(imgId);
    const upEl = document.getElementById(uploaderId);

    const sync = () => {
      const val = String(inputEl?.value || '').trim();
      const safeUrl = val ? safeMediaUrl(val, '') : '';
      if (wrapEl && imgEl) {
        if (safeUrl) {
          imgEl.src = safeUrl;
          wrapEl.classList.remove('hidden');
        } else {
          imgEl.src = './assets/vehicle-placeholder.svg';
          wrapEl.classList.add('hidden');
        }
      }
      if (upEl?._lhUploader) {
        upEl._lhUploader.setValue(val);
      }
    };

    if (upEl && !upEl._lhUploader && Shared.mountImageUploader) {
      Shared.mountImageUploader(upEl, {
        inputEl: `#${inputId}`,
        pasteTarget,
        allowPaste: Boolean(pasteTarget),
        compact: true,
        label,
        hint,
        onChange: () => sync(),
      });
    }
    inputEl?.addEventListener('input', sync);
    inputEl?.addEventListener('change', sync);
    sync();
    return { sync };
  }

  let staffUpdateMediaControl = null;
  let staffEventMediaControl = null;

  function renderUpdatesList() {
    const el = document.getElementById('staff-updates-list');
    if (!el) return;
    if (updatesList.length === 0) {
      el.innerHTML = '<div class="p-4 text-center text-xs text-zinc-500">Belum ada catatan pembaruan.</div>';
      return;
    }
    el.innerHTML = updatesList.map((u) => {
      const thumbUrl = safeMediaUrl(u.image_url, '');
      return `
      <div class="p-3.5 rounded-xl bg-black/35 border border-white/10 space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-start gap-2.5 min-w-0 flex-1">
            ${thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" onerror="this.onerror=null;this.style.display='none';" alt="${escapeHtml(u.title)}" loading="lazy" decoding="async" class="w-16 h-12 rounded-lg object-cover border border-white/10 bg-[#09090d] shrink-0" />` : ''}
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                <span class="px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-400/30 text-indigo-300">${escapeHtml(u.category)}</span>
                <span class="font-mono text-zinc-400">${escapeHtml(u.version)}</span>
                ${u.is_pinned ? '<span class="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300">PINNED</span>' : ''}
              </div>
              <div class="text-xs sm:text-sm font-bold text-white mt-1">${escapeHtml(u.title)}</div>
            </div>
          </div>
          <button type="button" data-edit-upd="${u.id}" class="s-edit-upd-btn px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-zinc-200 shrink-0 cursor-pointer">Edit</button>
        </div>
        <ul class="text-[11px] text-zinc-300 list-disc pl-4 space-y-0.5">
          ${(u.highlights || []).map((h) => `<li>${escapeHtml(h)}</li>`).join('')}
        </ul>
      </div>`;
    }).join('');

    el.querySelectorAll('.s-edit-upd-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-edit-upd'));
        const item = updatesList.find((x) => Number(x.id) === id);
        if (!item) return;
        document.getElementById('staff-update-edit-id').value = String(item.id);
        document.getElementById('staff-update-version').value = item.version || '';
        document.getElementById('staff-update-category').value = item.category || 'Event Kota';
        document.getElementById('staff-update-title').value = item.title || '';
        document.getElementById('staff-update-highlights').value = (item.highlights || []).join('\n');
        if (document.getElementById('staff-update-image')) document.getElementById('staff-update-image').value = item.image_url || '';
        staffUpdateMediaControl?.sync();
        document.getElementById('staff-update-pinned').checked = Boolean(item.is_pinned);
        document.getElementById('staff-update-submit').textContent = 'Simpan Perubahan Update';
        document.getElementById('staff-update-reset-btn')?.classList.remove('hidden');
      });
    });
  }

  function resetUpdateForm() {
    document.getElementById('staff-update-form')?.reset();
    document.getElementById('staff-update-edit-id').value = '';
    document.getElementById('staff-update-submit').textContent = '+ Publikasikan Update';
    document.getElementById('staff-update-reset-btn')?.classList.add('hidden');
    staffUpdateMediaControl?.sync();
  }
  document.getElementById('staff-update-reset-btn')?.addEventListener('click', resetUpdateForm);

  document.getElementById('staff-update-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = Number(document.getElementById('staff-update-edit-id')?.value || 0);
    const payload = {
      ...(editId > 0 ? { id: editId } : { postToDiscord: false }),
      version: document.getElementById('staff-update-version')?.value.trim() || '',
      category: document.getElementById('staff-update-category')?.value || 'Event Kota',
      title: document.getElementById('staff-update-title')?.value.trim() || '',
      highlights: document.getElementById('staff-update-highlights')?.value || '',
      image_url: document.getElementById('staff-update-image')?.value.trim() || '',
      imageUrl: document.getElementById('staff-update-image')?.value.trim() || '',
      is_pinned: Boolean(document.getElementById('staff-update-pinned')?.checked),
    };
    const btn = document.getElementById('staff-update-submit');
    if (btn) btn.disabled = true;
    try {
      const { res, data } = await apiFetch('/api/server-updates', {
        method: editId > 0 ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal menyimpan catatan pembaruan.');
      updatesList = Array.isArray(data.items) ? data.items : updatesList;
      renderUpdatesList();
      resetUpdateForm();
      broadcastStaffSync();
      showToast(data.message || 'Catatan pembaruan tersimpan!');
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan catatan pembaruan.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  function renderFaqList() {
    const el = document.getElementById('staff-faq-list');
    if (!el) return;
    if (faqList.length === 0) {
      el.innerHTML = '<div class="p-4 text-center text-xs text-zinc-500">Belum ada FAQ warga.</div>';
      return;
    }
    el.innerHTML = faqList.map((f, idx) => `
      <div class="p-3.5 rounded-xl bg-black/35 border border-white/10 space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <h3 class="text-xs sm:text-sm font-bold text-white">${escapeHtml(f.question)}</h3>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" data-copy-faq="${idx}" class="s-copy-faq-btn px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[10px] font-semibold text-emerald-300 cursor-pointer">Salin</button>
            <button type="button" data-edit-faq="${idx}" class="s-edit-faq-btn px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[10px] font-semibold text-zinc-200 cursor-pointer">Edit</button>
            <button type="button" data-del-faq="${idx}" class="s-del-faq-btn px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-[10px] font-semibold text-rose-300 cursor-pointer">Hapus</button>
          </div>
        </div>
        <p class="text-[11px] text-zinc-300 whitespace-pre-line leading-relaxed">${escapeHtml(f.answer)}</p>
      </div>`).join('');

    el.querySelectorAll('.s-copy-faq-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const f = faqList[Number(btn.getAttribute('data-copy-faq'))];
        if (!f) return;
        try {
          await navigator.clipboard.writeText(`**${f.question}**\n${f.answer}`);
          showToast('Jawaban FAQ disalin!');
        } catch {}
      });
    });

    el.querySelectorAll('.s-edit-faq-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-edit-faq'));
        const f = faqList[idx];
        if (!f) return;
        document.getElementById('staff-faq-edit-idx').value = String(idx);
        document.getElementById('staff-faq-question').value = f.question || '';
        document.getElementById('staff-faq-answer').value = f.answer || '';
        document.getElementById('staff-faq-submit').textContent = 'Simpan Perubahan FAQ';
        document.getElementById('staff-faq-reset-btn')?.classList.remove('hidden');
      });
    });

    el.querySelectorAll('.s-del-faq-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-del-faq'));
        if (!confirm('Hapus item FAQ ini?')) return;
        try {
          const { res, data } = await apiFetch(`/api/staff/faq?index=${idx}`, { method: 'DELETE' });
          if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal menghapus FAQ.');
          faqList = Array.isArray(data.faq) ? data.faq : faqList;
          renderFaqList();
          broadcastStaffSync();
          showToast('FAQ berhasil dihapus.');
        } catch (err) {
          showToast(err?.message || 'Gagal menghapus FAQ.', 'error');
        }
      });
    });
  }

  function resetFaqForm() {
    document.getElementById('staff-faq-form')?.reset();
    document.getElementById('staff-faq-edit-idx').value = '-1';
    document.getElementById('staff-faq-submit').textContent = '+ Simpan FAQ';
    document.getElementById('staff-faq-reset-btn')?.classList.add('hidden');
  }
  document.getElementById('staff-faq-reset-btn')?.addEventListener('click', resetFaqForm);

  document.getElementById('staff-faq-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idx = Number(document.getElementById('staff-faq-edit-idx')?.value ?? -1);
    const question = document.getElementById('staff-faq-question')?.value.trim() || '';
    const answer = document.getElementById('staff-faq-answer')?.value.trim() || '';
    const btn = document.getElementById('staff-faq-submit');
    if (btn) btn.disabled = true;
    try {
      const { res, data } = await apiFetch('/api/staff/faq', {
        method: idx >= 0 ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(idx >= 0 ? { index: idx, question, answer } : { question, answer }),
      });
      if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal menyimpan FAQ.');
      faqList = Array.isArray(data.faq) ? data.faq : faqList;
      renderFaqList();
      resetFaqForm();
      broadcastStaffSync();
      showToast(data.message || 'FAQ tersimpan!');
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan FAQ.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // =========================================================================
  // DIREKTORI WARGA & BANTUAN UCP (READ-ONLY)
  // =========================================================================
  async function loadCitizens() {
    citizensLoaded = true;
    try {
      const { res, data } = await apiFetch(`/api/staff/citizens?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(data?.message || 'Gagal memuat direktori warga.');
      citizensList = Array.isArray(data?.citizens) ? data.citizens : [];
      const kpi = document.getElementById('dash-kpi-citizens');
      if (kpi) kpi.textContent = String(citizensList.length);
      renderCitizens();
    } catch (err) {
      const el = document.getElementById('staff-citizens-list');
      if (el) el.innerHTML = `<div class="staff-card rounded-2xl p-6 text-center text-xs text-rose-300 md:col-span-2 xl:col-span-3">${escapeHtml(err?.message || 'Gagal memuat warga')}</div>`;
    }
  }

  function renderCitizens() {
    const el = document.getElementById('staff-citizens-list');
    const countEl = document.getElementById('staff-citizens-count');
    if (!el) return;
    const q = (document.getElementById('staff-citizens-search')?.value || '').trim().toLowerCase();
    const filtered = citizensList.filter((c) => {
      if (!q) return true;
      const hay = `${c.discord_id} ${c.username} ${c.global_name} ${c.ucp_name} ${c.ic_name} ${c.faction_name}`.toLowerCase();
      return hay.includes(q);
    });
    if (countEl) countEl.textContent = `${filtered.length} Warga`;
    if (filtered.length === 0) {
      el.innerHTML = '<div class="staff-card rounded-2xl p-6 text-center text-xs text-zinc-400 md:col-span-2 xl:col-span-3">Tidak ada warga yang cocok dengan pencarian.</div>';
      return;
    }
    el.innerHTML = filtered.slice(0, 90).map((c) => {
      const roleTone = c.role === 'owner'
        ? 'bg-violet-500/15 text-violet-300 border-violet-400/35'
        : c.role === 'admin'
          ? 'bg-purple-500/15 text-purple-300 border-purple-400/35'
          : c.role === 'staff'
            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
            : 'bg-zinc-800 text-zinc-300 border-white/10';
      return `
        <div class="staff-card rounded-2xl p-4 space-y-2.5">
          <div class="flex items-center gap-3">
            <img src="${escapeHtml(safeMediaUrl(c.avatar_url))}" onerror="this.onerror=null;this.src='./assets/logo-fallback.svg';" alt="${escapeHtml(c.username)}" class="w-11 h-11 rounded-full object-cover border border-white/15 shrink-0" />
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs sm:text-sm font-bold text-white truncate">${escapeHtml(c.global_name || c.username)}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${roleTone}">${escapeHtml(c.role || 'user')}</span>
              </div>
              <div class="text-[11px] text-zinc-400 truncate">@${escapeHtml(c.username || '-')} • ${escapeHtml(c.platform || 'PC')}</div>
            </div>
          </div>
          <div class="rounded-xl bg-black/35 border border-white/10 p-2.5 text-[11px] font-mono space-y-1">
            <div class="flex justify-between gap-2"><span class="text-zinc-500">UCP:</span><span class="text-emerald-300 font-bold truncate">${escapeHtml(c.ucp_name || 'Belum diisi')}</span></div>
            <div class="flex justify-between gap-2"><span class="text-zinc-500">IC:</span><span class="text-white truncate">${escapeHtml(c.ic_name || 'Belum diisi')}</span></div>
            <div class="flex justify-between gap-2"><span class="text-zinc-500">Fraksi:</span><span class="text-indigo-300 truncate">${escapeHtml(c.faction_name || 'Warga Sipil')}</span></div>
            <div class="flex justify-between gap-2"><span class="text-zinc-500">Discord ID:</span><span class="text-zinc-300 truncate">${escapeHtml(c.discord_id)}</span></div>
          </div>
        </div>`;
    }).join('');
  }

  document.getElementById('staff-citizens-refresh')?.addEventListener('click', loadCitizens);
  document.getElementById('staff-citizens-search')?.addEventListener('input', renderCitizens);

  // =========================================================================
  // KALENDER EVENT & JADWAL KOTA (STAFF PANEL)
  // =========================================================================
  let staffEventsList = [];

  function staffToWibInput(isoStr) {
    const ms = Date.parse(String(isoStr || ''));
    if (!Number.isFinite(ms)) return '';
    return new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 16);
  }

  function staffFmtWib(isoStr) {
    const ms = Date.parse(String(isoStr || ''));
    if (!Number.isFinite(ms)) return '-';
    try {
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ms)) + ' WIB';
    } catch {
      return String(isoStr);
    }
  }

  async function loadStaffEvents() {
    const { ok, data } = await apiFetch(`/api/events?t=${Date.now()}`, { cache: 'no-store' });
    if (ok && Array.isArray(data?.events)) {
      staffEventsList = data.events;
      renderStaffEvents();
    }
  }

  function renderStaffEvents() {
    const el = document.getElementById('staff-events-list');
    const badge = document.getElementById('staff-events-count-badge');
    if (badge) badge.textContent = String(staffEventsList.length);
    if (!el) return;

    if (staffEventsList.length === 0) {
      el.innerHTML = '<div class="p-6 text-center text-xs text-zinc-500">Belum ada jadwal event kota.</div>';
      return;
    }

    const nowMs = Date.now();
    el.innerHTML = staffEventsList.map((ev) => {
      const startMs = Date.parse(ev.start_at || '');
      const endMs = ev.end_at ? Date.parse(ev.end_at) : startMs + 7200000;
      const stCls = nowMs >= startMs && nowMs <= endMs
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
        : nowMs > endMs
          ? 'bg-zinc-800 text-zinc-400 border-white/10'
          : 'bg-violet-500/15 text-violet-300 border-violet-400/35';
      const stTxt = nowMs >= startMs && nowMs <= endMs ? 'Berlangsung' : (nowMs > endMs ? 'Selesai' : 'Akan Datang');
      const thumbUrl = safeMediaUrl(ev.image_url, '');
      return `
        <div class="p-3.5 rounded-xl bg-black/35 border ${ev.is_featured ? 'border-violet-400/40' : 'border-white/10'} space-y-1.5">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="flex items-start gap-2.5 min-w-0 flex-1">
              ${thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" onerror="this.onerror=null;this.style.display='none';" alt="${escapeHtml(ev.title)}" loading="lazy" decoding="async" class="w-16 h-12 rounded-lg object-cover border border-white/10 bg-[#09090d] shrink-0" />` : ''}
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5 mb-1 text-[10px] font-bold">
                  ${ev.is_featured ? '<span class="px-2 py-0.5 rounded bg-violet-500/20 text-zinc-200">⭐ UTAMA</span>' : ''}
                  <span class="px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-400/30 text-indigo-200">${escapeHtml(ev.category)}</span>
                  <span class="px-2 py-0.5 rounded-full border ${stCls}">${stTxt}</span>
                </div>
                <div class="text-xs sm:text-sm font-bold text-white">${escapeHtml(ev.title)}</div>
                <div class="text-[11px] font-mono text-indigo-300">🗓️ ${escapeHtml(staffFmtWib(ev.start_at))} • 📍 ${escapeHtml(ev.location_ic || '-')}</div>
                ${ev.reward ? `<div class="text-[11px] text-violet-300">🏆 ${escapeHtml(ev.reward)}</div>` : ''}
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-sev-edit="${ev.id}" class="s-ev-edit-btn px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-zinc-200 cursor-pointer">Edit</button>
              <button type="button" data-sev-del="${ev.id}" class="s-ev-del-btn px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/25 text-[11px] font-semibold text-rose-300 cursor-pointer">Hapus</button>
            </div>
          </div>
          ${ev.description ? `<p class="text-[11px] text-zinc-400 leading-relaxed">${escapeHtml(ev.description)}</p>` : ''}
        </div>`;
    }).join('');

    el.querySelectorAll('.s-ev-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-sev-edit'));
        const ev = staffEventsList.find((x) => Number(x.id) === id);
        if (!ev) return;
        if (document.getElementById('staff-event-id')) document.getElementById('staff-event-id').value = String(ev.id);
        if (document.getElementById('staff-event-title')) document.getElementById('staff-event-title').value = ev.title || '';
        if (document.getElementById('staff-event-category')) document.getElementById('staff-event-category').value = ev.category || 'Event Komunitas';
        if (document.getElementById('staff-event-location')) document.getElementById('staff-event-location').value = ev.location_ic || '';
        if (document.getElementById('staff-event-start')) document.getElementById('staff-event-start').value = staffToWibInput(ev.start_at);
        if (document.getElementById('staff-event-end')) document.getElementById('staff-event-end').value = staffToWibInput(ev.end_at);
        if (document.getElementById('staff-event-reward')) document.getElementById('staff-event-reward').value = ev.reward || '';
        if (document.getElementById('staff-event-desc')) document.getElementById('staff-event-desc').value = ev.description || '';
        if (document.getElementById('staff-event-image')) document.getElementById('staff-event-image').value = ev.image_url || '';
        staffEventMediaControl?.sync();
        if (document.getElementById('staff-event-featured')) document.getElementById('staff-event-featured').checked = Boolean(ev.is_featured);
        if (document.getElementById('staff-event-form-title')) document.getElementById('staff-event-form-title').textContent = `Edit Event #${ev.id}`;
        document.getElementById('staff-event-cancel-btn')?.classList.remove('hidden');
      });
    });

    el.querySelectorAll('.s-ev-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-sev-del'));
        if (!id || !confirm('Hapus jadwal event ini?')) return;
        btn.disabled = true;
        try {
          const { res, data } = await apiFetch(`/api/events?id=${id}`, { method: 'DELETE' });
          if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal menghapus event.');
          if (Array.isArray(data.events)) staffEventsList = data.events;
          renderStaffEvents();
          broadcastStaffSync();
          showToast('Jadwal event dihapus.');
        } catch (err) {
          showToast(err?.message || 'Gagal menghapus event.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  document.getElementById('staff-events-refresh')?.addEventListener('click', loadStaffEvents);
  document.getElementById('staff-event-cancel-btn')?.addEventListener('click', () => {
    document.getElementById('staff-event-form')?.reset();
    if (document.getElementById('staff-event-id')) document.getElementById('staff-event-id').value = '';
    if (document.getElementById('staff-event-form-title')) document.getElementById('staff-event-form-title').textContent = '+ Tambah Jadwal Event';
    document.getElementById('staff-event-cancel-btn')?.classList.add('hidden');
    staffEventMediaControl?.sync();
  });

  document.getElementById('staff-event-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = Number(document.getElementById('staff-event-id')?.value || 0);
    const submitBtn = document.getElementById('staff-event-submit-btn');
    const payload = {
      ...(editId > 0 ? { id: editId } : {}),
      title: document.getElementById('staff-event-title')?.value?.trim() || '',
      category: document.getElementById('staff-event-category')?.value || 'Event Komunitas',
      location_ic: document.getElementById('staff-event-location')?.value?.trim() || '',
      start_at: document.getElementById('staff-event-start')?.value || '',
      end_at: document.getElementById('staff-event-end')?.value || '',
      reward: document.getElementById('staff-event-reward')?.value?.trim() || '',
      description: document.getElementById('staff-event-desc')?.value?.trim() || '',
      image_url: document.getElementById('staff-event-image')?.value?.trim() || '',
      imageUrl: document.getElementById('staff-event-image')?.value?.trim() || '',
      is_featured: Boolean(document.getElementById('staff-event-featured')?.checked),
    };
    if (submitBtn) submitBtn.disabled = true;
    try {
      const { res, data } = await apiFetch('/api/events', {
        method: editId > 0 ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal menyimpan jadwal.');
      if (Array.isArray(data.events)) staffEventsList = data.events;
      document.getElementById('staff-event-form')?.reset();
      if (document.getElementById('staff-event-id')) document.getElementById('staff-event-id').value = '';
      if (document.getElementById('staff-event-form-title')) document.getElementById('staff-event-form-title').textContent = '+ Tambah Jadwal Event';
      document.getElementById('staff-event-cancel-btn')?.classList.add('hidden');
      staffEventMediaControl?.sync();
      renderStaffEvents();
      broadcastStaffSync();
      showToast(data.message || 'Jadwal event tersimpan.');
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan jadwal.', 'error');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  async function init() {
    handleQueryNotice();
    const ok = await verifySession();
    if (!ok) return;

    if (Shared.mountImageUploader) {
      replyUploader = Shared.mountImageUploader(document.getElementById('staff-bug-reply-uploader'), {
        inputEl: '#staff-bug-reply-attachment',
        pasteTarget: '#staff-bug-reply-form',
        allowPaste: true,
        compact: true,
        label: 'Lampirkan Screenshot',
        hint: 'Opsional: Drag & drop, pilih foto, atau Ctrl+V di kotak balasan',
      });
    }

    staffUpdateMediaControl = bindStaffMediaPreview({
      inputId: 'staff-update-image',
      wrapId: 'staff-update-image-preview-wrap',
      imgId: 'staff-update-image-preview',
      uploaderId: 'staff-update-image-uploader',
      pasteTarget: '#staff-update-form',
      label: 'Upload Foto Update',
      hint: 'Opsional: Drag & drop atau Ctrl+V screenshot update',
    });

    staffEventMediaControl = bindStaffMediaPreview({
      inputId: 'staff-event-image',
      wrapId: 'staff-event-image-preview-wrap',
      imgId: 'staff-event-image-preview',
      uploaderId: 'staff-event-image-uploader',
      pasteTarget: '#staff-event-form',
      label: 'Upload Poster Event',
      hint: 'Opsional: Drag & drop atau Ctrl+V poster jadwal event',
    });

    await Promise.allSettled([
      loadServerStatus(),
      loadBugReports(),
      loadFactions(),
      loadUpdatesAndFaq(),
      loadStaffEvents(),
      loadCitizens(),
    ]);

    Shared.registerServiceWorker?.();
    setInterval(() => {
      if (!document.hidden) loadServerStatus().catch(() => {});
    }, 25000);
  }

  init();
})();
