/**
 * LogHorizon City — Admin CMS Dashboard Logic
 */

(() => {
  'use strict';

  const SESSION_KEY = 'lhc_admin_session';
  const USER_SESSION_KEY = 'lh_user_session';
  const LEGACY_DISCORD_KEY = 'lhc_discord_session';
  const DEFAULT_ADMIN_DISCORD_IDS = [
    '706661230835925042', // odyssia
    '567958892399689758', // Allegrio
    '855444922958479400', // Abbasta
  ];
  const CATEGORIES = ['Super Car', 'SUV & Offroad', 'Kendaraan Darat', 'Air Vehicle', 'Boats'];
  const STAFF_COLORS = ['purple', 'indigo', 'fuchsia', 'amber', 'emerald'];
  const STAFF_DIVISIONS = ['Founder', 'Management', 'Developer', 'Admin', 'Staff & Helper'];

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

  const escapeHtml = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  let toastTimer = null;
  function showToast(msg) {
    const toast = document.getElementById('toast');
    const toastMsg = document.getElementById('toast-message');
    if (!toast || !toastMsg) return;
    toastMsg.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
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

  // =========================================================================
  // AUTHENTICATION & SESSION
  // =========================================================================
  const loginView = document.getElementById('login-view');
  const dashboardView = document.getElementById('dashboard-view');
  const loginForm = document.getElementById('login-form');
  const loginError = document.getElementById('login-error');
  const logoutBtn = document.getElementById('logout-btn');

  function getSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (raw) return JSON.parse(raw);

      if (!localStorage.getItem(USER_SESSION_KEY) && localStorage.getItem(LEGACY_DISCORD_KEY)) {
        localStorage.setItem(USER_SESSION_KEY, localStorage.getItem(LEGACY_DISCORD_KEY));
        localStorage.removeItem(LEGACY_DISCORD_KEY);
      }

      // Dukungan SSO otomatis dari Discord Admin Login (lh_user_session)
      const discordRaw = localStorage.getItem(USER_SESSION_KEY);
      if (discordRaw) {
        const dSession = JSON.parse(discordRaw);
        const uid = String(dSession?.discordUser?.id || '');
        const isFounderId = DEFAULT_ADMIN_DISCORD_IDS.includes(uid);
        const isRoleAdmin = dSession?.discordUser?.role === 'admin';

        if (dSession && (dSession.isAdmin || isRoleAdmin || isFounderId) && dSession.cmsToken) {
          const sso = {
            token: dSession.cmsToken,
            username:
              (dSession.discordUser &&
                (dSession.discordUser.displayName || dSession.discordUser.username)) ||
              'Discord Admin',
          };
          setSession(sso);
          return sso;
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  function setSession(session) {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  function clearSession() {
    sessionStorage.removeItem(SESSION_KEY);
  }

  async function enterDashboard() {
    const session = getSession();
    if (!session || !session.token) {
      loginView.style.display = '';
      loginView.classList.remove('hidden');
      dashboardView.style.display = 'none';
      dashboardView.classList.add('hidden');
      return;
    }

    document.getElementById('logged-admin-name').textContent = session.username || 'Admin';
    loginView.style.display = 'none';
    loginView.classList.add('hidden');
    dashboardView.style.display = '';
    dashboardView.classList.remove('hidden');
    await loadCmsData();
  }

  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('admin-username').value.trim();
      const password = document.getElementById('admin-password').value;
      const submitBtn = document.getElementById('login-submit-btn');

      loginError.classList.add('hidden');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Memverifikasi...';

      try {
        const res = await fetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Login gagal.');
        }

        setSession({ token: data.token, username: data.username });
        await enterDashboard();
        showToast('Login berhasil!');
      } catch (err) {
        loginError.textContent = err.message || 'Terjadi kesalahan koneksi ke /api/login.';
        loginError.classList.remove('hidden');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Masuk ke Dashboard';
      }
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      clearSession();
      localStorage.removeItem(USER_SESSION_KEY);
      localStorage.removeItem(LEGACY_DISCORD_KEY);
      window.location.reload();
    });
  }

  // =========================================================================
  // TABS
  // =========================================================================
  document.querySelectorAll('.cms-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-cms-tab');
      document.querySelectorAll('.cms-tab-btn').forEach((b) => {
        b.classList.remove('active');
        b.classList.add('text-gray-300');
      });
      btn.classList.add('active');
      btn.classList.remove('text-gray-300');

      document.querySelectorAll('.cms-tab-panel').forEach((panel) => {
        panel.classList.toggle('hidden', panel.id !== `cms-tab-${target}`);
      });
    });
  });

  // =========================================================================
  // LOAD & RENDER CMS FORMS
  // =========================================================================
  async function loadCmsData() {
    try {
      const res = await fetch(`./data/site-data.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memuat data/site-data.json');
      cmsData = await res.json();
      renderAllTabs();
    } catch (err) {
      showBanner('error', err.message);
    }
  }

  function renderAllTabs() {
    // Tab 1: Server, Announcement & Downloads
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
  }

  // Tab 2: Vehicles
  function renderVehiclesEditor() {
    const container = document.getElementById('admin-vehicles-list');
    if (!container) return;

    container.innerHTML = (cmsData.vehicles || [])
      .map(
        (v, idx) => `
      <div class="glass-card rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div class="md:col-span-2">
          <label class="block text-[11px] text-gray-400 mb-1">Nama Kendaraan</label>
          <input type="text" data-v-idx="${idx}" data-v-field="name" value="${escapeHtml(v.name)}" class="v-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white" />
        </div>
        <div class="md:col-span-2">
          <label class="block text-[11px] text-gray-400 mb-1">Kategori</label>
          <select data-v-idx="${idx}" data-v-field="category" class="v-input w-full px-3 py-2 rounded-lg bg-[#0d0d18] border border-white/15 text-sm text-white">
            ${CATEGORIES.map((c) => `<option value="${c}" ${v.category === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
        </div>
        <div class="md:col-span-2">
          <label class="block text-[11px] text-gray-400 mb-1">Harga (Rp)</label>
          <input type="number" data-v-idx="${idx}" data-v-field="price" value="${Number(v.price) || 0}" class="v-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white font-mono" />
        </div>
        <div class="md:col-span-1">
          <label class="block text-[11px] text-gray-400 mb-1">Sold</label>
          <input type="number" min="0" data-v-idx="${idx}" data-v-field="sold" value="${Number(v.sold) || 0}" class="v-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white font-mono" />
        </div>
        <div class="md:col-span-1">
          <label class="block text-[11px] text-gray-400 mb-1">Max Slot</label>
          <input type="number" min="1" placeholder="Unlim" data-v-idx="${idx}" data-v-field="maxSlot" value="${v.maxSlot === null || v.maxSlot === undefined ? '' : v.maxSlot}" class="v-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white font-mono" />
        </div>
        <div class="md:col-span-3">
          <label class="block text-[11px] text-gray-400 mb-1">URL Gambar</label>
          <input type="url" data-v-idx="${idx}" data-v-field="image" value="${escapeHtml(v.image)}" class="v-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white" />
        </div>
        <div class="md:col-span-1 flex justify-end">
          <button type="button" data-v-del="${idx}" class="v-del-btn px-3 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer">Hapus</button>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.v-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-v-idx'));
        const field = el.getAttribute('data-v-field');
        const item = cmsData.vehicles[idx];
        if (!item) return;

        if (field === 'price' || field === 'sold') {
          item[field] = Number(el.value) || 0;
        } else if (field === 'maxSlot') {
          item.maxSlot = el.value.trim() === '' ? null : Number(el.value);
        } else {
          item[field] = el.value;
          if (field === 'name') {
            item.id = el.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `veh-${idx}`;
          }
        }
      });
    });

    container.querySelectorAll('.v-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-v-del'));
        cmsData.vehicles.splice(idx, 1);
        renderVehiclesEditor();
      });
    });
  }

  document.getElementById('add-vehicle-btn')?.addEventListener('click', () => {
    cmsData.vehicles.unshift({
      id: `vehicle-${Date.now()}`,
      name: 'Kendaraan Baru',
      category: 'Super Car',
      price: 150000,
      sold: 0,
      maxSlot: 3,
      image: 'https://assets.open.mp/assets/images/vehiclePictures/Vehicle_411.jpg',
    });
    renderVehiclesEditor();
  });

  // Tab 3: Rules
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
                <input type="text" data-r-group="${group}" data-r-idx="${idx}" data-r-field="code" value="${escapeHtml(item.code || '')}" class="r-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white font-mono" />
              </div>`
            : ''
        }
        <div class="${hasCode ? 'md:col-span-4' : 'md:col-span-5'}">
          <label class="block text-[11px] text-gray-400 mb-1">Judul</label>
          <input type="text" data-r-group="${group}" data-r-idx="${idx}" data-r-field="title" value="${escapeHtml(item.title)}" class="r-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white" />
        </div>
        <div class="${hasCode ? 'md:col-span-5' : 'md:col-span-6'}">
          <label class="block text-[11px] text-gray-400 mb-1">Deskripsi</label>
          <textarea rows="2" data-r-group="${group}" data-r-idx="${idx}" data-r-field="description" class="r-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white">${escapeHtml(item.description)}</textarea>
        </div>
        <div class="md:col-span-1 flex justify-end pt-5">
          <button type="button" data-r-group="${group}" data-r-del="${idx}" class="r-del-btn px-3 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer">Hapus</button>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.r-input').forEach((el) => {
      el.addEventListener('input', () => {
        const grp = el.getAttribute('data-r-group');
        const idx = Number(el.getAttribute('data-r-idx'));
        const field = el.getAttribute('data-r-field');
        if (cmsData.rules[grp]?.[idx]) cmsData.rules[grp][idx][field] = el.value;
      });
    });

    container.querySelectorAll('.r-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const grp = btn.getAttribute('data-r-group');
        const idx = Number(btn.getAttribute('data-r-del'));
        cmsData.rules[grp].splice(idx, 1);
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
      renderRulesEditor(grp, grp !== 'rpGlossary');
    });
  });

  // Tab 4: FAQ & Staff
  function renderFaqEditor() {
    const container = document.getElementById('admin-faq-list');
    if (!container) return;

    container.innerHTML = (cmsData.faq || [])
      .map(
        (f, idx) => `
      <div class="p-4 rounded-xl bg-black/35 border border-white/10 grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
        <div class="md:col-span-5">
          <label class="block text-[11px] text-gray-400 mb-1">Pertanyaan</label>
          <input type="text" data-f-idx="${idx}" data-f-field="question" value="${escapeHtml(f.question)}" class="f-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white" />
        </div>
        <div class="md:col-span-6">
          <label class="block text-[11px] text-gray-400 mb-1">Jawaban</label>
          <textarea rows="2" data-f-idx="${idx}" data-f-field="answer" class="f-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white">${escapeHtml(f.answer)}</textarea>
        </div>
        <div class="md:col-span-1 flex justify-end pt-5">
          <button type="button" data-f-del="${idx}" class="f-del-btn px-3 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer">Hapus</button>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.f-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-f-idx'));
        const field = el.getAttribute('data-f-field');
        if (cmsData.faq[idx]) cmsData.faq[idx][field] = el.value;
      });
    });

    container.querySelectorAll('.f-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        cmsData.faq.splice(Number(btn.getAttribute('data-f-del')), 1);
        renderFaqEditor();
      });
    });
  }

  document.getElementById('add-faq-btn')?.addEventListener('click', () => {
    cmsData.faq.push({ question: 'Pertanyaan Baru?', answer: 'Jawaban lengkap di sini...' });
    renderFaqEditor();
  });

  function renderStaffEditor() {
    const container = document.getElementById('admin-staff-list');
    if (!container) return;

    container.innerHTML = (cmsData.staff || [])
      .map(
        (s, idx) => `
      <div class="p-4 rounded-xl bg-black/35 border border-white/10 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div class="md:col-span-1">
          <label class="block text-[11px] text-gray-400 mb-1">Inisial</label>
          <input type="text" maxlength="3" data-s-idx="${idx}" data-s-field="initials" value="${escapeHtml(s.initials)}" class="s-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white uppercase" />
        </div>
        <div class="md:col-span-2">
          <label class="block text-[11px] text-gray-400 mb-1">Division</label>
          <select data-s-idx="${idx}" data-s-field="division" class="s-input w-full px-3 py-2 rounded-lg bg-[#0d0d18] border border-white/15 text-sm text-white">
            ${STAFF_DIVISIONS.map((d) => `<option value="${d}" ${(s.division || 'Staff & Helper') === d ? 'selected' : ''}>${d}</option>`).join('')}
          </select>
        </div>
        <div class="md:col-span-3">
          <label class="block text-[11px] text-gray-400 mb-1">Role / Sub-jabatan</label>
          <input type="text" placeholder="cth: Head Admin" data-s-idx="${idx}" data-s-field="role" value="${escapeHtml(s.role)}" class="s-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white" />
        </div>
        <div class="md:col-span-2">
          <label class="block text-[11px] text-gray-400 mb-1">Nama Staff</label>
          <input type="text" data-s-idx="${idx}" data-s-field="name" value="${escapeHtml(s.name)}" class="s-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white" />
        </div>
        <div class="md:col-span-2">
          <label class="block text-[11px] text-gray-400 mb-1">Discord User ID</label>
          <input type="text" placeholder="123456789012345678" data-s-idx="${idx}" data-s-field="discordId" value="${escapeHtml(s.discordId || '')}" class="s-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white font-mono" />
        </div>
        <div class="md:col-span-1">
          <label class="block text-[11px] text-gray-400 mb-1">Warna</label>
          <select data-s-idx="${idx}" data-s-field="color" class="s-input w-full px-3 py-2 rounded-lg bg-[#0d0d18] border border-white/15 text-xs text-white">
            ${STAFF_COLORS.map((c) => `<option value="${c}" ${s.color === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
        </div>
        <div class="md:col-span-1 flex justify-end">
          <button type="button" data-s-del="${idx}" class="s-del-btn px-3 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer">Hapus</button>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.s-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-s-idx'));
        const field = el.getAttribute('data-s-field');
        if (cmsData.staff[idx]) cmsData.staff[idx][field] = el.value;
      });
    });

    container.querySelectorAll('.s-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        cmsData.staff.splice(Number(btn.getAttribute('data-s-del')), 1);
        renderStaffEditor();
      });
    });
  }

  document.getElementById('add-staff-btn')?.addEventListener('click', () => {
    cmsData.staff.push({
      initials: 'ST',
      division: 'Staff & Helper',
      role: 'Community Helper',
      name: 'Staff_Baru',
      discordId: '',
      color: 'emerald',
    });
    renderStaffEditor();
  });

  // Tab 5: Galeri Kota
  function renderGalleryEditor() {
    const container = document.getElementById('admin-gallery-list');
    if (!container) return;
    const list = Array.isArray(cmsData.gallery) ? cmsData.gallery : [];

    container.innerHTML = list
      .map(
        (g, idx) => `
      <div class="glass-card rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div class="md:col-span-3">
          <label class="block text-[11px] text-gray-400 mb-1">Judul Lokasi</label>
          <input type="text" data-g-idx="${idx}" data-g-field="title" value="${escapeHtml(g.title)}" class="g-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white" />
        </div>
        <div class="md:col-span-4">
          <label class="block text-[11px] text-gray-400 mb-1">Deskripsi Singkat</label>
          <input type="text" data-g-idx="${idx}" data-g-field="caption" value="${escapeHtml(g.caption)}" class="g-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white" />
        </div>
        <div class="md:col-span-4">
          <label class="block text-[11px] text-gray-400 mb-1">URL Foto</label>
          <input type="url" data-g-idx="${idx}" data-g-field="image" value="${escapeHtml(g.image)}" class="g-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white" />
        </div>
        <div class="md:col-span-1 flex justify-end">
          <button type="button" data-g-del="${idx}" class="g-del-btn px-3 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer">Hapus</button>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.g-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-g-idx'));
        const field = el.getAttribute('data-g-field');
        if (cmsData.gallery[idx]) cmsData.gallery[idx][field] = el.value;
      });
    });

    container.querySelectorAll('.g-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        cmsData.gallery.splice(Number(btn.getAttribute('data-g-del')), 1);
        renderGalleryEditor();
      });
    });
  }

  document.getElementById('add-gallery-btn')?.addEventListener('click', () => {
    if (!Array.isArray(cmsData.gallery)) cmsData.gallery = [];
    cmsData.gallery.push({
      title: 'Lokasi Baru',
      caption: 'Deskripsi singkat suasana kota...',
      image: 'https://images.unsplash.com/photo-1519501025264-65ba15a82390?auto=format&fit=crop&w=900&q=80',
    });
    renderGalleryEditor();
  });

  // Tab 6: Instansi Legal & Badside Import
  function renderFactionsEditor() {
    const b = cmsData.badsideImport || {};
    document.getElementById('badside-status').value = b.status || 'Open Import';
    document.getElementById('badside-title').value = b.title || 'Open Import Family & Badside';
    document.getElementById('badside-desc').value = b.description || '';

    const container = document.getElementById('admin-factions-list');
    if (!container) return;
    const list = Array.isArray(cmsData.factions) ? cmsData.factions : [];

    container.innerHTML = list
      .map(
        (f, idx) => `
      <div class="p-4 rounded-xl bg-black/35 border border-white/10 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div class="md:col-span-3">
          <label class="block text-[11px] text-gray-400 mb-1">Nama Instansi</label>
          <input type="text" data-fac-idx="${idx}" data-fac-field="name" value="${escapeHtml(f.name)}" class="fac-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white" />
        </div>
        <div class="md:col-span-4">
          <label class="block text-[11px] text-gray-400 mb-1">Deskripsi</label>
          <input type="text" data-fac-idx="${idx}" data-fac-field="description" value="${escapeHtml(f.description)}" class="fac-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-white" />
        </div>
        <div class="md:col-span-3">
          <label class="block text-[11px] text-gray-400 mb-1">Status</label>
          <select data-fac-idx="${idx}" data-fac-field="status" class="fac-input w-full px-3 py-2 rounded-lg bg-[#0d0d18] border border-white/15 text-sm text-white">
            <option value="Open Recruitment" ${f.status === 'Open Recruitment' ? 'selected' : ''}>Open Recruitment</option>
            <option value="Tutup" ${f.status === 'Tutup' ? 'selected' : ''}>Tutup</option>
          </select>
        </div>
        <div class="md:col-span-2">
          <label class="block text-[11px] text-gray-400 mb-1">Kuota</label>
          <input type="text" data-fac-idx="${idx}" data-fac-field="quota" value="${escapeHtml(f.quota || 'Terbuka')}" class="fac-input w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-white" />
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.fac-input').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-fac-idx'));
        const field = el.getAttribute('data-fac-field');
        if (cmsData.factions[idx]) cmsData.factions[idx][field] = el.value;
      });
    });
  }

  // Tab 7: Manajemen User & Role Discord
  function renderDiscordUsersEditor() {
    const container = document.getElementById('admin-discord-users-list');
    if (!container) return;

    const users = Array.isArray(cmsData.discordUsers) ? cmsData.discordUsers : [];
    if (users.length === 0) {
      container.innerHTML = `
        <div class="p-6 rounded-xl bg-black/35 border border-white/10 text-center text-sm text-gray-400">
          Belum ada user yang login menggunakan Discord. User akan otomatis tercatat di sini setelah melakukan Login Discord di halaman utama.
        </div>`;
      return;
    }

    container.innerHTML = users
      .map(
        (u, idx) => `
      <div class="p-4 rounded-xl bg-black/35 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="flex items-center gap-3.5 min-w-0">
          <img
            src="${escapeHtml(u.avatar || './assets/logo-fallback.svg')}"
            onerror="this.onerror=null;this.src='./assets/logo-fallback.svg';"
            alt="${escapeHtml(u.username)}"
            class="w-11 h-11 rounded-full object-cover border border-purple-500/40 shrink-0"
          />
          <div class="min-w-0">
            <div class="font-bold text-sm text-white truncate">${escapeHtml(u.username)}</div>
            <div class="text-[11px] font-mono text-purple-300 truncate">ID: ${escapeHtml(u.id)}</div>
            <div class="text-[10px] text-gray-500 mt-0.5">Login terakhir: ${
              u.lastLogin ? new Date(u.lastLogin).toLocaleString('id-ID') : '-'
            }</div>
          </div>
        </div>

        <div class="flex items-center gap-3 shrink-0">
          <select data-du-idx="${idx}" class="du-role-select px-3 py-2 rounded-lg bg-[#0d0d18] border border-white/15 text-xs sm:text-sm font-semibold text-white">
            <option value="member" ${u.role !== 'admin' ? 'selected' : ''}>Member</option>
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
          </select>
          <button type="button" data-du-del="${idx}" class="du-del-btn px-3 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer">
            Hapus
          </button>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.du-role-select').forEach((sel) => {
      sel.addEventListener('change', () => {
        const idx = Number(sel.getAttribute('data-du-idx'));
        if (cmsData.discordUsers[idx]) {
          cmsData.discordUsers[idx].role = sel.value === 'admin' ? 'admin' : 'member';
        }
      });
    });

    container.querySelectorAll('.du-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-du-del'));
        cmsData.discordUsers.splice(idx, 1);
        renderDiscordUsersEditor();
      });
    });
  }

  // =========================================================================
  // SAVE & PUBLISH TO GITHUB / CLOUDFLARE PAGES
  // =========================================================================
  const publishBtn = document.getElementById('publish-btn');

  async function saveAndPublishCms(syncFromInputs = true) {
    const session = getSession();
    if (!session || !session.token) {
      clearSession();
      // =========================================================================
  // UPLOAD VIDEO BACKGROUND HERO KE GITHUB (/api/upload-video)
  // =========================================================================
  function updateAdminVideoPreview(url) {
    const videoEl = document.getElementById('admin-video-preview');
    const emptyEl = document.getElementById('admin-video-empty');
    if (!videoEl || !emptyEl) return;

    if (url && url.trim()) {
      videoEl.src = url.trim();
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

      if (!session || !session.token) {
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
        formData.append('token', session.token);

        const res = await fetch('/api/upload-video', {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.token}` },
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
      publishBtn.textContent = 'Menyimpan ke GitHub...';
    }

    try {
      const res = await fetch('/api/save-cms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ data: cmsData }),
      });

      const result = await res.json();
      if (res.status === 401) {
        clearSession();
        // =========================================================================
  // UPLOAD VIDEO BACKGROUND HERO KE GITHUB (/api/upload-video)
  // =========================================================================
  function updateAdminVideoPreview(url) {
    const videoEl = document.getElementById('admin-video-preview');
    const emptyEl = document.getElementById('admin-video-empty');
    if (!videoEl || !emptyEl) return;

    if (url && url.trim()) {
      videoEl.src = url.trim();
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

      if (!session || !session.token) {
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
        formData.append('token', session.token);

        const res = await fetch('/api/upload-video', {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.token}` },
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

  enterDashboard();
        throw new Error(result.message || 'Sesi berakhir. Silakan login ulang.');
      }

      if (!res.ok || !result.success) {
        throw new Error(result.message || 'Gagal menyimpan data CMS.');
      }

      showBanner('success', result.message);
      showToast('Berhasil di-publish ke website!');
      return true;
    } catch (err) {
      showBanner('error', err.message);
      showToast('Gagal menyimpan perubahan.');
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

  // =========================================================================
  // AI CMS COPILOT (GEMINI 2.5 FLASH)
  // =========================================================================
  const aiForm = document.getElementById('ai-copilot-form');
  const aiInput = document.getElementById('ai-copilot-input');
  const aiSubmit = document.getElementById('ai-copilot-submit');
  const aiLog = document.getElementById('ai-copilot-log');

  document.querySelectorAll('.ai-copilot-example').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (aiInput) aiInput.value = btn.getAttribute('data-cmd') || '';
    });
  });

  if (aiForm && aiInput && aiSubmit && aiLog) {
    aiForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const command = aiInput.value.trim();
      const session = getSession();
      if (!command || !session || !session.token) return;

      aiSubmit.disabled = true;
      aiSubmit.textContent = 'AI sedang memproses...';
      aiLog.classList.remove('hidden');
      aiLog.textContent = 'Menghubungi Gemini AI CMS Copilot...';

      try {
        const res = await fetch('/api/ai-chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
          },
          body: JSON.stringify({
            message: command,
            mode: 'admin',
            currentSiteData: cmsData,
            adminToken: session.token,
          }),
        });

        const result = await res.json();
        if (!res.ok || !result.success || !result.updatedData) {
          throw new Error(result.message || 'Gagal menjalankan perintah AI.');
        }

        cmsData = result.updatedData;
        renderAllTabs();
        aiLog.textContent = `✅ ${result.reply}\nSedang menyimpan & mem-publish ke GitHub...`;

        const saved = await saveAndPublishCms(false);
        if (saved) {
          aiLog.textContent = `✅ ${result.reply}\n🚀 Perubahan berhasil di-publish ke GitHub!`;
          aiInput.value = '';
        }
      } catch (err) {
        aiLog.textContent = `❌ ${err.message}`;
      } finally {
        aiSubmit.disabled = false;
        aiSubmit.textContent = '✨ Jalankan Perintah AI & Publish';
      }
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
      videoEl.src = url.trim();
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

      if (!session || !session.token) {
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
        formData.append('token', session.token);

        const res = await fetch('/api/upload-video', {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.token}` },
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

  enterDashboard();
})();
