/**
 * LogHorizon City — Admin CMS Dashboard Logic
 */

(() => {
  'use strict';

  const USER_SESSION_KEY = 'lh_user_session';
  const CATEGORIES = ['Super Car', 'SUV & Offroad', 'Kendaraan Darat', 'Air Vehicle', 'Boats'];
  const STAFF_COLORS = ['purple', 'indigo', 'fuchsia', 'amber', 'emerald', 'sky', 'rose'];
  const STAFF_DIVISIONS = ['Founder', 'Developer', 'Admin', 'Staff & Helper', 'Official Streamer'];
  const {
    OFFICIAL_STAFF_ROLES,
    escapeHtml,
    safeMediaUrl,
    formatRupiah,
    getJakartaMonthKey,
    formatMonthLabelId,
    calculateSpenderTier,
    resolveCanonicalStaffRole,
  } = window.LHShared;

  function normalizeStaffList(list) {
    return (Array.isArray(list) ? list : []).filter(Boolean).map((item) => {
      const canonical = resolveCanonicalStaffRole(item.role, item.division);
      const seenExtra = new Set([canonical.role.toLowerCase()]);
      const extraRoles = [];
      if (Array.isArray(item.extraRoles)) {
        item.extraRoles.forEach((er) => {
          if (!er || (!er.role && !er.key)) return;
          const c = resolveCanonicalStaffRole(er.role || er.key, er.division);
          const k = c.role.toLowerCase();
          if (seenExtra.has(k)) return;
          seenExtra.add(k);
          extraRoles.push({ key: c.role, division: c.division, role: c.role });
        });
      }
      const streamUrl = String(item.streamUrl || '').trim();
      return {
        ...item,
        division: canonical.division,
        role: canonical.role,
        ...(extraRoles.length ? { extraRoles } : {}),
        ...(streamUrl ? { streamUrl } : {}),
      };
    });
  }

  let cmsData = {
    server: { name: 'LogHorizon City', ip: '95.135.92.147', port: 5032, discordUrl: 'https://discord.gg/GHypKuzwf' },
    announcement: { active: true, text: '', link: '#cara-main' },
    downloads: { pcClientUrl: '', androidLauncherUrl: '', voicePluginUrl: '' },
    gallery: [],
    vehicles: [],
    rules: { cityRules: [], criminalRules: [], rpGlossary: [] },
    faq: [],
    staff: [],
    factions: [],
    badsideImport: { status: 'Open Import', title: 'Open Import Family & Badside', description: '', tracks: ['Gangster', 'Motorcycle Club (MC)', 'Cartel', 'Mafia'] },
    discordUsers: [],
  };

  let vehicleSearchQuery = '';
  let vehicleCategoryFilter = 'ALL';
  let pendingAiUpdate = null;
  let isUnsavedDirty = false;
  const cmsSyncChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lhcity_cms_sync') : null;

  let toastTimer = null;
  function showToast(msg, type = 'success') {
    const toast = document.getElementById('toast');
    const toastMsg = document.getElementById('toast-message');
    if (!toast || !toastMsg) return;
    toastMsg.textContent = msg;
    const dot = toast.querySelector('span.rounded-full');
    if (type === 'error') {
      toast.classList.remove('border-purple-500/40');
      toast.classList.add('border-rose-500/70', 'bg-rose-950/90');
      if (dot) {
        dot.classList.remove('bg-emerald-400');
        dot.classList.add('bg-rose-400');
      }
    } else {
      toast.classList.remove('border-rose-500/70', 'bg-rose-950/90');
      toast.classList.add('border-purple-500/40');
      if (dot) {
        dot.classList.remove('bg-rose-400');
        dot.classList.add('bg-emerald-400');
      }
    }
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), type === 'error' ? 4800 : 3200);
  }

  function showBanner(type, msg) {
    const banner = document.getElementById('cms-status-banner');
    if (!banner) return;
    banner.textContent = msg;
    banner.className =
      type === 'success'
        ? 'mb-6 p-4 rounded-xl text-sm font-medium border bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
        : 'mb-6 p-4 rounded-xl text-sm font-medium border bg-rose-500/15 border-rose-500/40 text-rose-300';
    banner.classList.remove('hidden');
  }

  function setDirty(isDirty) {
    isUnsavedDirty = Boolean(isDirty);
    const badge = document.getElementById('save-status-badge');
    const dot = document.getElementById('save-status-dot');
    const text = document.getElementById('save-status-text');
    if (typeof updateDashboardMetrics === 'function') updateDashboardMetrics();
    if (!badge || !dot || !text) return;

    if (isDirty) {
      badge.className =
        'inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-semibold text-amber-300';
      dot.className = 'w-2 h-2 rounded-full bg-amber-400 animate-pulse';
      text.textContent = 'Belum disimpan (Unsaved)';
    } else {
      badge.className =
        'inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-300';
      dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
      text.textContent = 'Tersimpan & Live';
    }
    const bottomBar = document.getElementById('bottom-sticky-save-bar');
    if (bottomBar) {
      bottomBar.classList.toggle('hidden', !isDirty);
    }
  }

  window.addEventListener('beforeunload', (e) => {
    if (isUnsavedDirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // =========================================================================
  // AUTHENTICATION & SESSION
  // =========================================================================
  const dashboardView = document.getElementById('dashboard-view');
  let serverSession = null;

  function getSession() {
    return serverSession;
  }

  function clearSession() {
    serverSession = null;
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch (error) {
      console.error('[LHC Admin] Failed to clear the server session:', error);
    }
    clearSession();
    localStorage.removeItem(USER_SESSION_KEY);
    window.location.reload();
  }

  async function enterDashboard() {
    try {
      const response = await fetch('/api/auth/me', {
        credentials: 'include',
        cache: 'no-store',
      });
      const session = response.ok ? await response.json() : null;
      if (session?.authenticated && session.isAdmin && session.user?.id) {
        serverSession = {
          username: session.user.displayName || session.user.username || 'Admin',
          discordId: session.user.id,
          isFounder: Boolean(session.isFounder),
          isStaff: Boolean(session.isStaff),
          canAccessFinance: Boolean(session.canAccessFinance),
          isFinanceApprover: Boolean(session.isFinanceApprover),
          isFinanceSubmitter: Boolean(session.isFinanceSubmitter),
          financeRoleLabel: session.financeRoleLabel || '',
          authType: 'discord',
          avatar: session.user.avatarUrl || './assets/logo-fallback.svg',
        };
      } else {
        serverSession = null;
        window.location.replace('/?unauthorized=1');
        return;
      }
    } catch (error) {
      console.error('[LHC Admin] Failed to verify the server session:', error);
      serverSession = null;
      window.location.replace('/?unauthorized=1');
      return;
    }

    const session = getSession();
    if (!session) {
      window.location.replace('/?unauthorized=1');
      return;
    }

    const adminName = session.username || 'Admin';
    const adminAvatar = safeMediaUrl(session.avatar);

    const nameDesktop = document.getElementById('logged-admin-name');
    const nameMobile = document.getElementById('logged-admin-name-mobile');
    const avatarDesktop = document.getElementById('logged-admin-avatar');
    const avatarMobile = document.getElementById('logged-admin-avatar-mobile');

    if (nameDesktop) nameDesktop.textContent = adminName;
    if (nameMobile) nameMobile.textContent = adminName;
    if (avatarDesktop) avatarDesktop.src = adminAvatar;
    if (avatarMobile) avatarMobile.src = adminAvatar;
    const roleLabel = document.getElementById('logged-admin-role-label');
    if (roleLabel) {
      roleLabel.textContent = session.isFounder ? 'Owner / Founder' : session.isStaff ? 'Staff' : 'Administrator';
    }

    const navBtnFinance = document.getElementById('nav-btn-finance');
    const navPillFinance = document.getElementById('nav-pill-finance');
    if (navBtnFinance) navBtnFinance.classList.toggle('hidden', !session.canAccessFinance);
    if (navPillFinance) navPillFinance.classList.toggle('hidden', !session.canAccessFinance);

    dashboardView.style.display = '';
    dashboardView.classList.remove('hidden');
    await loadCmsData();
    if (session.canAccessFinance) {
      loadFinanceData().catch(() => {});
    }
  }

  document.getElementById('logout-btn')?.addEventListener('click', handleLogout);
  document.getElementById('logout-btn-mobile')?.addEventListener('click', handleLogout);

  // =========================================================================
  // TABS (SYNCHRONIZED DESKTOP SIDEBAR + MOBILE PILLS)
  // =========================================================================
  function switchTab(target) {
    document.querySelectorAll('.cms-tab-btn').forEach((b) => {
      const isMatch = b.getAttribute('data-cms-tab') === target;
      b.classList.toggle('active', isMatch);
      if (isMatch) {
        b.classList.remove('text-gray-300');
      } else {
        b.classList.add('text-gray-300');
      }
    });

    document.querySelectorAll('.cms-tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `cms-tab-${target}`);
    });
  }

  document.querySelectorAll('.cms-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-cms-tab');
      if (target) {
        switchTab(target);
        if (target === 'top-spenders') {
          populateSpenderVehicleCalculator();
          fetch(`/api/site-data?admin=1&t=${Date.now()}`, { credentials: 'include', cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (!d) return;
              if (Array.isArray(d.registeredUsers)) cmsData.registeredUsers = d.registeredUsers;
              if (Array.isArray(d.donationOrders)) cmsData.donationOrders = d.donationOrders;
              if (Array.isArray(d.donationHistory)) cmsData.donationHistory = d.donationHistory;
              if (Array.isArray(d.topSpenders)) cmsData.topSpenders = d.topSpenders;
              renderDonationOrders();
              renderTopSpendersEditor();
              renderRegisteredUsersDirectory();
            })
            .catch(() => {});
        } else if (target === 'finance') {
          loadFinanceData();
        }
      }
    });
  });

  // =========================================================================
  // LOAD & RENDER CMS FORMS
  // =========================================================================
  function setD1Status(isConnected) {
    const badge = document.getElementById('d1-status-badge');
    const dot = document.getElementById('d1-status-dot');
    const text = document.getElementById('d1-status-text');
    const sysMetric = document.getElementById('metric-system');
    if (sysMetric) {
      sysMetric.textContent = isConnected ? 'D1 Online' : 'Fallback Mode';
      sysMetric.className = isConnected
        ? 'font-display text-lg font-extrabold text-emerald-300 mt-1 truncate'
        : 'font-display text-lg font-extrabold text-amber-300 mt-1 truncate';
    }
    if (!badge || !dot || !text) return;

    if (isConnected) {
      badge.className =
        'inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-300';
      dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
      text.textContent = 'Database D1: Terhubung';
    } else {
      badge.className =
        'inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-500/15 border border-rose-500/45 text-xs font-semibold text-rose-300';
      dot.className = 'w-2 h-2 rounded-full bg-rose-400 animate-pulse';
      text.textContent = 'Database D1: Belum di-bind';
    }
  }

  function updateDashboardMetrics() {
    const vehicles = Array.isArray(cmsData.vehicles) ? cmsData.vehicles : [];
    const totalSold = vehicles.reduce((acc, v) => acc + Math.max(0, Number(v?.sold) || 0), 0);
    const spenders = Array.isArray(cmsData.topSpenders) ? cmsData.topSpenders : [];
    const staff = Array.isArray(cmsData.staff) ? cmsData.staff : [];
    const streamerCount = staff.filter(
      (s) => s?.role === 'Official Streamer' || s?.division === 'Official Streamer' ||
        (Array.isArray(s?.extraRoles) && s.extraRoles.some((er) => er?.role === 'Official Streamer'))
    ).length;

    const factions = Array.isArray(cmsData.factions) ? cmsData.factions : [];
    const mv = document.getElementById('metric-vehicles');
    const ms = document.getElementById('metric-slots');
    const msp = document.getElementById('metric-spenders');
    const mst = document.getElementById('metric-staff');
    const mstr = document.getElementById('metric-streamers');
    if (mv) mv.textContent = String(vehicles.length);
    if (ms) ms.textContent = `${totalSold} slot terjual`;
    if (msp) msp.textContent = String(spenders.length);
    if (mst) mst.textContent = String(staff.length);
    if (mstr) mstr.textContent = `${streamerCount} Official Streamer`;

    const nc = document.getElementById('nav-count-catalog');
    const nsp = document.getElementById('nav-count-spenders');
    const nf = document.getElementById('nav-count-factions');
    const nst = document.getElementById('nav-count-staff');
    if (nc) nc.textContent = String(vehicles.length);
    if (nsp) nsp.textContent = String(spenders.length);
    if (nf) nf.textContent = String(factions.length);
    if (nst) nst.textContent = String(staff.length);
  }

  async function loadCmsData() {
    try {
      let res = null;
      try {
        const apiRes = await fetch(`/api/site-data?t=${Date.now()}`, {
          cache: 'no-store',
          credentials: 'include',
        });
        if (apiRes.ok) res = apiRes;
      } catch {
        // fallback ke file statis hanya untuk deteksi
      }

      if (!res) {
        res = await fetch(`./data/site-data.json?t=${Date.now()}`, { cache: 'no-store' });
      }

      if (!res.ok) throw new Error('Gagal memuat data CMS (/api/site-data).');
      cmsData = await res.json();
      const isD1 = cmsData && cmsData._source === 'd1';
      setD1Status(isD1);
      if (!isD1) {
        showBanner('error', 'Perhatian: Database Cloudflare D1 (binding "DB") belum terdeteksi. Perubahan tidak akan tersimpan permanen sampai binding DB aktif di Cloudflare Pages.');
      }
      renderAllTabs();
      setDirty(false);
      loadAiMemory();
    } catch (err) {
      setD1Status(false);
      showBanner('error', err.message);
    }
  }

  function renderAllTabs() {
    document.getElementById('srv-name').value = cmsData.server?.name || '';
    document.getElementById('srv-ip').value = cmsData.server?.ip || '';
    document.getElementById('srv-port').value = cmsData.server?.port || 5032;
    document.getElementById('srv-discord').value = cmsData.server?.discordUrl || '';
    document.getElementById('srv-video-active').checked = Boolean(cmsData.server?.heroVideoActive);
    document.getElementById('srv-video-url').value = cmsData.server?.heroVideoUrl || '';
    updateAdminVideoPreview(cmsData.server?.heroVideoUrl || '');
    document.getElementById('ann-active').checked = cmsData.announcement?.active !== false;
    document.getElementById('ann-text').value = cmsData.announcement?.text || '';
    document.getElementById('ann-link').value = cmsData.announcement?.link || '#cara-main';
    if (document.getElementById('popup-ann-active')) {
      document.getElementById('popup-ann-active').checked = Boolean(cmsData.popupAnnouncement?.active);
      document.getElementById('popup-ann-badge').value = cmsData.popupAnnouncement?.badge || 'PENGUMUMAN PENTING';
      document.getElementById('popup-ann-title').value = cmsData.popupAnnouncement?.title || '';
      document.getElementById('popup-ann-message').value = cmsData.popupAnnouncement?.message || '';
      document.getElementById('popup-ann-cta-text').value = cmsData.popupAnnouncement?.ctaText || '';
      document.getElementById('popup-ann-cta-url').value = cmsData.popupAnnouncement?.ctaUrl || '';
    }
    document.getElementById('dl-pc-url').value = cmsData.downloads?.pcClientUrl || '';
    document.getElementById('dl-android-url').value = cmsData.downloads?.androidLauncherUrl || '';
    document.getElementById('dl-voice-url').value = cmsData.downloads?.voicePluginUrl || '';

    renderVehiclesEditor();
    renderRulesEditor('cityRules', true);
    renderRulesEditor('criminalRules', true);
    renderRulesEditor('rpGlossary', false);
    renderFaqEditor();
    renderStaffEditor();
    renderGalleryEditor();
    renderFactionsEditor();
    renderDiscordUsersEditor();
    renderRegisteredUsersDirectory();
    renderTopSpendersEditor();
    renderDonationOrders();
    populateSpenderVehicleCalculator();
    updateDashboardMetrics();
  }

  // Mark dirty on static server/announcement/downloads/badside inputs
  [
    'srv-name',
    'srv-ip',
    'srv-port',
    'srv-discord',
    'srv-video-active',
    'srv-video-url',
    'ann-active',
    'ann-text',
    'ann-link',
    'popup-ann-active',
    'popup-ann-badge',
    'popup-ann-title',
    'popup-ann-message',
    'popup-ann-cta-text',
    'popup-ann-cta-url',
    'dl-pc-url',
    'dl-android-url',
    'dl-voice-url',
    'badside-status',
    'badside-title',
    'badside-desc',
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => setDirty(true));
    el.addEventListener('change', () => setDirty(true));
  });

  // =========================================================================
  // TAB 3: VEHICLES EDITOR (SEARCH + FILTER + QUICK -/+ SLOT)
  // =========================================================================
  function getSlotBadgeHtml(sold, maxSlot, isUnlimited = false) {
    if (isUnlimited || maxSlot === null || maxSlot === undefined || maxSlot === '' || Number(maxSlot) <= 0) {
      return '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">UNLIMITED SLOT</span>';
    }
    const max = Number(maxSlot) || 1;
    const s = Number(sold) || 0;
    return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-200 border border-purple-500/35">${s}/${max} SLOT</span>`;
  }

  function formatVehicleSlot(vehicle) {
    const maxSlot = Number(vehicle.maxSlot);
    if (vehicle.isUnlimited || vehicle.maxSlot === null || vehicle.maxSlot === undefined || maxSlot <= 0) {
      return 'Unlimited Slot';
    }
    return `${Number(vehicle.sold) || 0}/${maxSlot} Slot`;
  }

  function getOfficialVehiclePrice(category, maxSlot, isUnlimited = false) {
    if (isUnlimited || maxSlot === null || maxSlot === undefined || maxSlot === '' || Number(maxSlot) <= 0) return 30000;
    const prices = {
      'Super Car': { 1: 150000, 2: 125000, 3: 100000 },
      'Air Vehicle': { 1: 150000, 2: 125000, 3: 100000 },
      Boats: { 2: 115000, 3: 85000 },
      'SUV & Offroad': { 2: 105000, 3: 85000, 4: 60000 },
      'Kendaraan Darat': { 2: 105000, 3: 80000, 4: 70000, 5: 55000 },
    };
    return prices[category]?.[Number(maxSlot)] ?? null;
  }

  function syncOfficialVehiclePrice(item, idx, container) {
    const officialPrice = getOfficialVehiclePrice(item.category, item.maxSlot, item.isUnlimited);
    if (officialPrice === null) return;
    item.price = officialPrice;
    const priceInput = container.querySelector(`.v-input[data-v-idx="${idx}"][data-v-field="price"]`);
    const fmtEl = container.querySelector(`[data-v-price-fmt="${idx}"]`);
    if (priceInput) priceInput.value = officialPrice;
    if (fmtEl) fmtEl.textContent = formatRupiah(officialPrice);
  }

  function renderVehiclesEditor() {
    const container = document.getElementById('admin-vehicles-list');
    const countEl = document.getElementById('admin-vehicle-count');
    if (!container) return;

    const allVehicles = cmsData.vehicles || [];
    const q = vehicleSearchQuery.trim().toLowerCase();

    const filtered = allVehicles
      .map((v, idx) => ({ v, idx }))
      .filter(({ v }) => {
        const matchCat = vehicleCategoryFilter === 'ALL' || v.category === vehicleCategoryFilter;
        const matchSearch =
          !q ||
          (v.name || '').toLowerCase().includes(q) ||
          (v.category || '').toLowerCase().includes(q);
        return matchCat && matchSearch;
      });

    if (countEl) {
      countEl.textContent = `${filtered.length} / ${allVehicles.length} unit`;
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="col-span-full cms-card rounded-2xl p-8 text-center text-sm text-gray-400">
          Tidak ada kendaraan yang cocok dengan pencarian atau filter kategori.
        </div>`;
      return;
    }

    container.innerHTML = filtered
      .map(({ v, idx }) => {
        const sold = Number(v.sold) || 0;
        const maxSlotVal = v.isUnlimited || v.maxSlot === null || v.maxSlot === undefined || Number(v.maxSlot) <= 0 ? -1 : v.maxSlot;
        return `
      <div class="cms-card rounded-2xl p-4 flex flex-col gap-3.5 hover:border-purple-500/40 transition-colors">
        <!-- Card Top: Thumbnail + Title + Badge -->
        <div class="flex items-start gap-3">
          <img
            src="${escapeHtml(safeMediaUrl(v.image))}"
            onerror="this.onerror=null;this.src='./assets/logo-fallback.svg';"
            alt="${escapeHtml(v.name)}"
            class="w-16 h-12 rounded-xl object-cover border border-white/10 bg-black/40 shrink-0"
          />
          <div class="min-w-0 flex-1">
            <div class="flex items-center justify-between gap-2">
              <div class="truncate text-xs font-semibold text-purple-300">${escapeHtml(v.category)}</div>
              <div data-v-badge="${idx}">${getSlotBadgeHtml(sold, maxSlotVal, v.isUnlimited)}</div>
            </div>
            <input
              type="text"
              data-v-idx="${idx}"
              data-v-field="name"
              readonly
              value="${escapeHtml(v.name)}"
              class="v-input mt-1 w-full px-2.5 py-1.5 rounded-lg cms-input text-sm font-bold text-white"
            />
            <div class="mt-1 flex items-center gap-2">
              <span class="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/10 text-[10px] font-mono text-zinc-300">ID: ${escapeHtml(v.modelId)}</span>
            </div>
          </div>
        </div>
        <p class="text-xs leading-relaxed text-gray-400">${escapeHtml(v.description || v.specs || '')}</p>

        <!-- Category & Price -->
        <div class="grid grid-cols-2 gap-2.5">
          <div>
            <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">Kategori</label>
            <select data-v-idx="${idx}" data-v-field="category" disabled class="v-input w-full px-2.5 py-2 rounded-lg cms-input bg-[#0d0d14] text-xs text-white">
              ${CATEGORIES.map((c) => `<option value="${c}" ${v.category === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">Harga (<span data-v-price-fmt="${idx}" class="text-emerald-300">${formatRupiah(v.price)}</span>)</label>
            <input type="number" data-v-idx="${idx}" data-v-field="price" value="${Number(v.price) || 0}" readonly aria-label="Harga resmi berdasarkan kategori dan slot" class="v-input w-full px-2.5 py-2 rounded-lg cms-input text-xs text-white font-mono opacity-75" />
          </div>
        </div>

        <!-- Quick Slot Controls (- / +) & Max Slot -->
        <div class="grid grid-cols-2 gap-2.5 items-end">
          <div>
            <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">Slot Terjual</label>
            <div class="flex items-center rounded-lg overflow-hidden border border-white/15 bg-black/40">
              <button
                type="button"
                data-v-step-idx="${idx}"
                data-v-step="-1"
                aria-label="Kurangi slot terjual"
                class="v-step-btn w-9 h-9 flex items-center justify-center bg-white/[0.04] hover:bg-rose-500/25 text-white font-bold text-base transition-colors cursor-pointer"
              >−</button>
              <input
                type="number"
                min="0"
                data-v-idx="${idx}"
                data-v-field="sold"
                value="${sold}"
                class="v-input w-full text-center bg-transparent py-1.5 text-sm font-mono font-bold text-white focus:outline-none"
              />
              <button
                type="button"
                data-v-step-idx="${idx}"
                data-v-step="1"
                aria-label="Tambah slot terjual"
                class="v-step-btn w-9 h-9 flex items-center justify-center bg-white/[0.04] hover:bg-emerald-500/25 text-white font-bold text-base transition-colors cursor-pointer"
              >+</button>
            </div>
          </div>
          <div>
            <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">Max Slot (-1 = Unlimited)</label>
            <input
              type="number"
              min="-1"
              max="5"
              placeholder="-1"
              data-v-idx="${idx}"
              data-v-field="maxSlot"
              readonly
              value="${maxSlotVal}"
              class="v-input w-full px-2.5 py-2 rounded-lg cms-input text-xs text-white font-mono"
            />
          </div>
        </div>

        <!-- Image URL + Delete -->
        <div class="flex items-end gap-2 pt-1 border-t border-white/5">
          <div class="flex-1 min-w-0">
            <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">URL Gambar</label>
            <input type="url" data-v-idx="${idx}" data-v-field="image" readonly value="${escapeHtml(v.image)}" class="v-input w-full px-2.5 py-1.5 rounded-lg cms-input text-[11px] text-gray-200" />
          </div>
          <span class="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-zinc-400 text-xs font-semibold shrink-0">Katalog resmi</span>
        </div>
      </div>`;
      })
      .join('');

    container.querySelectorAll('.v-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-v-idx'));
        const field = el.getAttribute('data-v-field');
        const item = cmsData.vehicles[idx];
        if (!item) return;

        if (field === 'price') {
          item.price = Number(el.value) || 0;
          const fmtEl = container.querySelector(`[data-v-price-fmt="${idx}"]`);
          if (fmtEl) fmtEl.textContent = formatRupiah(item.price);
        } else if (field === 'sold') {
          const maxAllowed = Number(item.maxSlot) > 0 ? Number(item.maxSlot) : Number.POSITIVE_INFINITY;
          item.sold = Math.min(maxAllowed, Math.max(0, Number(el.value) || 0));
          el.value = item.sold;
          const badgeEl = container.querySelector(`[data-v-badge="${idx}"]`);
          if (badgeEl) badgeEl.innerHTML = getSlotBadgeHtml(item.sold, item.maxSlot, item.isUnlimited);
        } else if (field === 'maxSlot') {
          const value = Number(el.value);
          item.maxSlot = el.value.trim() === '' || value <= 0 ? -1 : Math.min(5, Math.max(1, value));
          item.isUnlimited = item.maxSlot <= 0;
          el.value = item.maxSlot;
          syncOfficialVehiclePrice(item, idx, container);
          const badgeEl = container.querySelector(`[data-v-badge="${idx}"]`);
          if (badgeEl) badgeEl.innerHTML = getSlotBadgeHtml(item.sold, item.maxSlot, item.isUnlimited);
        } else {
          item[field] = el.value;
          if (field === 'category') syncOfficialVehiclePrice(item, idx, container);
          if (field === 'name') {
            item.id = el.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `veh-${idx}`;
          }
        }
        setDirty(true);
      });
    });

    container.querySelectorAll('.v-step-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-v-step-idx'));
        const delta = Number(btn.getAttribute('data-v-step'));
        const item = cmsData.vehicles[idx];
        if (!item) return;

        const maxAllowed = item.maxSlot !== null && item.maxSlot !== undefined && Number(item.maxSlot) > 0 ? Number(item.maxSlot) : 999;
        const nextSold = Math.max(0, Math.min(maxAllowed, (Number(item.sold) || 0) + delta));
        item.sold = nextSold;

        const soldInput = container.querySelector(`.v-input[data-v-idx="${idx}"][data-v-field="sold"]`);
        if (soldInput) soldInput.value = nextSold;

        const badgeEl = container.querySelector(`[data-v-badge="${idx}"]`);
        if (badgeEl) badgeEl.innerHTML = getSlotBadgeHtml(nextSold, item.maxSlot, item.isUnlimited);

        setDirty(true);
      });
    });

  }

  document.getElementById('admin-vehicle-search')?.addEventListener('input', (e) => {
    vehicleSearchQuery = e.target.value || '';
    renderVehiclesEditor();
  });

  document.getElementById('admin-vehicle-category')?.addEventListener('change', (e) => {
    vehicleCategoryFilter = e.target.value || 'ALL';
    renderVehiclesEditor();
  });

  const addVehicleButton = document.getElementById('add-vehicle-btn');
  if (addVehicleButton) {
    addVehicleButton.disabled = true;
    addVehicleButton.textContent = '44 Kendaraan Resmi';
    addVehicleButton.title = 'Katalog resmi dikunci agar tidak ada data duplikat atau nonresmi.';
    addVehicleButton.classList.add('opacity-60', 'cursor-not-allowed');
  }

  // =========================================================================
  // TAB 6: RULES, GALLERY & FAQ
  // =========================================================================
  function renderRulesEditor(group, hasCode) {
    const container = document.getElementById(`admin-${group}-list`);
    if (!container) return;
    const list = cmsData.rules[group] || [];

    container.innerHTML = list
      .map(
        (item, idx) => `
      <div class="p-4 rounded-xl bg-black/35 border border-white/10 grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
        ${
          hasCode
            ? `<div class="md:col-span-2">
                <label class="block text-[11px] text-gray-400 mb-1">Kode</label>
                <input type="text" data-r-group="${group}" data-r-idx="${idx}" data-r-field="code" value="${escapeHtml(item.code || '')}" class="r-input w-full px-3 py-2 rounded-lg cms-input text-sm text-white font-mono" />
              </div>`
            : ''
        }
        <div class="${hasCode ? 'md:col-span-4' : 'md:col-span-5'}">
          <label class="block text-[11px] text-gray-400 mb-1">Judul</label>
          <input type="text" data-r-group="${group}" data-r-idx="${idx}" data-r-field="title" value="${escapeHtml(item.title)}" class="r-input w-full px-3 py-2 rounded-lg cms-input text-sm text-white" />
        </div>
        <div class="${hasCode ? 'md:col-span-5' : 'md:col-span-6'}">
          <label class="block text-[11px] text-gray-400 mb-1">Deskripsi</label>
          <textarea rows="2" data-r-group="${group}" data-r-idx="${idx}" data-r-field="description" class="r-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white">${escapeHtml(item.description)}</textarea>
        </div>
        <div class="md:col-span-1 flex justify-end md:pt-5">
          <button type="button" data-r-group="${group}" data-r-del="${idx}" class="r-del-btn px-3 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/35 border border-rose-500/25 text-rose-300 text-xs font-bold cursor-pointer">Hapus</button>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.r-input').forEach((el) => {
      el.addEventListener('input', () => {
        const grp = el.getAttribute('data-r-group');
        const idx = Number(el.getAttribute('data-r-idx'));
        const field = el.getAttribute('data-r-field');
        if (cmsData.rules[grp]?.[idx]) {
          cmsData.rules[grp][idx][field] = el.value;
          setDirty(true);
        }
      });
    });

    container.querySelectorAll('.r-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const grp = btn.getAttribute('data-r-group');
        const idx = Number(btn.getAttribute('data-r-del'));
        cmsData.rules[grp].splice(idx, 1);
        setDirty(true);
        renderRulesEditor(grp, grp !== 'rpGlossary');
      });
    });
  }

  document.querySelectorAll('.add-rule-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const grp = btn.getAttribute('data-rule-group');
      if (!cmsData.rules[grp]) cmsData.rules[grp] = [];
      const newItem =
        grp === 'rpGlossary'
          ? { title: 'Istilah Baru', description: 'Penjelasan istilah RP...' }
          : { code: 'NEW', title: 'Aturan Baru', description: 'Deskripsi aturan...' };
      cmsData.rules[grp].push(newItem);
      setDirty(true);
      renderRulesEditor(grp, grp !== 'rpGlossary');
    });
  });

  function renderFaqEditor() {
    const container = document.getElementById('admin-faq-list');
    if (!container) return;

    container.innerHTML = (cmsData.faq || [])
      .map(
        (f, idx) => `
      <div class="p-4 rounded-xl bg-black/35 border border-white/10 grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
        <div class="md:col-span-5">
          <label class="block text-[11px] text-gray-400 mb-1">Pertanyaan</label>
          <input type="text" data-f-idx="${idx}" data-f-field="question" value="${escapeHtml(f.question)}" class="f-input w-full px-3 py-2 rounded-lg cms-input text-sm text-white" />
        </div>
        <div class="md:col-span-6">
          <label class="block text-[11px] text-gray-400 mb-1">Jawaban</label>
          <textarea rows="2" data-f-idx="${idx}" data-f-field="answer" class="f-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white">${escapeHtml(f.answer)}</textarea>
        </div>
        <div class="md:col-span-1 flex justify-end md:pt-5">
          <button type="button" data-f-del="${idx}" class="f-del-btn px-3 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/35 border border-rose-500/25 text-rose-300 text-xs font-bold cursor-pointer">Hapus</button>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.f-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-f-idx'));
        const field = el.getAttribute('data-f-field');
        if (cmsData.faq[idx]) {
          cmsData.faq[idx][field] = el.value;
          setDirty(true);
        }
      });
    });

    container.querySelectorAll('.f-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        cmsData.faq.splice(Number(btn.getAttribute('data-f-del')), 1);
        setDirty(true);
        renderFaqEditor();
      });
    });
  }

  document.getElementById('add-faq-btn')?.addEventListener('click', () => {
    cmsData.faq.push({ question: 'Pertanyaan Baru?', answer: 'Jawaban lengkap di sini...' });
    setDirty(true);
    renderFaqEditor();
  });

  function renderGalleryEditor() {
    const container = document.getElementById('admin-gallery-list');
    if (!container) return;
    const list = Array.isArray(cmsData.gallery) ? cmsData.gallery : [];

    container.innerHTML = list
      .map(
        (g, idx) => `
      <div class="p-4 rounded-xl bg-black/35 border border-white/10 space-y-3">
        <div class="flex items-start gap-3">
          <img
            src="${escapeHtml(safeMediaUrl(g.image))}"
            onerror="this.onerror=null;this.src='./assets/logo-fallback.svg';"
            alt="${escapeHtml(g.title)}"
            class="w-16 h-12 rounded-lg object-cover border border-white/10 shrink-0"
          />
          <div class="flex-1 min-w-0">
            <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">Judul Lokasi</label>
            <input type="text" data-g-idx="${idx}" data-g-field="title" value="${escapeHtml(g.title)}" class="g-input w-full px-3 py-1.5 rounded-lg cms-input text-sm text-white" />
          </div>
          <button type="button" data-g-del="${idx}" class="g-del-btn px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/35 border border-rose-500/25 text-rose-300 text-xs font-bold cursor-pointer shrink-0">Hapus</button>
        </div>
        <div>
          <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">Deskripsi Singkat</label>
          <input type="text" data-g-idx="${idx}" data-g-field="caption" value="${escapeHtml(g.caption)}" class="g-input w-full px-3 py-1.5 rounded-lg cms-input text-xs text-white" />
        </div>
        <div>
          <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">URL Foto</label>
          <input type="url" data-g-idx="${idx}" data-g-field="image" value="${escapeHtml(g.image)}" class="g-input w-full px-3 py-1.5 rounded-lg cms-input text-xs text-white" />
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.g-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-g-idx'));
        const field = el.getAttribute('data-g-field');
        if (cmsData.gallery[idx]) {
          cmsData.gallery[idx][field] = el.value;
          setDirty(true);
        }
      });
    });

    container.querySelectorAll('.g-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        cmsData.gallery.splice(Number(btn.getAttribute('data-g-del')), 1);
        setDirty(true);
        renderGalleryEditor();
      });
    });
  }

  document.getElementById('add-gallery-btn')?.addEventListener('click', () => {
    if (!Array.isArray(cmsData.gallery)) cmsData.gallery = [];
    cmsData.gallery.push({
      title: 'Lokasi Baru',
      caption: 'Deskripsi singkat suasana kota...',
      image: './assets/gallery-los-santos.jpg',
    });
    setDirty(true);
    renderGalleryEditor();
  });

  // =========================================================================
  // TAB 4: KARIR FACTION & IMPORT BADSIDE
  // =========================================================================
  function renderFactionsEditor() {
    const b = cmsData.badsideImport || {};
    document.getElementById('badside-status').value = b.status || 'Open Import';
    document.getElementById('badside-title').value = b.title || 'Open Import Family & Badside';
    document.getElementById('badside-desc').value = b.description || '';

    const container = document.getElementById('admin-factions-list');
    if (!container) return;
    const list = Array.isArray(cmsData.factions) ? cmsData.factions : [];

    container.innerHTML = list
      .map((f, idx) => {
        const isOpen = f.status === 'Open Recruitment';
        return `
      <div class="p-4 rounded-xl bg-black/35 border border-white/10 space-y-3">
        <div class="flex items-start justify-between gap-3">
          <div class="flex-1 min-w-0">
            <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">Nama Instansi</label>
            <input type="text" data-fac-idx="${idx}" data-fac-field="name" value="${escapeHtml(f.name)}" class="fac-input w-full px-3 py-2 rounded-lg cms-input text-sm font-bold text-white" />
          </div>
          <div class="shrink-0">
            <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">Status</label>
            <button
              type="button"
              data-fac-toggle="${idx}"
              class="fac-toggle-btn min-h-[38px] px-3.5 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                isOpen
                  ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300 hover:bg-emerald-500/30'
                  : 'bg-rose-500/20 border-rose-500/45 text-rose-300 hover:bg-rose-500/30'
              }"
            >
              ${isOpen ? '🟢 Open Recruitment' : '🔴 Tutup'}
            </button>
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div class="sm:col-span-2">
            <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">Deskripsi</label>
            <input type="text" data-fac-idx="${idx}" data-fac-field="description" value="${escapeHtml(f.description)}" class="fac-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white" />
          </div>
          <div>
            <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">Kuota</label>
            <input type="text" data-fac-idx="${idx}" data-fac-field="quota" value="${escapeHtml(f.quota || 'Terbuka')}" class="fac-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white" />
          </div>
        </div>
      </div>`;
      })
      .join('');

    container.querySelectorAll('.fac-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-fac-idx'));
        const field = el.getAttribute('data-fac-field');
        if (cmsData.factions[idx]) {
          cmsData.factions[idx][field] = el.value;
          setDirty(true);
        }
      });
    });

    container.querySelectorAll('.fac-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-fac-toggle'));
        const item = cmsData.factions[idx];
        if (!item) return;
        item.status = item.status === 'Open Recruitment' ? 'Tutup' : 'Open Recruitment';
        setDirty(true);
        renderFactionsEditor();
      });
    });
  }

  // =========================================================================
  // TAB 5: STAFF & DISCORD USERS ROLE (MULTI-ROLE + AUTO AVATAR DISCORD)
  // =========================================================================
  function renderStaffEditor() {
    const container = document.getElementById('admin-staff-list');
    if (!container) return;

    cmsData.staff = normalizeStaffList(cmsData.staff);
    const usersMap = new Map((cmsData.discordUsers || []).map((u) => [String(u.id || ''), u]));

    container.innerHTML = (cmsData.staff || [])
      .map((s, idx) => {
        const did = String(s.discordId || '').trim();
        const linkedUser = did ? usersMap.get(did) : null;
        const resolvedAvatar = s.avatar || linkedUser?.avatar || '';
        const extraRoles = Array.isArray(s.extraRoles) ? s.extraRoles : [];
        const hasStreamerRole =
          s.role === 'Official Streamer' ||
          extraRoles.some((er) => er && (er.role === 'Official Streamer' || er.key === 'Official Streamer'));
        const ADMIN_PANEL_ROLES = ['Founder', 'Lead Developer', 'Developer', 'Head Admin', 'Admin', 'Head Staff & Helper'];
        const hasAdminPanelAccess =
          ADMIN_PANEL_ROLES.includes(s.role) ||
          extraRoles.some((er) => er && ADMIN_PANEL_ROLES.includes(er.role || er.key));
        const accessBadgeHtml = hasAdminPanelAccess
          ? '<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">🔓 Akses Admin Panel: Aktif</span>'
          : '<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-500/20 text-zinc-300 border border-zinc-400/30">🔒 Hanya Publik Web</span>';

        return `
      <div class="p-4 sm:p-5 rounded-2xl bg-black/35 border border-white/10 space-y-3.5">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
          <span class="text-[11px] font-bold uppercase tracking-wider text-gray-400">Personel #${idx + 1}</span>
          ${accessBadgeHtml}
        </div>
        <!-- Baris 1: Avatar Preview + Inisial + Nama + Discord ID + Divisi + Role + Warna + Hapus -->
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label class="block text-[11px] text-gray-400 mb-1">Nama Staff &amp; Inisial</label>
            <div class="flex items-center gap-2">
              ${
                resolvedAvatar
                  ? `<img src="${escapeHtml(safeMediaUrl(resolvedAvatar))}" onerror="this.style.display='none'" alt="${escapeHtml(s.name)}" class="w-9 h-9 rounded-full object-cover border border-indigo-400/50 shrink-0" />`
                  : `<div class="w-9 h-9 rounded-full bg-indigo-500/15 border border-indigo-400/40 flex items-center justify-center text-xs font-bold text-indigo-300 shrink-0">${escapeHtml(s.initials || 'ST')}</div>`
              }
              <input type="text" maxlength="3" data-s-idx="${idx}" data-s-field="initials" value="${escapeHtml(s.initials)}" title="Inisial" class="s-input w-12 px-2 py-2 rounded-lg cms-input text-xs text-white uppercase text-center shrink-0" />
              <input type="text" placeholder="Nama Staff" data-s-idx="${idx}" data-s-field="name" value="${escapeHtml(s.name)}" class="s-input w-full min-w-0 px-3 py-2 rounded-lg cms-input text-sm text-white" />
            </div>
          </div>
          <div>
            <label class="block text-[11px] text-gray-400 mb-1">Discord User ID</label>
            <input type="text" placeholder="123456789012345678" data-s-idx="${idx}" data-s-field="discordId" value="${escapeHtml(s.discordId || '')}" class="s-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white font-mono" />
          </div>
          <div>
            <label class="block text-[11px] text-gray-400 mb-1">Divisi Utama</label>
            <select data-s-idx="${idx}" data-s-field="division" class="s-input w-full px-3 py-2 rounded-lg cms-input bg-[#0d0d14] text-sm text-white">
              ${STAFF_DIVISIONS.map((d) => `<option value="${d}" ${(s.division || 'Staff & Helper') === d ? 'selected' : ''}>${d}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] text-gray-400 mb-1">Role / Jabatan Utama</label>
            <div class="flex items-center gap-2">
              <select data-s-idx="${idx}" data-s-field="role" class="s-input s-role-select w-full min-w-0 px-3 py-2 rounded-lg cms-input bg-[#0d0d14] text-sm text-white">
                ${OFFICIAL_STAFF_ROLES.map((r) => `<option value="${escapeHtml(r.role)}" ${s.role === r.role ? 'selected' : ''}>${escapeHtml(r.role)}</option>`).join('')}
              </select>
              <select data-s-idx="${idx}" data-s-field="color" title="Warna Badge" class="s-input w-24 px-2 py-2 rounded-lg cms-input bg-[#0d0d14] text-xs text-white shrink-0">
                ${STAFF_COLORS.map((c) => `<option value="${c}" ${s.color === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
              <button type="button" data-s-del="${idx}" title="Hapus Staff" class="s-del-btn px-2.5 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/35 border border-rose-500/25 text-rose-300 text-xs font-bold cursor-pointer shrink-0">✕</button>
            </div>
          </div>
        </div>

        <!-- Baris 2: URL Avatar (Lebar) + Link Channel Streamer (Opsional) -->
        <div class="pt-2.5 border-t border-white/10 grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="${hasStreamerRole ? '' : 'md:col-span-2'}">
            <label class="block text-[11px] text-gray-400 mb-1">URL Avatar Discord (Opsional — terisi otomatis saat Sync Avatar)</label>
            <input type="url" placeholder="https://cdn.discordapp.com/avatars/..." data-s-idx="${idx}" data-s-field="avatar" value="${escapeHtml(s.avatar || '')}" class="s-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white" />
          </div>
          ${
            hasStreamerRole
              ? `<div>
                  <label class="block text-[11px] font-semibold text-rose-300 mb-1">Link Channel Streamer (YouTube / TikTok / Kick — Opsional)</label>
                  <input type="url" placeholder="https://www.youtube.com/@namachannel atau https://www.tiktok.com/@username" data-s-idx="${idx}" data-s-field="streamUrl" value="${escapeHtml(s.streamUrl || '')}" class="s-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white" />
                </div>`
              : ''
          }
        </div>

        <!-- Baris 3: Multi-Role Checkboxes -->
        <div class="pt-2.5 border-t border-white/10 flex flex-wrap items-center gap-x-4 gap-y-2">
          <span class="text-[11px] font-semibold text-purple-300">Role Tambahan (Multi-Role):</span>
          ${OFFICIAL_STAFF_ROLES.map((preset) => {
            const isSamePrimary = String(s.role || '').toLowerCase() === preset.role.toLowerCase();
            const isChecked = extraRoles.some(
              (er) =>
                er &&
                ((er.role && er.role.toLowerCase() === preset.role.toLowerCase()) ||
                  (er.key && er.key === preset.key))
            );
            if (isSamePrimary) return '';
            return `
              <label class="inline-flex items-center gap-1.5 text-[11px] text-gray-300 cursor-pointer select-none">
                <input type="checkbox" class="s-extra-role w-3.5 h-3.5 rounded border-white/20 bg-black/40 text-indigo-500" data-s-idx="${idx}" data-role-key="${escapeHtml(preset.key)}" ${isChecked ? 'checked' : ''} />
                <span>${escapeHtml(preset.key)}</span>
              </label>`;
          }).join('')}
        </div>
      </div>`;
      })
      .join('');

    container.querySelectorAll('.s-input').forEach((el) => {
      const eventName = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(eventName, () => {
        const idx = Number(el.getAttribute('data-s-idx'));
        const field = el.getAttribute('data-s-field');
        const target = cmsData.staff[idx];
        if (!target) return;
        target[field] = el.value;
        if (field === 'role') {
          const matched = OFFICIAL_STAFF_ROLES.find((r) => r.role === el.value);
          if (matched) {
            target.division = matched.division;
            if (Array.isArray(target.extraRoles)) {
              target.extraRoles = target.extraRoles.filter((er) => er.role !== matched.role && er.key !== matched.key);
            }
          }
          setDirty(true);
          renderStaffEditor();
          return;
        }
        setDirty(true);
      });
    });

    container.querySelectorAll('.s-extra-role').forEach((cb) => {
      cb.addEventListener('change', () => {
        const idx = Number(cb.getAttribute('data-s-idx'));
        const key = cb.getAttribute('data-role-key');
        const preset = OFFICIAL_STAFF_ROLES.find((p) => p.key === key);
        const target = cmsData.staff[idx];
        if (!target || !preset) return;
        if (!Array.isArray(target.extraRoles)) target.extraRoles = [];
        if (cb.checked) {
          if (!target.extraRoles.some((er) => er.key === preset.key || er.role === preset.role)) {
            target.extraRoles.push({ key: preset.key, division: preset.division, role: preset.role });
          }
        } else {
          target.extraRoles = target.extraRoles.filter((er) => er.key !== preset.key && er.role !== preset.role);
        }
        setDirty(true);
        renderStaffEditor();
      });
    });

    container.querySelectorAll('.s-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        cmsData.staff.splice(Number(btn.getAttribute('data-s-del')), 1);
        setDirty(true);
        renderStaffEditor();
      });
    });
  }

  document.getElementById('sync-staff-avatars-btn')?.addEventListener('click', async () => {
    const session = getSession();
    const btn = document.getElementById('sync-staff-avatars-btn');
    const ids = Array.from(
      new Set([
        ...(cmsData.staff || []).map((s) => String(s?.discordId || '').trim()),
        ...(cmsData.divisionHeads || []).map((h) => String(h?.discordId || '').trim()),
      ])
    ).filter((id) => /^\d{17,20}$/.test(id));

    if (ids.length === 0) {
      showToast('Tidak ada Discord User ID valid pada daftar Staff.', 'error');
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Menyinkronkan...';
    }

    try {
      const res = await fetch('/api/discord-user', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
        },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Gagal menyinkronkan avatar Discord.');
      }

      const users = data.users || {};
      let updatedCount = 0;
      cmsData.staff = (cmsData.staff || []).map((s) => {
        const did = String(s?.discordId || '').trim();
        const prof = did ? users[did] : null;
        if (!prof) return s;
        const next = { ...s };
        if (prof.avatarUrl && prof.avatarUrl !== next.avatar) {
          next.avatar = prof.avatarUrl;
          updatedCount += 1;
        }
        if (/^Staff_\d{4}$/i.test(String(next.name || '')) && (prof.displayName || prof.username)) {
          next.name = prof.displayName || prof.username;
          next.initials = String(next.name).replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || next.initials;
        }
        return next;
      });

      renderStaffEditor();
      if (updatedCount > 0) setDirty(true);
      showToast(
        updatedCount > 0
          ? `${updatedCount} foto profil Discord berhasil disinkronkan! Klik Simpan & Publish.`
          : data.hasBotToken
            ? 'Semua avatar Discord sudah terbaru.'
            : 'Sinkronisasi selesai dari cache D1 (set DISCORD_BOT_TOKEN di Cloudflare untuk fetch user baru).'
      );
    } catch (err) {
      showToast(err.message || 'Gagal sinkronisasi avatar Discord.', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🔄 Sync Avatar Discord';
      }
    }
  });

  document.getElementById('add-staff-btn')?.addEventListener('click', () => {
    cmsData.staff.push({
      initials: 'ST',
      division: 'Staff & Helper',
      role: 'Staff & Helper',
      name: 'Staff_Baru',
      discordId: '',
      color: 'emerald',
    });
    setDirty(true);
    renderStaffEditor();
  });

  document.getElementById('add-staff-from-user-btn')?.addEventListener('click', () => {
    const sel = document.getElementById('staff-user-select');
    const did = String(sel?.value || '').trim();
    const user = did ? getRegisteredWargaList().find((u) => u.discord_id === did) : null;
    if (!user) {
      showToast('Pilih akun warga Discord terlebih dahulu.', 'error');
      return;
    }
    const displayName = user.ic_name || user.global_name || user.username || 'Staff_Baru';
    cmsData.staff.push({
      initials: displayName.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'ST',
      division: 'Staff & Helper',
      role: 'Staff & Helper',
      name: displayName,
      discordId: user.discord_id,
      avatar: user.avatar_url || '',
      color: 'emerald',
    });
    if (sel) sel.value = '';
    setDirty(true);
    renderStaffEditor();
    showToast(`${displayName} ditambahkan ke daftar Staff (klik Simpan & Publish untuk menyimpan).`);
  });

  function renderRegisteredUsersDirectory() {
    const staffSel = document.getElementById('staff-user-select');
    const list = getRegisteredWargaList();
    if (staffSel) {
      const cur = staffSel.value;
      staffSel.innerHTML =
        '<option value="">-- Pilih Warga Discord yang Sudah Login --</option>' +
        list
          .map(
            (u) =>
              `<option value="${escapeHtml(u.discord_id)}">${escapeHtml(u.global_name || u.username)} (@${escapeHtml(u.username)})${u.ic_name ? ` • IC: ${escapeHtml(u.ic_name)}` : ''} • ${escapeHtml(u.discord_id)}</option>`
          )
          .join('');
      if (cur) staffSel.value = cur;
    }

    const dirEl = document.getElementById('admin-registered-users-list');
    const countEl = document.getElementById('admin-registered-users-count');
    if (countEl) countEl.textContent = `${list.length} Warga`;
    if (!dirEl) return;

    if (list.length === 0) {
      dirEl.innerHTML =
        '<div class="col-span-full p-5 rounded-xl bg-black/35 border border-white/10 text-center text-xs text-gray-400">Belum ada warga yang login menggunakan Discord.</div>';
      return;
    }

    dirEl.innerHTML = list
      .map((u) => {
        const ucpBadge = u.ucp_name
          ? `<span class="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 font-mono">UCP: ${escapeHtml(u.ucp_name)}</span>`
          : '<span class="px-2 py-0.5 rounded bg-white/5 text-gray-500 border border-white/10">UCP: -</span>';
        const icBadge = u.ic_name
          ? `<span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">IC: ${escapeHtml(u.ic_name)}</span>`
          : '<span class="px-2 py-0.5 rounded bg-white/5 text-gray-500 border border-white/10">IC: -</span>';
        return `
          <div class="p-3.5 rounded-xl bg-black/35 border border-white/10 flex items-start gap-3">
            <img src="${escapeHtml(safeMediaUrl(u.avatar_url))}" onerror="this.onerror=null;this.src='./assets/logo-fallback.svg';" alt="${escapeHtml(u.username)}" class="w-10 h-10 rounded-full object-cover border border-indigo-400/40 shrink-0" />
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex items-center justify-between gap-2">
                <div class="font-bold text-xs sm:text-sm text-white truncate">${escapeHtml(u.global_name || u.username)}</div>
                <span class="text-[11px] font-bold text-amber-300 shrink-0">${formatRupiah(u.total_donated || 0)}</span>
              </div>
              <div class="text-[11px] font-mono text-gray-400 truncate">@${escapeHtml(u.username)} • ID: ${escapeHtml(u.discord_id)} • ${escapeHtml(u.platform || 'PC')}</div>
              <div class="flex flex-wrap gap-1.5 text-[10px]">
                ${ucpBadge}
                ${icBadge}
              </div>
            </div>
          </div>`;
      })
      .join('');
  }

  function renderDiscordUsersEditor() {
    const container = document.getElementById('admin-discord-users-list');
    const lockBanner = document.getElementById('discord-role-lock-banner');
    if (!container) return;

    const session = getSession();
    const requesterIsFounder = Boolean(session && session.isFounder);
    if (lockBanner) {
      lockBanner.classList.toggle('hidden', requesterIsFounder);
    }

    const users = Array.isArray(cmsData.discordUsers) ? cmsData.discordUsers : [];
    if (users.length === 0) {
      container.innerHTML = `
        <div class="col-span-full p-6 rounded-xl bg-black/35 border border-white/10 text-center text-sm text-gray-400">
          Belum ada user yang login menggunakan Discord. User akan otomatis tercatat di sini setelah melakukan Login Discord di halaman utama.
        </div>`;
      return;
    }

    container.innerHTML = users
      .map((u, idx) => {
        const isTargetFounder = Boolean(u.isFounder) || u.role === 'founder';
        const isAdmin = isTargetFounder || u.role === 'admin';
        const canEditThisUser = requesterIsFounder && !isTargetFounder;
        const disabledAttr = canEditThisUser ? '' : 'disabled';
        const disabledCls = canEditThisUser ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed';

        return `
      <div class="p-4 rounded-xl bg-black/35 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <img
            src="${escapeHtml(safeMediaUrl(u.avatar))}"
            onerror="this.onerror=null;this.src='./assets/logo-fallback.svg';"
            alt="${escapeHtml(u.username)}"
            class="w-11 h-11 rounded-full object-cover border border-purple-500/40 shrink-0"
          />
          <div class="min-w-0">
            <div class="font-bold text-sm text-white truncate">${escapeHtml(u.username)}</div>
            <div class="text-[11px] font-mono text-purple-300 truncate">ID: ${escapeHtml(u.id)}</div>
            <div class="text-[10px] text-gray-500 mt-0.5">Login: ${
              u.lastLogin ? new Date(u.lastLogin).toLocaleString('id-ID') : '-'
            }</div>
          </div>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-du-toggle="${idx}"
            ${disabledAttr}
            class="du-toggle-btn min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors ${disabledCls} ${
              isTargetFounder
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                : isAdmin
                ? 'bg-purple-600/25 border-purple-500/50 text-purple-200 hover:bg-purple-600/35'
                : 'bg-white/5 border-white/15 text-gray-300 hover:bg-white/10'
            }"
          >
            ${isTargetFounder ? '👑 Founder' : isAdmin ? '⭐ Admin' : '👤 Member'}
          </button>
          <button type="button" data-du-del="${idx}" ${disabledAttr} class="du-del-btn min-h-[36px] px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/35 border border-rose-500/25 text-rose-300 text-xs font-bold ${disabledCls}">
            Hapus
          </button>
        </div>
      </div>`;
      })
      .join('');

    if (!requesterIsFounder) {
      return;
    }

    container.querySelectorAll('.du-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-du-toggle'));
        const target = cmsData.discordUsers[idx];
        if (target && !DEFAULT_ADMIN_DISCORD_IDS.includes(String(target.id || ''))) {
          target.role = target.role === 'admin' ? 'member' : 'admin';
          setDirty(true);
          renderDiscordUsersEditor();
        }
      });
    });

    container.querySelectorAll('.du-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-du-del'));
        const target = cmsData.discordUsers[idx];
        if (target && !DEFAULT_ADMIN_DISCORD_IDS.includes(String(target.id || ''))) {
          cmsData.discordUsers.splice(idx, 1);
          setDirty(true);
          renderDiscordUsersEditor();
        }
      });
    });
  }

  // =========================================================================
  // TAB 8: MEMORI & PENGETAHUAN AI (D1 KNOWLEDGE BASE)
  // =========================================================================
  async function loadAiMemory() {
    const kbList = document.getElementById('admin-ai-knowledge-list');
    const logsList = document.getElementById('admin-ai-logs-list');
    const kbCount = document.getElementById('admin-ai-knowledge-count');
    if (!kbList) return;

    const session = getSession();
    if (!session) return;

    try {
      const res = await fetch(`/api/ai-memory?t=${Date.now()}`, {
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok || !data.success) return;

      const knowledge = Array.isArray(data.knowledge) ? data.knowledge : [];
      const logs = Array.isArray(data.logs) ? data.logs : [];
      if (kbCount) kbCount.textContent = `${knowledge.length} Memori`;

      kbList.innerHTML = knowledge.length
        ? knowledge
            .map(
              (k) => `
          <div class="p-4 rounded-xl bg-black/35 border border-white/10 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-400/30">${escapeHtml(k.category || 'general')}</span>
                <span class="font-bold text-sm text-white">${escapeHtml(k.topic)}</span>
                <span class="text-[10px] text-gray-400">(${escapeHtml(k.source || 'admin')} • dipakai ${Number(k.usage_count || 0)}x)</span>
              </div>
              <p class="text-xs text-gray-300 whitespace-pre-line">${escapeHtml(k.content)}</p>
            </div>
            <button type="button" class="ai-mem-del-btn px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/30 text-xs font-bold text-rose-200 cursor-pointer shrink-0" data-id="${k.id}">Hapus</button>
          </div>`
            )
            .join('')
        : '<div class="p-5 rounded-xl bg-black/30 border border-white/10 text-center text-xs text-gray-400">Belum ada pengetahuan tersimpan di Memori AI D1.</div>';

      kbList.querySelectorAll('.ai-mem-del-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.getAttribute('data-id'));
          const s = getSession();
          if (!s || !id) return;
          const delRes = await fetch(`/api/ai-memory?id=${id}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          if (delRes.ok) {
            showToast('Memori AI dihapus.');
            loadAiMemory();
          }
        });
      });

      if (logsList) {
        logsList.innerHTML = logs.length
          ? logs
              .slice(0, 15)
              .map(
                (l) => `
            <div class="p-3 rounded-xl bg-black/30 border border-white/10 text-xs space-y-1">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="font-bold text-indigo-300">[${escapeHtml(l.role_type)}] ${escapeHtml(l.prompt)}</span>
                <span class="text-[10px] text-gray-400">${escapeHtml(l.provider_used || '-')} ${l.was_helpful === 1 ? '• 👍' : l.was_helpful === 0 ? '• 👎' : ''}</span>
              </div>
              <p class="text-gray-400 line-clamp-2">${escapeHtml(l.response)}</p>
            </div>`
              )
              .join('')
          : '<div class="text-xs text-gray-400">Belum ada riwayat chat AI.</div>';
      }
    } catch {}
  }

  document.getElementById('refresh-ai-memory-btn')?.addEventListener('click', loadAiMemory);

  document.getElementById('ai-memory-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const session = getSession();
    if (!session) return;
    const topic = document.getElementById('ai-mem-topic')?.value.trim();
    const category = document.getElementById('ai-mem-category')?.value || 'admin_manual';
    const content = document.getElementById('ai-mem-content')?.value.trim();
    if (!topic || !content) return;

    try {
      const res = await fetch('/api/ai-memory', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, category, content }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Gagal menyimpan memori.');
      document.getElementById('ai-memory-form')?.reset();
      showToast('Pengetahuan baru disimpan ke Memori AI D1!');
      loadAiMemory();
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan memori.', 'error');
    }
  });

  // =========================================================================
  // TAB 7: TOP SPENDER / HALL OF FAME DONATUR EDITOR
  // =========================================================================
  let adminSpenderFilter = 'monthly';

  function getSortedSpendersWithRank(period) {
    const list = Array.isArray(cmsData?.topSpenders) ? cmsData.topSpenders : [];
    const byPeriod = (p) =>
      list
        .filter((s) => s && (s.periode === 'all_time' ? 'all_time' : 'monthly') === p)
        .sort((a, b) => {
          const diff = (Number(b.total_donasi) || 0) - (Number(a.total_donasi) || 0);
          if (diff !== 0) return diff;
          const orderDiff = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
          if (orderDiff !== 0) return orderDiff;
          return (Number(a.id) || 0) - (Number(b.id) || 0);
        })
        .map((item, idx) => ({ ...item, rank: idx + 1 }));

    if (period === 'monthly') return byPeriod('monthly');
    if (period === 'all_time') return byPeriod('all_time');
    return [...byPeriod('monthly'), ...byPeriod('all_time')];
  }

  function getHistoryForPerson({ discord_id = '', username = '', ic_name = '' }) {
    const history = Array.isArray(cmsData?.donationHistory) ? cmsData.donationHistory : [];
    const did = String(discord_id || '').trim();
    const uname = String(username || '').replace(/^@/, '').trim().toLowerCase();
    const ic = String(ic_name || '').trim().toLowerCase();
    return history.filter((h) => {
      if (!h) return false;
      if (did && String(h.discord_id || '').trim() === did) return true;
      if (uname && String(h.username || '').replace(/^@/, '').trim().toLowerCase() === uname) return true;
      if (ic && String(h.ic_name || '').trim().toLowerCase() === ic) return true;
      return false;
    });
  }

  function getRegisteredWargaList() {
    const map = new Map();
    const reg = Array.isArray(cmsData?.registeredUsers) ? cmsData.registeredUsers : [];
    const du = Array.isArray(cmsData?.discordUsers) ? cmsData.discordUsers : [];
    const st = Array.isArray(cmsData?.staff) ? cmsData.staff : [];
    reg.forEach((u) => {
      if (!u || !u.discord_id) return;
      map.set(String(u.discord_id), {
        discord_id: String(u.discord_id),
        username: String(u.username || ''),
        global_name: String(u.global_name || u.username || ''),
        avatar_url: String(u.avatar_url || ''),
        ucp_name: String(u.ucp_name || ''),
        ic_name: String(u.ic_name || ''),
        platform: String(u.platform || 'PC'),
        is_anonymous_spender: Boolean(u.is_anonymous_spender),
        total_donated: Number(u.total_donated || 0),
      });
    });
    du.forEach((u) => {
      if (!u || !u.id) return;
      const key = String(u.id);
      if (map.has(key)) {
        const cur = map.get(key);
        if (!cur.avatar_url && u.avatar) cur.avatar_url = String(u.avatar);
        return;
      }
      map.set(key, {
        discord_id: key,
        username: String(u.username || ''),
        global_name: String(u.username || ''),
        avatar_url: String(u.avatar || ''),
        ucp_name: '',
        ic_name: '',
        platform: 'PC',
        is_anonymous_spender: false,
        total_donated: 0,
      });
    });
    st.forEach((s) => {
      const uid = String(s?.discordId || s?.discord_id || '').trim();
      if (!/^\d{17,20}$/.test(uid)) return;
      if (map.has(uid)) {
        const cur = map.get(uid);
        if (!cur.avatar_url && s.avatar) cur.avatar_url = String(s.avatar);
        if (!cur.global_name && s.name) cur.global_name = String(s.name);
        return;
      }
      map.set(uid, {
        discord_id: uid,
        username: String(s.name || ''),
        global_name: String(s.name || ''),
        avatar_url: String(s.avatar || ''),
        ucp_name: '',
        ic_name: '',
        platform: 'PC',
        is_anonymous_spender: false,
        total_donated: 0,
      });
    });

    const spenders = Array.isArray(cmsData?.topSpenders) ? cmsData.topSpenders : [];
    return Array.from(map.values()).map((u) => {
      const items = getHistoryForPerson({ discord_id: u.discord_id, username: u.username, ic_name: u.ic_name });
      const historySum = items.reduce((acc, it) => acc + (Number(it.amount) || 0), 0);
      const spenderRow = spenders.find(
        (sp) =>
          (sp.discord_id && String(sp.discord_id) === u.discord_id) ||
          (u.username && String(sp.discord_username || '').replace(/^@/, '').toLowerCase() === u.username.toLowerCase())
      );
      const lifetimeTotal = Math.max(u.total_donated || 0, historySum, Number(spenderRow?.total_donasi || 0));
      return { ...u, lifetimeTotal, purchasedItems: items };
    });
  }

  let selectedSpenderUser = null;
  let editingSpenderPeriod = 'monthly';

  function renderSpenderUserSuggestions(searchQuery = '', showDropdown = false) {
    const box = document.getElementById('spender-user-suggestions');
    if (!box) return;
    const allWarga = getRegisteredWargaList();
    const q = String(searchQuery || '').trim().toLowerCase();
    const list = allWarga.filter((u) => {
      if (!q) return true;
      return (
        u.discord_id.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.global_name.toLowerCase().includes(q) ||
        u.ic_name.toLowerCase().includes(q) ||
        u.ucp_name.toLowerCase().includes(q)
      );
    });

    if (showDropdown) box.classList.remove('hidden');

    if (list.length === 0) {
      box.innerHTML = `<div class="p-4 text-center text-xs text-amber-200/90">Tidak ada akun warga yang cocok dengan "<strong class="text-white">${escapeHtml(searchQuery)}</strong>" (Total data tersedia: ${allWarga.length} akun). Gunakan tombol <strong class="text-indigo-300">Input Manual Tanpa Akun</strong> jika belum terdaftar.</div>`;
      return;
    }

    box.innerHTML = list
      .slice(0, 20)
      .map((u) => {
        const life = u.lifetimeTotal || 0;
        const cnt = u.purchasedItems?.length || 0;
        return `
          <button type="button" class="spender-user-suggestion w-full text-left px-3.5 py-2.5 hover:bg-indigo-600/20 transition-colors cursor-pointer flex items-center justify-between gap-3" data-uid="${escapeHtml(u.discord_id)}">
            <div class="flex items-center gap-2.5 min-w-0">
              <img src="${escapeHtml(safeMediaUrl(u.avatar_url))}" onerror="this.onerror=null;this.src='./assets/logo-fallback.svg';" alt="${escapeHtml(u.username)}" class="w-9 h-9 rounded-full object-cover border border-indigo-400/50 shrink-0" />
              <div class="min-w-0">
                <div class="text-xs font-bold text-white truncate">${escapeHtml(u.global_name || u.username)} <span class="font-mono font-normal text-indigo-300">@${escapeHtml(u.username)}</span></div>
                <div class="text-[10px] font-mono text-gray-400 truncate">ID: ${escapeHtml(u.discord_id)}${u.ic_name ? ` • IC: ${escapeHtml(u.ic_name)}` : ''}${u.ucp_name ? ` • UCP: ${escapeHtml(u.ucp_name)}` : ''}</div>
              </div>
            </div>
            <span class="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-[10px] font-bold text-amber-200 whitespace-nowrap shrink-0">
              Lifetime: ${formatRupiah(life)} • ${cnt} Item
            </span>
          </button>`;
      })
      .join('');

    box.querySelectorAll('.spender-user-suggestion').forEach((rowBtn) => {
      rowBtn.addEventListener('click', () => {
        const did = rowBtn.getAttribute('data-uid');
        const user = getRegisteredWargaList().find((u) => u.discord_id === did);
        if (user) {
          selectSpenderCitizen(user);
          box.classList.add('hidden');
        }
      });
    });
  }

  function selectSpenderCitizen(user) {
    selectedSpenderUser = user || null;
    const preview = document.getElementById('spender-selected-user-preview');
    const avEl = document.getElementById('spender-selected-avatar');
    const nameEl = document.getElementById('spender-selected-name');
    const metaEl = document.getElementById('spender-selected-meta');
    const tierEl = document.getElementById('spender-selected-tier');
    const totalEl = document.getElementById('spender-selected-total');
    const itemsEl = document.getElementById('spender-selected-items');
    const idInput = document.getElementById('spender-discord-id');
    const avInput = document.getElementById('spender-avatar');
    const discordInput = document.getElementById('spender-discord');
    const icInput = document.getElementById('spender-nama-ic');
    const anonEl = document.getElementById('spender-anonymous');

    if (!user) {
      if (preview) preview.classList.add('hidden');
      if (itemsEl) itemsEl.classList.add('hidden');
      if (idInput) idInput.value = '';
      if (avInput) avInput.value = '';
      if (anonEl) anonEl.value = '0';
      return;
    }

    const life = user.lifetimeTotal || 0;
    const items = Array.isArray(user.purchasedItems) ? user.purchasedItems : [];
    if (idInput) idInput.value = user.discord_id;
    if (avInput) avInput.value = user.avatar_url || '';
    if (discordInput) discordInput.value = user.username || user.global_name || '';
    if (icInput && !document.getElementById('spender-edit-id')?.value) {
      icInput.value = user.ic_name || user.global_name || user.username || '';
    }
    if (anonEl) anonEl.value = user.is_anonymous_spender ? '1' : '0';
    if (avEl) avEl.src = safeMediaUrl(user.avatar_url, './assets/logo-fallback.svg');
    if (nameEl) nameEl.textContent = `${user.global_name || user.username || 'Warga'}${user.ic_name ? ` (${user.ic_name})` : ''}`;
    if (metaEl) metaEl.textContent = `@${user.username} • UCP: ${user.ucp_name || '-'} • ID: ${user.discord_id}`;
    if (tierEl) tierEl.textContent = life > 0 ? calculateSpenderTier(life) : 'Warga Reguler';
    if (totalEl) totalEl.textContent = `Lifetime: ${formatRupiah(life)}`;
    if (itemsEl) {
      if (items.length > 0) {
        itemsEl.innerHTML = items
          .slice(0, 12)
          .map(
            (it) =>
              `<span class="px-2.5 py-1 rounded-full bg-black/40 border border-white/15 text-[11px] text-zinc-200 font-semibold">🏎️ ${escapeHtml(it.item_name)} (${formatRupiah(it.amount)})</span>`
          )
          .join('');
        itemsEl.classList.remove('hidden');
      } else {
        itemsEl.innerHTML = '<span class="text-[11px] text-indigo-200/75">Belum ada riwayat pembelian tercatat.</span>';
        itemsEl.classList.remove('hidden');
      }
    }
    if (preview) preview.classList.remove('hidden');
  }

  const spenderLiveSearchEl = document.getElementById('spender-live-search');
  spenderLiveSearchEl?.addEventListener('focus', (e) => {
    renderSpenderUserSuggestions(e.target.value, true);
  });
  spenderLiveSearchEl?.addEventListener('input', (e) => {
    renderSpenderUserSuggestions(e.target.value, true);
  });
  document.addEventListener('click', (e) => {
    const box = document.getElementById('spender-user-suggestions');
    if (!box || box.classList.contains('hidden')) return;
    if (e.target !== spenderLiveSearchEl && !box.contains(e.target)) {
      box.classList.add('hidden');
    }
  });

  document.getElementById('spender-clear-user-btn')?.addEventListener('click', () => {
    selectSpenderCitizen(null);
  });

  document.getElementById('toggle-manual-spender-btn')?.addEventListener('click', () => {
    const manualBox = document.getElementById('spender-manual-fields');
    if (manualBox) {
      manualBox.classList.toggle('hidden');
      if (!manualBox.classList.contains('hidden')) {
        document.getElementById('spender-nama-ic')?.focus();
      }
    }
  });

  document.getElementById('refresh-warga-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('refresh-warga-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Memuat...'; }
    try {
      const res = await fetch(`/api/admin/users?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Gagal memuat daftar warga.');
      cmsData.registeredUsers = Array.isArray(data.users) ? data.users : [];
      renderSpenderUserSuggestions(document.getElementById('spender-live-search')?.value || '', false);
      renderRegisteredUsersDirectory();
      showToast(`Daftar warga diperbarui (${cmsData.registeredUsers.length} akun).`);
    } catch (err) {
      showToast(err.message || 'Gagal refresh daftar warga.', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '🔄 Refresh Daftar Warga'; }
    }
  });

  function updateSpenderTotalPreview() {
    const input = document.getElementById('spender-total');
    const preview = document.getElementById('spender-total-preview');
    const autoPreview = document.getElementById('spender-tier-auto-preview');
    const val = Number(input?.value || 0);
    if (preview) preview.textContent = `Preview: ${formatRupiah(val)}`;
    if (autoPreview) autoPreview.textContent = `Tier: ${calculateSpenderTier(val)}`;
  }

  let selectedCalcVehicle = null;

  async function populateSpenderVehicleCalculator() {
    const sel = document.getElementById('spender-vehicle-calc');
    if (!sel) return;
    let vehicles = Array.isArray(cmsData?.vehicles) ? cmsData.vehicles : [];
    if (vehicles.length === 0) {
      try {
        const res = await fetch('./data/site-data.json', { cache: 'no-store' });
        if (res.ok) {
          const fallback = await res.json();
          if (Array.isArray(fallback?.vehicles)) vehicles = fallback.vehicles;
        }
      } catch {}
    }
    sel.innerHTML =
      '<option value="">-- Pilih Paket Kendaraan (Opsional) --</option>' +
      vehicles
        .map((v) => `<option value="${escapeHtml(v.id || v.name)}" data-price="${Number(v.price) || 0}" data-name="${escapeHtml(v.name)}">${escapeHtml(v.name)} (${escapeHtml(v.category || 'Umum')}) — ${formatRupiah(v.price)}</option>`)
        .join('');
  }

  document.getElementById('spender-total')?.addEventListener('input', updateSpenderTotalPreview);
  document.getElementById('spender-vehicle-calc')?.addEventListener('change', (e) => {
    const opt = e.target.selectedOptions?.[0];
    const val = Number(opt?.getAttribute('data-price') || 0);
    const vName = opt?.getAttribute('data-name') || '';
    const vId = String(e.target.value || '').trim();
    const totalInput = document.getElementById('spender-total');
    if (val > 0 && totalInput) {
      selectedCalcVehicle = { id: vId, name: vName, price: val };
      const cur = Number(totalInput.value || 0);
      totalInput.value = String(cur + val);
      updateSpenderTotalPreview();
      showToast(`+${formatRupiah(val)} (${vName}) — otomatis +1 slot saat disimpan.`);
    }
    e.target.value = '';
  });

  document.querySelectorAll('.spender-form-quick-amt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const add = Number(btn.getAttribute('data-amt') || 0);
      const totalInput = document.getElementById('spender-total');
      if (add > 0 && totalInput) {
        totalInput.value = String((Number(totalInput.value || 0)) + add);
        updateSpenderTotalPreview();
      }
    });
  });

  function resetSpenderForm() {
    const editId = document.getElementById('spender-edit-id');
    const formTitle = document.getElementById('spender-form-title');
    const submitBtn = document.getElementById('spender-submit-btn');
    const cancelBtn = document.getElementById('spender-cancel-edit-btn');
    if (editId) editId.value = '';
    editingSpenderPeriod = 'monthly';
    if (formTitle) formTitle.textContent = 'Tambah Donasi Warga';
    if (submitBtn) submitBtn.textContent = '+ Tambahkan Donasi & Update Podium';
    if (cancelBtn) cancelBtn.classList.add('hidden');
    const f = document.getElementById('top-spender-form');
    if (f) f.reset();
    selectedCalcVehicle = null;
    selectSpenderCitizen(null);
    document.getElementById('spender-manual-fields')?.classList.add('hidden');
    updateSpenderTotalPreview();
  }

  function renderTopSpendersEditor() {
    const listEl = document.getElementById('admin-top-spenders-list');
    const countEl = document.getElementById('admin-spenders-count');
    const monthlyBtn = document.getElementById('admin-spender-monthly-btn');
    if (monthlyBtn) {
      monthlyBtn.textContent = `Bulan Ini (${formatMonthLabelId(cmsData._currentMonthKey || getJakartaMonthKey())})`;
    }
    if (!listEl) return;

    const items = getSortedSpendersWithRank(adminSpenderFilter);
    if (countEl) countEl.textContent = `${items.length} Donatur`;

    if (items.length === 0) {
      listEl.innerHTML = '<div class="p-6 rounded-xl bg-black/30 border border-white/10 text-center text-xs sm:text-sm text-gray-400">Belum ada data Top Spender untuk filter ini.</div>';
      return;
    }

    const rankColors = {
      1: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
      2: 'bg-slate-400/20 text-slate-200 border-slate-300/40',
      3: 'bg-orange-500/20 text-orange-300 border-orange-400/40',
    };

    listEl.innerHTML = items.map((sp) => {
      const rClass = rankColors[sp.rank] || 'bg-purple-500/15 text-purple-200 border-purple-500/30';
      const periodBadge = sp.periode === 'all_time'
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">All-Time</span>'
        : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">Bulan Ini</span>';
      const anonBadge = sp.is_anonymous
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-500/20 text-zinc-300 border border-zinc-400/30">Anonymous</span>'
        : '';

      const historyItems = getHistoryForPerson({
        discord_id: sp.discord_id || '',
        username: sp.discord_username || '',
        ic_name: sp.nama_ic || '',
      });
      const historyAccordionHtml = historyItems.length
        ? historyItems
            .map(
              (h) => `
                <div class="flex items-center justify-between gap-2 py-1.5 border-b border-white/5 last:border-b-0 text-xs">
                  <div class="min-w-0">
                    <span class="font-semibold text-white">${escapeHtml(h.item_name)}</span>
                    <span class="text-[10px] text-gray-400 ml-2">${h.created_at ? new Date(h.created_at).toLocaleString('id-ID') : '-'}</span>
                  </div>
                  <span class="font-bold text-amber-300 shrink-0">${formatRupiah(h.amount)}</span>
                </div>`
            )
            .join('')
        : '<div class="text-xs text-gray-400 py-1">Belum ada catatan transaksi rinci tersimpan.</div>';

      return `
        <div class="p-4 rounded-xl bg-black/35 border border-white/10 space-y-3">
          <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-9 h-9 rounded-xl border ${rClass} font-display font-extrabold text-xs flex items-center justify-center shrink-0">#${sp.rank}</span>
              ${
                sp.avatar
                  ? `<img src="${escapeHtml(safeMediaUrl(sp.avatar))}" onerror="this.style.display='none'" alt="${escapeHtml(sp.nama_ic || '')}" class="w-9 h-9 rounded-full object-cover border border-amber-400/40 shrink-0" />`
                  : ''
              }
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-bold text-sm text-white truncate">${escapeHtml(sp.nama_ic || '-')}</span>
                  ${periodBadge}
                  ${anonBadge}
                </div>
                <div class="text-xs text-gray-400 mt-0.5 flex flex-wrap items-center gap-2">
                  <span>${escapeHtml(sp.discord_username ? '@' + String(sp.discord_username).replace(/^@/, '') : 'Tanpa Discord')}</span>
                  <span>•</span>
                  <span class="text-purple-300 font-semibold">${escapeHtml(sp.badge_title || 'Royal Donatur')}</span>
                </div>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 md:ml-auto">
              <span class="font-display font-extrabold text-sm sm:text-base text-amber-300 mr-1.5">Rp ${Number(sp.total_donasi || 0).toLocaleString('id-ID')}</span>
              <button type="button" class="spender-history-toggle px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/30 border border-indigo-400/30 text-[11px] font-bold text-indigo-200 cursor-pointer" data-history-target="spender-hist-${sp.id ?? sp.rank}">📜 Lihat Riwayat Pembelian (${historyItems.length})</button>
              <button type="button" class="spender-quick-add px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer" data-id="${sp.id ?? ''}" data-add="50000" title="Tambah Rp 50.000">+50k</button>
              <button type="button" class="spender-quick-add px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer" data-id="${sp.id ?? ''}" data-add="100000" title="Tambah Rp 100.000">+100k</button>
              <button type="button" class="spender-quick-add px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer" data-id="${sp.id ?? ''}" data-add="125000" title="Tambah Rp 125.000">+125k</button>
              <button type="button" class="spender-move-up px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-gray-200 cursor-pointer" data-id="${sp.id ?? ''}" title="Naikkan prioritas">↑</button>
              <button type="button" class="spender-move-down px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-gray-200 cursor-pointer" data-id="${sp.id ?? ''}" title="Turunkan prioritas">↓</button>
              <button type="button" class="spender-edit-btn px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/30 text-xs font-bold text-indigo-200 cursor-pointer" data-id="${sp.id ?? ''}">Edit</button>
              <button type="button" class="spender-delete-btn px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/30 text-xs font-bold text-rose-200 cursor-pointer" data-id="${sp.id ?? ''}">Hapus</button>
            </div>
          </div>
          <div id="spender-hist-${sp.id ?? sp.rank}" class="hidden pt-2.5 border-t border-white/10 bg-black/30 rounded-xl px-3.5 py-2.5">
            ${historyAccordionHtml}
          </div>
        </div>`;
    }).join('');

    listEl.querySelectorAll('.spender-history-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetEl = document.getElementById(btn.getAttribute('data-history-target') || '');
        if (targetEl) targetEl.classList.toggle('hidden');
      });
    });

    listEl.querySelectorAll('.spender-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-id'));
        const item = (cmsData.topSpenders || []).find((x) => Number(x.id) === id);
        if (!item) return;
        document.getElementById('spender-edit-id').value = String(item.id);
        editingSpenderPeriod = item.periode === 'all_time' ? 'all_time' : 'monthly';
        if (document.getElementById('spender-discord-id')) document.getElementById('spender-discord-id').value = item.discord_id || '';
        if (document.getElementById('spender-avatar')) document.getElementById('spender-avatar').value = item.avatar || '';
        if (document.getElementById('spender-nama-ic')) document.getElementById('spender-nama-ic').value = item.nama_ic || '';
        if (document.getElementById('spender-discord')) document.getElementById('spender-discord').value = item.discord_username || '';
        document.getElementById('spender-manual-fields')?.classList.remove('hidden');
        document.getElementById('spender-total').value = Number(item.total_donasi || 0);
        if (document.getElementById('spender-anonymous')) document.getElementById('spender-anonymous').value = item.is_anonymous ? '1' : '0';
        document.getElementById('spender-form-title').textContent = `Edit Donatur: ${item.nama_ic}`;
        document.getElementById('spender-submit-btn').textContent = 'Simpan Perubahan';
        document.getElementById('spender-cancel-edit-btn').classList.remove('hidden');
        updateSpenderTotalPreview();
        document.getElementById('top-spender-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    listEl.querySelectorAll('.spender-quick-add').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-id'));
        const addAmt = Number(btn.getAttribute('data-add') || 0);
        if (!Number.isFinite(id) || id <= 0 || addAmt <= 0) return;
        const item = (cmsData.topSpenders || []).find((x) => Number(x.id) === id);
        if (!item) return;
        try {
          const res = await fetch('/api/top-spenders', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, add_amount: addAmt, sync_all_time: true }),
          });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(data.message || 'Gagal menambah donasi.');
          cmsData.topSpenders = [...(data.monthly || []), ...(data.all_time || [])];
          if (Array.isArray(data.donationHistory)) cmsData.donationHistory = data.donationHistory;
          renderTopSpendersEditor();
          updateDashboardMetrics();
          if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
          showToast(data.message || `+${formatRupiah(addAmt)} ditambahkan ke ${item.nama_ic}!`);
        } catch (err) {
          showToast(err.message || 'Gagal menambah nominal.', 'error');
        }
      });
    });

    listEl.querySelectorAll('.spender-delete-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-id'));
        if (!Number.isFinite(id) || id <= 0) return;
        const session = getSession();
        if (!session) return;
        try {
          const res = await fetch(`/api/top-spenders?id=${id}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(data.message || 'Gagal menghapus Top Spender.');
          cmsData.topSpenders = [...(data.monthly || []), ...(data.all_time || [])];
          renderTopSpendersEditor();
          if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
          showToast('Donatur dihapus dari Top Spender.');
        } catch (err) {
          showToast(err.message || 'Gagal menghapus donatur.', 'error');
        }
      });
    });

    const handleMove = async (id, delta) => {
      const session = getSession();
      if (!session) return;
      const item = (cmsData.topSpenders || []).find((x) => Number(x.id) === id);
      if (!item) return;
      const nextOrder = Number(item.sort_order || 0) + delta;
      try {
        const res = await fetch('/api/top-spenders', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, sort_order: nextOrder }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Gagal mengurutkan.');
        cmsData.topSpenders = [...(data.monthly || []), ...(data.all_time || [])];
        renderTopSpendersEditor();
        if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
      } catch (err) {
        showToast(err.message || 'Gagal mengubah urutan.', 'error');
      }
    };

    listEl.querySelectorAll('.spender-move-up').forEach((btn) =>
      btn.addEventListener('click', () => handleMove(Number(btn.getAttribute('data-id')), -1))
    );
    listEl.querySelectorAll('.spender-move-down').forEach((btn) =>
      btn.addEventListener('click', () => handleMove(Number(btn.getAttribute('data-id')), 1))
    );
  }

  document.querySelectorAll('.admin-spender-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      adminSpenderFilter = btn.getAttribute('data-period') || 'monthly';
      document.querySelectorAll('.admin-spender-filter').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('bg-amber-500/20', active);
        b.classList.toggle('text-amber-200', active);
        b.classList.toggle('border', active);
        b.classList.toggle('border-amber-400/30', active);
        b.classList.toggle('font-bold', active);
        b.classList.toggle('text-gray-300', !active);
        b.classList.toggle('font-semibold', !active);
      });
      renderTopSpendersEditor();
    });
  });

  document.getElementById('spender-cancel-edit-btn')?.addEventListener('click', resetSpenderForm);

  document.getElementById('top-spender-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const session = getSession();
    if (!session) {
      clearSession();
      // =========================================================================
  // BUKU KAS & TRACKING KEUANGAN OPERASIONAL SERVER
  // =========================================================================
  const FINANCE_INCOME_CATEGORIES = [
    'Donasi & VIP',
    'Sponsorship',
    'Saldo Awal Kas',
    'Operasional Lainnya',
  ];
  const FINANCE_EXPENSE_CATEGORIES = [
    'Sewa VPS & Hosting',
    'Domain & Infrastruktur',
    'Script & Mapping',
    'Event & Hadiah',
    'Promosi & Streamer',
    'Operasional Lainnya',
  ];
  let financeState = {
    monthFilter: '',
    currentMonthKey: getJakartaMonthKey(),
    transactions: [],
    pendingQueue: [],
    summary: {
      netBalance: 0,
      allTimeIncome: 0,
      allTimeExpense: 0,
      periodIncome: 0,
      periodExpense: 0,
      pendingCount: 0,
      categoryBreakdown: [],
    },
    permissions: {
      isFinanceApprover: false,
      isFinanceSubmitter: false,
      roleLabel: '',
    },
    proofDataUrl: '',
  };

  function populateFinanceMonthOptions(currentKey) {
    const sel = document.getElementById('finance-month-filter');
    if (!sel) return;
    const prev = sel.value;
    const months = [];
    const now = new Date();
    for (let i = 0; i < 6; i += 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({ key, label: i === 0 ? `Bulan Ini (${formatMonthLabelId(key)})` : formatMonthLabelId(key) });
    }
    sel.innerHTML = [
      ...months.map((m) => `<option value="${escapeHtml(m.key)}">${escapeHtml(m.label)}</option>`),
      '<option value="all">Semua Bulan (All-Time)</option>',
    ].join('');
    if (prev && (prev === 'all' || months.some((m) => m.key === prev))) {
      sel.value = prev;
    } else {
      sel.value = currentKey || months[0].key;
    }
  }

  function updateFinanceCategoryOptions(type) {
    const catSel = document.getElementById('fin-tx-category');
    if (!catSel) return;
    const isApprover = Boolean(financeState.permissions?.isFinanceApprover || serverSession?.isFinanceApprover);
    const list =
      type === 'income'
        ? FINANCE_INCOME_CATEGORIES.filter((c) => isApprover || c !== 'Saldo Awal Kas')
        : FINANCE_EXPENSE_CATEGORIES;
    catSel.innerHTML = list.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  }

  function setFinanceTxType(type) {
    const normalized = type === 'income' ? 'income' : 'expense';
    const hidden = document.getElementById('fin-tx-type');
    const incBtn = document.getElementById('fin-type-income-btn');
    const expBtn = document.getElementById('fin-type-expense-btn');
    if (hidden) hidden.value = normalized;
    if (incBtn) {
      incBtn.className =
        normalized === 'income'
          ? 'fin-type-toggle py-3 px-4 rounded-xl border border-emerald-500/60 bg-emerald-500/15 text-emerald-300 text-sm font-bold transition-all cursor-pointer'
          : 'fin-type-toggle py-3 px-4 rounded-xl border border-white/10 bg-white/[0.03] text-gray-400 hover:text-white text-sm font-bold transition-all cursor-pointer';
    }
    if (expBtn) {
      expBtn.className =
        normalized === 'expense'
          ? 'fin-type-toggle py-3 px-4 rounded-xl border border-rose-500/60 bg-rose-500/15 text-rose-300 text-sm font-bold transition-all cursor-pointer'
          : 'fin-type-toggle py-3 px-4 rounded-xl border border-white/10 bg-white/[0.03] text-gray-400 hover:text-white text-sm font-bold transition-all cursor-pointer';
    }
    updateFinanceCategoryOptions(normalized);
  }

  function updateFinanceAmountPreview() {
    const amtInput = document.getElementById('fin-tx-amount');
    const preview = document.getElementById('fin-tx-amount-preview');
    if (!amtInput || !preview) return;
    const val = Math.max(0, Math.round(Number(amtInput.value) || 0));
    preview.textContent = `Preview: ${formatRupiah(val)}`;
  }

  function openFinanceProofLightbox(src, caption = '') {
    const modal = document.getElementById('finance-proof-lightbox');
    const img = document.getElementById('finance-lightbox-img');
    const cap = document.getElementById('finance-lightbox-caption');
    if (!modal || !img || !src) return;
    img.src = src;
    if (cap) cap.textContent = caption;
    modal.classList.remove('hidden');
  }

  function compressProofImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        reject(new Error('File harus berupa gambar (PNG/JPG/WEBP).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Gambar tidak valid.'));
        img.onload = () => {
          const maxW = 800;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.75));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function setFinanceProofPreview(dataUrl) {
    financeState.proofDataUrl = dataUrl || '';
    const wrap = document.getElementById('fin-tx-proof-preview-wrap');
    const img = document.getElementById('fin-tx-proof-preview');
    const lbl = document.getElementById('fin-tx-dropzone-label');
    if (wrap && img && lbl) {
      if (dataUrl) {
        img.src = dataUrl;
        wrap.classList.remove('hidden');
        lbl.classList.add('hidden');
      } else {
        img.src = '';
        wrap.classList.add('hidden');
        lbl.classList.remove('hidden');
      }
    }
  }

  function openFinanceModal() {
    const modal = document.getElementById('finance-tx-modal');
    if (!modal) return;
    document.getElementById('finance-tx-form')?.reset();
    setFinanceTxType('expense');
    setFinanceProofPreview('');
    updateFinanceAmountPreview();
    const isApprover = Boolean(financeState.permissions?.isFinanceApprover || serverSession?.isFinanceApprover);
    const hint = document.getElementById('fin-tx-submit-hint');
    if (hint) {
      hint.className = isApprover
        ? 'px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-300'
        : 'px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-semibold text-amber-200';
      hint.textContent = isApprover
        ? 'Status saat simpan: Langsung Tercatat (Auto-ACC)'
        : 'Status saat simpan: Terkirim sebagai Pengajuan (Menunggu ACC Founder/Developer)';
    }
    modal.classList.remove('hidden');
  }

  function closeFinanceModal() {
    document.getElementById('finance-tx-modal')?.classList.add('hidden');
  }

  function renderFinanceDashboard(data) {
    if (!data) return;
    financeState = {
      ...financeState,
      ...data,
      proofDataUrl: financeState.proofDataUrl || '',
    };

    const isApprover = Boolean(data.permissions?.isFinanceApprover);
    const roleLabel = data.permissions?.roleLabel || (isApprover ? 'Founder / Developer' : 'Admin');
    const roleBadge = document.getElementById('finance-role-badge');
    if (roleBadge) {
      roleBadge.textContent = isApprover ? `${roleLabel} • Akses Penuh (Auto-ACC)` : `${roleLabel} • Pengajuan Pending ACC`;
      roleBadge.className = isApprover
        ? 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
        : 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 border border-amber-500/30 text-amber-200';
    }

    const exportBtn = document.getElementById('export-finance-csv-btn');
    if (exportBtn) exportBtn.classList.toggle('hidden', !isApprover);

    const summary = data.summary || {};
    const balEl = document.getElementById('fin-stat-balance');
    const incEl = document.getElementById('fin-stat-income');
    const expEl = document.getElementById('fin-stat-expense');
    const penEl = document.getElementById('fin-stat-pending');
    if (balEl) balEl.textContent = formatRupiah(summary.netBalance || 0);
    if (incEl) incEl.textContent = `+${formatRupiah(summary.periodIncome || 0)}`;
    if (expEl) expEl.textContent = `-${formatRupiah(summary.periodExpense || 0)}`;
    if (penEl) penEl.textContent = String(summary.pendingCount || 0);

    const navBadge = document.getElementById('nav-count-finance');
    if (navBadge) {
      const pCount = Number(summary.pendingCount || 0);
      navBadge.textContent = String(pCount);
      navBadge.classList.toggle('hidden', pCount <= 0);
    }

    // Antrian Persetujuan (Khusus Founder & Developer, muncul hanya jika ada pending)
    const pendingSection = document.getElementById('finance-pending-section');
    const pendingList = document.getElementById('finance-pending-list');
    const pendingBadge = document.getElementById('finance-pending-badge');
    const pendingQueue = Array.isArray(data.pendingQueue) ? data.pendingQueue : [];
    if (pendingSection && pendingList) {
      if (isApprover && pendingQueue.length > 0) {
        pendingSection.classList.remove('hidden');
        if (pendingBadge) pendingBadge.textContent = `${pendingQueue.length} Pending`;
        pendingList.innerHTML = pendingQueue
          .map((tx) => {
            const isIncome = tx.type === 'income';
            const amtClass = isIncome ? 'text-emerald-300' : 'text-rose-300';
            const prefix = isIncome ? '+' : '-';
            const proofThumb = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger shrink-0 w-12 h-12 rounded-lg overflow-hidden border border-white/15 bg-black/40 cursor-pointer"><img src="${escapeHtml(tx.proof_image)}" alt="Bukti" class="w-full h-full object-cover" /></button>`
              : `<div class="shrink-0 w-12 h-12 rounded-lg border border-white/10 bg-white/[0.02] flex items-center justify-center text-[10px] text-gray-500">No Foto</div>`;
            return `
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0e0e15] border border-amber-500/25">
                <div class="flex items-start gap-3 min-w-0">
                  ${proofThumb}
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-sm font-bold text-white truncate">${escapeHtml(tx.title)}</span>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-gray-300">${escapeHtml(tx.category)}</span>
                    </div>
                    <div class="text-xs text-gray-400 mt-0.5">Diajukan oleh: <span class="text-gray-200 font-semibold">${escapeHtml(tx.submitted_by_name || '-')}</span>${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                  </div>
                </div>
                <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span class="font-display text-sm font-extrabold ${amtClass}">${prefix}${formatRupiah(tx.amount)}</span>
                  <div class="flex items-center gap-1.5">
                    <button type="button" data-fin-review="${escapeHtml(tx.id)}" data-fin-action="approve" class="fin-review-btn px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-bold text-emerald-300 cursor-pointer">✅ ACC</button>
                    <button type="button" data-fin-review="${escapeHtml(tx.id)}" data-fin-action="reject" class="fin-review-btn px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-bold text-rose-300 cursor-pointer">❌ Tolak</button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');
      } else {
        pendingSection.classList.add('hidden');
        pendingList.innerHTML = '';
      }
    }

    // Tabel Riwayat Buku Kas
    const tbody = document.getElementById('finance-tx-tbody');
    const txCountEl = document.getElementById('finance-tx-count');
    const txs = Array.isArray(data.transactions) ? data.transactions : [];
    if (txCountEl) txCountEl.textContent = `${txs.length} Transaksi`;
    if (tbody) {
      if (txs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-10 text-center text-xs text-gray-500">Belum ada transaksi kas pada periode ini. Klik "+ Catat Transaksi" untuk memulai.</td></tr>`;
      } else {
        tbody.innerHTML = txs
          .map((tx) => {
            const isIncome = tx.type === 'income';
            const amtClass = isIncome ? 'text-emerald-300' : 'text-rose-300';
            const prefix = isIncome ? '+' : '-';
            const dateStr = tx.created_at ? new Date(tx.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
            const statusBadge =
              tx.status === 'approved'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300">Approved</span>'
                : tx.status === 'rejected'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300">Ditolak</span>'
                : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-200">Pending</span>';
            const proofBtn = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-sky-300 cursor-pointer" title="Lihat Bukti">🖼️</button>`
              : '<span class="text-[11px] text-gray-600">—</span>';
            const delBtn = isApprover
              ? `<button type="button" data-fin-delete="${escapeHtml(tx.id)}" class="fin-delete-btn px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold text-rose-300 cursor-pointer" title="Hapus Transaksi">🗑️</button>`
              : '';
            return `
              <tr class="hover:bg-white/[0.02] transition-colors">
                <td class="py-3 pr-3 text-xs text-gray-400 whitespace-nowrap">${escapeHtml(dateStr)}</td>
                <td class="py-3 px-3 min-w-[200px]">
                  <div class="font-semibold text-white">${escapeHtml(tx.title)}</div>
                  <div class="text-[11px] text-gray-400">${escapeHtml(tx.category)}${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                </td>
                <td class="py-3 px-3 text-xs text-gray-300">
                  <div>${escapeHtml(tx.submitted_by_name || '-')}</div>
                  ${tx.approved_by_name ? `<div class="text-[10px] text-emerald-400/80">ACC: ${escapeHtml(tx.approved_by_name)}</div>` : ''}
                </td>
                <td class="py-3 px-3 whitespace-nowrap">${statusBadge}</td>
                <td class="py-3 px-3 text-right font-bold whitespace-nowrap ${amtClass}">${prefix}${formatRupiah(tx.amount)}</td>
                <td class="py-3 pl-3 text-right whitespace-nowrap">
                  <div class="inline-flex items-center gap-1.5">${proofBtn}${delBtn}</div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }

    // Rekap Pengeluaran per Kategori (Progress Bar)
    const breakdownEl = document.getElementById('finance-category-breakdown');
    const breakdown = Array.isArray(summary.categoryBreakdown) ? summary.categoryBreakdown : [];
    if (breakdownEl) {
      if (breakdown.length === 0) {
        breakdownEl.innerHTML = '<div class="text-xs text-gray-500 py-4 text-center">Belum ada pengeluaran approved pada periode ini.</div>';
      } else {
        breakdownEl.innerHTML = breakdown
          .map(
            (item) => `
            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold text-gray-200">${escapeHtml(item.category)}</span>
                <span class="font-bold text-rose-300">${formatRupiah(item.total)} <span class="text-gray-500 font-normal">(${item.percent}%)</span></span>
              </div>
              <div class="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div class="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500" style="width:${Math.max(4, Math.min(100, Number(item.percent) || 0))}%"></div>
              </div>
            </div>
          `
          )
          .join('');
      }
    }

    // Bind dynamic row buttons
    document.querySelectorAll('.fin-proof-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        openFinanceProofLightbox(btn.getAttribute('data-fin-proof'), btn.getAttribute('data-fin-caption') || '');
      });
    });

    document.querySelectorAll('.fin-review-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-fin-review');
        const action = btn.getAttribute('data-fin-action');
        if (!id) return;
        btn.disabled = true;
        try {
          const res = await fetch('/api/finance', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, action, monthFilter: document.getElementById('finance-month-filter')?.value || '' }),
          });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'Gagal memproses transaksi.');
          renderFinanceDashboard(result);
          showToast(result.message || 'Status transaksi diperbarui.');
        } catch (err) {
          showToast(err.message || 'Gagal memproses transaksi.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    document.querySelectorAll('.fin-delete-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-fin-delete');
        if (!id || !window.confirm('Hapus permanen transaksi kas ini?')) return;
        btn.disabled = true;
        try {
          const monthFilter = document.getElementById('finance-month-filter')?.value || '';
          const res = await fetch(`/api/finance?id=${encodeURIComponent(id)}&month=${encodeURIComponent(monthFilter)}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'Gagal menghapus transaksi.');
          renderFinanceDashboard(result);
          showToast(result.message || 'Transaksi dihapus.');
        } catch (err) {
          showToast(err.message || 'Gagal menghapus transaksi.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadFinanceData(monthOverride = '') {
    const sel = document.getElementById('finance-month-filter');
    if (sel && sel.options.length <= 2) {
      populateFinanceMonthOptions(financeState.currentMonthKey);
    }
    const month = monthOverride || sel?.value || '';
    try {
      const res = await fetch(`/api/finance?month=${encodeURIComponent(month)}&t=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Gagal memuat Buku Kas.');
      }
      renderFinanceDashboard(data);
    } catch (err) {
      console.warn('[Finance] Load error:', err?.message || err);
    }
  }

  function exportFinanceCsv() {
    const txs = Array.isArray(financeState.transactions) ? financeState.transactions : [];
    if (txs.length === 0) {
      showToast('Tidak ada data transaksi untuk diekspor.', 'error');
      return;
    }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Tanggal', 'Bulan', 'Tipe', 'Kategori', 'Judul', 'Nominal', 'Status', 'Pengaju', 'Approver', 'Catatan'];
    const rows = txs.map((t) => [
      esc(t.created_at || ''),
      esc(t.month_key || ''),
      esc(t.type === 'income' ? 'Pemasukan' : 'Pengeluaran'),
      esc(t.category || ''),
      esc(t.title || ''),
      esc(t.amount || 0),
      esc(t.status || ''),
      esc(t.submitted_by_name || ''),
      esc(t.approved_by_name || ''),
      esc(t.description || ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `loghorizon-buku-kas-${financeState.monthFilter || getJakartaMonthKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Laporan Buku Kas CSV berhasil diunduh.');
  }

  document.getElementById('finance-month-filter')?.addEventListener('change', (e) => {
    loadFinanceData(e.target.value);
  });
  document.getElementById('open-finance-modal-btn')?.addEventListener('click', openFinanceModal);
  document.getElementById('close-finance-modal-btn')?.addEventListener('click', closeFinanceModal);
  document.getElementById('cancel-finance-modal-btn')?.addEventListener('click', closeFinanceModal);
  document.getElementById('export-finance-csv-btn')?.addEventListener('click', exportFinanceCsv);
  document.getElementById('close-finance-lightbox-btn')?.addEventListener('click', () => {
    document.getElementById('finance-proof-lightbox')?.classList.add('hidden');
  });
  document.getElementById('finance-proof-lightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'finance-proof-lightbox') {
      e.target.classList.add('hidden');
    }
  });
  document.getElementById('fin-type-income-btn')?.addEventListener('click', () => setFinanceTxType('income'));
  document.getElementById('fin-type-expense-btn')?.addEventListener('click', () => setFinanceTxType('expense'));
  document.getElementById('fin-tx-amount')?.addEventListener('input', updateFinanceAmountPreview);
  document.querySelectorAll('.fin-quick-amt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const amtInput = document.getElementById('fin-tx-amount');
      if (!amtInput) return;
      const add = Number(btn.getAttribute('data-fin-quick') || 0);
      amtInput.value = String((Number(amtInput.value) || 0) + add);
      updateFinanceAmountPreview();
    });
  });

  const finDropzone = document.getElementById('fin-tx-dropzone');
  const finFileInput = document.getElementById('fin-tx-proof-file');
  finDropzone?.addEventListener('click', (e) => {
    if (e.target.id === 'fin-tx-proof-clear') return;
    finFileInput?.click();
  });
  finDropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    finDropzone.classList.add('border-emerald-400');
  });
  finDropzone?.addEventListener('dragleave', () => {
    finDropzone.classList.remove('border-emerald-400');
  });
  finDropzone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    finDropzone.classList.remove('border-emerald-400');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressProofImageFile(file);
      setFinanceProofPreview(compressed);
    } catch (err) {
      showToast(err.message || 'Gagal memproses gambar.', 'error');
    }
  });
  finFileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressProofImageFile(file);
      setFinanceProofPreview(compressed);
    } catch (err) {
      showToast(err.message || 'Gagal memproses gambar.', 'error');
    }
  });
  document.getElementById('fin-tx-proof-clear')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (finFileInput) finFileInput.value = '';
    setFinanceProofPreview('');
  });

  document.getElementById('finance-tx-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('submit-finance-tx-btn');
    const payload = {
      type: document.getElementById('fin-tx-type')?.value || 'expense',
      category: document.getElementById('fin-tx-category')?.value || 'Operasional Lainnya',
      title: document.getElementById('fin-tx-title')?.value?.trim() || '',
      amount: Number(document.getElementById('fin-tx-amount')?.value || 0),
      description: document.getElementById('fin-tx-description')?.value?.trim() || '',
      proof_image: financeState.proofDataUrl || '',
      monthFilter: document.getElementById('finance-month-filter')?.value || '',
    };
    if (!payload.title || payload.amount <= 0) {
      showToast('Judul dan nominal transaksi wajib diisi.', 'error');
      return;
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Menyimpan...';
    }
    try {
      const res = await fetch('/api/finance', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.message || 'Gagal menyimpan transaksi.');
      closeFinanceModal();
      renderFinanceDashboard(result);
      showToast(result.message || 'Transaksi berhasil dicatat.');
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan transaksi.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Simpan Transaksi';
      }
    }
  });

  enterDashboard();
      return;
    }

    const editIdVal = document.getElementById('spender-edit-id')?.value.trim();
    const manualIc = document.getElementById('spender-nama-ic')?.value.trim();
    const manualDiscord = document.getElementById('spender-discord')?.value.trim();
    const resolvedNamaIc =
      manualIc ||
      selectedSpenderUser?.ic_name ||
      selectedSpenderUser?.global_name ||
      selectedSpenderUser?.username ||
      '';
    if (!resolvedNamaIc) {
      showToast('Pilih warga Discord di Langkah 1 atau isi Nama Karakter di Input Manual.', 'error');
      return;
    }

    const totalAmount = Number(document.getElementById('spender-total')?.value || 0);
    const payload = {
      ...(editIdVal ? { id: Number(editIdVal) } : {}),
      nama_ic: resolvedNamaIc,
      discord_id: document.getElementById('spender-discord-id')?.value.trim() || selectedSpenderUser?.discord_id || '',
      discord_username: manualDiscord || selectedSpenderUser?.username || '',
      avatar: document.getElementById('spender-avatar')?.value.trim() || selectedSpenderUser?.avatar_url || '',
      total_donasi: totalAmount,
      badge_title: calculateSpenderTier(totalAmount),
      auto_tier: true,
      sync_all_time: true,
      mode: editIdVal ? 'set' : 'add',
      periode: editIdVal ? editingSpenderPeriod : 'monthly',
      is_anonymous: document.getElementById('spender-anonymous')?.value === '1',
      ...(selectedCalcVehicle
        ? {
            vehicle_id: selectedCalcVehicle.id,
            vehicle_name: selectedCalcVehicle.name,
            increment_vehicle_slot: true,
          }
        : {}),
    };

    try {
      const res = await fetch('/api/top-spenders', {
        method: editIdVal ? 'PUT' : 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Gagal menyimpan Top Spender.');

      cmsData.topSpenders = [...(data.monthly || []), ...(data.all_time || [])];
      if (Array.isArray(data.donationHistory)) cmsData.donationHistory = data.donationHistory;
      if (payload.increment_vehicle_slot) {
        await loadCmsData();
      } else {
        renderTopSpendersEditor();
        updateDashboardMetrics();
      }
      resetSpenderForm();
      if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
      showToast(data.message || (editIdVal ? 'Data Top Spender diperbarui!' : 'Donasi ditambahkan & Podium diperbarui!'));
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan Top Spender.', 'error');
    }
  });

  function renderDonationOrders() {
    const listEl = document.getElementById('admin-orders-list');
    const countEl = document.getElementById('admin-orders-count');
    const orders = Array.isArray(cmsData?.donationOrders) ? cmsData.donationOrders : [];
    const pendingCount = orders.filter((o) => o && o.status === 'pending').length;
    if (countEl) countEl.textContent = `${pendingCount} Pending / ${orders.length} Total`;
    if (!listEl) return;

    if (orders.length === 0) {
      listEl.innerHTML =
        '<div class="p-5 rounded-xl bg-black/30 border border-white/10 text-center text-xs text-gray-400">Belum ada order kendaraan masuk dari warga.</div>';
      return;
    }

    listEl.innerHTML = orders
      .map((o) => {
        const isPending = o.status === 'pending';
        const statusBadge =
          o.status === 'approved'
            ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Approved</span>'
            : o.status === 'rejected'
              ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">Ditolak</span>'
              : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">Pending</span>';

        return `
          <div class="p-3.5 rounded-xl bg-black/35 border ${isPending ? 'border-amber-500/30' : 'border-white/10'} flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-bold text-sm text-white">${escapeHtml(o.vehicle_name)}</span>
                <span class="text-xs font-bold text-indigo-300">${formatRupiah(o.price)}</span>
                ${statusBadge}
              </div>
              <div class="text-xs text-gray-300 flex flex-wrap gap-x-3 gap-y-0.5">
                <span>IC: <strong class="text-white">${escapeHtml(o.ic_name)}</strong></span>
                <span class="font-mono text-indigo-300">UCP: ${escapeHtml(o.ucp_name)}</span>
                <span class="text-gray-400">@${escapeHtml(o.discord_username || '-')}</span>
              </div>
            </div>
            ${
              isPending
                ? `<div class="flex items-center gap-2 shrink-0">
                    <button type="button" class="order-approve-btn px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer" data-order-id="${o.id}">✅ Approve</button>
                    <button type="button" class="order-reject-btn px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/30 text-xs font-bold text-rose-200 cursor-pointer" data-order-id="${o.id}">Tolak</button>
                  </div>`
                : ''
            }
          </div>`;
      })
      .join('');

    const handleOrderAction = async (orderId, action) => {
      try {
        const res = await fetch('/api/orders', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: orderId, action }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Gagal memproses order.');
        cmsData.donationOrders = data.orders || [];
        cmsData.topSpenders = [...(data.monthly || []), ...(data.all_time || [])];
        if (Array.isArray(data.donationHistory)) cmsData.donationHistory = data.donationHistory;
        if (Array.isArray(data.vehicles) && data.vehicles.length > 0) {
          cmsData.vehicles = data.vehicles;
          renderVehiclesEditor();
        }
        renderDonationOrders();
        renderTopSpendersEditor();
        updateDashboardMetrics();
        if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
        showToast(data.message || 'Order berhasil diproses!');
      } catch (err) {
        showToast(err.message || 'Gagal memproses order.', 'error');
      }
    };

    listEl.querySelectorAll('.order-approve-btn').forEach((btn) =>
      btn.addEventListener('click', () => handleOrderAction(Number(btn.getAttribute('data-order-id')), 'approve'))
    );
    listEl.querySelectorAll('.order-reject-btn').forEach((btn) =>
      btn.addEventListener('click', () => handleOrderAction(Number(btn.getAttribute('data-order-id')), 'reject'))
    );
  }

  // =========================================================================
  // SAVE & PUBLISH TO GITHUB / CLOUDFLARE PAGES
  // =========================================================================
  const publishBtn = document.getElementById('publish-btn');
  let lastSaveError = '';

  async function saveAndPublishCms(syncFromInputs = true) {
    lastSaveError = '';
    const session = getSession();
    if (!session) {
      clearSession();
      // =========================================================================
  // BUKU KAS & TRACKING KEUANGAN OPERASIONAL SERVER
  // =========================================================================
  const FINANCE_INCOME_CATEGORIES = [
    'Donasi & VIP',
    'Sponsorship',
    'Saldo Awal Kas',
    'Operasional Lainnya',
  ];
  const FINANCE_EXPENSE_CATEGORIES = [
    'Sewa VPS & Hosting',
    'Domain & Infrastruktur',
    'Script & Mapping',
    'Event & Hadiah',
    'Promosi & Streamer',
    'Operasional Lainnya',
  ];
  let financeState = {
    monthFilter: '',
    currentMonthKey: getJakartaMonthKey(),
    transactions: [],
    pendingQueue: [],
    summary: {
      netBalance: 0,
      allTimeIncome: 0,
      allTimeExpense: 0,
      periodIncome: 0,
      periodExpense: 0,
      pendingCount: 0,
      categoryBreakdown: [],
    },
    permissions: {
      isFinanceApprover: false,
      isFinanceSubmitter: false,
      roleLabel: '',
    },
    proofDataUrl: '',
  };

  function populateFinanceMonthOptions(currentKey) {
    const sel = document.getElementById('finance-month-filter');
    if (!sel) return;
    const prev = sel.value;
    const months = [];
    const now = new Date();
    for (let i = 0; i < 6; i += 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({ key, label: i === 0 ? `Bulan Ini (${formatMonthLabelId(key)})` : formatMonthLabelId(key) });
    }
    sel.innerHTML = [
      ...months.map((m) => `<option value="${escapeHtml(m.key)}">${escapeHtml(m.label)}</option>`),
      '<option value="all">Semua Bulan (All-Time)</option>',
    ].join('');
    if (prev && (prev === 'all' || months.some((m) => m.key === prev))) {
      sel.value = prev;
    } else {
      sel.value = currentKey || months[0].key;
    }
  }

  function updateFinanceCategoryOptions(type) {
    const catSel = document.getElementById('fin-tx-category');
    if (!catSel) return;
    const isApprover = Boolean(financeState.permissions?.isFinanceApprover || serverSession?.isFinanceApprover);
    const list =
      type === 'income'
        ? FINANCE_INCOME_CATEGORIES.filter((c) => isApprover || c !== 'Saldo Awal Kas')
        : FINANCE_EXPENSE_CATEGORIES;
    catSel.innerHTML = list.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  }

  function setFinanceTxType(type) {
    const normalized = type === 'income' ? 'income' : 'expense';
    const hidden = document.getElementById('fin-tx-type');
    const incBtn = document.getElementById('fin-type-income-btn');
    const expBtn = document.getElementById('fin-type-expense-btn');
    if (hidden) hidden.value = normalized;
    if (incBtn) {
      incBtn.className =
        normalized === 'income'
          ? 'fin-type-toggle py-3 px-4 rounded-xl border border-emerald-500/60 bg-emerald-500/15 text-emerald-300 text-sm font-bold transition-all cursor-pointer'
          : 'fin-type-toggle py-3 px-4 rounded-xl border border-white/10 bg-white/[0.03] text-gray-400 hover:text-white text-sm font-bold transition-all cursor-pointer';
    }
    if (expBtn) {
      expBtn.className =
        normalized === 'expense'
          ? 'fin-type-toggle py-3 px-4 rounded-xl border border-rose-500/60 bg-rose-500/15 text-rose-300 text-sm font-bold transition-all cursor-pointer'
          : 'fin-type-toggle py-3 px-4 rounded-xl border border-white/10 bg-white/[0.03] text-gray-400 hover:text-white text-sm font-bold transition-all cursor-pointer';
    }
    updateFinanceCategoryOptions(normalized);
  }

  function updateFinanceAmountPreview() {
    const amtInput = document.getElementById('fin-tx-amount');
    const preview = document.getElementById('fin-tx-amount-preview');
    if (!amtInput || !preview) return;
    const val = Math.max(0, Math.round(Number(amtInput.value) || 0));
    preview.textContent = `Preview: ${formatRupiah(val)}`;
  }

  function openFinanceProofLightbox(src, caption = '') {
    const modal = document.getElementById('finance-proof-lightbox');
    const img = document.getElementById('finance-lightbox-img');
    const cap = document.getElementById('finance-lightbox-caption');
    if (!modal || !img || !src) return;
    img.src = src;
    if (cap) cap.textContent = caption;
    modal.classList.remove('hidden');
  }

  function compressProofImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        reject(new Error('File harus berupa gambar (PNG/JPG/WEBP).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Gambar tidak valid.'));
        img.onload = () => {
          const maxW = 800;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.75));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function setFinanceProofPreview(dataUrl) {
    financeState.proofDataUrl = dataUrl || '';
    const wrap = document.getElementById('fin-tx-proof-preview-wrap');
    const img = document.getElementById('fin-tx-proof-preview');
    const lbl = document.getElementById('fin-tx-dropzone-label');
    if (wrap && img && lbl) {
      if (dataUrl) {
        img.src = dataUrl;
        wrap.classList.remove('hidden');
        lbl.classList.add('hidden');
      } else {
        img.src = '';
        wrap.classList.add('hidden');
        lbl.classList.remove('hidden');
      }
    }
  }

  function openFinanceModal() {
    const modal = document.getElementById('finance-tx-modal');
    if (!modal) return;
    document.getElementById('finance-tx-form')?.reset();
    setFinanceTxType('expense');
    setFinanceProofPreview('');
    updateFinanceAmountPreview();
    const isApprover = Boolean(financeState.permissions?.isFinanceApprover || serverSession?.isFinanceApprover);
    const hint = document.getElementById('fin-tx-submit-hint');
    if (hint) {
      hint.className = isApprover
        ? 'px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-300'
        : 'px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-semibold text-amber-200';
      hint.textContent = isApprover
        ? 'Status saat simpan: Langsung Tercatat (Auto-ACC)'
        : 'Status saat simpan: Terkirim sebagai Pengajuan (Menunggu ACC Founder/Developer)';
    }
    modal.classList.remove('hidden');
  }

  function closeFinanceModal() {
    document.getElementById('finance-tx-modal')?.classList.add('hidden');
  }

  function renderFinanceDashboard(data) {
    if (!data) return;
    financeState = {
      ...financeState,
      ...data,
      proofDataUrl: financeState.proofDataUrl || '',
    };

    const isApprover = Boolean(data.permissions?.isFinanceApprover);
    const roleLabel = data.permissions?.roleLabel || (isApprover ? 'Founder / Developer' : 'Admin');
    const roleBadge = document.getElementById('finance-role-badge');
    if (roleBadge) {
      roleBadge.textContent = isApprover ? `${roleLabel} • Akses Penuh (Auto-ACC)` : `${roleLabel} • Pengajuan Pending ACC`;
      roleBadge.className = isApprover
        ? 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
        : 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 border border-amber-500/30 text-amber-200';
    }

    const exportBtn = document.getElementById('export-finance-csv-btn');
    if (exportBtn) exportBtn.classList.toggle('hidden', !isApprover);

    const summary = data.summary || {};
    const balEl = document.getElementById('fin-stat-balance');
    const incEl = document.getElementById('fin-stat-income');
    const expEl = document.getElementById('fin-stat-expense');
    const penEl = document.getElementById('fin-stat-pending');
    if (balEl) balEl.textContent = formatRupiah(summary.netBalance || 0);
    if (incEl) incEl.textContent = `+${formatRupiah(summary.periodIncome || 0)}`;
    if (expEl) expEl.textContent = `-${formatRupiah(summary.periodExpense || 0)}`;
    if (penEl) penEl.textContent = String(summary.pendingCount || 0);

    const navBadge = document.getElementById('nav-count-finance');
    if (navBadge) {
      const pCount = Number(summary.pendingCount || 0);
      navBadge.textContent = String(pCount);
      navBadge.classList.toggle('hidden', pCount <= 0);
    }

    // Antrian Persetujuan (Khusus Founder & Developer, muncul hanya jika ada pending)
    const pendingSection = document.getElementById('finance-pending-section');
    const pendingList = document.getElementById('finance-pending-list');
    const pendingBadge = document.getElementById('finance-pending-badge');
    const pendingQueue = Array.isArray(data.pendingQueue) ? data.pendingQueue : [];
    if (pendingSection && pendingList) {
      if (isApprover && pendingQueue.length > 0) {
        pendingSection.classList.remove('hidden');
        if (pendingBadge) pendingBadge.textContent = `${pendingQueue.length} Pending`;
        pendingList.innerHTML = pendingQueue
          .map((tx) => {
            const isIncome = tx.type === 'income';
            const amtClass = isIncome ? 'text-emerald-300' : 'text-rose-300';
            const prefix = isIncome ? '+' : '-';
            const proofThumb = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger shrink-0 w-12 h-12 rounded-lg overflow-hidden border border-white/15 bg-black/40 cursor-pointer"><img src="${escapeHtml(tx.proof_image)}" alt="Bukti" class="w-full h-full object-cover" /></button>`
              : `<div class="shrink-0 w-12 h-12 rounded-lg border border-white/10 bg-white/[0.02] flex items-center justify-center text-[10px] text-gray-500">No Foto</div>`;
            return `
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0e0e15] border border-amber-500/25">
                <div class="flex items-start gap-3 min-w-0">
                  ${proofThumb}
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-sm font-bold text-white truncate">${escapeHtml(tx.title)}</span>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-gray-300">${escapeHtml(tx.category)}</span>
                    </div>
                    <div class="text-xs text-gray-400 mt-0.5">Diajukan oleh: <span class="text-gray-200 font-semibold">${escapeHtml(tx.submitted_by_name || '-')}</span>${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                  </div>
                </div>
                <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span class="font-display text-sm font-extrabold ${amtClass}">${prefix}${formatRupiah(tx.amount)}</span>
                  <div class="flex items-center gap-1.5">
                    <button type="button" data-fin-review="${escapeHtml(tx.id)}" data-fin-action="approve" class="fin-review-btn px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-bold text-emerald-300 cursor-pointer">✅ ACC</button>
                    <button type="button" data-fin-review="${escapeHtml(tx.id)}" data-fin-action="reject" class="fin-review-btn px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-bold text-rose-300 cursor-pointer">❌ Tolak</button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');
      } else {
        pendingSection.classList.add('hidden');
        pendingList.innerHTML = '';
      }
    }

    // Tabel Riwayat Buku Kas
    const tbody = document.getElementById('finance-tx-tbody');
    const txCountEl = document.getElementById('finance-tx-count');
    const txs = Array.isArray(data.transactions) ? data.transactions : [];
    if (txCountEl) txCountEl.textContent = `${txs.length} Transaksi`;
    if (tbody) {
      if (txs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-10 text-center text-xs text-gray-500">Belum ada transaksi kas pada periode ini. Klik "+ Catat Transaksi" untuk memulai.</td></tr>`;
      } else {
        tbody.innerHTML = txs
          .map((tx) => {
            const isIncome = tx.type === 'income';
            const amtClass = isIncome ? 'text-emerald-300' : 'text-rose-300';
            const prefix = isIncome ? '+' : '-';
            const dateStr = tx.created_at ? new Date(tx.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
            const statusBadge =
              tx.status === 'approved'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300">Approved</span>'
                : tx.status === 'rejected'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300">Ditolak</span>'
                : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-200">Pending</span>';
            const proofBtn = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-sky-300 cursor-pointer" title="Lihat Bukti">🖼️</button>`
              : '<span class="text-[11px] text-gray-600">—</span>';
            const delBtn = isApprover
              ? `<button type="button" data-fin-delete="${escapeHtml(tx.id)}" class="fin-delete-btn px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold text-rose-300 cursor-pointer" title="Hapus Transaksi">🗑️</button>`
              : '';
            return `
              <tr class="hover:bg-white/[0.02] transition-colors">
                <td class="py-3 pr-3 text-xs text-gray-400 whitespace-nowrap">${escapeHtml(dateStr)}</td>
                <td class="py-3 px-3 min-w-[200px]">
                  <div class="font-semibold text-white">${escapeHtml(tx.title)}</div>
                  <div class="text-[11px] text-gray-400">${escapeHtml(tx.category)}${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                </td>
                <td class="py-3 px-3 text-xs text-gray-300">
                  <div>${escapeHtml(tx.submitted_by_name || '-')}</div>
                  ${tx.approved_by_name ? `<div class="text-[10px] text-emerald-400/80">ACC: ${escapeHtml(tx.approved_by_name)}</div>` : ''}
                </td>
                <td class="py-3 px-3 whitespace-nowrap">${statusBadge}</td>
                <td class="py-3 px-3 text-right font-bold whitespace-nowrap ${amtClass}">${prefix}${formatRupiah(tx.amount)}</td>
                <td class="py-3 pl-3 text-right whitespace-nowrap">
                  <div class="inline-flex items-center gap-1.5">${proofBtn}${delBtn}</div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }

    // Rekap Pengeluaran per Kategori (Progress Bar)
    const breakdownEl = document.getElementById('finance-category-breakdown');
    const breakdown = Array.isArray(summary.categoryBreakdown) ? summary.categoryBreakdown : [];
    if (breakdownEl) {
      if (breakdown.length === 0) {
        breakdownEl.innerHTML = '<div class="text-xs text-gray-500 py-4 text-center">Belum ada pengeluaran approved pada periode ini.</div>';
      } else {
        breakdownEl.innerHTML = breakdown
          .map(
            (item) => `
            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold text-gray-200">${escapeHtml(item.category)}</span>
                <span class="font-bold text-rose-300">${formatRupiah(item.total)} <span class="text-gray-500 font-normal">(${item.percent}%)</span></span>
              </div>
              <div class="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div class="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500" style="width:${Math.max(4, Math.min(100, Number(item.percent) || 0))}%"></div>
              </div>
            </div>
          `
          )
          .join('');
      }
    }

    // Bind dynamic row buttons
    document.querySelectorAll('.fin-proof-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        openFinanceProofLightbox(btn.getAttribute('data-fin-proof'), btn.getAttribute('data-fin-caption') || '');
      });
    });

    document.querySelectorAll('.fin-review-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-fin-review');
        const action = btn.getAttribute('data-fin-action');
        if (!id) return;
        btn.disabled = true;
        try {
          const res = await fetch('/api/finance', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, action, monthFilter: document.getElementById('finance-month-filter')?.value || '' }),
          });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'Gagal memproses transaksi.');
          renderFinanceDashboard(result);
          showToast(result.message || 'Status transaksi diperbarui.');
        } catch (err) {
          showToast(err.message || 'Gagal memproses transaksi.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    document.querySelectorAll('.fin-delete-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-fin-delete');
        if (!id || !window.confirm('Hapus permanen transaksi kas ini?')) return;
        btn.disabled = true;
        try {
          const monthFilter = document.getElementById('finance-month-filter')?.value || '';
          const res = await fetch(`/api/finance?id=${encodeURIComponent(id)}&month=${encodeURIComponent(monthFilter)}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'Gagal menghapus transaksi.');
          renderFinanceDashboard(result);
          showToast(result.message || 'Transaksi dihapus.');
        } catch (err) {
          showToast(err.message || 'Gagal menghapus transaksi.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadFinanceData(monthOverride = '') {
    const sel = document.getElementById('finance-month-filter');
    if (sel && sel.options.length <= 2) {
      populateFinanceMonthOptions(financeState.currentMonthKey);
    }
    const month = monthOverride || sel?.value || '';
    try {
      const res = await fetch(`/api/finance?month=${encodeURIComponent(month)}&t=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Gagal memuat Buku Kas.');
      }
      renderFinanceDashboard(data);
    } catch (err) {
      console.warn('[Finance] Load error:', err?.message || err);
    }
  }

  function exportFinanceCsv() {
    const txs = Array.isArray(financeState.transactions) ? financeState.transactions : [];
    if (txs.length === 0) {
      showToast('Tidak ada data transaksi untuk diekspor.', 'error');
      return;
    }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Tanggal', 'Bulan', 'Tipe', 'Kategori', 'Judul', 'Nominal', 'Status', 'Pengaju', 'Approver', 'Catatan'];
    const rows = txs.map((t) => [
      esc(t.created_at || ''),
      esc(t.month_key || ''),
      esc(t.type === 'income' ? 'Pemasukan' : 'Pengeluaran'),
      esc(t.category || ''),
      esc(t.title || ''),
      esc(t.amount || 0),
      esc(t.status || ''),
      esc(t.submitted_by_name || ''),
      esc(t.approved_by_name || ''),
      esc(t.description || ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `loghorizon-buku-kas-${financeState.monthFilter || getJakartaMonthKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Laporan Buku Kas CSV berhasil diunduh.');
  }

  document.getElementById('finance-month-filter')?.addEventListener('change', (e) => {
    loadFinanceData(e.target.value);
  });
  document.getElementById('open-finance-modal-btn')?.addEventListener('click', openFinanceModal);
  document.getElementById('close-finance-modal-btn')?.addEventListener('click', closeFinanceModal);
  document.getElementById('cancel-finance-modal-btn')?.addEventListener('click', closeFinanceModal);
  document.getElementById('export-finance-csv-btn')?.addEventListener('click', exportFinanceCsv);
  document.getElementById('close-finance-lightbox-btn')?.addEventListener('click', () => {
    document.getElementById('finance-proof-lightbox')?.classList.add('hidden');
  });
  document.getElementById('finance-proof-lightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'finance-proof-lightbox') {
      e.target.classList.add('hidden');
    }
  });
  document.getElementById('fin-type-income-btn')?.addEventListener('click', () => setFinanceTxType('income'));
  document.getElementById('fin-type-expense-btn')?.addEventListener('click', () => setFinanceTxType('expense'));
  document.getElementById('fin-tx-amount')?.addEventListener('input', updateFinanceAmountPreview);
  document.querySelectorAll('.fin-quick-amt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const amtInput = document.getElementById('fin-tx-amount');
      if (!amtInput) return;
      const add = Number(btn.getAttribute('data-fin-quick') || 0);
      amtInput.value = String((Number(amtInput.value) || 0) + add);
      updateFinanceAmountPreview();
    });
  });

  const finDropzone = document.getElementById('fin-tx-dropzone');
  const finFileInput = document.getElementById('fin-tx-proof-file');
  finDropzone?.addEventListener('click', (e) => {
    if (e.target.id === 'fin-tx-proof-clear') return;
    finFileInput?.click();
  });
  finDropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    finDropzone.classList.add('border-emerald-400');
  });
  finDropzone?.addEventListener('dragleave', () => {
    finDropzone.classList.remove('border-emerald-400');
  });
  finDropzone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    finDropzone.classList.remove('border-emerald-400');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressProofImageFile(file);
      setFinanceProofPreview(compressed);
    } catch (err) {
      showToast(err.message || 'Gagal memproses gambar.', 'error');
    }
  });
  finFileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressProofImageFile(file);
      setFinanceProofPreview(compressed);
    } catch (err) {
      showToast(err.message || 'Gagal memproses gambar.', 'error');
    }
  });
  document.getElementById('fin-tx-proof-clear')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (finFileInput) finFileInput.value = '';
    setFinanceProofPreview('');
  });

  document.getElementById('finance-tx-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('submit-finance-tx-btn');
    const payload = {
      type: document.getElementById('fin-tx-type')?.value || 'expense',
      category: document.getElementById('fin-tx-category')?.value || 'Operasional Lainnya',
      title: document.getElementById('fin-tx-title')?.value?.trim() || '',
      amount: Number(document.getElementById('fin-tx-amount')?.value || 0),
      description: document.getElementById('fin-tx-description')?.value?.trim() || '',
      proof_image: financeState.proofDataUrl || '',
      monthFilter: document.getElementById('finance-month-filter')?.value || '',
    };
    if (!payload.title || payload.amount <= 0) {
      showToast('Judul dan nominal transaksi wajib diisi.', 'error');
      return;
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Menyimpan...';
    }
    try {
      const res = await fetch('/api/finance', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.message || 'Gagal menyimpan transaksi.');
      closeFinanceModal();
      renderFinanceDashboard(result);
      showToast(result.message || 'Transaksi berhasil dicatat.');
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan transaksi.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Simpan Transaksi';
      }
    }
  });

  enterDashboard();
      return false;
    }

    if (syncFromInputs) {
      cmsData.server = {
        name: document.getElementById('srv-name').value.trim() || 'LogHorizon City',
        ip: document.getElementById('srv-ip').value.trim() || '95.135.92.147',
        port: Number(document.getElementById('srv-port').value) || 5032,
        discordUrl: document.getElementById('srv-discord').value.trim() || 'https://discord.gg/GHypKuzwf',
        heroVideoActive: Boolean(document.getElementById('srv-video-active').checked),
        heroVideoUrl: document.getElementById('srv-video-url').value.trim(),
      };
      cmsData.announcement = {
        active: Boolean(document.getElementById('ann-active').checked),
        text: document.getElementById('ann-text').value.trim(),
        link: document.getElementById('ann-link').value.trim() || '#cara-main',
      };
      if (document.getElementById('popup-ann-active')) {
        cmsData.popupAnnouncement = {
          ...(cmsData.popupAnnouncement || {}),
          active: Boolean(document.getElementById('popup-ann-active').checked),
          badge: document.getElementById('popup-ann-badge').value || 'PENGUMUMAN PENTING',
          title: document.getElementById('popup-ann-title').value.trim(),
          message: document.getElementById('popup-ann-message').value.trim(),
          ctaText: document.getElementById('popup-ann-cta-text').value.trim(),
          ctaUrl: document.getElementById('popup-ann-cta-url').value.trim(),
          version: cmsData.popupAnnouncement?.version || 1,
        };
      }
      cmsData.downloads = {
        pcClientUrl: document.getElementById('dl-pc-url').value.trim() || '#',
        androidLauncherUrl: document.getElementById('dl-android-url').value.trim() || '#',
        voicePluginUrl: document.getElementById('dl-voice-url').value.trim() || '#',
      };
      cmsData.badsideImport = {
        ...(cmsData.badsideImport || { tracks: ['Gangster', 'Motorcycle Club (MC)', 'Cartel', 'Mafia'] }),
        status: document.getElementById('badside-status').value,
        title: document.getElementById('badside-title').value.trim() || 'Open Import Family & Badside',
        description: document.getElementById('badside-desc').value.trim(),
      };
    }

    const originalHtml = publishBtn ? publishBtn.innerHTML : '';
    if (publishBtn) {
      publishBtn.disabled = true;
      publishBtn.textContent = 'Menyimpan ke Database D1...';
    }

    try {
      const payloadToSave = JSON.parse(JSON.stringify(cmsData));
      delete payloadToSave._updatedAt;

      const res = await fetch('/api/save-cms', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: payloadToSave }),
      });

      const rawText = await res.text();
      let result = null;
      try {
        result = JSON.parse(rawText);
      } catch {
        result = null;
      }

      if (res.status === 401) {
        clearSession();
        // =========================================================================
  // BUKU KAS & TRACKING KEUANGAN OPERASIONAL SERVER
  // =========================================================================
  const FINANCE_INCOME_CATEGORIES = [
    'Donasi & VIP',
    'Sponsorship',
    'Saldo Awal Kas',
    'Operasional Lainnya',
  ];
  const FINANCE_EXPENSE_CATEGORIES = [
    'Sewa VPS & Hosting',
    'Domain & Infrastruktur',
    'Script & Mapping',
    'Event & Hadiah',
    'Promosi & Streamer',
    'Operasional Lainnya',
  ];
  let financeState = {
    monthFilter: '',
    currentMonthKey: getJakartaMonthKey(),
    transactions: [],
    pendingQueue: [],
    summary: {
      netBalance: 0,
      allTimeIncome: 0,
      allTimeExpense: 0,
      periodIncome: 0,
      periodExpense: 0,
      pendingCount: 0,
      categoryBreakdown: [],
    },
    permissions: {
      isFinanceApprover: false,
      isFinanceSubmitter: false,
      roleLabel: '',
    },
    proofDataUrl: '',
  };

  function populateFinanceMonthOptions(currentKey) {
    const sel = document.getElementById('finance-month-filter');
    if (!sel) return;
    const prev = sel.value;
    const months = [];
    const now = new Date();
    for (let i = 0; i < 6; i += 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({ key, label: i === 0 ? `Bulan Ini (${formatMonthLabelId(key)})` : formatMonthLabelId(key) });
    }
    sel.innerHTML = [
      ...months.map((m) => `<option value="${escapeHtml(m.key)}">${escapeHtml(m.label)}</option>`),
      '<option value="all">Semua Bulan (All-Time)</option>',
    ].join('');
    if (prev && (prev === 'all' || months.some((m) => m.key === prev))) {
      sel.value = prev;
    } else {
      sel.value = currentKey || months[0].key;
    }
  }

  function updateFinanceCategoryOptions(type) {
    const catSel = document.getElementById('fin-tx-category');
    if (!catSel) return;
    const isApprover = Boolean(financeState.permissions?.isFinanceApprover || serverSession?.isFinanceApprover);
    const list =
      type === 'income'
        ? FINANCE_INCOME_CATEGORIES.filter((c) => isApprover || c !== 'Saldo Awal Kas')
        : FINANCE_EXPENSE_CATEGORIES;
    catSel.innerHTML = list.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  }

  function setFinanceTxType(type) {
    const normalized = type === 'income' ? 'income' : 'expense';
    const hidden = document.getElementById('fin-tx-type');
    const incBtn = document.getElementById('fin-type-income-btn');
    const expBtn = document.getElementById('fin-type-expense-btn');
    if (hidden) hidden.value = normalized;
    if (incBtn) {
      incBtn.className =
        normalized === 'income'
          ? 'fin-type-toggle py-3 px-4 rounded-xl border border-emerald-500/60 bg-emerald-500/15 text-emerald-300 text-sm font-bold transition-all cursor-pointer'
          : 'fin-type-toggle py-3 px-4 rounded-xl border border-white/10 bg-white/[0.03] text-gray-400 hover:text-white text-sm font-bold transition-all cursor-pointer';
    }
    if (expBtn) {
      expBtn.className =
        normalized === 'expense'
          ? 'fin-type-toggle py-3 px-4 rounded-xl border border-rose-500/60 bg-rose-500/15 text-rose-300 text-sm font-bold transition-all cursor-pointer'
          : 'fin-type-toggle py-3 px-4 rounded-xl border border-white/10 bg-white/[0.03] text-gray-400 hover:text-white text-sm font-bold transition-all cursor-pointer';
    }
    updateFinanceCategoryOptions(normalized);
  }

  function updateFinanceAmountPreview() {
    const amtInput = document.getElementById('fin-tx-amount');
    const preview = document.getElementById('fin-tx-amount-preview');
    if (!amtInput || !preview) return;
    const val = Math.max(0, Math.round(Number(amtInput.value) || 0));
    preview.textContent = `Preview: ${formatRupiah(val)}`;
  }

  function openFinanceProofLightbox(src, caption = '') {
    const modal = document.getElementById('finance-proof-lightbox');
    const img = document.getElementById('finance-lightbox-img');
    const cap = document.getElementById('finance-lightbox-caption');
    if (!modal || !img || !src) return;
    img.src = src;
    if (cap) cap.textContent = caption;
    modal.classList.remove('hidden');
  }

  function compressProofImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        reject(new Error('File harus berupa gambar (PNG/JPG/WEBP).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Gambar tidak valid.'));
        img.onload = () => {
          const maxW = 800;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.75));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function setFinanceProofPreview(dataUrl) {
    financeState.proofDataUrl = dataUrl || '';
    const wrap = document.getElementById('fin-tx-proof-preview-wrap');
    const img = document.getElementById('fin-tx-proof-preview');
    const lbl = document.getElementById('fin-tx-dropzone-label');
    if (wrap && img && lbl) {
      if (dataUrl) {
        img.src = dataUrl;
        wrap.classList.remove('hidden');
        lbl.classList.add('hidden');
      } else {
        img.src = '';
        wrap.classList.add('hidden');
        lbl.classList.remove('hidden');
      }
    }
  }

  function openFinanceModal() {
    const modal = document.getElementById('finance-tx-modal');
    if (!modal) return;
    document.getElementById('finance-tx-form')?.reset();
    setFinanceTxType('expense');
    setFinanceProofPreview('');
    updateFinanceAmountPreview();
    const isApprover = Boolean(financeState.permissions?.isFinanceApprover || serverSession?.isFinanceApprover);
    const hint = document.getElementById('fin-tx-submit-hint');
    if (hint) {
      hint.className = isApprover
        ? 'px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-300'
        : 'px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-semibold text-amber-200';
      hint.textContent = isApprover
        ? 'Status saat simpan: Langsung Tercatat (Auto-ACC)'
        : 'Status saat simpan: Terkirim sebagai Pengajuan (Menunggu ACC Founder/Developer)';
    }
    modal.classList.remove('hidden');
  }

  function closeFinanceModal() {
    document.getElementById('finance-tx-modal')?.classList.add('hidden');
  }

  function renderFinanceDashboard(data) {
    if (!data) return;
    financeState = {
      ...financeState,
      ...data,
      proofDataUrl: financeState.proofDataUrl || '',
    };

    const isApprover = Boolean(data.permissions?.isFinanceApprover);
    const roleLabel = data.permissions?.roleLabel || (isApprover ? 'Founder / Developer' : 'Admin');
    const roleBadge = document.getElementById('finance-role-badge');
    if (roleBadge) {
      roleBadge.textContent = isApprover ? `${roleLabel} • Akses Penuh (Auto-ACC)` : `${roleLabel} • Pengajuan Pending ACC`;
      roleBadge.className = isApprover
        ? 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
        : 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 border border-amber-500/30 text-amber-200';
    }

    const exportBtn = document.getElementById('export-finance-csv-btn');
    if (exportBtn) exportBtn.classList.toggle('hidden', !isApprover);

    const summary = data.summary || {};
    const balEl = document.getElementById('fin-stat-balance');
    const incEl = document.getElementById('fin-stat-income');
    const expEl = document.getElementById('fin-stat-expense');
    const penEl = document.getElementById('fin-stat-pending');
    if (balEl) balEl.textContent = formatRupiah(summary.netBalance || 0);
    if (incEl) incEl.textContent = `+${formatRupiah(summary.periodIncome || 0)}`;
    if (expEl) expEl.textContent = `-${formatRupiah(summary.periodExpense || 0)}`;
    if (penEl) penEl.textContent = String(summary.pendingCount || 0);

    const navBadge = document.getElementById('nav-count-finance');
    if (navBadge) {
      const pCount = Number(summary.pendingCount || 0);
      navBadge.textContent = String(pCount);
      navBadge.classList.toggle('hidden', pCount <= 0);
    }

    // Antrian Persetujuan (Khusus Founder & Developer, muncul hanya jika ada pending)
    const pendingSection = document.getElementById('finance-pending-section');
    const pendingList = document.getElementById('finance-pending-list');
    const pendingBadge = document.getElementById('finance-pending-badge');
    const pendingQueue = Array.isArray(data.pendingQueue) ? data.pendingQueue : [];
    if (pendingSection && pendingList) {
      if (isApprover && pendingQueue.length > 0) {
        pendingSection.classList.remove('hidden');
        if (pendingBadge) pendingBadge.textContent = `${pendingQueue.length} Pending`;
        pendingList.innerHTML = pendingQueue
          .map((tx) => {
            const isIncome = tx.type === 'income';
            const amtClass = isIncome ? 'text-emerald-300' : 'text-rose-300';
            const prefix = isIncome ? '+' : '-';
            const proofThumb = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger shrink-0 w-12 h-12 rounded-lg overflow-hidden border border-white/15 bg-black/40 cursor-pointer"><img src="${escapeHtml(tx.proof_image)}" alt="Bukti" class="w-full h-full object-cover" /></button>`
              : `<div class="shrink-0 w-12 h-12 rounded-lg border border-white/10 bg-white/[0.02] flex items-center justify-center text-[10px] text-gray-500">No Foto</div>`;
            return `
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0e0e15] border border-amber-500/25">
                <div class="flex items-start gap-3 min-w-0">
                  ${proofThumb}
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-sm font-bold text-white truncate">${escapeHtml(tx.title)}</span>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-gray-300">${escapeHtml(tx.category)}</span>
                    </div>
                    <div class="text-xs text-gray-400 mt-0.5">Diajukan oleh: <span class="text-gray-200 font-semibold">${escapeHtml(tx.submitted_by_name || '-')}</span>${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                  </div>
                </div>
                <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span class="font-display text-sm font-extrabold ${amtClass}">${prefix}${formatRupiah(tx.amount)}</span>
                  <div class="flex items-center gap-1.5">
                    <button type="button" data-fin-review="${escapeHtml(tx.id)}" data-fin-action="approve" class="fin-review-btn px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-bold text-emerald-300 cursor-pointer">✅ ACC</button>
                    <button type="button" data-fin-review="${escapeHtml(tx.id)}" data-fin-action="reject" class="fin-review-btn px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-bold text-rose-300 cursor-pointer">❌ Tolak</button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');
      } else {
        pendingSection.classList.add('hidden');
        pendingList.innerHTML = '';
      }
    }

    // Tabel Riwayat Buku Kas
    const tbody = document.getElementById('finance-tx-tbody');
    const txCountEl = document.getElementById('finance-tx-count');
    const txs = Array.isArray(data.transactions) ? data.transactions : [];
    if (txCountEl) txCountEl.textContent = `${txs.length} Transaksi`;
    if (tbody) {
      if (txs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-10 text-center text-xs text-gray-500">Belum ada transaksi kas pada periode ini. Klik "+ Catat Transaksi" untuk memulai.</td></tr>`;
      } else {
        tbody.innerHTML = txs
          .map((tx) => {
            const isIncome = tx.type === 'income';
            const amtClass = isIncome ? 'text-emerald-300' : 'text-rose-300';
            const prefix = isIncome ? '+' : '-';
            const dateStr = tx.created_at ? new Date(tx.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
            const statusBadge =
              tx.status === 'approved'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300">Approved</span>'
                : tx.status === 'rejected'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300">Ditolak</span>'
                : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-200">Pending</span>';
            const proofBtn = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-sky-300 cursor-pointer" title="Lihat Bukti">🖼️</button>`
              : '<span class="text-[11px] text-gray-600">—</span>';
            const delBtn = isApprover
              ? `<button type="button" data-fin-delete="${escapeHtml(tx.id)}" class="fin-delete-btn px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold text-rose-300 cursor-pointer" title="Hapus Transaksi">🗑️</button>`
              : '';
            return `
              <tr class="hover:bg-white/[0.02] transition-colors">
                <td class="py-3 pr-3 text-xs text-gray-400 whitespace-nowrap">${escapeHtml(dateStr)}</td>
                <td class="py-3 px-3 min-w-[200px]">
                  <div class="font-semibold text-white">${escapeHtml(tx.title)}</div>
                  <div class="text-[11px] text-gray-400">${escapeHtml(tx.category)}${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                </td>
                <td class="py-3 px-3 text-xs text-gray-300">
                  <div>${escapeHtml(tx.submitted_by_name || '-')}</div>
                  ${tx.approved_by_name ? `<div class="text-[10px] text-emerald-400/80">ACC: ${escapeHtml(tx.approved_by_name)}</div>` : ''}
                </td>
                <td class="py-3 px-3 whitespace-nowrap">${statusBadge}</td>
                <td class="py-3 px-3 text-right font-bold whitespace-nowrap ${amtClass}">${prefix}${formatRupiah(tx.amount)}</td>
                <td class="py-3 pl-3 text-right whitespace-nowrap">
                  <div class="inline-flex items-center gap-1.5">${proofBtn}${delBtn}</div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }

    // Rekap Pengeluaran per Kategori (Progress Bar)
    const breakdownEl = document.getElementById('finance-category-breakdown');
    const breakdown = Array.isArray(summary.categoryBreakdown) ? summary.categoryBreakdown : [];
    if (breakdownEl) {
      if (breakdown.length === 0) {
        breakdownEl.innerHTML = '<div class="text-xs text-gray-500 py-4 text-center">Belum ada pengeluaran approved pada periode ini.</div>';
      } else {
        breakdownEl.innerHTML = breakdown
          .map(
            (item) => `
            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold text-gray-200">${escapeHtml(item.category)}</span>
                <span class="font-bold text-rose-300">${formatRupiah(item.total)} <span class="text-gray-500 font-normal">(${item.percent}%)</span></span>
              </div>
              <div class="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div class="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500" style="width:${Math.max(4, Math.min(100, Number(item.percent) || 0))}%"></div>
              </div>
            </div>
          `
          )
          .join('');
      }
    }

    // Bind dynamic row buttons
    document.querySelectorAll('.fin-proof-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        openFinanceProofLightbox(btn.getAttribute('data-fin-proof'), btn.getAttribute('data-fin-caption') || '');
      });
    });

    document.querySelectorAll('.fin-review-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-fin-review');
        const action = btn.getAttribute('data-fin-action');
        if (!id) return;
        btn.disabled = true;
        try {
          const res = await fetch('/api/finance', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, action, monthFilter: document.getElementById('finance-month-filter')?.value || '' }),
          });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'Gagal memproses transaksi.');
          renderFinanceDashboard(result);
          showToast(result.message || 'Status transaksi diperbarui.');
        } catch (err) {
          showToast(err.message || 'Gagal memproses transaksi.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    document.querySelectorAll('.fin-delete-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-fin-delete');
        if (!id || !window.confirm('Hapus permanen transaksi kas ini?')) return;
        btn.disabled = true;
        try {
          const monthFilter = document.getElementById('finance-month-filter')?.value || '';
          const res = await fetch(`/api/finance?id=${encodeURIComponent(id)}&month=${encodeURIComponent(monthFilter)}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'Gagal menghapus transaksi.');
          renderFinanceDashboard(result);
          showToast(result.message || 'Transaksi dihapus.');
        } catch (err) {
          showToast(err.message || 'Gagal menghapus transaksi.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadFinanceData(monthOverride = '') {
    const sel = document.getElementById('finance-month-filter');
    if (sel && sel.options.length <= 2) {
      populateFinanceMonthOptions(financeState.currentMonthKey);
    }
    const month = monthOverride || sel?.value || '';
    try {
      const res = await fetch(`/api/finance?month=${encodeURIComponent(month)}&t=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Gagal memuat Buku Kas.');
      }
      renderFinanceDashboard(data);
    } catch (err) {
      console.warn('[Finance] Load error:', err?.message || err);
    }
  }

  function exportFinanceCsv() {
    const txs = Array.isArray(financeState.transactions) ? financeState.transactions : [];
    if (txs.length === 0) {
      showToast('Tidak ada data transaksi untuk diekspor.', 'error');
      return;
    }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Tanggal', 'Bulan', 'Tipe', 'Kategori', 'Judul', 'Nominal', 'Status', 'Pengaju', 'Approver', 'Catatan'];
    const rows = txs.map((t) => [
      esc(t.created_at || ''),
      esc(t.month_key || ''),
      esc(t.type === 'income' ? 'Pemasukan' : 'Pengeluaran'),
      esc(t.category || ''),
      esc(t.title || ''),
      esc(t.amount || 0),
      esc(t.status || ''),
      esc(t.submitted_by_name || ''),
      esc(t.approved_by_name || ''),
      esc(t.description || ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `loghorizon-buku-kas-${financeState.monthFilter || getJakartaMonthKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Laporan Buku Kas CSV berhasil diunduh.');
  }

  document.getElementById('finance-month-filter')?.addEventListener('change', (e) => {
    loadFinanceData(e.target.value);
  });
  document.getElementById('open-finance-modal-btn')?.addEventListener('click', openFinanceModal);
  document.getElementById('close-finance-modal-btn')?.addEventListener('click', closeFinanceModal);
  document.getElementById('cancel-finance-modal-btn')?.addEventListener('click', closeFinanceModal);
  document.getElementById('export-finance-csv-btn')?.addEventListener('click', exportFinanceCsv);
  document.getElementById('close-finance-lightbox-btn')?.addEventListener('click', () => {
    document.getElementById('finance-proof-lightbox')?.classList.add('hidden');
  });
  document.getElementById('finance-proof-lightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'finance-proof-lightbox') {
      e.target.classList.add('hidden');
    }
  });
  document.getElementById('fin-type-income-btn')?.addEventListener('click', () => setFinanceTxType('income'));
  document.getElementById('fin-type-expense-btn')?.addEventListener('click', () => setFinanceTxType('expense'));
  document.getElementById('fin-tx-amount')?.addEventListener('input', updateFinanceAmountPreview);
  document.querySelectorAll('.fin-quick-amt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const amtInput = document.getElementById('fin-tx-amount');
      if (!amtInput) return;
      const add = Number(btn.getAttribute('data-fin-quick') || 0);
      amtInput.value = String((Number(amtInput.value) || 0) + add);
      updateFinanceAmountPreview();
    });
  });

  const finDropzone = document.getElementById('fin-tx-dropzone');
  const finFileInput = document.getElementById('fin-tx-proof-file');
  finDropzone?.addEventListener('click', (e) => {
    if (e.target.id === 'fin-tx-proof-clear') return;
    finFileInput?.click();
  });
  finDropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    finDropzone.classList.add('border-emerald-400');
  });
  finDropzone?.addEventListener('dragleave', () => {
    finDropzone.classList.remove('border-emerald-400');
  });
  finDropzone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    finDropzone.classList.remove('border-emerald-400');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressProofImageFile(file);
      setFinanceProofPreview(compressed);
    } catch (err) {
      showToast(err.message || 'Gagal memproses gambar.', 'error');
    }
  });
  finFileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressProofImageFile(file);
      setFinanceProofPreview(compressed);
    } catch (err) {
      showToast(err.message || 'Gagal memproses gambar.', 'error');
    }
  });
  document.getElementById('fin-tx-proof-clear')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (finFileInput) finFileInput.value = '';
    setFinanceProofPreview('');
  });

  document.getElementById('finance-tx-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('submit-finance-tx-btn');
    const payload = {
      type: document.getElementById('fin-tx-type')?.value || 'expense',
      category: document.getElementById('fin-tx-category')?.value || 'Operasional Lainnya',
      title: document.getElementById('fin-tx-title')?.value?.trim() || '',
      amount: Number(document.getElementById('fin-tx-amount')?.value || 0),
      description: document.getElementById('fin-tx-description')?.value?.trim() || '',
      proof_image: financeState.proofDataUrl || '',
      monthFilter: document.getElementById('finance-month-filter')?.value || '',
    };
    if (!payload.title || payload.amount <= 0) {
      showToast('Judul dan nominal transaksi wajib diisi.', 'error');
      return;
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Menyimpan...';
    }
    try {
      const res = await fetch('/api/finance', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.message || 'Gagal menyimpan transaksi.');
      closeFinanceModal();
      renderFinanceDashboard(result);
      showToast(result.message || 'Transaksi berhasil dicatat.');
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan transaksi.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Simpan Transaksi';
      }
    }
  });

  enterDashboard();
        throw new Error((result && result.message) || 'Sesi berakhir. Silakan login ulang.');
      }

      if (!res.ok || !result || !result.success) {
        throw new Error((result && result.message) || `Gagal menyimpan data CMS (HTTP ${res.status}).`);
      }

      setDirty(false);
      try { localStorage.setItem('lh_cms_last_published', String(Date.now())); } catch {}
      if (cmsSyncChannel) {
        cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: result._updatedAt || Date.now() });
      }
      await loadCmsData();
      const successMsg = 'Berhasil tersimpan ke Database D1 & langsung Live!';
      showBanner('success', successMsg);
      showToast(successMsg, 'success');
      return true;
    } catch (err) {
      const errMsg = err.message || 'Gagal menyimpan perubahan ke Database D1.';
      lastSaveError = errMsg;
      showBanner('error', errMsg);
      showToast(errMsg, 'error');
      return false;
    } finally {
      if (publishBtn) {
        publishBtn.disabled = false;
        publishBtn.innerHTML = originalHtml;
      }
    }
  }

  if (publishBtn) {
    publishBtn.addEventListener('click', () => saveAndPublishCms(true));
  }
  document.getElementById('bottom-publish-btn')?.addEventListener('click', () => saveAndPublishCms(true));

  document.getElementById('popup-ann-republish-btn')?.addEventListener('click', async () => {
    const activeEl = document.getElementById('popup-ann-active');
    if (activeEl) activeEl.checked = true;
    cmsData.popupAnnouncement = {
      ...(cmsData.popupAnnouncement || {}),
      active: true,
      badge: document.getElementById('popup-ann-badge')?.value || 'PENGUMUMAN PENTING',
      title: document.getElementById('popup-ann-title')?.value.trim() || '',
      message: document.getElementById('popup-ann-message')?.value.trim() || '',
      ctaText: document.getElementById('popup-ann-cta-text')?.value.trim() || '',
      ctaUrl: document.getElementById('popup-ann-cta-url')?.value.trim() || '',
      version: Date.now(),
    };
    const ok = await saveAndPublishCms(true);
    if (ok) {
      showToast('Popup Announcement dipublikasikan & akan muncul ke seluruh pengunjung!');
    }
  });

  // =========================================================================
  // AI CMS COPILOT (WITH PREVIEW SUMMARY BEFORE APPLY)
  // =========================================================================
  const aiForm = document.getElementById('ai-copilot-form');
  const aiInput = document.getElementById('ai-copilot-input');
  const aiSubmit = document.getElementById('ai-copilot-submit');
  const aiLog = document.getElementById('ai-copilot-log');
  const aiMessages = document.getElementById('ai-copilot-messages');
  const aiPreview = document.getElementById('ai-copilot-preview');
  const aiPreviewDiff = document.getElementById('ai-copilot-preview-diff');
  const aiPreviewCount = document.getElementById('ai-copilot-diff-count');
  const aiApplyBtn = document.getElementById('ai-apply-publish-btn');
  const aiCancelBtn = document.getElementById('ai-cancel-preview-btn');

  const aiChatHistory = [];

  function formatAiMessageHtml(text) {
    const escaped = escapeHtml(text || '');
    return escaped
      .split(/\r?\n/)
      .map((rawLine) => {
        let line = rawLine
          .replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong class="text-white font-semibold">$1</strong>')
          .replace(/\*\*([^*\n]+)\*\*/g, '<strong class="text-white font-semibold">$1</strong>')
          .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em class="text-indigo-200 italic">$2</em>')
          .replace(/^\s*#{1,6}\s+(.*)$/, '<div class="font-display font-bold text-white text-sm mt-1">$1</div>');
        line = line.replace(/\*{2,}/g, '');

        const bulletMatch = line.match(/^\s*(?:\*|-|•)\s+(.*)$/);
        if (bulletMatch) {
          return `<div class="flex items-start gap-2 my-0.5"><span class="text-indigo-400 font-bold shrink-0">•</span><span>${bulletMatch[1]}</span></div>`;
        }
        const numMatch = line.match(/^\s*(\d+\.)\s+(.*)$/);
        if (numMatch) {
          return `<div class="flex items-start gap-2 my-0.5"><span class="text-amber-300 font-bold shrink-0">${numMatch[1]}</span><span>${numMatch[2]}</span></div>`;
        }
        return line;
      })
      .join('<br>')
      .replace(/(?:<br>){3,}/g, '<br><br>');
  }

  function appendAiMessage(role, text, meta = {}) {
    if (!aiMessages) return;
    aiMessages.classList.remove('hidden');
    const isUser = role === 'user';
    const bubble = document.createElement('div');
    bubble.className = isUser
      ? 'ml-auto max-w-[85%] rounded-xl bg-indigo-600/30 border border-indigo-500/40 px-3.5 py-2.5 text-xs sm:text-sm text-white'
      : 'mr-auto max-w-[90%] rounded-xl bg-black/50 border border-white/10 px-3.5 py-2.5 text-xs sm:text-sm text-gray-200 leading-relaxed';
    const badgeHtml =
      !isUser && meta.providerBadge
        ? `<span class="ml-2 px-2 py-0.5 rounded-full text-[9px] font-semibold bg-fuchsia-500/15 text-fuchsia-200 border border-fuchsia-400/30">${escapeHtml(meta.providerBadge)}</span>`
        : '';
    const feedbackHtml =
      !isUser && meta.logId
        ? `<div class="mt-2 pt-1.5 border-t border-white/10 flex items-center gap-2 text-[10px] text-gray-400">
            <span>Bantu AI belajar:</span>
            <button type="button" class="ai-fb-btn px-2 py-0.5 rounded bg-white/5 hover:bg-emerald-500/20 border border-white/10 cursor-pointer" data-log-id="${meta.logId}" data-helpful="1">👍</button>
            <button type="button" class="ai-fb-btn px-2 py-0.5 rounded bg-white/5 hover:bg-rose-500/20 border border-white/10 cursor-pointer" data-log-id="${meta.logId}" data-helpful="0">👎</button>
          </div>`
        : '';
    const renderedContent = isUser ? escapeHtml(text) : formatAiMessageHtml(text);
    bubble.innerHTML = `<div class="text-[10px] font-bold uppercase tracking-wider mb-1 flex flex-wrap items-center ${isUser ? 'text-indigo-300' : 'text-purple-300'}"><span>${isUser ? 'Admin' : 'LogHorizon AI Copilot'}</span>${badgeHtml}</div><div>${renderedContent}</div>${feedbackHtml}`;
    if (!isUser && meta.logId) {
      bubble.querySelectorAll('.ai-fb-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const logId = Number(btn.getAttribute('data-log-id'));
          const helpful = btn.getAttribute('data-helpful') === '1';
          try {
            await fetch('/api/ai-memory', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'feedback', logId, helpful }),
            });
            btn.parentElement.innerHTML = helpful
              ? '<span class="text-emerald-300">✓ Terima kasih! Disimpan sebagai referensi baik.</span>'
              : '<span class="text-amber-300">✓ Feedback dicatat untuk perbaikan AI.</span>';
          } catch {}
        });
      });
    }
    aiMessages.appendChild(bubble);
    aiMessages.scrollTop = aiMessages.scrollHeight;
  }

  function generateDetailedChangeSummary(oldData, newData) {
    const diffs = [];
    const oldSrv = oldData.server || {};
    const newSrv = newData.server || {};

    if (oldSrv.name !== newSrv.name) diffs.push(`Nama Server: "${oldSrv.name || '-'}" → "${newSrv.name || '-'}"`);
    if (oldSrv.ip !== newSrv.ip || Number(oldSrv.port) !== Number(newSrv.port)) {
      diffs.push(`IP & Port Server: ${oldSrv.ip || '-'}:${oldSrv.port || '-'} → ${newSrv.ip || '-'}:${newSrv.port || '-'}`);
    }
    if (oldSrv.discordUrl !== newSrv.discordUrl) diffs.push(`Link Discord: ${oldSrv.discordUrl || '-'} → ${newSrv.discordUrl || '-'}`);
    if (Boolean(oldSrv.heroVideoActive) !== Boolean(newSrv.heroVideoActive)) {
      diffs.push(`Video Background Hero: ${oldSrv.heroVideoActive ? 'Aktif' : 'Nonaktif'} → ${newSrv.heroVideoActive ? 'Aktif' : 'Nonaktif'}`);
    }
    if ((oldSrv.heroVideoUrl || '') !== (newSrv.heroVideoUrl || '')) {
      diffs.push(`URL Video Hero: ${oldSrv.heroVideoUrl || '-'} → ${newSrv.heroVideoUrl || '-'}`);
    }

    const oldAnn = oldData.announcement || {};
    const newAnn = newData.announcement || {};
    if (Boolean(oldAnn.active) !== Boolean(newAnn.active)) {
      diffs.push(`Status Banner Pengumuman: ${oldAnn.active ? 'Aktif' : 'Nonaktif'} → ${newAnn.active ? 'Aktif' : 'Nonaktif'}`);
    }
    if ((oldAnn.text || '') !== (newAnn.text || '')) {
      diffs.push(`Banner Pengumuman: "${oldAnn.text || '-'}" → "${newAnn.text || '-'}"`);
    }
    if ((oldAnn.link || '') !== (newAnn.link || '')) {
      diffs.push(`Link Pengumuman: ${oldAnn.link || '-'} → ${newAnn.link || '-'}`);
    }

    const oldPop = oldData.popupAnnouncement || {};
    const newPop = newData.popupAnnouncement || {};
    if (Boolean(oldPop.active) !== Boolean(newPop.active)) {
      diffs.push(`Status Popup Announcement: ${oldPop.active ? 'Aktif' : 'Nonaktif'} → ${newPop.active ? 'Aktif' : 'Nonaktif'}`);
    }
    if ((oldPop.title || '') !== (newPop.title || '')) {
      diffs.push(`Judul Popup Announcement: "${oldPop.title || '-'}" → "${newPop.title || '-'}"`);
    }
    if ((oldPop.message || '') !== (newPop.message || '')) {
      diffs.push(`Isi Popup Announcement: "${oldPop.message || '-'}" → "${newPop.message || '-'}"`);
    }

    const oldDl = oldData.downloads || {};
    const newDl = newData.downloads || {};
    if ((oldDl.pcClientUrl || '') !== (newDl.pcClientUrl || '')) diffs.push(`Link SA-MP PC: ${oldDl.pcClientUrl || '-'} → ${newDl.pcClientUrl || '-'}`);
    if ((oldDl.androidLauncherUrl || '') !== (newDl.androidLauncherUrl || '')) diffs.push(`Link SA-MP Android: ${oldDl.androidLauncherUrl || '-'} → ${newDl.androidLauncherUrl || '-'}`);
    if ((oldDl.voicePluginUrl || '') !== (newDl.voicePluginUrl || '')) diffs.push(`Link SA-MP Voice: ${oldDl.voicePluginUrl || '-'} → ${newDl.voicePluginUrl || '-'}`);

    // Katalog Kendaraan
    const oldVehicles = Array.isArray(oldData.vehicles) ? oldData.vehicles : [];
    const newVehicles = Array.isArray(newData.vehicles) ? newData.vehicles : [];
    newVehicles.forEach((nv) => {
      const ov = oldVehicles.find((v) => (nv.id && v.id === nv.id) || v.name === nv.name);
      if (!ov) {
        diffs.push(`+ Tambah Kendaraan: ${nv.name} (${nv.category}, ${formatRupiah(nv.price)})`);
        return;
      }
      const vehChanges = [];
      if (Number(ov.price) !== Number(nv.price)) {
        vehChanges.push(`Harga ${formatRupiah(ov.price)} → ${formatRupiah(nv.price)}`);
      }
      const oldSlot = formatVehicleSlot(ov);
      const newSlot = formatVehicleSlot(nv);
      if (oldSlot !== newSlot) {
        vehChanges.push(`Slot ${oldSlot} → ${newSlot}`);
      }
      if (ov.category !== nv.category) {
        vehChanges.push(`Kategori ${ov.category} → ${nv.category}`);
      }
      if (vehChanges.length > 0) {
        diffs.push(`${nv.name}: ${vehChanges.join(' | ')}`);
      }
    });
    oldVehicles.forEach((ov) => {
      const stillExists = newVehicles.some((nv) => (ov.id && nv.id === ov.id) || nv.name === ov.name);
      if (!stillExists) diffs.push(`- Hapus Kendaraan: ${ov.name}`);
    });

    // Badside Import & Factions
    const oldBad = oldData.badsideImport || {};
    const newBad = newData.badsideImport || {};
    if (oldBad.status !== newBad.status) {
      diffs.push(`Import Family & Badside: ${oldBad.status || '-'} → ${newBad.status || '-'}`);
    }
    if ((oldBad.title || '') !== (newBad.title || '')) {
      diffs.push(`Judul Badside: "${oldBad.title || '-'}" → "${newBad.title || '-'}"`);
    }

    const oldFactions = Array.isArray(oldData.factions) ? oldData.factions : [];
    const newFactions = Array.isArray(newData.factions) ? newData.factions : [];
    newFactions.forEach((nf) => {
      const of = oldFactions.find((f) => (nf.id && f.id === nf.id) || f.name === nf.name);
      if (!of) {
        diffs.push(`+ Tambah Faction: ${nf.name} (${nf.status})`);
        return;
      }
      const fChanges = [];
      if (of.status !== nf.status) fChanges.push(`${of.status} → ${nf.status}`);
      if ((of.quota || '') !== (nf.quota || '')) fChanges.push(`Kuota "${of.quota || '-'}" → "${nf.quota || '-'}"`);
      if (fChanges.length > 0) diffs.push(`${nf.name}: ${fChanges.join(' | ')}`);
    });
    oldFactions.forEach((of) => {
      if (!newFactions.some((nf) => (of.id && nf.id === of.id) || nf.name === of.name)) {
        diffs.push(`- Hapus Faction: ${of.name}`);
      }
    });

    // Tim Staff
    const oldStaff = Array.isArray(oldData.staff) ? oldData.staff : [];
    const newStaff = Array.isArray(newData.staff) ? newData.staff : [];
    const matchStaffSlot = (a, b) =>
      (a.division || 'Staff & Helper') === (b.division || 'Staff & Helper') &&
      ((a.discordId && b.discordId && String(a.discordId) === String(b.discordId)) || a.name === b.name);
    newStaff.forEach((ns) => {
      const os = oldStaff.find((s) => matchStaffSlot(s, ns));
      if (!os) {
        diffs.push(`+ Tambah Staff: ${ns.name} (${ns.division} - ${ns.role})`);
      } else if (os.role !== ns.role || os.division !== ns.division || (os.discordId || '') !== (ns.discordId || '')) {
        diffs.push(`Staff ${ns.name}: ${os.division}/${os.role} → ${ns.division}/${ns.role}`);
      }
    });
    oldStaff.forEach((os) => {
      if (!newStaff.some((ns) => matchStaffSlot(os, ns))) {
        diffs.push(`- Hapus Staff: ${os.name} (${os.division})`);
      }
    });

    // Peraturan & Kamus RP
    const ruleGroups = [
      { key: 'cityRules', label: 'City Rules' },
      { key: 'criminalRules', label: 'Kriminal Rules' },
      { key: 'rpGlossary', label: 'Kamus RP' },
    ];
    ruleGroups.forEach(({ key, label }) => {
      const oldList = Array.isArray(oldData.rules?.[key]) ? oldData.rules[key] : [];
      const newList = Array.isArray(newData.rules?.[key]) ? newData.rules[key] : [];
      newList.forEach((nr) => {
        const or = oldList.find((r) => r.title === nr.title || (nr.code && r.code === nr.code));
        if (!or) {
          diffs.push(`+ Tambah ${label}: ${nr.title}`);
        } else if (or.description !== nr.description || or.title !== nr.title) {
          diffs.push(`Ubah ${label} "${nr.title}": deskripsi diperbarui`);
        }
      });
      oldList.forEach((or) => {
        if (!newList.some((nr) => nr.title === or.title || (or.code && nr.code === or.code))) {
          diffs.push(`- Hapus ${label}: ${or.title}`);
        }
      });
    });

    // Galeri & FAQ
    const oldGal = Array.isArray(oldData.gallery) ? oldData.gallery : [];
    const newGal = Array.isArray(newData.gallery) ? newData.gallery : [];
    newGal.forEach((ng) => {
      const og = oldGal.find((g) => g.title === ng.title);
      if (!og) diffs.push(`+ Tambah Galeri: ${ng.title}`);
      else if (og.caption !== ng.caption || og.image !== ng.image) diffs.push(`Ubah Galeri "${ng.title}"`);
    });
    oldGal.forEach((og) => {
      if (!newGal.some((ng) => ng.title === og.title)) diffs.push(`- Hapus Galeri: ${og.title}`);
    });

    const oldFaq = Array.isArray(oldData.faq) ? oldData.faq : [];
    const newFaq = Array.isArray(newData.faq) ? newData.faq : [];
    newFaq.forEach((nf) => {
      const of = oldFaq.find((f) => f.question === nf.question);
      if (!of) diffs.push(`+ Tambah FAQ: ${nf.question}`);
      else if (of.answer !== nf.answer) diffs.push(`Ubah Jawaban FAQ: "${nf.question}"`);
    });
    oldFaq.forEach((of) => {
      if (!newFaq.some((nf) => nf.question === of.question)) diffs.push(`- Hapus FAQ: ${of.question}`);
    });

    const oldUsers = Array.isArray(oldData.discordUsers) ? oldData.discordUsers : [];
    const newUsers = Array.isArray(newData.discordUsers) ? newData.discordUsers : [];
    newUsers.forEach((nu) => {
      const ou = oldUsers.find((u) => String(u.id) === String(nu.id));
      if (!ou) diffs.push(`+ Tambah User Discord: ${nu.username} (ID: ${nu.id}) → ${nu.role}`);
      else if (ou.role !== nu.role) diffs.push(`Role Discord ${nu.username} (${nu.id}): ${ou.role} → ${nu.role}`);
    });

    const oldSpenders = Array.isArray(oldData.topSpenders) ? oldData.topSpenders : [];
    const newSpenders = Array.isArray(newData.topSpenders) ? newData.topSpenders : [];
    newSpenders.forEach((ns) => {
      const os = oldSpenders.find((s) => String(s.nama_ic || '').toLowerCase() === String(ns.nama_ic || '').toLowerCase() && (s.periode || 'monthly') === (ns.periode || 'monthly'));
      if (!os) {
        diffs.push(`+ Tambah Top Spender (${ns.periode || 'monthly'}): ${ns.nama_ic} (Rp ${Number(ns.total_donasi || 0).toLocaleString('id-ID')}, Badge: ${ns.badge_title || 'Royal Donatur'})`);
      } else if (Number(os.total_donasi) !== Number(ns.total_donasi) || (os.badge_title || '') !== (ns.badge_title || '') || Boolean(os.is_anonymous) !== Boolean(ns.is_anonymous)) {
        diffs.push(`Update Top Spender ${ns.nama_ic} (${ns.periode || 'monthly'}): Rp ${Number(os.total_donasi || 0).toLocaleString('id-ID')} → Rp ${Number(ns.total_donasi || 0).toLocaleString('id-ID')} | Badge: ${ns.badge_title || '-'}`);
      }
    });
    oldSpenders.forEach((os) => {
      if (!newSpenders.some((ns) => String(ns.nama_ic || '').toLowerCase() === String(os.nama_ic || '').toLowerCase() && (ns.periode || 'monthly') === (os.periode || 'monthly'))) {
        diffs.push(`- Hapus Top Spender: ${os.nama_ic} (${os.periode || 'monthly'})`);
      }
    });

    return diffs;
  }

  function applyPatchOperationsLocally(baseData, operations) {
    const next = JSON.parse(JSON.stringify(baseData || {}));
    if (!Array.isArray(operations)) return next;
    for (const op of operations) {
      if (!op || !op.action) continue;
      if (op.action === 'set_all_vehicle_price' && Array.isArray(next.vehicles)) {
        const price = Number(op.price);
        if (Number.isFinite(price) && price >= 0) {
          next.vehicles = next.vehicles.map((v) => ({
            ...v,
            price: getOfficialVehiclePrice(v.category, v.maxSlot, v.isUnlimited) ?? price,
          }));
        }
      } else if (op.action === 'reset_all_slots' && Array.isArray(next.vehicles)) {
        next.vehicles = next.vehicles.map((v) => ({ ...v, sold: 0 }));
      } else if (op.action === 'update_vehicle' && Array.isArray(next.vehicles) && op.name) {
        const target = String(op.name).toLowerCase();
        next.vehicles = next.vehicles.map((v) => {
          const vn = String(v.name || '').toLowerCase();
          if (vn === target || vn.includes(target) || target.includes(vn)) {
            const u = { ...v };
            if (op.price !== undefined && Number.isFinite(Number(op.price))) u.price = Number(op.price);
            if (op.sold !== undefined && Number.isFinite(Number(op.sold))) u.sold = Math.max(0, Number(op.sold));
            if (op.maxSlot !== undefined) {
              const maxSlot = Number(op.maxSlot);
              u.maxSlot = op.maxSlot === null || op.maxSlot === '' || !Number.isFinite(maxSlot) || maxSlot <= 0
                ? -1
                : Math.max(1, maxSlot);
              u.isUnlimited = u.maxSlot <= 0;
            }
            if (op.isUnlimited === true) {
              u.isUnlimited = true;
              u.maxSlot = -1;
            }
            if (op.category) u.category = String(op.category);
            u.price = getOfficialVehiclePrice(u.category, u.maxSlot, u.isUnlimited) ?? u.price;
            return u;
          }
          return v;
        });
      } else if (op.action === 'set_faction_status' && Array.isArray(next.factions)) {
        const target = String(op.name || '').toLowerCase();
        const st = op.status === 'Tutup' ? 'Tutup' : 'Open Recruitment';
        next.factions = next.factions.map((f) => {
          const fn = String(f.name || '').toLowerCase();
          if (target === 'all' || target === 'semua' || fn.includes(target)) {
            return { ...f, status: st, quota: op.quota !== undefined ? String(op.quota) : st === 'Tutup' ? 'Penuh' : f.quota };
          }
          return f;
        });
      } else if (op.action === 'set_badside_status') {
        if (!next.badsideImport) next.badsideImport = {};
        if (op.status) next.badsideImport.status = op.status === 'Tutup' ? 'Tutup' : 'Open Import';
      } else if (op.action === 'set_announcement') {
        if (!next.announcement) next.announcement = { active: true, text: '', link: '#cara-main' };
        if (typeof op.active === 'boolean') next.announcement.active = op.active;
        if (op.text !== undefined) next.announcement.text = String(op.text);
        if (op.link !== undefined) next.announcement.link = String(op.link);
      } else if (op.action === 'set_popup_announcement') {
        if (!next.popupAnnouncement) {
          next.popupAnnouncement = { active: false, badge: 'PENGUMUMAN PENTING', title: '', message: '', ctaText: '', ctaUrl: '', version: 1 };
        }
        if (typeof op.active === 'boolean') next.popupAnnouncement.active = op.active;
        if (op.badge !== undefined) next.popupAnnouncement.badge = String(op.badge || 'PENGUMUMAN PENTING');
        if (op.title !== undefined) next.popupAnnouncement.title = String(op.title);
        if (op.message !== undefined) next.popupAnnouncement.message = String(op.message);
        if (op.ctaText !== undefined) next.popupAnnouncement.ctaText = String(op.ctaText);
        if (op.ctaUrl !== undefined) next.popupAnnouncement.ctaUrl = String(op.ctaUrl);
        if (op.republish || op.active === true || op.title !== undefined || op.message !== undefined) {
          next.popupAnnouncement.version = Date.now();
        }
      } else if (op.action === 'set_discord_role') {
        if (!Array.isArray(next.discordUsers)) next.discordUsers = [];
        const uid = String(op.id || '').trim();
        const idx = next.discordUsers.findIndex((u) => String(u.id) === uid);
        const existingUser = idx !== -1 ? next.discordUsers[idx] : null;
        const role = existingUser?.isFounder || existingUser?.role === 'founder' ? 'admin' : op.role === 'admin' ? 'admin' : 'member';
        if (idx !== -1) next.discordUsers[idx] = { ...existingUser, role };
        else if (uid) next.discordUsers.push({ id: uid, username: op.username || `User_${uid.slice(-4)}`, avatar: '', role, lastLogin: new Date().toISOString() });
      } else if (op.action === 'upsert_staff') {
        if (!Array.isArray(next.staff)) next.staff = [];
        const did = String(op.discordId || '').trim();
        const sname = String(op.name || '').trim();
        const canonical = resolveCanonicalStaffRole(op.role, op.division);
        const division = canonical.division;
        const role = canonical.role;
        const streamUrl = op.streamUrl ? String(op.streamUrl).trim() : '';
        const idx = next.staff.findIndex(
          (s) =>
            (s.division || 'Staff & Helper') === division &&
            ((did && String(s.discordId || '') === did) || (sname && String(s.name || '').toLowerCase() === sname.toLowerCase()))
        );
        if (idx !== -1) {
          next.staff[idx] = {
            ...next.staff[idx],
            division,
            role,
            ...(sname ? { name: sname } : {}),
            ...(op.color ? { color: op.color } : {}),
            ...(streamUrl ? { streamUrl } : {}),
          };
        } else {
          const fallbackName = sname || (did ? `Staff_${did.slice(-4)}` : 'Staff_Baru');
          next.staff.push({
            initials: fallbackName.slice(0, 2).toUpperCase(),
            division,
            role,
            name: fallbackName,
            discordId: did,
            color: op.color || 'emerald',
            ...(streamUrl ? { streamUrl } : {}),
          });
        }
      } else if (op.action === 'remove_staff' && Array.isArray(next.staff)) {
        const did = String(op.discordId || '').trim();
        const sname = String(op.name || '').toLowerCase().trim();
        next.staff = next.staff.filter((s) => !((did && String(s.discordId || '') === did) || (sname && String(s.name || '').toLowerCase().includes(sname))));
      } else if (op.action === 'upsert_top_spender' || op.action === 'add_top_spender_donation' || op.action === 'set_top_spender_rank') {
        if (!Array.isArray(next.topSpenders)) next.topSpenders = [];
        const namaIc = String(op.nama_ic || op.name || 'Warga_Kota').trim();
        const periode = op.periode === 'all_time' ? 'all_time' : 'monthly';
        const idx = next.topSpenders.findIndex((s) => String(s.nama_ic || '').toLowerCase() === namaIc.toLowerCase() && (s.periode === 'all_time' ? 'all_time' : 'monthly') === periode);
        const amount = Number(op.amount ?? op.total_donasi ?? 0) || 0;
        const periodList = next.topSpenders.filter((s) => (s.periode === 'all_time' ? 'all_time' : 'monthly') === periode);
        const topAmount = periodList.reduce((m, s) => Math.max(m, Number(s.total_donasi) || 0), 0);
        if (idx !== -1) {
          const cur = next.topSpenders[idx];
          const nextTotal = op.action === 'add_top_spender_donation'
            ? (Number(cur.total_donasi) || 0) + amount
            : op.action === 'set_top_spender_rank' && !op.total_donasi && !op.amount
              ? Math.max(Number(cur.total_donasi) || 0, topAmount + 10000)
              : (Number(op.total_donasi ?? op.amount) || Number(cur.total_donasi) || 0);
          next.topSpenders[idx] = {
            ...cur,
            total_donasi: nextTotal,
            ...(op.badge_title ? { badge_title: String(op.badge_title) } : {}),
            ...(op.discord_username !== undefined ? { discord_username: String(op.discord_username) } : {}),
            ...(typeof op.is_anonymous === 'boolean' ? { is_anonymous: op.is_anonymous } : {}),
          };
        } else {
          const initTotal = op.action === 'set_top_spender_rank' && !amount ? topAmount + 10000 : amount;
          next.topSpenders.push({
            nama_ic: namaIc,
            discord_username: String(op.discord_username || ''),
            total_donasi: Math.max(0, initTotal),
            badge_title: String(op.badge_title || 'Royal Donatur'),
            periode,
            is_anonymous: Boolean(op.is_anonymous),
            sort_order: 0,
          });
        }
      } else if (op.action === 'remove_top_spender' && Array.isArray(next.topSpenders)) {
        const namaIc = String(op.nama_ic || op.name || '').toLowerCase().trim();
        next.topSpenders = next.topSpenders.filter((s) => !(namaIc && String(s.nama_ic || '').toLowerCase() === namaIc && (!op.periode || s.periode === op.periode)));
      }
    }
    return next;
  }

  document.querySelectorAll('.ai-copilot-example').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (aiInput) {
        aiInput.value = btn.getAttribute('data-cmd') || '';
        aiInput.focus();
      }
    });
  });

  if (aiForm && aiInput && aiSubmit && aiLog) {
    aiForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const command = aiInput.value.trim();
      const session = getSession();
      if (!command || !session) return;

      appendAiMessage('user', command);
      aiSubmit.disabled = true;
      aiSubmit.textContent = 'AI sedang memproses...';
      aiLog.classList.remove('hidden');
      aiLog.textContent = 'Menghubungi LogHorizon AI CMS Copilot...';
      if (aiPreview) aiPreview.classList.add('hidden');

      try {
        const res = await fetch('/api/ai-chat', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: command,
            mode: 'admin',
            currentSiteData: cmsData,
            historyMessages: aiChatHistory.slice(-6),
          }),
        });

        const rawBody = await res.text();
        let result = null;
        try {
          const cleaned = rawBody.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
          result = JSON.parse(cleaned);
        } catch {
          throw new Error(`Respons server tidak valid (HTTP ${res.status}): ${rawBody.slice(0, 140)}`);
        }

        if (res.status === 401) {
          clearSession();
          localStorage.removeItem(USER_SESSION_KEY);
          window.location.replace('/?unauthorized=1');
          throw new Error((result && (result.message || result.error)) || 'Sesi admin berakhir.');
        }

        const hasCmsResult =
          Boolean(result && result.updatedData) ||
          Boolean(result && Array.isArray(result.operations) && result.operations.length > 0) ||
          Boolean(result && result.taughtKnowledge);
        if (!res.ok || !result || !result.success || (!hasCmsResult && !result.reply)) {
          throw new Error((result && (result.message || result.error)) || `Gagal menjalankan perintah AI (HTTP ${res.status}).`);
        }

        if (result.reply) {
          aiChatHistory.push({ role: 'user', content: command });
          aiChatHistory.push({ role: 'assistant', content: String(result.reply) });
          if (aiChatHistory.length > 12) aiChatHistory.splice(0, aiChatHistory.length - 12);
        }

        if (result.taughtKnowledge) {
          appendAiMessage('assistant', result.reply, {
            providerBadge: result.providerBadge || 'Tersimpan ke Memori AI (D1)',
            logId: result.logId,
          });
          aiLog.classList.add('hidden');
          aiInput.value = '';
          loadAiMemory();
          showToast('Pengetahuan baru disimpan ke Memori AI D1!');
          return;
        }

        if (result.financeRecorded) {
          appendAiMessage('assistant', result.reply, {
            providerBadge: result.providerBadge || 'LogHorizon AI (Buku Kas)',
            logId: result.logId,
          });
          aiLog.classList.add('hidden');
          aiInput.value = '';
          if (serverSession?.canAccessFinance) loadFinanceData().catch(() => {});
          showToast('Transaksi Buku Kas dicatat melalui AI Copilot!');
          if (result.conversationOnly || !result.updatedData) return;
        }

        if (result.conversationOnly || !hasCmsResult) {
          appendAiMessage('assistant', result.reply, {
            providerBadge: result.providerBadge || result.providerUsed || '',
            logId: result.logId,
          });
          aiLog.classList.add('hidden');
          aiInput.value = '';
          return;
        }

        let nextData = result.updatedData ? JSON.parse(JSON.stringify(result.updatedData)) : JSON.parse(JSON.stringify(cmsData));
        if (Array.isArray(result.operations) && result.operations.length > 0 && !result.updatedData) {
          nextData = applyPatchOperationsLocally(cmsData, result.operations);
        }

        pendingAiUpdate = {
          reply: result.reply,
          updatedData: nextData,
        };

        appendAiMessage('assistant', result.reply, {
          providerBadge: result.providerBadge || result.providerUsed || '',
          logId: result.logId,
        });
        aiLog.classList.add('hidden');

        if (aiPreview && aiPreviewDiff) {
          let diffs = generateDetailedChangeSummary(cmsData, nextData);
          if (diffs.length === 0 && Array.isArray(result.changes) && result.changes.length > 0) {
            diffs = result.changes;
          }
          if (aiPreviewCount) {
            aiPreviewCount.textContent = `${diffs.length} Perubahan Terdeteksi`;
          }
          if (diffs.length === 0) {
            aiPreviewDiff.innerHTML = '<div class="text-gray-400">Tidak ada perbedaan nilai yang terdeteksi dari data saat ini.</div>';
          } else {
            aiPreviewDiff.innerHTML = diffs
              .map(
                (line, idx) =>
                  `<div class="flex items-start gap-2 py-1 border-b border-white/5 last:border-b-0"><span class="text-indigo-400 font-mono text-[11px] shrink-0">${idx + 1}.</span><span>${escapeHtml(line)}</span></div>`
              )
              .join('');
          }
          aiPreview.classList.remove('hidden');
        }
      } catch (err) {
        aiLog.textContent = `❌ ${err.message}`;
      } finally {
        aiSubmit.disabled = false;
        aiSubmit.textContent = '✨ Proses Perintah AI';
      }
    });
  }

  if (aiApplyBtn) {
    aiApplyBtn.addEventListener('click', async () => {
      if (!pendingAiUpdate) return;
      aiApplyBtn.disabled = true;
      aiApplyBtn.textContent = 'Menyimpan & Publish...';

      cmsData = JSON.parse(JSON.stringify(pendingAiUpdate.updatedData));
      renderAllTabs();

      const saved = await saveAndPublishCms(false);
      if (saved) {
        if (aiPreview) aiPreview.classList.add('hidden');
        if (aiLog) {
          aiLog.classList.remove('hidden');
          aiLog.textContent = '🚀 Berhasil tersimpan ke Database D1 & langsung Live!';
        }
        if (aiInput) aiInput.value = '';
        pendingAiUpdate = null;
      } else if (aiLog) {
        aiLog.classList.remove('hidden');
        aiLog.textContent = `❌ ${lastSaveError || 'Gagal menyimpan perubahan ke Database D1. Periksa pesan error di atas (pastikan binding D1 "DB" aktif dan sesi admin valid).'}`;
      }

      aiApplyBtn.disabled = false;
      aiApplyBtn.textContent = '✅ Terapkan & Publish ke Database';
    });
  }

  if (aiCancelBtn) {
    aiCancelBtn.addEventListener('click', () => {
      pendingAiUpdate = null;
      if (aiPreview) aiPreview.classList.add('hidden');
      showToast('Perubahan AI dibatalkan.');
    });
  }

  // =========================================================================
  // UPLOAD VIDEO BACKGROUND HERO KE GITHUB (/api/upload-video)
  // =========================================================================
  function updateAdminVideoPreview(url) {
    const videoEl = document.getElementById('admin-video-preview');
    const emptyEl = document.getElementById('admin-video-empty');
    if (!videoEl || !emptyEl) return;

    if (url && url.trim()) {
      const safeUrl = safeMediaUrl(url, '');
      if (!safeUrl) {
        videoEl.removeAttribute('src');
        videoEl.classList.add('hidden');
        emptyEl.classList.remove('hidden');
        return;
      }
      videoEl.src = safeUrl;
      videoEl.classList.remove('hidden');
      emptyEl.classList.add('hidden');
    } else {
      videoEl.removeAttribute('src');
      videoEl.classList.add('hidden');
      emptyEl.classList.remove('hidden');
    }
  }

  const videoUrlInput = document.getElementById('srv-video-url');
  if (videoUrlInput) {
    videoUrlInput.addEventListener('input', (e) => updateAdminVideoPreview(e.target.value));
  }

  const uploadVideoBtn = document.getElementById('upload-video-btn');
  if (uploadVideoBtn) {
    uploadVideoBtn.addEventListener('click', async () => {
      const fileInput = document.getElementById('hero-video-file');
      const statusEl = document.getElementById('upload-video-status');
      const barWrap = document.getElementById('upload-video-bar-wrap');
      const bar = document.getElementById('upload-video-bar');
      const session = getSession();

      if (!session) {
        clearSession();
        // =========================================================================
  // BUKU KAS & TRACKING KEUANGAN OPERASIONAL SERVER
  // =========================================================================
  const FINANCE_INCOME_CATEGORIES = [
    'Donasi & VIP',
    'Sponsorship',
    'Saldo Awal Kas',
    'Operasional Lainnya',
  ];
  const FINANCE_EXPENSE_CATEGORIES = [
    'Sewa VPS & Hosting',
    'Domain & Infrastruktur',
    'Script & Mapping',
    'Event & Hadiah',
    'Promosi & Streamer',
    'Operasional Lainnya',
  ];
  let financeState = {
    monthFilter: '',
    currentMonthKey: getJakartaMonthKey(),
    transactions: [],
    pendingQueue: [],
    summary: {
      netBalance: 0,
      allTimeIncome: 0,
      allTimeExpense: 0,
      periodIncome: 0,
      periodExpense: 0,
      pendingCount: 0,
      categoryBreakdown: [],
    },
    permissions: {
      isFinanceApprover: false,
      isFinanceSubmitter: false,
      roleLabel: '',
    },
    proofDataUrl: '',
  };

  function populateFinanceMonthOptions(currentKey) {
    const sel = document.getElementById('finance-month-filter');
    if (!sel) return;
    const prev = sel.value;
    const months = [];
    const now = new Date();
    for (let i = 0; i < 6; i += 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({ key, label: i === 0 ? `Bulan Ini (${formatMonthLabelId(key)})` : formatMonthLabelId(key) });
    }
    sel.innerHTML = [
      ...months.map((m) => `<option value="${escapeHtml(m.key)}">${escapeHtml(m.label)}</option>`),
      '<option value="all">Semua Bulan (All-Time)</option>',
    ].join('');
    if (prev && (prev === 'all' || months.some((m) => m.key === prev))) {
      sel.value = prev;
    } else {
      sel.value = currentKey || months[0].key;
    }
  }

  function updateFinanceCategoryOptions(type) {
    const catSel = document.getElementById('fin-tx-category');
    if (!catSel) return;
    const isApprover = Boolean(financeState.permissions?.isFinanceApprover || serverSession?.isFinanceApprover);
    const list =
      type === 'income'
        ? FINANCE_INCOME_CATEGORIES.filter((c) => isApprover || c !== 'Saldo Awal Kas')
        : FINANCE_EXPENSE_CATEGORIES;
    catSel.innerHTML = list.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  }

  function setFinanceTxType(type) {
    const normalized = type === 'income' ? 'income' : 'expense';
    const hidden = document.getElementById('fin-tx-type');
    const incBtn = document.getElementById('fin-type-income-btn');
    const expBtn = document.getElementById('fin-type-expense-btn');
    if (hidden) hidden.value = normalized;
    if (incBtn) {
      incBtn.className =
        normalized === 'income'
          ? 'fin-type-toggle py-3 px-4 rounded-xl border border-emerald-500/60 bg-emerald-500/15 text-emerald-300 text-sm font-bold transition-all cursor-pointer'
          : 'fin-type-toggle py-3 px-4 rounded-xl border border-white/10 bg-white/[0.03] text-gray-400 hover:text-white text-sm font-bold transition-all cursor-pointer';
    }
    if (expBtn) {
      expBtn.className =
        normalized === 'expense'
          ? 'fin-type-toggle py-3 px-4 rounded-xl border border-rose-500/60 bg-rose-500/15 text-rose-300 text-sm font-bold transition-all cursor-pointer'
          : 'fin-type-toggle py-3 px-4 rounded-xl border border-white/10 bg-white/[0.03] text-gray-400 hover:text-white text-sm font-bold transition-all cursor-pointer';
    }
    updateFinanceCategoryOptions(normalized);
  }

  function updateFinanceAmountPreview() {
    const amtInput = document.getElementById('fin-tx-amount');
    const preview = document.getElementById('fin-tx-amount-preview');
    if (!amtInput || !preview) return;
    const val = Math.max(0, Math.round(Number(amtInput.value) || 0));
    preview.textContent = `Preview: ${formatRupiah(val)}`;
  }

  function openFinanceProofLightbox(src, caption = '') {
    const modal = document.getElementById('finance-proof-lightbox');
    const img = document.getElementById('finance-lightbox-img');
    const cap = document.getElementById('finance-lightbox-caption');
    if (!modal || !img || !src) return;
    img.src = src;
    if (cap) cap.textContent = caption;
    modal.classList.remove('hidden');
  }

  function compressProofImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        reject(new Error('File harus berupa gambar (PNG/JPG/WEBP).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Gambar tidak valid.'));
        img.onload = () => {
          const maxW = 800;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.75));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function setFinanceProofPreview(dataUrl) {
    financeState.proofDataUrl = dataUrl || '';
    const wrap = document.getElementById('fin-tx-proof-preview-wrap');
    const img = document.getElementById('fin-tx-proof-preview');
    const lbl = document.getElementById('fin-tx-dropzone-label');
    if (wrap && img && lbl) {
      if (dataUrl) {
        img.src = dataUrl;
        wrap.classList.remove('hidden');
        lbl.classList.add('hidden');
      } else {
        img.src = '';
        wrap.classList.add('hidden');
        lbl.classList.remove('hidden');
      }
    }
  }

  function openFinanceModal() {
    const modal = document.getElementById('finance-tx-modal');
    if (!modal) return;
    document.getElementById('finance-tx-form')?.reset();
    setFinanceTxType('expense');
    setFinanceProofPreview('');
    updateFinanceAmountPreview();
    const isApprover = Boolean(financeState.permissions?.isFinanceApprover || serverSession?.isFinanceApprover);
    const hint = document.getElementById('fin-tx-submit-hint');
    if (hint) {
      hint.className = isApprover
        ? 'px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-300'
        : 'px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-semibold text-amber-200';
      hint.textContent = isApprover
        ? 'Status saat simpan: Langsung Tercatat (Auto-ACC)'
        : 'Status saat simpan: Terkirim sebagai Pengajuan (Menunggu ACC Founder/Developer)';
    }
    modal.classList.remove('hidden');
  }

  function closeFinanceModal() {
    document.getElementById('finance-tx-modal')?.classList.add('hidden');
  }

  function renderFinanceDashboard(data) {
    if (!data) return;
    financeState = {
      ...financeState,
      ...data,
      proofDataUrl: financeState.proofDataUrl || '',
    };

    const isApprover = Boolean(data.permissions?.isFinanceApprover);
    const roleLabel = data.permissions?.roleLabel || (isApprover ? 'Founder / Developer' : 'Admin');
    const roleBadge = document.getElementById('finance-role-badge');
    if (roleBadge) {
      roleBadge.textContent = isApprover ? `${roleLabel} • Akses Penuh (Auto-ACC)` : `${roleLabel} • Pengajuan Pending ACC`;
      roleBadge.className = isApprover
        ? 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
        : 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 border border-amber-500/30 text-amber-200';
    }

    const exportBtn = document.getElementById('export-finance-csv-btn');
    if (exportBtn) exportBtn.classList.toggle('hidden', !isApprover);

    const summary = data.summary || {};
    const balEl = document.getElementById('fin-stat-balance');
    const incEl = document.getElementById('fin-stat-income');
    const expEl = document.getElementById('fin-stat-expense');
    const penEl = document.getElementById('fin-stat-pending');
    if (balEl) balEl.textContent = formatRupiah(summary.netBalance || 0);
    if (incEl) incEl.textContent = `+${formatRupiah(summary.periodIncome || 0)}`;
    if (expEl) expEl.textContent = `-${formatRupiah(summary.periodExpense || 0)}`;
    if (penEl) penEl.textContent = String(summary.pendingCount || 0);

    const navBadge = document.getElementById('nav-count-finance');
    if (navBadge) {
      const pCount = Number(summary.pendingCount || 0);
      navBadge.textContent = String(pCount);
      navBadge.classList.toggle('hidden', pCount <= 0);
    }

    // Antrian Persetujuan (Khusus Founder & Developer, muncul hanya jika ada pending)
    const pendingSection = document.getElementById('finance-pending-section');
    const pendingList = document.getElementById('finance-pending-list');
    const pendingBadge = document.getElementById('finance-pending-badge');
    const pendingQueue = Array.isArray(data.pendingQueue) ? data.pendingQueue : [];
    if (pendingSection && pendingList) {
      if (isApprover && pendingQueue.length > 0) {
        pendingSection.classList.remove('hidden');
        if (pendingBadge) pendingBadge.textContent = `${pendingQueue.length} Pending`;
        pendingList.innerHTML = pendingQueue
          .map((tx) => {
            const isIncome = tx.type === 'income';
            const amtClass = isIncome ? 'text-emerald-300' : 'text-rose-300';
            const prefix = isIncome ? '+' : '-';
            const proofThumb = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger shrink-0 w-12 h-12 rounded-lg overflow-hidden border border-white/15 bg-black/40 cursor-pointer"><img src="${escapeHtml(tx.proof_image)}" alt="Bukti" class="w-full h-full object-cover" /></button>`
              : `<div class="shrink-0 w-12 h-12 rounded-lg border border-white/10 bg-white/[0.02] flex items-center justify-center text-[10px] text-gray-500">No Foto</div>`;
            return `
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0e0e15] border border-amber-500/25">
                <div class="flex items-start gap-3 min-w-0">
                  ${proofThumb}
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-sm font-bold text-white truncate">${escapeHtml(tx.title)}</span>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-gray-300">${escapeHtml(tx.category)}</span>
                    </div>
                    <div class="text-xs text-gray-400 mt-0.5">Diajukan oleh: <span class="text-gray-200 font-semibold">${escapeHtml(tx.submitted_by_name || '-')}</span>${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                  </div>
                </div>
                <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span class="font-display text-sm font-extrabold ${amtClass}">${prefix}${formatRupiah(tx.amount)}</span>
                  <div class="flex items-center gap-1.5">
                    <button type="button" data-fin-review="${escapeHtml(tx.id)}" data-fin-action="approve" class="fin-review-btn px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-bold text-emerald-300 cursor-pointer">✅ ACC</button>
                    <button type="button" data-fin-review="${escapeHtml(tx.id)}" data-fin-action="reject" class="fin-review-btn px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-bold text-rose-300 cursor-pointer">❌ Tolak</button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');
      } else {
        pendingSection.classList.add('hidden');
        pendingList.innerHTML = '';
      }
    }

    // Tabel Riwayat Buku Kas
    const tbody = document.getElementById('finance-tx-tbody');
    const txCountEl = document.getElementById('finance-tx-count');
    const txs = Array.isArray(data.transactions) ? data.transactions : [];
    if (txCountEl) txCountEl.textContent = `${txs.length} Transaksi`;
    if (tbody) {
      if (txs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-10 text-center text-xs text-gray-500">Belum ada transaksi kas pada periode ini. Klik "+ Catat Transaksi" untuk memulai.</td></tr>`;
      } else {
        tbody.innerHTML = txs
          .map((tx) => {
            const isIncome = tx.type === 'income';
            const amtClass = isIncome ? 'text-emerald-300' : 'text-rose-300';
            const prefix = isIncome ? '+' : '-';
            const dateStr = tx.created_at ? new Date(tx.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
            const statusBadge =
              tx.status === 'approved'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300">Approved</span>'
                : tx.status === 'rejected'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300">Ditolak</span>'
                : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-200">Pending</span>';
            const proofBtn = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-sky-300 cursor-pointer" title="Lihat Bukti">🖼️</button>`
              : '<span class="text-[11px] text-gray-600">—</span>';
            const delBtn = isApprover
              ? `<button type="button" data-fin-delete="${escapeHtml(tx.id)}" class="fin-delete-btn px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold text-rose-300 cursor-pointer" title="Hapus Transaksi">🗑️</button>`
              : '';
            return `
              <tr class="hover:bg-white/[0.02] transition-colors">
                <td class="py-3 pr-3 text-xs text-gray-400 whitespace-nowrap">${escapeHtml(dateStr)}</td>
                <td class="py-3 px-3 min-w-[200px]">
                  <div class="font-semibold text-white">${escapeHtml(tx.title)}</div>
                  <div class="text-[11px] text-gray-400">${escapeHtml(tx.category)}${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                </td>
                <td class="py-3 px-3 text-xs text-gray-300">
                  <div>${escapeHtml(tx.submitted_by_name || '-')}</div>
                  ${tx.approved_by_name ? `<div class="text-[10px] text-emerald-400/80">ACC: ${escapeHtml(tx.approved_by_name)}</div>` : ''}
                </td>
                <td class="py-3 px-3 whitespace-nowrap">${statusBadge}</td>
                <td class="py-3 px-3 text-right font-bold whitespace-nowrap ${amtClass}">${prefix}${formatRupiah(tx.amount)}</td>
                <td class="py-3 pl-3 text-right whitespace-nowrap">
                  <div class="inline-flex items-center gap-1.5">${proofBtn}${delBtn}</div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }

    // Rekap Pengeluaran per Kategori (Progress Bar)
    const breakdownEl = document.getElementById('finance-category-breakdown');
    const breakdown = Array.isArray(summary.categoryBreakdown) ? summary.categoryBreakdown : [];
    if (breakdownEl) {
      if (breakdown.length === 0) {
        breakdownEl.innerHTML = '<div class="text-xs text-gray-500 py-4 text-center">Belum ada pengeluaran approved pada periode ini.</div>';
      } else {
        breakdownEl.innerHTML = breakdown
          .map(
            (item) => `
            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold text-gray-200">${escapeHtml(item.category)}</span>
                <span class="font-bold text-rose-300">${formatRupiah(item.total)} <span class="text-gray-500 font-normal">(${item.percent}%)</span></span>
              </div>
              <div class="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div class="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500" style="width:${Math.max(4, Math.min(100, Number(item.percent) || 0))}%"></div>
              </div>
            </div>
          `
          )
          .join('');
      }
    }

    // Bind dynamic row buttons
    document.querySelectorAll('.fin-proof-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        openFinanceProofLightbox(btn.getAttribute('data-fin-proof'), btn.getAttribute('data-fin-caption') || '');
      });
    });

    document.querySelectorAll('.fin-review-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-fin-review');
        const action = btn.getAttribute('data-fin-action');
        if (!id) return;
        btn.disabled = true;
        try {
          const res = await fetch('/api/finance', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, action, monthFilter: document.getElementById('finance-month-filter')?.value || '' }),
          });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'Gagal memproses transaksi.');
          renderFinanceDashboard(result);
          showToast(result.message || 'Status transaksi diperbarui.');
        } catch (err) {
          showToast(err.message || 'Gagal memproses transaksi.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    document.querySelectorAll('.fin-delete-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-fin-delete');
        if (!id || !window.confirm('Hapus permanen transaksi kas ini?')) return;
        btn.disabled = true;
        try {
          const monthFilter = document.getElementById('finance-month-filter')?.value || '';
          const res = await fetch(`/api/finance?id=${encodeURIComponent(id)}&month=${encodeURIComponent(monthFilter)}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'Gagal menghapus transaksi.');
          renderFinanceDashboard(result);
          showToast(result.message || 'Transaksi dihapus.');
        } catch (err) {
          showToast(err.message || 'Gagal menghapus transaksi.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadFinanceData(monthOverride = '') {
    const sel = document.getElementById('finance-month-filter');
    if (sel && sel.options.length <= 2) {
      populateFinanceMonthOptions(financeState.currentMonthKey);
    }
    const month = monthOverride || sel?.value || '';
    try {
      const res = await fetch(`/api/finance?month=${encodeURIComponent(month)}&t=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Gagal memuat Buku Kas.');
      }
      renderFinanceDashboard(data);
    } catch (err) {
      console.warn('[Finance] Load error:', err?.message || err);
    }
  }

  function exportFinanceCsv() {
    const txs = Array.isArray(financeState.transactions) ? financeState.transactions : [];
    if (txs.length === 0) {
      showToast('Tidak ada data transaksi untuk diekspor.', 'error');
      return;
    }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Tanggal', 'Bulan', 'Tipe', 'Kategori', 'Judul', 'Nominal', 'Status', 'Pengaju', 'Approver', 'Catatan'];
    const rows = txs.map((t) => [
      esc(t.created_at || ''),
      esc(t.month_key || ''),
      esc(t.type === 'income' ? 'Pemasukan' : 'Pengeluaran'),
      esc(t.category || ''),
      esc(t.title || ''),
      esc(t.amount || 0),
      esc(t.status || ''),
      esc(t.submitted_by_name || ''),
      esc(t.approved_by_name || ''),
      esc(t.description || ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `loghorizon-buku-kas-${financeState.monthFilter || getJakartaMonthKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Laporan Buku Kas CSV berhasil diunduh.');
  }

  document.getElementById('finance-month-filter')?.addEventListener('change', (e) => {
    loadFinanceData(e.target.value);
  });
  document.getElementById('open-finance-modal-btn')?.addEventListener('click', openFinanceModal);
  document.getElementById('close-finance-modal-btn')?.addEventListener('click', closeFinanceModal);
  document.getElementById('cancel-finance-modal-btn')?.addEventListener('click', closeFinanceModal);
  document.getElementById('export-finance-csv-btn')?.addEventListener('click', exportFinanceCsv);
  document.getElementById('close-finance-lightbox-btn')?.addEventListener('click', () => {
    document.getElementById('finance-proof-lightbox')?.classList.add('hidden');
  });
  document.getElementById('finance-proof-lightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'finance-proof-lightbox') {
      e.target.classList.add('hidden');
    }
  });
  document.getElementById('fin-type-income-btn')?.addEventListener('click', () => setFinanceTxType('income'));
  document.getElementById('fin-type-expense-btn')?.addEventListener('click', () => setFinanceTxType('expense'));
  document.getElementById('fin-tx-amount')?.addEventListener('input', updateFinanceAmountPreview);
  document.querySelectorAll('.fin-quick-amt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const amtInput = document.getElementById('fin-tx-amount');
      if (!amtInput) return;
      const add = Number(btn.getAttribute('data-fin-quick') || 0);
      amtInput.value = String((Number(amtInput.value) || 0) + add);
      updateFinanceAmountPreview();
    });
  });

  const finDropzone = document.getElementById('fin-tx-dropzone');
  const finFileInput = document.getElementById('fin-tx-proof-file');
  finDropzone?.addEventListener('click', (e) => {
    if (e.target.id === 'fin-tx-proof-clear') return;
    finFileInput?.click();
  });
  finDropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    finDropzone.classList.add('border-emerald-400');
  });
  finDropzone?.addEventListener('dragleave', () => {
    finDropzone.classList.remove('border-emerald-400');
  });
  finDropzone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    finDropzone.classList.remove('border-emerald-400');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressProofImageFile(file);
      setFinanceProofPreview(compressed);
    } catch (err) {
      showToast(err.message || 'Gagal memproses gambar.', 'error');
    }
  });
  finFileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressProofImageFile(file);
      setFinanceProofPreview(compressed);
    } catch (err) {
      showToast(err.message || 'Gagal memproses gambar.', 'error');
    }
  });
  document.getElementById('fin-tx-proof-clear')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (finFileInput) finFileInput.value = '';
    setFinanceProofPreview('');
  });

  document.getElementById('finance-tx-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('submit-finance-tx-btn');
    const payload = {
      type: document.getElementById('fin-tx-type')?.value || 'expense',
      category: document.getElementById('fin-tx-category')?.value || 'Operasional Lainnya',
      title: document.getElementById('fin-tx-title')?.value?.trim() || '',
      amount: Number(document.getElementById('fin-tx-amount')?.value || 0),
      description: document.getElementById('fin-tx-description')?.value?.trim() || '',
      proof_image: financeState.proofDataUrl || '',
      monthFilter: document.getElementById('finance-month-filter')?.value || '',
    };
    if (!payload.title || payload.amount <= 0) {
      showToast('Judul dan nominal transaksi wajib diisi.', 'error');
      return;
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Menyimpan...';
    }
    try {
      const res = await fetch('/api/finance', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.message || 'Gagal menyimpan transaksi.');
      closeFinanceModal();
      renderFinanceDashboard(result);
      showToast(result.message || 'Transaksi berhasil dicatat.');
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan transaksi.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Simpan Transaksi';
      }
    }
  });

  enterDashboard();
        return;
      }

      const file = fileInput && fileInput.files && fileInput.files[0];
      if (!file) {
        showToast('Pilih file video .mp4 atau .webm terlebih dahulu.');
        return;
      }

      if (file.size > 20 * 1024 * 1024) {
        statusEl.textContent = '❌ Ukuran file melebihi batas maksimal 20 MB.';
        statusEl.classList.remove('hidden');
        return;
      }

      uploadVideoBtn.disabled = true;
      uploadVideoBtn.textContent = 'Mengunggah...';
      statusEl.textContent = `Mengunggah ${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB) ke GitHub...`;
      statusEl.classList.remove('hidden');
      barWrap.classList.remove('hidden');
      bar.style.width = '55%';

      try {
        const formData = new FormData();
        formData.append('file', file);
        const res = await fetch('/api/upload-video', {
          method: 'POST',
          credentials: 'include',
          body: formData,
        });

        const result = await res.json();
        if (!res.ok || !result.success) {
          throw new Error(result.message || 'Gagal mengunggah video.');
        }

        bar.style.width = '100%';
        statusEl.textContent = '✅ Video berhasil diunggah! Menyimpan konfigurasi site-data.json...';
        document.getElementById('srv-video-url').value = result.videoUrl;
        document.getElementById('srv-video-active').checked = true;
        updateAdminVideoPreview(result.videoUrl);

        await saveAndPublishCms(true);
        statusEl.textContent = `✅ Video aktif & dipublish: ${result.videoUrl}`;
      } catch (err) {
        bar.style.width = '0%';
        statusEl.textContent = `❌ ${err.message}`;
        showToast('Gagal mengunggah video.');
      } finally {
        uploadVideoBtn.disabled = false;
        uploadVideoBtn.textContent = 'Upload Video ke Server';
      }
    });
  }

  // =========================================================================
  // BUKU KAS & TRACKING KEUANGAN OPERASIONAL SERVER
  // =========================================================================
  const FINANCE_INCOME_CATEGORIES = [
    'Donasi & VIP',
    'Sponsorship',
    'Saldo Awal Kas',
    'Operasional Lainnya',
  ];
  const FINANCE_EXPENSE_CATEGORIES = [
    'Sewa VPS & Hosting',
    'Domain & Infrastruktur',
    'Script & Mapping',
    'Event & Hadiah',
    'Promosi & Streamer',
    'Operasional Lainnya',
  ];
  let financeState = {
    monthFilter: '',
    currentMonthKey: getJakartaMonthKey(),
    transactions: [],
    pendingQueue: [],
    summary: {
      netBalance: 0,
      allTimeIncome: 0,
      allTimeExpense: 0,
      periodIncome: 0,
      periodExpense: 0,
      pendingCount: 0,
      categoryBreakdown: [],
    },
    permissions: {
      isFinanceApprover: false,
      isFinanceSubmitter: false,
      roleLabel: '',
    },
    proofDataUrl: '',
  };

  function populateFinanceMonthOptions(currentKey) {
    const sel = document.getElementById('finance-month-filter');
    if (!sel) return;
    const prev = sel.value;
    const months = [];
    const now = new Date();
    for (let i = 0; i < 6; i += 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({ key, label: i === 0 ? `Bulan Ini (${formatMonthLabelId(key)})` : formatMonthLabelId(key) });
    }
    sel.innerHTML = [
      ...months.map((m) => `<option value="${escapeHtml(m.key)}">${escapeHtml(m.label)}</option>`),
      '<option value="all">Semua Bulan (All-Time)</option>',
    ].join('');
    if (prev && (prev === 'all' || months.some((m) => m.key === prev))) {
      sel.value = prev;
    } else {
      sel.value = currentKey || months[0].key;
    }
  }

  function updateFinanceCategoryOptions(type) {
    const catSel = document.getElementById('fin-tx-category');
    if (!catSel) return;
    const isApprover = Boolean(financeState.permissions?.isFinanceApprover || serverSession?.isFinanceApprover);
    const list =
      type === 'income'
        ? FINANCE_INCOME_CATEGORIES.filter((c) => isApprover || c !== 'Saldo Awal Kas')
        : FINANCE_EXPENSE_CATEGORIES;
    catSel.innerHTML = list.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  }

  function setFinanceTxType(type) {
    const normalized = type === 'income' ? 'income' : 'expense';
    const hidden = document.getElementById('fin-tx-type');
    const incBtn = document.getElementById('fin-type-income-btn');
    const expBtn = document.getElementById('fin-type-expense-btn');
    if (hidden) hidden.value = normalized;
    if (incBtn) {
      incBtn.className =
        normalized === 'income'
          ? 'fin-type-toggle py-3 px-4 rounded-xl border border-emerald-500/60 bg-emerald-500/15 text-emerald-300 text-sm font-bold transition-all cursor-pointer'
          : 'fin-type-toggle py-3 px-4 rounded-xl border border-white/10 bg-white/[0.03] text-gray-400 hover:text-white text-sm font-bold transition-all cursor-pointer';
    }
    if (expBtn) {
      expBtn.className =
        normalized === 'expense'
          ? 'fin-type-toggle py-3 px-4 rounded-xl border border-rose-500/60 bg-rose-500/15 text-rose-300 text-sm font-bold transition-all cursor-pointer'
          : 'fin-type-toggle py-3 px-4 rounded-xl border border-white/10 bg-white/[0.03] text-gray-400 hover:text-white text-sm font-bold transition-all cursor-pointer';
    }
    updateFinanceCategoryOptions(normalized);
  }

  function updateFinanceAmountPreview() {
    const amtInput = document.getElementById('fin-tx-amount');
    const preview = document.getElementById('fin-tx-amount-preview');
    if (!amtInput || !preview) return;
    const val = Math.max(0, Math.round(Number(amtInput.value) || 0));
    preview.textContent = `Preview: ${formatRupiah(val)}`;
  }

  function openFinanceProofLightbox(src, caption = '') {
    const modal = document.getElementById('finance-proof-lightbox');
    const img = document.getElementById('finance-lightbox-img');
    const cap = document.getElementById('finance-lightbox-caption');
    if (!modal || !img || !src) return;
    img.src = src;
    if (cap) cap.textContent = caption;
    modal.classList.remove('hidden');
  }

  function compressProofImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        reject(new Error('File harus berupa gambar (PNG/JPG/WEBP).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Gambar tidak valid.'));
        img.onload = () => {
          const maxW = 800;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.75));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function setFinanceProofPreview(dataUrl) {
    financeState.proofDataUrl = dataUrl || '';
    const wrap = document.getElementById('fin-tx-proof-preview-wrap');
    const img = document.getElementById('fin-tx-proof-preview');
    const lbl = document.getElementById('fin-tx-dropzone-label');
    if (wrap && img && lbl) {
      if (dataUrl) {
        img.src = dataUrl;
        wrap.classList.remove('hidden');
        lbl.classList.add('hidden');
      } else {
        img.src = '';
        wrap.classList.add('hidden');
        lbl.classList.remove('hidden');
      }
    }
  }

  function openFinanceModal() {
    const modal = document.getElementById('finance-tx-modal');
    if (!modal) return;
    document.getElementById('finance-tx-form')?.reset();
    setFinanceTxType('expense');
    setFinanceProofPreview('');
    updateFinanceAmountPreview();
    const isApprover = Boolean(financeState.permissions?.isFinanceApprover || serverSession?.isFinanceApprover);
    const hint = document.getElementById('fin-tx-submit-hint');
    if (hint) {
      hint.className = isApprover
        ? 'px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-300'
        : 'px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-semibold text-amber-200';
      hint.textContent = isApprover
        ? 'Status saat simpan: Langsung Tercatat (Auto-ACC)'
        : 'Status saat simpan: Terkirim sebagai Pengajuan (Menunggu ACC Founder/Developer)';
    }
    modal.classList.remove('hidden');
  }

  function closeFinanceModal() {
    document.getElementById('finance-tx-modal')?.classList.add('hidden');
  }

  function renderFinanceDashboard(data) {
    if (!data) return;
    financeState = {
      ...financeState,
      ...data,
      proofDataUrl: financeState.proofDataUrl || '',
    };

    const isApprover = Boolean(data.permissions?.isFinanceApprover);
    const roleLabel = data.permissions?.roleLabel || (isApprover ? 'Founder / Developer' : 'Admin');
    const roleBadge = document.getElementById('finance-role-badge');
    if (roleBadge) {
      roleBadge.textContent = isApprover ? `${roleLabel} • Akses Penuh (Auto-ACC)` : `${roleLabel} • Pengajuan Pending ACC`;
      roleBadge.className = isApprover
        ? 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
        : 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 border border-amber-500/30 text-amber-200';
    }

    const exportBtn = document.getElementById('export-finance-csv-btn');
    if (exportBtn) exportBtn.classList.toggle('hidden', !isApprover);

    const summary = data.summary || {};
    const balEl = document.getElementById('fin-stat-balance');
    const incEl = document.getElementById('fin-stat-income');
    const expEl = document.getElementById('fin-stat-expense');
    const penEl = document.getElementById('fin-stat-pending');
    if (balEl) balEl.textContent = formatRupiah(summary.netBalance || 0);
    if (incEl) incEl.textContent = `+${formatRupiah(summary.periodIncome || 0)}`;
    if (expEl) expEl.textContent = `-${formatRupiah(summary.periodExpense || 0)}`;
    if (penEl) penEl.textContent = String(summary.pendingCount || 0);

    const navBadge = document.getElementById('nav-count-finance');
    if (navBadge) {
      const pCount = Number(summary.pendingCount || 0);
      navBadge.textContent = String(pCount);
      navBadge.classList.toggle('hidden', pCount <= 0);
    }

    // Antrian Persetujuan (Khusus Founder & Developer, muncul hanya jika ada pending)
    const pendingSection = document.getElementById('finance-pending-section');
    const pendingList = document.getElementById('finance-pending-list');
    const pendingBadge = document.getElementById('finance-pending-badge');
    const pendingQueue = Array.isArray(data.pendingQueue) ? data.pendingQueue : [];
    if (pendingSection && pendingList) {
      if (isApprover && pendingQueue.length > 0) {
        pendingSection.classList.remove('hidden');
        if (pendingBadge) pendingBadge.textContent = `${pendingQueue.length} Pending`;
        pendingList.innerHTML = pendingQueue
          .map((tx) => {
            const isIncome = tx.type === 'income';
            const amtClass = isIncome ? 'text-emerald-300' : 'text-rose-300';
            const prefix = isIncome ? '+' : '-';
            const proofThumb = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger shrink-0 w-12 h-12 rounded-lg overflow-hidden border border-white/15 bg-black/40 cursor-pointer"><img src="${escapeHtml(tx.proof_image)}" alt="Bukti" class="w-full h-full object-cover" /></button>`
              : `<div class="shrink-0 w-12 h-12 rounded-lg border border-white/10 bg-white/[0.02] flex items-center justify-center text-[10px] text-gray-500">No Foto</div>`;
            return `
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0e0e15] border border-amber-500/25">
                <div class="flex items-start gap-3 min-w-0">
                  ${proofThumb}
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-sm font-bold text-white truncate">${escapeHtml(tx.title)}</span>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-gray-300">${escapeHtml(tx.category)}</span>
                    </div>
                    <div class="text-xs text-gray-400 mt-0.5">Diajukan oleh: <span class="text-gray-200 font-semibold">${escapeHtml(tx.submitted_by_name || '-')}</span>${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                  </div>
                </div>
                <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span class="font-display text-sm font-extrabold ${amtClass}">${prefix}${formatRupiah(tx.amount)}</span>
                  <div class="flex items-center gap-1.5">
                    <button type="button" data-fin-review="${escapeHtml(tx.id)}" data-fin-action="approve" class="fin-review-btn px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-bold text-emerald-300 cursor-pointer">✅ ACC</button>
                    <button type="button" data-fin-review="${escapeHtml(tx.id)}" data-fin-action="reject" class="fin-review-btn px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-bold text-rose-300 cursor-pointer">❌ Tolak</button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');
      } else {
        pendingSection.classList.add('hidden');
        pendingList.innerHTML = '';
      }
    }

    // Tabel Riwayat Buku Kas
    const tbody = document.getElementById('finance-tx-tbody');
    const txCountEl = document.getElementById('finance-tx-count');
    const txs = Array.isArray(data.transactions) ? data.transactions : [];
    if (txCountEl) txCountEl.textContent = `${txs.length} Transaksi`;
    if (tbody) {
      if (txs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-10 text-center text-xs text-gray-500">Belum ada transaksi kas pada periode ini. Klik "+ Catat Transaksi" untuk memulai.</td></tr>`;
      } else {
        tbody.innerHTML = txs
          .map((tx) => {
            const isIncome = tx.type === 'income';
            const amtClass = isIncome ? 'text-emerald-300' : 'text-rose-300';
            const prefix = isIncome ? '+' : '-';
            const dateStr = tx.created_at ? new Date(tx.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
            const statusBadge =
              tx.status === 'approved'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300">Approved</span>'
                : tx.status === 'rejected'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300">Ditolak</span>'
                : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-200">Pending</span>';
            const proofBtn = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-sky-300 cursor-pointer" title="Lihat Bukti">🖼️</button>`
              : '<span class="text-[11px] text-gray-600">—</span>';
            const delBtn = isApprover
              ? `<button type="button" data-fin-delete="${escapeHtml(tx.id)}" class="fin-delete-btn px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold text-rose-300 cursor-pointer" title="Hapus Transaksi">🗑️</button>`
              : '';
            return `
              <tr class="hover:bg-white/[0.02] transition-colors">
                <td class="py-3 pr-3 text-xs text-gray-400 whitespace-nowrap">${escapeHtml(dateStr)}</td>
                <td class="py-3 px-3 min-w-[200px]">
                  <div class="font-semibold text-white">${escapeHtml(tx.title)}</div>
                  <div class="text-[11px] text-gray-400">${escapeHtml(tx.category)}${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                </td>
                <td class="py-3 px-3 text-xs text-gray-300">
                  <div>${escapeHtml(tx.submitted_by_name || '-')}</div>
                  ${tx.approved_by_name ? `<div class="text-[10px] text-emerald-400/80">ACC: ${escapeHtml(tx.approved_by_name)}</div>` : ''}
                </td>
                <td class="py-3 px-3 whitespace-nowrap">${statusBadge}</td>
                <td class="py-3 px-3 text-right font-bold whitespace-nowrap ${amtClass}">${prefix}${formatRupiah(tx.amount)}</td>
                <td class="py-3 pl-3 text-right whitespace-nowrap">
                  <div class="inline-flex items-center gap-1.5">${proofBtn}${delBtn}</div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }

    // Rekap Pengeluaran per Kategori (Progress Bar)
    const breakdownEl = document.getElementById('finance-category-breakdown');
    const breakdown = Array.isArray(summary.categoryBreakdown) ? summary.categoryBreakdown : [];
    if (breakdownEl) {
      if (breakdown.length === 0) {
        breakdownEl.innerHTML = '<div class="text-xs text-gray-500 py-4 text-center">Belum ada pengeluaran approved pada periode ini.</div>';
      } else {
        breakdownEl.innerHTML = breakdown
          .map(
            (item) => `
            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold text-gray-200">${escapeHtml(item.category)}</span>
                <span class="font-bold text-rose-300">${formatRupiah(item.total)} <span class="text-gray-500 font-normal">(${item.percent}%)</span></span>
              </div>
              <div class="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div class="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500" style="width:${Math.max(4, Math.min(100, Number(item.percent) || 0))}%"></div>
              </div>
            </div>
          `
          )
          .join('');
      }
    }

    // Bind dynamic row buttons
    document.querySelectorAll('.fin-proof-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        openFinanceProofLightbox(btn.getAttribute('data-fin-proof'), btn.getAttribute('data-fin-caption') || '');
      });
    });

    document.querySelectorAll('.fin-review-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-fin-review');
        const action = btn.getAttribute('data-fin-action');
        if (!id) return;
        btn.disabled = true;
        try {
          const res = await fetch('/api/finance', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, action, monthFilter: document.getElementById('finance-month-filter')?.value || '' }),
          });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'Gagal memproses transaksi.');
          renderFinanceDashboard(result);
          showToast(result.message || 'Status transaksi diperbarui.');
        } catch (err) {
          showToast(err.message || 'Gagal memproses transaksi.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    document.querySelectorAll('.fin-delete-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-fin-delete');
        if (!id || !window.confirm('Hapus permanen transaksi kas ini?')) return;
        btn.disabled = true;
        try {
          const monthFilter = document.getElementById('finance-month-filter')?.value || '';
          const res = await fetch(`/api/finance?id=${encodeURIComponent(id)}&month=${encodeURIComponent(monthFilter)}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'Gagal menghapus transaksi.');
          renderFinanceDashboard(result);
          showToast(result.message || 'Transaksi dihapus.');
        } catch (err) {
          showToast(err.message || 'Gagal menghapus transaksi.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadFinanceData(monthOverride = '') {
    const sel = document.getElementById('finance-month-filter');
    if (sel && sel.options.length <= 2) {
      populateFinanceMonthOptions(financeState.currentMonthKey);
    }
    const month = monthOverride || sel?.value || '';
    try {
      const res = await fetch(`/api/finance?month=${encodeURIComponent(month)}&t=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Gagal memuat Buku Kas.');
      }
      renderFinanceDashboard(data);
    } catch (err) {
      console.warn('[Finance] Load error:', err?.message || err);
    }
  }

  function exportFinanceCsv() {
    const txs = Array.isArray(financeState.transactions) ? financeState.transactions : [];
    if (txs.length === 0) {
      showToast('Tidak ada data transaksi untuk diekspor.', 'error');
      return;
    }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Tanggal', 'Bulan', 'Tipe', 'Kategori', 'Judul', 'Nominal', 'Status', 'Pengaju', 'Approver', 'Catatan'];
    const rows = txs.map((t) => [
      esc(t.created_at || ''),
      esc(t.month_key || ''),
      esc(t.type === 'income' ? 'Pemasukan' : 'Pengeluaran'),
      esc(t.category || ''),
      esc(t.title || ''),
      esc(t.amount || 0),
      esc(t.status || ''),
      esc(t.submitted_by_name || ''),
      esc(t.approved_by_name || ''),
      esc(t.description || ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `loghorizon-buku-kas-${financeState.monthFilter || getJakartaMonthKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Laporan Buku Kas CSV berhasil diunduh.');
  }

  document.getElementById('finance-month-filter')?.addEventListener('change', (e) => {
    loadFinanceData(e.target.value);
  });
  document.getElementById('open-finance-modal-btn')?.addEventListener('click', openFinanceModal);
  document.getElementById('close-finance-modal-btn')?.addEventListener('click', closeFinanceModal);
  document.getElementById('cancel-finance-modal-btn')?.addEventListener('click', closeFinanceModal);
  document.getElementById('export-finance-csv-btn')?.addEventListener('click', exportFinanceCsv);
  document.getElementById('close-finance-lightbox-btn')?.addEventListener('click', () => {
    document.getElementById('finance-proof-lightbox')?.classList.add('hidden');
  });
  document.getElementById('finance-proof-lightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'finance-proof-lightbox') {
      e.target.classList.add('hidden');
    }
  });
  document.getElementById('fin-type-income-btn')?.addEventListener('click', () => setFinanceTxType('income'));
  document.getElementById('fin-type-expense-btn')?.addEventListener('click', () => setFinanceTxType('expense'));
  document.getElementById('fin-tx-amount')?.addEventListener('input', updateFinanceAmountPreview);
  document.querySelectorAll('.fin-quick-amt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const amtInput = document.getElementById('fin-tx-amount');
      if (!amtInput) return;
      const add = Number(btn.getAttribute('data-fin-quick') || 0);
      amtInput.value = String((Number(amtInput.value) || 0) + add);
      updateFinanceAmountPreview();
    });
  });

  const finDropzone = document.getElementById('fin-tx-dropzone');
  const finFileInput = document.getElementById('fin-tx-proof-file');
  finDropzone?.addEventListener('click', (e) => {
    if (e.target.id === 'fin-tx-proof-clear') return;
    finFileInput?.click();
  });
  finDropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    finDropzone.classList.add('border-emerald-400');
  });
  finDropzone?.addEventListener('dragleave', () => {
    finDropzone.classList.remove('border-emerald-400');
  });
  finDropzone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    finDropzone.classList.remove('border-emerald-400');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressProofImageFile(file);
      setFinanceProofPreview(compressed);
    } catch (err) {
      showToast(err.message || 'Gagal memproses gambar.', 'error');
    }
  });
  finFileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressProofImageFile(file);
      setFinanceProofPreview(compressed);
    } catch (err) {
      showToast(err.message || 'Gagal memproses gambar.', 'error');
    }
  });
  document.getElementById('fin-tx-proof-clear')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (finFileInput) finFileInput.value = '';
    setFinanceProofPreview('');
  });

  document.getElementById('finance-tx-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('submit-finance-tx-btn');
    const payload = {
      type: document.getElementById('fin-tx-type')?.value || 'expense',
      category: document.getElementById('fin-tx-category')?.value || 'Operasional Lainnya',
      title: document.getElementById('fin-tx-title')?.value?.trim() || '',
      amount: Number(document.getElementById('fin-tx-amount')?.value || 0),
      description: document.getElementById('fin-tx-description')?.value?.trim() || '',
      proof_image: financeState.proofDataUrl || '',
      monthFilter: document.getElementById('finance-month-filter')?.value || '',
    };
    if (!payload.title || payload.amount <= 0) {
      showToast('Judul dan nominal transaksi wajib diisi.', 'error');
      return;
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Menyimpan...';
    }
    try {
      const res = await fetch('/api/finance', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.message || 'Gagal menyimpan transaksi.');
      closeFinanceModal();
      renderFinanceDashboard(result);
      showToast(result.message || 'Transaksi berhasil dicatat.');
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan transaksi.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Simpan Transaksi';
      }
    }
  });

  enterDashboard();
})();
