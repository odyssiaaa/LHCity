/**
 * LogHorizon City — Frontend Portal Logic
 * Web Architecture & Powered by LogHorizon Studio (https://loghorizonstudio.web.id/)
 */

(() => {
  'use strict';

  const VEHICLE_FALLBACK_IMG = './assets/vehicle-placeholder.svg';
  const DISCORD_SESSION_KEY = 'lhc_discord_session';
  const ADMIN_SESSION_KEY = 'lhc_admin_session';

  let discordAvatars = {};
  let currentDiscordSession = null;

  let siteData = {
    server: {
      name: 'LogHorizon City',
      ip: '95.135.92.147',
      port: 5032,
      discordUrl: 'https://discord.gg/GHypKuzwf',
    },
    vehicles: [],
    rules: { cityRules: [], criminalRules: [], rpGlossary: [] },
    faq: [],
    staff: [],
  };

  // =========================================================================
  // HELPERS
  // =========================================================================
  const escapeHtml = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const formatRupiah = (num) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(Number(num) || 0);

  let toastTimer = null;
  function showToast(message) {
    const toast = document.getElementById('toast');
    const toastMsg = document.getElementById('toast-message');
    if (!toast || !toastMsg) return;
    toastMsg.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
  }

  async function copyToClipboard(text, successMessage) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const temp = document.createElement('textarea');
        temp.value = text;
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      showToast(successMessage);
    } catch {
      showToast('Gagal menyalin otomatis. Silakan salin secara manual.');
    }
  }

  // =========================================================================
  // 1. NAVBAR & MOBILE MENU
  // =========================================================================
  const navbar = document.getElementById('navbar');
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const mobileMenu = document.getElementById('mobile-menu');
  const backToTopBtn = document.getElementById('back-to-top-btn');

  window.addEventListener('scroll', () => {
    if (navbar) {
      navbar.classList.toggle('navbar-scrolled', window.scrollY > 24);
    }
    if (backToTopBtn) {
      const show = window.scrollY > 400;
      backToTopBtn.classList.toggle('opacity-0', !show);
      backToTopBtn.classList.toggle('pointer-events-none', !show);
      backToTopBtn.classList.toggle('translate-y-3', !show);
    }
  });

  if (backToTopBtn) {
    backToTopBtn.addEventListener('click', () => {
      if (lenisInstance) {
        lenisInstance.scrollTo(0, { duration: 1.1 });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  }

  if (mobileMenuBtn && mobileMenu) {
    mobileMenuBtn.addEventListener('click', () => {
      const willOpen = mobileMenu.classList.contains('hidden');
      mobileMenu.classList.toggle('hidden');
      if (willOpen && window.Motion) {
        window.Motion.animate(
          mobileMenu,
          { opacity: [0, 1], y: [-8, 0] },
          { duration: 0.22, easing: 'ease-out' }
        );
      }
    });

    document.querySelectorAll('.mobile-nav-link').forEach((link) => {
      link.addEventListener('click', () => {
        mobileMenu.classList.add('hidden');
      });
    });
  }

  // =========================================================================
  // 1B. DISCORD OAUTH2 SESSION (OPSIONAL)
  // =========================================================================
  function parseBase64UrlJson(b64url) {
    const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function initDiscordAuth() {
    if (window.location.hash && window.location.hash.startsWith('#discord_auth=')) {
      try {
        const encoded = window.location.hash.slice('#discord_auth='.length);
        const payload = parseBase64UrlJson(encoded);
        if (payload && payload.discordUser) {
          localStorage.setItem(DISCORD_SESSION_KEY, JSON.stringify(payload));
          if (payload.isAdmin && payload.cmsToken) {
            sessionStorage.setItem(
              ADMIN_SESSION_KEY,
              JSON.stringify({
                token: payload.cmsToken,
                username: payload.discordUser.displayName || payload.discordUser.username,
              })
            );
          }
          showToast(`Selamat datang, ${payload.discordUser.displayName || payload.discordUser.username}!`);
        }
      } catch {
        showToast('Gagal memproses sesi Discord.');
      }
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('auth_error')) {
      showToast('Login Discord dibatalkan atau belum dikonfigurasi.');
      params.delete('auth_error');
      const cleanSearch = params.toString();
      history.replaceState(null, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));
    }

    try {
      const raw = localStorage.getItem(DISCORD_SESSION_KEY);
      currentDiscordSession = raw ? JSON.parse(raw) : null;
    } catch {
      currentDiscordSession = null;
    }

    renderDiscordAuthUI();
  }

  function renderDiscordAuthUI() {
    const loginBtn = document.getElementById('discord-login-btn');
    const profileWrapper = document.getElementById('discord-profile-wrapper');
    const navAvatar = document.getElementById('discord-nav-avatar');
    const navName = document.getElementById('discord-nav-name');
    const adminLink = document.getElementById('discord-admin-link');
    const mobileLogin = document.getElementById('mobile-discord-login');
    const mobileAdmin = document.getElementById('mobile-discord-admin');

    const user = currentDiscordSession && currentDiscordSession.discordUser;
    const isAdmin = Boolean(currentDiscordSession && currentDiscordSession.isAdmin);

    if (user) {
      if (loginBtn) loginBtn.classList.add('hidden');
      if (profileWrapper) profileWrapper.classList.remove('hidden');
      if (navAvatar) navAvatar.src = user.avatarUrl || './assets/logo-fallback.svg';
      if (navName) navName.textContent = user.displayName || user.username;
      if (adminLink) adminLink.classList.toggle('hidden', !isAdmin);
      if (mobileLogin) mobileLogin.classList.add('hidden');
      if (mobileAdmin) mobileAdmin.classList.toggle('hidden', !isAdmin);
    } else {
      if (loginBtn) loginBtn.classList.remove('hidden');
      if (profileWrapper) profileWrapper.classList.add('hidden');
      if (adminLink) adminLink.classList.add('hidden');
      if (mobileLogin) mobileLogin.classList.remove('hidden');
      if (mobileAdmin) mobileAdmin.classList.add('hidden');
    }
  }

  const profileBtn = document.getElementById('discord-profile-btn');
  const profileDropdown = document.getElementById('discord-nav-dropdown');
  const discordLogoutBtn = document.getElementById('discord-logout-btn');

  if (profileBtn && profileDropdown) {
    profileBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      profileDropdown.classList.toggle('hidden');
    });
    document.addEventListener('click', () => {
      profileDropdown.classList.add('hidden');
    });
  }

  if (discordLogoutBtn) {
    discordLogoutBtn.addEventListener('click', () => {
      localStorage.removeItem(DISCORD_SESSION_KEY);
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
      currentDiscordSession = null;
      renderDiscordAuthUI();
      showToast('Berhasil logout dari akun Discord.');
    });
  }

  // =========================================================================
  // 2. LOAD DATA DINAMIS (data/site-data.json & /api/discord-avatars)
  // =========================================================================
  async function loadSiteData() {
    try {
      const [dataRes, avatarsRes] = await Promise.allSettled([
        fetch(`./data/site-data.json?t=${Date.now()}`, { cache: 'no-store' }),
        fetch('/api/discord-avatars'),
      ]);

      if (dataRes.status === 'fulfilled' && dataRes.value.ok) {
        const json = await dataRes.value.json();
        if (json && typeof json === 'object') {
          siteData = { ...siteData, ...json };
        }
      }

      if (avatarsRes.status === 'fulfilled' && avatarsRes.value.ok) {
        const avJson = await avatarsRes.value.json();
        if (avJson && avJson.avatars) {
          discordAvatars = avJson.avatars;
        }
      }
    } catch (err) {
      console.error('CMS Data load error:', err);
    }

    applyServerInfo();
    syncDiscordRoleFromSiteData();
    applyAnnouncement();
    applyDownloadLinks();
    renderJoinSteps();
    renderRules();
    renderVehicleCatalog();
    renderFactions();
    renderBadsideImport();
    renderGallery();
    renderFaq();
    renderStaff();
  }

  function applyAnnouncement() {
    const bar = document.getElementById('announcement-bar');
    const linkEl = document.getElementById('announcement-link');
    const textEl = document.getElementById('announcement-text');
    const heroEl = document.getElementById('beranda');
    if (!bar || !linkEl || !textEl) return;

    const ann = siteData.announcement;
    if (!ann || ann.active === false || !ann.text) {
      bar.classList.add('hidden');
      if (heroEl) {
        heroEl.classList.remove('pt-12');
        heroEl.classList.add('pt-28');
      }
      return;
    }

    textEl.textContent = ann.text;
    linkEl.setAttribute('href', ann.link || '#cara-main');
    bar.classList.remove('hidden');
    if (heroEl) {
      heroEl.classList.remove('pt-28');
      heroEl.classList.add('pt-12');
    }
  }

  function renderJoinSteps() {
    const container = document.getElementById('quick-start-grid');
    if (!container || !Array.isArray(siteData.joinSteps) || siteData.joinSteps.length === 0) return;

    const iconMap = {
      discord: `<svg class="w-6 h-6 text-purple-400 fill-current" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028z"/></svg>`,
      verify: `<svg class="w-6 h-6 text-emerald-400/80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`,
      ucp: `<svg class="w-6 h-6 text-purple-400/80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0a2 2 0 104 0"/></svg>`,
      connect: `<svg class="w-6 h-6 text-indigo-400/80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>`,
      character: `<svg class="w-6 h-6 text-purple-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z"/></svg>`,
    };

    const discordUrl = (siteData.server && siteData.server.discordUrl) || 'https://discord.gg/GHypKuzwf';

    container.innerHTML = siteData.joinSteps
      .map((item, idx) => {
        const isLast = idx === siteData.joinSteps.length - 1;
        const badgeClass = isLast
          ? 'bg-gradient-to-br from-purple-600 to-indigo-600 text-white'
          : 'bg-purple-600/25 border border-purple-500/40 text-purple-300';
        const ctaHtml = item.ctaLabel
          ? `<a href="${escapeHtml(item.ctaUrl || discordUrl)}" target="_blank" rel="noopener noreferrer" class="mt-4 min-h-[40px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-purple-600/25 hover:bg-purple-600/40 border border-purple-500/40 text-xs font-bold text-purple-200 transition-all">${escapeHtml(item.ctaLabel)} &rarr;</a>`
          : '';

        return `
        <div class="glass-card rounded-2xl p-6 flex flex-col justify-between relative overflow-hidden ${
          isLast ? 'border-purple-500/40' : ''
        }">
          <div>
            <div class="flex items-center justify-between mb-4">
              <span class="w-10 h-10 rounded-xl flex items-center justify-center font-display font-bold text-lg ${badgeClass}">
                ${escapeHtml(item.step || String(idx + 1).padStart(2, '0'))}
              </span>
              ${iconMap[item.icon] || iconMap.verify}
            </div>
            <h3 class="font-bold text-white text-base mb-2">${escapeHtml(item.title)}</h3>
            <p class="text-xs sm:text-sm text-gray-400 leading-relaxed">${escapeHtml(item.description)}</p>
          </div>
          ${ctaHtml}
        </div>`;
      })
      .join('');
  }

  function applyDownloadLinks() {
    const dl = siteData.downloads || {};
    const pcBtn = document.getElementById('dl-samp-pc');
    const androidBtn = document.getElementById('dl-samp-android');
    const voiceBtn = document.getElementById('dl-samp-voice');

    if (pcBtn && dl.pcClientUrl) pcBtn.setAttribute('href', dl.pcClientUrl);
    if (androidBtn && dl.androidLauncherUrl) androidBtn.setAttribute('href', dl.androidLauncherUrl);
    if (voiceBtn && dl.voicePluginUrl) voiceBtn.setAttribute('href', dl.voicePluginUrl);
  }

  function syncDiscordRoleFromSiteData() {
    if (!currentDiscordSession || !currentDiscordSession.discordUser) return;
    const uid = String(currentDiscordSession.discordUser.id);
    const matched = (siteData.discordUsers || []).find((u) => String(u.id) === uid);
    if (matched) {
      const updatedIsAdmin = matched.role === 'admin' || Boolean(currentDiscordSession.isAdmin && currentDiscordSession.cmsToken);
      if (currentDiscordSession.isAdmin !== updatedIsAdmin) {
        currentDiscordSession.isAdmin = updatedIsAdmin;
        currentDiscordSession.discordUser.role = updatedIsAdmin ? 'admin' : 'member';
        localStorage.setItem(DISCORD_SESSION_KEY, JSON.stringify(currentDiscordSession));
        renderDiscordAuthUI();
      }
    }
  }

  function applyServerInfo() {
    const srv = siteData.server || {};
    const name = srv.name || 'LogHorizon City';
    const ipPort = `${srv.ip || '95.135.92.147'}:${srv.port || 5032}`;
    const discordUrl = srv.discordUrl || 'https://discord.gg/GHypKuzwf';

    const navName = document.getElementById('nav-server-name');
    const copyBtn = document.getElementById('copy-ip-btn');
    const heroIpText = document.getElementById('hero-ip-text');
    const directBtn = document.getElementById('direct-connect-btn');
    const step4Ip = document.getElementById('step4-ip-text');

    if (navName) navName.textContent = name.toUpperCase();
    if (copyBtn) copyBtn.setAttribute('data-ip', ipPort);
    if (heroIpText) heroIpText.textContent = ipPort;
    if (directBtn) directBtn.setAttribute('href', `samp://${ipPort}`);
    if (step4Ip) step4Ip.textContent = ipPort;

    document.querySelectorAll('.discord-link').forEach((el) => {
      el.setAttribute('href', discordUrl);
    });
  }

  // =========================================================================
  // 3. LIVE SA-MP SERVER STATUS (/api/status)
  // =========================================================================
  async function fetchServerStatus() {
    const dot = document.getElementById('status-dot');
    const ring = document.getElementById('status-ping-ring');
    const label = document.getElementById('status-label');
    const playersEl = document.getElementById('status-players');
    const pingEl = document.getElementById('status-ping');

    if (!dot || !label || !playersEl) return;

    const srv = siteData.server || {};
    const ipPort = `${srv.ip || '95.135.92.147'}:${srv.port || 5032}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    try {
      const res = await fetch('/api/status', {
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timer);

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        throw new Error('Serverless endpoint unavailable');
      }

      const data = await res.json();
      if (data.online) {
        dot.className = 'relative inline-flex rounded-full h-3 w-3 bg-emerald-500';
        ring.className = 'animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75';
        label.textContent = 'SERVER ONLINE';
        label.className = 'font-semibold text-emerald-400 uppercase tracking-wider';
        playersEl.textContent = `${data.players} / ${data.maxPlayers} Pemain`;
        if (pingEl) pingEl.textContent = data.ping !== null ? `${data.ping} ms` : 'Online';
      } else {
        dot.className = 'relative inline-flex rounded-full h-3 w-3 bg-rose-500';
        ring.className = 'hidden';
        label.textContent = `SERVER OFFLINE • ${ipPort}`;
        label.className = 'font-semibold text-rose-400 uppercase tracking-wider';
        playersEl.textContent = '0 / 0 Pemain';
        if (pingEl) pingEl.textContent = 'Offline';
      }
    } catch {
      clearTimeout(timer);
      dot.className = 'relative inline-flex rounded-full h-3 w-3 bg-rose-500';
      ring.className = 'hidden';
      label.textContent = `SERVER OFFLINE • ${ipPort}`;
      label.className = 'font-semibold text-rose-400 uppercase tracking-wider';
      playersEl.textContent = '0 / 0 Pemain';
      if (pingEl) pingEl.textContent = `UDP :${srv.port || 5032}`;
    }
  }

  const copyIpBtn = document.getElementById('copy-ip-btn');
  if (copyIpBtn) {
    copyIpBtn.addEventListener('click', () => {
      const ip = copyIpBtn.getAttribute('data-ip') || '95.135.92.147:5032';
      copyToClipboard(ip, `IP ${ip} berhasil disalin!`);
    });
  }

  // =========================================================================
  // 4. PERATURAN SERVER TABBED UI
  // =========================================================================
  function renderRules() {
    const rules = siteData.rules || {};
    const cityContainer = document.getElementById('tab-city-rules');
    const criminalContainer = document.getElementById('tab-kriminal');
    const glossaryContainer = document.getElementById('tab-kamus-rp');

    if (cityContainer) {
      cityContainer.innerHTML = (rules.cityRules || [])
        .map(
          (r, idx) => `
        <div class="flex items-start gap-4 p-4 rounded-xl bg-white/5 border border-white/10">
          <span class="px-2.5 py-1 rounded-lg bg-purple-600/30 text-purple-300 font-mono text-xs font-bold">${escapeHtml(
            r.code || String(idx + 1).padStart(2, '0')
          )}</span>
          <div>
            <h4 class="font-bold text-white">${escapeHtml(r.title)}</h4>
            <p class="text-sm text-gray-400 mt-1">${escapeHtml(r.description)}</p>
          </div>
        </div>`
        )
        .join('');
    }

    if (criminalContainer) {
      criminalContainer.innerHTML = (rules.criminalRules || [])
        .map(
          (r, idx) => `
        <div class="flex items-start gap-4 p-4 rounded-xl bg-white/5 border border-white/10">
          <span class="px-2.5 py-1 rounded-lg bg-rose-600/30 text-rose-300 font-mono text-xs font-bold">${escapeHtml(
            r.code || `KR-${String(idx + 1).padStart(2, '0')}`
          )}</span>
          <div>
            <h4 class="font-bold text-white">${escapeHtml(r.title)}</h4>
            <p class="text-sm text-gray-400 mt-1">${escapeHtml(r.description)}</p>
          </div>
        </div>`
        )
        .join('');
    }

    if (glossaryContainer) {
      const list = rules.rpGlossary || [];
      glossaryContainer.innerHTML = list
        .map(
          (r, idx) => `
        <div class="p-4 rounded-xl bg-white/5 border border-white/10 ${
          idx === list.length - 1 && list.length % 2 === 1 ? 'md:col-span-2' : ''
        }">
          <h4 class="font-bold text-purple-300">${escapeHtml(r.title)}</h4>
          <p class="text-sm text-gray-400 mt-1">${escapeHtml(r.description)}</p>
        </div>`
        )
        .join('');
    }
  }

  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab');
      tabBtns.forEach((b) => {
        b.classList.remove('active');
        b.classList.add('text-gray-300');
      });
      btn.classList.add('active');
      btn.classList.remove('text-gray-300');

      tabPanels.forEach((panel) => {
        panel.classList.toggle('hidden', panel.id !== `tab-${target}`);
      });
    });
  });

  // =========================================================================
  // 5. KATALOG DONASI KENDARAAN (FILTER, SEARCH, SLOT & DISCORD ORDER)
  // =========================================================================
  const donationGrid = document.getElementById('donation-grid');
  const catalogEmpty = document.getElementById('catalog-empty');
  const filterBtns = document.querySelectorAll('.filter-btn');
  const searchInput = document.getElementById('catalog-search');

  let activeCategory = 'Semua';
  let searchQuery = '';

  function getSlotMeta(vehicle) {
    const sold = Number(vehicle.sold) || 0;
    const maxSlot = vehicle.maxSlot;

    if (maxSlot === null || maxSlot === undefined || maxSlot === '') {
      return {
        isSoldOut: false,
        badgeHtml: `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">UNLIMITED SLOT</span>`,
        modalText: 'UNLIMITED SLOT',
        modalClass: 'text-xs font-bold text-emerald-400 mt-0.5',
        progressHtml: '',
      };
    }

    const maxNum = Number(maxSlot);
    const isSoldOut = sold >= maxNum;
    const pct = Math.min(100, Math.round((sold / maxNum) * 100));

    if (isSoldOut) {
      return {
        isSoldOut: true,
        badgeHtml: `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-400 border border-rose-500/40">SOLD OUT (${sold}/${maxNum})</span>`,
        modalText: `SOLD OUT (${sold}/${maxNum})`,
        modalClass: 'text-xs font-bold text-rose-400 mt-0.5',
        progressHtml: `
          <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mt-2">
            <div class="h-full bg-rose-500 rounded-full" style="width: 100%"></div>
          </div>`,
      };
    }

    return {
      isSoldOut: false,
      badgeHtml: `<span class="text-[11px] font-bold uppercase tracking-wider text-purple-300">TERISI: ${sold}/${maxNum} SLOT</span>`,
      modalText: `TERISI: ${sold}/${maxNum} SLOT`,
      modalClass: 'text-xs font-bold text-purple-300 mt-0.5',
      progressHtml: `
        <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mt-2">
          <div class="h-full bg-gradient-to-r from-purple-500 to-indigo-500 rounded-full transition-all duration-300" style="width: ${pct}%"></div>
        </div>`,
    };
  }

  function renderVehicleCatalog() {
    if (!donationGrid) return;
    const vehicles = Array.isArray(siteData.vehicles) ? siteData.vehicles : [];
    const query = searchQuery.trim().toLowerCase();

    const filtered = vehicles.filter((v) => {
      const matchCat = activeCategory === 'Semua' || v.category === activeCategory;
      const matchSearch = !query || String(v.name).toLowerCase().includes(query);
      return matchCat && matchSearch;
    });

    if (filtered.length === 0) {
      donationGrid.innerHTML = '';
      if (catalogEmpty) catalogEmpty.classList.remove('hidden');
      return;
    }

    if (catalogEmpty) catalogEmpty.classList.add('hidden');

    donationGrid.innerHTML = filtered
      .map((vehicle) => {
        const slot = getSlotMeta(vehicle);
        return `
        <div class="glass-card h-full rounded-2xl overflow-hidden flex flex-col justify-between group ${
          slot.isSoldOut ? 'opacity-80' : ''
        }">
          <div>
            <div class="relative aspect-video w-full overflow-hidden bg-gradient-to-b from-slate-800/60 to-slate-950">
              <img
                src="${escapeHtml(vehicle.image || VEHICLE_FALLBACK_IMG)}"
                onerror="this.onerror=null;this.src='${VEHICLE_FALLBACK_IMG}';"
                alt="${escapeHtml(vehicle.name)}"
                loading="lazy"
                class="w-full h-full object-contain p-4 transition-transform duration-500 group-hover:scale-105"
              />
              <div class="absolute inset-0 bg-gradient-to-t from-[#07070d]/90 via-transparent to-transparent"></div>
              <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-black/70 text-purple-300 border border-purple-500/40 backdrop-blur-md">
                ${escapeHtml(vehicle.category)}
              </span>
            </div>

            <div class="p-5">
              <h3 class="font-display text-2xl font-bold text-white leading-tight">${escapeHtml(vehicle.name)}</h3>
              <div class="mt-2">
                <span class="text-2xl font-extrabold text-gradient-purple">${formatRupiah(vehicle.price)}</span>
              </div>
              <div class="mt-4 pt-3 border-t border-white/10">
                ${slot.badgeHtml}
                ${slot.progressHtml}
              </div>
            </div>
          </div>

          <div class="px-5 pb-5">
            <button
              type="button"
              ${slot.isSoldOut ? 'disabled' : ''}
              data-vehicle-id="${escapeHtml(vehicle.id)}"
              class="order-vehicle-btn min-h-[44px] w-full py-3 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 ${
                slot.isSoldOut
                  ? 'bg-white/5 text-gray-500 border border-white/10 cursor-not-allowed'
                  : 'bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white shadow-lg shadow-purple-700/25 cursor-pointer'
              }"
            >
              ${
                slot.isSoldOut
                  ? 'Slot Penuh (Sold Out)'
                  : `<svg class="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028z"/></svg> Beli via Discord`
              }
            </button>
          </div>
        </div>`;
      })
      .join('');

    document.querySelectorAll('.order-vehicle-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vehicleId = btn.getAttribute('data-vehicle-id');
        if (vehicleId) openOrderModal(vehicleId);
      });
    });
  }

  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategory = btn.getAttribute('data-filter') || 'Semua';
      filterBtns.forEach((b) => {
        b.classList.remove('active');
        b.classList.add('text-gray-300');
      });
      btn.classList.add('active');
      btn.classList.remove('text-gray-300');
      renderVehicleCatalog();
    });
  });

  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value || '';
      renderVehicleCatalog();
    });
  }

  // =========================================================================
  // 6. MODAL KONFIRMASI ORDER DISCORD
  // =========================================================================
  const orderModal = document.getElementById('order-modal');
  const closeModalBtn = document.getElementById('close-modal-btn');
  const orderForm = document.getElementById('discord-order-form');
  const orderError = document.getElementById('order-error');

  let selectedVehicle = null;

  function openOrderModal(vehicleId) {
    const vehicles = Array.isArray(siteData.vehicles) ? siteData.vehicles : [];
    selectedVehicle = vehicles.find((v) => v.id === vehicleId) || null;
    if (!selectedVehicle || !orderModal) return;

    const slot = getSlotMeta(selectedVehicle);
    if (slot.isSoldOut) return;

    const imgEl = document.getElementById('modal-vehicle-image');
    if (imgEl) {
      imgEl.src = selectedVehicle.image || VEHICLE_FALLBACK_IMG;
      imgEl.alt = selectedVehicle.name;
    }

    document.getElementById('modal-vehicle-name').textContent = selectedVehicle.name;
    document.getElementById('modal-vehicle-category').textContent = selectedVehicle.category;
    document.getElementById('modal-vehicle-price').textContent = formatRupiah(selectedVehicle.price);

    const slotEl = document.getElementById('modal-vehicle-slot');
    slotEl.textContent = slot.modalText;
    slotEl.className = slot.modalClass;

    if (orderError) orderError.classList.add('hidden');

    orderModal.classList.add('open');
    orderModal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    const panel = orderModal.querySelector('.modal-panel');
    if (panel && window.Motion) {
      window.Motion.animate(
        panel,
        { opacity: [0, 1], scale: [0.94, 1], y: [14, 0] },
        { duration: 0.28, easing: window.Motion.spring ? window.Motion.spring({ stiffness: 320, damping: 26 }) : 'ease-out' }
      );
    }
  }

  function closeOrderModal() {
    if (!orderModal) return;
    orderModal.classList.remove('open');
    orderModal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  if (closeModalBtn) closeModalBtn.addEventListener('click', closeOrderModal);
  if (orderModal) {
    orderModal.addEventListener('click', (e) => {
      if (e.target === orderModal) closeOrderModal();
    });
  }

  if (orderForm) {
    orderForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!selectedVehicle) return;

      const ucpName = document.getElementById('ucp-name').value.trim();
      const characterName = document.getElementById('character-name').value.trim();

      if (orderError) orderError.classList.add('hidden');

      if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(ucpName)) {
        orderError.textContent = 'Nama Akun UCP minimal 3 karakter (huruf, angka, _, ., atau -).';
        orderError.classList.remove('hidden');
        return;
      }

      if (!/^[A-Za-z]+_[A-Za-z]+$/.test(characterName)) {
        orderError.textContent =
          'Nama Karakter (IC) wajib menggunakan format Firstname_Lastname (contoh: Alex_Mercer).';
        orderError.classList.remove('hidden');
        return;
      }

      const srvName = (siteData.server && siteData.server.name) || 'LogHorizon City';
      const discordUrl = (siteData.server && siteData.server.discordUrl) || 'https://discord.gg/GHypKuzwf';
      const loggedUser = currentDiscordSession && currentDiscordSession.discordUser;

      const orderLines = [
        `=== ORDER DONASI ${srvName.toUpperCase()} ===`,
        `Kendaraan : ${selectedVehicle.name} (${selectedVehicle.category})`,
        `Harga     : ${formatRupiah(selectedVehicle.price)}`,
        `Nama UCP  : ${ucpName}`,
        `Nama IC   : ${characterName}`,
      ];
      if (loggedUser) {
        orderLines.push(`Discord   : @${loggedUser.username} (ID: ${loggedUser.id})`);
      }
      orderLines.push('====================================');
      const formattedOrder = orderLines.join('\n');

      await copyToClipboard(
        formattedOrder,
        'Format order disalin! Mengarahkan ke Discord resmi...'
      );

      window.open(discordUrl, '_blank', 'noopener,noreferrer');
      closeOrderModal();
    });
  }

  // =========================================================================
  // 6A. KARIR INSTANSI LEGAL & IMPORT BADSIDE
  // =========================================================================
  function renderFactions() {
    const container = document.getElementById('factions-grid');
    if (!container) return;

    const discordUrl = (siteData.server && siteData.server.discordUrl) || 'https://discord.gg/GHypKuzwf';
    const factions = Array.isArray(siteData.factions) ? siteData.factions : [];

    const iconMap = {
      police: `<svg class="w-6 h-6 text-blue-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/></svg>`,
      government: `<svg class="w-6 h-6 text-amber-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11m16-11v11M8 14v3m4-3v3m4-3v3"/></svg>`,
      ems: `<svg class="w-6 h-6 text-rose-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"/></svg>`,
      transport: `<svg class="w-6 h-6 text-cyan-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"/></svg>`,
      mechanic: `<svg class="w-6 h-6 text-orange-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>`,
      restaurant: `<svg class="w-6 h-6 text-yellow-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 6v6m0 0v6m0-6h6m-6 0H6"/></svg>`,
      military: `<svg class="w-6 h-6 text-emerald-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"/></svg>`,
    };

    container.innerHTML = factions
      .map((f) => {
        const isOpen = (f.status || 'Open Recruitment').toLowerCase().includes('open');
        const statusBadge = isOpen
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
          : 'bg-rose-500/20 text-rose-300 border-rose-500/40';

        return `
        <div class="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4 w-full sm:w-[calc(50%-0.625rem)] lg:w-[calc(25%-0.9375rem)]">
          <div>
            <div class="flex items-center justify-between gap-2 mb-3">
              <div class="w-11 h-11 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                ${iconMap[f.icon] || iconMap.police}
              </div>
              <span class="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${statusBadge}">
                ${escapeHtml(f.status || 'Open Recruitment')}
              </span>
            </div>
            <h3 class="font-display text-xl font-bold text-white">${escapeHtml(f.name)}</h3>
            <p class="text-xs text-gray-400 mt-1.5 leading-relaxed">${escapeHtml(f.description)}</p>
            ${
              f.quota
                ? `<div class="mt-3 text-[11px] font-mono text-purple-300">Kuota: <strong class="text-white">${escapeHtml(
                    f.quota
                  )}</strong></div>`
                : ''
            }
          </div>

          <a
            href="${escapeHtml(discordUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="min-h-[44px] w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs transition-all ${
              isOpen
                ? 'bg-purple-600/25 hover:bg-purple-600/40 border border-purple-500/40 text-purple-200'
                : 'bg-white/5 border border-white/10 text-gray-500 pointer-events-none'
            }"
          >
            ${isOpen ? 'Daftar di Discord &rarr;' : 'Pendaftaran Ditutup'}
          </a>
        </div>`;
      })
      .join('');
  }

  function renderBadsideImport() {
    const container = document.getElementById('badside-import-card');
    if (!container) return;

    const discordUrl = (siteData.server && siteData.server.discordUrl) || 'https://discord.gg/GHypKuzwf';
    const b = siteData.badsideImport || {
      status: 'Open Import',
      title: 'Open Import Family & Badside',
      description:
        'LogHorizon City membuka pendaftaran dan import resmi untuk 4 jalur organisasi Badside.',
      tracks: ['Gangster', 'Motorcycle Club (MC)', 'Cartel', 'Mafia'],
    };

    const isOpen = (b.status || 'Open Import').toLowerCase().includes('open');
    const statusBadge = isOpen
      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
      : 'bg-gray-500/20 text-gray-300 border-gray-500/40';

    const tracksHtml = (b.tracks || [])
      .map(
        (t) =>
          `<span class="px-3.5 py-1.5 rounded-full text-xs font-bold tracking-wide bg-gradient-to-r from-rose-600/25 to-purple-600/25 border border-rose-500/40 text-rose-200">${escapeHtml(
            t
          )}</span>`
      )
      .join('');

    container.innerHTML = `
      <div class="glass-card rounded-2xl p-6 sm:p-8 border-rose-500/35 bg-gradient-to-r from-rose-950/35 via-[#11101e] to-purple-950/35">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div class="space-y-3">
            <div class="flex flex-wrap items-center gap-2.5">
              <span class="px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border ${statusBadge}">
                ${escapeHtml(b.status || 'Open Import')}
              </span>
              <span class="text-xs font-semibold uppercase tracking-widest text-purple-300">Badside Factions</span>
            </div>
            <h3 class="font-display text-2xl sm:text-3xl font-bold text-white">${escapeHtml(b.title)}</h3>
            <p class="text-xs sm:text-sm text-gray-300 max-w-2xl leading-relaxed">${escapeHtml(b.description)}</p>
            <div class="flex flex-wrap gap-2 pt-1">
              ${tracksHtml}
            </div>
          </div>

          <a
            href="${escapeHtml(discordUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="min-h-[48px] shrink-0 inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl font-bold text-sm transition-all ${
              isOpen
                ? 'bg-gradient-to-r from-rose-600 to-purple-600 hover:from-rose-500 hover:to-purple-500 text-white shadow-lg shadow-rose-700/25'
                : 'bg-white/5 border border-white/10 text-gray-500 pointer-events-none'
            }"
          >
            ${isOpen ? 'Ajukan Import di Discord &rarr;' : 'Import Sedang Tutup'}
          </a>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // 6B. GALERI SHOWCASE KOTA
  // =========================================================================
  function renderGallery() {
    const container = document.getElementById('gallery-grid');
    if (!container) return;

    const items = Array.isArray(siteData.gallery) ? siteData.gallery : [];
    container.innerHTML = items
      .map(
        (item) => `
      <div class="glass-card rounded-2xl overflow-hidden group">
        <div class="relative aspect-video w-full overflow-hidden bg-[radial-gradient(circle_at_center,_rgba(147,51,234,0.22)_0%,_#0b0a14_75%)]">
          <img
            src="${escapeHtml(item.image || VEHICLE_FALLBACK_IMG)}"
            onerror="this.onerror=null;this.src='${VEHICLE_FALLBACK_IMG}';"
            alt="${escapeHtml(item.title)}"
            loading="lazy"
            class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
          />
          <div class="absolute inset-0 bg-gradient-to-t from-[#07070d]/90 via-transparent to-transparent"></div>
        </div>
        <div class="p-4">
          <h3 class="font-bold text-white text-base">${escapeHtml(item.title)}</h3>
          <p class="text-xs text-gray-400 mt-1 leading-relaxed">${escapeHtml(item.caption)}</p>
        </div>
      </div>`
      )
      .join('');
  }

  // =========================================================================
  // 7. FAQ ACCORDION & STAFF
  // =========================================================================
  function renderFaq() {
    const container = document.getElementById('faq-accordion');
    if (!container) return;

    container.innerHTML = (siteData.faq || [])
      .map(
        (item) => `
      <div class="accordion-item glass-card rounded-2xl">
        <button type="button" class="accordion-trigger w-full flex items-center justify-between p-5 text-left font-semibold text-white cursor-pointer">
          <span>${escapeHtml(item.question)}</span>
          <svg class="accordion-chevron w-5 h-5 text-purple-400 transition-transform duration-300 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
        </button>
        <div class="accordion-content">
          <div class="accordion-inner px-5 pb-5 text-sm text-gray-400 leading-relaxed">
            ${escapeHtml(item.answer)}
          </div>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.accordion-trigger').forEach((trigger) => {
      trigger.addEventListener('click', () => {
        const item = trigger.closest('.accordion-item');
        if (!item) return;
        const isOpen = item.classList.contains('open');
        container.querySelectorAll('.accordion-item').forEach((el) => el.classList.remove('open'));
        if (!isOpen) item.classList.add('open');
      });
    });
  }

  function renderStaff() {
    const container = document.getElementById('staff-grid');
    if (!container) return;

    const colorMap = {
      purple: {
        grad: 'from-purple-600 to-indigo-600',
        text: 'text-purple-300',
        badge: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
      },
      indigo: {
        grad: 'from-indigo-500 to-cyan-500',
        text: 'text-indigo-300',
        badge: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
      },
      fuchsia: {
        grad: 'from-fuchsia-500 to-purple-600',
        text: 'text-fuchsia-300',
        badge: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/30',
      },
      amber: {
        grad: 'from-amber-500 to-rose-500',
        text: 'text-amber-300',
        badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
      },
      emerald: {
        grad: 'from-emerald-500 to-teal-600',
        text: 'text-emerald-300',
        badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      },
    };

    const staffList = Array.isArray(siteData.staff) ? siteData.staff : [];
    const discordUrl = (siteData.server && siteData.server.discordUrl) || 'https://discord.gg/GHypKuzwf';

    // Helper render avatar PP Discord dengan fallback inisial
    const renderAvatarBox = (member, theme, sizeClasses, innerRounded, textClass) => {
      const avatarUrl = member.discordId ? discordAvatars[String(member.discordId).trim()] : '';
      if (avatarUrl) {
        return `
        <div class="${sizeClasses} mx-auto rounded-full bg-gradient-to-br ${theme.grad} p-0.5 mb-4 overflow-hidden">
          <img
            src="${escapeHtml(avatarUrl)}"
            alt="${escapeHtml(member.name)}"
            onerror="this.style.display='none';this.nextElementSibling.style.display='flex';"
            class="w-full h-full rounded-full object-cover"
          />
          <div style="display:none" class="w-full h-full rounded-full bg-lh-card items-center justify-center font-display font-bold ${textClass}">
            ${escapeHtml(member.initials || 'LH')}
          </div>
        </div>`;
      }
      return `
      <div class="${sizeClasses} mx-auto rounded-2xl bg-gradient-to-br ${theme.grad} p-0.5 mb-4">
        <div class="w-full h-full ${innerRounded} bg-lh-card flex items-center justify-center font-display font-bold ${textClass}">
          ${escapeHtml(member.initials || 'LH')}
        </div>
      </div>`;
    };

    // Baris 1: FOUNDER (3 Kartu Sejajar)
    const founders = staffList.filter((m) => (m.division || '') === 'Founder');
    const foundersHtml = founders
      .map((member) => {
        const theme = colorMap[member.color] || colorMap.purple;
        return `
        <div class="glass-card h-full rounded-2xl p-6 text-center">
          ${renderAvatarBox(member, theme, 'w-20 h-20', 'rounded-[14px]', `text-2xl ${theme.text}`)}
          <span class="inline-block px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border ${theme.badge} mb-2">
            FOUNDER
          </span>
          <h3 class="font-bold text-lg text-white">${escapeHtml(member.name)}</h3>
          <p class="text-xs text-gray-400 mt-1">${escapeHtml(member.role || 'Founder LogHorizon City')}</p>
        </div>`;
      })
      .join('');

    // Baris 2: KEPALA DIVISI / MANAGEMENT (3 Kartu Sejajar)
    const defaultHeads = [
      { division: 'Developer', initials: 'OD', name: 'odyssia', role: 'Lead Developer', color: 'indigo', discordId: '' },
      { division: 'Admin', initials: 'AL', name: 'Allegrio', role: 'Head Admin', color: 'amber', discordId: '' },
      { division: 'Staff & Helper', initials: 'AB', name: 'Abbasta', role: 'Head Staff & Helper', color: 'emerald', discordId: '' },
    ];
    const divisionHeads =
      Array.isArray(siteData.divisionHeads) && siteData.divisionHeads.length > 0
        ? siteData.divisionHeads
        : defaultHeads;

    const headsHtml = divisionHeads
      .map((head) => {
        const theme = colorMap[head.color] || colorMap.indigo;
        return `
        <div class="glass-card h-full rounded-2xl p-6 text-center">
          <div class="text-[11px] font-bold tracking-[0.18em] text-gray-400 uppercase mb-3">Divisi ${escapeHtml(
            head.division
          )}</div>
          ${renderAvatarBox(head, theme, 'w-16 h-16', 'rounded-[14px]', `text-xl ${theme.text}`)}
          <span class="inline-block px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border ${theme.badge} mb-2">
            ${escapeHtml(head.role)}
          </span>
          <h3 class="font-bold text-lg text-white">${escapeHtml(head.name)}</h3>
        </div>`;
      })
      .join('');

    // Baris 3: DIVISI TIM & OPEN RECRUITMENT
    const extraMembers = staffList.filter((m) => (m.division || '') !== 'Founder');
    const coreDivisions = ['Developer', 'Admin', 'Staff & Helper'];

    const extraMemberCards = extraMembers
      .map((m) => {
        const theme = colorMap[m.color] || colorMap.purple;
        const mAvatarUrl = m.discordId ? discordAvatars[String(m.discordId).trim()] : '';
        const smallAvatarHtml = mAvatarUrl
          ? `<div class="w-12 h-12 rounded-full bg-gradient-to-br ${theme.grad} p-0.5 shrink-0 overflow-hidden">
               <img src="${escapeHtml(mAvatarUrl)}" alt="${escapeHtml(m.name)}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" class="w-full h-full rounded-full object-cover" />
               <div style="display:none" class="w-full h-full rounded-full bg-lh-card items-center justify-center font-display text-base font-bold ${theme.text}">${escapeHtml(m.initials || 'LH')}</div>
             </div>`
          : `<div class="w-12 h-12 rounded-xl bg-gradient-to-br ${theme.grad} p-0.5 shrink-0">
               <div class="w-full h-full rounded-[10px] bg-lh-card flex items-center justify-center font-display text-base font-bold ${theme.text}">${escapeHtml(m.initials || 'LH')}</div>
             </div>`;
        return `
        <div class="glass-card rounded-2xl p-5 flex items-center gap-4 text-left">
          ${smallAvatarHtml}
          <div class="min-w-0">
            <div class="text-[10px] font-bold uppercase tracking-wider text-gray-400">Divisi ${escapeHtml(
              m.division || 'Staff & Helper'
            )}</div>
            <h4 class="font-bold text-base text-white truncate">${escapeHtml(m.name)}</h4>
            <span class="inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${theme.badge}">
              ${escapeHtml(m.role || m.division)}
            </span>
          </div>
        </div>`;
      })
      .join('');

    const openRecruitmentCards = coreDivisions
      .filter((divName) => !extraMembers.some((m) => m.division === divName))
      .slice(0, 3)
      .map((divName) => {
        return `
        <div class="rounded-2xl h-full p-5 border-2 border-dashed border-purple-500/35 bg-purple-950/15 text-center flex flex-col justify-between gap-3">
          <div>
            <span class="text-[11px] font-bold tracking-[0.2em] text-purple-300 uppercase">Open Recruitment</span>
            <h4 class="font-bold text-base text-white mt-1">Divisi ${escapeHtml(divName)}</h4>
            <p class="text-xs text-gray-400 mt-1">Bergabunglah membantu perkembangan komunitas LogHorizon City.</p>
          </div>
          <a
            href="${escapeHtml(discordUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600/25 hover:bg-purple-600/40 border border-purple-500/40 text-xs font-bold text-purple-200 transition-all"
          >
            Daftar via Discord &rarr;
          </a>
        </div>`;
      })
      .join('');

    container.innerHTML = `
      <!-- BARIS 1: FOUNDER -->
      <div class="space-y-5">
        <div class="flex items-center justify-center gap-4">
          <span class="h-px w-10 sm:w-20 bg-gradient-to-r from-transparent to-purple-500/50"></span>
          <h3 class="font-display text-base sm:text-xl font-bold tracking-[0.22em] text-purple-300 uppercase">FOUNDER</h3>
          <span class="h-px w-10 sm:w-20 bg-gradient-to-l from-transparent to-purple-500/50"></span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-6">
          ${foundersHtml}
        </div>
      </div>

      <!-- BARIS 2: KEPALA DIVISI / MANAGEMENT -->
      <div class="space-y-5">
        <div class="flex items-center justify-center gap-4">
          <span class="h-px w-10 sm:w-20 bg-gradient-to-r from-transparent to-indigo-500/50"></span>
          <h3 class="font-display text-base sm:text-xl font-bold tracking-[0.22em] text-indigo-300 uppercase">KEPALA DIVISI</h3>
          <span class="h-px w-10 sm:w-20 bg-gradient-to-l from-transparent to-indigo-500/50"></span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-6">
          ${headsHtml}
        </div>
      </div>

      <!-- BARIS 3: DIVISI TIM & OPEN RECRUITMENT -->
      <div class="space-y-5">
        <div class="flex items-center justify-center gap-4">
          <span class="h-px w-10 sm:w-20 bg-gradient-to-r from-transparent to-emerald-500/50"></span>
          <h3 class="font-display text-base sm:text-xl font-bold tracking-[0.22em] text-emerald-300 uppercase">ANGGOTA TIM &amp; REKRUTMEN</h3>
          <span class="h-px w-10 sm:w-20 bg-gradient-to-l from-transparent to-emerald-500/50"></span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
          ${extraMemberCards}
          ${openRecruitmentCards}
        </div>
      </div>
    `;
  }

  // =========================================================================
  // 8. LENIS SMOOTH SCROLL, GSAP SCROLLTRIGGER, MOTION ONE & INIT
  // =========================================================================
  const yearEl = document.getElementById('current-year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  let lenisInstance = null;

  function initLenisAndGsap() {
    try {
      if (typeof window.Lenis === 'function') {
        lenisInstance = new window.Lenis({
          duration: 1.15,
          smoothWheel: true,
          touchMultiplier: 1.5,
        });

        if (window.gsap && window.ScrollTrigger) {
          window.gsap.registerPlugin(window.ScrollTrigger);
          lenisInstance.on('scroll', window.ScrollTrigger.update);
          window.gsap.ticker.add((time) => {
            lenisInstance.raf(time * 1000);
          });
          window.gsap.ticker.lagSmoothing(0);
        } else {
          const rafLoop = (time) => {
            lenisInstance.raf(time);
            requestAnimationFrame(rafLoop);
          };
          requestAnimationFrame(rafLoop);
        }
      }
    } catch (err) {
      console.warn('Lenis init skipped:', err);
    }

    // Smooth anchor navigation via Lenis / fallback
    document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
      anchor.addEventListener('click', (e) => {
        const href = anchor.getAttribute('href');
        if (!href || href === '#') return;
        const targetEl = document.querySelector(href);
        if (!targetEl) return;
        e.preventDefault();
        if (lenisInstance) {
          lenisInstance.scrollTo(targetEl, { offset: -84 });
        } else {
          targetEl.scrollIntoView({ behavior: 'smooth' });
        }
      });
    });

    // GSAP Hero Entrance & Ambient Parallax
    try {
      if (window.gsap) {
        window.gsap.from('.hero-anim', {
          y: 26,
          opacity: 0,
          scale: 0.97,
          duration: 0.75,
          stagger: 0.09,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        });

        if (window.ScrollTrigger) {
          window.gsap.to('.ambient-glow', {
            yPercent: -18,
            ease: 'none',
            scrollTrigger: {
              trigger: 'body',
              start: 'top top',
              end: 'bottom bottom',
              scrub: 1.2,
            },
          });
        }
      }
    } catch (err) {
      console.warn('GSAP hero init skipped:', err);
    }
  }

  function runScrollReveals() {
    try {
      if (!window.gsap || !window.ScrollTrigger) return;
      window.gsap.registerPlugin(window.ScrollTrigger);

      document.querySelectorAll('.reveal').forEach((el) => {
        window.gsap.from(el, {
          y: 24,
          opacity: 0,
          duration: 0.65,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: el,
            start: 'top 90%',
            once: true,
          },
        });
      });

      window.ScrollTrigger.refresh();
    } catch (err) {
      console.warn('GSAP scroll reveal skipped:', err);
    }
  }

  function initMotionMicroInteractions() {
    try {
      if (!window.Motion || !window.Motion.animate) return;
      const { animate, spring } = window.Motion;
      const springOpt = typeof spring === 'function' ? spring({ stiffness: 420, damping: 24 }) : 'ease-out';

      document.querySelectorAll('.motion-btn, .tab-btn, .filter-btn').forEach((el) => {
        el.addEventListener('mouseenter', () => {
          animate(el, { scale: 1.03 }, { duration: 0.2, easing: springOpt });
        });
        el.addEventListener('mouseleave', () => {
          animate(el, { scale: 1 }, { duration: 0.2, easing: springOpt });
        });
        el.addEventListener('mousedown', () => {
          animate(el, { scale: 0.96 }, { duration: 0.1 });
        });
        el.addEventListener('mouseup', () => {
          animate(el, { scale: 1.03 }, { duration: 0.15, easing: springOpt });
        });
      });
    } catch (err) {
      console.warn('Motion micro-interactions skipped:', err);
    }
  }

  async function bootstrapPortal() {
    try {
      initDiscordAuth();
    } catch (err) {
      console.warn('Discord auth init error:', err);
    }

    // Prioritas utama: muat & render data dinamis + status server tanpa bergantung pada library animasi
    await loadSiteData();
    fetchServerStatus();
    setInterval(fetchServerStatus, 30000);

    // Jalankan animasi secara terpisah agar tidak pernah memblokir render data
    initLenisAndGsap();
    initMotionMicroInteractions();
    runScrollReveals();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapPortal);
  } else {
    bootstrapPortal();
  }
})();
