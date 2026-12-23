/**
 * LogHorizon City — Admin CMS Dashboard Logic
 */

(() => {
  'use strict';

  const USER_SESSION_KEY = 'lh_user_session';
  const CATEGORIES = ['Rumah / Properti', 'Super Car', 'SUV & Offroad', 'Kendaraan Darat', 'Air Vehicle', 'Boats'];
  const DEFAULT_PROPERTY_INFO = {
    active: true,
    icHouseBadge: 'Tersedia In-Game • Uang IC',
    icHouseTitle: 'Rumah Small & Medium (Beli Pakai Uang IC)',
    icHouseDescription: 'Rumah kategori Small dan Medium tersedia secara bebas di dalam kota dan dapat dibeli langsung menggunakan Uang IC (In-Character) tanpa perlu donasi OOC.',
    auctionBadge: 'Jadwal Resmi • 1 Bulan Sekali',
    auctionTitle: 'Lelang Resmi Kota (Sebulan Sekali)',
    auctionDescription: 'Setiap 1 bulan sekali diadakan Lelang Resmi Kota untuk memperebutkan Rumah Mappingan Eksklusif dan Kendaraan Limited Edition. Seluruh warga dapat ikut sesuai syarat lelang yang diumumkan.',
  };
  const STAFF_COLORS = ['purple', 'indigo', 'fuchsia', 'amber', 'emerald', 'sky', 'rose'];
  const STAFF_DIVISIONS = [
    { value: 'Founder', label: 'Founder & Owner' },
    { value: 'Developer', label: 'Developer' },
    { value: 'Admin', label: 'Admin' },
    { value: 'Staff & Helper', label: 'Staff & Helper' },
    { value: 'Official Streamer', label: 'Official Streamer' },
  ];
  const {
    OFFICIAL_STAFF_ROLES,
    escapeHtml,
    safeMediaUrl,
    safeLinkUrl,
    formatRupiah,
    formatDateShortId,
    getJakartaMonthKey,
    formatMonthLabelId,
    calculateSpenderTier,
    resolveCanonicalStaffRole,
  } = window.LHShared;

  async function safeParseResponse(res) {
    if (window.LHShared?.safeParseResponse) {
      return window.LHShared.safeParseResponse(res);
    }
    const rawText = await res.text();
    const cleaned = String(rawText || '').trim();
    try {
      return { ok: res.ok, status: res.status, isHtml: false, data: JSON.parse(cleaned) };
    } catch {
      return {
        ok: false,
        status: res.status,
        isHtml: /^</.test(cleaned),
        data: { success: false, message: `Server sedang sibuk atau gangguan sementara (HTTP ${res.status}).` },
      };
    }
  }

  const safeApiFetch = (...args) => window.LHShared.safeApiFetch(...args);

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

  const DEFAULT_GLOBAL_CFG = window.LHShared?.DEFAULT_GLOBAL_CONFIG || {};

  let cmsData = {
    server: {
      name: DEFAULT_GLOBAL_CFG.serverName || 'LogHorizon City',
      ip: DEFAULT_GLOBAL_CFG.serverHost || '82.25.36.26',
      port: DEFAULT_GLOBAL_CFG.serverPort || 7035,
      mode: DEFAULT_GLOBAL_CFG.serverMode || 'N:RP V0.1.6',
      discordUrl: DEFAULT_GLOBAL_CFG.discordInviteUrl || 'https://discord.gg/XkyGGmVaH3',
    },
    announcement: { active: true, text: '', link: '#cara-main' },
    downloads: {
      androidApkUrl: 'https://resa-mp.com',
      androidPlayStoreUrl: '',
      androidOfficialUrl: 'https://resa-mp.com',
      iosOtaManifestUrl: 'itms-services://?action=download-manifest&url=https%3A%2F%2Fresa-mp.com%2Fapi%2Fios%2Fmanifest',
      iosIpaUrl: 'https://resa-mp.com',
      iosOfficialUrl: 'https://resa-mp.com',
      pcClientUrl: 'https://www.mediafire.com/file/qepgvmrnteb6cbs/Bahan_GTA_SAMP_PC_LAPTOP.rar/file',
      androidLauncherUrl: 'https://resa-mp.com',
    },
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
  let staffSearchQuery = '';
  let staffDivisionFilter = 'ALL';
  const openFactionIndices = new Set();
  const openRuleKeys = new Set();
  const openFaqIndices = new Set();
  const openGalleryIndices = new Set();
  const openQuickPromoIndices = new Set();
  let bulkPromoVehicleFilter = '';
  let adminChangelogs = [];
  let adminChangelogFilter = 'Semua';
  let pendingAiUpdate = null;
  let isUnsavedDirty = false;
  let unsavedChangeCount = 0;
  const cmsSyncChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lhcity_cms_sync') : null;

  const showToast = (msg, type = 'success') => window.LHShared.showToast(msg, type);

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

  function setDirty(isDirty, resetCount = false) {
    const nextDirty = Boolean(isDirty);
    if (!nextDirty || resetCount) {
      unsavedChangeCount = 0;
    } else {
      unsavedChangeCount += 1;
    }
    isUnsavedDirty = nextDirty;
    const badge = document.getElementById('save-status-badge');
    const dot = document.getElementById('save-status-dot');
    const text = document.getElementById('save-status-text');
    const countPill = document.getElementById('unsaved-count-pill');
    const publishBtn = document.getElementById('publish-btn');
    if (countPill) {
      countPill.textContent = String(unsavedChangeCount);
      countPill.classList.toggle('hidden', !isUnsavedDirty || unsavedChangeCount <= 0);
    }
    if (publishBtn) {
      publishBtn.classList.toggle('ring-2', isUnsavedDirty);
      publishBtn.classList.toggle('ring-violet-400/60', isUnsavedDirty);
    }
    if (typeof updateDashboardMetrics === 'function') updateDashboardMetrics();
    if (!badge || !dot || !text) return;

    if (isDirty) {
      badge.className =
        'hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-violet-500/15 border border-violet-500/40 text-[11px] font-semibold text-violet-300 whitespace-nowrap shrink-0';
      dot.className = 'size-1.5 rounded-full bg-violet-400 shrink-0';
      text.textContent = 'Unsaved';
    } else {
      badge.className = 'hidden';
      dot.className = 'size-1.5 rounded-full bg-emerald-400 shrink-0';
      text.textContent = 'Live';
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

  function setAuthGateState(mode, detailMsg = '') {
    const gate = document.getElementById('admin-auth-gate');
    const loadingCard = document.getElementById('auth-gate-loading');
    const errorCard = document.getElementById('auth-gate-error');
    const statusText = document.getElementById('auth-gate-status-text');
    const errMsgEl = document.getElementById('auth-gate-error-msg');
    if (!gate) return;
    if (mode === 'hidden') {
      gate.classList.add('hidden');
      return;
    }
    gate.classList.remove('hidden');
    if (mode === 'error') {
      loadingCard?.classList.add('hidden');
      errorCard?.classList.remove('hidden');
      if (errMsgEl && detailMsg) errMsgEl.textContent = detailMsg;
    } else {
      errorCard?.classList.add('hidden');
      loadingCard?.classList.remove('hidden');
      if (statusText) statusText.textContent = detailMsg || 'Memverifikasi akses sesi...';
    }
  }

  document.getElementById('auth-gate-retry-btn')?.addEventListener('click', () => {
    enterDashboard(0);
  });

  async function enterDashboard(attempt = 0) {
    setAuthGateState(
      'loading',
      attempt === 0
        ? 'Memverifikasi akses sesi...'
        : `Koneksi server sementara terganggu, mencoba ulang (${attempt + 1}/3)...`
    );
    try {
      const { res: response, data: session, isHtml } = await safeApiFetch(`/api/me?t=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (response.status === 401) {
        serverSession = null;
        window.location.replace('/api/auth/discord?next=/admin');
        return;
      }
      if (response.status === 403) {
        serverSession = null;
        window.location.replace('/?unauthorized=1');
        return;
      }
      if (!response.ok || isHtml || !session) {
        console.warn(`[LHC Admin] Temporary auth check failure (HTTP ${response.status}), attempt ${attempt + 1}`);
        if (attempt < 2) {
          const waitSec = attempt === 0 ? 1.5 : 3;
          setAuthGateState(
            'loading',
            `Server sibuk (HTTP ${response.status}), mencoba ulang dalam ${waitSec} detik (${attempt + 1}/2)...`
          );
          showToast('Koneksi sementara terganggu, mencoba ulang verifikasi sesi...', 'error');
          setTimeout(() => enterDashboard(attempt + 1), 1500 * (attempt + 1));
          return;
        }
        const failMsg = session?.message || session?.error || `Server mengembalikan status HTTP ${response.status} saat memverifikasi sesi.`;
        setAuthGateState('error', failMsg);
        showToast('Gagal memverifikasi sesi dari server. Periksa koneksi Anda lalu muat ulang halaman.', 'error');
        return;
      }
      const canPanel = Boolean(session?.canAccessAdminPanel);
      const canStaffPanel = Boolean(session?.canAccessStaffPanel || session?.isStaff);
      const isOwner = Boolean(session?.isOwner || session?.isFounder || session?.role === 'owner');
      if (session?.authenticated && canPanel && session.user?.id) {
        serverSession = {
          username: session.user.displayName || session.user.username || 'Admin',
          discordId: session.user.id,
          role: session.role || (isOwner ? 'owner' : 'admin'),
          isOwner,
          isFounder: isOwner,
          isStaff: canStaffPanel,
          isAdmin: canPanel,
          canAccessCoreCms: canPanel,
          canAccessAdminPanel: canPanel,
          canAccessStaffPanel: canStaffPanel,
          staffRole: session.staffRole || (isOwner ? 'Founder / Owner' : 'Administrator'),
          canAccessFinance: Boolean(session.canAccessFinance),
          isFinanceApprover: Boolean(session.isFinanceApprover),
          isFinanceSubmitter: Boolean(session.isFinanceSubmitter),
          financeRoleLabel: session.financeRoleLabel || '',
          authType: 'discord',
          avatar: session.user.avatarUrl || '/assets/Logo%20LHC.png',
        };
        try {
          localStorage.setItem(USER_SESSION_KEY, JSON.stringify({
            discordUser: {
              ...session.user,
              role: serverSession.role,
              can_access_admin_panel: 1,
            },
            role: serverSession.role,
            can_access_admin_panel: 1,
            isAdmin: true,
            isStaff: canStaffPanel,
            canAccessAdminPanel: true,
            canAccessStaffPanel: canStaffPanel,
            isFounder: isOwner,
            savedAt: Date.now(),
          }));
        } catch {}
      } else if (session?.authenticated && canStaffPanel) {
        serverSession = null;
        window.location.replace('/staff?notice=admin_access_disabled');
        return;
      } else {
        serverSession = null;
        window.location.replace('/?unauthorized=1');
        return;
      }
    } catch (error) {
      console.warn('[LHC Admin] Temporary network error verifying server session:', error);
      if (attempt < 2) {
        setAuthGateState('loading', `Gangguan jaringan, mencoba ulang (${attempt + 1}/2)...`);
        showToast('Koneksi sementara terganggu, mencoba ulang verifikasi sesi...', 'error');
        setTimeout(() => enterDashboard(attempt + 1), 1500 * (attempt + 1));
        return;
      }
      setAuthGateState('error', error?.message || 'Gagal terhubung ke server untuk memverifikasi sesi. Coba muat ulang halaman.');
      showToast('Gagal terhubung ke server untuk memverifikasi sesi. Coba muat ulang halaman.', 'error');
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

    if (nameDesktop) {
      nameDesktop.textContent = adminName;
      nameDesktop.classList.toggle('founder-name-gold', Boolean(session.isFounder));
    }
    if (nameMobile) {
      nameMobile.textContent = adminName;
      nameMobile.classList.toggle('founder-name-gold', Boolean(session.isFounder));
    }
    if (avatarDesktop) {
      avatarDesktop.src = adminAvatar;
      avatarDesktop.classList.toggle('founder-avatar-ring', Boolean(session.isFounder));
    }
    if (avatarMobile) {
      avatarMobile.src = adminAvatar;
      avatarMobile.classList.toggle('founder-avatar-ring', Boolean(session.isFounder));
    }
    document.getElementById('logged-admin-crown')?.classList.toggle('hidden', !session.isFounder);
    document.getElementById('logged-admin-crown-mobile')?.classList.toggle('hidden', !session.isFounder);
    document.getElementById('logged-admin-profile-card')?.classList.toggle('founder-card-surface', Boolean(session.isFounder));
    const roleLabel = document.getElementById('logged-admin-role-label');
    if (roleLabel) {
      roleLabel.textContent = session.isFounder
        ? '👑 FOUNDER / OWNER'
        : session.staffRole || (session.isStaff ? 'Staff & Helper' : 'Administrator');
      roleLabel.classList.toggle('text-violet-300', Boolean(session.isFounder));
    }

    const canCoreCms = Boolean(session.canAccessAdminPanel);
    if (!canCoreCms) {
      window.location.replace('/staff?notice=admin_access_disabled');
      return;
    }
    document.querySelectorAll('.cms-tab-btn').forEach((btn) => {
      const tab = btn.getAttribute('data-cms-tab');
      if (!canCoreCms && tab !== 'bug-reports' && tab !== 'verification') {
        btn.classList.add('hidden');
      }
    });
    if (!canCoreCms) {
      document.getElementById('publish-btn')?.classList.add('hidden');
      document.getElementById('bottom-publish-btn')?.classList.add('hidden');
      document.getElementById('admin-kpi-strip')?.classList.add('hidden');
      document.querySelectorAll('[data-nav-group="konten"]').forEach((grp) => grp.classList.add('hidden'));
      document.querySelectorAll('[data-nav-group="ekonomi"] > button').forEach((btn) => {
        if (btn.getAttribute('data-cms-tab') !== 'verification') btn.classList.add('hidden');
      });
      document.querySelectorAll('[data-nav-group="ekonomi"] > div').forEach((lbl) => lbl.classList.add('hidden'));
      document.getElementById('verification-send-btn')?.classList.add('hidden');
      document.getElementById('verification-update-btn')?.classList.add('hidden');
      document.getElementById('staff-support-mode-banner')?.classList.remove('hidden');
      const roleSpan = document.getElementById('staff-mode-role-name');
      if (roleSpan) roleSpan.textContent = session.staffRole || 'Staff & Helper';
    }
    if (!session.isFounder) {
      document.querySelectorAll('#gs-discord-integrations-card input').forEach((inp) => {
        inp.disabled = true;
        inp.classList.add('opacity-60', 'cursor-not-allowed');
      });
    }

    const navBtnFinance = document.getElementById('nav-btn-finance');
    const navPillFinance = document.getElementById('nav-pill-finance');
    if (navBtnFinance) navBtnFinance.classList.toggle('hidden', !canCoreCms || !session.canAccessFinance);
    if (navPillFinance) navPillFinance.classList.toggle('hidden', !canCoreCms || !session.canAccessFinance);

    setAuthGateState('hidden');
    dashboardView.style.display = '';
    dashboardView.classList.remove('hidden');
    if (canCoreCms) {
      await loadCmsData();
      loadServerUpdates().catch(() => {});
      loadAdminEvents().catch(() => {});
      loadVouchers().catch(() => {});
      loadAuditLogs().catch(() => {});
      loadPermissionsPanel().catch(() => {});
      if (session.canAccessFinance) {
        loadFinanceData().catch(() => {});
      }
    } else {
      switchTab('bug-reports');
    }
    loadBugReports().catch(() => {});
    loadAdminServerStatus().catch(() => {});
    setInterval(() => {
      if (!document.hidden) loadAdminServerStatus().catch(() => {});
    }, 30000);
  }

  async function loadAdminServerStatus() {
    const hdrText = document.getElementById('admin-server-status-text');
    const onlineEl = document.getElementById('metric-online-players');
    const metaEl = document.getElementById('metric-online-meta');
    const ipPort = `${cmsData.server?.ip || '82.25.36.26'}:${cmsData.server?.port || 7035}`;
    try {
      const res = await fetch(`/api/server-status?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.online === false) {
        if (hdrText) hdrText.textContent = 'Server Offline';
        if (onlineEl) onlineEl.textContent = `Offline`;
        if (metaEl) metaEl.textContent = `${data.ip || ipPort} • ${data.gamemode || 'N:RP V0.1.6'}`;
      } else if (data?.online && !data.standby) {
        const playersTxt = `${data.players ?? 0} / ${data.maxPlayers ?? 100}`;
        if (hdrText) hdrText.textContent = `Server ${data.players ?? 0}/${data.maxPlayers ?? 100}`;
        if (onlineEl) onlineEl.textContent = playersTxt;
        if (metaEl) metaEl.textContent = `${data.ip || ipPort} • ${data.gamemode || 'N:RP V0.1.6'}`;
      } else {
        if (hdrText) hdrText.textContent = `Server 0/${data?.maxPlayers ?? 100}`;
        if (onlineEl) onlineEl.textContent = `0 / ${data?.maxPlayers ?? 100}`;
        if (metaEl) metaEl.textContent = `${ipPort} • ${data?.gamemode || 'N:RP V0.1.6'}`;
      }
    } catch {
      if (hdrText) hdrText.textContent = `Server Ready`;
    }
  }

  document.getElementById('logout-btn')?.addEventListener('click', handleLogout);
  document.getElementById('logout-btn-mobile')?.addEventListener('click', handleLogout);

  // =========================================================================
  // TABS (SYNCHRONIZED DESKTOP SIDEBAR + COLLAPSIBLE MOBILE DRAWER + PILLS)
  // =========================================================================
  function toggleAdminMobileSidebar(forceOpen) {
    const sidebar = document.getElementById('admin-sidebar');
    const backdrop = document.getElementById('admin-sidebar-backdrop');
    if (!sidebar) return;
    const isClosed = sidebar.classList.contains('-translate-x-full');
    const open = typeof forceOpen === 'boolean' ? forceOpen : isClosed;
    sidebar.classList.toggle('-translate-x-full', !open);
    sidebar.classList.toggle('translate-x-0', open);
    if (backdrop) backdrop.classList.toggle('hidden', !open);
  }
  document.getElementById('admin-mobile-sidebar-btn')?.addEventListener('click', () => toggleAdminMobileSidebar());
  document.getElementById('admin-sidebar-backdrop')?.addEventListener('click', () => toggleAdminMobileSidebar(false));
  document.getElementById('admin-sidebar-close-btn')?.addEventListener('click', () => toggleAdminMobileSidebar(false));

  const ADMIN_TAB_TITLES = {
    'ai-copilot': 'AI CMS Copilot',
    'ai-memory': 'Memori & Pengetahuan AI',
    'bug-reports': 'Laporan & Bug Tracker',
    'audit-logs': 'Admin Activity Audit Log',
    server: 'Server & Video Hero',
    changelogs: 'Update Kota',
    events: 'Kalender Event & Jadwal',
    factions: 'Karir & Badside',
    rules: 'Peraturan, Galeri & FAQ',
    catalog: 'Katalog Kendaraan',
    promos: 'Kode Promo & Referral Streamer',
    'top-spenders': 'Top Spender',
    finance: 'Keuangan Kas',
    'discord-users': 'Staff & Izin Panel',
    verification: 'Verification Panel',
  };

  function switchTab(target) {
    toggleAdminMobileSidebar(false);
    const titleEl = document.getElementById('admin-header-tab-title');
    if (titleEl && ADMIN_TAB_TITLES[target]) {
      titleEl.textContent = ADMIN_TAB_TITLES[target];
    }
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
        } else if (target === 'verification') {
          loadVerificationPanel();
        } else if (target === 'changelogs') {
          loadServerUpdates();
        } else if (target === 'events') {
          loadAdminEvents();
        } else if (target === 'catalog') {
          renderAllTabs();
        } else if (target === 'promos') {
          loadVouchers();
        } else if (target === 'audit-logs') {
          loadAuditLogs();
        } else if (target === 'bug-reports') {
          loadBugReports();
        } else if (target === 'discord-users') {
          loadPermissionsPanel();
        }
      }
    });
  });

  let verificationLoaded = false;
  const VERIFICATION_DEFAULTS = {
    author: 'Loghorizon Roleplay | Pengambilan Role Civilian',
    title: 'SELAMAT DATANG DI LOGHORIZON ROLEPLAY',
    description: 'Baca peraturan server, lalu tekan tombol Verify untuk mendapatkan role warga.',
    thumbnailUrl: '',
    color: '#5865f2',
    footer: 'LogHorizon Roleplay',
    buttonEnabled: true,
    buttonLabel: 'Verify',
    buttonEmoji: '✅',
    buttonStyle: 'success',
    reactionEnabled: false,
    reactionEmoji: '✅',
  };

  function verificationElement(id) {
    return document.getElementById(`verification-${id}`);
  }

  function readVerificationForm() {
    return {
      channelId: verificationElement('channel-id')?.value.trim() || '',
      roleId: verificationElement('role-id')?.value.trim() || '',
      unverifiedRoleId: verificationElement('unverified-role-id')?.value.trim() || '',
      author: verificationElement('author')?.value || '',
      title: verificationElement('title')?.value || '',
      description: verificationElement('description')?.value || '',
      thumbnailUrl: verificationElement('thumbnail')?.value.trim() || '',
      color: verificationElement('color')?.value || '#5865f2',
      footer: verificationElement('footer')?.value || '',
      buttonEnabled: Boolean(verificationElement('button-enabled')?.checked),
      buttonLabel: verificationElement('button-label')?.value || '',
      buttonEmoji: verificationElement('button-emoji')?.value || '',
      buttonStyle: verificationElement('button-style')?.value || 'success',
      reactionEnabled: Boolean(verificationElement('reaction-enabled')?.checked),
      reactionEmoji: verificationElement('reaction-emoji')?.value || '',
    };
  }

  function populateVerificationOptions(selectId, options, placeholder, formatLabel) {
    const select = verificationElement(selectId);
    if (!select) return;
    select.replaceChildren(new Option(placeholder, ''));
    options.forEach((item) => {
      const option = new Option(formatLabel(item), item.id);
      select.add(option);
    });
  }

  function applyVerificationConfig(config = {}) {
    const values = { ...VERIFICATION_DEFAULTS, ...config };
    const fields = {
      'channel-id': values.channelId || '',
      'role-id': values.roleId || '',
      'unverified-role-id': values.unverifiedRoleId || '',
      author: values.author,
      title: values.title,
      description: values.description,
      thumbnail: values.thumbnailUrl || '',
      color: /^#[\da-f]{6}$/i.test(values.color) ? values.color : '#5865f2',
      footer: values.footer,
      'button-label': values.buttonLabel,
      'button-emoji': values.buttonEmoji,
      'button-style': values.buttonStyle,
      'reaction-emoji': values.reactionEmoji,
    };
    Object.entries(fields).forEach(([id, value]) => {
      const input = verificationElement(id);
      if (input) input.value = value;
    });
    const buttonEnabled = verificationElement('button-enabled');
    const reactionEnabled = verificationElement('reaction-enabled');
    if (buttonEnabled) buttonEnabled.checked = Boolean(values.buttonEnabled);
    if (reactionEnabled) reactionEnabled.checked = Boolean(values.reactionEnabled);
    ['channel-select', 'role-select', 'unverified-select'].forEach((id) => {
      const select = verificationElement(id);
      const value = id === 'channel-select' ? values.channelId : id === 'role-select' ? values.roleId : values.unverifiedRoleId;
      if (select && Array.from(select.options).some((option) => option.value === value)) select.value = value || '';
    });
    renderVerificationPreview();
  }

  function renderVerificationPreview() {
    const config = readVerificationForm();
    const preview = verificationElement('preview-embed');
    if (preview) preview.style.borderLeftColor = /^#[\da-f]{6}$/i.test(config.color) ? config.color : '#5865f2';
    const author = verificationElement('preview-author');
    const title = verificationElement('preview-title');
    const description = verificationElement('preview-description');
    const footer = verificationElement('preview-footer');
    const time = verificationElement('preview-time');
    if (author) author.textContent = config.author;
    if (title) title.textContent = config.title || 'Judul Verification';
    if (description) description.textContent = config.description || 'Deskripsi pesan verifikasi akan tampil di sini.';
    if (footer) footer.textContent = config.footer || 'LogHorizon Roleplay';
    if (time) time.textContent = new Date().toLocaleString('id-ID');

    const thumbnail = verificationElement('preview-thumbnail');
    let thumbnailUrl = '';
    try {
      const parsed = new URL(config.thumbnailUrl);
      if (parsed.protocol === 'https:') thumbnailUrl = safeMediaUrl(config.thumbnailUrl);
    } catch {}
    if (thumbnail) {
      thumbnail.classList.toggle('hidden', !thumbnailUrl);
      if (thumbnailUrl) thumbnail.src = thumbnailUrl;
      else thumbnail.removeAttribute('src');
    }

    const button = verificationElement('preview-button');
    const buttonStyles = { success: 'bg-emerald-600', primary: 'bg-indigo-600', secondary: 'bg-gray-600' };
    if (button) {
      button.className = `mt-2 inline-flex items-center gap-1.5 rounded px-4 py-2 text-xs font-semibold text-white ${buttonStyles[config.buttonStyle] || buttonStyles.success}`;
      button.classList.toggle('hidden', !config.buttonEnabled);
      button.textContent = `${config.buttonEmoji} ${config.buttonLabel || 'Verify'}`;
    }
    const reaction = verificationElement('preview-reaction');
    if (reaction) {
      reaction.classList.toggle('hidden', !config.reactionEnabled);
      reaction.firstChild.textContent = `${config.reactionEmoji} `;
    }
  }

  function setVerificationStatus(message, type = 'info') {
    const status = verificationElement('status');
    if (!status) return;
    status.textContent = message;
    status.className = `rounded-xl border px-4 py-3 text-sm ${
      type === 'error'
        ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
        : type === 'success'
          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
          : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-200'
    }`;
  }

  async function verificationRequest(method = 'GET', body = null) {
    const response = await fetch('/api/admin/verification', {
      method,
      credentials: 'include',
      cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.success !== true) {
      throw new Error(result?.message || `Permintaan gagal (HTTP ${response.status}).`);
    }
    return result;
  }

  async function loadVerificationPanel(force = false) {
    if (verificationLoaded && !force) return;
    setVerificationStatus('Memuat konfigurasi dan daftar channel/role dari bot Discord...');
    try {
      const result = await verificationRequest();
      const channels = result.bot?.channels || [];
      const roles = result.bot?.roles || [];
      populateVerificationOptions(
        'channel-select',
        channels,
        'Pilih channel dari bot',
        (item) => `#${item.name} (${item.id})`
      );
      populateVerificationOptions('role-select', roles, 'Pilih role dari bot', (item) => `${item.name} (${item.id})`);
      populateVerificationOptions('unverified-select', roles, 'Tidak mencabut role', (item) => `${item.name} (${item.id})`);
      applyVerificationConfig(result.config || VERIFICATION_DEFAULTS);

      const botStatus = verificationElement('bot-status');
      if (botStatus) {
        botStatus.textContent = result.bot?.connected ? 'Bot terhubung' : 'Bot belum terhubung';
        botStatus.className = `px-3 py-1.5 rounded-full border text-xs font-semibold ${
          result.bot?.connected
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
            : 'bg-violet-500/10 border-violet-500/30 text-zinc-200'
        }`;
      }
      const messageId = verificationElement('message-id');
      const updateButton = verificationElement('update-btn');
      if (messageId) messageId.textContent = result.messageId ? `Message ID: ${result.messageId}` : 'Belum ada pesan verifikasi tersimpan.';
      if (updateButton) updateButton.disabled = !result.messageId;
      verificationLoaded = true;
      if (!result.bot?.connected) {
        setVerificationStatus(result.botMessage || 'Bot belum terhubung. Periksa URL dan secret bridge di konfigurasi deployment.', 'error');
      } else {
        setVerificationStatus('Konfigurasi dan metadata Discord berhasil dimuat.', 'success');
      }
    } catch (error) {
      setVerificationStatus(error.message || 'Gagal memuat Verification Panel.', 'error');
      console.error('[LHC Admin] Failed to load verification settings:', error);
    }
  }

  async function runVerificationAction(action) {
    const sendButton = verificationElement('send-btn');
    const updateButton = verificationElement('update-btn');
    if (sendButton) sendButton.disabled = true;
    if (updateButton) updateButton.disabled = true;
    setVerificationStatus(action === 'send' ? 'Menyimpan konfigurasi dan mengirim pesan ke Discord...' : 'Menyimpan konfigurasi dan memperbarui pesan Discord...');
    try {
      const result = await verificationRequest('POST', { action, config: readVerificationForm() });
      const messageId = verificationElement('message-id');
      if (messageId) messageId.textContent = `Message ID: ${result.messageId}`;
      if (updateButton) updateButton.disabled = false;
      setVerificationStatus(result.message || 'Pengaturan verifikasi berhasil diterapkan.', 'success');
      showToast(result.message || 'Pengaturan verifikasi berhasil diterapkan.', 'success');
    } catch (error) {
      setVerificationStatus(error.message || 'Gagal menerapkan pengaturan verifikasi.', 'error');
      showToast(error.message || 'Gagal menerapkan pengaturan verifikasi.', 'error');
      console.error('[LHC Admin] Verification action failed:', error);
    } finally {
      if (sendButton) sendButton.disabled = false;
      if (updateButton && !verificationElement('message-id')?.textContent.includes('Message ID:')) updateButton.disabled = true;
    }
  }

  document.querySelectorAll('.verification-input').forEach((input) => {
    input.addEventListener('input', renderVerificationPreview);
    input.addEventListener('change', renderVerificationPreview);
  });
  [
    ['channel-select', 'channel-id'],
    ['role-select', 'role-id'],
    ['unverified-select', 'unverified-role-id'],
  ].forEach(([selectId, inputId]) => {
    verificationElement(selectId)?.addEventListener('change', (event) => {
      verificationElement(inputId).value = event.target.value;
    });
  });
  verificationElement('send-btn')?.addEventListener('click', () => runVerificationAction('send'));
  verificationElement('update-btn')?.addEventListener('click', () => runVerificationAction('update'));
  verificationElement('refresh-btn')?.addEventListener('click', () => loadVerificationPanel(true));
  renderVerificationPreview();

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
        ? 'text-[11px] font-medium text-emerald-400 mt-0.5 truncate'
        : 'text-[11px] font-medium text-violet-400 mt-0.5 truncate';
    }
    if (!badge || !dot || !text) return;

    if (isConnected) {
      badge.className =
        'hidden sm:inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-zinc-900 border border-emerald-500/30 text-[11px] font-medium text-emerald-300 tabular-nums whitespace-nowrap shrink-0';
      dot.className = 'size-2 rounded-full bg-emerald-400 shrink-0';
      text.textContent = 'D1';
    } else {
      badge.className =
        'hidden sm:inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-zinc-900 border border-rose-500/40 text-[11px] font-medium text-rose-300 tabular-nums whitespace-nowrap shrink-0';
      dot.className = 'size-2 rounded-full bg-rose-400 shrink-0';
      text.textContent = 'D1 Offline';
    }
  }

  function updateDashboardMetrics() {
    const vehicles = Array.isArray(cmsData.vehicles) ? cmsData.vehicles : [];
    const totalSold = vehicles.reduce((acc, v) => acc + Math.max(0, Number(v?.sold) || 0), 0);
    const totalLimitedRemaining = vehicles.reduce((acc, v) => {
      const limit = getVehicleSlotLimit(v);
      if (!v || limit <= 0) return acc;
      return acc + Math.max(0, limit - Math.max(0, Number(v.sold) || 0));
    }, 0);
    const spenders = Array.isArray(cmsData.topSpenders) ? cmsData.topSpenders : [];
    const currentMonthKey = cmsData._currentMonthKey || getJakartaMonthKey();
    const monthlyDonasiTotal = spenders
      .filter((s) => s && s.periode !== 'all_time' && (!s.month_key || s.month_key === currentMonthKey))
      .reduce((acc, s) => acc + Math.max(0, Number(s.total_donasi) || 0), 0);
    const pendingOrdersCount = (Array.isArray(cmsData.donationOrders) ? cmsData.donationOrders : []).filter(
      (o) => o && o.status === 'pending'
    ).length;
    const wargaCount = getRegisteredWargaList().length;
    const staff = Array.isArray(cmsData.staff) ? cmsData.staff : [];
    const streamerCount = staff.filter(
      (s) => s?.role === 'Official Streamer' || s?.division === 'Official Streamer' ||
        (Array.isArray(s?.extraRoles) && s.extraRoles.some((er) => er?.role === 'Official Streamer'))
    ).length;

    const factions = Array.isArray(cmsData.factions) ? cmsData.factions : [];
    const mReg = document.getElementById('metric-registered-users');
    const mDon = document.getElementById('metric-monthly-donations');
    const mPend = document.getElementById('metric-pending-orders');
    const mRem = document.getElementById('metric-slots-remaining');
    const mv = document.getElementById('metric-vehicles');
    const ms = document.getElementById('metric-slots');
    const msp = document.getElementById('metric-spenders');
    const mst = document.getElementById('metric-staff');
    const mstr = document.getElementById('metric-streamers');
    if (mReg) mReg.textContent = String(wargaCount);
    if (mDon) mDon.textContent = formatRupiah(monthlyDonasiTotal);
    if (mPend) mPend.textContent = String(pendingOrdersCount);
    if (mRem) mRem.textContent = `${totalLimitedRemaining} Limited`;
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

  document.getElementById('metric-pending-orders-card')?.addEventListener('click', () => {
    switchTab('top-spenders');
  });

  async function loadCmsData() {
    try {
      let res = null;
      try {
        const apiRes = await fetch(`/api/site-data?admin=1&t=${Date.now()}`, {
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
    document.getElementById('srv-ip').value = cmsData.server?.ip || '82.25.36.26';
    document.getElementById('srv-port').value = cmsData.server?.port || 7035;
    const srvModeEl = document.getElementById('srv-mode');
    if (srvModeEl) srvModeEl.value = cmsData.server?.mode || cmsData.globalSettings?.serverMode || 'N:RP V0.1.6';
    document.getElementById('srv-discord').value = cmsData.server?.discordUrl || cmsData.globalSettings?.discordInviteUrl || 'https://discord.gg/XkyGGmVaH3';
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
      const bannerEl = document.getElementById('popup-ann-banner-url');
      if (bannerEl) {
        bannerEl.value = cmsData.popupAnnouncement?.banner_url || cmsData.popupAnnouncement?.image_url || '';
        popupMediaControl?.sync();
      }
    }
    const dlSrc = cmsData.globalSettings?.downloadLinks || cmsData.downloads || {};
    if (document.getElementById('dl-android-apk-url')) document.getElementById('dl-android-apk-url').value = dlSrc.androidApkUrl || dlSrc.androidLauncherUrl || 'https://resa-mp.com';
    const isPlaceholderDl = (u) => /^https?:\/\/(?:www\.)?(?:google\.com|mediafire\.com)\/?$/i.test(String(u || '').trim());
    if (document.getElementById('dl-android-playstore-url')) document.getElementById('dl-android-playstore-url').value = isPlaceholderDl(dlSrc.androidPlayStoreUrl) ? '' : (dlSrc.androidPlayStoreUrl || '');
    if (document.getElementById('dl-android-official-url')) document.getElementById('dl-android-official-url').value = dlSrc.androidOfficialUrl || 'https://resa-mp.com';
    if (document.getElementById('dl-ios-ota-url')) document.getElementById('dl-ios-ota-url').value = dlSrc.iosOtaManifestUrl || 'itms-services://?action=download-manifest&url=https%3A%2F%2Fresa-mp.com%2Fapi%2Fios%2Fmanifest';
    if (document.getElementById('dl-ios-ipa-url')) document.getElementById('dl-ios-ipa-url').value = dlSrc.iosIpaUrl || 'https://resa-mp.com';
    if (document.getElementById('dl-ios-official-url')) document.getElementById('dl-ios-official-url').value = dlSrc.iosOfficialUrl || 'https://resa-mp.com';
    const DEFAULT_PC_MEDIAFIRE_URL = 'https://www.mediafire.com/file/qepgvmrnteb6cbs/Bahan_GTA_SAMP_PC_LAPTOP.rar/file';
    if (document.getElementById('dl-pc-url')) document.getElementById('dl-pc-url').value = dlSrc.pcClientUrl === undefined || isPlaceholderDl(dlSrc.pcClientUrl) ? DEFAULT_PC_MEDIAFIRE_URL : (dlSrc.pcClientUrl || '');
    if (document.getElementById('gs-update-channel-id')) {
      document.getElementById('gs-update-channel-id').value = cmsData.globalSettings?.discordUpdateChannelId || '1575522888981946473';
    }
    if (document.getElementById('gs-update-webhook-url')) {
      document.getElementById('gs-update-webhook-url').value = cmsData.globalSettings?.discordUpdateWebhookUrl || '';
    }
    if (document.getElementById('gs-webhook-bug')) {
      document.getElementById('gs-webhook-bug').value = cmsData.globalSettings?.webhookBugReport || '';
    }
    if (document.getElementById('gs-webhook-promo')) {
      document.getElementById('gs-webhook-promo').value = cmsData.globalSettings?.webhookPromo || '';
    }
    const propInfo = { ...DEFAULT_PROPERTY_INFO, ...(cmsData.propertyInfo || {}) };
    if (document.getElementById('prop-info-active')) document.getElementById('prop-info-active').checked = propInfo.active !== false;
    if (document.getElementById('prop-ic-badge')) document.getElementById('prop-ic-badge').value = propInfo.icHouseBadge || '';
    if (document.getElementById('prop-ic-title')) document.getElementById('prop-ic-title').value = propInfo.icHouseTitle || '';
    if (document.getElementById('prop-ic-desc')) document.getElementById('prop-ic-desc').value = propInfo.icHouseDescription || '';
    if (document.getElementById('prop-auction-badge')) document.getElementById('prop-auction-badge').value = propInfo.auctionBadge || '';
    if (document.getElementById('prop-auction-title')) document.getElementById('prop-auction-title').value = propInfo.auctionTitle || '';
    if (document.getElementById('prop-auction-desc')) document.getElementById('prop-auction-desc').value = propInfo.auctionDescription || '';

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
    'srv-mode',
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
    'popup-ann-banner-url',
    'dl-pc-url',
    'dl-android-url',
    'dl-voice-url',
    'gs-update-channel-id',
    'gs-update-webhook-url',
    'gs-webhook-bug',
    'gs-webhook-promo',
    'badside-status',
    'badside-title',
    'badside-desc',
    'prop-info-active',
    'prop-ic-badge',
    'prop-ic-title',
    'prop-ic-desc',
    'prop-auction-badge',
    'prop-auction-title',
    'prop-auction-desc',
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => setDirty(true));
    el.addEventListener('change', () => setDirty(true));
  });

  // =========================================================================
  // TAB 3: VEHICLES EDITOR (SEARCH + FILTER + QUICK -/+ SLOT)
  // =========================================================================
  function getVehicleSlotLimit(vehicle) {
    const raw = vehicle?.maxSlot ?? vehicle?.maxSlots ?? vehicle?.limit ?? vehicle?.stock;
    if (raw === null || raw === undefined || raw === '') return -1;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : -1;
  }

  function isVehicleSlotUnlimited(vehicle) {
    return getVehicleSlotLimit(vehicle) <= 0;
  }

  function getSlotBadgeHtml(sold, maxSlot, _isUnlimited = false) {
    const max = Number(maxSlot);
    if (maxSlot === null || maxSlot === undefined || maxSlot === '' || !Number.isFinite(max) || max <= 0) {
      return '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">UNLIMITED SLOT</span>';
    }
    const s = Number(sold) || 0;
    return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-200 border border-purple-500/35">${s}/${Math.round(max)} SLOT</span>`;
  }

  function formatVehicleSlot(vehicle) {
    const maxSlot = getVehicleSlotLimit(vehicle);
    if (maxSlot <= 0) {
      return 'Unlimited Slot';
    }
    return `${Number(vehicle.sold) || 0}/${maxSlot} Slot`;
  }

  function getOfficialVehiclePrice(category, maxSlot, _isUnlimited = false) {
    if (category === 'Rumah / Properti') return 50000;
    const parsedMax = Number(maxSlot);
    if (maxSlot === null || maxSlot === undefined || maxSlot === '' || !Number.isFinite(parsedMax) || parsedMax <= 0) return 25000;
    const prices = {
      'Super Car': { 1: 50000, 2: 45000, 3: 40000 },
      'Air Vehicle': { 1: 50000, 2: 45000, 3: 40000 },
      Boats: { 2: 40000, 3: 35000 },
      'SUV & Offroad': { 2: 40000, 3: 35000, 4: 30000 },
      'Kendaraan Darat': { 2: 40000, 3: 35000, 4: 35000, 5: 30000 },
    };
    return prices[category]?.[Math.round(parsedMax)] ?? null;
  }

  function syncOfficialVehiclePrice(item, idx, container) {
    const limit = getVehicleSlotLimit(item);
    const officialPrice = getOfficialVehiclePrice(item.category, limit, limit <= 0);
    if (officialPrice === null) return;
    item.price = officialPrice;
    const priceInput = container.querySelector(`.v-input[data-v-idx="${idx}"][data-v-field="price"]`);
    const fmtEl = container.querySelector(`[data-v-price-fmt="${idx}"]`);
    if (priceInput) priceInput.value = officialPrice;
    if (fmtEl) fmtEl.textContent = formatRupiah(officialPrice);
  }

  function getCatalogCategories() {
    const out = [];
    const seen = new Set();
    const push = (raw) => {
      const clean = String(raw || '').trim().slice(0, 36);
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(clean);
    };
    CATEGORIES.forEach(push);
    if (Array.isArray(cmsData.vehicleCategories)) cmsData.vehicleCategories.forEach(push);
    (cmsData.vehicles || []).forEach((v) => push(v?.category));
    return out;
  }

  function renderVehicleCategoriesManager() {
    const chipsEl = document.getElementById('admin-vehicle-categories-chips');
    const cats = getCatalogCategories();
    const defaultSet = new Set(CATEGORIES.map((c) => c.toLowerCase()));

    if (chipsEl) {
      chipsEl.innerHTML = cats
        .map((cat) => {
          const isDefault = defaultSet.has(cat.toLowerCase());
          const count = (cmsData.vehicles || []).filter((v) => v?.category === cat).length;
          return `
            <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/10 text-[11px] font-semibold text-zinc-200">
              <span>${escapeHtml(cat)}</span>
              <span class="font-mono text-[10px] text-zinc-400 tabular-nums">${count}</span>
              ${
                !isDefault
                  ? `<button type="button" data-del-vcat="${escapeHtml(cat)}" title="Hapus kategori" class="del-vcat-btn ml-0.5 text-zinc-400 hover:text-rose-300 cursor-pointer">&times;</button>`
                  : ''
              }
            </span>`;
        })
        .join('');

      chipsEl.querySelectorAll('.del-vcat-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = btn.getAttribute('data-del-vcat') || '';
          if (!target) return;
          const usedCount = (cmsData.vehicles || []).filter((v) => v?.category === target).length;
          if (usedCount > 0) {
            showToast(`Kategori "${target}" masih dipakai oleh ${usedCount} kendaraan. Pindahkan kategorinya terlebih dahulu.`, 'error');
            return;
          }
          cmsData.vehicleCategories = (Array.isArray(cmsData.vehicleCategories) ? cmsData.vehicleCategories : []).filter(
            (c) => String(c || '').toLowerCase() !== target.toLowerCase()
          );
          if (vehicleCategoryFilter === target) vehicleCategoryFilter = 'ALL';
          setDirty(true);
          renderVehiclesEditor();
          showToast(`Kategori "${target}" dihapus.`);
        });
      });
    }

    const filterSel = document.getElementById('admin-vehicle-category');
    if (filterSel) {
      const prev = vehicleCategoryFilter || filterSel.value || 'ALL';
      filterSel.innerHTML =
        '<option value="ALL">Semua Kategori</option>' +
        cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
      filterSel.value = prev === 'ALL' || cats.includes(prev) ? prev : 'ALL';
    }

    const bulkSel = document.getElementById('bulk-promo-category');
    if (bulkSel) {
      const prev = bulkSel.value || 'ALL';
      bulkSel.innerHTML =
        '<option value="ALL">Semua Kendaraan</option><option value="SINGLE">Satuan Kendaraan Tertentu</option>' +
        cats.map((c) => `<option value="${escapeHtml(c)}">Kategori: ${escapeHtml(c)}</option>`).join('');
      if (Array.from(bulkSel.options).some((o) => o.value === prev)) bulkSel.value = prev;
    }
  }

  document.getElementById('admin-add-vehicle-cat-btn')?.addEventListener('click', () => {
    const inp = document.getElementById('admin-new-vehicle-cat-input');
    const nextCat = String(inp?.value || '').trim().slice(0, 36);
    if (!nextCat) {
      showToast('Masukkan nama kategori baru terlebih dahulu.', 'error');
      return;
    }
    const existing = getCatalogCategories();
    if (existing.some((c) => c.toLowerCase() === nextCat.toLowerCase())) {
      showToast(`Kategori "${nextCat}" sudah ada.`, 'error');
      return;
    }
    if (!Array.isArray(cmsData.vehicleCategories)) cmsData.vehicleCategories = [...CATEGORIES];
    cmsData.vehicleCategories.push(nextCat);
    if (inp) inp.value = '';
    setDirty(true);
    renderVehiclesEditor();
    showToast(`Kategori "${nextCat}" ditambahkan (klik Simpan & Publish untuk live).`);
  });

  function openVehicleEditModal(idx) {
    const isCreate = Number(idx) < 0;
    const v = isCreate
      ? {
          name: '',
          modelId: '',
          category: getCatalogCategories()[0] || 'Super Car',
          price: 50000,
          sold: 0,
          maxSlot: 3,
          isUnlimited: false,
          description: '',
          image: '',
        }
      : (cmsData.vehicles || [])[idx];
    const modal = document.getElementById('vehicle-edit-modal');
    if (!v || !modal) return;
    const idxEl = document.getElementById('v-edit-idx');
    const headingEl = document.getElementById('v-modal-heading');
    const subEl = document.getElementById('v-modal-sub');
    const nameEl = document.getElementById('v-edit-name');
    const modelIdEl = document.getElementById('v-edit-modelid');
    const catEl = document.getElementById('v-edit-category');
    const priceEl = document.getElementById('v-edit-price');
    const promoPriceEl = document.getElementById('v-edit-promo-price');
    const promoBadgeEl = document.getElementById('v-edit-promo-badge');
    const soldEl = document.getElementById('v-edit-sold');
    const maxSlotEl = document.getElementById('v-edit-maxslot');
    const discountEl = document.getElementById('v-edit-discount');
    const discountTypeEl = document.getElementById('v-edit-discount-type');
    const discountLabelEl = document.getElementById('v-edit-discount-label');
    const flashEl = document.getElementById('v-edit-isflash');
    const flashEndEl = document.getElementById('v-edit-flashend');
    const descEl = document.getElementById('v-edit-desc');
    const imgEl = document.getElementById('v-edit-image');

    const modalPricing = (window.LHShared && typeof window.LHShared.resolveVehiclePricing === 'function')
      ? window.LHShared.resolveVehiclePricing(v)
      : { originalPrice: Number(v.price) || 0, effectivePrice: Number(v.price) || 0, isDiscountActive: false, promoBadge: '' };
    const maxSlotVal = isCreate
      ? 3
      : getVehicleSlotLimit(v);
    const endLocalVal = (() => {
      if (!v.flash_sale_end_at) return '';
      const d = new Date(v.flash_sale_end_at);
      if (Number.isNaN(d.getTime())) return '';
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    })();

    const allCats = getCatalogCategories();
    if (idxEl) idxEl.value = isCreate ? '-1' : String(idx);
    if (headingEl) headingEl.textContent = isCreate ? 'Tambah Kendaraan / Properti Baru' : (v.name || 'Edit Kendaraan');
    if (subEl) subEl.textContent = isCreate ? 'Tambahkan unit baru ke katalog donasi Cloudflare D1' : (v.category === 'Rumah / Properti' ? 'Kategori Properti • Rumah / Properti' : `Model ID: ${v.modelId || '-'} • ${v.category || '-'}`);
    if (nameEl) nameEl.value = v.name || '';
    if (modelIdEl) modelIdEl.value = v.modelId ? String(v.modelId) : '';
    if (catEl) {
      catEl.innerHTML = allCats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
      catEl.value = v.category && allCats.includes(v.category) ? v.category : allCats[0];
    }
    if (priceEl) priceEl.value = String(Number(modalPricing.originalPrice || v.price) || 0);
    if (promoPriceEl) promoPriceEl.value = modalPricing.isDiscountActive ? String(modalPricing.effectivePrice) : '';
    if (promoBadgeEl) promoBadgeEl.value = v.promo_badge || '';
    if (soldEl) soldEl.value = String(Number(v.sold) || 0);
    if (maxSlotEl) maxSlotEl.value = String(maxSlotVal);
    const isFixedPromo = String(v.discount_type || '').toLowerCase() === 'fixed' && Number(v.discount_amount) > 0;
    if (discountTypeEl) discountTypeEl.value = isFixedPromo ? 'fixed' : 'percent';
    if (discountLabelEl) discountLabelEl.textContent = isFixedPromo ? 'Potongan (Rp)' : 'Diskon (%)';
    if (discountEl) {
      discountEl.max = isFixedPromo ? '10000000' : '90';
      discountEl.step = isFixedPromo ? '1000' : '1';
      discountEl.value = String(isFixedPromo ? (Number(v.discount_amount) || 0) : (Number(v.discount_percent) || 0));
    }
    if (flashEl) flashEl.checked = Boolean(v.is_flash_sale);
    if (flashEndEl) flashEndEl.value = endLocalVal;
    if (descEl) descEl.value = v.description || v.specs || '';
    if (imgEl) imgEl.value = v.image || '';
    syncVehicleModalPromoPreview('init');

    const vUpWrap = document.getElementById('v-edit-image-uploader');
    if (vUpWrap && window.LHShared?.mountImageUploader) {
      window.LHShared.mountImageUploader(vUpWrap, {
        inputEl: '#v-edit-image',
        urlContainerEl: '#v-edit-image-url-wrap',
        compact: true,
        allowPaste: true,
        label: 'Upload Foto Kendaraan',
        hint: 'Drag & drop / pilih file (auto-kompres WebP) atau gunakan Auto-Preview SA-MP',
      });
    }

    modal.classList.remove('hidden');
  }

  document.getElementById('v-edit-autopreview-btn')?.addEventListener('click', () => {
    const modelId = Number(document.getElementById('v-edit-modelid')?.value);
    if (!Number.isFinite(modelId) || modelId < 400 || modelId > 611) {
      showToast('Masukkan Model ID SA-MP valid (400–611) untuk Auto-Preview.', 'error');
      return;
    }
    const autoUrl = `https://assets.open.mp/assets/images/vehiclePictures/Vehicle_${Math.round(modelId)}.jpg`;
    const imgEl = document.getElementById('v-edit-image');
    if (imgEl) {
      imgEl.value = autoUrl;
      imgEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
    showToast(`Auto-Preview gambar Vehicle_${Math.round(modelId)} diterapkan.`);
  });

  function closeVehicleEditModal() {
    document.getElementById('vehicle-edit-modal')?.classList.add('hidden');
  }

  document.getElementById('close-vehicle-modal-btn')?.addEventListener('click', closeVehicleEditModal);
  document.getElementById('cancel-vehicle-modal-btn')?.addEventListener('click', closeVehicleEditModal);
  document.getElementById('vehicle-edit-modal')?.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'vehicle-edit-modal') closeVehicleEditModal();
  });

  function syncVehicleModalPromoPreview(source = 'discount') {
    const priceEl = document.getElementById('v-edit-price');
    const promoPriceEl = document.getElementById('v-edit-promo-price');
    const promoBadgeEl = document.getElementById('v-edit-promo-badge');
    const discTypeEl = document.getElementById('v-edit-discount-type');
    const discLabelEl = document.getElementById('v-edit-discount-label');
    const discEl = document.getElementById('v-edit-discount');
    const prevEl = document.getElementById('v-edit-promo-preview');
    if (!priceEl || !prevEl) return;

    const normalPrice = Math.max(0, Math.round(Number(priceEl.value) || 0));
    const badgeTxt = String(promoBadgeEl?.value || '').trim();
    let effectivePromo = 0;

    if (source === 'promoPrice' && promoPriceEl) {
      const rawPromo = promoPriceEl.value.trim() === '' ? 0 : Math.round(Number(promoPriceEl.value) || 0);
      if (rawPromo > 0 && rawPromo < normalPrice) {
        effectivePromo = rawPromo;
        const cut = normalPrice - rawPromo;
        if (discTypeEl) discTypeEl.value = 'fixed';
        if (discLabelEl) discLabelEl.textContent = 'Potongan (Rp)';
        if (discEl) {
          discEl.max = '10000000';
          discEl.step = '1000';
          discEl.value = String(cut);
        }
      } else {
        if (discEl) discEl.value = '0';
      }
    } else if (source === 'discount' || source === 'price') {
      const dType = discTypeEl?.value === 'fixed' ? 'fixed' : 'percent';
      const dVal = Math.max(0, Math.round(Number(discEl?.value) || 0));
      if (dVal > 0 && normalPrice > 0) {
        effectivePromo = computeDiscountedPrice(normalPrice, dVal, dType);
        if (promoPriceEl) promoPriceEl.value = effectivePromo < normalPrice ? String(effectivePromo) : '';
      } else if (promoPriceEl) {
        promoPriceEl.value = '';
      }
    } else if (promoPriceEl) {
      const rawPromo = promoPriceEl.value.trim() === '' ? 0 : Math.round(Number(promoPriceEl.value) || 0);
      effectivePromo = rawPromo > 0 && rawPromo < normalPrice ? rawPromo : 0;
    }

    if (effectivePromo > 0 && effectivePromo < normalPrice) {
      const saved = normalPrice - effectivePromo;
      const pct = Math.min(99, Math.max(1, Math.round((saved / normalPrice) * 100)));
      prevEl.innerHTML = `<span class="line-through text-zinc-500 mr-1.5">${formatRupiah(normalPrice)}</span> → <strong class="text-violet-300 ml-1">${formatRupiah(effectivePromo)}</strong> <span class="text-emerald-300 ml-1.5">(Hemat ${formatRupiah(saved)} / -${pct}%)</span>${badgeTxt ? ` <span class="ml-1.5 px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-[10px] font-bold text-violet-200">${escapeHtml(badgeTxt)}</span>` : ''}`;
      prevEl.classList.remove('hidden');
    } else {
      prevEl.classList.add('hidden');
      prevEl.innerHTML = '';
    }
  }

  document.getElementById('v-edit-clear-promo')?.addEventListener('click', () => {
    const dEl = document.getElementById('v-edit-discount');
    const fEl = document.getElementById('v-edit-isflash');
    const eEl = document.getElementById('v-edit-flashend');
    const ppEl = document.getElementById('v-edit-promo-price');
    const pbEl = document.getElementById('v-edit-promo-badge');
    if (dEl) dEl.value = '0';
    if (ppEl) ppEl.value = '';
    if (pbEl) pbEl.value = '';
    if (fEl) fEl.checked = false;
    if (eEl) eEl.value = '';
    syncVehicleModalPromoPreview('init');
  });

  document.getElementById('v-edit-promo-price')?.addEventListener('input', () => syncVehicleModalPromoPreview('promoPrice'));
  document.getElementById('v-edit-promo-badge')?.addEventListener('input', () => syncVehicleModalPromoPreview('init'));
  document.getElementById('v-edit-price')?.addEventListener('input', () => syncVehicleModalPromoPreview('price'));
  document.getElementById('v-edit-discount')?.addEventListener('input', () => syncVehicleModalPromoPreview('discount'));

  document.getElementById('v-edit-discount-type')?.addEventListener('change', (e) => {
    const isFixed = e.target.value === 'fixed';
    const dEl = document.getElementById('v-edit-discount');
    const lblEl = document.getElementById('v-edit-discount-label');
    if (lblEl) lblEl.textContent = isFixed ? 'Potongan (Rp)' : 'Diskon (%)';
    if (dEl) {
      dEl.max = isFixed ? '10000000' : '90';
      dEl.step = isFixed ? '1000' : '1';
      const cur = Number(dEl.value) || 0;
      if (isFixed && cur > 0 && cur <= 90) dEl.value = '20000';
      else if (!isFixed && cur > 90) dEl.value = '25';
    }
    syncVehicleModalPromoPreview('discount');
  });

  document.getElementById('vehicle-edit-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const idx = Number(document.getElementById('v-edit-idx')?.value);
    const isCreate = Number.isNaN(idx) || idx < 0;
    if (!Array.isArray(cmsData.vehicles)) cmsData.vehicles = [];

    const nextName = String(document.getElementById('v-edit-name')?.value || '').trim();
    if (!nextName) {
      showToast('Nama kendaraan wajib diisi.', 'error');
      return;
    }
    const rawModelId = Number(document.getElementById('v-edit-modelid')?.value);
    const nextModelId = Number.isFinite(rawModelId) && rawModelId > 0 ? Math.round(rawModelId) : (9000 + cmsData.vehicles.length + 1);
    const nextCat = String(document.getElementById('v-edit-category')?.value || 'Super Car').trim().slice(0, 36);
    const nextPrice = Math.max(0, Math.round(Number(document.getElementById('v-edit-price')?.value) || 0));
    const rawMax = Number(document.getElementById('v-edit-maxslot')?.value);
    const nextMaxSlot = !Number.isFinite(rawMax) || rawMax <= 0 ? -1 : Math.min(999, Math.max(1, Math.round(rawMax)));
    const maxAllowed = nextMaxSlot > 0 ? nextMaxSlot : Number.POSITIVE_INFINITY;
    const nextSold = Math.min(maxAllowed, Math.max(0, Math.round(Number(document.getElementById('v-edit-sold')?.value) || 0)));
    const discType = document.getElementById('v-edit-discount-type')?.value === 'fixed' ? 'fixed' : 'percent';
    const rawDiscVal = Math.max(0, Math.round(Number(document.getElementById('v-edit-discount')?.value) || 0));
    const nextPct = discType === 'percent' ? Math.min(90, rawDiscVal) : rawDiscVal;
    const rawPromoPriceInput = String(document.getElementById('v-edit-promo-price')?.value || '').trim();
    const rawPromoPrice = rawPromoPriceInput === '' ? 0 : Math.max(0, Math.round(Number(rawPromoPriceInput) || 0));
    const nextPromoBadge = String(document.getElementById('v-edit-promo-badge')?.value || '').trim().slice(0, 40);
    const nextFlash = Boolean(document.getElementById('v-edit-isflash')?.checked);
    const rawDt = String(document.getElementById('v-edit-flashend')?.value || '').trim();
    const nextDesc = String(document.getElementById('v-edit-desc')?.value || '').trim();
    const nextImg = String(document.getElementById('v-edit-image')?.value || '').trim();

    let item;
    if (isCreate) {
      item = {
        id: nextName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `veh-${nextModelId}`,
        name: nextName,
        modelId: nextModelId,
        category: nextCat,
        price: nextPrice,
        sold: nextSold,
        maxSlot: nextMaxSlot,
        maxSlots: nextMaxSlot,
        isUnlimited: nextMaxSlot <= 0,
        description: nextDesc || `Kendaraan ${nextCat} eksklusif LogHorizon City.`,
        image: nextImg || (nextModelId >= 400 && nextModelId <= 611
          ? `https://assets.open.mp/assets/images/vehiclePictures/Vehicle_${nextModelId}.jpg`
          : '/assets/vehicle-placeholder.svg'),
        _isCustom: true,
        _priceOverridden: true,
        _maxSlotOverridden: true,
        _categoryOverridden: true,
        _descriptionOverridden: true,
        _imageOverridden: true,
      };
      cmsData.vehicles.unshift(item);
    } else {
      item = cmsData.vehicles[idx];
      if (!item) return;
      if (nextName && nextName !== item.name) {
        item.name = nextName;
        item.id = nextName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || item.id;
      }
      if (Number.isFinite(rawModelId) && rawModelId > 0) {
        item.modelId = Math.round(rawModelId);
      }
      if (nextCat && nextCat !== item.category) {
        item.category = nextCat;
        item._categoryOverridden = true;
      }
      if (nextPrice !== Number(item.price || 0)) {
        item.price = nextPrice;
        item._priceOverridden = true;
        if (item.original_price && nextPct > 0) item.original_price = nextPrice;
      }
      const prevMax = getVehicleSlotLimit(item);
      item.maxSlot = nextMaxSlot;
      item.maxSlots = nextMaxSlot;
      item.isUnlimited = nextMaxSlot <= 0;
      delete item.limit;
      delete item.stock;
      if (nextMaxSlot !== prevMax || item._maxSlotOverridden) {
        item._maxSlotOverridden = true;
      }
      item.sold = nextSold;
      if (nextDesc !== String(item.description || item.specs || '').trim()) {
        item.description = nextDesc;
        item._descriptionOverridden = true;
      }
      if (nextImg && nextImg !== String(item.image || '').trim()) {
        item.image = nextImg;
        item._imageOverridden = true;
      }
    }

    if (rawPromoPrice > 0 && rawPromoPrice < nextPrice) {
      item.price = nextPrice;
      item.original_price = nextPrice;
      applyPromoToVehicleItem(item, {
        type: 'fixed',
        amount: nextPrice - rawPromoPrice,
        hours: 0,
        isFlash: nextFlash,
        promoBadge: nextPromoBadge,
        endIsoOverride: rawDt ? new Date(rawDt).toISOString() : '',
      });
    } else if (nextPct > 0) {
      item.price = nextPrice;
      item.original_price = nextPrice;
      applyPromoToVehicleItem(item, {
        type: discType,
        ...(discType === 'fixed' ? { amount: nextPct } : { pct: nextPct }),
        hours: 0,
        isFlash: nextFlash,
        promoBadge: nextPromoBadge,
        endIsoOverride: rawDt ? new Date(rawDt).toISOString() : '',
      });
    } else if (nextFlash) {
      item.original_price = Number(item.original_price || item.price) || 0;
      item.is_flash_sale = true;
      item.flash_sale_end_at = rawDt ? new Date(rawDt).toISOString() : '';
      delete item.discount_type;
      delete item.discount_amount;
      delete item.discount_percent;
      delete item.discount_price;
      delete item.promo_badge;
    } else {
      clearPromoFromVehicleItem(item);
    }

    closeVehicleEditModal();
    renderVehiclesEditor();
    setDirty(true);
    showToast(
      isCreate
        ? `Kendaraan "${item.name}" ditambahkan ke katalog! Klik Simpan & Publish untuk live.`
        : `Perubahan pada ${item.name} diterapkan (klik Simpan & Publish untuk live).`
    );
  });

  function computeDiscountedPrice(basePrice, value, type = 'percent') {
    const base = Math.max(0, Math.round(Number(basePrice) || 0));
    if (!base) return 0;
    if (type === 'fixed') {
      const cut = Math.min(base, Math.max(0, Math.round(Number(value) || 0)));
      return Math.max(0, base - cut);
    }
    const cleanPct = Math.min(90, Math.max(1, Math.round(Number(value) || 0)));
    if (!cleanPct) return base;
    const roundedThousand = Math.round((base * (100 - cleanPct)) / 100000) * 1000;
    return roundedThousand >= 1000 && roundedThousand < base
      ? roundedThousand
      : Math.max(0, Math.round((base * (100 - cleanPct)) / 100));
  }

  function applyPromoToVehicleItem(v, { type = 'percent', pct, amount, hours = 0, isFlash = false, promoBadge, endIsoOverride = '' } = {}) {
    if (!v) return;
    const base = Number(v.original_price || v.price) || 0;
    const mode = type === 'fixed' ? 'fixed' : 'percent';
    if (mode === 'fixed') {
      const cut = Math.min(base, Math.max(1000, Math.round(Number(amount ?? pct) || 0)));
      v.original_price = base;
      v.discount_type = 'fixed';
      v.discount_amount = cut;
      v.discount_price = Math.max(0, base - cut);
      v.discount_percent = base > 0 ? Math.min(99, Math.max(1, Math.round((cut / base) * 100))) : 0;
    } else {
      const cleanPct = Math.min(90, Math.max(1, Math.round(Number(pct ?? amount) || 20)));
      v.original_price = base;
      v.discount_type = 'percent';
      delete v.discount_amount;
      v.discount_percent = cleanPct;
      v.discount_price = computeDiscountedPrice(base, cleanPct, 'percent');
    }
    if (promoBadge !== undefined) {
      const cleanBadge = String(promoBadge || '').trim().slice(0, 40);
      if (cleanBadge) v.promo_badge = cleanBadge;
      else delete v.promo_badge;
    }
    v.is_flash_sale = Boolean(isFlash);
    const cleanHours = Math.max(0, Math.min(720, Number(hours) || 0));
    const endIso = endIsoOverride || (v.is_flash_sale && cleanHours > 0 ? new Date(Date.now() + cleanHours * 3600 * 1000).toISOString() : '');
    if (endIso) v.flash_sale_end_at = endIso;
    else delete v.flash_sale_end_at;
  }

  function clearPromoFromVehicleItem(v) {
    if (!v) return;
    delete v.original_price;
    delete v.discount_type;
    delete v.discount_amount;
    delete v.discount_percent;
    delete v.discount_price;
    delete v.promo_badge;
    delete v.is_flash_sale;
    delete v.flash_sale_end_at;
  }

  function syncPromoControlBox() {
    const targetEl = document.getElementById('bulk-promo-category');
    const typeEl = document.getElementById('bulk-promo-type');
    const valLabelEl = document.getElementById('bulk-promo-value-label');
    const valInputEl = document.getElementById('bulk-promo-percent');
    const singleWrap = document.getElementById('bulk-promo-single-wrap');
    const selectEl = document.getElementById('bulk-promo-vehicle-select');
    const previewEl = document.getElementById('bulk-promo-preview');
    const clearBtn = document.getElementById('bulk-promo-clear-btn');
    if (!targetEl) return;

    const targetVal = targetEl.value || 'ALL';
    const isSingle = targetVal === 'SINGLE';
    const promoType = typeEl?.value === 'fixed' ? 'fixed' : 'percent';
    if (singleWrap) singleWrap.classList.toggle('hidden', !isSingle);
    if (valLabelEl) valLabelEl.textContent = promoType === 'fixed' ? 'Potongan (Rp)' : 'Diskon (%)';
    if (valInputEl) {
      valInputEl.min = promoType === 'fixed' ? '1000' : '1';
      valInputEl.max = promoType === 'fixed' ? '10000000' : '90';
      valInputEl.step = promoType === 'fixed' ? '1000' : '1';
    }

    if (selectEl) {
      const prevValue = selectEl.value;
      const q = bulkPromoVehicleFilter.trim().toLowerCase();
      const allVehs = Array.isArray(cmsData.vehicles) ? cmsData.vehicles : [];
      const matching = allVehs
        .map((v, idx) => ({ v, idx }))
        .filter(({ v }) => {
          if (!q) return true;
          return (
            String(v.name || '').toLowerCase().includes(q) ||
            String(v.modelId || '').toLowerCase().includes(q) ||
            String(v.category || '').toLowerCase().includes(q)
          );
        });
      if (matching.length === 0) {
        selectEl.innerHTML = '<option value="">Tidak ada kendaraan cocok</option>';
      } else {
        selectEl.innerHTML = matching
          .map(({ v, idx }) => {
            const base = Number(v.original_price || v.price) || 0;
            return `<option value="${idx}">${escapeHtml(v.name)} (ID: ${escapeHtml(v.modelId || '-')}) — ${escapeHtml(v.category)} — ${formatRupiah(base)}</option>`;
          })
          .join('');
        if (prevValue !== '' && matching.some(({ idx }) => String(idx) === String(prevValue))) {
          selectEl.value = prevValue;
        }
      }
    }

    if (clearBtn) {
      clearBtn.textContent = isSingle
        ? 'Reset Promo Unit Ini'
        : targetVal === 'ALL'
          ? 'Reset Semua Promo'
          : `Reset Promo ${targetVal}`;
    }

    if (previewEl) {
      const rawVal = Number(valInputEl?.value) || (promoType === 'fixed' ? 25000 : 25);
      if (isSingle && selectEl && selectEl.value !== '') {
        const veh = (cmsData.vehicles || [])[Number(selectEl.value)];
        if (veh) {
          const base = Number(veh.original_price || veh.price) || 0;
          const next = computeDiscountedPrice(base, rawVal, promoType);
          const tag = promoType === 'fixed'
            ? `Hemat ${formatRupiah(Math.max(0, base - next))}`
            : `-${Math.min(90, Math.max(1, Math.round(rawVal)))}%`;
          previewEl.textContent = `${veh.name}: ${formatRupiah(base)} -> ${formatRupiah(next)} (${tag})`;
          previewEl.classList.remove('hidden');
          return;
        }
      }
      previewEl.classList.add('hidden');
    }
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
          (v.category || '').toLowerCase().includes(q) ||
          String(v.modelId || '').toLowerCase().includes(q);
        return matchCat && matchSearch;
      });

    if (countEl) {
      countEl.textContent = `${filtered.length} / ${allVehicles.length} unit`;
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="col-span-full cms-card rounded-2xl p-8 text-center text-sm text-zinc-400">
          Tidak ada kendaraan yang cocok dengan pencarian atau filter kategori.
        </div>`;
      return;
    }

    container.innerHTML = filtered
      .map(({ v, idx }) => {
        const sold = Number(v.sold) || 0;
        const maxSlotVal = getVehicleSlotLimit(v);
        const pricing = (window.LHShared && typeof window.LHShared.resolveVehiclePricing === 'function')
          ? window.LHShared.resolveVehiclePricing(v)
          : { originalPrice: Number(v.price) || 0, effectivePrice: Number(v.price) || 0, discountPercent: Number(v.discount_percent) || 0, isDiscountActive: false, isFlashSaleActive: false };
        const hasPromo = Boolean(pricing.isFlashSaleActive || pricing.isDiscountActive || Number(v.discount_percent) > 0 || v.is_flash_sale);

        return `
      <div class="rounded-xl p-4 bg-zinc-900/70 border ${pricing.isFlashSaleActive ? 'border-violet-400/50' : 'border-white/10 hover:border-white/20'} flex flex-col gap-3 transition-colors">
        <div class="flex items-start gap-3">
          <img
            src="${escapeHtml(safeMediaUrl(v.image))}"
            onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';"
            alt="${escapeHtml(v.name)}"
            class="w-20 h-14 rounded-lg object-cover border border-white/10 bg-black/40 shrink-0"
          />
          <div class="min-w-0 flex-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[11px] font-semibold text-indigo-300 truncate">${escapeHtml(v.category)}</span>
              <div data-v-badge="${idx}" class="shrink-0">${getSlotBadgeHtml(sold, maxSlotVal, maxSlotVal <= 0)}</div>
            </div>
            <h4 class="text-sm font-bold text-white truncate mt-0.5">${escapeHtml(v.name)}</h4>
            <div class="mt-1 flex flex-wrap items-center gap-1.5">
              <span class="px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/10 text-[10px] font-mono text-zinc-400 tabular-nums">${v.category === 'Rumah / Properti' ? 'PROPERTI' : `ID ${escapeHtml(v.modelId)}`}</span>
              ${
                pricing.isDiscountActive
                  ? pricing.promoBadge
                    ? `<span class="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-[10px] font-bold text-violet-200">${escapeHtml(pricing.promoBadge)}</span>`
                    : pricing.discountType === 'fixed'
                      ? `<span class="px-1.5 py-0.5 rounded ${pricing.isFlashSaleActive ? 'bg-violet-500/20 border-violet-400/40 text-zinc-200' : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'} border text-[10px] font-bold tabular-nums">${pricing.isFlashSaleActive ? '⚡ HEMAT' : 'HEMAT'} ${formatRupiah(pricing.savedAmount)}</span>`
                      : pricing.isFlashSaleActive
                        ? `<span class="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-[10px] font-bold text-zinc-200 tabular-nums">⚡ FLASH -${pricing.discountPercent}%</span>`
                        : `<span class="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-bold text-emerald-200 tabular-nums">DISKON ${pricing.discountPercent}%</span>`
                  : ''
              }
            </div>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 pt-2.5 border-t border-white/[0.07]">
          <div class="min-w-0">
            ${
              pricing.isDiscountActive
                ? `<div class="text-[10px] text-zinc-500 line-through tabular-nums">${formatRupiah(pricing.originalPrice)}</div>
                   <div class="text-sm font-bold text-violet-300 tabular-nums">${formatRupiah(pricing.effectivePrice)}</div>`
                : `<div class="text-sm font-bold text-emerald-300 tabular-nums">${formatRupiah(v.price)}</div>`
            }
          </div>
          <div class="flex items-center rounded-lg overflow-hidden border border-white/15 bg-black/40 shrink-0">
            <button
              type="button"
              data-v-step-idx="${idx}"
              data-v-step="-1"
              aria-label="Kurangi slot terjual"
              class="v-step-btn w-8 h-8 flex items-center justify-center bg-white/[0.04] hover:bg-rose-500/25 text-white font-bold text-sm transition-colors cursor-pointer"
            >−</button>
            <input
              type="number"
              min="0"
              data-v-idx="${idx}"
              data-v-field="sold"
              value="${sold}"
              aria-label="Slot terjual ${escapeHtml(v.name)}"
              class="v-input w-11 text-center bg-transparent py-1 text-xs font-mono font-bold text-white tabular-nums focus:outline-none"
            />
            <button
              type="button"
              data-v-step-idx="${idx}"
              data-v-step="1"
              aria-label="Tambah slot terjual"
              class="v-step-btn w-8 h-8 flex items-center justify-center bg-white/[0.04] hover:bg-emerald-500/25 text-white font-bold text-sm transition-colors cursor-pointer"
            >+</button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            data-v-edit="${idx}"
            class="v-edit-btn flex-1 min-h-[36px] px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-indigo-500/20 border border-white/10 hover:border-indigo-400/40 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            Edit Detail
          </button>
          <button
            type="button"
            data-v-promo-idx="${idx}"
            aria-expanded="${openQuickPromoIndices.has(idx)}"
            class="v-quick-promo-toggle min-h-[36px] px-2.5 py-1.5 rounded-lg ${hasPromo ? 'bg-violet-500/20 border-violet-400/45 text-zinc-200' : 'bg-white/[0.05] hover:bg-violet-500/15 border-white/10 hover:border-violet-400/40 text-zinc-200 hover:text-zinc-200'} border text-xs font-semibold transition-colors cursor-pointer"
          >
            ⚡ Promo
          </button>
          ${
            hasPromo
              ? `<button type="button" data-v-clear-promo="${idx}" class="v-clear-promo-btn min-h-[36px] px-2.5 py-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-[11px] font-semibold text-zinc-200 cursor-pointer">Reset</button>`
              : ''
          }
          <button type="button" data-v-del="${idx}" class="v-del-btn min-h-[36px] px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/30 text-xs font-semibold text-rose-300 cursor-pointer">Hapus</button>
        </div>
        ${
          openQuickPromoIndices.has(idx)
            ? `<div data-v-qp-panel="${idx}" class="v-quick-promo-panel mt-1 p-3 rounded-xl bg-violet-500/[0.06] border border-violet-400/30 space-y-2.5">
                <div class="grid grid-cols-3 gap-2">
                  <div>
                    <label class="block text-[10px] font-semibold uppercase text-zinc-400 mb-1">Tipe</label>
                    <select class="v-qp-type cms-input w-full px-2 py-1.5 rounded-lg text-xs text-white bg-[#0d0d14]">
                      <option value="percent" ${String(v.discount_type || '') === 'fixed' ? '' : 'selected'}>Persen (%)</option>
                      <option value="fixed" ${String(v.discount_type || '') === 'fixed' ? 'selected' : ''}>Nominal (Rp)</option>
                    </select>
                  </div>
                  <div>
                    <label class="v-qp-val-label block text-[10px] font-semibold uppercase text-zinc-400 mb-1">${String(v.discount_type || '') === 'fixed' ? 'Potongan (Rp)' : 'Diskon (%)'}</label>
                    <input type="number" min="${String(v.discount_type || '') === 'fixed' ? '1000' : '1'}" max="${String(v.discount_type || '') === 'fixed' ? '10000000' : '90'}" step="${String(v.discount_type || '') === 'fixed' ? '1000' : '1'}" value="${String(v.discount_type || '') === 'fixed' ? (Number(v.discount_amount) || 25000) : (Number(v.discount_percent) || 25)}" class="v-qp-pct cms-input w-full px-2 py-1.5 rounded-lg text-xs text-white font-mono" />
                  </div>
                  <div>
                    <label class="block text-[10px] font-semibold uppercase text-zinc-400 mb-1">Durasi (Jam)</label>
                    <input type="number" min="0" max="720" value="${v.is_flash_sale ? 3 : 0}" placeholder="0 = Perm." class="v-qp-hours cms-input w-full px-2 py-1.5 rounded-lg text-xs text-white font-mono" />
                  </div>
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <label class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200 cursor-pointer">
                    <input type="checkbox" ${v.is_flash_sale || !hasPromo ? 'checked' : ''} class="v-qp-flash w-3.5 h-3.5 accent-violet-500" />
                    <span>Flash Sale ⚡</span>
                  </label>
                  <button type="button" data-v-qp-apply="${idx}" class="v-qp-apply px-3 py-1.5 rounded-lg lh-btn-primary text-xs font-extrabold cursor-pointer">
                    Pasang Promo
                  </button>
                </div>
              </div>`
            : ''
        }
      </div>`;
      })
      .join('');

    container.querySelectorAll('.v-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-v-idx'));
        const field = el.getAttribute('data-v-field');
        const item = cmsData.vehicles[idx];
        if (!item) return;
        if (field === 'sold') {
          const limit = getVehicleSlotLimit(item);
          const maxAllowed = limit > 0 ? limit : Number.POSITIVE_INFINITY;
          item.sold = Math.min(maxAllowed, Math.max(0, Number(el.value) || 0));
          el.value = item.sold;
          const badgeEl = container.querySelector(`[data-v-badge="${idx}"]`);
          if (badgeEl) badgeEl.innerHTML = getSlotBadgeHtml(item.sold, limit, limit <= 0);
          setDirty(true);
        }
      });
    });

    container.querySelectorAll('.v-step-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-v-step-idx'));
        const delta = Number(btn.getAttribute('data-v-step'));
        const item = cmsData.vehicles[idx];
        if (!item) return;

        const limit = getVehicleSlotLimit(item);
        const maxAllowed = limit > 0 ? limit : 999;
        const nextSold = Math.max(0, Math.min(maxAllowed, (Number(item.sold) || 0) + delta));
        item.sold = nextSold;

        const soldInput = container.querySelector(`.v-input[data-v-idx="${idx}"][data-v-field="sold"]`);
        if (soldInput) soldInput.value = nextSold;

        const badgeEl = container.querySelector(`[data-v-badge="${idx}"]`);
        if (badgeEl) badgeEl.innerHTML = getSlotBadgeHtml(nextSold, limit, limit <= 0);

        setDirty(true);
      });
    });

    container.querySelectorAll('.v-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => openVehicleEditModal(Number(btn.getAttribute('data-v-edit'))));
    });

    container.querySelectorAll('.v-quick-promo-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-v-promo-idx'));
        if (openQuickPromoIndices.has(idx)) openQuickPromoIndices.delete(idx);
        else openQuickPromoIndices.add(idx);
        renderVehiclesEditor();
      });
    });

    container.querySelectorAll('.v-qp-type').forEach((sel) => {
      sel.addEventListener('change', () => {
        const panel = sel.closest('.v-quick-promo-panel');
        if (!panel) return;
        const isFixed = sel.value === 'fixed';
        const lbl = panel.querySelector('.v-qp-val-label');
        const valIn = panel.querySelector('.v-qp-pct');
        if (lbl) lbl.textContent = isFixed ? 'Potongan (Rp)' : 'Diskon (%)';
        if (valIn) {
          valIn.min = isFixed ? '1000' : '1';
          valIn.max = isFixed ? '10000000' : '90';
          valIn.step = isFixed ? '1000' : '1';
          const cur = Number(valIn.value) || 0;
          if (isFixed && cur <= 90) valIn.value = '25000';
          else if (!isFixed && cur > 90) valIn.value = '25';
        }
      });
    });

    container.querySelectorAll('.v-qp-apply').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-v-qp-apply'));
        const item = cmsData.vehicles[idx];
        const panel = container.querySelector(`[data-v-qp-panel="${idx}"]`);
        if (!item || !panel) return;
        const discType = panel.querySelector('.v-qp-type')?.value === 'fixed' ? 'fixed' : 'percent';
        const rawVal = Math.round(Number(panel.querySelector('.v-qp-pct')?.value) || (discType === 'fixed' ? 25000 : 25));
        const hours = Math.max(0, Math.min(720, Number(panel.querySelector('.v-qp-hours')?.value) || 0));
        const isFlash = Boolean(panel.querySelector('.v-qp-flash')?.checked);
        applyPromoToVehicleItem(item, {
          type: discType,
          ...(discType === 'fixed' ? { amount: rawVal } : { pct: rawVal }),
          hours,
          isFlash,
        });
        openQuickPromoIndices.delete(idx);
        setDirty(true);
        renderVehiclesEditor();
        const tag = discType === 'fixed' ? `Hemat ${formatRupiah(item.discount_amount)}` : `Diskon ${item.discount_percent}%`;
        showToast(`${isFlash ? '⚡ Flash Sale ' : ''}${tag} diterapkan ke ${item.name} (${formatRupiah(item.discount_price)})! Klik Simpan & Publish untuk live.`);
      });
    });

    container.querySelectorAll('.v-clear-promo-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-v-clear-promo'));
        const item = cmsData.vehicles[idx];
        if (!item) return;
        clearPromoFromVehicleItem(item);
        setDirty(true);
        renderVehiclesEditor();
        showToast(`Promo pada ${item.name} direset ke harga normal.`);
      });
    });

    container.querySelectorAll('.v-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-v-del'));
        const target = (cmsData.vehicles || [])[idx];
        if (!target) return;
        if (!window.confirm(`Hapus kendaraan "${target.name}" dari katalog?`)) return;
        const cardEl = btn.closest('.rounded-2xl, .cms-card, .p-4');
        if (cardEl && window.LHMotion?.hideWithExit) {
          await window.LHMotion.hideWithExit(cardEl, { duration: 180 });
        }
        cmsData.vehicles.splice(idx, 1);
        setDirty(true);
        renderVehiclesEditor();
        showToast(`Kendaraan "${target.name}" dihapus (klik Simpan & Publish untuk live).`);
      });
    });

    renderVehicleCategoriesManager();
    syncPromoControlBox();
  }

  document.getElementById('admin-vehicle-search')?.addEventListener('input', (e) => {
    vehicleSearchQuery = e.target.value || '';
    renderVehiclesEditor();
  });

  document.getElementById('admin-vehicle-category')?.addEventListener('change', (e) => {
    vehicleCategoryFilter = e.target.value || 'ALL';
    renderVehiclesEditor();
  });

  document.getElementById('add-vehicle-btn')?.addEventListener('click', () => {
    openVehicleEditModal(-1);
  });

  // =========================================================================
  // TAB 6: RULES, GALLERY & FAQ (COLLAPSIBLE ACCORDIONS)
  // =========================================================================
  function renderRulesEditor(group, hasCode) {
    const container = document.getElementById(`admin-${group}-list`);
    if (!container) return;
    const list = cmsData.rules[group] || [];

    if (list.length === 0) {
      container.innerHTML = '<div class="p-4 rounded-xl bg-zinc-900/50 border border-white/10 text-xs text-zinc-400">Belum ada item di bagian ini.</div>';
      return;
    }

    container.innerHTML = list
      .map((item, idx) => {
        const key = `${group}:${idx}`;
        const isOpen = openRuleKeys.has(key);
        const codeTag = hasCode && item.code ? `<span class="px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 font-mono text-[11px] font-bold text-indigo-300 shrink-0">${escapeHtml(item.code)}</span>` : '';
        return `
      <div class="rounded-xl bg-zinc-900/70 border border-white/10 overflow-hidden transition-colors hover:border-white/20">
        <div class="flex items-center justify-between gap-2 px-4 py-3">
          <button type="button" data-r-acc="${escapeHtml(key)}" aria-expanded="${isOpen}" class="r-acc-toggle flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer min-h-[36px]">
            <svg class="w-4 h-4 text-zinc-400 shrink-0 transition-transform ${isOpen ? 'rotate-90 text-indigo-300' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
            ${codeTag}
            <span class="text-sm font-semibold text-white truncate">${escapeHtml(item.title || 'Tanpa Judul')}</span>
          </button>
          <button type="button" data-r-group="${group}" data-r-del="${idx}" class="r-del-btn px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/35 border border-rose-500/25 text-rose-300 text-xs font-semibold cursor-pointer shrink-0">Hapus</button>
        </div>
        <div data-r-body="${escapeHtml(key)}" class="${isOpen ? '' : 'hidden'} px-4 pb-4 pt-3 border-t border-white/10 bg-black/25 grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
          ${
            hasCode
              ? `<div class="md:col-span-3">
                  <label class="block text-[11px] text-zinc-400 mb-1">Kode</label>
                  <input type="text" data-r-group="${group}" data-r-idx="${idx}" data-r-field="code" value="${escapeHtml(item.code || '')}" class="r-input w-full px-3 py-2 rounded-lg cms-input text-sm text-white font-mono" />
                </div>`
              : ''
          }
          <div class="${hasCode ? 'md:col-span-9' : 'md:col-span-12'}">
            <label class="block text-[11px] text-zinc-400 mb-1">Judul</label>
            <input type="text" data-r-group="${group}" data-r-idx="${idx}" data-r-field="title" value="${escapeHtml(item.title)}" class="r-input w-full px-3 py-2 rounded-lg cms-input text-sm text-white" />
          </div>
          <div class="md:col-span-12">
            <label class="block text-[11px] text-zinc-400 mb-1">Deskripsi</label>
            <textarea rows="2" data-r-group="${group}" data-r-idx="${idx}" data-r-field="description" class="r-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white">${escapeHtml(item.description)}</textarea>
          </div>
        </div>
      </div>`;
      })
      .join('');

    container.querySelectorAll('.r-acc-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-r-acc');
        if (!key) return;
        if (openRuleKeys.has(key)) openRuleKeys.delete(key);
        else openRuleKeys.add(key);
        renderRulesEditor(group, hasCode);
      });
    });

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
        openRuleKeys.delete(`${grp}:${idx}`);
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
      openRuleKeys.add(`${grp}:${cmsData.rules[grp].length - 1}`);
      setDirty(true);
      renderRulesEditor(grp, grp !== 'rpGlossary');
    });
  });

  function renderFaqEditor() {
    const container = document.getElementById('admin-faq-list');
    if (!container) return;
    const list = cmsData.faq || [];

    if (list.length === 0) {
      container.innerHTML = '<div class="p-4 rounded-xl bg-zinc-900/50 border border-white/10 text-xs text-zinc-400">Belum ada FAQ tersimpan.</div>';
      return;
    }

    container.innerHTML = list
      .map((f, idx) => {
        const isOpen = openFaqIndices.has(idx);
        return `
      <div class="rounded-xl bg-zinc-900/70 border border-white/10 overflow-hidden transition-colors hover:border-white/20">
        <div class="flex items-center justify-between gap-2 px-4 py-3">
          <button type="button" data-f-acc="${idx}" aria-expanded="${isOpen}" class="f-acc-toggle flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer min-h-[36px]">
            <svg class="w-4 h-4 text-zinc-400 shrink-0 transition-transform ${isOpen ? 'rotate-90 text-indigo-300' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
            <span class="px-2 py-0.5 rounded bg-white/[0.06] border border-white/10 font-mono text-[10px] font-bold text-zinc-300 shrink-0 tabular-nums">#${idx + 1}</span>
            <span class="text-sm font-semibold text-white truncate">${escapeHtml(f.question || 'Pertanyaan')}</span>
          </button>
          <button type="button" data-f-del="${idx}" class="f-del-btn px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/35 border border-rose-500/25 text-rose-300 text-xs font-semibold cursor-pointer shrink-0">Hapus</button>
        </div>
        <div class="${isOpen ? '' : 'hidden'} px-4 pb-4 pt-3 border-t border-white/10 bg-black/25 space-y-3">
          <div>
            <label class="block text-[11px] text-zinc-400 mb-1">Pertanyaan</label>
            <input type="text" data-f-idx="${idx}" data-f-field="question" value="${escapeHtml(f.question)}" class="f-input w-full px-3 py-2 rounded-lg cms-input text-sm text-white" />
          </div>
          <div>
            <label class="block text-[11px] text-zinc-400 mb-1">Jawaban</label>
            <textarea rows="2" data-f-idx="${idx}" data-f-field="answer" class="f-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white">${escapeHtml(f.answer)}</textarea>
          </div>
        </div>
      </div>`;
      })
      .join('');

    container.querySelectorAll('.f-acc-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-f-acc'));
        if (openFaqIndices.has(idx)) openFaqIndices.delete(idx);
        else openFaqIndices.add(idx);
        renderFaqEditor();
      });
    });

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
        const idx = Number(btn.getAttribute('data-f-del'));
        cmsData.faq.splice(idx, 1);
        openFaqIndices.delete(idx);
        setDirty(true);
        renderFaqEditor();
      });
    });
  }

  document.getElementById('add-faq-btn')?.addEventListener('click', () => {
    cmsData.faq.push({ question: 'Pertanyaan Baru?', answer: 'Jawaban lengkap di sini...' });
    openFaqIndices.add(cmsData.faq.length - 1);
    setDirty(true);
    renderFaqEditor();
  });

  function renderGalleryEditor() {
    const container = document.getElementById('admin-gallery-list');
    if (!container) return;
    const list = Array.isArray(cmsData.gallery) ? cmsData.gallery : [];

    if (list.length === 0) {
      container.innerHTML = '<div class="p-4 rounded-xl bg-zinc-900/50 border border-white/10 text-xs text-zinc-400">Belum ada foto galeri.</div>';
      return;
    }

    container.innerHTML = list
      .map((g, idx) => {
        const isOpen = openGalleryIndices.has(idx);
        return `
      <div class="rounded-xl bg-zinc-900/70 border border-white/10 overflow-hidden transition-colors hover:border-white/20">
        <div class="flex items-center justify-between gap-3 px-4 py-3">
          <button type="button" data-g-acc="${idx}" aria-expanded="${isOpen}" class="g-acc-toggle flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer min-h-[40px]">
            <svg class="w-4 h-4 text-zinc-400 shrink-0 transition-transform ${isOpen ? 'rotate-90 text-indigo-300' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
            <img
              src="${escapeHtml(safeMediaUrl(g.image))}"
              onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';"
              alt="${escapeHtml(g.title)}"
              class="w-12 h-9 rounded-lg object-cover border border-white/10 shrink-0"
            />
            <div class="min-w-0">
              <div class="text-sm font-semibold text-white truncate">${escapeHtml(g.title || 'Lokasi Kota')}</div>
              <div class="text-[11px] text-zinc-400 truncate">${escapeHtml(g.caption || '')}</div>
            </div>
          </button>
          <button type="button" data-g-del="${idx}" class="g-del-btn px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/35 border border-rose-500/25 text-rose-300 text-xs font-semibold cursor-pointer shrink-0">Hapus</button>
        </div>
        <div class="${isOpen ? '' : 'hidden'} px-4 pb-4 pt-3 border-t border-white/10 bg-black/25 space-y-3">
          <div>
            <label class="block text-[10px] uppercase tracking-wider text-zinc-400 mb-1">Judul Lokasi</label>
            <input type="text" data-g-idx="${idx}" data-g-field="title" value="${escapeHtml(g.title)}" class="g-input w-full px-3 py-1.5 rounded-lg cms-input text-sm text-white" />
          </div>
          <div>
            <label class="block text-[10px] uppercase tracking-wider text-zinc-400 mb-1">Deskripsi Singkat</label>
            <input type="text" data-g-idx="${idx}" data-g-field="caption" value="${escapeHtml(g.caption)}" class="g-input w-full px-3 py-1.5 rounded-lg cms-input text-xs text-white" />
          </div>
          <div class="space-y-2">
            <label class="block text-[10px] uppercase tracking-wider text-zinc-400">Foto Lokasi</label>
            <div class="flex flex-wrap items-center gap-2">
              <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/35 text-xs font-semibold text-indigo-200 cursor-pointer min-h-[34px]">
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-g-upload="${idx}" class="g-upload-file hidden" />
                <span>Upload Foto (Auto-Kompres)</span>
              </label>
              <span class="text-[11px] text-zinc-400">atau tempel URL di bawah</span>
            </div>
            <input type="text" data-g-idx="${idx}" data-g-field="image" value="${escapeHtml(g.image)}" class="g-input w-full px-3 py-1.5 rounded-lg cms-input text-xs text-white font-mono" />
          </div>
        </div>
      </div>`;
      })
      .join('');

    container.querySelectorAll('.g-acc-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-g-acc'));
        if (openGalleryIndices.has(idx)) openGalleryIndices.delete(idx);
        else openGalleryIndices.add(idx);
        renderGalleryEditor();
      });
    });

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
        const idx = Number(btn.getAttribute('data-g-del'));
        cmsData.gallery.splice(idx, 1);
        openGalleryIndices.delete(idx);
        setDirty(true);
        renderGalleryEditor();
      });
    });

    container.querySelectorAll('.g-upload-file').forEach((inp) => {
      inp.addEventListener('change', async () => {
        const idx = Number(inp.getAttribute('data-g-upload'));
        const file = inp.files?.[0];
        if (!file || !cmsData.gallery[idx] || !window.LHShared?.uploadCompressedImage) return;
        try {
          showToast('Mengompres & mengunggah foto galeri...');
          const res = await window.LHShared.uploadCompressedImage(file);
          cmsData.gallery[idx].image = res.url;
          setDirty(true);
          renderGalleryEditor();
          showToast('Foto galeri berhasil diunggah!');
        } catch (err) {
          showToast(err?.message || 'Gagal mengunggah foto galeri.', 'error');
        }
      });
    });
  }

  document.getElementById('add-gallery-btn')?.addEventListener('click', () => {
    if (!Array.isArray(cmsData.gallery)) cmsData.gallery = [];
    cmsData.gallery.push({
      title: 'Lokasi Baru',
      caption: 'Deskripsi singkat suasana kota...',
      image: '/assets/gallery-los-santos.jpg',
    });
    openGalleryIndices.add(cmsData.gallery.length - 1);
    setDirty(true);
    renderGalleryEditor();
  });

  // =========================================================================
  // TAB 4: KARIR FACTION & IMPORT BADSIDE (ACCORDIONS)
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
        const isOpenStatus = f.status === 'Open Recruitment';
        const isExpanded = openFactionIndices.has(idx);
        const mediaPreview = safeMediaUrl(f.image_url || f.skinImage, '');
        return `
      <div class="rounded-xl bg-zinc-900/70 border border-white/10 overflow-hidden transition-colors hover:border-white/20">
        <div class="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-4 py-3">
          <button type="button" data-fac-acc="${idx}" aria-expanded="${isExpanded}" class="fac-acc-toggle flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer min-h-[38px]">
            <svg class="w-4 h-4 text-zinc-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90 text-indigo-300' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
            ${mediaPreview
              ? `<img src="${escapeHtml(mediaPreview)}" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" alt="${escapeHtml(f.name)}" loading="lazy" decoding="async" class="w-8 h-8 rounded-lg object-cover border border-white/10 bg-[#09090d] shrink-0" />`
              : (f.icon ? `<span class="text-base shrink-0">${escapeHtml(f.icon)}</span>` : '')}
            <div class="min-w-0">
              <div class="text-sm font-bold text-white truncate">${escapeHtml(f.name)}</div>
              <div class="text-[11px] text-zinc-400 truncate">${escapeHtml(f.category || 'Instansi & Bisnis')}</div>
            </div>
          </button>
          <button
            type="button"
            data-fac-toggle="${idx}"
            class="fac-toggle-btn min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer shrink-0 ${
              isOpenStatus
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
            }"
          >
            ${isOpenStatus ? 'Open Recruitment' : 'Tutup'}
          </button>
        </div>
        <div class="${isExpanded ? '' : 'hidden'} px-4 pb-4 pt-3 border-t border-white/10 bg-black/25 space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] uppercase tracking-wider text-zinc-400 mb-1">Nama Instansi</label>
              <input type="text" data-fac-idx="${idx}" data-fac-field="name" value="${escapeHtml(f.name)}" class="fac-input w-full px-3 py-2 rounded-lg cms-input text-sm font-bold text-white" />
            </div>
            <div>
              <label class="block text-[10px] uppercase tracking-wider text-zinc-400 mb-1">Kategori / Bidang</label>
              <input type="text" data-fac-idx="${idx}" data-fac-field="category" value="${escapeHtml(f.category || 'Instansi & Bisnis')}" class="fac-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white" />
            </div>
          </div>
          <div>
            <label class="block text-[10px] uppercase tracking-wider text-zinc-400 mb-1">Deskripsi</label>
            <input type="text" data-fac-idx="${idx}" data-fac-field="description" value="${escapeHtml(f.description)}" class="fac-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white" />
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-3 items-center">
            <div>
              <label class="block text-[10px] uppercase tracking-wider text-zinc-400 mb-1">URL Logo / Foto Markas Faction (Opsional)</label>
              <input type="text" data-fac-idx="${idx}" data-fac-field="image_url" value="${escapeHtml(f.image_url || '')}" placeholder="https://... atau /assets/gallery-los-santos.jpg" class="fac-input w-full px-3 py-2 rounded-lg cms-input text-xs font-mono text-white" />
            </div>
            <div class="rounded-xl border border-white/10 bg-[#09090d] aspect-video overflow-hidden flex items-center justify-center">
              <img data-fac-preview="${idx}" src="${escapeHtml(mediaPreview || '/assets/Logo%20LHC.png')}" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" alt="Preview ${escapeHtml(f.name)}" loading="lazy" decoding="async" class="${mediaPreview ? 'w-full h-full object-cover' : 'w-8 h-8 object-contain opacity-50'}" />
            </div>
          </div>
        </div>
      </div>`;
      })
      .join('');

    container.querySelectorAll('.fac-acc-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-fac-acc'));
        if (openFactionIndices.has(idx)) openFactionIndices.delete(idx);
        else openFactionIndices.add(idx);
        renderFactionsEditor();
      });
    });

    container.querySelectorAll('.fac-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-fac-idx'));
        const field = el.getAttribute('data-fac-field');
        if (cmsData.factions[idx]) {
          cmsData.factions[idx][field] = el.value;
          if (field === 'image_url') {
            cmsData.factions[idx].imageUrl = el.value;
            const prevImg = container.querySelector(`[data-fac-preview="${idx}"]`);
            if (prevImg) {
              const safeSrc = safeMediaUrl(el.value || cmsData.factions[idx].skinImage, '');
              prevImg.src = safeSrc || '/assets/Logo%20LHC.png';
              prevImg.className = safeSrc ? 'w-full h-full object-cover' : 'w-8 h-8 object-contain opacity-50';
            }
          }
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
  // TAB 5: STAFF & DISCORD USERS ROLE (SPACIOUS CARDS + PILLS + SEARCH)
  // =========================================================================
  const STAFF_RING_COLORS = {
    gold: 'ring-2 ring-violet-400/75 border-violet-400/80',
    purple: 'ring-2 ring-purple-400/70 border-purple-400/75',
    blue: 'ring-2 ring-sky-400/70 border-sky-400/75',
    emerald: 'ring-2 ring-emerald-400/70 border-emerald-400/75',
    rose: 'ring-2 ring-rose-400/70 border-rose-400/75',
  };

  async function syncStaffAvatarsByIds(ids, triggerBtn, idleHtml) {
    const cleanIds = [...new Set((ids || []).map((id) => String(id || '').trim()).filter((id) => /^\d{15,22}$/.test(id)))];
    if (!cleanIds.length) {
      showToast('Tidak ada Discord User ID valid untuk disinkronkan.', 'error');
      return;
    }
    const session = getSession();
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = 'Syncing...';
    }
    try {
      const res = await fetch('/api/discord-user', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
        },
        body: JSON.stringify({ ids: cleanIds }),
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
      if (triggerBtn && idleHtml !== undefined) {
        triggerBtn.disabled = false;
        triggerBtn.innerHTML = idleHtml;
      }
    }
  }

  function renderStaffEditor() {
    const container = document.getElementById('admin-staff-list');
    const filterCountEl = document.getElementById('admin-staff-filter-count');
    if (!container) return;

    cmsData.staff = normalizeStaffList(cmsData.staff);
    const allStaff = cmsData.staff || [];
    const usersMap = new Map((cmsData.discordUsers || []).map((u) => [String(u.id || ''), u]));
    const q = staffSearchQuery.trim().toLowerCase();

    const filtered = allStaff
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => {
        const matchesDiv = staffDivisionFilter === 'ALL' || (s.division || 'Staff & Helper') === staffDivisionFilter;
        const matchesQuery =
          !q ||
          String(s.name || '').toLowerCase().includes(q) ||
          String(s.discordId || '').toLowerCase().includes(q) ||
          String(s.role || '').toLowerCase().includes(q) ||
          String(s.division || '').toLowerCase().includes(q);
        return matchesDiv && matchesQuery;
      });

    if (filterCountEl) {
      filterCountEl.textContent = `${filtered.length} / ${allStaff.length} personel`;
    }

    if (filtered.length === 0) {
      container.innerHTML =
        '<div class="col-span-full p-8 rounded-xl bg-zinc-900/70 border border-white/10 text-center text-sm text-zinc-400">Tidak ada personel yang cocok dengan pencarian atau filter divisi.</div>';
      return;
    }

    const ADMIN_PANEL_ROLES = ['Founder', 'Lead Developer', 'Developer', 'Head Admin', 'Admin', 'Head Staff & Helper'];

    container.innerHTML = filtered
      .map(({ s, idx }) => {
        const did = String(s.discordId || '').trim();
        const linkedUser = did ? usersMap.get(did) : null;
        const resolvedAvatar = s.avatar || linkedUser?.avatar || '';
        const extraRoles = Array.isArray(s.extraRoles) ? s.extraRoles : [];
        const hasStreamerRole =
          s.role === 'Official Streamer' ||
          extraRoles.some((er) => er && (er.role === 'Official Streamer' || er.key === 'Official Streamer'));
        const isFounderRole = String(s.role || '').toLowerCase().includes('founder');
        const hasAdminPanelAccess =
          ADMIN_PANEL_ROLES.includes(s.role) ||
          extraRoles.some((er) => er && ADMIN_PANEL_ROLES.includes(er.role || er.key));
        const ringClass = isFounderRole
          ? 'founder-avatar-ring border-violet-400'
          : (STAFF_RING_COLORS[s.color] || STAFF_RING_COLORS.emerald);
        const accessBadgeHtml = hasAdminPanelAccess
          ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Akses Admin</span>'
          : '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.05] text-zinc-400 border border-white/10">Publik Web</span>';

        return `
      <div class="p-5 rounded-xl bg-zinc-900/70 border ${isFounderRole ? 'founder-card-surface border-violet-400/45' : 'border-white/10'} flex flex-col gap-4 min-w-0">
        <!-- Header Card: Avatar 48px + Nama + Action Icons -->
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="relative shrink-0">
              ${
                resolvedAvatar
                  ? `<img src="${escapeHtml(safeMediaUrl(resolvedAvatar))}" onerror="this.style.display='none'" alt="${escapeHtml(s.name)}" class="size-12 rounded-full object-cover ${ringClass}" />`
                  : `<div class="size-12 rounded-full bg-zinc-800 ${ringClass} flex items-center justify-center text-sm font-bold text-white">${escapeHtml(s.initials || 'ST')}</div>`
              }
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="text-sm font-bold truncate ${isFounderRole ? 'founder-name-gradient' : 'text-white'}">${escapeHtml(s.name || 'Staff_Baru')}</span>
              </div>
              <div class="mt-1 flex flex-wrap items-center gap-1.5">
                <span class="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-[10px] font-semibold text-zinc-200">${escapeHtml(s.role || 'Staff & Helper')}</span>
                ${accessBadgeHtml}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-s-sync-id="${escapeHtml(did)}"
              title="Sync Avatar Discord"
              ${did ? '' : 'disabled'}
              class="s-sync-one-btn size-9 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/30 disabled:opacity-35 disabled:cursor-not-allowed border border-indigo-400/30 text-indigo-300 flex items-center justify-center cursor-pointer transition-colors"
            >
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>
            </button>
            <button
              type="button"
              data-s-del="${idx}"
              title="Hapus Personel"
              class="s-del-btn size-9 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 border border-rose-500/25 text-rose-300 flex items-center justify-center cursor-pointer transition-colors"
            >
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
        </div>

        <!-- Form Fields (Lega & Tidak Pernah Terpotong) -->
        <div class="space-y-3">
          <div class="grid grid-cols-[68px_1fr] gap-2.5">
            <div>
              <label class="block text-[11px] font-medium text-zinc-400 mb-1">Inisial</label>
              <input type="text" maxlength="3" data-s-idx="${idx}" data-s-field="initials" value="${escapeHtml(s.initials)}" class="s-input w-full px-2 py-2 rounded-lg cms-input text-xs text-white uppercase text-center font-mono" />
            </div>
            <div class="min-w-0">
              <label class="block text-[11px] font-medium text-zinc-400 mb-1">Nama Tampilan</label>
              <input type="text" placeholder="Nama Staff" data-s-idx="${idx}" data-s-field="name" value="${escapeHtml(s.name)}" class="s-input w-full px-3 py-2 rounded-lg cms-input text-sm text-white" />
            </div>
          </div>

          <div class="grid grid-cols-[1fr_112px] gap-2.5">
            <div class="min-w-0">
              <label class="block text-[11px] font-medium text-zinc-400 mb-1">Discord User ID</label>
              <input type="text" placeholder="123456789012345678" data-s-idx="${idx}" data-s-field="discordId" value="${escapeHtml(s.discordId || '')}" class="s-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white font-mono" />
            </div>
            <div>
              <label class="block text-[11px] font-medium text-zinc-400 mb-1">Warna</label>
              <select data-s-idx="${idx}" data-s-field="color" class="s-input w-full px-2.5 py-2 rounded-lg cms-input bg-[#0d0d14] text-xs text-white">
                ${STAFF_COLORS.map((c) => `<option value="${c}" ${s.color === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
          </div>

          <div>
            <label class="block text-[11px] font-medium text-zinc-400 mb-1">Divisi Utama</label>
            <select data-s-idx="${idx}" data-s-field="division" class="s-input w-full px-3 py-2 rounded-lg cms-input bg-[#0d0d14] text-sm text-white">
              ${STAFF_DIVISIONS.map((d) => `<option value="${d.value}" ${(resolveCanonicalStaffRole(s.role, s.division).division || 'Staff & Helper') === d.value ? 'selected' : ''}>${d.label}</option>`).join('')}
            </select>
          </div>

          <div>
            <label class="block text-[11px] font-medium text-zinc-400 mb-1">Role / Jabatan</label>
            <select data-s-idx="${idx}" data-s-field="role" class="s-input s-role-select w-full px-3 py-2 rounded-lg cms-input bg-[#0d0d14] text-sm text-white">
              ${OFFICIAL_STAFF_ROLES.map((r) => `<option value="${escapeHtml(r.role)}" ${s.role === r.role ? 'selected' : ''}>${escapeHtml(r.role)}</option>`).join('')}
            </select>
          </div>
        </div>

        ${
          hasStreamerRole
            ? `<div>
                <label class="block text-[11px] font-semibold text-rose-300 mb-1">Link Channel Streamer (YouTube / TikTok / Kick)</label>
                <input type="url" placeholder="https://www.youtube.com/@namachannel" data-s-idx="${idx}" data-s-field="streamUrl" value="${escapeHtml(s.streamUrl || '')}" class="s-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white" />
              </div>`
            : ''
        }

        <!-- Upload Avatar Langsung + Collapsible Manual URL -->
        <div class="flex flex-wrap items-center gap-3">
          <label class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[11px] font-semibold text-zinc-200 cursor-pointer min-h-[32px]">
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-s-upload="${idx}" class="s-upload-file hidden" />
            <span>Upload Foto Profil</span>
          </label>
          <button
            type="button"
            data-s-toggle-url="${idx}"
            class="s-toggle-avatar-btn inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400 hover:text-indigo-300 transition-colors cursor-pointer"
          >
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            <span>Edit URL Manual</span>
          </button>
          <div data-s-url-wrap="${idx}" class="s-avatar-url-wrap hidden w-full mt-1">
            <input type="text" placeholder="https://cdn.discordapp.com/... atau /api/media?id=..." data-s-idx="${idx}" data-s-field="avatar" value="${escapeHtml(s.avatar || '')}" class="s-input w-full px-3 py-2 rounded-lg cms-input text-xs text-white font-mono" />
          </div>
        </div>

        <!-- Interactive Multi-Role Pill Toggles -->
        <div class="pt-3 border-t border-white/10 space-y-2">
          <div class="text-[11px] font-semibold text-zinc-400">Role Tambahan (Multi-Role)</div>
          <div class="flex flex-wrap gap-1.5">
            ${OFFICIAL_STAFF_ROLES.map((preset) => {
              const isSamePrimary = String(s.role || '').toLowerCase() === preset.role.toLowerCase();
              if (isSamePrimary) return '';
              const isChecked = extraRoles.some(
                (er) =>
                  er &&
                  ((er.role && er.role.toLowerCase() === preset.role.toLowerCase()) ||
                    (er.key && er.key === preset.key))
              );
              return `
                <button
                  type="button"
                  data-s-idx="${idx}"
                  data-role-key="${escapeHtml(preset.key)}"
                  aria-pressed="${isChecked}"
                  class="s-extra-role-pill min-h-[32px] px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                    isChecked
                      ? 'bg-indigo-500/25 border-indigo-400/60 text-indigo-200'
                      : 'bg-white/[0.04] border-white/10 text-zinc-400 hover:text-white hover:border-white/25'
                  }"
                >
                  ${isChecked ? '✓ ' : '+ '}${escapeHtml(preset.key)}
                </button>`;
            }).join('')}
          </div>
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

    container.querySelectorAll('.s-toggle-avatar-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = btn.getAttribute('data-s-toggle-url');
        const wrap = container.querySelector(`[data-s-url-wrap="${idx}"]`);
        if (wrap) wrap.classList.toggle('hidden');
      });
    });

    container.querySelectorAll('.s-sync-one-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const did = btn.getAttribute('data-s-sync-id');
        if (did) syncStaffAvatarsByIds([did], btn, btn.innerHTML);
      });
    });

    container.querySelectorAll('.s-upload-file').forEach((inp) => {
      inp.addEventListener('change', async () => {
        const idx = Number(inp.getAttribute('data-s-upload'));
        const file = inp.files?.[0];
        if (!file || !cmsData.staff[idx] || !window.LHShared?.uploadCompressedImage) return;
        try {
          showToast('Mengompres & mengunggah avatar staff...');
          const res = await window.LHShared.uploadCompressedImage(file, { maxDim: 640, quality: 0.82 });
          cmsData.staff[idx].avatar = res.url;
          setDirty(true);
          renderStaffEditor();
          showToast('Avatar staff berhasil diperbarui!');
        } catch (err) {
          showToast(err?.message || 'Gagal mengunggah avatar.', 'error');
        }
      });
    });

    container.querySelectorAll('.s-extra-role-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        const idx = Number(pill.getAttribute('data-s-idx'));
        const key = pill.getAttribute('data-role-key');
        const preset = OFFICIAL_STAFF_ROLES.find((p) => p.key === key);
        const target = cmsData.staff[idx];
        if (!target || !preset) return;
        if (!Array.isArray(target.extraRoles)) target.extraRoles = [];
        const currentlyOn = pill.getAttribute('aria-pressed') === 'true';
        if (!currentlyOn) {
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

  document.getElementById('admin-staff-search')?.addEventListener('input', (e) => {
    staffSearchQuery = e.target.value || '';
    renderStaffEditor();
  });

  document.getElementById('admin-staff-division-filter')?.addEventListener('change', (e) => {
    staffDivisionFilter = e.target.value || 'ALL';
    renderStaffEditor();
  });

  document.getElementById('sync-staff-avatars-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('sync-staff-avatars-btn');
    const ids = Array.from(
      new Set([
        ...(cmsData.staff || []).map((s) => String(s?.discordId || '').trim()),
        ...(cmsData.divisionHeads || []).map((h) => String(h?.discordId || '').trim()),
      ])
    ).filter((id) => /^\d{17,20}$/.test(id));
    await syncStaffAvatarsByIds(ids, btn, btn?.innerHTML);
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
    const qWarga = String(document.getElementById('warga-directory-search')?.value || '').trim().toLowerCase();
    const filteredList = qWarga
      ? list.filter((u) =>
          [u.ucp_name, u.ic_name, u.username, u.global_name, u.discord_id]
            .some((v) => String(v || '').toLowerCase().includes(qWarga))
        )
      : list;
    if (countEl) countEl.textContent = qWarga ? `${filteredList.length} / ${list.length} Warga` : `${list.length} Warga`;
    if (!dirEl) return;

    if (filteredList.length === 0) {
      dirEl.innerHTML = qWarga
        ? `<div class="col-span-full p-5 rounded-xl bg-black/35 border border-white/10 text-center text-xs text-gray-400">Tidak ada warga yang cocok dengan "${escapeHtml(qWarga)}".</div>`
        : '<div class="col-span-full p-5 rounded-xl bg-black/35 border border-white/10 text-center text-xs text-gray-400">Belum ada warga yang login menggunakan Discord.</div>';
      return;
    }

    dirEl.innerHTML = filteredList
      .map((u) => {
        const ucpBadge = u.ucp_name
          ? `<span class="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 font-mono">UCP: ${escapeHtml(u.ucp_name)}</span>`
          : '<span class="px-2 py-0.5 rounded bg-white/5 text-gray-500 border border-white/10">UCP: -</span>';
        const icBadge = u.ic_name
          ? `<span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">IC: ${escapeHtml(u.ic_name)}</span>`
          : '<span class="px-2 py-0.5 rounded bg-white/5 text-gray-500 border border-white/10">IC: -</span>';
        const anonBadge = u.is_anonymous_spender
          ? '<span class="px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-400/30">🕶️ Anonymous Sultan</span>'
          : '';
        return `
          <div class="p-3.5 rounded-xl bg-black/35 border border-white/10 flex items-start gap-3">
            <img src="${escapeHtml(safeMediaUrl(u.avatar_url))}" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" alt="${escapeHtml(u.username)}" class="w-10 h-10 rounded-full object-cover border border-indigo-400/40 shrink-0" />
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex items-center justify-between gap-2">
                <div class="font-bold text-xs sm:text-sm text-white truncate">${escapeHtml(u.global_name || u.username)}</div>
                <span class="text-[11px] font-bold text-violet-300 shrink-0">${formatRupiah(u.total_donated || 0)}</span>
              </div>
              <div class="text-[11px] font-mono text-gray-400 truncate">@${escapeHtml(u.username)} • ID: ${escapeHtml(u.discord_id)} • ${escapeHtml(u.platform || 'PC')}</div>
              <div class="flex flex-wrap gap-1.5 text-[10px]">
                ${ucpBadge}
                ${icBadge}
                ${anonBadge}
              </div>
            </div>
          </div>`;
      })
      .join('');
  }

  document.getElementById('warga-directory-search')?.addEventListener('input', renderRegisteredUsersDirectory);

  let permissionUsers = [];
  let permissionRequesterIsOwner = false;
  let activePermFilter = 'ALL';
  let pendingRevokeResolver = null;

  function updatePermissionsSummary() {
    const users = Array.isArray(permissionUsers) ? permissionUsers : [];
    const totalRegistered = users.length;
    const totalTeam = users.filter((u) => Boolean(u.is_owner) || u.role !== 'user' || Number(u.is_lhnews) === 1).length;
    const adminActive = users.filter((u) => Boolean(u.is_owner) || u.role === 'owner' || Number(u.can_access_admin_panel) === 1).length;
    const staffOnly = users.filter((u) => !u.is_owner && (u.role === 'admin' || u.role === 'staff') && Number(u.can_access_admin_panel) !== 1).length;
    const lhnewsCount = users.filter((u) => Boolean(u.is_owner) || u.role === 'owner' || u.role === 'lhnews' || Number(u.is_lhnews) === 1).length;

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };
    setTxt('perm-stat-team', totalTeam);
    setTxt('perm-stat-total-sub', `dari ${totalRegistered} akun terdaftar`);
    setTxt('perm-stat-admin-active', adminActive);
    setTxt('perm-stat-staff-only', staffOnly);
    setTxt('perm-stat-lhnews', lhnewsCount);
  }

  function openRevokeConfirmModal(displayName, discordId) {
    const modal = document.getElementById('perm-confirm-modal');
    const targetEl = document.getElementById('perm-confirm-target');
    if (!modal) {
      return Promise.resolve(window.confirm(`Cabut akses ${displayName} (${discordId}) dan turunkan menjadi Warga biasa?`));
    }
    if (targetEl) targetEl.textContent = `${displayName} (ID: ${discordId})`;
    modal.classList.remove('hidden');
    return new Promise((resolve) => {
      pendingRevokeResolver = resolve;
    });
  }

  function resolveRevokeConfirmModal(confirmed) {
    const modal = document.getElementById('perm-confirm-modal');
    if (modal) modal.classList.add('hidden');
    if (typeof pendingRevokeResolver === 'function') {
      const fn = pendingRevokeResolver;
      pendingRevokeResolver = null;
      fn(Boolean(confirmed));
    }
  }

  document.getElementById('perm-confirm-cancel')?.addEventListener('click', () => resolveRevokeConfirmModal(false));
  document.getElementById('perm-confirm-ok')?.addEventListener('click', () => resolveRevokeConfirmModal(true));
  document.getElementById('perm-confirm-modal')?.addEventListener('click', (e) => {
    if (e.target === document.getElementById('perm-confirm-modal')) resolveRevokeConfirmModal(false);
  });

  async function loadPermissionsPanel() {
    const listEl = document.getElementById('admin-permissions-list');
    const errEl = document.getElementById('admin-permissions-error');
    if (!listEl) return;
    if (errEl) errEl.classList.add('hidden');
    try {
      const { res, data } = await safeApiFetch(`/api/admin/permissions?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || 'Gagal memuat daftar izin panel.');
      }
      permissionUsers = Array.isArray(data.users) ? data.users : [];
      permissionRequesterIsOwner = Boolean(data.requesterIsOwner);
      updatePermissionsSummary();
      renderPermissionsPanel();
    } catch (err) {
      if (errEl) {
        errEl.textContent = err?.message || 'Gagal memuat daftar izin panel.';
        errEl.classList.remove('hidden');
      }
    }
  }

  function renderPermissionsPanel() {
    const listEl = document.getElementById('admin-permissions-list');
    const tbodyEl = document.getElementById('admin-permissions-tbody');
    const mobileListEl = document.getElementById('admin-permissions-mobile-list');
    const emptyEl = document.getElementById('admin-permissions-empty');
    const lockBanner = document.getElementById('permissions-owner-lock-banner');
    const addToggleBtn = document.getElementById('perm-add-toggle-btn');
    const addWrapEl = document.getElementById('perm-add-form-wrap');
    if (!listEl || !tbodyEl || !mobileListEl) return;

    updatePermissionsSummary();

    const session = getSession();
    const isOwner = Boolean(permissionRequesterIsOwner || session?.isOwner || session?.isFounder);
    if (lockBanner) lockBanner.classList.toggle('hidden', isOwner);
    if (addToggleBtn) addToggleBtn.classList.toggle('hidden', !isOwner);
    if (!isOwner && addWrapEl) addWrapEl.classList.add('hidden');

    document.querySelectorAll('.perm-filter-pill').forEach((pill) => {
      const active = (pill.getAttribute('data-perm-filter') || 'ALL') === activePermFilter;
      pill.setAttribute('aria-selected', active ? 'true' : 'false');
      pill.classList.toggle('border-indigo-400/50', active);
      pill.classList.toggle('bg-indigo-600/25', active);
      pill.classList.toggle('text-white', active);
      pill.classList.toggle('font-bold', active);
      pill.classList.toggle('border-white/10', !active);
      pill.classList.toggle('bg-white/[0.04]', !active);
      pill.classList.toggle('text-zinc-300', !active);
      pill.classList.toggle('font-semibold', !active);
    });

    const q = (document.getElementById('perm-search-input')?.value || '').trim().toLowerCase();
    const filtered = permissionUsers.filter((u) => {
      const targetIsOwner = Boolean(u.is_owner) || u.role === 'owner';
      const lhnewsFlag = Number(u.is_lhnews) === 1;
      if (activePermFilter === 'owner' && !targetIsOwner) return false;
      if (activePermFilter === 'admin' && (targetIsOwner || u.role !== 'admin')) return false;
      if (activePermFilter === 'staff' && (targetIsOwner || u.role !== 'staff')) return false;
      if (activePermFilter === 'lhnews' && !targetIsOwner && u.role !== 'lhnews' && !lhnewsFlag) return false;
      if (activePermFilter === 'user' && (targetIsOwner || u.role !== 'user' || lhnewsFlag)) return false;
      if (q) {
        const hay = `${u.username || ''} ${u.global_name || ''} ${u.discord_id || ''} ${u.ucp_name || ''} ${u.ic_name || ''} ${u.staff_title || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      tbodyEl.innerHTML = '';
      mobileListEl.innerHTML = '';
      if (emptyEl) emptyEl.classList.remove('hidden');
      return;
    }
    if (emptyEl) emptyEl.classList.add('hidden');

    const buildViewMeta = (u) => {
      const targetIsOwner = Boolean(u.is_owner) || u.role === 'owner';
      const canEdit = isOwner && !targetIsOwner;
      const adminOn = targetIsOwner || Number(u.can_access_admin_panel) === 1;
      const lhnewsOn = targetIsOwner || Number(u.is_lhnews) === 1 || u.role === 'lhnews';
      const canToggleAdmin = canEdit && (u.role === 'admin' || u.role === 'staff');
      const hasElevated = !targetIsOwner && (u.role !== 'user' || lhnewsOn);
      const safeId = escapeHtml(u.discord_id);
      const displayName = u.global_name || u.username || `User_${String(u.discord_id).slice(-4)}`;
      const safeName = escapeHtml(displayName);
      const safeUsername = escapeHtml(u.username || '-');
      const avatarSrc = escapeHtml(safeMediaUrl(u.avatar_url));

      const roleBadge = targetIsOwner
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-violet-500/20 text-violet-300 border border-violet-400/40">OWNER</span>'
        : u.role === 'admin'
          ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-purple-500/20 text-purple-200 border border-purple-400/40">ADMIN</span>'
          : u.role === 'staff'
            ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">STAFF</span>'
            : u.role === 'lhnews'
              ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-violet-500/15 text-zinc-200 border border-violet-400/35">LHNEWS</span>'
              : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-zinc-800 text-zinc-400 border border-white/10">WARGA</span>';

      const adminCaption = targetIsOwner
        ? 'Permanen: Akses Penuh'
        : u.role === 'admin'
          ? (adminOn ? 'Aktif: Admin & Staff Panel' : 'Dibatasi: Staff Panel saja')
          : u.role === 'staff'
            ? (adminOn ? 'Aktif: Admin & Staff Panel' : 'Standar: Staff Panel saja')
            : 'Tidak tersedia untuk role ini';

      const adminCaptionClass = targetIsOwner
        ? 'text-violet-300'
        : (u.role === 'admin' && !adminOn)
          ? 'text-violet-300'
          : adminOn
            ? 'text-indigo-300'
            : 'text-zinc-500';

      const lhnewsCaption = targetIsOwner
        ? 'Permanen: Pemimpin Redaksi'
        : lhnewsOn
          ? 'Aktif: Akses Redaksi'
          : 'Nonaktif';

      const lhnewsCaptionClass = targetIsOwner
        ? 'text-violet-300'
        : lhnewsOn
          ? 'text-zinc-200'
          : 'text-zinc-500';

      const identityHtml = `
        <div class="flex items-center gap-3 min-w-0">
          <img src="${avatarSrc}" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" alt="${safeName}" class="w-10 h-10 rounded-full object-cover border ${targetIsOwner ? 'border-violet-400/70' : 'border-white/15'} shrink-0" />
          <div class="min-w-0 space-y-0.5">
            <div class="flex flex-wrap items-center gap-1.5 min-w-0">
              <span class="text-sm font-bold text-white truncate max-w-[190px]">${safeName}</span>
              ${roleBadge}
            </div>
            <div class="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-zinc-400">
              <span class="truncate">@${safeUsername}</span>
              <span class="text-zinc-600">&bull;</span>
              <span class="truncate">${safeId}</span>
              <button type="button" data-copy-id="${safeId}" title="Salin Discord ID" aria-label="Salin Discord ID ${safeId}" class="perm-copy-id-btn inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-[10px] text-zinc-300 hover:text-white cursor-pointer shrink-0">
                Salin
              </button>
            </div>
            ${(u.ucp_name || u.ic_name) ? `<div class="text-[11px] text-zinc-400 truncate">UCP: <span class="text-zinc-200">${escapeHtml(u.ucp_name || '-')}</span> &bull; IC: <span class="text-zinc-200">${escapeHtml(u.ic_name || '-')}</span></div>` : ''}
          </div>
        </div>`;

      const roleControlHtml = targetIsOwner
        ? '<span class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet-500/15 border border-violet-400/35 text-[11px] font-bold text-zinc-200 whitespace-nowrap">🔒 Owner</span>'
        : `<select
            data-perm-role="${safeId}"
            data-prev-role="${escapeHtml(u.role)}"
            ${canEdit ? '' : 'disabled'}
            aria-label="Ubah role ${safeName}"
            class="perm-role-select cms-input w-full sm:w-auto px-2.5 py-2 rounded-xl text-xs font-bold text-white bg-[#0d0d14] ${canEdit ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'}"
          >
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
            <option value="staff" ${u.role === 'staff' ? 'selected' : ''}>Staff</option>
            <option value="lhnews" ${u.role === 'lhnews' ? 'selected' : ''}>LHNews</option>
            <option value="user" ${u.role === 'user' ? 'selected' : ''}>Warga</option>
          </select>`;

      const adminSwitchHtml = targetIsOwner
        ? `<div class="space-y-1">
            <span class="inline-flex items-center gap-1.5 text-xs font-bold text-violet-300">🔒 ON</span>
            <div class="text-[10px] text-violet-300">${adminCaption}</div>
          </div>`
        : `<div class="space-y-1">
            <label class="inline-flex items-center gap-2 ${canToggleAdmin ? 'cursor-pointer' : 'opacity-45 cursor-not-allowed'}">
              <input
                type="checkbox"
                data-perm-toggle="${safeId}"
                ${adminOn ? 'checked' : ''}
                ${canToggleAdmin ? '' : 'disabled'}
                class="perm-admin-toggle sr-only peer"
              />
              <span class="relative w-9 h-5 rounded-full bg-zinc-700 peer-checked:bg-indigo-600 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4 shrink-0"></span>
              <span class="text-[11px] font-mono font-bold ${adminOn ? 'text-indigo-300' : 'text-zinc-400'}">${adminOn ? 'ON' : 'OFF'}</span>
            </label>
            <div data-status-admin="${safeId}" class="perm-admin-status text-[10px] leading-tight ${adminCaptionClass}">${adminCaption}</div>
          </div>`;

      const lhnewsSwitchHtml = targetIsOwner
        ? `<div class="space-y-1">
            <span class="inline-flex items-center gap-1.5 text-xs font-bold text-violet-300">🔒 ON</span>
            <div class="text-[10px] text-violet-300">${lhnewsCaption}</div>
          </div>`
        : `<div class="space-y-1">
            <label class="inline-flex items-center gap-2 ${canEdit ? 'cursor-pointer' : 'opacity-45 cursor-not-allowed'}">
              <input
                type="checkbox"
                data-perm-lhnews="${safeId}"
                ${lhnewsOn ? 'checked' : ''}
                ${canEdit ? '' : 'disabled'}
                class="perm-lhnews-toggle sr-only peer"
              />
              <span class="relative w-9 h-5 rounded-full bg-zinc-700 peer-checked:bg-violet-500 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4 shrink-0"></span>
              <span class="text-[11px] font-mono font-bold ${lhnewsOn ? 'text-violet-300' : 'text-zinc-400'}">${lhnewsOn ? 'ON' : 'OFF'}</span>
            </label>
            <div data-status-lhnews="${safeId}" class="perm-lhnews-status text-[10px] leading-tight ${lhnewsCaptionClass}">${lhnewsCaption}</div>
          </div>`;

      const actionHtml = targetIsOwner
        ? '<span class="text-[11px] font-semibold text-violet-300 whitespace-nowrap">🔒 Terkunci</span>'
        : hasElevated && isOwner
          ? `<button type="button" data-perm-revoke="${safeId}" data-perm-name="${safeName}" class="perm-revoke-btn min-h-[34px] px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-[11px] font-bold text-rose-300 hover:text-rose-200 transition-colors cursor-pointer whitespace-nowrap">
              Cabut Akses
            </button>`
          : '<span class="text-[11px] text-zinc-500 whitespace-nowrap">-</span>';

      return { targetIsOwner, identityHtml, roleControlHtml, adminSwitchHtml, lhnewsSwitchHtml, actionHtml };
    };

    // Desktop Table Rows
    tbodyEl.innerHTML = filtered.map((u) => {
      const v = buildViewMeta(u);
      return `
        <tr class="${v.targetIsOwner ? 'bg-violet-500/[0.04]' : 'hover:bg-white/[0.02]'} transition-colors">
          <td class="py-3.5 px-4 align-middle">${v.identityHtml}</td>
          <td class="py-3.5 px-3 align-middle">${v.roleControlHtml}</td>
          <td class="py-3.5 px-3 align-middle">${v.adminSwitchHtml}</td>
          <td class="py-3.5 px-3 align-middle">${v.lhnewsSwitchHtml}</td>
          <td class="py-3.5 px-4 align-middle text-right">${v.actionHtml}</td>
        </tr>`;
    }).join('');

    // Mobile Vertical Cards (< 768px)
    mobileListEl.innerHTML = filtered.map((u) => {
      const v = buildViewMeta(u);
      return `
        <div class="rounded-xl p-4 bg-black/35 border ${v.targetIsOwner ? 'border-violet-400/35 bg-violet-500/[0.04]' : 'border-white/10'} space-y-3.5 min-w-0">
          ${v.identityHtml}
          <div class="pt-3 border-t border-white/10 space-y-3">
            <div class="flex items-center justify-between gap-3">
              <span class="text-[11px] font-bold uppercase tracking-wider text-zinc-400 shrink-0">Role</span>
              <div class="w-40 max-w-full">${v.roleControlHtml}</div>
            </div>
            <div class="grid grid-cols-1 gap-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/10">
              <div class="flex items-start justify-between gap-3">
                <span class="text-xs font-semibold text-zinc-200 pt-0.5">Admin Panel</span>
                <div class="text-right">${v.adminSwitchHtml}</div>
              </div>
              <div class="border-t border-white/[0.06] pt-2.5 flex items-start justify-between gap-3">
                <span class="text-xs font-semibold text-zinc-200 pt-0.5">Redaksi LHNews</span>
                <div class="text-right">${v.lhnewsSwitchHtml}</div>
              </div>
            </div>
            ${v.actionHtml !== '<span class="text-[11px] text-zinc-500 whitespace-nowrap">-</span>' ? `
              <div class="flex items-center justify-end">${v.actionHtml}</div>
            ` : ''}
          </div>
        </div>`;
    }).join('');

    // Copy ID quick action (works for everyone)
    listEl.querySelectorAll('.perm-copy-id-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idVal = btn.getAttribute('data-copy-id') || '';
        if (!idVal) return;
        copyText(idVal, `Discord ID ${idVal} disalin!`);
      });
    });

    if (!isOwner) return;

    const setRowSavingState = (discordId, scope) => {
      listEl.querySelectorAll(`[data-perm-role="${discordId}"], [data-perm-toggle="${discordId}"], [data-perm-lhnews="${discordId}"], [data-perm-revoke="${discordId}"]`)
        .forEach((ctrl) => { ctrl.disabled = true; });
      if (scope === 'admin') {
        listEl.querySelectorAll(`[data-status-admin="${discordId}"]`).forEach((el) => {
          el.textContent = 'Menyimpan...';
          el.className = 'perm-admin-status text-[10px] leading-tight text-indigo-300';
        });
      } else if (scope === 'lhnews') {
        listEl.querySelectorAll(`[data-status-lhnews="${discordId}"]`).forEach((el) => {
          el.textContent = 'Menyimpan...';
          el.className = 'perm-lhnews-status text-[10px] leading-tight text-violet-300';
        });
      }
    };

    const savePermission = async (discordId, nextRole, nextAdminAccess, nextLhNews, scope = 'role') => {
      setRowSavingState(discordId, scope);
      try {
        const { res, data } = await safeApiFetch('/api/admin/permissions', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            discord_id: discordId,
            role: nextRole,
            can_access_admin_panel: nextAdminAccess ? 1 : 0,
            is_lhnews: nextLhNews ? 1 : 0,
          }),
        });
        if (!res.ok || !data?.success) {
          throw new Error(data?.message || 'Gagal memperbarui izin panel.');
        }
        showToast(data.message || 'Izin panel diperbarui!');
        await loadPermissionsPanel();
      } catch (err) {
        showToast(err?.message || 'Gagal memperbarui izin panel.', 'error');
        renderPermissionsPanel();
      }
    };

    listEl.querySelectorAll('.perm-role-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const did = sel.getAttribute('data-perm-role');
        const prevRole = sel.getAttribute('data-prev-role') || 'user';
        const userObj = permissionUsers.find((x) => String(x.discord_id) === String(did));
        if (!did || !userObj) return;
        const nextRole = sel.value;
        if (nextRole === 'user' && (userObj.role !== 'user' || Number(userObj.is_lhnews) === 1)) {
          const ok = await openRevokeConfirmModal(userObj.global_name || userObj.username || did, did);
          if (!ok) {
            sel.value = prevRole;
            return;
          }
        }
        const nextAdmin = nextRole === 'admin';
        const nextLhNews = nextRole === 'lhnews' ? true : nextRole === 'user' ? false : Number(userObj.is_lhnews) === 1;
        savePermission(did, nextRole, nextAdmin, nextLhNews, 'role');
      });
    });

    listEl.querySelectorAll('.perm-admin-toggle').forEach((chk) => {
      chk.addEventListener('change', () => {
        const did = chk.getAttribute('data-perm-toggle');
        const userObj = permissionUsers.find((x) => String(x.discord_id) === String(did));
        if (!did || !userObj) return;
        savePermission(did, userObj.role, chk.checked, Number(userObj.is_lhnews) === 1, 'admin');
      });
    });

    listEl.querySelectorAll('.perm-lhnews-toggle').forEach((chk) => {
      chk.addEventListener('change', () => {
        const did = chk.getAttribute('data-perm-lhnews');
        const userObj = permissionUsers.find((x) => String(x.discord_id) === String(did));
        if (!did || !userObj) return;
        savePermission(did, userObj.role, Number(userObj.can_access_admin_panel) === 1, chk.checked, 'lhnews');
      });
    });

    listEl.querySelectorAll('.perm-revoke-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const did = btn.getAttribute('data-perm-revoke');
        const name = btn.getAttribute('data-perm-name') || did;
        if (!did) return;
        const ok = await openRevokeConfirmModal(name, did);
        if (!ok) return;
        savePermission(did, 'user', false, false, 'role');
      });
    });
  }

  document.getElementById('perm-refresh-btn')?.addEventListener('click', loadPermissionsPanel);
  document.getElementById('perm-search-input')?.addEventListener('input', renderPermissionsPanel);
  document.querySelectorAll('.perm-filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      activePermFilter = pill.getAttribute('data-perm-filter') || 'ALL';
      renderPermissionsPanel();
    });
  });

  // Compact "+ Tambah Anggota" form
  const syncAddMemberRoleDefaults = () => {
    const roleEl = document.getElementById('perm-add-role');
    const adminChk = document.getElementById('perm-add-admin-toggle');
    const lhnewsChk = document.getElementById('perm-add-lhnews-toggle');
    if (!roleEl || !adminChk || !lhnewsChk) return;
    const role = roleEl.value;
    if (role === 'admin') {
      adminChk.disabled = false;
      adminChk.checked = true;
      lhnewsChk.disabled = false;
    } else if (role === 'staff') {
      adminChk.disabled = false;
      adminChk.checked = false;
      lhnewsChk.disabled = false;
    } else {
      adminChk.checked = false;
      adminChk.disabled = true;
      lhnewsChk.checked = true;
      lhnewsChk.disabled = true;
    }
  };

  document.getElementById('perm-add-toggle-btn')?.addEventListener('click', () => {
    const wrap = document.getElementById('perm-add-form-wrap');
    if (!wrap) return;
    const willOpen = wrap.classList.contains('hidden');
    wrap.classList.toggle('hidden', !willOpen);
    if (willOpen) {
      syncAddMemberRoleDefaults();
      document.getElementById('perm-add-discord-id')?.focus();
    }
  });

  document.getElementById('perm-add-cancel-btn')?.addEventListener('click', () => {
    document.getElementById('perm-add-form-wrap')?.classList.add('hidden');
  });

  document.getElementById('perm-add-role')?.addEventListener('change', syncAddMemberRoleDefaults);

  document.getElementById('perm-add-member-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idInput = document.getElementById('perm-add-discord-id');
    const roleEl = document.getElementById('perm-add-role');
    const adminChk = document.getElementById('perm-add-admin-toggle');
    const lhnewsChk = document.getElementById('perm-add-lhnews-toggle');
    const submitBtn = document.getElementById('perm-add-submit-btn');

    const discordId = String(idInput?.value || '').trim();
    if (!/^\d{17,20}$/.test(discordId)) {
      showToast('Discord ID harus terdiri dari 17 sampai 20 digit angka.', 'error');
      idInput?.focus();
      return;
    }

    const role = roleEl?.value || 'staff';
    const canAdmin = role === 'lhnews' ? 0 : (adminChk?.checked ? 1 : 0);
    const isLhNews = role === 'lhnews' ? 1 : (lhnewsChk?.checked ? 1 : 0);

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Menyimpan...';
    }
    try {
      const { res, data } = await safeApiFetch('/api/admin/permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discord_id: discordId,
          role,
          can_access_admin_panel: canAdmin,
          is_lhnews: isLhNews,
        }),
      });
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || 'Gagal menambahkan anggota tim.');
      }
      if (idInput) idInput.value = '';
      document.getElementById('perm-add-form-wrap')?.classList.add('hidden');
      showToast(data.message || 'Anggota tim ditambahkan!');
      await loadPermissionsPanel();
    } catch (err) {
      showToast(err?.message || 'Gagal menambahkan anggota tim.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Simpan & Beri Akses';
      }
    }
  });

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
            onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';"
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
                ? 'bg-violet-500/20 border-violet-500/50 text-zinc-200'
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
        if (target && !target.isFounder && target.role !== 'founder' && target.role !== 'owner') {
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
        if (target && !target.isFounder && target.role !== 'founder' && target.role !== 'owner') {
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
      box.innerHTML = `<div class="p-4 text-center text-xs text-zinc-200">Tidak ada akun warga yang cocok dengan "<strong class="text-white">${escapeHtml(searchQuery)}</strong>" (Total data tersedia: ${allWarga.length} akun). Gunakan tombol <strong class="text-indigo-300">Input Manual Tanpa Akun</strong> jika belum terdaftar.</div>`;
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
              <img src="${escapeHtml(safeMediaUrl(u.avatar_url))}" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" alt="${escapeHtml(u.username)}" class="w-9 h-9 rounded-full object-cover border border-indigo-400/50 shrink-0" />
              <div class="min-w-0">
                <div class="text-xs font-bold text-white truncate">${escapeHtml(u.global_name || u.username)} <span class="font-mono font-normal text-indigo-300">@${escapeHtml(u.username)}</span></div>
                <div class="text-[10px] font-mono text-gray-400 truncate">ID: ${escapeHtml(u.discord_id)}${u.ic_name ? ` • IC: ${escapeHtml(u.ic_name)}` : ''}${u.ucp_name ? ` • UCP: ${escapeHtml(u.ucp_name)}` : ''}</div>
              </div>
            </div>
            <span class="px-2.5 py-1 rounded-full bg-violet-500/15 border border-violet-400/30 text-[10px] font-bold text-zinc-200 whitespace-nowrap shrink-0">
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
    if (avEl) avEl.src = safeMediaUrl(user.avatar_url, '/assets/Logo%20LHC.png');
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
      '<option value="">-- Pilih Paket Kendaraan / Properti (Opsional) --</option>' +
      vehicles
        .map((v) => {
          const eff = (window.LHShared && typeof window.LHShared.resolveVehiclePricing === 'function')
            ? window.LHShared.resolveVehiclePricing(v).effectivePrice
            : (Number(v.price) || 0);
          return `<option value="${escapeHtml(v.id || v.name)}" data-price="${eff}" data-name="${escapeHtml(v.name)}">${escapeHtml(v.name)} (${escapeHtml(v.category || 'Umum')}) — ${formatRupiah(eff)}</option>`;
        })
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
      1: 'bg-violet-500/20 text-violet-300 border-violet-400/40',
      2: 'bg-slate-400/20 text-slate-200 border-slate-300/40',
      3: 'bg-orange-500/20 text-orange-300 border-orange-400/40',
    };

    const desktopRowsHtml = items.map((sp) => {
      const rowKey = `${sp.id ?? sp.rank}`;
      const rClass = rankColors[sp.rank] || 'bg-purple-500/15 text-purple-200 border-purple-500/30';
      const periodBadge = sp.periode === 'all_time'
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">All-Time</span>'
        : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-violet-300 border border-violet-500/30">Bulan Ini</span>';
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
                    <span class="text-[10px] text-zinc-400 ml-2">${h.created_at ? new Date(h.created_at).toLocaleString('id-ID') : '-'}</span>
                  </div>
                  <span class="font-bold text-violet-300 shrink-0 tabular-nums">${formatRupiah(h.amount)}</span>
                </div>`
            )
            .join('')
        : '<div class="text-xs text-zinc-400 py-1">Belum ada catatan transaksi rinci tersimpan.</div>';

      return `
        <tr class="border-b border-white/[0.06] hover:bg-white/[0.02] transition-colors">
          <td class="py-3 px-3 align-top">
            <span class="w-8 h-8 rounded-lg border ${rClass} font-display font-extrabold text-xs flex items-center justify-center tabular-nums">#${sp.rank}</span>
          </td>
          <td class="py-3 px-3 align-top">
            <div class="flex items-center gap-2.5 min-w-0">
              ${
                sp.avatar
                  ? `<img src="${escapeHtml(safeMediaUrl(sp.avatar))}" onerror="this.style.display='none'" alt="${escapeHtml(sp.nama_ic || '')}" class="w-9 h-9 rounded-full object-cover border border-violet-400/40 shrink-0" />`
                  : ''
              }
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-bold text-sm text-white">${escapeHtml(sp.nama_ic || '-')}</span>
                  ${periodBadge}
                  ${anonBadge}
                </div>
                <div class="text-xs text-zinc-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                  <span>${escapeHtml(sp.discord_username ? '@' + String(sp.discord_username).replace(/^@/, '') : 'Tanpa Discord')}</span>
                  <span>•</span>
                  <span class="text-purple-300 font-semibold">${escapeHtml(sp.badge_title || 'Royal Donatur')}</span>
                </div>
                <div id="spender-hist-d-${rowKey}" class="hidden mt-2 pt-2 border-t border-white/10 bg-black/35 rounded-lg px-3 py-2">
                  ${historyAccordionHtml}
                </div>
              </div>
            </div>
          </td>
          <td class="py-3 px-3 align-top text-right whitespace-nowrap">
            <span class="font-display font-extrabold text-sm text-violet-300 tabular-nums">Rp ${Number(sp.total_donasi || 0).toLocaleString('id-ID')}</span>
          </td>
          <td class="py-3 px-3 align-top text-right">
            <div class="inline-flex flex-wrap items-center justify-end gap-1.5">
              <button type="button" class="spender-history-toggle px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/30 border border-indigo-400/30 text-[11px] font-semibold text-indigo-200 cursor-pointer tabular-nums" data-history-target="spender-hist-d-${rowKey}">Riwayat (${historyItems.length})</button>
              <button type="button" class="spender-quick-add px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer tabular-nums" data-id="${sp.id ?? ''}" data-add="50000" title="Tambah Rp 50.000">+50k</button>
              <button type="button" class="spender-quick-add px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer tabular-nums" data-id="${sp.id ?? ''}" data-add="100000" title="Tambah Rp 100.000">+100k</button>
              <button type="button" class="spender-quick-add px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer tabular-nums" data-id="${sp.id ?? ''}" data-add="125000" title="Tambah Rp 125.000">+125k</button>
              <button type="button" class="spender-move-up px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-zinc-200 cursor-pointer" data-id="${sp.id ?? ''}" title="Naikkan prioritas">↑</button>
              <button type="button" class="spender-move-down px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-zinc-200 cursor-pointer" data-id="${sp.id ?? ''}" title="Turunkan prioritas">↓</button>
              <button type="button" class="spender-edit-btn px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/30 text-xs font-semibold text-indigo-200 cursor-pointer" data-id="${sp.id ?? ''}">Edit</button>
              <button type="button" class="spender-delete-btn px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-400/30 text-xs font-semibold text-rose-200 cursor-pointer" data-id="${sp.id ?? ''}">Hapus</button>
            </div>
          </td>
        </tr>`;
    }).join('');

    const mobileCardsHtml = items.map((sp) => {
      const rowKey = `${sp.id ?? sp.rank}`;
      const rClass = rankColors[sp.rank] || 'bg-purple-500/15 text-purple-200 border-purple-500/30';
      const periodBadge = sp.periode === 'all_time'
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">All-Time</span>'
        : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-violet-300 border border-violet-500/30">Bulan Ini</span>';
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
                    <span class="text-[10px] text-zinc-400 block">${h.created_at ? new Date(h.created_at).toLocaleString('id-ID') : '-'}</span>
                  </div>
                  <span class="font-bold text-violet-300 shrink-0 tabular-nums">${formatRupiah(h.amount)}</span>
                </div>`
            )
            .join('')
        : '<div class="text-xs text-zinc-400 py-1">Belum ada catatan transaksi rinci tersimpan.</div>';

      return `
        <div class="p-4 rounded-xl bg-zinc-900/70 border border-white/10 space-y-3">
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-lg border ${rClass} font-display font-extrabold text-xs flex items-center justify-center shrink-0 tabular-nums">#${sp.rank}</span>
              ${
                sp.avatar
                  ? `<img src="${escapeHtml(safeMediaUrl(sp.avatar))}" onerror="this.style.display='none'" alt="${escapeHtml(sp.nama_ic || '')}" class="w-9 h-9 rounded-full object-cover border border-violet-400/40 shrink-0" />`
                  : ''
              }
              <div class="min-w-0">
                <div class="font-bold text-sm text-white truncate">${escapeHtml(sp.nama_ic || '-')}</div>
                <div class="text-[11px] text-zinc-400 truncate">${escapeHtml(sp.discord_username ? '@' + String(sp.discord_username).replace(/^@/, '') : 'Tanpa Discord')}</div>
              </div>
            </div>
            <div class="text-right shrink-0">
              <div class="font-display font-extrabold text-sm text-violet-300 tabular-nums">Rp ${Number(sp.total_donasi || 0).toLocaleString('id-ID')}</div>
              <div class="mt-0.5 flex flex-wrap justify-end gap-1">${periodBadge}${anonBadge}</div>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/10">
            <button type="button" class="spender-history-toggle px-2.5 py-1.5 rounded-lg bg-indigo-500/15 border border-indigo-400/30 text-[11px] font-semibold text-indigo-200 cursor-pointer tabular-nums" data-history-target="spender-hist-m-${rowKey}">Riwayat (${historyItems.length})</button>
            <button type="button" class="spender-quick-add px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer tabular-nums" data-id="${sp.id ?? ''}" data-add="50000">+50k</button>
            <button type="button" class="spender-quick-add px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer tabular-nums" data-id="${sp.id ?? ''}" data-add="100000">+100k</button>
            <button type="button" class="spender-edit-btn px-3 py-1.5 rounded-lg bg-indigo-500/20 border border-indigo-400/30 text-xs font-semibold text-indigo-200 cursor-pointer ml-auto" data-id="${sp.id ?? ''}">Edit</button>
            <button type="button" class="spender-delete-btn px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/30 text-xs font-semibold text-rose-200 cursor-pointer" data-id="${sp.id ?? ''}">Hapus</button>
          </div>
          <div id="spender-hist-m-${rowKey}" class="hidden pt-2 border-t border-white/10 bg-black/35 rounded-lg px-3 py-2">
            ${historyAccordionHtml}
          </div>
        </div>`;
    }).join('');

    listEl.innerHTML = `
      <div class="hidden md:block overflow-x-auto rounded-xl border border-white/10 bg-zinc-900/60">
        <table class="w-full text-left border-collapse text-sm">
          <thead>
            <tr class="border-b border-white/10 bg-white/[0.03] text-[11px] uppercase tracking-wider text-zinc-400">
              <th class="py-3 px-3 font-semibold w-14">Rank</th>
              <th class="py-3 px-3 font-semibold">Donatur &amp; Badge</th>
              <th class="py-3 px-3 font-semibold text-right">Total Donasi</th>
              <th class="py-3 px-3 font-semibold text-right">Aksi Cepat</th>
            </tr>
          </thead>
          <tbody>${desktopRowsHtml}</tbody>
        </table>
      </div>
      <div class="md:hidden space-y-2.5">${mobileCardsHtml}</div>`;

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
        b.classList.toggle('bg-violet-500/20', active);
        b.classList.toggle('text-zinc-200', active);
        b.classList.toggle('border', active);
        b.classList.toggle('border-violet-400/30', active);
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
              : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-violet-300 border border-violet-500/30">Pending</span>';

        return `
          <div class="p-3.5 rounded-xl bg-black/35 border ${isPending ? 'border-violet-500/30' : 'border-white/10'} flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
      enterDashboard();
      return false;
    }

    if (syncFromInputs) {
      const serverIpVal = document.getElementById('srv-ip').value.trim() || '82.25.36.26';
      const serverPortVal = Number(document.getElementById('srv-port').value) || 7035;
      const serverModeVal = document.getElementById('srv-mode')?.value.trim() || cmsData.server?.mode || 'N:RP V0.1.6';
      const discordInviteVal = document.getElementById('srv-discord').value.trim() || 'https://discord.gg/XkyGGmVaH3';
      const heroVideoActiveVal = Boolean(document.getElementById('srv-video-active').checked);
      const heroVideoUrlVal = document.getElementById('srv-video-url').value.trim();
      cmsData.server = {
        name: document.getElementById('srv-name').value.trim() || 'LogHorizon City',
        ip: serverIpVal,
        port: serverPortVal,
        mode: serverModeVal,
        discordUrl: discordInviteVal,
        heroVideoActive: heroVideoActiveVal,
        heroVideoUrl: heroVideoUrlVal,
      };
      cmsData.globalSettings = {
        ...(cmsData.globalSettings && typeof cmsData.globalSettings === 'object' ? cmsData.globalSettings : {}),
        discordInviteUrl: discordInviteVal,
        serverIp: `${serverIpVal}:${serverPortVal}`,
        serverMode: serverModeVal,
        heroVideoActive: heroVideoActiveVal,
        heroVideoUrl: heroVideoUrlVal,
        ...(session.isFounder ? {
          discordUpdateChannelId: document.getElementById('gs-update-channel-id')?.value.trim() || '1575522888981946473',
          discordUpdateWebhookUrl: document.getElementById('gs-update-webhook-url')?.value.trim() || '',
          webhookBugReport: document.getElementById('gs-webhook-bug')?.value.trim() || '',
          webhookPromo: document.getElementById('gs-webhook-promo')?.value.trim() || '',
        } : {}),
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
          banner_url: document.getElementById('popup-ann-banner-url')?.value.trim() || '',
          imageUrl: document.getElementById('popup-ann-banner-url')?.value.trim() || '',
          version: cmsData.popupAnnouncement?.version || 1,
        };
      }
      const nextAndroidApk = document.getElementById('dl-android-apk-url')?.value.trim() || 'https://resa-mp.com';
      cmsData.downloads = {
        androidApkUrl: nextAndroidApk,
        androidPlayStoreUrl: document.getElementById('dl-android-playstore-url')?.value.trim() || '',
        androidOfficialUrl: document.getElementById('dl-android-official-url')?.value.trim() || 'https://resa-mp.com',
        iosOtaManifestUrl: document.getElementById('dl-ios-ota-url')?.value.trim() || 'itms-services://?action=download-manifest&url=https%3A%2F%2Fresa-mp.com%2Fapi%2Fios%2Fmanifest',
        iosIpaUrl: document.getElementById('dl-ios-ipa-url')?.value.trim() || 'https://resa-mp.com',
        iosOfficialUrl: document.getElementById('dl-ios-official-url')?.value.trim() || 'https://resa-mp.com',
        pcClientUrl: document.getElementById('dl-pc-url')?.value.trim() || '',
        androidLauncherUrl: nextAndroidApk,
      };
      if (cmsData.globalSettings && typeof cmsData.globalSettings === 'object') {
        cmsData.globalSettings.downloadLinks = { ...cmsData.downloads };
      }
      cmsData.badsideImport = {
        ...(cmsData.badsideImport || { tracks: ['Gangster', 'Motorcycle Club (MC)', 'Cartel', 'Mafia'] }),
        status: document.getElementById('badside-status').value,
        title: document.getElementById('badside-title').value.trim() || 'Open Import Family & Badside',
        description: document.getElementById('badside-desc').value.trim(),
      };
      if (document.getElementById('prop-info-active')) {
        cmsData.propertyInfo = {
          active: Boolean(document.getElementById('prop-info-active').checked),
          icHouseBadge: document.getElementById('prop-ic-badge')?.value.trim() || DEFAULT_PROPERTY_INFO.icHouseBadge,
          icHouseTitle: document.getElementById('prop-ic-title')?.value.trim() || DEFAULT_PROPERTY_INFO.icHouseTitle,
          icHouseDescription: document.getElementById('prop-ic-desc')?.value.trim() || DEFAULT_PROPERTY_INFO.icHouseDescription,
          auctionBadge: document.getElementById('prop-auction-badge')?.value.trim() || DEFAULT_PROPERTY_INFO.auctionBadge,
          auctionTitle: document.getElementById('prop-auction-title')?.value.trim() || DEFAULT_PROPERTY_INFO.auctionTitle,
          auctionDescription: document.getElementById('prop-auction-desc')?.value.trim() || DEFAULT_PROPERTY_INFO.auctionDescription,
        };
      }
    }

    const originalHtml = publishBtn ? publishBtn.innerHTML : '';
    if (publishBtn) {
      publishBtn.disabled = true;
      publishBtn.textContent = 'Menyimpan ke Database D1...';
    }

    try {
      const payloadToSave = JSON.parse(JSON.stringify(cmsData));
      delete payloadToSave._updatedAt;

      const { res, data: result, isHtml } = await safeApiFetch('/api/save-cms', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: payloadToSave }),
      });

      if (res.status === 401) {
        clearSession();
        enterDashboard();
        throw new Error((result && result.message) || 'Sesi berakhir. Silakan login ulang.');
      }

      if (isHtml || !res.ok || !result || !result.success) {
        throw new Error((result && (result.message || result.error)) || `Gagal menyimpan data CMS (HTTP ${res.status}).`);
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
      banner_url: document.getElementById('popup-ann-banner-url')?.value.trim() || '',
      imageUrl: document.getElementById('popup-ann-banner-url')?.value.trim() || '',
      version: Date.now(),
    };
    const ok = await saveAndPublishCms(true);
    if (ok) {
      showToast('Popup Announcement dipublikasikan & akan muncul ke seluruh pengunjung!');
    }
  });

  // =========================================================================
  // AI CMS COPILOT (MULTI-TURN MEMORY + ITERATIVE REVISION + 2-STAGE ACC)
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
  const aiResetBtn = document.getElementById('ai-copilot-reset-btn');
  const aiContextBadge = document.getElementById('ai-copilot-context-badge');

  const COPILOT_STORAGE_KEY = 'lh_copilot_state_v1';
  const DEFAULT_COPILOT_PLACEHOLDER = 'Tanya isi D1 (misal: mobil apa yang slotnya kosong?) atau beri perintah multi-aksi...';
  let aiChatHistory = [];
  let copilotUiEntries = [];
  let activeDraft = null;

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
          return `<div class="flex items-start gap-2 my-0.5"><span class="text-violet-300 font-bold shrink-0">${numMatch[1]}</span><span>${numMatch[2]}</span></div>`;
        }
        return line;
      })
      .join('<br>')
      .replace(/(?:<br>){3,}/g, '<br><br>');
  }

  function syncCopilotContextUi() {
    if (aiContextBadge) {
      const hasDraft = Boolean(activeDraft && activeDraft.pendingPayload?.operations?.length);
      aiContextBadge.classList.toggle('hidden', !hasDraft);
      if (hasDraft) {
        const revTag = activeDraft.revisionCount > 0 ? ` • Revisi #${activeDraft.revisionCount}` : '';
        aiContextBadge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-violet-400"></span><span>Draft Menunggu ACC (${escapeHtml(activeDraft.actionType || 'CMS')}${revTag})</span>`;
      }
    }
    if (aiInput && !activeDraft) {
      aiInput.placeholder = DEFAULT_COPILOT_PLACEHOLDER;
    }
  }

  function saveCopilotState() {
    try {
      sessionStorage.setItem(COPILOT_STORAGE_KEY, JSON.stringify({
        history: aiChatHistory.slice(-15),
        entries: copilotUiEntries.slice(-30),
        activeDraft,
      }));
    } catch {}
    syncCopilotContextUi();
  }

  function buildDraftCardElement(entry) {
    const draft = entry.draft;
    const status = entry.draftStatus || 'pending';
    const card = document.createElement('div');
    card.dataset.draftCardId = draft.draftId;

    const statusCfg = {
      pending: {
        wrap: 'border border-violet-500/35 bg-[#15120d]/95',
        badgeCls: 'bg-violet-500/15 text-zinc-200 border-violet-500/35',
        badgeText: 'MENUNGGU VERIFIKASI ADMIN',
      },
      executed: {
        wrap: 'border border-emerald-500/40 bg-emerald-950/25',
        badgeCls: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/35',
        badgeText: 'BERHASIL MEMPERBARUI D1',
      },
      superseded: {
        wrap: 'border border-white/10 bg-black/35 opacity-65',
        badgeCls: 'bg-zinc-700/40 text-zinc-300 border-white/15',
        badgeText: 'DIGANTIKAN REVISI BARU',
      },
      cancelled: {
        wrap: 'border border-rose-500/25 bg-rose-950/15 opacity-70',
        badgeCls: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
        badgeText: 'DIBATALKAN',
      },
    }[status] || {
      wrap: 'border border-violet-500/35 bg-[#15120d]/95',
      badgeCls: 'bg-violet-500/15 text-zinc-200 border-violet-500/35',
      badgeText: 'MENUNGGU VERIFIKASI ADMIN',
    };

    card.className = `mt-3 rounded-xl p-3.5 space-y-3 ${statusCfg.wrap}`;

    const revBadge = draft.revisionCount > 0
      ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-500/20 text-indigo-200 border border-indigo-400/35">REVISI #${Number(draft.revisionCount)}</span>`
      : '';

    const diffRowsHtml = (Array.isArray(draft.diffRows) ? draft.diffRows : [])
      .map((row) => `
        <div class="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-1 sm:gap-2 py-1.5 border-b border-white/[0.06] last:border-b-0 text-[11px]">
          <span class="font-semibold text-gray-400">${escapeHtml(row.label)}</span>
          <div class="flex flex-wrap items-center gap-1.5 min-w-0">
            <span class="text-gray-400 line-through decoration-gray-500/60 break-words">${escapeHtml(row.before || '—')}</span>
            <span class="text-violet-300 font-bold" aria-hidden="true">&rarr;</span>
            <span class="text-white font-semibold break-words">${escapeHtml(row.after || '—')}</span>
          </div>
        </div>`)
      .join('');

    const executedSummaryHtml = status === 'executed' && Array.isArray(entry.executedActions) && entry.executedActions.length
      ? `<div class="space-y-1 pt-1">${entry.executedActions.map((a) => `<div class="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200">✅ Berhasil memperbarui D1: ${escapeHtml(a.message || 'Tersimpan')}</div>`).join('')}</div>`
      : '';

    const actionsHtml = status === 'pending'
      ? `<div class="pt-1 flex flex-wrap items-center gap-2">
          <button type="button" class="copilot-acc-btn min-h-[42px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer">
            ACC &amp; Jalankan
          </button>
          <button type="button" class="copilot-revise-btn min-h-[42px] px-3.5 py-2 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-400/40 text-indigo-200 text-xs font-semibold transition-colors cursor-pointer">
            Revisi via Chat
          </button>
          <button type="button" class="copilot-cancel-btn min-h-[42px] px-3.5 py-2 rounded-lg bg-white/5 hover:bg-rose-500/20 border border-white/15 hover:border-rose-500/40 text-gray-300 hover:text-rose-200 text-xs font-semibold transition-colors cursor-pointer">
            Batal
          </button>
        </div>`
      : status === 'superseded'
        ? `<div class="text-[11px] text-gray-400 italic">Draft ini sudah digantikan oleh hasil revisi terbaru di bawah.</div>`
        : '';

    const actionSteps = Array.isArray(draft.actionSteps) ? draft.actionSteps : [];
    const isMultiAction = actionSteps.length > 1 || draft.actionType === 'MULTI_ACTION';
    const actionBadgeText = isMultiAction ? `MULTI-AKSI (${actionSteps.length} TARGET)` : (draft.actionType || 'CMS_ACTION');
    const actionStepsHtml = isMultiAction && actionSteps.length
      ? `<div class="rounded-lg bg-indigo-950/35 border border-indigo-400/25 px-3 py-2 space-y-1.5">
          <div class="text-[10px] font-bold uppercase tracking-wider text-indigo-300">Rencana Eksekusi (${actionSteps.length} Aksi Sekaligus)</div>
          <ol class="space-y-1">
            ${actionSteps.map((step, i) => `
              <li class="flex items-start gap-2 text-[11px] text-gray-200 leading-snug">
                <span class="shrink-0 w-4 h-4 rounded-full bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 font-mono text-[10px] flex items-center justify-center mt-0.5">${escapeHtml(String(step?.step || i + 1))}</span>
                <div class="min-w-0">
                  <span class="font-mono text-[10px] text-indigo-300 font-semibold">${escapeHtml(step?.actionType || '')}</span>
                  ${step?.summary ? `<div class="text-gray-300">${escapeHtml(step.summary)}</div>` : ''}
                </div>
              </li>
            `).join('')}
          </ol>
        </div>`
      : '';

    card.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold tracking-wider uppercase ${statusCfg.badgeCls}">${statusCfg.badgeText}</span>
          ${revBadge}
        </div>
        <span class="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-[10px] font-mono font-bold text-indigo-200 uppercase">${escapeHtml(actionBadgeText)}</span>
      </div>
      <div>
        <div class="text-xs font-semibold text-white">${escapeHtml(draft.summary || '')}</div>
        ${draft.targetId ? `<div class="text-[10px] font-mono text-gray-400 mt-0.5">Target: ${escapeHtml(draft.targetId)}</div>` : ''}
      </div>
      ${actionStepsHtml}
      ${diffRowsHtml ? `<div class="rounded-lg bg-black/45 border border-white/[0.08] px-3 py-1">${diffRowsHtml}</div>` : ''}
      ${executedSummaryHtml}
      ${actionsHtml}
    `;

    if (status === 'pending') {
      const accBtn = card.querySelector('.copilot-acc-btn');
      const reviseBtn = card.querySelector('.copilot-revise-btn');
      const cancelBtn = card.querySelector('.copilot-cancel-btn');

      accBtn?.addEventListener('click', async () => {
        if (entry.draftStatus !== 'pending') return;
        accBtn.disabled = true;
        accBtn.textContent = 'Mengeksekusi D1...';
        if (reviseBtn) reviseBtn.disabled = true;
        if (cancelBtn) cancelBtn.disabled = true;

        try {
          const { res, data: result, isHtml } = await safeApiFetch('/api/ai-copilot', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'admin',
              copilotMode: 'execute',
              draftId: draft.draftId,
              actionType: draft.actionType,
              summary: draft.summary,
              pendingPayload: draft.pendingPayload,
            }),
          });
          if (res.status === 401) {
            clearSession();
            localStorage.removeItem(USER_SESSION_KEY);
            window.location.replace('/?unauthorized=1');
            return;
          }
          if (isHtml || !res.ok || !result?.success || !result?.actionExecuted) {
            throw new Error(result?.message || result?.error || `Gagal mengeksekusi draft ke D1 (HTTP ${res.status}).`);
          }
          entry.draftStatus = 'executed';
          entry.executedActions = Array.isArray(result.executedActions) ? result.executedActions : [];
          if (activeDraft?.draftId === draft.draftId) activeDraft = null;
          if (aiInput) aiInput.placeholder = DEFAULT_COPILOT_PLACEHOLDER;

          const updatedEl = buildDraftCardElement(entry);
          card.replaceWith(updatedEl);
          saveCopilotState();

          if (result.updatedData && typeof result.updatedData === 'object') {
            cmsData = result.updatedData;
            renderAllTabs();
            setDirty(false);
          }
          await Promise.allSettled([
            loadCmsData(),
            loadServerUpdates(),
            loadAdminEvents(),
            loadVouchers(),
            loadBugReports(),
            loadAuditLogs(),
            Promise.resolve(loadAiMemory()),
            serverSession?.canAccessFinance ? loadFinanceData() : Promise.resolve(),
          ]);
          try { localStorage.setItem('lh_cms_last_published', String(Date.now())); } catch {}
          if (cmsSyncChannel) {
            cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
          }
          showToast('ACC berhasil! Perubahan diterapkan ke Database D1 & seluruh tab disegarkan.');
        } catch (err) {
          accBtn.disabled = false;
          accBtn.textContent = 'ACC & Jalankan';
          if (reviseBtn) reviseBtn.disabled = false;
          if (cancelBtn) cancelBtn.disabled = false;
          showToast(err?.message || 'Gagal mengeksekusi ke D1.', true);
        }
      });

      reviseBtn?.addEventListener('click', () => {
        if (aiInput) {
          aiInput.placeholder = 'Ketik revisi untuk rencana di atas (misal: ganti nama jadi Timen, ubah role jadi Moderator, ubah harga jadi 250000)...';
          aiInput.focus();
          aiInput.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });

      cancelBtn?.addEventListener('click', () => {
        if (entry.draftStatus !== 'pending') return;
        entry.draftStatus = 'cancelled';
        if (activeDraft?.draftId === draft.draftId) activeDraft = null;
        if (aiInput) aiInput.placeholder = DEFAULT_COPILOT_PLACEHOLDER;
        const updatedEl = buildDraftCardElement(entry);
        card.replaceWith(updatedEl);
        saveCopilotState();
        showToast('Draft perubahan dibatalkan tanpa mengubah D1.');
      });
    }

    return card;
  }

  function supersedePendingDrafts(newDraftId) {
    let changed = false;
    copilotUiEntries.forEach((entry) => {
      if (entry.draft && entry.draftStatus === 'pending' && entry.draft.draftId !== newDraftId) {
        entry.draftStatus = 'superseded';
        changed = true;
        const existingCard = aiMessages?.querySelector(`[data-draft-card-id="${entry.draft.draftId}"]`);
        if (existingCard) {
          existingCard.replaceWith(buildDraftCardElement(entry));
        }
      }
    });
    if (changed) syncCopilotContextUi();
  }

  function renderCopilotEntry(entry, { persist = true } = {}) {
    if (!aiMessages) return;
    aiMessages.classList.remove('hidden');
    const isUser = entry.role === 'user';
    const meta = entry.meta || {};
    const bubble = document.createElement('div');
    bubble.className = isUser
      ? 'ml-auto max-w-[85%] rounded-xl bg-indigo-600/30 border border-indigo-500/40 px-3.5 py-2.5 text-xs sm:text-sm text-white'
      : 'mr-auto max-w-[95%] rounded-xl bg-black/50 border border-white/10 px-3.5 py-2.5 text-xs sm:text-sm text-gray-200 leading-relaxed';
    const responseMode = String(meta.responseMode || (entry.draft ? 'ACTION_PREVIEW' : 'CHAT')).toUpperCase();
    const modePillCfg = responseMode === 'CLARIFY'
      ? { cls: 'bg-violet-500/15 text-zinc-200 border-violet-400/35', label: 'Perlu Klarifikasi' }
      : responseMode === 'ACTION_PREVIEW'
        ? { cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/35', label: 'Rencana Aksi' }
        : { cls: 'bg-sky-500/15 text-sky-200 border-sky-400/35', label: 'Analisis & Chat' };
    const modeBadgeHtml = !isUser
      ? `<span class="ml-2 px-2 py-0.5 rounded-full text-[9px] font-semibold border ${modePillCfg.cls}">${modePillCfg.label}</span>`
      : '';
    const badgeHtml =
      !isUser && meta.providerBadge
        ? `<span class="ml-1.5 px-2 py-0.5 rounded-full text-[9px] font-semibold bg-fuchsia-500/15 text-fuchsia-200 border border-fuchsia-400/30">${escapeHtml(meta.providerBadge)}</span>`
        : '';
    const suggestions = !isUser && Array.isArray(meta.clarificationSuggestions) ? meta.clarificationSuggestions.filter(Boolean) : [];
    const clarifyHtml = suggestions.length > 0
      ? `<div class="mt-2.5 pt-2 border-t border-violet-500/20 space-y-1.5">
          <div class="text-[10px] font-bold uppercase tracking-wider text-violet-300">Pilih Contoh Jawaban Cepat:</div>
          <div class="flex flex-wrap gap-1.5">
            ${suggestions.map((sug) => `<button type="button" class="copilot-clarify-chip px-2.5 py-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/30 border border-violet-400/35 text-[11px] font-semibold text-zinc-100 text-left transition-colors cursor-pointer" data-sug="${escapeHtml(sug)}">${escapeHtml(sug)}</button>`).join('')}
          </div>
        </div>`
      : '';
    const feedbackHtml =
      !isUser && meta.logId
        ? `<div class="mt-2 pt-1.5 border-t border-white/10 flex items-center gap-2 text-[10px] text-gray-400">
            <span>Bantu AI belajar:</span>
            <button type="button" class="ai-fb-btn px-2 py-0.5 rounded bg-white/5 hover:bg-emerald-500/20 border border-white/10 cursor-pointer" data-log-id="${meta.logId}" data-helpful="1">👍</button>
            <button type="button" class="ai-fb-btn px-2 py-0.5 rounded bg-white/5 hover:bg-rose-500/20 border border-white/10 cursor-pointer" data-log-id="${meta.logId}" data-helpful="0">👎</button>
          </div>`
        : '';
    const executedActionsHtml =
      !isUser && !entry.draft && Array.isArray(meta.executedActions) && meta.executedActions.length
        ? `<div class="mt-2.5 space-y-1.5">${meta.executedActions
            .map((action) => {
              const typeBadge = action.action
                ? `<span class="px-1.5 py-0.5 rounded bg-emerald-400/15 border border-emerald-400/30 text-[9px] font-mono font-bold text-emerald-200 uppercase shrink-0">${escapeHtml(action.action)}</span>`
                : '';
              return `<div class="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-[11px] font-semibold text-emerald-200 flex flex-wrap items-center justify-between gap-2"><span>✅ Berhasil memperbarui D1: ${escapeHtml(action.message || 'Aksi berhasil dijalankan.')}</span>${typeBadge}</div>`;
            })
            .join('')}</div>`
        : '';
    const renderedContent = isUser ? escapeHtml(entry.text) : formatAiMessageHtml(entry.text);
    bubble.innerHTML = `<div class="text-[10px] font-bold uppercase tracking-wider mb-1 flex flex-wrap items-center ${isUser ? 'text-indigo-300' : 'text-purple-300'}"><span>${isUser ? 'Admin' : 'LogHorizon AI Copilot'}</span>${modeBadgeHtml}${badgeHtml}</div><div>${renderedContent}</div>${clarifyHtml}${executedActionsHtml}${feedbackHtml}`;

    if (!isUser && suggestions.length > 0) {
      bubble.querySelectorAll('.copilot-clarify-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.getAttribute('data-sug') || '';
          if (aiInput && val) {
            aiInput.value = val;
            aiInput.focus();
            aiInput.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        });
      });
    }

    if (!isUser && entry.draft) {
      const cardEl = buildDraftCardElement(entry);
      const fbNode = bubble.querySelector('.ai-fb-btn')?.closest('div');
      if (fbNode) bubble.insertBefore(cardEl, fbNode);
      else bubble.appendChild(cardEl);
    }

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
              : '<span class="text-violet-300">✓ Feedback dicatat untuk perbaikan AI.</span>';
          } catch {}
        });
      });
    }
    aiMessages.appendChild(bubble);
    aiMessages.scrollTop = aiMessages.scrollHeight;
    if (persist) {
      copilotUiEntries.push(entry);
      if (copilotUiEntries.length > 30) copilotUiEntries.splice(0, copilotUiEntries.length - 30);
      saveCopilotState();
    }
  }

  function appendAiMessage(role, text, meta = {}, draft = null) {
    const entry = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role,
      text: String(text || ''),
      meta,
      draft: draft || null,
      draftStatus: draft ? 'pending' : null,
      executedActions: null,
    };
    renderCopilotEntry(entry, { persist: true });
    return entry;
  }

  function restoreCopilotState() {
    try {
      const raw = sessionStorage.getItem(COPILOT_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (Array.isArray(saved?.history)) aiChatHistory = saved.history.slice(-15);
      if (Array.isArray(saved?.entries)) copilotUiEntries = saved.entries.slice(-30);
      activeDraft = saved?.activeDraft && saved.activeDraft.pendingPayload?.operations?.length ? saved.activeDraft : null;
      if (aiMessages && copilotUiEntries.length > 0) {
        aiMessages.innerHTML = '';
        copilotUiEntries.forEach((entry) => renderCopilotEntry(entry, { persist: false }));
      }
      syncCopilotContextUi();
    } catch {}
  }

  function resetCopilotContext() {
    aiChatHistory = [];
    copilotUiEntries = [];
    activeDraft = null;
    pendingAiUpdate = null;
    try { sessionStorage.removeItem(COPILOT_STORAGE_KEY); } catch {}
    if (aiMessages) {
      aiMessages.innerHTML = '';
      aiMessages.classList.add('hidden');
    }
    if (aiPreview) aiPreview.classList.add('hidden');
    if (aiLog) aiLog.classList.add('hidden');
    if (aiInput) {
      aiInput.value = '';
      aiInput.placeholder = DEFAULT_COPILOT_PLACEHOLDER;
    }
    syncCopilotContextUi();
    showToast('Riwayat chat & konteks draft Copilot dibersihkan.');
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
    if ((oldDl.androidApkUrl || '') !== (newDl.androidApkUrl || '')) diffs.push(`Link Android APK: ${oldDl.androidApkUrl || '-'} → ${newDl.androidApkUrl || '-'}`);
    if ((oldDl.androidPlayStoreUrl || '') !== (newDl.androidPlayStoreUrl || '')) diffs.push(`Link Android Play Store: ${oldDl.androidPlayStoreUrl || '-'} → ${newDl.androidPlayStoreUrl || '-'}`);
    if ((oldDl.iosOtaManifestUrl || '') !== (newDl.iosOtaManifestUrl || '')) diffs.push(`Link iOS OTA Manifest diperbarui`);
    if ((oldDl.iosIpaUrl || '') !== (newDl.iosIpaUrl || '')) diffs.push(`Link iOS IPA: ${oldDl.iosIpaUrl || '-'} → ${newDl.iosIpaUrl || '-'}`);
    if ((oldDl.pcClientUrl || '') !== (newDl.pcClientUrl || '')) diffs.push(`Link Paket PC: ${oldDl.pcClientUrl || '-'} → ${newDl.pcClientUrl || '-'}`);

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
      if ((of.category || '') !== (nf.category || '')) fChanges.push(`Kategori "${of.category || '-'}" → "${nf.category || '-'}"`);
      if ((of.description || '') !== (nf.description || '')) fChanges.push('Deskripsi diperbarui');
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
                : Math.max(1, Math.round(maxSlot));
              u.maxSlots = u.maxSlot;
              u.isUnlimited = u.maxSlot <= 0;
              u._maxSlotOverridden = true;
            }
            if (op.isUnlimited === true && !(Number(op.maxSlot) > 0)) {
              u.isUnlimited = true;
              u.maxSlot = -1;
              u.maxSlots = -1;
              u._maxSlotOverridden = true;
            }
            if (op.category) u.category = String(op.category);
            u.price = getOfficialVehiclePrice(u.category, u.maxSlot, u.isUnlimited) ?? u.price;
            return u;
          }
          return v;
        });
      } else if (op.action === 'set_faction_status' && Array.isArray(next.factions)) {
        const target = String(op.name || '').toLowerCase().trim();
        const st = op.status === 'Tutup' ? 'Tutup' : 'Open Recruitment';
        next.factions = next.factions.map((f) => {
          const fn = String(f.name || '').toLowerCase();
          const fid = String(f.id || '').toLowerCase();
          if (target === 'all' || target === 'semua' || fid === target || fn === target || fn.includes(target)) {
            const { quota, ...rest } = f;
            return { ...rest, status: st };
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

  restoreCopilotState();
  aiResetBtn?.addEventListener('click', resetCopilotContext);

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
      aiSubmit.textContent = 'AI sedang menyusun rencana...';
      aiLog.classList.remove('hidden');
      aiLog.textContent = 'Menganalisis konteks chat & menyusun preview perubahan...';
      if (aiPreview) aiPreview.classList.add('hidden');

      try {
        const compactHistory = aiChatHistory
          .slice(-15)
          .map((m) => ({ role: m.role, content: String(m.content || '').slice(0, 600) }));
        const { res, data: result, isHtml } = await safeApiFetch('/api/ai-copilot', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: command,
            mode: 'admin',
            copilotMode: 'preview',
            historyMessages: compactHistory,
            activeDraft,
          }),
        });

        if (isHtml || !result) {
          throw new Error((result && (result.message || result.error)) || `Server Copilot sementara tidak tersedia (HTTP ${res.status}). Silakan coba lagi.`);
        }

        if (res.status === 401) {
          clearSession();
          localStorage.removeItem(USER_SESSION_KEY);
          window.location.replace('/?unauthorized=1');
          throw new Error((result && (result.message || result.error)) || 'Sesi admin berakhir.');
        }

        const replyText = String(result?.replyMessage || result?.reply || '').trim();
        const hasCmsResult =
          Boolean(result && result.draftAction) ||
          Boolean(result && result.updatedData) ||
          Boolean(result && Array.isArray(result.operations) && result.operations.length > 0) ||
          Boolean(result && result.taughtKnowledge);
        if (!res.ok || !result || !result.success || (!hasCmsResult && !replyText)) {
          throw new Error((result && (result.message || result.error)) || `Gagal memproses perintah AI (HTTP ${res.status}).`);
        }

        if (replyText) {
          aiChatHistory.push({ role: 'user', content: command });
          aiChatHistory.push({ role: 'assistant', content: replyText });
          if (aiChatHistory.length > 15) aiChatHistory.splice(0, aiChatHistory.length - 15);
        }

        if (result.draftAction && result.draftAction.pendingPayload?.operations?.length) {
          supersedePendingDrafts(result.draftAction.draftId);
          activeDraft = result.draftAction;
          appendAiMessage(
            'assistant',
            replyText || 'Rencana perubahan siap diverifikasi.',
            {
              responseMode: result.responseMode || 'ACTION_PREVIEW',
              providerBadge: result.providerBadge || 'Preview Draf • Menunggu ACC',
              logId: result.logId,
            },
            result.draftAction
          );
          aiLog.classList.add('hidden');
          aiInput.value = '';
          aiInput.placeholder = 'Ketik revisi lanjutan atau klik ACC & Jalankan pada kartu di atas...';
          saveCopilotState();
          return;
        }

        if (result.conversationOnly || !hasCmsResult) {
          appendAiMessage('assistant', replyText, {
            responseMode: result.responseMode || 'CHAT',
            clarificationSuggestions: Array.isArray(result.clarificationSuggestions) ? result.clarificationSuggestions : [],
            providerBadge: result.providerBadge || result.providerUsed || '',
            logId: result.logId,
          });
          aiLog.classList.add('hidden');
          aiInput.value = '';
          if (result.responseMode === 'CLARIFY') {
            aiInput.placeholder = 'Lengkapi detail yang diminta atau klik salah satu opsi di atas...';
          }
          saveCopilotState();
          return;
        }

        let nextData = result.updatedData ? JSON.parse(JSON.stringify(result.updatedData)) : JSON.parse(JSON.stringify(cmsData));
        if (Array.isArray(result.operations) && result.operations.length > 0 && !result.updatedData) {
          nextData = applyPatchOperationsLocally(cmsData, result.operations);
        }

        pendingAiUpdate = {
          reply: replyText,
          updatedData: nextData,
        };

        appendAiMessage('assistant', replyText, {
          responseMode: result.responseMode || 'ACTION_PREVIEW',
          providerBadge: result.providerBadge || result.providerUsed || '',
          logId: result.logId,
        });
        aiLog.classList.add('hidden');
        aiInput.value = '';
        saveCopilotState();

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
        aiSubmit.textContent = 'Kirim Perintah / Revisi AI';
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

  function syncAdminModalLock() {
    const txOpen = !document.getElementById('finance-tx-modal')?.classList.contains('hidden');
    const lbOpen = !document.getElementById('finance-proof-lightbox')?.classList.contains('hidden');
    document.body.classList.toggle('modal-open', Boolean(txOpen || lbOpen));
  }

  function resolveAdminLightboxUrl(rawUrl) {
    if (window.LHShared?.safeEvidenceImageUrl) {
      return window.LHShared.safeEvidenceImageUrl(rawUrl, '/assets/vehicle-placeholder.svg');
    }
    return safeMediaUrl(rawUrl, '/assets/vehicle-placeholder.svg');
  }

  function openFinanceProofLightbox(src, caption = '') {
    const modal = document.getElementById('finance-proof-lightbox');
    const img = document.getElementById('finance-lightbox-img');
    const cap = document.getElementById('finance-lightbox-caption');
    const openLink = document.getElementById('finance-lightbox-open-link');
    const fallbackNote = document.getElementById('finance-lightbox-fallback');
    if (!modal || !img || !src) return;
    const resolved = resolveAdminLightboxUrl(src);
    if (fallbackNote) fallbackNote.classList.add('hidden');
    if (openLink) {
      const extUrl = safeLinkUrl(src, '');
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
      img.src = '/assets/vehicle-placeholder.svg';
      if (fallbackNote) fallbackNote.classList.remove('hidden');
    };
    img.src = resolved;
    if (cap) cap.textContent = caption || 'Bukti Transaksi';
    modal.classList.remove('hidden');
    syncAdminModalLock();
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
        : 'px-3.5 py-2.5 rounded-xl bg-violet-500/10 border border-violet-500/30 text-xs font-semibold text-zinc-200';
      hint.textContent = isApprover
        ? 'Status saat simpan: Langsung Tercatat (Auto-ACC)'
        : 'Status saat simpan: Terkirim sebagai Pengajuan (Menunggu ACC Founder/Developer)';
    }
    modal.classList.remove('hidden');
    syncAdminModalLock();
  }

  function closeFinanceModal() {
    document.getElementById('finance-tx-modal')?.classList.add('hidden');
    syncAdminModalLock();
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
        : 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-violet-500/15 border border-violet-500/30 text-zinc-200';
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
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger shrink-0 w-12 h-12 rounded-lg overflow-hidden border border-white/15 bg-black/40 cursor-pointer"><img src="${escapeHtml(tx.proof_image)}" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" alt="Bukti" class="w-full h-full object-cover" /></button>`
              : `<div class="shrink-0 w-12 h-12 rounded-lg border border-white/10 bg-white/[0.02] flex items-center justify-center text-[10px] text-gray-500">No Foto</div>`;
            return `
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0e0e15] border border-violet-500/25">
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

    // Tabel Riwayat Buku Kas (Desktop Table + Mobile Stacked Cards)
    const tbody = document.getElementById('finance-tx-tbody');
    const mobileListEl = document.getElementById('finance-tx-mobile-list');
    const txCountEl = document.getElementById('finance-tx-count');
    const txs = Array.isArray(data.transactions) ? data.transactions : [];
    if (txCountEl) txCountEl.textContent = `${txs.length} Transaksi`;
    if (tbody) {
      if (txs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-10 text-center text-xs text-zinc-500">Belum ada transaksi kas pada periode ini. Klik "+ Catat Transaksi" untuk memulai.</td></tr>`;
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
                : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-zinc-200">Pending</span>';
            const proofBtn = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-sky-300 cursor-pointer" title="Lihat Bukti">Bukti</button>`
              : '<span class="text-[11px] text-zinc-600">—</span>';
            const delBtn = isApprover
              ? `<button type="button" data-fin-delete="${escapeHtml(tx.id)}" class="fin-delete-btn px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold text-rose-300 cursor-pointer" title="Hapus Transaksi">Hapus</button>`
              : '';
            return `
              <tr class="hover:bg-white/[0.02] transition-colors">
                <td class="py-3 pr-3 text-xs text-zinc-400 whitespace-nowrap">${escapeHtml(dateStr)}</td>
                <td class="py-3 px-3 min-w-[200px]">
                  <div class="font-semibold text-white">${escapeHtml(tx.title)}</div>
                  <div class="text-[11px] text-zinc-400">${escapeHtml(tx.category)}${tx.description ? ` • ${escapeHtml(tx.description)}` : ''}</div>
                </td>
                <td class="py-3 px-3 text-xs text-zinc-300">
                  <div>${escapeHtml(tx.submitted_by_name || '-')}</div>
                  ${tx.approved_by_name ? `<div class="text-[10px] text-emerald-400/80">ACC: ${escapeHtml(tx.approved_by_name)}</div>` : ''}
                </td>
                <td class="py-3 px-3 whitespace-nowrap">${statusBadge}</td>
                <td class="py-3 px-3 text-right font-bold whitespace-nowrap tabular-nums ${amtClass}">${prefix}${formatRupiah(tx.amount)}</td>
                <td class="py-3 pl-3 text-right whitespace-nowrap">
                  <div class="inline-flex items-center gap-1.5">${proofBtn}${delBtn}</div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }
    if (mobileListEl) {
      if (txs.length === 0) {
        mobileListEl.innerHTML = '<div class="p-6 rounded-xl bg-zinc-900/70 border border-white/10 text-center text-xs text-zinc-500">Belum ada transaksi kas pada periode ini.</div>';
      } else {
        mobileListEl.innerHTML = txs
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
                : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-zinc-200">Pending</span>';
            const proofBtn = tx.proof_image
              ? `<button type="button" data-fin-proof="${escapeHtml(tx.proof_image)}" data-fin-caption="${escapeHtml(tx.title)}" class="fin-proof-trigger px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-sky-300 cursor-pointer">Lihat Bukti</button>`
              : '';
            const delBtn = isApprover
              ? `<button type="button" data-fin-delete="${escapeHtml(tx.id)}" class="fin-delete-btn px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/25 text-[11px] font-semibold text-rose-300 cursor-pointer ml-auto">Hapus</button>`
              : '';
            return `
              <div class="p-4 rounded-xl bg-zinc-900/70 border border-white/10 space-y-2.5">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="font-semibold text-sm text-white">${escapeHtml(tx.title)}</div>
                    <div class="text-[11px] text-zinc-400 mt-0.5">${escapeHtml(tx.category)} • ${escapeHtml(dateStr)}</div>
                  </div>
                  <div class="text-right shrink-0">
                    <div class="font-bold text-sm tabular-nums ${amtClass}">${prefix}${formatRupiah(tx.amount)}</div>
                    <div class="mt-0.5">${statusBadge}</div>
                  </div>
                </div>
                ${tx.description ? `<p class="text-xs text-zinc-400">${escapeHtml(tx.description)}</p>` : ''}
                <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px] text-zinc-400">
                  <span>Pelapor: <strong class="text-zinc-200">${escapeHtml(tx.submitted_by_name || '-')}</strong></span>
                  <div class="flex items-center gap-1.5">${proofBtn}${delBtn}</div>
                </div>
              </div>`;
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
                <div class="h-full rounded-full bg-gradient-to-r from-rose-500 to-violet-500" style="width:${Math.max(4, Math.min(100, Number(item.percent) || 0))}%"></div>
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
  document.getElementById('finance-tx-modal')?.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'finance-tx-modal') closeFinanceModal();
  });
  document.getElementById('export-finance-csv-btn')?.addEventListener('click', exportFinanceCsv);
  window.openLightboxMedia = function openAdminMediaLightbox(url, caption = 'Lampiran Foto') {
    openFinanceProofLightbox(url, caption || 'Lampiran Foto');
  };

  document.getElementById('close-finance-lightbox-btn')?.addEventListener('click', () => {
    document.getElementById('finance-proof-lightbox')?.classList.add('hidden');
    syncAdminModalLock();
  });
  document.getElementById('finance-proof-lightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'finance-proof-lightbox') {
      e.target.classList.add('hidden');
      syncAdminModalLock();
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

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    toggleAdminMobileSidebar(false);
    const permModal = document.getElementById('perm-confirm-modal');
    if (permModal && !permModal.classList.contains('hidden')) {
      resolveRevokeConfirmModal(false);
      return;
    }
    const lightbox = document.getElementById('finance-proof-lightbox');
    if (lightbox && !lightbox.classList.contains('hidden')) {
      lightbox.classList.add('hidden');
      syncAdminModalLock();
      return;
    }
    const vehicleModal = document.getElementById('vehicle-edit-modal');
    if (vehicleModal && !vehicleModal.classList.contains('hidden')) {
      closeVehicleEditModal();
      return;
    }
    const txModal = document.getElementById('finance-tx-modal');
    if (txModal && !txModal.classList.contains('hidden')) {
      closeFinanceModal();
    }
  });

  // =========================================================================
  // TAB: CATATAN PEMBARUAN KOTA (SERVER CHANGELOG)
  // =========================================================================
  function bindMediaLivePreview({ inputId, wrapId, imgId, uploaderId, label, hint, pasteTarget }) {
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
          imgEl.src = '/assets/vehicle-placeholder.svg';
          wrapEl.classList.add('hidden');
        }
      }
      if (upEl?._lhUploader) {
        upEl._lhUploader.setValue(val);
      }
    };

    if (upEl && !upEl._lhUploader && window.LHShared?.mountImageUploader) {
      window.LHShared.mountImageUploader(upEl, {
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

  const popupMediaControl = bindMediaLivePreview({
    inputId: 'popup-ann-banner-url',
    wrapId: 'popup-ann-banner-preview-wrap',
    imgId: 'popup-ann-banner-preview',
    uploaderId: 'popup-ann-banner-uploader',
    label: 'Upload Banner Pengumuman (Auto-Kompres)',
    hint: 'Opsional: Drag & drop atau pilih banner gambar untuk modal Pengumuman Penting',
  });

  const changelogMediaControl = bindMediaLivePreview({
    inputId: 'cl-image-url',
    wrapId: 'cl-image-preview-wrap',
    imgId: 'cl-image-preview',
    uploaderId: 'cl-image-uploader',
    pasteTarget: '#changelog-form',
    label: 'Upload Foto Update (Auto-Kompres)',
    hint: 'Opsional: Drag & drop atau Ctrl+V screenshot pembaruan',
  });

  const adminEventMediaControl = bindMediaLivePreview({
    inputId: 'admin-event-image',
    wrapId: 'admin-event-image-preview-wrap',
    imgId: 'admin-event-image-preview',
    uploaderId: 'admin-event-image-uploader',
    pasteTarget: '#admin-event-form',
    label: 'Upload Poster Event (Auto-Kompres)',
    hint: 'Opsional: Drag & drop atau Ctrl+V poster event kota',
  });

  function resetChangelogForm() {
    const editId = document.getElementById('cl-edit-id');
    const heading = document.getElementById('cl-form-heading');
    const cancelBtn = document.getElementById('cl-cancel-edit-btn');
    const submitBtn = document.getElementById('cl-submit-btn');
    const form = document.getElementById('changelog-form');
    if (form) form.reset();
    if (editId) editId.value = '';
    if (heading) heading.textContent = 'Tambah Catatan Pembaruan';
    if (cancelBtn) cancelBtn.classList.add('hidden');
    if (submitBtn) submitBtn.textContent = 'Publikasikan ke Website';
    changelogMediaControl?.sync();
  }

  function broadcastSiteSync() {
    try { localStorage.setItem('lh_cms_last_published', String(Date.now())); } catch {}
    if (cmsSyncChannel) {
      cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
    }
  }

  async function loadServerUpdates() {
    try {
      const { res, data } = await safeApiFetch(`/api/server-updates?limit=100&t=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) return;
      if (data?.success && Array.isArray(data.items)) {
        adminChangelogs = data.items;
        const navBadge = document.getElementById('nav-count-changelogs');
        if (navBadge) navBadge.textContent = String(adminChangelogs.length);
        renderChangelogsAdmin();
      }
    } catch {}
  }

  function renderChangelogsAdmin() {
    const listEl = document.getElementById('admin-changelogs-list');
    const countEl = document.getElementById('admin-cl-count');
    if (!listEl) return;

    const filtered = adminChangelogFilter === 'Semua'
      ? adminChangelogs
      : adminChangelogs.filter((c) => c.category === adminChangelogFilter);

    if (countEl) {
      countEl.textContent = `${filtered.length} / ${adminChangelogs.length} catatan pembaruan`;
    }

    if (filtered.length === 0) {
      listEl.innerHTML = '<div class="p-8 rounded-xl bg-black/35 border border-white/10 text-center text-xs sm:text-sm text-gray-400">Belum ada catatan pembaruan di kategori ini.</div>';
      return;
    }

    const catBadgeMap = {
      'Server & Gameplay': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      'Website & Portal': 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
      'Perbaikan Bug': 'bg-violet-500/15 text-violet-300 border-violet-500/30',
      'Event Kota': 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    };

    const desktopRowsHtml = filtered
      .map((item) => {
        const badgeCls = catBadgeMap[item.category] || catBadgeMap['Server & Gameplay'];
        const pts = Array.isArray(item.highlights) ? item.highlights : [];
        const thumbUrl = safeMediaUrl(item.image_url, '');
        return `
          <tr class="border-b border-white/[0.06] hover:bg-white/[0.02] transition-colors">
            <td class="py-3 px-2.5 align-top whitespace-nowrap">
              <div class="font-mono text-xs font-bold text-white">${escapeHtml(item.version)}</div>
              <div class="text-[10px] font-mono text-zinc-500 mt-0.5 tabular-nums">${escapeHtml(formatDateShortId(item.created_at))}</div>
              ${thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" onerror="this.onerror=null;this.style.display='none';" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" class="mt-2 w-16 h-11 rounded-lg object-cover border border-white/10 bg-[#09090d]" />` : ''}
            </td>
            <td class="py-3 px-2.5 align-top min-w-0 break-words">
              <div class="flex flex-wrap items-center gap-1.5 mb-1">
                <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${badgeCls}">${escapeHtml(item.category)}</span>
                ${item.is_pinned ? '<span class="px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-400/35 text-[10px] font-bold uppercase text-zinc-200">Pinned</span>' : ''}
              </div>
              <div class="font-bold text-sm text-white break-words">${escapeHtml(item.title)}</div>
              ${pts.length ? `<ul class="mt-1 space-y-0.5 text-xs text-zinc-400">${pts.slice(0, 3).map((p) => `<li class="flex items-start gap-1.5"><span class="text-indigo-400 shrink-0">•</span><span class="min-w-0 break-words">${escapeHtml(p)}</span></li>`).join('')}${pts.length > 3 ? `<li class="text-[10px] text-zinc-500">+${pts.length - 3} poin lainnya</li>` : ''}</ul>` : ''}
            </td>
            <td class="py-3 px-2 align-top w-[136px] text-right">
              <div class="flex flex-wrap justify-end gap-1.5">
                <button type="button" data-cl-discord="${item.id}" class="cl-discord-btn px-2 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/30 border border-indigo-400/35 text-[11px] font-semibold text-indigo-200 cursor-pointer" title="Kirim ulang embed ke channel Discord">
                  Discord
                </button>
                <button type="button" data-cl-pin="${item.id}" class="cl-pin-btn px-2 py-1 rounded-lg ${item.is_pinned ? 'bg-violet-500/20 border-violet-400/40 text-zinc-200' : 'bg-white/5 border-white/15 text-zinc-300 hover:text-white'} border text-[11px] font-semibold cursor-pointer">
                  ${item.is_pinned ? 'Lepas' : 'Pin'}
                </button>
                <button type="button" data-cl-edit="${item.id}" class="cl-edit-btn px-2 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/35 text-[11px] font-semibold text-indigo-200 cursor-pointer">
                  Edit
                </button>
                <button type="button" data-cl-del="${item.id}" class="cl-del-btn px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/30 text-[11px] font-semibold text-rose-300 cursor-pointer">
                  Hapus
                </button>
              </div>
            </td>
          </tr>`;
      })
      .join('');

    const mobileCardsHtml = filtered
      .map((item) => {
        const badgeCls = catBadgeMap[item.category] || catBadgeMap['Server & Gameplay'];
        const pts = Array.isArray(item.highlights) ? item.highlights : [];
        const thumbUrl = safeMediaUrl(item.image_url, '');
        return `
          <div class="rounded-xl p-4 bg-zinc-900/70 border ${item.is_pinned ? 'border-violet-500/40' : 'border-white/10'} space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-2 py-0.5 rounded-md bg-white/10 border border-white/10 font-mono text-[11px] font-bold text-white">${escapeHtml(item.version)}</span>
                <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${badgeCls}">${escapeHtml(item.category)}</span>
                ${item.is_pinned ? '<span class="px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-400/35 text-[10px] font-bold uppercase text-zinc-200">Pinned</span>' : ''}
              </div>
              <span class="text-[11px] font-mono text-zinc-400 tabular-nums">${escapeHtml(formatDateShortId(item.created_at))}</span>
            </div>
            ${thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" onerror="this.onerror=null;this.style.display='none';" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" class="w-full aspect-video max-h-40 rounded-lg object-cover border border-white/10 bg-[#09090d]" />` : ''}
            <div class="text-sm font-bold text-white">${escapeHtml(item.title)}</div>
            ${pts.length ? `<ul class="space-y-1 text-xs text-zinc-300">${pts.map((p) => `<li class="flex items-start gap-2"><span class="text-indigo-400">•</span><span>${escapeHtml(p)}</span></li>`).join('')}</ul>` : ''}
            <div class="pt-2 border-t border-white/10 flex flex-wrap items-center gap-2">
              <button type="button" data-cl-discord="${item.id}" class="cl-discord-btn px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/30 border border-indigo-400/35 text-xs font-semibold text-indigo-200 cursor-pointer">
                Kirim ke Discord
              </button>
              <button type="button" data-cl-pin="${item.id}" class="cl-pin-btn px-3 py-1.5 rounded-lg ${item.is_pinned ? 'bg-violet-500/20 border-violet-400/40 text-zinc-200' : 'bg-white/5 border-white/15 text-zinc-300 hover:text-white'} border text-xs font-semibold cursor-pointer">
                ${item.is_pinned ? 'Lepas Pin' : 'Pin Teratas'}
              </button>
              <button type="button" data-cl-edit="${item.id}" class="cl-edit-btn px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/35 text-xs font-semibold text-indigo-200 cursor-pointer">
                Edit
              </button>
              <button type="button" data-cl-del="${item.id}" class="cl-del-btn px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/30 text-xs font-semibold text-rose-300 cursor-pointer ml-auto">
                Hapus
              </button>
            </div>
          </div>`;
      })
      .join('');

    listEl.innerHTML = `
      <div class="hidden md:block overflow-x-auto rounded-xl border border-white/10 bg-zinc-900/60">
        <table class="w-full text-left border-collapse text-sm">
          <thead>
            <tr class="border-b border-white/10 bg-white/[0.03] text-[11px] uppercase tracking-wider text-zinc-400">
              <th class="py-3 px-3 font-semibold w-32">Versi</th>
              <th class="py-3 px-3 font-semibold">Judul &amp; Poin Pembaruan</th>
              <th class="py-3 px-3 font-semibold text-right w-48">Aksi</th>
            </tr>
          </thead>
          <tbody>${desktopRowsHtml}</tbody>
        </table>
      </div>
      <div class="md:hidden space-y-2.5">${mobileCardsHtml}</div>`;

    listEl.querySelectorAll('.cl-discord-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-cl-discord'));
        if (!id) return;
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Mengirim...';
        try {
          const { res, data: result } = await safeApiFetch('/api/server-updates', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'resend_discord', id }),
          });
          if (!res.ok || !result?.success) throw new Error(result?.message || result?.error || 'Gagal mengirim pengumuman ke Discord.');
          showToast(result.message || 'Terkirim ke Discord!');
          loadAuditLogs().catch(() => {});
        } catch (err) {
          showToast(err?.message || 'Gagal mengirim pengumuman ke Discord.', 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = origText;
        }
      });
    });

    listEl.querySelectorAll('.cl-pin-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-cl-pin'));
        const item = adminChangelogs.find((c) => Number(c.id) === id);
        if (!item) return;
        btn.disabled = true;
        try {
          const { res, data: result } = await safeApiFetch('/api/server-updates', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, is_pinned: !item.is_pinned }),
          });
          if (!res.ok || !result?.success) throw new Error(result?.message || result?.error || 'Gagal memperbarui status pin.');
          adminChangelogs = Array.isArray(result.items) ? result.items : adminChangelogs;
          renderChangelogsAdmin();
          broadcastSiteSync();
          showToast(item.is_pinned ? 'Pin dilepas.' : 'Catatan disematkan di paling atas!');
        } catch (err) {
          showToast(err?.message || 'Gagal mengubah pin.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    listEl.querySelectorAll('.cl-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-cl-edit'));
        const item = adminChangelogs.find((c) => Number(c.id) === id);
        if (!item) return;
        if (document.getElementById('cl-edit-id')) document.getElementById('cl-edit-id').value = String(item.id);
        if (document.getElementById('cl-version')) document.getElementById('cl-version').value = item.version || '';
        if (document.getElementById('cl-category')) document.getElementById('cl-category').value = item.category || 'Server & Gameplay';
        if (document.getElementById('cl-title')) document.getElementById('cl-title').value = item.title || '';
        if (document.getElementById('cl-highlights')) document.getElementById('cl-highlights').value = (item.highlights || []).join('\n');
        if (document.getElementById('cl-image-url')) document.getElementById('cl-image-url').value = item.image_url || '';
        changelogMediaControl?.sync();
        if (document.getElementById('cl-pinned')) document.getElementById('cl-pinned').checked = Boolean(item.is_pinned);
        if (document.getElementById('cl-form-heading')) document.getElementById('cl-form-heading').textContent = `Edit Pembaruan #${item.id}`;
        if (document.getElementById('cl-cancel-edit-btn')) document.getElementById('cl-cancel-edit-btn').classList.remove('hidden');
        if (document.getElementById('cl-submit-btn')) document.getElementById('cl-submit-btn').textContent = 'Simpan Perubahan';
        document.getElementById('changelog-form')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });

    listEl.querySelectorAll('.cl-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-cl-del'));
        const item = adminChangelogs.find((c) => Number(c.id) === id);
        if (!item) return;
        if (!confirm(`Hapus catatan pembaruan "${item.version} — ${item.title}"?`)) return;
        btn.disabled = true;
        try {
          const { res, data: result } = await safeApiFetch(`/api/server-updates?id=${id}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          if (!res.ok || !result?.success) throw new Error(result?.message || result?.error || 'Gagal menghapus catatan.');
          adminChangelogs = Array.isArray(result.items) ? result.items : adminChangelogs.filter((c) => Number(c.id) !== id);
          const navBadge = document.getElementById('nav-count-changelogs');
          if (navBadge) navBadge.textContent = String(adminChangelogs.length);
          if (Number(document.getElementById('cl-edit-id')?.value) === id) resetChangelogForm();
          renderChangelogsAdmin();
          broadcastSiteSync();
          showToast('Catatan pembaruan dihapus.');
        } catch (err) {
          showToast(err?.message || 'Gagal menghapus catatan.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  document.getElementById('cl-reset-form-btn')?.addEventListener('click', resetChangelogForm);
  document.getElementById('cl-cancel-edit-btn')?.addEventListener('click', resetChangelogForm);
  document.getElementById('admin-cl-category-filter')?.addEventListener('change', (e) => {
    adminChangelogFilter = e.target.value || 'Semua';
    renderChangelogsAdmin();
  });

  document.getElementById('changelog-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = Number(document.getElementById('cl-edit-id')?.value || 0);
    const submitBtn = document.getElementById('cl-submit-btn');
    const version = document.getElementById('cl-version')?.value?.trim() || '';
    const category = document.getElementById('cl-category')?.value || 'Server & Gameplay';
    const title = document.getElementById('cl-title')?.value?.trim() || '';
    const highlightsRaw = document.getElementById('cl-highlights')?.value || '';
    const highlights = highlightsRaw
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim())
      .filter(Boolean);
    const image_url = document.getElementById('cl-image-url')?.value?.trim() || '';
    const is_pinned = Boolean(document.getElementById('cl-pinned')?.checked);
    const postToDiscord = Boolean(document.getElementById('cl-post-discord')?.checked);

    if (!version || !title || highlights.length === 0) {
      showToast('Versi, judul, dan minimal 1 poin perubahan wajib diisi.', 'error');
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = editId ? 'Menyimpan...' : 'Mempublikasikan...';
    }
    try {
      const { res, data: result } = await safeApiFetch('/api/server-updates', {
        method: editId > 0 ? 'PUT' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editId > 0 ? { id: editId } : { postToDiscord }),
          version,
          title,
          category,
          highlights,
          image_url,
          imageUrl: image_url,
          is_pinned,
        }),
      });
      if (!res.ok || !result?.success) throw new Error(result?.message || result?.error || 'Gagal menyimpan catatan pembaruan.');
      if (Array.isArray(result.items)) adminChangelogs = result.items;
      const navBadge = document.getElementById('nav-count-changelogs');
      if (navBadge) navBadge.textContent = String(adminChangelogs.length);
      resetChangelogForm();
      renderChangelogsAdmin();
      broadcastSiteSync();
      loadAuditLogs().catch(() => {});
      if (result.discordStatus && !result.discordStatus.sent && !result.discordStatus.skipped) {
        showToast(result.message || 'Catatan tersimpan di website, namun pengiriman Discord gagal.', 'error');
      } else {
        showToast(result.message || 'Catatan pembaruan dipublikasikan ke website!');
      }
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan catatan pembaruan.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = editId > 0 ? 'Simpan Perubahan' : 'Publikasikan ke Website';
      }
    }
  });

  // =========================================================================
  // FLASH SALE & DISKON KATALOG (SINGLE, KATEGORI, ALL) + PUSAT LAPORAN BUG
  // =========================================================================
  document.getElementById('bulk-promo-category')?.addEventListener('change', () => syncPromoControlBox());
  document.getElementById('bulk-promo-type')?.addEventListener('change', (e) => {
    const valInputEl = document.getElementById('bulk-promo-percent');
    if (valInputEl) {
      const isFixed = e.target.value === 'fixed';
      const cur = Number(valInputEl.value) || 0;
      if (isFixed && cur <= 90) valInputEl.value = '25000';
      else if (!isFixed && cur > 90) valInputEl.value = '25';
    }
    syncPromoControlBox();
  });
  document.getElementById('bulk-promo-vehicle-select')?.addEventListener('change', () => syncPromoControlBox());
  document.getElementById('bulk-promo-percent')?.addEventListener('input', () => syncPromoControlBox());
  document.getElementById('bulk-promo-vehicle-search')?.addEventListener('input', (e) => {
    bulkPromoVehicleFilter = e.target.value || '';
    syncPromoControlBox();
  });

  document.getElementById('bulk-promo-apply-btn')?.addEventListener('click', () => {
    const targetVal = document.getElementById('bulk-promo-category')?.value || 'ALL';
    const discType = document.getElementById('bulk-promo-type')?.value === 'fixed' ? 'fixed' : 'percent';
    const rawVal = Math.round(Number(document.getElementById('bulk-promo-percent')?.value) || (discType === 'fixed' ? 25000 : 25));
    const hours = Math.max(0, Math.min(720, Number(document.getElementById('bulk-promo-hours')?.value) || 0));
    const isFlash = Boolean(document.getElementById('bulk-promo-is-flash')?.checked);
    const promoPayload = {
      type: discType,
      ...(discType === 'fixed' ? { amount: rawVal } : { pct: rawVal }),
      hours,
      isFlash,
    };
    const labelText = discType === 'fixed'
      ? `Hemat ${formatRupiah(Math.max(1000, rawVal))}`
      : `Diskon ${Math.min(90, Math.max(1, rawVal))}%`;

    if (targetVal === 'SINGLE') {
      const rawIdx = document.getElementById('bulk-promo-vehicle-select')?.value;
      const veh = rawIdx !== '' && rawIdx !== undefined ? (cmsData.vehicles || [])[Number(rawIdx)] : null;
      if (!veh) {
        showToast('Pilih kendaraan target terlebih dahulu sebelum menerapkan promo satuan.', 'error');
        return;
      }
      applyPromoToVehicleItem(veh, promoPayload);
      renderVehiclesEditor();
      setDirty(true);
      showToast(`${isFlash ? '⚡ Flash Sale ' : ''}${labelText} diterapkan ke ${veh.name} (${formatRupiah(veh.discount_price)})! Klik Simpan & Publish untuk live.`);
      return;
    }

    let count = 0;
    (cmsData.vehicles || []).forEach((v) => {
      if (targetVal !== 'ALL' && v.category !== targetVal) return;
      applyPromoToVehicleItem(v, promoPayload);
      count += 1;
    });

    renderVehiclesEditor();
    setDirty(true);
    showToast(`${isFlash ? '⚡ Flash Sale ' : ''}${labelText} diterapkan ke ${count} kendaraan${targetVal !== 'ALL' ? ` (${targetVal})` : ''}! Klik Simpan & Publish untuk live.`);
  });

  document.getElementById('bulk-promo-clear-btn')?.addEventListener('click', () => {
    const targetVal = document.getElementById('bulk-promo-category')?.value || 'ALL';
    if (targetVal === 'SINGLE') {
      const rawIdx = document.getElementById('bulk-promo-vehicle-select')?.value;
      const veh = rawIdx !== '' && rawIdx !== undefined ? (cmsData.vehicles || [])[Number(rawIdx)] : null;
      if (!veh) {
        showToast('Pilih kendaraan target terlebih dahulu.', 'error');
        return;
      }
      clearPromoFromVehicleItem(veh);
      renderVehiclesEditor();
      setDirty(true);
      showToast(`Promo pada ${veh.name} direset ke harga normal. Klik Simpan & Publish untuk menyimpan.`);
      return;
    }

    let resetCount = 0;
    (cmsData.vehicles || []).forEach((v) => {
      if (targetVal !== 'ALL' && v.category !== targetVal) return;
      clearPromoFromVehicleItem(v);
      resetCount += 1;
    });
    renderVehiclesEditor();
    setDirty(true);
    showToast(
      targetVal === 'ALL'
        ? 'Semua diskon & flash sale katalog direset. Klik Simpan & Publish untuk menyimpan.'
        : `Promo pada ${resetCount} kendaraan kategori ${targetVal} direset. Klik Simpan & Publish untuk menyimpan.`
    );
  });

  let adminBugReports = [];
  let activeBugReportId = null;

  function getAdminBugStatusMeta(status) {
    switch (String(status || 'OPEN').toUpperCase()) {
      case 'IN_PROGRESS':
        return { label: 'Sedang Dicek', cls: 'bg-sky-500/15 text-sky-300 border-sky-400/35' };
      case 'ESCALATED_TO_DEV':
        return { label: 'Eskalasi ke Dev', cls: 'bg-purple-500/15 text-purple-300 border-purple-400/35' };
      case 'RESOLVED':
        return { label: 'Selesai / Fixed', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35' };
      case 'REJECTED':
        return { label: 'Ditolak', cls: 'bg-rose-500/15 text-rose-300 border-rose-400/35' };
      default:
        return { label: 'OPEN', cls: 'bg-violet-500/15 text-violet-300 border-violet-400/35' };
    }
  }

  const isHistoryStatus = (s) => /resolved|selesai|fixed|closed|ditolak|rejected/i.test(String(s || ''));
  let adminTicketScope = 'active';
  const isAdminHistoryTicket = (r) => isHistoryStatus(r?.status);

  function syncAdminTicketScopeUI() {
    const activeCount = adminBugReports.filter((r) => !isAdminHistoryTicket(r)).length;
    const historyCount = adminBugReports.filter((r) => isAdminHistoryTicket(r)).length;
    const openBadge = document.getElementById('nav-bug-open-count');
    if (openBadge) openBadge.textContent = String(activeCount);
    const activePill = document.getElementById('admin-ticket-count-active');
    if (activePill) activePill.textContent = String(activeCount);
    const historyPill = document.getElementById('admin-ticket-count-history');
    if (historyPill) historyPill.textContent = String(historyCount);

    document.querySelectorAll('.admin-ticket-scope-btn').forEach((btn) => {
      const isSelected = btn.getAttribute('data-admin-ticket-scope') === adminTicketScope;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.classList.toggle('bg-white/10', isSelected);
      btn.classList.toggle('text-white', isSelected);
      btn.classList.toggle('text-zinc-400', !isSelected);
    });

    const stSelect = document.getElementById('admin-bug-status-filter');
    if (stSelect) {
      const prev = stSelect.value;
      stSelect.innerHTML =
        adminTicketScope === 'history'
          ? '<option value="ALL">Semua Riwayat</option><option value="RESOLVED">Selesai / Fixed</option><option value="REJECTED">Ditolak</option>'
          : '<option value="ALL">Semua Aktif</option><option value="OPEN">OPEN (Baru)</option><option value="IN_PROGRESS">Sedang Dicek</option><option value="ESCALATED_TO_DEV">Eskalasi ke Dev</option>';
      stSelect.value = Array.from(stSelect.options).some((o) => o.value === prev) ? prev : 'ALL';
    }
  }

  async function loadBugReports() {
    try {
      const res = await fetch(`/api/bug-reports?scope=all&t=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data?.success) return;
      adminBugReports = Array.isArray(data.reports) ? data.reports : [];
      const sum = data.summary || {};
      if (document.getElementById('bug-stat-open')) document.getElementById('bug-stat-open').textContent = String(sum.open || 0);
      if (document.getElementById('bug-stat-progress')) document.getElementById('bug-stat-progress').textContent = String(sum.inProgress || 0);
      if (document.getElementById('bug-stat-escalated')) document.getElementById('bug-stat-escalated').textContent = String(sum.escalated || 0);
      if (document.getElementById('bug-stat-resolved')) document.getElementById('bug-stat-resolved').textContent = String(sum.resolved || 0);
      syncAdminTicketScopeUI();
      renderAdminBugList();
      const scoped = adminBugReports.filter((r) => (adminTicketScope === 'history' ? isAdminHistoryTicket(r) : !isAdminHistoryTicket(r)));
      if (activeBugReportId && scoped.some((r) => Number(r.id) === Number(activeBugReportId))) {
        selectAdminBugReport(activeBugReportId);
      } else if (scoped.length > 0) {
        selectAdminBugReport(scoped[0].id);
      } else {
        activeBugReportId = null;
        document.getElementById('admin-bug-detail-content')?.classList.add('hidden');
        document.getElementById('admin-bug-detail-empty')?.classList.remove('hidden');
      }
    } catch {}
  }

  function renderAdminBugList() {
    const listEl = document.getElementById('admin-bug-reports-list');
    if (!listEl) return;
    const searchQ = (document.getElementById('admin-bug-search')?.value || '').trim().toLowerCase();
    const statusF = document.getElementById('admin-bug-status-filter')?.value || 'ALL';
    const catF = document.getElementById('admin-bug-category-filter')?.value || 'ALL';

    const filtered = adminBugReports.filter((r) => {
      const inHistory = isAdminHistoryTicket(r);
      if (adminTicketScope === 'active' && inHistory) return false;
      if (adminTicketScope === 'history' && !inHistory) return false;
      if (statusF !== 'ALL' && r.status !== statusF) return false;
      if (catF !== 'ALL' && r.category !== catF) return false;
      if (searchQ) {
        const hay = `${r.ticket_code} ${r.title} ${r.user_discord_name} ${r.character_name} ${r.ucp_name}`.toLowerCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      const emptyMsg =
        adminTicketScope === 'history'
          ? 'Belum ada tiket selesai atau ditolak di tab History.'
          : 'Tidak ada tiket aktif di antrean saat ini.';
      listEl.innerHTML = `<div class="cms-card rounded-2xl p-6 text-center text-xs text-gray-400">${emptyMsg}</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((r) => {
      const st = getAdminBugStatusMeta(r.status);
      const selected = Number(activeBugReportId) === Number(r.id);
      const handlerChip = r.handled_by_name
        ? `<div class="text-[10px] font-semibold ${r.handled_by_is_founder ? 'text-violet-300' : 'text-emerald-300'} truncate">${r.handled_by_is_founder ? '👑 ' : ''}Ditangani: ${escapeHtml(r.handled_by_name)}</div>`
        : '<div class="text-[10px] text-zinc-500">Belum diambil</div>';
      return `
        <button type="button" data-bug-id="${r.id}" class="admin-bug-item w-full text-left cms-card rounded-2xl p-3.5 space-y-1.5 transition-colors cursor-pointer ${selected ? 'border-indigo-400/70 bg-indigo-500/10' : 'hover:border-white/25'}">
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <span class="font-mono text-[11px] font-bold text-indigo-300">${escapeHtml(r.ticket_code)}</span>
            <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${st.cls}">${escapeHtml(st.label)}</span>
          </div>
          <div class="text-xs sm:text-sm font-bold text-white line-clamp-1">${escapeHtml(r.title)}</div>
          <div class="flex items-center justify-between gap-2 text-[11px] text-gray-400">
            <span class="truncate">@${escapeHtml(r.user_discord_name || '-')} • ${escapeHtml(r.category)}</span>
            <span class="shrink-0 font-mono">${r.reply_count || 0} balasan</span>
          </div>
          ${handlerChip}
        </button>`;
    }).join('');

    listEl.querySelectorAll('.admin-bug-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectAdminBugReport(Number(btn.getAttribute('data-bug-id')));
      });
    });
  }

  function selectAdminBugReport(reportId) {
    const r = adminBugReports.find((x) => Number(x.id) === Number(reportId));
    if (!r) return;
    activeBugReportId = r.id;
    renderAdminBugList();

    document.getElementById('admin-bug-detail-empty')?.classList.add('hidden');
    document.getElementById('admin-bug-detail-content')?.classList.remove('hidden');

    if (document.getElementById('detail-bug-code')) document.getElementById('detail-bug-code').textContent = r.ticket_code;
    if (document.getElementById('detail-bug-priority')) document.getElementById('detail-bug-priority').textContent = r.priority;
    if (document.getElementById('detail-bug-category')) document.getElementById('detail-bug-category').textContent = r.category;
    if (document.getElementById('detail-bug-title')) document.getElementById('detail-bug-title').textContent = r.title;
    if (document.getElementById('detail-bug-reporter')) {
      document.getElementById('detail-bug-reporter').textContent =
        `Pelapor: @${r.user_discord_name || '-'} | UCP: ${r.ucp_name || '-'} | IC: ${r.character_name || '-'}`;
    }
    const handlerWrap = document.getElementById('detail-bug-handler-wrap');
    if (handlerWrap) {
      const badge = window.LHShared?.renderHandlerBadgeHtml ? window.LHShared.renderHandlerBadgeHtml(r) : escapeHtml(r.handled_by_name || 'Menunggu');
      handlerWrap.innerHTML = `<span class="text-[11px] font-semibold text-gray-400">Ditangani oleh:</span> ${badge}`;
    }
    const claimBtn = document.getElementById('detail-bug-claim-btn');
    if (claimBtn) {
      const curSess = getSession();
      const claimedByMe = Boolean(r.handled_by_discord_id && curSess?.discordId && String(r.handled_by_discord_id) === String(curSess.discordId));
      claimBtn.disabled = claimedByMe;
      if (claimedByMe) {
        claimBtn.textContent = '✓ Anda Sedang Menangani';
        claimBtn.className = 'px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-xs font-bold opacity-85 cursor-default';
      } else if (r.handled_by_name) {
        claimBtn.textContent = 'Ambil Alih Kasus Ini';
        claimBtn.className = 'px-3.5 py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/45 text-zinc-200 text-xs font-bold cursor-pointer';
      } else {
        claimBtn.textContent = 'Ambil / Tangani Kasus Ini';
        claimBtn.className = 'px-3.5 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/50 text-zinc-200 text-xs font-bold cursor-pointer';
      }
    }
    if (document.getElementById('detail-bug-status-select')) {
      document.getElementById('detail-bug-status-select').value = r.status || 'OPEN';
    }
    const reopenBtn = document.getElementById('detail-bug-reopen-btn');
    if (reopenBtn) {
      reopenBtn.classList.toggle('hidden', !isAdminHistoryTicket(r));
    }
    if (document.getElementById('detail-bug-desc')) document.getElementById('detail-bug-desc').textContent = r.description;

    const evWrap = document.getElementById('detail-bug-evidence-wrap');
    const evImgBtn = document.getElementById('detail-bug-evidence-img-btn');
    const evThumb = document.getElementById('detail-bug-evidence-thumb');
    const evLink = document.getElementById('detail-bug-evidence-link');
    if (r.evidence_url && evWrap && evLink) {
      evLink.href = safeLinkUrl(r.evidence_url, '#');
      evWrap.classList.remove('hidden');
      const isImg = window.LHShared?.isImageUrl ? window.LHShared.isImageUrl(r.evidence_url) : false;
      const thumbSrc = resolveAdminLightboxUrl(r.evidence_url);
      if (isImg && evImgBtn && evThumb && thumbSrc) {
        evThumb.onerror = () => {
          evThumb.onerror = null;
          evImgBtn.classList.add('hidden');
        };
        evThumb.src = thumbSrc;
        evImgBtn.classList.remove('hidden');
        evImgBtn.onclick = () => window.openLightboxMedia(r.evidence_url, `Bukti ${r.ticket_code}`);
      } else if (evImgBtn) {
        evImgBtn.classList.add('hidden');
      }
    } else if (evWrap) {
      evWrap.classList.add('hidden');
    }

    const replyUpEl = document.getElementById('admin-bug-reply-uploader');
    if (replyUpEl && !replyUpEl._lhMounted && window.LHShared?.mountImageUploader) {
      replyUpEl._lhMounted = true;
      window.LHShared.mountImageUploader(replyUpEl, {
        inputEl: '#admin-bug-reply-attachment',
        pasteTarget: '#admin-bug-reply-form',
        allowPaste: true,
        compact: true,
        label: 'Lampirkan Screenshot',
        hint: 'Opsional: Drag & drop, pilih foto, atau Ctrl+V di kotak balasan',
      });
    }

    const repliesEl = document.getElementById('admin-bug-replies-list');
    if (repliesEl) {
      const replies = Array.isArray(r.replies) ? r.replies : [];
      repliesEl.innerHTML = replies.length
        ? replies.map((rep) => {
            const isFounderRep = Boolean(rep.is_founder);
            const cls = isFounderRep
              ? 'founder-card-surface border border-violet-400/50'
              : rep.is_staff
                ? 'bg-indigo-950/35 border border-indigo-500/30'
                : 'bg-black/35 border border-white/10';
            const roleBadge = isFounderRep
              ? '<span class="founder-badge-pill inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider">👑 FOUNDER / OWNER</span>'
              : rep.is_staff
                ? `<span class="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-[9px] font-bold uppercase text-indigo-200">${escapeHtml(rep.sender_role || 'Staff')}</span>`
                : '<span class="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[9px] font-semibold uppercase text-zinc-400">Warga</span>';
            const crown = isFounderRep && window.LHShared?.renderFounderCrownSvg ? window.LHShared.renderFounderCrownSvg('w-3.5 h-3.5') : '';
            const attachHtml = rep.attachment_url
              ? `<div class="mt-2"><button type="button" data-admin-lb="${escapeHtml(rep.attachment_url)}" class="admin-reply-lb inline-block rounded-lg overflow-hidden border border-white/15 bg-black/40 cursor-zoom-in"><img src="${escapeHtml(safeMediaUrl(rep.attachment_url))}" alt="Lampiran" class="h-20 w-auto object-cover" /></button></div>`
              : '';
            return `
              <div class="rounded-xl p-3 text-xs ${cls}">
                <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <div class="flex items-center gap-1.5 min-w-0">
                    ${crown}
                    <span class="font-bold truncate ${isFounderRep ? 'founder-name-gold' : 'text-white'}">${escapeHtml(rep.sender_name || 'User')}</span>
                    ${roleBadge}
                  </div>
                  <span class="text-[10px] font-mono text-gray-500">${escapeHtml((rep.created_at || '').slice(0, 16).replace('T', ' '))}</span>
                </div>
                <p class="text-gray-200 whitespace-pre-line leading-relaxed">${escapeHtml(rep.message)}</p>
                ${attachHtml}
              </div>`;
          }).join('')
        : '<div class="text-xs text-gray-500 italic">Belum ada balasan di tiket ini.</div>';
      repliesEl.querySelectorAll('.admin-reply-lb').forEach((btn) => {
        btn.addEventListener('click', () => window.openLightboxMedia(btn.getAttribute('data-admin-lb'), `Lampiran Tiket ${r.ticket_code}`));
      });
    }
  }

  async function updateSelectedBugStatus(nextStatus) {
    if (!activeBugReportId) return;
    const targetId = activeBugReportId;
    const nextIsHistory = isHistoryStatus(nextStatus);
    const movingAcrossTab =
      (adminTicketScope === 'active' && nextIsHistory) ||
      (adminTicketScope === 'history' && Boolean(nextStatus) && !nextIsHistory);
    try {
      const { res, data: json } = await safeApiFetch('/api/bug-reports', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: targetId, status: nextStatus }),
      });
      if (!res.ok || !json?.success) throw new Error(json?.message || json?.error || 'Gagal memperbarui status.');
      const targetRow = adminBugReports.find((r) => Number(r.id) === Number(targetId));
      if (targetRow) targetRow.status = nextStatus;
      if (movingAcrossTab) {
        const cardEl = document.querySelector(`.admin-bug-item[data-bug-id="${targetId}"]`);
        if (cardEl && window.LHMotion?.hideWithExit) {
          await window.LHMotion.hideWithExit(cardEl, { duration: 180 });
        }
        if (Number(activeBugReportId) === Number(targetId)) activeBugReportId = null;
        syncAdminTicketScopeUI();
        renderAdminBugList();
        showToast(
          nextIsHistory
            ? `Tiket ditandai ${getAdminBugStatusMeta(nextStatus).label} & dipindahkan ke tab History.`
            : 'Tiket dibuka kembali & dipindahkan ke Antrean Aktif.'
        );
      } else {
        showToast(`Status tiket diperbarui: ${getAdminBugStatusMeta(nextStatus).label}`);
      }
      await loadBugReports();
    } catch (err) {
      showToast(err?.message || 'Gagal memperbarui status tiket.', 'error');
    }
  }

  document.querySelectorAll('.admin-ticket-scope-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      adminTicketScope = btn.getAttribute('data-admin-ticket-scope') === 'history' ? 'history' : 'active';
      syncAdminTicketScopeUI();
      renderAdminBugList();
      const scoped = adminBugReports.filter((r) => (adminTicketScope === 'history' ? isAdminHistoryTicket(r) : !isAdminHistoryTicket(r)));
      if (scoped.length > 0) {
        selectAdminBugReport(scoped[0].id);
      } else {
        activeBugReportId = null;
        document.getElementById('admin-bug-detail-content')?.classList.add('hidden');
        document.getElementById('admin-bug-detail-empty')?.classList.remove('hidden');
      }
    });
  });

  document.getElementById('detail-bug-reopen-btn')?.addEventListener('click', () => {
    updateSelectedBugStatus('IN_PROGRESS');
  });

  async function claimSelectedBugReport() {
    if (!activeBugReportId) return;
    try {
      const { res, data: json } = await safeApiFetch('/api/bug-reports', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: activeBugReportId, action: 'claim' }),
      });
      if (!res.ok || !json?.success) throw new Error(json?.message || json?.error || 'Gagal mengambil kasus.');
      showToast(json.message || 'Anda sekarang menangani kasus ini.');
      await loadBugReports();
    } catch (err) {
      showToast(err?.message || 'Gagal mengambil kasus.', 'error');
    }
  }

  document.getElementById('detail-bug-claim-btn')?.addEventListener('click', claimSelectedBugReport);
  document.getElementById('refresh-bug-reports-btn')?.addEventListener('click', () => loadBugReports());
  document.getElementById('admin-bug-search')?.addEventListener('input', () => renderAdminBugList());
  document.getElementById('admin-bug-status-filter')?.addEventListener('change', () => renderAdminBugList());
  document.getElementById('admin-bug-category-filter')?.addEventListener('change', () => renderAdminBugList());
  document.getElementById('detail-bug-status-save')?.addEventListener('click', () => {
    const nextSt = document.getElementById('detail-bug-status-select')?.value || 'OPEN';
    updateSelectedBugStatus(nextSt);
  });
  document.querySelectorAll('.quick-bug-status-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateSelectedBugStatus(btn.getAttribute('data-quick-bug-status') || 'IN_PROGRESS');
    });
  });

  document.getElementById('admin-bug-reply-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeBugReportId) return;
    const inp = document.getElementById('admin-bug-reply-input');
    const attInp = document.getElementById('admin-bug-reply-attachment');
    const btn = document.getElementById('admin-bug-reply-submit');
    const msg = inp?.value.trim() || '';
    const att = attInp?.value.trim() || '';
    if (msg.length < 2) return;
    if (btn) btn.disabled = true;
    try {
      const { res, data: json } = await safeApiFetch('/api/bug-reports', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reply', report_id: activeBugReportId, message: msg, attachment_url: att }),
      });
      if (!res.ok || !json?.success) throw new Error(json?.message || json?.error || 'Gagal mengirim balasan.');
      if (inp) inp.value = '';
      document.getElementById('admin-bug-reply-uploader')?._lhUploader?.clear();
      showToast('Balasan resmi terkirim ke tiket!');
      await loadBugReports();
    } catch (err) {
      showToast(err?.message || 'Gagal mengirim balasan.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // =========================================================================
  // =========================================================================
  // KALENDER EVENT & JADWAL KOTA, KODE PROMO & STREAMER STATS, & AUDIT LOG
  // =========================================================================
  let adminCityEvents = [];
  let adminVouchers = [];
  let adminAuditLogs = [];

  function toWibInputValue(isoStr) {
    const ms = Date.parse(String(isoStr || ''));
    if (!Number.isFinite(ms)) return '';
    const d = new Date(ms + 7 * 3600 * 1000);
    return d.toISOString().slice(0, 16);
  }

  function fmtWibLabel(isoStr) {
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

  async function loadAdminEvents() {
    try {
      const { res, data } = await safeApiFetch(`/api/events?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      if (data?.success && Array.isArray(data.events)) {
        adminCityEvents = data.events;
        renderAdminEvents();
      }
    } catch {}
  }

  function renderAdminEvents() {
    const listEl = document.getElementById('admin-events-list');
    const countEl = document.getElementById('admin-events-count');
    const navBadge = document.getElementById('nav-count-events');
    if (countEl) countEl.textContent = `${adminCityEvents.length} event`;
    if (navBadge) navBadge.textContent = String(adminCityEvents.length);
    if (!listEl) return;

    if (adminCityEvents.length === 0) {
      listEl.innerHTML = '<div class="p-6 text-center text-xs text-zinc-500">Belum ada jadwal event kota.</div>';
      return;
    }

    const nowMs = Date.now();
    listEl.innerHTML = adminCityEvents.map((ev) => {
      const startMs = Date.parse(ev.start_at || '');
      const endMs = ev.end_at ? Date.parse(ev.end_at) : startMs + 7200000;
      const statusBadge = nowMs >= startMs && nowMs <= endMs
        ? '<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[10px] font-bold text-emerald-300">Sedang Berlangsung</span>'
        : nowMs > endMs
          ? '<span class="px-2 py-0.5 rounded-full bg-zinc-800 border border-white/10 text-[10px] font-semibold text-zinc-400">Selesai</span>'
          : '<span class="px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-400/35 text-[10px] font-bold text-violet-300">Akan Datang</span>';

      const thumbUrl = safeMediaUrl(ev.image_url, '');
      return `
        <div class="p-3.5 rounded-xl bg-black/35 border ${ev.is_featured ? 'border-violet-400/40 bg-violet-500/[0.04]' : 'border-white/10'} space-y-2">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="flex items-start gap-3 min-w-0 flex-1">
              ${thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" onerror="this.onerror=null;this.style.display='none';" alt="${escapeHtml(ev.title)}" loading="lazy" decoding="async" class="w-20 h-14 rounded-lg object-cover border border-white/10 bg-[#09090d] shrink-0" />` : ''}
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5 mb-1">
                  ${ev.is_featured ? '<span class="px-2 py-0.5 rounded-full bg-violet-500/25 border border-violet-400/50 text-[10px] font-extrabold text-zinc-200">⭐ EVENT UTAMA</span>' : ''}
                  <span class="px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-400/30 text-[10px] font-bold text-indigo-200">${escapeHtml(ev.category)}</span>
                  ${statusBadge}
                </div>
                <div class="text-sm font-bold text-white">${escapeHtml(ev.title)}</div>
                <div class="text-[11px] font-mono text-indigo-300 mt-0.5">🗓️ ${escapeHtml(fmtWibLabel(ev.start_at))} • 📍 ${escapeHtml(ev.location_ic || '-')}</div>
                ${ev.reward ? `<div class="text-[11px] text-violet-300 mt-0.5">🏆 ${escapeHtml(ev.reward)}</div>` : ''}
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-ev-edit="${ev.id}" class="adm-ev-edit-btn px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-zinc-200 cursor-pointer">Edit</button>
              <button type="button" data-ev-pin="${ev.id}" class="adm-ev-pin-btn px-2.5 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/30 text-[11px] font-semibold text-zinc-200 cursor-pointer">${ev.is_featured ? 'Utama' : 'Pin'}</button>
              <button type="button" data-ev-del="${ev.id}" class="adm-ev-del-btn px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/25 text-[11px] font-semibold text-rose-300 cursor-pointer">Hapus</button>
            </div>
          </div>
          ${ev.description ? `<p class="text-xs text-zinc-400 leading-relaxed">${escapeHtml(ev.description)}</p>` : ''}
        </div>`;
    }).join('');

    listEl.querySelectorAll('.adm-ev-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-ev-edit'));
        const ev = adminCityEvents.find((x) => Number(x.id) === id);
        if (!ev) return;
        if (document.getElementById('admin-event-id')) document.getElementById('admin-event-id').value = String(ev.id);
        if (document.getElementById('admin-event-title')) document.getElementById('admin-event-title').value = ev.title || '';
        if (document.getElementById('admin-event-category')) document.getElementById('admin-event-category').value = ev.category || 'Event Komunitas';
        if (document.getElementById('admin-event-location')) document.getElementById('admin-event-location').value = ev.location_ic || '';
        if (document.getElementById('admin-event-start')) document.getElementById('admin-event-start').value = toWibInputValue(ev.start_at);
        if (document.getElementById('admin-event-end')) document.getElementById('admin-event-end').value = toWibInputValue(ev.end_at);
        if (document.getElementById('admin-event-reward')) document.getElementById('admin-event-reward').value = ev.reward || '';
        if (document.getElementById('admin-event-desc')) document.getElementById('admin-event-desc').value = ev.description || '';
        if (document.getElementById('admin-event-image')) document.getElementById('admin-event-image').value = ev.image_url || '';
        adminEventMediaControl?.sync();
        if (document.getElementById('admin-event-featured')) document.getElementById('admin-event-featured').checked = Boolean(ev.is_featured);
        if (document.getElementById('admin-event-form-title')) document.getElementById('admin-event-form-title').textContent = `Edit Event #${ev.id}`;
        document.getElementById('admin-event-cancel-btn')?.classList.remove('hidden');
      });
    });

    listEl.querySelectorAll('.adm-ev-pin-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-ev-pin'));
        const ev = adminCityEvents.find((x) => Number(x.id) === id);
        if (!ev) return;
        btn.disabled = true;
        try {
          const { res, data } = await safeApiFetch('/api/events', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...ev, is_featured: true }),
          });
          if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal pin event.');
          if (Array.isArray(data.events)) adminCityEvents = data.events;
          renderAdminEvents();
          if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
          try { localStorage.setItem('lh_cms_last_published', String(Date.now())); } catch {}
          showToast('Event dipin sebagai Event Utama!');
        } catch (err) {
          showToast(err?.message || 'Gagal pin event.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    listEl.querySelectorAll('.adm-ev-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-ev-del'));
        if (!id || !confirm('Hapus jadwal event ini?')) return;
        btn.disabled = true;
        try {
          const { res, data } = await safeApiFetch(`/api/events?id=${id}`, { method: 'DELETE', credentials: 'include' });
          if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal menghapus event.');
          if (Array.isArray(data.events)) adminCityEvents = data.events;
          renderAdminEvents();
          if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
          try { localStorage.setItem('lh_cms_last_published', String(Date.now())); } catch {}
          showToast('Jadwal event dihapus.');
        } catch (err) {
          showToast(err?.message || 'Gagal menghapus event.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  document.getElementById('admin-events-refresh-btn')?.addEventListener('click', loadAdminEvents);
  document.getElementById('admin-event-cancel-btn')?.addEventListener('click', () => {
    document.getElementById('admin-event-form')?.reset();
    if (document.getElementById('admin-event-id')) document.getElementById('admin-event-id').value = '';
    if (document.getElementById('admin-event-form-title')) document.getElementById('admin-event-form-title').textContent = '+ Tambah Jadwal Event';
    document.getElementById('admin-event-cancel-btn')?.classList.add('hidden');
    adminEventMediaControl?.sync();
  });

  document.getElementById('admin-event-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = Number(document.getElementById('admin-event-id')?.value || 0);
    const submitBtn = document.getElementById('admin-event-submit-btn');
    const payload = {
      ...(editId > 0 ? { id: editId } : {}),
      title: document.getElementById('admin-event-title')?.value?.trim() || '',
      category: document.getElementById('admin-event-category')?.value || 'Event Komunitas',
      location_ic: document.getElementById('admin-event-location')?.value?.trim() || '',
      start_at: document.getElementById('admin-event-start')?.value || '',
      end_at: document.getElementById('admin-event-end')?.value || '',
      reward: document.getElementById('admin-event-reward')?.value?.trim() || '',
      description: document.getElementById('admin-event-desc')?.value?.trim() || '',
      image_url: document.getElementById('admin-event-image')?.value?.trim() || '',
      imageUrl: document.getElementById('admin-event-image')?.value?.trim() || '',
      is_featured: Boolean(document.getElementById('admin-event-featured')?.checked),
    };
    if (submitBtn) submitBtn.disabled = true;
    try {
      const { res, data } = await safeApiFetch('/api/events', {
        method: editId > 0 ? 'PUT' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok || !data?.success) throw new Error(data?.message || 'Gagal menyimpan event.');
      if (Array.isArray(data.events)) adminCityEvents = data.events;
      document.getElementById('admin-event-form')?.reset();
      if (document.getElementById('admin-event-id')) document.getElementById('admin-event-id').value = '';
      if (document.getElementById('admin-event-form-title')) document.getElementById('admin-event-form-title').textContent = '+ Tambah Jadwal Event';
      document.getElementById('admin-event-cancel-btn')?.classList.add('hidden');
      adminEventMediaControl?.sync();
      renderAdminEvents();
      if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
      try { localStorage.setItem('lh_cms_last_published', String(Date.now())); } catch {}
      loadAuditLogs().catch(() => {});
      showToast(data.message || 'Jadwal event tersimpan!');
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan event.', 'error');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  async function loadVouchers() {
    try {
      const { res, data } = await safeApiFetch(`/api/vouchers?scope=admin&t=${Date.now()}`, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) return;
      if (data?.success && Array.isArray(data.vouchers)) {
        adminVouchers = data.vouchers;
        renderVouchersAdmin();
      }
    } catch {}
  }

  function resetVoucherForm() {
    document.getElementById('voucher-form')?.reset();
    if (document.getElementById('voucher-edit-id')) document.getElementById('voucher-edit-id').value = '';
    if (document.getElementById('voucher-value-input')) document.getElementById('voucher-value-input').value = '10';
    if (document.getElementById('voucher-active-checkbox')) document.getElementById('voucher-active-checkbox').checked = true;
    if (document.getElementById('voucher-form-title')) document.getElementById('voucher-form-title').textContent = '+ Buat / Edit Kode Promo & Streamer';
    document.getElementById('voucher-cancel-edit-btn')?.classList.add('hidden');
  }

  function renderVouchersAdmin() {
    const listEl = document.getElementById('admin-vouchers-list');
    const countEl = document.getElementById('admin-voucher-count');
    const navBadge = document.getElementById('nav-count-promos');
    const filterType = document.getElementById('voucher-filter-type')?.value || 'ALL';

    if (countEl) countEl.textContent = `${adminVouchers.length} kode`;
    if (navBadge) navBadge.textContent = String(adminVouchers.length);

    const activeCount = adminVouchers.filter((v) => v.is_active).length;
    const streamerCount = adminVouchers.filter((v) => v.promo_type === 'streamer').length;
    const totalUses = adminVouchers.reduce((sum, v) => sum + (Number(v.used_count) || 0), 0);
    const totalReferralRev = adminVouchers.reduce((sum, v) => sum + (Number(v.stats?.totalOrderValue) || 0), 0);
    if (document.getElementById('promo-stat-active')) document.getElementById('promo-stat-active').textContent = String(activeCount);
    if (document.getElementById('promo-stat-streamers')) document.getElementById('promo-stat-streamers').textContent = String(streamerCount);
    if (document.getElementById('promo-stat-uses')) document.getElementById('promo-stat-uses').textContent = `${totalUses}x`;
    if (document.getElementById('promo-stat-revenue')) document.getElementById('promo-stat-revenue').textContent = formatRupiah(totalReferralRev);

    if (!listEl) return;

    const filtered = filterType === 'ALL'
      ? adminVouchers
      : adminVouchers.filter((v) => (v.promo_type || 'promo') === filterType);

    if (filtered.length === 0) {
      listEl.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-xs text-zinc-500">Belum ada kode promo atau kode referral streamer untuk filter ini.</td></tr>';
      return;
    }

    listEl.innerHTML = filtered.map((v) => {
      const discTxt = Number(v.discount_value) === 0
        ? 'Tanpa Potongan'
        : (v.discount_type === 'fixed' ? `-${formatRupiah(v.discount_value)}` : `-${v.discount_value}%`);
      const quotaTxt = v.max_uses > 0 ? `${v.used_count} / ${v.max_uses}` : `${v.used_count} / Unl.`;
      const stOrders = Number(v.stats?.totalOrders || 0);
      const stApproved = Number(v.stats?.approvedOrders || 0);
      const stTotalVal = Number(v.stats?.totalOrderValue || 0);
      const stApprovedRev = Number(v.stats?.approvedRevenue || 0);
      const isStreamer = v.promo_type === 'streamer';

      return `
        <tr class="hover:bg-white/[0.02]">
          <td class="py-3 px-3 align-top">
            <span class="px-2.5 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/35 font-mono text-xs font-bold text-indigo-200">${escapeHtml(v.code)}</span>
          </td>
          <td class="py-3 px-3 align-top">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${isStreamer ? 'bg-rose-500/15 border-rose-400/30 text-rose-200' : 'bg-violet-500/15 border-violet-400/30 text-zinc-200'}">
                ${isStreamer ? 'Referral Streamer' : 'Promo Kota'}
              </span>
              <span class="font-semibold text-white">${escapeHtml(v.streamer_name || v.label || '-')}</span>
            </div>
          </td>
          <td class="py-3 px-3 align-top">
            <div class="font-bold text-emerald-300 tabular-nums">${escapeHtml(discTxt)}</div>
            ${v.bonus_item ? `<div class="text-[11px] text-zinc-200 mt-0.5">+ ${escapeHtml(v.bonus_item)}</div>` : ''}
          </td>
          <td class="py-3 px-3 text-right align-top font-mono tabular-nums text-zinc-200">
            <div>${escapeHtml(quotaTxt)}</div>
            <div class="text-[10px] text-zinc-500">${stApproved}/${stOrders} order ACC</div>
          </td>
          <td class="py-3 px-3 text-right align-top font-mono tabular-nums">
            <div class="font-bold text-violet-300">${formatRupiah(stTotalVal)}</div>
            <div class="text-[10px] text-emerald-300">ACC: ${formatRupiah(stApprovedRev)}</div>
          </td>
          <td class="py-3 px-3 text-right align-top">
            <div class="inline-flex flex-wrap items-center justify-end gap-1.5">
              <button type="button" data-vch-edit="${v.id}" class="vch-edit-btn px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-zinc-200 cursor-pointer">Edit</button>
              <button type="button" data-vch-toggle="${v.id}" class="vch-toggle-btn px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${v.is_active ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300' : 'bg-zinc-800 border-white/15 text-zinc-400'}">
                ${v.is_active ? 'ON' : 'OFF'}
              </button>
              <button type="button" data-vch-del="${v.id}" class="vch-del-btn px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/25 text-[11px] font-semibold text-rose-300 cursor-pointer">
                Hapus
              </button>
            </div>
          </td>
        </tr>`;
    }).join('');

    listEl.querySelectorAll('.vch-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-vch-edit'));
        const item = adminVouchers.find((x) => Number(x.id) === id);
        if (!item) return;
        if (document.getElementById('voucher-edit-id')) document.getElementById('voucher-edit-id').value = String(item.id);
        if (document.getElementById('voucher-code-input')) document.getElementById('voucher-code-input').value = item.code || '';
        if (document.getElementById('voucher-promo-type-select')) document.getElementById('voucher-promo-type-select').value = item.promo_type === 'streamer' ? 'streamer' : 'promo';
        if (document.getElementById('voucher-streamer-input')) document.getElementById('voucher-streamer-input').value = item.streamer_name || '';
        if (document.getElementById('voucher-bonus-input')) document.getElementById('voucher-bonus-input').value = item.bonus_item || '';
        if (document.getElementById('voucher-type-select')) document.getElementById('voucher-type-select').value = item.discount_type === 'fixed' ? 'fixed' : 'percent';
        if (document.getElementById('voucher-value-input')) document.getElementById('voucher-value-input').value = String(item.discount_value ?? 0);
        if (document.getElementById('voucher-max-uses-input')) document.getElementById('voucher-max-uses-input').value = String(item.max_uses ?? 0);
        if (document.getElementById('voucher-active-checkbox')) document.getElementById('voucher-active-checkbox').checked = Boolean(item.is_active);
        if (document.getElementById('voucher-form-title')) document.getElementById('voucher-form-title').textContent = `Edit Kode: ${item.code}`;
        document.getElementById('voucher-cancel-edit-btn')?.classList.remove('hidden');
      });
    });

    listEl.querySelectorAll('.vch-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-vch-toggle'));
        const item = adminVouchers.find((x) => Number(x.id) === id);
        if (!item) return;
        btn.disabled = true;
        try {
          const { res, data } = await safeApiFetch('/api/vouchers', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...item, is_active: !item.is_active }),
          });
          if (!res.ok || !data?.success) throw new Error(data?.message || data?.error || 'Gagal memperbarui voucher.');
          if (Array.isArray(data.vouchers)) adminVouchers = data.vouchers;
          renderVouchersAdmin();
          if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
          loadAuditLogs().catch(() => {});
          showToast(data.message || 'Status kode diperbarui.');
        } catch (err) {
          showToast(err?.message || 'Gagal memperbarui kode.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    listEl.querySelectorAll('.vch-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-vch-del'));
        if (!id || !confirm('Hapus kode promo/referral ini?')) return;
        btn.disabled = true;
        try {
          const { res, data } = await safeApiFetch(`/api/vouchers?id=${id}`, { method: 'DELETE', credentials: 'include' });
          if (!res.ok || !data?.success) throw new Error(data?.message || data?.error || 'Gagal menghapus kode.');
          if (Array.isArray(data.vouchers)) adminVouchers = data.vouchers;
          renderVouchersAdmin();
          if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
          loadAuditLogs().catch(() => {});
          showToast('Kode promo/referral dihapus.');
        } catch (err) {
          showToast(err?.message || 'Gagal menghapus kode.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  document.getElementById('voucher-filter-type')?.addEventListener('change', renderVouchersAdmin);
  document.getElementById('voucher-cancel-edit-btn')?.addEventListener('click', resetVoucherForm);

  document.getElementById('voucher-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = Number(document.getElementById('voucher-edit-id')?.value || 0);
    const submitBtn = document.getElementById('voucher-submit-btn');
    const payload = {
      ...(editId > 0 ? { id: editId } : {}),
      code: document.getElementById('voucher-code-input')?.value?.trim() || '',
      promo_type: document.getElementById('voucher-promo-type-select')?.value === 'streamer' ? 'streamer' : 'promo',
      streamer_name: document.getElementById('voucher-streamer-input')?.value?.trim() || '',
      bonus_item: document.getElementById('voucher-bonus-input')?.value?.trim() || '',
      discount_type: document.getElementById('voucher-type-select')?.value === 'fixed' ? 'fixed' : 'percent',
      discount_value: Number(document.getElementById('voucher-value-input')?.value ?? 10),
      max_uses: Number(document.getElementById('voucher-max-uses-input')?.value || 0),
      is_active: Boolean(document.getElementById('voucher-active-checkbox')?.checked ?? true),
    };
    if (!payload.code) return;
    if (submitBtn) submitBtn.disabled = true;
    try {
      const { res, data } = await safeApiFetch('/api/vouchers', {
        method: editId > 0 ? 'PUT' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok || !data?.success) throw new Error(data?.message || data?.error || 'Gagal menyimpan kode.');
      if (Array.isArray(data.vouchers)) adminVouchers = data.vouchers;
      resetVoucherForm();
      renderVouchersAdmin();
      if (cmsSyncChannel) cmsSyncChannel.postMessage({ type: 'CMS_UPDATED', updatedAt: Date.now() });
      loadAuditLogs().catch(() => {});
      showToast(data.message || 'Kode promo/referral berhasil disimpan.');
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan kode.', 'error');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  async function loadAuditLogs() {
    const srcFilter = document.getElementById('audit-log-source-filter')?.value || '';
    try {
      const params = new URLSearchParams({ limit: '80', t: String(Date.now()) });
      if (srcFilter) params.set('source', srcFilter);
      const { res, data } = await safeApiFetch(`/api/admin/audit-logs?${params.toString()}`, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) return;
      if (data?.success && Array.isArray(data.logs)) {
        adminAuditLogs = data.logs;
        renderAuditLogs();
      }
    } catch {}
  }

  function renderAuditLogs() {
    const tbody = document.getElementById('audit-logs-tbody');
    const mobileEl = document.getElementById('audit-logs-mobile-list');
    const countEl = document.getElementById('audit-log-count');
    if (countEl) countEl.textContent = `${adminAuditLogs.length} aktivitas tercatat`;
    if (!tbody && !mobileEl) return;

    if (adminAuditLogs.length === 0) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="py-8 text-center text-xs text-zinc-500">Belum ada aktivitas admin yang tercatat.</td></tr>';
      if (mobileEl) mobileEl.innerHTML = '<div class="p-6 rounded-xl bg-zinc-900/70 border border-white/10 text-center text-xs text-zinc-500">Belum ada aktivitas admin yang tercatat.</div>';
      return;
    }

    const fmtTime = (iso) => {
      if (!iso) return '-';
      try {
        return new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
      } catch {
        return String(iso).slice(0, 16);
      }
    };

    if (tbody) {
      tbody.innerHTML = adminAuditLogs.map((log) => {
        const isCopilot = log.source === 'ai_copilot';
        return `
          <tr class="border-b border-white/[0.06] hover:bg-white/[0.02] transition-colors">
            <td class="py-2.5 px-3 font-mono text-[11px] text-zinc-400 whitespace-nowrap tabular-nums">${escapeHtml(fmtTime(log.created_at))}</td>
            <td class="py-2.5 px-3">
              <div class="font-semibold text-white">${escapeHtml(log.actor_name || 'Admin')}</div>
              <div class="text-[10px] text-zinc-400">${escapeHtml(log.actor_role || 'Admin')}</div>
            </td>
            <td class="py-2.5 px-3 whitespace-nowrap">
              <span class="px-2 py-0.5 rounded-md border font-mono text-[10px] font-bold ${isCopilot ? 'bg-purple-500/15 border-purple-400/35 text-purple-200' : 'bg-white/[0.06] border-white/15 text-zinc-200'}">
                ${escapeHtml(log.action_type || 'CMS')}
              </span>
            </td>
            <td class="py-2.5 px-3 text-zinc-200">${escapeHtml(log.summary || '-')}</td>
          </tr>`;
      }).join('');
    }

    if (mobileEl) {
      mobileEl.innerHTML = adminAuditLogs.map((log) => {
        const isCopilot = log.source === 'ai_copilot';
        return `
          <div class="p-3.5 rounded-xl bg-zinc-900/70 border border-white/10 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2 py-0.5 rounded border font-mono text-[10px] font-bold ${isCopilot ? 'bg-purple-500/15 border-purple-400/35 text-purple-200' : 'bg-white/[0.06] border-white/15 text-zinc-200'}">
                ${escapeHtml(log.action_type || 'CMS')}
              </span>
              <span class="font-mono text-[10px] text-zinc-500 tabular-nums">${escapeHtml(fmtTime(log.created_at))}</span>
            </div>
            <div class="text-xs text-zinc-200 leading-relaxed">${escapeHtml(log.summary || '-')}</div>
            <div class="text-[11px] text-zinc-400">Oleh: <strong class="text-white">${escapeHtml(log.actor_name || 'Admin')}</strong> (${escapeHtml(log.actor_role || 'Admin')})</div>
          </div>`;
      }).join('');
    }
  }

  document.getElementById('audit-log-source-filter')?.addEventListener('change', () => loadAuditLogs());
  document.getElementById('audit-log-refresh-btn')?.addEventListener('click', () => loadAuditLogs());

  window.LHShared?.registerServiceWorker?.();
  enterDashboard();
})();
