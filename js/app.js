/**
 * LogHorizon City — Lightweight Vanilla JS Portal
 * Web Architecture & Powered by LogHorizon Studio (https://loghorizonstudio.web.id/)
 */

(() => {
  'use strict';

  const VEHICLE_FALLBACK_IMG = './assets/vehicle-placeholder.svg';
  const USER_SESSION_KEY = 'lh_user_session';
  const LEGACY_DISCORD_KEY = 'lhc_discord_session';
  const ADMIN_SESSION_KEY = 'lhc_admin_session';
  const FOUNDER_DISCORD_IDS = ['706661230835925042', '567958892399689758', '855444922958479400'];

  const EMBEDDED_DEFAULT_DATA = {
    server: {
      name: 'LogHorizon City',
      ip: '95.135.92.147',
      port: 5032,
      discordUrl: 'https://discord.gg/GHypKuzwf',
      heroVideoActive: true,
      heroVideoUrl: './assets/bg-hero.mp4',
    },
    announcement: {
      active: true,
      text: '🔥 SELAMAT DATANG DI LOGHORIZON CITY! Pemain baru dapat langsung mengklaim Starterpack Gratis di Bandara!',
      link: '#cara-main',
    },
    downloads: {
      pcClientUrl: 'https://sa-mp.mp/',
      androidLauncherUrl: 'https://play.google.com/store/apps/details?id=ru.unisamp_mobile.launcher',
      voicePluginUrl: 'https://github.com/CyberMor/sampvoice/releases',
    },
    joinSteps: [
      { step: '01', icon: 'discord', title: 'Wajib Gabung Discord Resmi', description: 'Bergabung ke server Discord resmi LogHorizon City.', ctaLabel: 'Gabung Discord', ctaUrl: 'https://discord.gg/GHypKuzwf' },
      { step: '02', icon: 'verify', title: 'Verifikasi Akun Discord', description: 'Lakukan verifikasi akun di channel verifikasi.' },
      { step: '03', icon: 'ucp', title: 'Daftar Akun UCP', description: 'Buat akun UCP lewat bot Discord untuk mendapat PIN.' },
      { step: '04', icon: 'connect', title: 'Buka SA-MP & Connect', description: 'Masukkan IP 95.135.92.147:5032 di PC atau Android.' },
      { step: '05', icon: 'starter', title: 'Klaim Starterpack Bandara', description: 'Buat karakter IC dan klaim Starterpack Gratis di Bandara.' },
    ],
    vehicles: [
      { id: 'infernus', name: 'Infernus', category: 'Super Car', price: 350000, sold: 0, maxSlot: 3, image: 'https://assets.open.mp/assets/images/vehiclePictures/Vehicle_411.jpg' },
      { id: 'turismo', name: 'Turismo', category: 'Super Car', price: 300000, sold: 0, maxSlot: 3, image: 'https://assets.open.mp/assets/images/vehiclePictures/Vehicle_451.jpg' },
      { id: 'bullet', name: 'Bullet', category: 'Super Car', price: 300000, sold: 0, maxSlot: 3, image: 'https://assets.open.mp/assets/images/vehiclePictures/Vehicle_541.jpg' },
      { id: 'sultan', name: 'Sultan', category: 'Kendaraan Darat', price: 150000, sold: 0, maxSlot: null, image: 'https://assets.open.mp/assets/images/vehiclePictures/Vehicle_560.jpg' },
      { id: 'nrg-500', name: 'NRG-500', category: 'Kendaraan Darat', price: 250000, sold: 0, maxSlot: 3, image: 'https://assets.open.mp/assets/images/vehiclePictures/Vehicle_522.jpg' },
      { id: 'maverick', name: 'Maverick', category: 'Air Vehicle', price: 350000, sold: 0, maxSlot: 3, image: 'https://assets.open.mp/assets/images/vehiclePictures/Vehicle_487.jpg' },
    ],
    rules: {
      cityRules: [
        { code: 'CR-01', title: 'Hormati Sesama Pemain & Staff', description: 'Dilarang berkata kasar/SARA di jalur OOC.' },
        { code: 'CR-02', title: 'Dilarang RMT (Real Money Trading)', description: 'Jual beli aset/uang in-game dengan uang asli berakibat Banned Permanen.' },
      ],
      criminalRules: [
        { code: 'KR-01', title: 'Roleplay Kriminal Wajar', description: 'Wajib memiliki alasan RP yang jelas sebelum melakukan tindakan kriminal.' },
      ],
      rpGlossary: [
        { title: 'RDM (Random Deathmatch)', description: 'Membunuh pemain lain tanpa alasan Roleplay yang jelas.' },
        { title: 'VDM (Vehicle Deathmatch)', description: 'Menabrak pemain lain secara sengaja menggunakan kendaraan.' },
        { title: 'MG (Metagaming)', description: 'Menggunakan informasi OOC (Discord/Stream) ke dalam situasi IC.' },
        { title: 'PG (Powergaming)', description: 'Melakukan aksi tidak masuk akal di dunia nyata atau memaksakan RP.' },
      ],
    },
    factions: [
      { id: 'police', icon: 'police', skinImage: 'https://assets.open.mp/assets/images/skins/280.png', name: 'Police (Kepolisian)', description: 'Menjaga keamanan, ketertiban, dan penegakan hukum kota.', status: 'Open Recruitment', quota: 'Terbuka' },
      { id: 'government', icon: 'government', skinImage: 'https://assets.open.mp/assets/images/skins/147.png', name: 'Government (Pemerintahan)', description: 'Mengatur kebijakan publik, perizinan, dan tata kelola kota.', status: 'Open Recruitment', quota: 'Terbuka' },
      { id: 'ems', icon: 'ems', skinImage: 'https://assets.open.mp/assets/images/skins/274.png', name: 'EMS (Medis & Rumah Sakit)', description: 'Layanan darurat medis, penyelamatan, dan kesehatan warga.', status: 'Open Recruitment', quota: 'Terbuka' },
      { id: 'transportation', icon: 'transport', skinImage: 'https://assets.open.mp/assets/images/skins/255.png', name: 'Transportation (Transportasi)', description: 'Mengoperasikan layanan angkutan umum dan logistik kota.', status: 'Open Recruitment', quota: 'Terbuka' },
      { id: 'bengkel', icon: 'mechanic', skinImage: 'https://assets.open.mp/assets/images/skins/50.png', name: 'Bengkel (Mekanik)', description: 'Layanan perbaikan, perawatan, dan modifikasi kendaraan warga.', status: 'Open Recruitment', quota: 'Terbuka' },
      { id: 'restaurant', icon: 'restaurant', skinImage: 'https://assets.open.mp/assets/images/skins/167.png', name: 'Restaurant (Restoran)', description: 'Menyediakan kebutuhan pangan, minuman, dan pusat kuliner kota.', status: 'Open Recruitment', quota: 'Terbuka' },
      { id: 'military', icon: 'military', skinImage: 'https://assets.open.mp/assets/images/skins/287.png', name: 'Military (Tentara / Militer)', description: 'Pertahanan wilayah, keamanan nasional, dan operasi taktis tingkat tinggi.', status: 'Open Recruitment', quota: 'Terbuka' },
    ],
    badsideImport: {
      status: 'Open Import',
      title: 'Open Import Family & Badside',
      description: 'LogHorizon City membuka pendaftaran dan import resmi untuk 4 jalur organisasi Badside.',
      tracks: ['Gangster', 'Motorcycle Club (MC)', 'Cartel', 'Mafia'],
    },
    gallery: [
      { title: 'Downtown Los Santos', caption: 'Pusat kota modern dan area aktivitas warga.', image: './assets/gallery-los-santos.jpg' },
      { title: 'Santa Maria Beach', caption: 'Kawasan pantai dan tempat bersantai warga.', image: './assets/gallery-santa-maria.jpg' },
      { title: 'Las Venturas Strip', caption: 'Distrik hiburan malam penuh lampu neon.', image: './assets/gallery-las-venturas.jpg' },
    ],
    faq: [
      { question: 'Apakah bisa bermain di HP Android dan PC?', answer: 'Ya! LogHorizon City mendukung Cross-Platform PC (SA-MP 0.3.DL) & Android (SA-MP Launcher).' },
      { question: 'Bagaimana cara daftar akun?', answer: 'Gabung Discord resmi, verifikasi akun, lalu buat UCP lewat bot pendaftaran.' },
    ],
    staff: [
      { initials: 'AL', division: 'Founder', role: 'Founder LogHorizon City', name: 'Allegrio', color: 'purple', discordId: '567958892399689758' },
      { initials: 'AB', division: 'Founder', role: 'Founder LogHorizon City', name: 'Abbasta', color: 'indigo', discordId: '855444922958479400' },
      { initials: 'OD', division: 'Founder', role: 'Founder LogHorizon City', name: 'odyssia', color: 'fuchsia', discordId: '706661230835925042' },
    ],
    divisionHeads: [],
    discordUsers: [],
  };

  let siteData = JSON.parse(JSON.stringify(EMBEDDED_DEFAULT_DATA));

  let discordAvatars = {};
  let currentDiscordSession = null;
  let activeCategory = 'Semua';
  let searchQuery = '';
  let selectedVehicle = null;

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

  const formatAiMarkdown = (str) => {
    const safe = escapeHtml(str);
    const lines = safe.split(/\r?\n/);
    return lines
      .map((line) => {
        const formatted = line.replace(/\*\*([^*\n]+)\*\*/g, '<strong class="text-white font-semibold">$1</strong>');
        const bulletMatch = formatted.match(/^\s*(?:\*|-|•)\s+(.*)$/);
        if (bulletMatch) {
          return `<div class="flex items-start gap-2 my-0.5"><span class="text-indigo-400 shrink-0">•</span><span>${bulletMatch[1]}</span></div>`;
        }
        return formatted;
      })
      .join('<br>')
      .replace(/(?:<br>){3,}/g, '<br><br>')
      .replace(/(?:<br>)+(<div class="flex)/g, '$1')
      .replace(/(<\/div>)(?:<br>)+/g, '$1');
  };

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
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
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
      showToast('Gagal menyalin otomatis.');
    }
  }

  // =========================================================================
  // 1. NAVBAR, MOBILE DRAWER & BACK-TO-TOP
  // =========================================================================
  function initNavigation() {
    const navbar = document.getElementById('navbar');
    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    const mobileMenu = document.getElementById('mobile-menu');
    const backToTopBtn = document.getElementById('back-to-top-btn');

    window.addEventListener('scroll', () => {
      if (navbar) navbar.classList.toggle('navbar-scrolled', window.scrollY > 24);
      if (backToTopBtn) {
        const show = window.scrollY > 400;
        backToTopBtn.classList.toggle('opacity-0', !show);
        backToTopBtn.classList.toggle('pointer-events-none', !show);
        backToTopBtn.classList.toggle('translate-y-3', !show);
      }
    });

    if (backToTopBtn) {
      backToTopBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    if (mobileMenuBtn && mobileMenu) {
      mobileMenuBtn.addEventListener('click', () => {
        mobileMenu.classList.toggle('hidden');
      });
      document.querySelectorAll('.mobile-nav-link').forEach((link) => {
        link.addEventListener('click', () => mobileMenu.classList.add('hidden'));
      });
    }

    const copyIpBtn = document.getElementById('copy-ip-btn');
    if (copyIpBtn) {
      copyIpBtn.addEventListener('click', () => {
        const ip = copyIpBtn.getAttribute('data-ip') || '95.135.92.147:5032';
        copyToClipboard(ip, `IP ${ip} berhasil disalin!`);
      });
    }

    const yearEl = document.getElementById('current-year');
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());
  }

  // =========================================================================
  // 2. CENTRALIZED AUTH STATE (lh_user_session)
  // =========================================================================
  function parseBase64UrlJson(b64url) {
    const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function syncAuthState() {
    if (window.location.hash && window.location.hash.startsWith('#discord_auth=')) {
      try {
        const payload = parseBase64UrlJson(window.location.hash.slice('#discord_auth='.length));
        if (payload && payload.discordUser) {
          localStorage.setItem(USER_SESSION_KEY, JSON.stringify(payload));
          localStorage.removeItem(LEGACY_DISCORD_KEY);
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
      const clean = params.toString();
      history.replaceState(null, '', window.location.pathname + (clean ? `?${clean}` : ''));
    }

    // Migrasi otomatis kunci lama jika ada
    if (!localStorage.getItem(USER_SESSION_KEY) && localStorage.getItem(LEGACY_DISCORD_KEY)) {
      localStorage.setItem(USER_SESSION_KEY, localStorage.getItem(LEGACY_DISCORD_KEY));
      localStorage.removeItem(LEGACY_DISCORD_KEY);
    }

    try {
      const raw = localStorage.getItem(USER_SESSION_KEY);
      currentDiscordSession = raw ? JSON.parse(raw) : null;
    } catch {
      currentDiscordSession = null;
    }

    updateAuthUI();

    const profileBtn = document.getElementById('discord-profile-btn');
    const profileDropdown = document.getElementById('discord-nav-dropdown');
    const logoutBtn = document.getElementById('discord-logout-btn');

    if (profileBtn && profileDropdown) {
      profileBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        profileDropdown.classList.toggle('hidden');
      });
      document.addEventListener('click', () => profileDropdown.classList.add('hidden'));
    }

    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        localStorage.removeItem(USER_SESSION_KEY);
        localStorage.removeItem(LEGACY_DISCORD_KEY);
        sessionStorage.removeItem(ADMIN_SESSION_KEY);
        window.location.reload();
      });
    }
  }

  function updateAuthUI() {
    const loginBtn = document.getElementById('discord-login-btn');
    const profileWrapper = document.getElementById('discord-profile-wrapper');
    const navAvatar = document.getElementById('discord-nav-avatar');
    const navName = document.getElementById('discord-nav-name');
    const adminLink = document.getElementById('discord-admin-link');
    const mobileLogin = document.getElementById('mobile-discord-login');
    const mobileAdmin = document.getElementById('mobile-discord-admin');

    const user = currentDiscordSession && currentDiscordSession.discordUser;
    const uid = user ? String(user.id) : '';
    const isAdmin = Boolean(
      user &&
        (currentDiscordSession.isAdmin ||
          user.role === 'admin' ||
          FOUNDER_DISCORD_IDS.includes(uid))
    );

    if (user) {
      if (loginBtn) loginBtn.remove();
      if (mobileLogin) mobileLogin.remove();
      if (profileWrapper) {
        profileWrapper.style.display = '';
        profileWrapper.classList.remove('hidden', '!hidden');
      }
      if (navAvatar) navAvatar.src = user.avatarUrl || './assets/logo-fallback.svg';
      if (navName) navName.textContent = user.displayName || user.username;
      if (adminLink) {
        adminLink.style.display = isAdmin ? '' : 'none';
        adminLink.classList.toggle('hidden', !isAdmin);
      }
      if (mobileAdmin) {
        mobileAdmin.style.display = isAdmin ? '' : 'none';
        mobileAdmin.classList.toggle('hidden', !isAdmin);
      }
    } else {
      if (profileWrapper) {
        profileWrapper.style.display = 'none';
        profileWrapper.classList.add('hidden');
      }
      if (adminLink) adminLink.classList.add('hidden');
      if (mobileAdmin) mobileAdmin.classList.add('hidden');
    }
  }

  function syncDiscordRoleFromSiteData() {
    if (!currentDiscordSession || !currentDiscordSession.discordUser) return;
    const uid = String(currentDiscordSession.discordUser.id);
    const matched = (siteData.discordUsers || []).find((u) => String(u.id) === uid);
    if (matched) {
      const isAdmin =
        matched.role === 'admin' ||
        FOUNDER_DISCORD_IDS.includes(uid) ||
        Boolean(currentDiscordSession.isAdmin && currentDiscordSession.cmsToken);
      if (currentDiscordSession.isAdmin !== isAdmin) {
        currentDiscordSession.isAdmin = isAdmin;
        currentDiscordSession.discordUser.role = isAdmin ? 'admin' : 'member';
        localStorage.setItem(USER_SESSION_KEY, JSON.stringify(currentDiscordSession));
        updateAuthUI();
      }
    }
  }

  // =========================================================================
  // 3. LOAD SITE DATA & LIVE STATUS
  // =========================================================================
  let lastCmsUpdatedAt = null;
  let hasLoadedFromD1 = false;

  function renderAllSiteSections() {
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

  async function loadSiteData(isLiveSync = false, forceRender = false) {
    try {
      const apiPromise = fetch(`/api/site-data?t=${Date.now()}`, { cache: 'no-store' });
      const requests = [apiPromise];
      if (!isLiveSync) {
        requests.push(fetch('/api/discord-avatars'));
      }

      const [dataRes, avatarsRes] = await Promise.allSettled(requests);

      let hasChanged = !isLiveSync || forceRender;

      let loadedValidData = false;

      if (dataRes.status === 'fulfilled' && dataRes.value.ok) {
        const json = await dataRes.value.json();
        if (json && typeof json === 'object' && Array.isArray(json.vehicles) && json.vehicles.length > 0) {
          loadedValidData = true;
          if (json._source === 'd1') {
            hasLoadedFromD1 = true;
          } else if (hasLoadedFromD1 && isLiveSync) {
            return;
          }

          const nextUpdatedAt = json._updatedAt || null;
          if (isLiveSync && !forceRender) {
            hasChanged = Boolean(nextUpdatedAt && nextUpdatedAt !== lastCmsUpdatedAt);
          }
          if (hasChanged) {
            siteData = { ...siteData, ...json };
            lastCmsUpdatedAt = nextUpdatedAt || lastCmsUpdatedAt;
          }
        }
      }

      if (!loadedValidData) {
        const statusCode = dataRes.status === 'fulfilled' ? dataRes.value.status : 'network_error';
        console.warn(`[/api/site-data] Lapis 1 gagal/kosong (status: ${statusCode}), mencoba Lapis 2 ./data/site-data.json...`);
        if (hasLoadedFromD1 && isLiveSync) {
          return;
        }
        let staticLoaded = false;
        try {
          const staticRes = await fetch(`./data/site-data.json?t=${Date.now()}`, { cache: 'no-store' });
          if (staticRes.ok) {
            const staticJson = await staticRes.json();
            if (staticJson && typeof staticJson === 'object' && Array.isArray(staticJson.vehicles) && staticJson.vehicles.length > 0) {
              siteData = { ...siteData, ...staticJson };
              hasChanged = true;
              staticLoaded = true;
            }
          }
        } catch (fallbackErr) {
          console.warn('Lapis 2 ./data/site-data.json gagal:', fallbackErr);
        }

        // Lapis 3: Embedded Failsafe Object di dalam js/app.js
        if (!staticLoaded) {
          console.warn('Menggunakan Lapis 3 EMBEDDED_DEFAULT_DATA.');
          siteData = JSON.parse(JSON.stringify(EMBEDDED_DEFAULT_DATA));
          hasChanged = true;
        }
      }

      if (avatarsRes && avatarsRes.status === 'fulfilled' && avatarsRes.value.ok) {
        const avJson = await avatarsRes.value.json();
        if (avJson && avJson.avatars) discordAvatars = avJson.avatars;
      }

      if (!hasChanged && isLiveSync) return;
    } catch (err) {
      console.warn('[/api/site-data] Kesalahan koneksi, menggunakan Lapis 3 failsafe:', err);
      if (hasLoadedFromD1 || isLiveSync) return;
      siteData = JSON.parse(JSON.stringify(EMBEDDED_DEFAULT_DATA));
    }

    renderAllSiteSections();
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

    if (navName) navName.textContent = name.toUpperCase();
    if (copyBtn) copyBtn.setAttribute('data-ip', ipPort);
    if (heroIpText) heroIpText.textContent = ipPort;
    if (directBtn) directBtn.setAttribute('href', `samp://${ipPort}`);

    const heroVideoEl = document.getElementById('hero-bg-video');
    const heroOverlayEl = document.getElementById('hero-video-overlay');
    const heroGradientEl = document.getElementById('hero-video-gradient');
    const muteBtn = document.getElementById('hero-mute-btn');
    const muteLabel = document.getElementById('hero-mute-label');
    if (heroVideoEl) {
      const videoUrl = (srv.heroVideoUrl || './assets/bg-hero.mp4').trim();
      if (srv.heroVideoActive !== false && videoUrl) {
        const currentAttr = heroVideoEl.getAttribute('src') || '';
        const sameBase = currentAttr && videoUrl.split('?')[0] === currentAttr.split('?')[0];
        if (!sameBase && currentAttr !== videoUrl) {
          heroVideoEl.src = videoUrl;
        }
        heroVideoEl.muted = true;
        heroVideoEl.defaultMuted = true;
        heroVideoEl.setAttribute('playsinline', '');
        heroVideoEl.setAttribute('webkit-playsinline', '');
        heroVideoEl.classList.remove('hidden');
        if (heroOverlayEl) heroOverlayEl.classList.remove('hidden');
        if (heroGradientEl) heroGradientEl.classList.remove('hidden');
        if (muteBtn) muteBtn.classList.remove('hidden');

        const tryPlay = () => {
          heroVideoEl.muted = true;
          return heroVideoEl.play();
        };

        tryPlay().catch(() => {
          const resumeOnInteract = () => {
            tryPlay().catch(() => {});
            document.removeEventListener('touchstart', resumeOnInteract);
            document.removeEventListener('click', resumeOnInteract);
          };
          document.addEventListener('touchstart', resumeOnInteract, { once: true, passive: true });
          document.addEventListener('click', resumeOnInteract, { once: true });
        });
      } else {
        heroVideoEl.pause();
        heroVideoEl.classList.add('hidden');
        if (heroOverlayEl) heroOverlayEl.classList.add('hidden');
        if (heroGradientEl) heroGradientEl.classList.add('hidden');
        if (muteBtn) muteBtn.classList.add('hidden');
      }
      if (muteBtn && !muteBtn.dataset.bound) {
        muteBtn.dataset.bound = '1';
        muteBtn.addEventListener('click', () => {
          heroVideoEl.muted = !heroVideoEl.muted;
          if (muteLabel) muteLabel.textContent = heroVideoEl.muted ? 'Unmute Video' : 'Mute Video';
        });
      }
    }

    document.querySelectorAll('.discord-link').forEach((el) => el.setAttribute('href', discordUrl));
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
        heroEl.classList.remove('pt-14', 'md:pt-20');
        heroEl.classList.add('pt-28', 'md:pt-32');
      }
      return;
    }

    textEl.textContent = ann.text;
    linkEl.setAttribute('href', ann.link || '#cara-main');
    bar.classList.remove('hidden');
    if (heroEl) {
      heroEl.classList.remove('pt-28', 'md:pt-32');
      heroEl.classList.add('pt-14', 'md:pt-20');
    }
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
    const timer = setTimeout(() => controller.abort(), 8500);

    try {
      const res = await fetch('/api/status', { cache: 'no-store', signal: controller.signal });
      clearTimeout(timer);

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) throw new Error('Invalid response');

      const data = await res.json();
      if (data.online) {
        dot.className = 'relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500';
        ring.className = 'animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75';
        label.textContent = 'SERVER ONLINE';
        label.className = 'font-semibold text-emerald-400 uppercase tracking-wider';
        playersEl.textContent = `${data.players} / ${data.maxPlayers} Pemain`;
        if (pingEl) pingEl.textContent = data.ping !== null ? `${data.ping} ms` : 'Online';
      } else {
        throw new Error('Server offline');
      }
    } catch {
      clearTimeout(timer);
      dot.className = 'relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500';
      ring.className = 'hidden';
      label.textContent = `SERVER OFFLINE • ${ipPort}`;
      label.className = 'font-semibold text-rose-400 uppercase tracking-wider';
      playersEl.textContent = '0 / 0 Pemain';
      if (pingEl) pingEl.textContent = 'Offline';
    }
  }

  // =========================================================================
  // 4. RENDER SECTIONS
  // =========================================================================
  function renderJoinSteps() {
    const container = document.getElementById('quick-start-grid');
    if (!container) return;

    const discordUrl = (siteData.server && siteData.server.discordUrl) || 'https://discord.gg/GHypKuzwf';
    const steps = Array.isArray(siteData.joinSteps) ? siteData.joinSteps : [];

    container.innerHTML = steps
      .map((item, idx) => {
        const cta = item.ctaLabel
          ? `<a href="${escapeHtml(item.ctaUrl || discordUrl)}" target="_blank" rel="noopener noreferrer" class="mt-4 min-h-[40px] inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-xs font-bold text-indigo-200 transition-colors">${escapeHtml(item.ctaLabel)} &rarr;</a>`
          : '';
        return `
        <div class="pro-card h-full rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <span class="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-indigo-600/20 border border-indigo-500/30 font-display font-bold text-base text-indigo-300 mb-3">
              ${escapeHtml(item.step || String(idx + 1).padStart(2, '0'))}
            </span>
            <h3 class="font-bold text-white text-sm sm:text-base mb-1.5">${escapeHtml(item.title)}</h3>
            <p class="text-xs text-zinc-400 leading-relaxed">${escapeHtml(item.description)}</p>
          </div>
          ${cta}
        </div>`;
      })
      .join('');
  }

  function renderRules() {
    const rules = siteData.rules || {};
    const cityEl = document.getElementById('tab-city-rules');
    const crimEl = document.getElementById('tab-kriminal');
    const glossEl = document.getElementById('tab-kamus-rp');

    if (cityEl) {
      cityEl.innerHTML = (rules.cityRules || [])
        .map(
          (r, i) => `
        <div class="flex items-start gap-3.5 p-4 rounded-xl bg-black/30 border border-white/5">
          <span class="px-2.5 py-1 rounded-lg bg-indigo-600/20 text-indigo-300 font-mono text-xs font-bold shrink-0">${escapeHtml(r.code || String(i + 1).padStart(2, '0'))}</span>
          <div>
            <h4 class="font-bold text-white text-sm sm:text-base">${escapeHtml(r.title)}</h4>
            <p class="text-xs sm:text-sm text-zinc-400 mt-1">${escapeHtml(r.description)}</p>
          </div>
        </div>`
        )
        .join('');
    }

    if (crimEl) {
      crimEl.innerHTML = (rules.criminalRules || [])
        .map(
          (r, i) => `
        <div class="flex items-start gap-3.5 p-4 rounded-xl bg-black/30 border border-white/5">
          <span class="px-2.5 py-1 rounded-lg bg-rose-600/20 text-rose-300 font-mono text-xs font-bold shrink-0">${escapeHtml(r.code || `KR-0${i + 1}`)}</span>
          <div>
            <h4 class="font-bold text-white text-sm sm:text-base">${escapeHtml(r.title)}</h4>
            <p class="text-xs sm:text-sm text-zinc-400 mt-1">${escapeHtml(r.description)}</p>
          </div>
        </div>`
        )
        .join('');
    }

    if (glossEl) {
      const list = rules.rpGlossary || [];
      glossEl.innerHTML = list
        .map(
          (r, i) => `
        <div class="p-4 rounded-xl bg-black/30 border border-white/5 ${i === list.length - 1 && list.length % 2 === 1 ? 'md:col-span-2' : ''}">
          <h4 class="font-bold text-indigo-300 text-sm sm:text-base">${escapeHtml(r.title)}</h4>
          <p class="text-xs sm:text-sm text-zinc-400 mt-1">${escapeHtml(r.description)}</p>
        </div>`
        )
        .join('');
    }

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        document.querySelectorAll('.tab-btn').forEach((b) => {
          b.classList.remove('active');
          b.classList.add('text-zinc-300');
        });
        btn.classList.add('active');
        btn.classList.remove('text-zinc-300');
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${target}`));
      });
    });
  }

  function getSlotMeta(vehicle) {
    const sold = Number(vehicle.sold) || 0;
    const maxSlot = vehicle.maxSlot;
    if (maxSlot === null || maxSlot === undefined || maxSlot === '') {
      return {
        isSoldOut: false,
        badgeHtml: `<span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">UNLIMITED SLOT</span>`,
        modalText: 'UNLIMITED SLOT',
        progressHtml: '',
      };
    }

    const maxNum = Number(maxSlot);
    const isSoldOut = sold >= maxNum;
    const pct = Math.min(100, Math.round((sold / maxNum) * 100));

    if (isSoldOut) {
      return {
        isSoldOut: true,
        badgeHtml: `<span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-bold uppercase bg-rose-500/20 text-rose-400 border border-rose-500/40">SOLD OUT (${sold}/${maxNum})</span>`,
        modalText: `SOLD OUT (${sold}/${maxNum})`,
        progressHtml: `<div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mt-2"><div class="h-full bg-rose-500" style="width:100%"></div></div>`,
      };
    }

    return {
      isSoldOut: false,
      badgeHtml: `<span class="text-[11px] font-bold uppercase text-indigo-300">TERISI: ${sold}/${maxNum} SLOT</span>`,
      modalText: `TERISI: ${sold}/${maxNum} SLOT`,
      progressHtml: `<div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mt-2"><div class="h-full bg-indigo-500" style="width:${pct}%"></div></div>`,
    };
  }

  const VEHICLE_SPECS_MAP = {
    infernus: 'Top Speed: 221 km/h • AWD',
    turismo: 'Top Speed: 215 km/h • RWD',
    bullet: 'Top Speed: 203 km/h • RWD',
    banshee: 'Top Speed: 201 km/h • RWD',
    cheetah: 'Top Speed: 192 km/h • RWD',
    'super gt': 'Top Speed: 179 km/h • RWD',
    'zr-350': 'Top Speed: 186 km/h • RWD',
    'hotring racer': 'Top Speed: 214 km/h • RWD',
    comet: 'Top Speed: 184 km/h • AWD',
    buffalo: 'Top Speed: 186 km/h • RWD',
    sultan: 'Top Speed: 169 km/h • AWD',
    elegy: 'Top Speed: 178 km/h • RWD',
    jester: 'Top Speed: 177 km/h • FWD',
    flash: 'Top Speed: 165 km/h • FWD',
    'nrg-500': 'Top Speed: 176 km/h • Sport Bike',
    'fcr-900': 'Top Speed: 164 km/h • Sport Bike',
    'pcj-600': 'Top Speed: 160 km/h • Street Bike',
    'bf-400': 'Top Speed: 158 km/h • Street Bike',
    sanchez: 'Top Speed: 145 km/h • Offroad',
    huntley: 'Top Speed: 158 km/h • AWD SUV',
    rancher: 'Top Speed: 140 km/h • 4x4 SUV',
    sandking: 'Top Speed: 176 km/h • 4x4 Offroad',
    patriot: 'Top Speed: 157 km/h • 4x4 Tactical',
    mesa: 'Top Speed: 140 km/h • 4x4 Offroad',
    maverick: 'Top Speed: 160 km/h • Helicopter',
    sparrow: 'Top Speed: 148 km/h • Helicopter',
    shamal: 'Top Speed: 270 km/h • Private Jet',
    dodo: 'Top Speed: 165 km/h • Prop Plane',
    jetmax: 'Top Speed: 180 km/h • Speedboat',
    speeder: 'Top Speed: 158 km/h • Speedboat',
    squalo: 'Top Speed: 190 km/h • Racing Boat',
    tropic: 'Top Speed: 132 km/h • Yacht',
  };

  function getVehicleSpecLabel(vehicle) {
    if (vehicle.specs) return String(vehicle.specs);
    const key = String(vehicle.name || '').toLowerCase().trim();
    if (VEHICLE_SPECS_MAP[key]) return VEHICLE_SPECS_MAP[key];
    for (const [nameKey, spec] of Object.entries(VEHICLE_SPECS_MAP)) {
      if (key.includes(nameKey)) return spec;
    }
    if (vehicle.category === 'Air Vehicle') return 'Top Speed: 175 km/h • Aviation';
    if (vehicle.category === 'Boats') return 'Top Speed: 160 km/h • Marine';
    if (vehicle.category === 'SUV & Offroad') return 'Top Speed: 155 km/h • 4x4';
    return 'Top Speed: 185 km/h • Street';
  }

  function renderVehicleCatalog() {
    const grid = document.getElementById('donation-grid');
    const emptyEl = document.getElementById('catalog-empty');
    if (!grid) return;

    const vehicles = Array.isArray(siteData.vehicles) ? siteData.vehicles : [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = vehicles.filter((v) => {
      const matchCat = activeCategory === 'Semua' || v.category === activeCategory;
      const matchSearch = !q || String(v.name).toLowerCase().includes(q);
      return matchCat && matchSearch;
    });

    if (filtered.length === 0) {
      grid.innerHTML = '';
      if (emptyEl) emptyEl.classList.remove('hidden');
      return;
    }

    if (emptyEl) emptyEl.classList.add('hidden');

    grid.innerHTML = filtered
      .map((v) => {
        const slot = getSlotMeta(v);
        const specText = getVehicleSpecLabel(v);
        return `
        <div class="pro-card h-full rounded-2xl overflow-hidden flex flex-col justify-between group ${slot.isSoldOut ? 'opacity-75' : ''}">
          <div>
            <div class="relative aspect-video w-full overflow-hidden bg-[#0d0d10]">
              <img
                src="${escapeHtml(v.image || VEHICLE_FALLBACK_IMG)}"
                onerror="this.onerror=null;this.src='${VEHICLE_FALLBACK_IMG}';"
                alt="${escapeHtml(v.name)}"
                loading="lazy"
                class="w-full h-full object-contain p-4 transition-transform duration-300 group-hover:scale-105"
              />
              <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-black/70 text-indigo-300 border border-white/10">
                ${escapeHtml(v.category)}
              </span>
            </div>
            <div class="p-5">
              <h3 class="font-display text-xl font-bold text-white">${escapeHtml(v.name)}</h3>
              <div class="inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-0.5 rounded-md bg-white/[0.04] border border-white/10 text-[11px] font-mono text-zinc-300">
                <svg class="w-3 h-3 text-indigo-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
                <span>${escapeHtml(specText)}</span>
              </div>
              <div class="text-2xl font-extrabold text-indigo-300 mt-2">${formatRupiah(v.price)}</div>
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
              data-vehicle-id="${escapeHtml(v.id)}"
              class="order-vehicle-btn min-h-[44px] w-full py-2.5 rounded-xl font-bold text-sm transition-colors ${
                slot.isSoldOut
                  ? 'bg-white/5 text-zinc-500 border border-white/10 cursor-not-allowed'
                  : 'bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer'
              }"
            >
              ${slot.isSoldOut ? 'Slot Penuh' : 'Beli via Discord'}
            </button>
          </div>
        </div>`;
      })
      .join('');

    grid.querySelectorAll('.order-vehicle-btn').forEach((btn) => {
      btn.addEventListener('click', () => openOrderModal(btn.getAttribute('data-vehicle-id')));
    });
  }

  function initCatalogControls() {
    document.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.getAttribute('data-filter') || 'Semua';
        document.querySelectorAll('.filter-btn').forEach((b) => {
          b.classList.remove('active');
          b.classList.add('text-zinc-300');
        });
        btn.classList.add('active');
        btn.classList.remove('text-zinc-300');
        renderVehicleCatalog();
      });
    });

    const searchInput = document.getElementById('catalog-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value || '';
        renderVehicleCatalog();
      });
    }
  }

  function openOrderModal(vehicleId) {
    const vehicles = Array.isArray(siteData.vehicles) ? siteData.vehicles : [];
    selectedVehicle = vehicles.find((v) => v.id === vehicleId) || null;
    const modal = document.getElementById('order-modal');
    if (!selectedVehicle || !modal) return;

    const slot = getSlotMeta(selectedVehicle);
    if (slot.isSoldOut) return;

    document.getElementById('modal-vehicle-image').src = selectedVehicle.image || VEHICLE_FALLBACK_IMG;
    document.getElementById('modal-vehicle-name').textContent = selectedVehicle.name;
    document.getElementById('modal-vehicle-category').textContent = selectedVehicle.category;
    document.getElementById('modal-vehicle-price').textContent = formatRupiah(selectedVehicle.price);
    document.getElementById('modal-vehicle-slot').textContent = slot.modalText;
    document.getElementById('order-error').classList.add('hidden');

    const autofillEl = document.getElementById('modal-discord-autofill');
    const loggedUser = currentDiscordSession && currentDiscordSession.discordUser;
    if (autofillEl) {
      if (loggedUser) {
        autofillEl.textContent = `Akun Discord terdeteksi: @${loggedUser.username} (otomatis disertakan dalam tiket)`;
        autofillEl.classList.remove('hidden');
      } else {
        autofillEl.classList.add('hidden');
      }
    }

    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function initOrderModal() {
    const modal = document.getElementById('order-modal');
    const closeBtn = document.getElementById('close-modal-btn');
    const form = document.getElementById('discord-order-form');
    const errorEl = document.getElementById('order-error');

    const closeModal = () => {
      if (!modal) return;
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
      });
    }

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!selectedVehicle) return;

        const ucpName = document.getElementById('ucp-name').value.trim();
        const characterName = document.getElementById('character-name').value.trim();
        errorEl.classList.add('hidden');

        if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(ucpName)) {
          errorEl.textContent = 'Nama Akun UCP minimal 3 karakter.';
          errorEl.classList.remove('hidden');
          return;
        }
        if (!/^[A-Za-z]+_[A-Za-z]+$/.test(characterName)) {
          errorEl.textContent = 'Nama Karakter (IC) wajib format Firstname_Lastname.';
          errorEl.classList.remove('hidden');
          return;
        }

        const srvName = (siteData.server && siteData.server.name) || 'LogHorizon City';
        const discordUrl = (siteData.server && siteData.server.discordUrl) || 'https://discord.gg/GHypKuzwf';
        const loggedUser = currentDiscordSession && currentDiscordSession.discordUser;

        const lines = [
          `=== ORDER DONASI ${srvName.toUpperCase()} ===`,
          `Kendaraan : ${selectedVehicle.name} (${selectedVehicle.category})`,
          `Harga     : ${formatRupiah(selectedVehicle.price)}`,
          `Nama UCP  : ${ucpName}`,
          `Nama IC   : ${characterName}`,
        ];
        if (loggedUser) lines.push(`Discord   : @${loggedUser.username} (ID: ${loggedUser.id})`);
        lines.push('====================================');

        await copyToClipboard(lines.join('\n'), 'Format order disalin! Membuka Discord...');
        window.open(discordUrl, '_blank', 'noopener,noreferrer');
        closeModal();
      });
    }
  }

  const DEFAULT_FACTION_SKINS = {
    police: 'https://assets.open.mp/assets/images/skins/280.png',
    government: 'https://assets.open.mp/assets/images/skins/147.png',
    ems: 'https://assets.open.mp/assets/images/skins/274.png',
    transportation: 'https://assets.open.mp/assets/images/skins/255.png',
    bengkel: 'https://assets.open.mp/assets/images/skins/50.png',
    restaurant: 'https://assets.open.mp/assets/images/skins/167.png',
    military: 'https://assets.open.mp/assets/images/skins/287.png',
  };

  function renderFactions() {
    const container = document.getElementById('factions-grid');
    if (!container) return;

    const discordUrl = (siteData.server && siteData.server.discordUrl) || 'https://discord.gg/GHypKuzwf';
    const factions = Array.isArray(siteData.factions) ? siteData.factions : [];

    container.innerHTML = factions
      .map((f) => {
        const isOpen = (f.status || 'Open Recruitment').toLowerCase().includes('open');
        const skinUrl = f.skinImage || DEFAULT_FACTION_SKINS[String(f.id || '').toLowerCase()] || '';
        return `
        <div class="pro-card rounded-2xl p-5 flex flex-col justify-between gap-4 w-full sm:w-[calc(50%-0.625rem)] lg:w-[calc(25%-0.9375rem)]">
          <div>
            <div class="flex items-center justify-between gap-2 mb-3">
              <span class="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border ${
                isOpen ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              }">${escapeHtml(f.status || 'Open Recruitment')}</span>
              ${f.quota ? `<span class="text-[11px] font-mono text-zinc-400">${escapeHtml(f.quota)}</span>` : ''}
            </div>
            <div class="flex items-center gap-3 mb-2">
              <div class="w-12 h-14 rounded-xl bg-[#0d0d12] border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                ${
                  skinUrl
                    ? `<img src="${escapeHtml(skinUrl)}" alt="${escapeHtml(f.name)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" class="w-full h-full object-contain p-0.5" /><span style="display:none" class="w-full h-full items-center justify-center text-indigo-400"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg></span>`
                    : `<span class="text-indigo-400"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg></span>`
                }
              </div>
              <h3 class="font-display text-lg font-bold text-white leading-tight">${escapeHtml(f.name)}</h3>
            </div>
            <p class="text-xs text-zinc-400 mt-1 leading-relaxed">${escapeHtml(f.description)}</p>
          </div>
          <a
            href="${escapeHtml(discordUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="min-h-[44px] w-full inline-flex items-center justify-center rounded-xl font-bold text-xs transition-colors ${
              isOpen ? 'bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-indigo-200' : 'bg-white/5 text-zinc-500 pointer-events-none'
            }"
          >${isOpen ? 'Daftar di Discord' : 'Tutup'}</a>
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
      description: 'Pendaftaran resmi organisasi Badside LogHorizon City.',
      tracks: ['Gangster', 'Motorcycle Club (MC)', 'Cartel', 'Mafia'],
    };

    const isOpen = (b.status || 'Open Import').toLowerCase().includes('open');
    const pills = (b.tracks || [])
      .map((t) => `<span class="px-3 py-1 rounded-full text-xs font-bold bg-rose-500/15 border border-rose-500/35 text-rose-200">${escapeHtml(t)}</span>`)
      .join('');

    container.innerHTML = `
      <div class="pro-card rounded-2xl p-6 border-rose-500/30 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div class="space-y-3">
          <span class="inline-block px-3 py-1 rounded-full text-[11px] font-bold uppercase border ${
            isOpen ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-zinc-500/20 text-zinc-300 border-zinc-500/40'
          }">${escapeHtml(b.status || 'Open Import')}</span>
          <h3 class="font-display text-2xl font-bold text-white">${escapeHtml(b.title)}</h3>
          <p class="text-xs sm:text-sm text-zinc-400 max-w-2xl">${escapeHtml(b.description)}</p>
          <div class="flex flex-wrap gap-2">${pills}</div>
        </div>
        <a
          href="${escapeHtml(discordUrl)}"
          target="_blank"
          rel="noopener noreferrer"
          class="min-h-[44px] shrink-0 inline-flex items-center justify-center px-6 py-2.5 rounded-xl font-bold text-sm transition-colors ${
            isOpen ? 'bg-rose-600 hover:bg-rose-500 text-white' : 'bg-white/5 text-zinc-500 pointer-events-none'
          }"
        >${isOpen ? 'Ajukan Import di Discord' : 'Import Tutup'}</a>
      </div>`;
  }

  function renderGallery() {
    const container = document.getElementById('gallery-grid');
    if (!container) return;

    const items = Array.isArray(siteData.gallery) ? siteData.gallery : [];
    container.innerHTML = items
      .map(
        (item) => `
      <div class="pro-card rounded-2xl overflow-hidden group">
        <div class="relative aspect-video w-full overflow-hidden bg-[#0d0d10]">
          <img
            src="${escapeHtml(item.image || VEHICLE_FALLBACK_IMG)}"
            onerror="this.onerror=null;this.src='${VEHICLE_FALLBACK_IMG}';"
            alt="${escapeHtml(item.title)}"
            loading="lazy"
            class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        </div>
        <div class="p-4">
          <h3 class="font-bold text-white text-sm sm:text-base">${escapeHtml(item.title)}</h3>
          <p class="text-xs text-zinc-400 mt-1">${escapeHtml(item.caption)}</p>
        </div>
      </div>`
      )
      .join('');
  }

  function renderFaq() {
    const container = document.getElementById('faq-accordion');
    if (!container) return;

    container.innerHTML = (siteData.faq || [])
      .map(
        (item) => `
      <div class="accordion-item pro-card rounded-2xl">
        <button type="button" class="accordion-trigger w-full flex items-center justify-between p-5 text-left font-semibold text-sm sm:text-base text-white cursor-pointer">
          <span>${escapeHtml(item.question)}</span>
          <svg class="accordion-chevron w-5 h-5 text-indigo-400 transition-transform duration-200 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
        </button>
        <div class="accordion-content">
          <div class="accordion-inner px-5 pb-5 text-xs sm:text-sm text-zinc-400 leading-relaxed">${escapeHtml(item.answer)}</div>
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

    const staffList = Array.isArray(siteData.staff) ? siteData.staff : [];
    const discordUrl = (siteData.server && siteData.server.discordUrl) || 'https://discord.gg/GHypKuzwf';

    const renderAvatar = (member, sizeClass) => {
      const avatarUrl = member.discordId ? discordAvatars[String(member.discordId).trim()] : '';
      if (avatarUrl) {
        return `
        <div class="${sizeClass} mx-auto rounded-full border-2 border-indigo-500/50 mb-3.5 overflow-hidden bg-[#18181b]">
          <img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(member.name)}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" class="w-full h-full object-cover" />
          <div style="display:none" class="w-full h-full items-center justify-center font-display text-lg font-bold text-indigo-300">${escapeHtml(member.initials || 'LH')}</div>
        </div>`;
      }
      return `
      <div class="${sizeClass} mx-auto rounded-full border border-indigo-500/40 bg-indigo-500/10 mb-3.5 flex items-center justify-center font-display text-lg font-bold text-indigo-300">
        ${escapeHtml(member.initials || 'LH')}
      </div>`;
    };

    const founders = staffList.filter((m) => m.division === 'Founder');
    const foundersHtml = founders
      .map(
        (m) => `
      <div class="pro-card h-full rounded-2xl p-6 text-center">
        ${renderAvatar(m, 'w-16 h-16')}
        <span class="inline-block px-3 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 mb-2">FOUNDER</span>
        <h3 class="font-bold text-base text-white">${escapeHtml(m.name)}</h3>
        <p class="text-xs text-zinc-400 mt-1">${escapeHtml(m.role || 'Founder LogHorizon City')}</p>
      </div>`
      )
      .join('');

    const defaultHeadSlots = [
      { division: 'Developer', role: 'Lead Developer' },
      { division: 'Admin', role: 'Head Admin' },
      { division: 'Staff & Helper', role: 'Head Staff & Helper' },
    ];
    const configuredHeads = Array.isArray(siteData.divisionHeads) ? siteData.divisionHeads : [];

    const headsHtml = defaultHeadSlots
      .map((slot) => {
        const assigned = configuredHeads.find(
          (h) =>
            h &&
            h.name &&
            h.name.trim() !== '' &&
            h.name.trim().toLowerCase() !== 'open recruitment' &&
            (h.division === slot.division || h.role === slot.role)
        );
        if (assigned) {
          return `
      <div class="pro-card h-full rounded-2xl p-6 text-center">
        <div class="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-3">Divisi ${escapeHtml(assigned.division || slot.division)}</div>
        ${renderAvatar(assigned, 'w-14 h-14')}
        <span class="inline-block px-3 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white/5 text-zinc-200 border border-white/15 mb-1.5">${escapeHtml(assigned.role || slot.role)}</span>
        <h3 class="font-bold text-base text-white">${escapeHtml(assigned.name)}</h3>
      </div>`;
        }
        return `
      <div class="rounded-2xl h-full p-6 border-2 border-dashed border-white/15 bg-[#111114]/60 text-center flex flex-col justify-between gap-4">
        <div>
          <div class="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-2">Divisi ${escapeHtml(slot.division)}</div>
          <span class="inline-block px-3 py-1 rounded-full text-[10px] font-bold tracking-widest text-emerald-300 bg-emerald-500/15 border border-emerald-500/35 uppercase mb-2">OPEN RECRUITMENT</span>
          <h3 class="font-bold text-base text-white">${escapeHtml(slot.role)}</h3>
        </div>
        <a href="${escapeHtml(discordUrl)}" target="_blank" rel="noopener noreferrer" class="min-h-[42px] inline-flex items-center justify-center px-4 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-xs font-bold text-indigo-200 transition-colors">
          Daftar via Discord
        </a>
      </div>`;
      })
      .join('');

    const headsSectionHtml = `
      <div class="space-y-4">
        <h3 class="text-center font-display text-sm font-bold tracking-[0.22em] text-zinc-400 uppercase">KEPALA DIVISI</h3>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-5">${headsHtml}</div>
      </div>`;

    const extraMembers = staffList.filter((m) => m.division !== 'Founder');
    const coreDivisions = ['Developer', 'Admin', 'Staff & Helper'];

    const extraHtml = extraMembers
      .map(
        (m) => `
      <div class="pro-card rounded-2xl p-5 flex items-center gap-3.5 text-left">
        ${renderAvatar(m, 'w-12 h-12 shrink-0 !mx-0 !mb-0')}
        <div class="min-w-0">
          <div class="text-[10px] font-bold uppercase text-zinc-400">Divisi ${escapeHtml(m.division)}</div>
          <h4 class="font-bold text-sm text-white truncate">${escapeHtml(m.name)}</h4>
          <span class="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">${escapeHtml(m.role)}</span>
        </div>
      </div>`
      )
      .join('');

    const openHtml = coreDivisions
      .filter((d) => !extraMembers.some((m) => m.division === d))
      .slice(0, 3)
      .map(
        (d) => `
      <div class="rounded-2xl h-full p-5 border-2 border-dashed border-white/15 bg-[#111114]/60 text-center flex flex-col justify-between gap-3">
        <div>
          <span class="text-[10px] font-bold tracking-widest text-indigo-400 uppercase">Open Recruitment</span>
          <h4 class="font-bold text-sm text-white mt-1">Divisi ${escapeHtml(d)}</h4>
        </div>
        <a href="${escapeHtml(discordUrl)}" target="_blank" rel="noopener noreferrer" class="min-h-[40px] inline-flex items-center justify-center px-3 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-xs font-bold text-indigo-200 transition-colors">
          Daftar via Discord
        </a>
      </div>`
      )
      .join('');

    container.innerHTML = `
      <div class="space-y-4">
        <h3 class="text-center font-display text-sm font-bold tracking-[0.22em] text-indigo-400 uppercase">FOUNDER</h3>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-5">${foundersHtml}</div>
      </div>${headsSectionHtml}
      <div class="space-y-4">
        <h3 class="text-center font-display text-sm font-bold tracking-[0.22em] text-emerald-400 uppercase">ANGGOTA TIM &amp; REKRUTMEN</h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">${extraHtml}${openHtml}</div>
      </div>`;
  }

  // =========================================================================
  // 5. FLOATING AI CHAT WIDGET (LOGHORIZON AI GUIDE)
  // =========================================================================
  function initAiChatWidget() {
    const toggleBtn = document.getElementById('ai-chat-toggle');
    const closeBtn = document.getElementById('ai-chat-close');
    const chatWin = document.getElementById('ai-chat-window');
    const form = document.getElementById('ai-chat-form');
    const input = document.getElementById('ai-chat-input');
    const messagesEl = document.getElementById('ai-chat-messages');

    if (!toggleBtn || !chatWin || !form || !input || !messagesEl) return;

    toggleBtn.addEventListener('click', () => {
      chatWin.classList.toggle('hidden');
      if (!chatWin.classList.contains('hidden')) input.focus();
    });

    if (closeBtn) {
      closeBtn.addEventListener('click', () => chatWin.classList.add('hidden'));
    }

    const appendMsg = (text, isUser) => {
      const div = document.createElement('div');
      div.className = isUser
        ? 'p-3 rounded-xl bg-indigo-600 text-white ml-6 text-xs sm:text-sm'
        : 'p-3 rounded-xl bg-white/5 border border-white/10 text-zinc-200 mr-4 text-xs sm:text-sm leading-relaxed';
      if (isUser) {
        div.textContent = text;
      } else {
        div.innerHTML = formatAiMarkdown(text);
      }
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
      return div;
    };

    const sendQuestion = async (question) => {
      const q = question.trim();
      if (!q) return;
      appendMsg(q, true);
      const loadingEl = appendMsg('Sedang mengetik...', false);
      const sendBtn = document.getElementById('ai-chat-send');
      if (sendBtn) sendBtn.disabled = true;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);

      try {
        const res = await fetch('/api/ai-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: q,
            mode: 'public',
            currentSiteData: siteData,
          }),
        });
        clearTimeout(timeoutId);

        let data = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }

        if (!res.ok) {
          const errText = (data && (data.error || data.message)) || `Server error (${res.status})`;
          loadingEl.remove();
          appendMsg(`Maaf, gagal memproses: ${errText}`, false);
        } else {
          const replyText =
            (data && data.reply) || (data && (data.error || data.message)) || 'Maaf, AI tidak memberikan jawaban.';
          loadingEl.innerHTML = formatAiMarkdown(replyText);
        }
      } catch (err) {
        clearTimeout(timeoutId);
        loadingEl.remove();
        const reason =
          err && err.name === 'AbortError'
            ? 'Waktu tunggu habis (12 detik). Silakan coba lagi.'
            : 'Gagal terhubung ke LogHorizon AI. Periksa koneksi Anda.';
        appendMsg(reason, false);
      } finally {
        if (sendBtn) sendBtn.disabled = false;
        messagesEl.scrollTop = messagesEl.scrollHeight;
      }
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = input.value;
      input.value = '';
      sendQuestion(val);
    });

    document.querySelectorAll('.ai-quick-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prompt = btn.getAttribute('data-prompt') || btn.textContent;
        sendQuestion(prompt);
      });
    });
  }

  // =========================================================================
  // 6. OPTIONAL DISCORD LOGIN PROMPT MODAL
  // =========================================================================
  function initLoginPromptModal() {
    const modal = document.getElementById('discord-login-prompt-modal');
    const closeBtn = document.getElementById('close-login-prompt-btn');
    const dismissBtn = document.getElementById('dismiss-login-prompt-btn');
    if (!modal) return;

    const closeAndDismiss = () => {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
      try {
        sessionStorage.setItem('lh_login_prompt_dismissed', '1');
      } catch {
        // ignore storage restrictions
      }
    };

    closeBtn?.addEventListener('click', closeAndDismiss);
    dismissBtn?.addEventListener('click', closeAndDismiss);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeAndDismiss();
    });

    const userSession = getStoredUserSession();
    let dismissed = false;
    try {
      dismissed = Boolean(sessionStorage.getItem('lh_login_prompt_dismissed'));
    } catch {
      dismissed = false;
    }

    if (!userSession && !dismissed) {
      setTimeout(() => {
        if (!getStoredUserSession()) {
          modal.classList.add('open');
          modal.setAttribute('aria-hidden', 'false');
        }
      }, 1500);
    }
  }

  function initLiveCmsSync() {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('lhcity_cms_sync');
      channel.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'CMS_UPDATED') {
          loadSiteData(true, true);
        }
      });
    }

    // Smart Real-Time Polling setiap 10 detik saat tab aktif
    setInterval(() => {
      if (!document.hidden) {
        loadSiteData(true, false);
      }
    }, 10000);
  }

  // =========================================================================
  // BOOTSTRAP
  // =========================================================================
  function init() {
    syncAuthState();
    initNavigation();
    initCatalogControls();
    initOrderModal();
    initAiChatWidget();
    initLoginPromptModal();
    initLiveCmsSync();
    loadSiteData(false, true).then(() => {
      fetchServerStatus();
      setInterval(fetchServerStatus, 30000);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
