/**
 * LogHorizon City — Frontend Portal Logic
 * Web Architecture & Powered by LogHorizon Studio (https://loghorizonstudio.web.id/)
 */

(() => {
  'use strict';

  const DISCORD_INVITE_URL = 'https://discord.gg/GHypKuzwf';
  const VEHICLE_FALLBACK_IMG = './assets/vehicle-placeholder.svg';

  // =========================================================================
  // HELPERS
  // =========================================================================
  const formatRupiah = (num) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(num);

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

  window.addEventListener('scroll', () => {
    if (!navbar) return;
    if (window.scrollY > 24) {
      navbar.classList.add('navbar-scrolled');
    } else {
      navbar.classList.remove('navbar-scrolled');
    }
  });

  if (mobileMenuBtn && mobileMenu) {
    mobileMenuBtn.addEventListener('click', () => {
      mobileMenu.classList.toggle('hidden');
    });

    document.querySelectorAll('.mobile-nav-link').forEach((link) => {
      link.addEventListener('click', () => {
        mobileMenu.classList.add('hidden');
      });
    });
  }

  // =========================================================================
  // 2. LIVE SA-MP SERVER STATUS (/api/status)
  // =========================================================================
  async function fetchServerStatus() {
    const dot = document.getElementById('status-dot');
    const ring = document.getElementById('status-ping-ring');
    const label = document.getElementById('status-label');
    const playersEl = document.getElementById('status-players');
    const pingEl = document.getElementById('status-ping');

    if (!dot || !label || !playersEl) return;

    try {
      const res = await fetch('/api/status', { cache: 'no-store' });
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
        label.textContent = 'SERVER OFFLINE';
        label.className = 'font-semibold text-rose-400 uppercase tracking-wider';
        playersEl.textContent = '0 / 0 Pemain';
        if (pingEl) pingEl.textContent = 'Timeout';
      }
    } catch {
      dot.className = 'relative inline-flex rounded-full h-3 w-3 bg-amber-400';
      ring.className = 'hidden';
      label.textContent = '95.135.92.147:5032';
      label.className = 'font-semibold text-amber-300 uppercase tracking-wider';
      playersEl.textContent = 'Query Serverless Aktif di Vercel';
      if (pingEl) pingEl.textContent = 'UDP :5032';
    }
  }

  fetchServerStatus();
  setInterval(fetchServerStatus, 30000);

  // Copy IP Button
  const copyIpBtn = document.getElementById('copy-ip-btn');
  if (copyIpBtn) {
    copyIpBtn.addEventListener('click', () => {
      const ip = copyIpBtn.getAttribute('data-ip') || '95.135.92.147:5032';
      copyToClipboard(ip, `IP ${ip} berhasil disalin!`);
    });
  }

  // =========================================================================
  // 3. PERATURAN SERVER TABBED UI
  // =========================================================================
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
        if (panel.id === `tab-${target}`) {
          panel.classList.remove('hidden');
        } else {
          panel.classList.add('hidden');
        }
      });
    });
  });

  // =========================================================================
  // 4. KATALOG DONASI KENDARAAN (FILTER, SEARCH, SLOT & DISCORD ORDER)
  // =========================================================================
  const vehicles = Array.isArray(window.VEHICLE_CATALOG) ? window.VEHICLE_CATALOG : [];
  const donationGrid = document.getElementById('donation-grid');
  const catalogEmpty = document.getElementById('catalog-empty');
  const filterBtns = document.querySelectorAll('.filter-btn');
  const searchInput = document.getElementById('catalog-search');

  let activeCategory = 'Semua';
  let searchQuery = '';

  function getSlotMeta(vehicle) {
    const sold = Number(vehicle.sold) || 0;
    const maxSlot = vehicle.maxSlot;

    if (maxSlot === null || maxSlot === undefined) {
      return {
        isUnlimited: true,
        isSoldOut: false,
        badgeHtml: `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">UNLIMITED SLOT</span>`,
        modalText: 'UNLIMITED SLOT',
        modalClass: 'text-xs font-bold text-emerald-400 mt-0.5',
        progressHtml: '',
      };
    }

    const isSoldOut = sold >= maxSlot;
    const pct = Math.min(100, Math.round((sold / maxSlot) * 100));

    if (isSoldOut) {
      return {
        isUnlimited: false,
        isSoldOut: true,
        badgeHtml: `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-400 border border-rose-500/40">SOLD OUT (${sold}/${maxSlot})</span>`,
        modalText: `SOLD OUT (${sold}/${maxSlot})`,
        modalClass: 'text-xs font-bold text-rose-400 mt-0.5',
        progressHtml: `
          <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mt-2">
            <div class="h-full bg-rose-500 rounded-full" style="width: 100%"></div>
          </div>`,
      };
    }

    return {
      isUnlimited: false,
      isSoldOut: false,
      badgeHtml: `<span class="text-[11px] font-bold uppercase tracking-wider text-purple-300">TERISI: ${sold}/${maxSlot} SLOT</span>`,
      modalText: `TERISI: ${sold}/${maxSlot} SLOT`,
      modalClass: 'text-xs font-bold text-purple-300 mt-0.5',
      progressHtml: `
        <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mt-2">
          <div class="h-full bg-gradient-to-r from-purple-500 to-indigo-500 rounded-full transition-all duration-300" style="width: ${pct}%"></div>
        </div>`,
    };
  }

  function renderVehicleCatalog() {
    if (!donationGrid) return;

    const query = searchQuery.trim().toLowerCase();
    const filtered = vehicles.filter((v) => {
      const matchCat = activeCategory === 'Semua' || v.category === activeCategory;
      const matchSearch = !query || v.name.toLowerCase().includes(query);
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
        <div class="glass-card rounded-2xl overflow-hidden flex flex-col justify-between group ${
          slot.isSoldOut ? 'opacity-80' : ''
        }">
          <div>
            <!-- Vehicle Image Preview -->
            <div class="relative h-48 w-full overflow-hidden bg-[#0d0d18]">
              <img
                src="${vehicle.image}"
                referrerpolicy="no-referrer"
                onerror="this.onerror=null;this.src='${VEHICLE_FALLBACK_IMG}';"
                alt="${vehicle.name}"
                loading="lazy"
                class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div class="absolute inset-0 bg-gradient-to-t from-[#07070d]/90 via-transparent to-transparent"></div>
              <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-black/70 text-purple-300 border border-purple-500/40 backdrop-blur-md">
                ${vehicle.category}
              </span>
            </div>

            <!-- Vehicle Details -->
            <div class="p-5">
              <div class="flex items-start justify-between gap-2">
                <h3 class="font-display text-2xl font-bold text-white leading-tight">${vehicle.name}</h3>
              </div>
              <div class="mt-2">
                <span class="text-2xl font-extrabold text-gradient-purple">${formatRupiah(vehicle.price)}</span>
              </div>

              <!-- Slot Indicator -->
              <div class="mt-4 pt-3 border-t border-white/10">
                ${slot.badgeHtml}
                ${slot.progressHtml}
              </div>
            </div>
          </div>

          <!-- Action Button -->
          <div class="px-5 pb-5">
            <button
              type="button"
              ${slot.isSoldOut ? 'disabled' : ''}
              data-vehicle-id="${vehicle.id}"
              class="order-vehicle-btn w-full py-3 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 ${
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

  renderVehicleCatalog();

  // =========================================================================
  // 5. MODAL KONFIRMASI ORDER DISCORD
  // =========================================================================
  const orderModal = document.getElementById('order-modal');
  const closeModalBtn = document.getElementById('close-modal-btn');
  const orderForm = document.getElementById('discord-order-form');
  const orderError = document.getElementById('order-error');

  let selectedVehicle = null;

  function openOrderModal(vehicleId) {
    selectedVehicle = vehicles.find((v) => v.id === vehicleId) || null;
    if (!selectedVehicle || !orderModal) return;

    const slot = getSlotMeta(selectedVehicle);
    if (slot.isSoldOut) return;

    const imgEl = document.getElementById('modal-vehicle-image');
    if (imgEl) {
      imgEl.src = selectedVehicle.image;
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

      const formattedOrder = [
        '=== ORDER DONASI LOGHORIZON CITY ===',
        `Kendaraan : ${selectedVehicle.name} (${selectedVehicle.category})`,
        `Harga     : ${formatRupiah(selectedVehicle.price)}`,
        `Nama UCP  : ${ucpName}`,
        `Nama IC   : ${characterName}`,
        '====================================',
      ].join('\n');

      await copyToClipboard(
        formattedOrder,
        'Format order disalin! Mengarahkan ke Discord resmi...'
      );

      window.open(DISCORD_INVITE_URL, '_blank', 'noopener,noreferrer');
      closeOrderModal();
    });
  }

  // =========================================================================
  // 6. FAQ ACCORDION
  // =========================================================================
  document.querySelectorAll('.accordion-trigger').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const item = trigger.closest('.accordion-item');
      if (!item) return;
      const isOpen = item.classList.contains('open');

      document.querySelectorAll('.accordion-item').forEach((el) => el.classList.remove('open'));
      if (!isOpen) {
        item.classList.add('open');
      }
    });
  });

  // =========================================================================
  // 7. SCROLL REVEAL & FOOTER YEAR
  // =========================================================================
  const yearEl = document.getElementById('current-year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12 }
  );

  document.querySelectorAll('.reveal').forEach((el) => observer.observe(el));
})();
