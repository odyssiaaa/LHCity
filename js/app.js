/**
 * LogHorizon City — Clean Vanilla JS Portal
 * Web Architecture & Powered by LogHorizon Studio (https://loghorizonstudio.web.id/)
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const safeRun = (fn) => { try { fn(); } catch (e) { console.error('[LHC]', e); } };
  const sanitizeLegacyIpText = (str) =>
    String(str ?? '')
      .replace(/38\.46\.204\.69:7035/g, '82.25.36.26:7035')
      .replace(/38\.46\.204\.69/g, '82.25.36.26')
      .replace(/95\.135\.92\.147:5032/g, '82.25.36.26:7035')
      .replace(/95\.135\.92\.147/g, '82.25.36.26');
  const FALLBACK_IMG = '/assets/Logo%20LHC.png';

  function isPlaceholderDownloadUrl(url) {
    const val = String(url || '').trim();
    if (!val || val === '#') return true;
    return /^https?:\/\/(?:www\.)?(?:google\.com|mediafire\.com)\/?$/i.test(val);
  }

  function applyDownloadLink(el, url, fallbackDiscordUrl, readyLabel, placeholderLabel, placeholderTitle) {
    if (!el) return;
    el.setAttribute('target', '_blank');
    el.setAttribute('rel', 'noopener noreferrer');
    if (isPlaceholderDownloadUrl(url)) {
      el.setAttribute('href', fallbackDiscordUrl);
      el.setAttribute('title', placeholderTitle);
      el.textContent = placeholderLabel;
    } else {
      el.setAttribute('href', safeLinkUrl(url, fallbackDiscordUrl));
      el.removeAttribute('title');
      if (readyLabel) el.textContent = readyLabel;
    }
  }
  const SESSION_KEY = 'lh_user_session';
  const SESSION_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  let lastAuthCheckAt = 0;
  let flashSaleTimerId = null;
  const resolveVehPricing = (v) =>
    (window.LHShared && typeof window.LHShared.resolveVehiclePricing === 'function')
      ? window.LHShared.resolveVehiclePricing(v)
      : { originalPrice: Number(v?.price) || 0, effectivePrice: Number(v?.price) || 0, discountPercent: 0, isDiscountActive: false, isFlashSaleActive: false, flashSaleEndAt: '', promoBadge: '', remainingMs: 0 };
  const formatFlashCountdown = (ms) =>
    (window.LHShared && typeof window.LHShared.formatCountdown === 'function')
      ? window.LHShared.formatCountdown(ms)
      : '00 : 00 : 00';
  const crownSvg = (cls = 'w-4 h-4') =>
    (window.LHShared && typeof window.LHShared.renderFounderCrownSvg === 'function')
      ? window.LHShared.renderFounderCrownSvg(cls)
      : '';
  const getVehicleMaxSlots = (vehicle) => {
    const raw = vehicle?.maxSlot ?? vehicle?.maxSlots ?? vehicle?.limit ?? vehicle?.stock;
    if (raw === null || raw === undefined || raw === '') return -1;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : -1;
  };
  const isUnlimitedSlot = (vehicle) => getVehicleMaxSlots(vehicle) <= 0;

  const RAW_VEHICLES = [
    ['hotring-racer', 'Hotring Racer', 'Super Car', 'Mobil balap NASCAR eksklusif 2-kursi dengan akselerasi ekstrem dan bodi aerodinamis penuh.', 50000, 1, 494],
    ['infernus', 'Infernus', 'Super Car', 'Hypercar 2-kursi tercepat di jalanan kota dengan top speed tertinggi di kelasnya.', 45000, 2, 411],
    ['bullet', 'Bullet', 'Super Car', 'Supercar GT 2-kursi dengan handling sangat stabil untuk kecepatan tinggi di jalan raya.', 45000, 2, 541],
    ['turismo', 'Turismo', 'Super Car', 'Supercar eksotis 2-kursi bergaya Eropa dengan pengendalian tajam di setiap tikungan.', 45000, 2, 451],
    ['nrg-500', 'NRG-500', 'Super Car', 'Motor balap MotoGP 2-kursi tercepat dengan kelincahan tinggi untuk membelah kemacetan kota.', 45000, 2, 522],
    ['cheetah', 'Cheetah', 'Super Car', 'Supercar klasik 2-kursi dengan tampilan elegan dan performa mesin bertenaga.', 40000, 3, 415],
    ['banshee', 'Banshee', 'Super Car', 'Sport convertible 2-kursi atap terbuka dengan tarikan mesin responsif.', 40000, 3, 429],
    ['super-gt', 'Super GT', 'Super Car', 'Sport coupe 2-kursi berdesain modern dengan akselerasi cepat.', 40000, 3, 506],
    ['zr-350', 'ZR-350', 'Super Car', 'Mobil sport JDM 2-kursi ikonik dengan lampu pop-up dan suara mesin khas.', 40000, 3, 477],
    ['comet', 'Comet', 'Super Car', 'Sport targa 2-kursi berdesain timeless dengan keseimbangan kecepatan dan kontrol.', 40000, 3, 480],
    ['shamal', 'Shamal', 'Air Vehicle', 'Pesawat jet pribadi mewah berkapasitas besar untuk perjalanan VIP lintas kota.', 50000, 1, 519],
    ['maverick', 'Maverick', 'Air Vehicle', 'Helikopter sipil 4-kursi serbaguna yang nyaman untuk mobilitas udara tim maupun pribadi.', 45000, 2, 487],
    ['seasparrow', 'Seasparrow', 'Air Vehicle', 'Helikopter amfibi 2-kursi yang mampu mendarat dengan aman di permukaan air maupun darat.', 45000, 2, 447],
    ['stuntplane', 'Stuntplane', 'Air Vehicle', 'Pesawat akrobatik 1-kursi super lincah untuk manuver udara presisi tinggi.', 45000, 2, 513],
    ['sparrow', 'Sparrow', 'Air Vehicle', 'Helikopter ringan 2-kursi yang gesit dan mudah diparkir di helipad perkotaan.', 40000, 3, 469],
    ['dodo', 'Dodo', 'Air Vehicle', 'Pesawat baling-baling ringan 2-kursi yang mudah dikendalikan untuk penerbangan santai.', 40000, 3, 593],
    ['tropic', 'Tropic', 'Boats', 'Kapal yacht mewah dengan dek luas untuk pesta privat dan bersantai di laut lepas.', 40000, 2, 454],
    ['jetmax', 'Jetmax', 'Boats', 'Speedboat balap berkecepatan tinggi dengan desain aerodinamis untuk menjelajah perairan.', 35000, 3, 493],
    ['squalo', 'Squalo', 'Boats', 'Speedboat sport mewah dengan akselerasi mulus dan tampilan modern.', 35000, 3, 446],
    ['marquis', 'Marquis', 'Boats', 'Kapal layar klasik berkapasitas besar untuk pelayaran jarak jauh bersama kru.', 35000, 3, 484],
    ['speeder', 'Speeder', 'Boats', 'Speedboat klasik lincah dengan perawatan mudah untuk transportasi laut harian.', 25000, -1, 452],
    ['patriot', 'Patriot', 'SUV & Offroad', 'Kendaraan taktis Hummer 4-kursi berbodi kokoh dan tangguh di segala medan.', 40000, 2, 470],
    ['vortex', 'Vortex', 'SUV & Offroad', 'Hovercraft amfibi 1-kursi unik yang dapat melaju mulus di daratan maupun permukaan air.', 40000, 2, 539],
    ['sandking', 'Sandking', 'SUV & Offroad', 'Mobil rally offroad 2-kursi dengan suspensi tinggi untuk menaklukkan medan pegunungan.', 35000, 3, 495],
    ['journey', 'Journey', 'SUV & Offroad', 'Motorhome RV besar bergaya rumah berjalan untuk touring jarak jauh lintas kota.', 35000, 3, 508],
    ['mesa', 'Mesa', 'SUV & Offroad', 'Jeep offroad 2-kursi atap terbuka yang tangguh untuk petualangan alam bebas.', 30000, 4, 500],
    ['bandito', 'Bandito', 'SUV & Offroad', 'Buggy offroad rangka pipa 1-kursi ringan dengan traksi tinggi di jalur tanah dan pasir.', 30000, 4, 568],
    ['bf-injection', 'BF Injection', 'SUV & Offroad', 'Buggy pantai klasik 2-kursi dengan ban besar yang santai dikendarai di pesisir.', 25000, -1, 424],
    ['camper', 'Camper', 'SUV & Offroad', 'Van retro klasik bergaya hippie yang unik untuk berkumpul bersama teman.', 25000, -1, 483],
    ['quad', 'Quad', 'SUV & Offroad', 'Motor ATV 4-roda 2-kursi yang gesit untuk jalur pedesaan dan pantai.', 25000, -1, 471],
    ['stretch', 'Stretch', 'Kendaraan Darat', 'Limousine panjang eksklusif 4-kursi khusus pejabat, pengusaha, dan tamu VIP.', 40000, 2, 409],
    ['hotknife', 'Hotknife', 'Kendaraan Darat', 'Mobil klasik Hot Rod 2-kursi langka dengan mesin terbuka dan tampilan kolektor.', 40000, 2, 434],
    ['buffalo', 'Buffalo', 'Kendaraan Darat', 'Mobil muscle sport 2-kursi bertenaga besar dengan akselerasi mantap di jalan lurus.', 35000, 3, 402],
    ['phoenix', 'Phoenix', 'Kendaraan Darat', 'Muscle car klasik 2-kursi dengan desain kap mesin ikonik dan performa tinggi.', 35000, 3, 603],
    ['sultan', 'Sultan', 'Kendaraan Darat', 'Sedan sport JDM 4-kursi penggerak AWD yang mendukung modifikasi penuh di bengkel tuner.', 35000, 4, 560],
    ['elegy', 'Elegy', 'Kendaraan Darat', 'Coupe JDM 2-kursi legendaris spesialis drift dengan dukungan modifikasi bodi lengkap.', 35000, 4, 562],
    ['jester', 'Jester', 'Kendaraan Darat', 'Coupe JDM 2-kursi bergaya street racing dengan handling presisi dan full modifikasi.', 35000, 4, 559],
    ['slamvan', 'Slamvan', 'Kendaraan Darat', 'Pickup lowrider klasik 2-kursi bergaya kustom dengan suspensi hidrolik ikonik.', 35000, 4, 535],
    ['flash', 'Flash', 'Kendaraan Darat', 'Hatchback JDM 2-kursi lincah dan kompak dengan dukungan modifikasi tuner lengkap.', 30000, 5, 565],
    ['uranus', 'Uranus', 'Kendaraan Darat', 'Sport coupe JDM 2-kursi berdesain aerodinamis yang mudah dimodifikasi.', 30000, 5, 558],
    ['stratum', 'Stratum', 'Kendaraan Darat', 'Station wagon sport JDM 4-kursi berkapasitas luas dengan dukungan modifikasi lengkap.', 30000, 5, 561],
    ['windsor', 'Windsor', 'Kendaraan Darat', 'Roadster klasik Inggris 2-kursi atap terbuka dengan gaya vintage berkelas.', 25000, -1, 555],
    ['sentinel', 'Sentinel', 'Kendaraan Darat', 'Sedan eksekutif 4-kursi bergaya Eropa yang nyaman dan elegan untuk aktivitas harian.', 25000, -1, 405],
    ['sabre', 'Sabre', 'Kendaraan Darat', 'Muscle car klasik 2-kursi bertenaga dengan desain retro Amerika yang gagah.', 25000, -1, 475],
  ];

  const DEFAULT_PC_MEDIAFIRE_URL = 'https://www.mediafire.com/file/qepgvmrnteb6cbs/Bahan_GTA_SAMP_PC_LAPTOP.rar/file';
  const DEFAULT_GLOBAL_CFG = window.LHShared?.DEFAULT_GLOBAL_CONFIG || {};
  const DEFAULT_DISCORD_INVITE_URL = DEFAULT_GLOBAL_CFG.discordInviteUrl || 'https://discord.gg/XkyGGmVaH3';

  const EMBEDDED_DATA = {
    globalSettings: {
      serverName: DEFAULT_GLOBAL_CFG.serverName || 'LogHorizon City',
      discordInviteUrl: DEFAULT_DISCORD_INVITE_URL,
      serverIp: DEFAULT_GLOBAL_CFG.serverIp || '82.25.36.26:7035',
      serverMode: DEFAULT_GLOBAL_CFG.serverMode || 'N:RP V0.1.6',
      heroVideoActive: true,
      heroVideoUrl: '/assets/bg-hero.mp4',
      downloadLinks: {
        androidApkUrl: 'https://resa-mp.com',
        androidPlayStoreUrl: '',
        androidOfficialUrl: 'https://resa-mp.com',
        iosOtaManifestUrl: 'itms-services://?action=download-manifest&url=https%3A%2F%2Fresa-mp.com%2Fapi%2Fios%2Fmanifest',
        iosIpaUrl: 'https://resa-mp.com',
        iosOfficialUrl: 'https://resa-mp.com',
        pcClientUrl: DEFAULT_PC_MEDIAFIRE_URL,
        androidLauncherUrl: 'https://resa-mp.com',
      },
      welcomeBanner: {
        active: true,
        text: '🔥 SELAMAT DATANG DI LOGHORIZON CITY! Pemain baru dapat langsung mengklaim Starterpack Gratis di Bandara!',
        link: '#update',
      },
    },
    server: { name: 'LogHorizon City', ip: '82.25.36.26', port: 7035, mode: 'N:RP V0.1.6', discordUrl: DEFAULT_DISCORD_INVITE_URL, heroVideoActive: true, heroVideoUrl: '/assets/bg-hero.mp4' },
    announcement: { active: true, text: '🔥 SELAMAT DATANG DI LOGHORIZON CITY! Pemain baru dapat langsung mengklaim Starterpack Gratis di Bandara!', link: '#update' },
    popupAnnouncement: {
      active: true,
      badge: 'UPDATE KOTA • DESEMBER 2026',
      title: 'Update Portal & Server LogHorizon City (Desember 2026)',
      message: 'Pembaruan besar Portal & Server LogHorizon City telah hadir untuk kenyamanan seluruh warga:\n\n• IP Server Terbaru: Koneksi utama kota resmi menggunakan 82.25.36.26:7035 lengkap dengan pantauan jumlah pemain & ping secara real-time.\n• 11 Instansi & Fraksi Whitelist: Pembaruan daftar lengkap 11 instansi dan bisnis resmi kota yang siap membuka peluang karir warga.\n• Tampilan Baru & Navigasi Lebih Cepat: Desain portal lebih ringan di PC & HP, dilengkapi Pencarian Cepat (Ctrl+K), menu navigasi bawah di layar ponsel, serta Pengaturan Akun Warga yang lebih rapi.\n• Sesi Login Lebih Stabil: Perbaikan sistem masuk akun Discord agar warga tidak perlu login berulang kali saat membuka website.',
      ctaText: 'Lihat Catatan Pembaruan',
      ctaUrl: '#update',
      version: 20261212
    },
    serverUpdates: [
      {
        id: 1,
        version: 'v0.1.5 • 11 Des 2026',
        title: 'Pembaruan Besar Portal Warga & Pengaturan Akun',
        category: 'Website & Portal',
        highlights: [
          'Halaman Pengaturan Akun Warga (/settings) baru dengan 4 tab: Profil & Frame Avatar, Identitas UCP/IC, Privasi, dan Kelola Sesi Perangkat.',
          'Perbaikan sistem login Discord agar sesi bertahan hingga 30 hari tanpa perlu masuk berulang kali.',
          'Tombol pengumuman kota kini otomatis menutup popup dan mengarahkan langsung ke bagian tujuan dengan scroll mulus.',
        ],
        is_pinned: true,
        created_at: '2026-12-11T12:00:00.000Z',
      },
      {
        id: 2,
        version: 'v0.1.5 • 10 Des 2026',
        title: 'Migrasi IP Server Utama 82.25.36.26:7035 & Pantauan Live',
        category: 'Server & Gameplay',
        highlights: [
          'Alamat IP utama kota resmi menggunakan 82.25.36.26:7035 dengan koneksi lebih stabil untuk pemain PC & Android.',
          'Pantauan jumlah pemain online, ping, dan mode permainan N:RP V0.1.5 tampil real-time di halaman beranda.',
          'Pembaruan daftar lengkap 11 Instansi & Bisnis Whitelist resmi kota serta jalur Open Import Family & Badside.',
        ],
        is_pinned: false,
        created_at: '2026-12-10T18:00:00.000Z',
      },
      {
        id: 3,
        version: 'Update 10 Des 2026',
        title: 'Pencarian Cepat (Ctrl+K) & Navigasi Mobile Lebih Ergonomis',
        category: 'Website & Portal',
        highlights: [
          'Hadir fitur Pencarian Cepat (Ctrl+K) untuk mencari 11 fraksi, katalog kendaraan, salin IP, dan pintasan halaman secara instan.',
          'Menu navigasi bawah (Bottom Tab Bar) di layar HP agar akses antar bagian lebih nyaman dijangkau jempol.',
          'Penyederhanaan tata letak halaman utama, modal donasi, dan katalog kendaraan agar lebih ringan di semua perangkat.',
        ],
        is_pinned: false,
        created_at: '2026-12-10T10:00:00.000Z',
      },
      {
        id: 4,
        version: 'Update 8–9 Des 2026',
        title: 'Perbaikan Katalog Donasi, Hall of Fame & Info Server',
        category: 'Perbaikan Bug',
        highlights: [
          'Perbaikan sinkronisasi kuota slot kendaraan donasi dan riwayat kontribusi pada Hall of Fame Top Spender.',
          "Penambahan opsi 'Jangan tampilkan lagi' pada popup pengumuman kota serta tombol lonceng Info Server di navbar.",
          'Penyempurnaan tampilan struktur Tim Pengelola, Staff & Helper, serta Official Streamer di layar HP maupun Desktop.',
        ],
        is_pinned: false,
        created_at: '2026-12-08T16:00:00.000Z',
      },
    ],
    downloads: {
      androidApkUrl: 'https://resa-mp.com',
      androidPlayStoreUrl: '',
      androidOfficialUrl: 'https://resa-mp.com',
      iosOtaManifestUrl: 'itms-services://?action=download-manifest&url=https%3A%2F%2Fresa-mp.com%2Fapi%2Fios%2Fmanifest',
      iosIpaUrl: 'https://resa-mp.com',
      iosOfficialUrl: 'https://resa-mp.com',
      pcClientUrl: DEFAULT_PC_MEDIAFIRE_URL,
      androidLauncherUrl: 'https://resa-mp.com',
    },
    joinSteps: [
      { step: '01', icon: 'download', title: 'Download SA-MP / Launcher', description: 'Unduh klien SA-MP 0.3.DL untuk PC atau SA-MP Launcher di Android beserta plugin SA-MP Voice.' },
      { step: '02', icon: 'ucp', title: 'Buat Akun UCP', description: 'Gabung Discord resmi, verifikasi akun, lalu daftar UCP lewat bot untuk mendapatkan PIN akses.', ctaLabel: 'Gabung Discord', ctaUrl: DEFAULT_DISCORD_INVITE_URL },
      { step: '03', icon: 'connect', title: 'Masukkan IP 82.25.36.26:7035', description: 'Tambahkan server 82.25.36.26:7035 ke daftar Favorites launcher dan login dengan akun UCP-mu.' },
      { step: '04', icon: 'character', title: 'Mulai Roleplay', description: 'Buat karakter IC pertamamu (Nama_Belakang) dan klaim Starterpack Gratis di Bandara.' },
    ],
    propertyInfo: {
      active: true,
      icHouseBadge: 'Tersedia In-Game • Uang IC',
      icHouseTitle: 'Rumah Small & Medium (Beli Pakai Uang IC)',
      icHouseDescription: 'Rumah kategori Small dan Medium tersedia secara bebas di dalam kota dan dapat dibeli langsung menggunakan Uang IC (In-Character) tanpa perlu donasi OOC.',
      auctionBadge: 'Jadwal Resmi • 1 Bulan Sekali',
      auctionTitle: 'Lelang Resmi Kota (Sebulan Sekali)',
      auctionDescription: 'Setiap 1 bulan sekali diadakan Lelang Resmi Kota untuk memperebutkan Rumah Mappingan Eksklusif dan Kendaraan Limited Edition. Seluruh warga dapat ikut sesuai syarat lelang yang diumumkan.',
    },
    vehicleCategories: ['Rumah / Properti', 'Super Car', 'SUV & Offroad', 'Kendaraan Darat', 'Air Vehicle', 'Boats'],
    vehicles: [
      {
        id: 'rumah-high-class',
        name: 'Rumah Kategori High Class',
        modelId: 9101,
        category: 'Rumah / Properti',
        description: 'Hunian mewah High Class dengan lokasi strategis, interior luas, dan halaman eksklusif untuk gaya hidup kelas atas di LogHorizon City.',
        specs: 'Hunian mewah High Class dengan lokasi strategis, interior luas, dan halaman eksklusif untuk gaya hidup kelas atas di LogHorizon City.',
        price: 50000,
        original_price: 50000,
        discount_type: 'fixed',
        discount_amount: 20000,
        discount_percent: 40,
        discount_price: 30000,
        promo_badge: 'PROMO AKHIR TAHUN',
        sold: 0,
        maxSlot: -1,
        isUnlimited: true,
        image: '/assets/house-high-class.jpg?v=20261223-gtasa',
      },
      ...RAW_VEHICLES.map(([id, name, category, description, price, maxSlot, modelId]) => ({
        id, name, modelId, category, description, specs: description, price, sold: 0, maxSlot, ...(maxSlot <= 0 ? { isUnlimited: true } : {}),
        image: `https://assets.open.mp/assets/images/vehiclePictures/Vehicle_${modelId}.jpg`,
      })),
    ],
    rules: {
      cityRules: [
        { code: 'CR-01', title: 'Hormati Sesama Pemain & Staff', description: 'Dilarang berkata kasar/SARA atau melakukan pelecehan di jalur OOC.' },
        { code: 'CR-02', title: 'Dilarang RMT (Real Money Trading)', description: 'Jual beli aset/uang in-game dengan uang asli berakibat Banned Permanen.' },
        { code: 'CR-03', title: 'Dilarang Cheat / Mod Ilegal', description: 'Penggunaan program ketiga/cheat dilarang keras.' },
      ],
      criminalRules: [
        { code: 'KR-01', title: 'Roleplay Kriminal Wajar', description: 'Wajib memiliki alasan RP yang jelas sebelum melakukan aksi kriminal.' },
        { code: 'KR-02', title: 'Hormati Safezone', description: 'Dilarang melakukan perampokan di area Rumah Sakit, Kantor Polisi, dan Bandara.' },
      ],
      rpGlossary: [
        { title: 'RDM (Random Deathmatch)', description: 'Membunuh pemain lain tanpa alasan Roleplay yang jelas.' },
        { title: 'VDM (Vehicle Deathmatch)', description: 'Menabrak pemain lain secara sengaja menggunakan kendaraan.' },
        { title: 'MG (Metagaming)', description: 'Menggunakan informasi OOC (Discord/Stream) ke dalam situasi IC.' },
        { title: 'PG (Powergaming)', description: 'Melakukan aksi tidak masuk akal di dunia nyata atau memaksakan RP.' },
      ],
    },
    factions: [
      { id: 'kepolisian-daerah', icon: '🚔', category: 'Keamanan & Hukum', skinImage: 'https://assets.open.mp/assets/images/skins/280.png', name: 'Kepolisian Daerah LOGHORIZON CITY', description: 'Instansi penegak hukum, patroli keamanan, & penjaga ketertiban kota.', status: 'Open Recruitment' },
      { id: 'paramedis-kota', icon: '🚑', category: 'Medis & Darurat', skinImage: 'https://assets.open.mp/assets/images/skins/274.png', name: 'Paramedis Kota LOGHORIZON CITY', description: 'Layanan medis darurat, rumah sakit, & penyelamatan nyawa warga.', status: 'Open Recruitment' },
      { id: 'pring-sewu-beach-club', icon: '🏖️', category: 'Kuliner & Hiburan', skinImage: 'https://assets.open.mp/assets/images/skins/167.png', name: 'Pring Sewu Beach Club', description: 'Restoran tepi pantai dengan sajian kuliner lengkap sekaligus pusat hiburan & rekreasi warga.', status: 'Open Recruitment' },
      { id: 'pemerintah-daerah', icon: '🏛️', category: 'Pemerintahan', skinImage: 'https://assets.open.mp/assets/images/skins/147.png', name: 'Pemerintah Daerah LOGHORIZON CITY', description: 'Pusat administrasi kota, perizinan bisnis, & pelayanan publik warga.', status: 'Open Recruitment' },
      { id: 'bennys-automotive', icon: '🔧', category: 'Bengkel & Otomotif', skinImage: 'https://assets.open.mp/assets/images/skins/50.png', name: 'Bennys Automotive', description: 'Bengkel modifikasi kendaraan, perbaikan mesin, & layanan derek kota.', status: 'Open Recruitment' },
      { id: 'uber', icon: '🚕', category: 'Transportasi Publik', skinImage: 'https://assets.open.mp/assets/images/skins/255.png', name: 'Uber', description: 'Layanan transportasi publik, taksi resmi, & antar-jemput warga ke seluruh penjuru kota.', status: 'Open Recruitment' },
      { id: 'pinky-tiger-club', icon: '🪩', category: 'Hiburan Malam & VIP', skinImage: 'https://assets.open.mp/assets/images/skins/172.png', name: 'Pinky Tiger Club', description: 'Klub malam eksklusif, lounge VIP, & penyelenggara acara hiburan malam.', status: 'Open Recruitment' },
      { id: 'pewarta-berita-kota', icon: '🎙️', category: 'Media & Jurnalisme', skinImage: 'https://assets.open.mp/assets/images/skins/187.png', name: 'Pewarta Berita Kota LOGHORIZON CITY', description: 'Media jurnalisme, siaran berita terkini, & liputan langsung event kota.', status: 'Open Recruitment' },
      { id: 'driftking-workshop', icon: '🏎️', category: 'Tuning & Modifikasi', skinImage: 'https://assets.open.mp/assets/images/skins/268.png', name: 'DriftKing Workshop', description: 'Bengkel spesialis tuning performa balap, modif, & perawatan kendaraan.', status: 'Open Recruitment' },
      { id: 'jaya-abadi', icon: '🛠️', category: 'Bengkel & Servis', skinImage: 'https://assets.open.mp/assets/images/skins/309.png', name: 'Jaya Abadi', description: 'Bengkel perbaikan kendaraan, servis mesin, & kebutuhan otomotif warga kota.', status: 'Open Recruitment' },
      { id: 'sri-mersing-resto', icon: '🍛', category: 'Kuliner Nusantara', skinImage: 'https://assets.open.mp/assets/images/skins/168.png', name: 'Sri Mersing Resto', description: 'Restoran kuliner nusantara, layanan pesan-antar makanan, & katering kota.', status: 'Open Recruitment' },
    ],
    badsideImport: { status: 'Open Import', title: 'Open Import Family & Badside', description: 'LogHorizon City membuka pendaftaran dan import resmi untuk 4 jalur organisasi Badside.', tracks: ['Gangster', 'Motorcycle Club (MC)', 'Cartel', 'Mafia'] },
    gallery: [
      { title: 'Downtown Los Santos', caption: 'Pusat kota modern dan area aktivitas warga.', image: '/assets/gallery-los-santos.jpg' },
      { title: 'Santa Maria Beach', caption: 'Kawasan pantai dan tempat bersantai warga.', image: '/assets/gallery-santa-maria.jpg' },
      { title: 'Las Venturas Strip', caption: 'Distrik hiburan malam penuh lampu neon.', image: '/assets/gallery-las-venturas.jpg' },
      { title: 'Bukit Vinewood & Skyline Los Santos', caption: 'Panorama senja dari perbukitan Vinewood menghadap gemerlap pencakar langit Downtown Los Santos.', image: '/assets/gallery-vinewood.jpg?v=20261223-gtasa' },
      { title: 'Jembatan Gant Bridge San Fierro', caption: 'Ikon jembatan gantung merah San Fierro diselimuti kabut senja pesisir dan lampu kota.', image: '/assets/gallery-san-fierro.jpg?v=20261223-gtasa' },
      { title: 'Pelabuhan Kargo Ocean Docks', caption: 'Pusat logistik maritim, dermaga peti kemas, dan jalur distribusi kargo pekerja kota.', image: '/assets/gallery-dock-harbor.jpg?v=20261223-gtasa' },
    ],
    faq: [
      { question: 'Apakah bisa bermain di HP Android dan PC?', answer: 'Ya! LogHorizon City mendukung Cross-Platform PC (SA-MP 0.3.DL) & Android (SA-MP Launcher).' },
      { question: 'Bagaimana cara daftar akun?', answer: 'Gabung Discord resmi, verifikasi akun, lalu buat UCP lewat bot pendaftaran.' },
      { question: 'Di mana klaim Starterpack?', answer: 'Setelah masuk ke kota, langsung klaim Starterpack Gratis di Bandara.' },
    ],
    staff: [],
    divisionHeads: [],
    topSpenders: [
      { id: 1, nama_ic: 'Kaito_Takahashi', discord_username: 'kaito.t', total_donasi: 1250000, badge_title: 'Sultan LogHorizon', periode: 'monthly', is_anonymous: false, sort_order: 0 },
      { id: 2, nama_ic: 'Elena_Vance', discord_username: 'elenavance', total_donasi: 850000, badge_title: 'Royal Donatur', periode: 'monthly', is_anonymous: false, sort_order: 0 },
      { id: 3, nama_ic: 'Marcus_Veloce', discord_username: 'marcus_v', total_donasi: 620000, badge_title: 'Noble Patron', periode: 'monthly', is_anonymous: false, sort_order: 0 },
      { id: 4, nama_ic: 'Anonymous Sultan', discord_username: 'Disamarkan', total_donasi: 450000, badge_title: 'Elite Supporter', periode: 'monthly', is_anonymous: true, sort_order: 0 },
      { id: 5, nama_ic: 'Sora_Mizuki', discord_username: 'soramzk', total_donasi: 300000, badge_title: 'City Patron', periode: 'monthly', is_anonymous: false, sort_order: 0 },
      { id: 6, nama_ic: 'Kaito_Takahashi', discord_username: 'kaito.t', total_donasi: 3400000, badge_title: 'Grand Sultan LogHorizon', periode: 'all_time', is_anonymous: false, sort_order: 0 },
      { id: 7, nama_ic: 'Elena_Vance', discord_username: 'elenavance', total_donasi: 2150000, badge_title: 'Royal Legend', periode: 'all_time', is_anonymous: false, sort_order: 0 },
      { id: 8, nama_ic: 'Marcus_Veloce', discord_username: 'marcus_v', total_donasi: 1480000, badge_title: 'Imperial Donatur', periode: 'all_time', is_anonymous: false, sort_order: 0 },
      { id: 9, nama_ic: 'Anonymous Sultan', discord_username: 'Disamarkan', total_donasi: 920000, badge_title: 'Elite Supporter', periode: 'all_time', is_anonymous: true, sort_order: 0 },
    ],
    cityEvents: [
      { id: 1, title: 'Grand Prix Street Racing Los Santos', category: 'Balap Resmi', start_at: new Date(Date.now() + 2 * 86400000).toISOString(), end_at: new Date(Date.now() + 2 * 86400000 + 7200000).toISOString(), location_ic: 'Sirkuit Santa Maria Beach → Pier', reward: 'Uang IC $250.000 + Trofi Juara Kota', description: 'Kompetisi balap jalanan legal kelas Sport & Super Car dengan pengamanan Kepolisian & Paramedis.', is_featured: true },
      { id: 2, title: 'Konvoi Akbar & Pasar Malam Warga', category: 'Event Komunitas', start_at: new Date(Date.now() + 4 * 86400000).toISOString(), end_at: new Date(Date.now() + 4 * 86400000 + 7200000).toISOString(), location_ic: 'Bandara LS → Taman Balai Kota', reward: 'Doorprize $50.000 IC & Voucher Modif', description: 'Ajang kumpul seluruh warga baru dan veteran bersama 11 bisnis resmi kota.', is_featured: false },
      { id: 3, title: 'Sidang Raya Pemerintah & Operasi Gabungan', category: 'RP Besar', start_at: new Date(Date.now() + 6 * 86400000).toISOString(), end_at: new Date(Date.now() + 6 * 86400000 + 7200000).toISOString(), location_ic: 'Balai Kota Pershing Square', reward: 'Roleplay Politik & Penghargaan Warga', description: 'Rapat terbuka Pemerintah Kota bersama instansi SAPD, EMS, serta pimpinan 11 fraksi resmi.', is_featured: false },
    ],
    cityNews: [
      { slug: 'rekor-baru-warga-loghorizon-tembus-35-aktif-tadi-malam', title: 'Rekor Baru! Aktivitas Kota LogHorizon Membludak Tadi Malam, Tembus Lebih dari 35 Warga Aktif', summary: 'Suasana malam di LogHorizon City mencatat pencapaian luar biasa setelah jumlah populasi aktif menembus angka lebih dari 35 warga secara bersamaan, menandai tingginya antusiasme komunitas dalam berbagai aktivitas roleplay di seluruh penjuru kota.', category: 'Breaking News', cover_image: '/assets/news-night-crowd.jpg?v=20261223-gtasa', author_ic_name: 'Redaksi LHNews', is_breaking: true, views: 248, created_at: '2026-12-23T00:15:00.000Z' },
      { slug: 'grand-opening-pring-sewu-beach-club-santa-maria', title: 'Grand Opening Pring Sewu Beach Club Diserbu Ratusan Warga Pesisir Santa Maria', summary: 'Suasana malam pesisir Santa Maria Beach berubah meriah saat Pring Sewu resmi membuka panggung musik terbuka dan kuliner malam.', category: 'Hiburan & Gaya Hidup', cover_image: '/assets/gallery-santa-maria.jpg', author_ic_name: 'Aira_Nadine', is_breaking: true, views: 142, created_at: new Date(Date.now() - 7200000).toISOString() },
      { slug: 'patroli-terpadu-kepolisian-daerah-pengawasan-jalur-logistik', title: 'Kepolisian Daerah Perketat Patroli Jalur Logistik & Kawasan Pusat Kota Malam Hari', summary: 'Unit patroli Kepolisian Daerah mengerahkan personel gabungan di jalur utama kota demi memastikan keamanan pekerja malam.', category: 'Kriminal & Kepolisian', cover_image: '/assets/news-pd-patrol.jpg?v=20261223-gtasa', author_ic_name: 'Raka_Pratama', is_breaking: true, views: 198, created_at: new Date(Date.now() - 21600000).toISOString() },
      { slug: 'geliat-modifikasi-otomotif-bengkel-jaya-abadi-driftking', title: 'Geliat Otomotif Kota: Bengkel Jaya Abadi & DriftKing Ramai Antrean Tuning Jelang Akhir Pekan', summary: 'Menjelang jadwal balap resmi kota, dua bengkel legendaris mencatat lonjakan kunjungan mekanik untuk penyetelan mesin.', category: 'Bisnis & Otomotif', cover_image: '/assets/news-car-meet.jpg?v=20261223-gtasa', author_ic_name: 'Dimas_Kencana', is_breaking: false, views: 115, created_at: new Date(Date.now() - 50400000).toISOString() },
    ],
  };

  const SPECS = {
    infernus: 'Top Speed: 221 km/h • AWD', turismo: 'Top Speed: 215 km/h • RWD', bullet: 'Top Speed: 203 km/h • RWD',
    banshee: 'Top Speed: 201 km/h • RWD', cheetah: 'Top Speed: 192 km/h • RWD', 'super gt': 'Top Speed: 179 km/h • RWD',
    'zr-350': 'Top Speed: 186 km/h • RWD', comet: 'Top Speed: 184 km/h • AWD', buffalo: 'Top Speed: 186 km/h • RWD',
    'hotring racer': 'Top Speed: 214 km/h • RWD', huntley: 'Top Speed: 158 km/h • AWD SUV', rancher: 'Top Speed: 140 km/h • 4x4 SUV',
    sandking: 'Top Speed: 176 km/h • 4x4 Offroad', patriot: 'Top Speed: 157 km/h • 4x4 Tactical', mesa: 'Top Speed: 140 km/h • 4x4 Offroad',
    sultan: 'Top Speed: 169 km/h • AWD', elegy: 'Top Speed: 178 km/h • RWD', jester: 'Top Speed: 177 km/h • FWD',
    flash: 'Top Speed: 165 km/h • FWD', 'nrg-500': 'Top Speed: 176 km/h • Sport Bike', 'fcr-900': 'Top Speed: 164 km/h • Sport Bike',
    'pcj-600': 'Top Speed: 160 km/h • Street Bike', sanchez: 'Top Speed: 145 km/h • Offroad', 'bf-400': 'Top Speed: 158 km/h • Street Bike',
    maverick: 'Top Speed: 160 km/h • Helicopter', sparrow: 'Top Speed: 148 km/h • Helicopter', shamal: 'Top Speed: 270 km/h • Private Jet',
    dodo: 'Top Speed: 165 km/h • Prop Plane', jetmax: 'Top Speed: 180 km/h • Speedboat', speeder: 'Top Speed: 158 km/h • Speedboat',
  };

  let siteData = {
    ...JSON.parse(JSON.stringify(EMBEDDED_DATA)),
    topSpenders: [],
    serverUpdates: [],
    updates: [],
    cityEvents: [],
    events: [],
    cityNews: [],
    news: [],
  };
  let discordAvatars = {};
  let userSession = null;
  let userProfile = null;
  let activeCategory = 'Semua';
  let activeFactionFilter = 'Semua';
  let activeUpdateFilter = 'Semua';
  let updateSearchQuery = '';
  let showAllUpdates = false;
  let activeSpenderPeriod = 'monthly';
  let showAllVehicles = false;
  const POPULAR_VEHICLE_IDS = new Set(['infernus', 'bullet', 'sultan', 'maverick']);
  let searchQuery = '';
  let rulesSearchQuery = '';
  let selectedVehicle = null;
  let selectedVoucher = null;
  let isInitialDataLoaded = false;
  let lastUpdatedAt = null;
  let loadedFromD1 = false;
  const sessionClosedPopupVersions = new Set();

  const {
    escapeHtml,
    safeMediaUrl,
    safeLinkUrl,
    formatDateShortId,
    getJakartaMonthKey,
    formatMonthLabelId,
    calculateSpenderTier,
    resolveCanonicalStaffRole,
  } = window.LHShared;
  const formatRp = (n) => window.LHShared.formatRupiah(n);
  const formatAiMd = (s) => escapeHtml(s).split(/\r?\n/).map((line) => {
    const b = line.replace(/\*\*([^*\n]+)\*\*/g, '<strong class="text-white font-semibold">$1</strong>');
    const m = b.match(/^\s*(?:\*|-|•)\s+(.*)$/);
    return m ? `<div class="flex items-start gap-2 my-0.5"><span class="text-indigo-400 shrink-0">•</span><span>${m[1]}</span></div>` : b;
  }).join('<br>').replace(/(?:<br>){3,}/g, '<br><br>');

  const showToast = (msg, isError = false) => {
    if (window.LHShared?.showToast) window.LHShared.showToast(msg, isError);
  };

  const copyText = (text, msg) => window.LHShared.copyText(text, msg || 'Disalin!');

  // =========================================================================
  // 1. AUTH & CITIZEN HUB
  // =========================================================================

  function readCachedSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      const u = parsed.discordUser;
      if (!u || !u.id) return null;
      if (!Number.isFinite(parsed.savedAt) || Date.now() - parsed.savedAt > SESSION_CACHE_TTL_MS) return null;
      return {
        discordUser: {
          id: String(u.id),
          username: u.username || u.displayName || 'Warga',
          displayName: u.displayName || u.username || 'Warga',
          avatarUrl: u.avatarUrl || '',
          role: parsed.role || u.role || (parsed.isFounder ? 'owner' : parsed.isAdmin ? 'admin' : parsed.isStaff ? 'staff' : 'user'),
        },
        role: parsed.role || u.role || (parsed.isFounder ? 'owner' : parsed.isAdmin ? 'admin' : parsed.isStaff ? 'staff' : 'user'),
        can_access_admin_panel: Number(parsed.can_access_admin_panel ?? (parsed.canAccessAdminPanel ? 1 : 0)),
        is_lhnews: Number(parsed.is_lhnews ?? (parsed.canAccessNewsPanel || parsed.isLhNews || parsed.isFounder ? 1 : 0)),
        isAdmin: Boolean(parsed.isAdmin),
        isStaff: Boolean(parsed.isStaff),
        isLhNews: Boolean(parsed.isLhNews || parsed.canAccessNewsPanel || parsed.isFounder),
        canAccessAdminPanel: Boolean(parsed.canAccessAdminPanel),
        canAccessStaffPanel: Boolean(parsed.canAccessStaffPanel || parsed.isStaff || parsed.isAdmin || parsed.canAccessAdminPanel),
        canAccessNewsPanel: Boolean(parsed.canAccessNewsPanel || parsed.isLhNews || parsed.isFounder),
        isFounder: Boolean(parsed.isFounder),
        staffRole: parsed.staffRole || '',
      };
    } catch {
      return null;
    }
  }

  function writeCachedSession(sessionObj) {
    if (!sessionObj?.discordUser?.id) return;
    try {
      const u = sessionObj.discordUser;
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        discordUser: {
          id: String(u.id),
          username: u.username || u.displayName || 'Warga',
          displayName: u.displayName || u.username || 'Warga',
          avatarUrl: u.avatarUrl || '',
          role: sessionObj.role || u.role || 'user',
        },
        role: sessionObj.role || u.role || 'user',
        can_access_admin_panel: sessionObj.canAccessAdminPanel ? 1 : 0,
        is_lhnews: sessionObj.canAccessNewsPanel || sessionObj.isLhNews || sessionObj.isFounder ? 1 : 0,
        isAdmin: Boolean(sessionObj.isAdmin),
        isStaff: Boolean(sessionObj.isStaff),
        isLhNews: Boolean(sessionObj.isLhNews || sessionObj.canAccessNewsPanel || sessionObj.isFounder),
        canAccessAdminPanel: Boolean(sessionObj.canAccessAdminPanel),
        canAccessStaffPanel: Boolean(sessionObj.canAccessStaffPanel),
        canAccessNewsPanel: Boolean(sessionObj.canAccessNewsPanel || sessionObj.isLhNews || sessionObj.isFounder),
        isFounder: Boolean(sessionObj.isFounder),
        staffRole: sessionObj.staffRole || '',
        savedAt: Date.now(),
      }));
    } catch {}
  }

  function clearCachedSession() {
    try {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem('lhc_discord_session');
      localStorage.removeItem('discord_user');
      sessionStorage.removeItem('lhc_admin_session');
    } catch {}
  }

  function applyAuthUIState() {
    const u = userSession?.discordUser;
    const role = userSession?.role || u?.role || 'user';
    const isFounder = Boolean(userSession?.isFounder || role === 'owner' || role === 'founder');
    const canAdminPanel = Boolean(userSession?.canAccessAdminPanel);
    const canStaffPanel = Boolean(userSession?.canAccessStaffPanel || canAdminPanel || userSession?.isStaff);
    const canNewsPanel = Boolean(userSession?.canAccessNewsPanel || userSession?.isLhNews || role === 'lhnews' || isFounder);
    const loginEls = document.querySelectorAll('#discord-login-btn, #mobile-discord-login, #nav-login-btn, #mobile-login-btn, [data-auth-login]');

    const roleBadgeShort = isFounder
      ? 'Owner'
      : role === 'admin'
        ? 'Admin'
        : canStaffPanel
          ? 'Staff'
          : canNewsPanel
            ? 'LHNews'
            : 'Warga';
    const roleBadgeLong = isFounder
      ? '👑 OWNER / FOUNDER'
      : role === 'admin' && canAdminPanel
        ? '⭐ ADMIN'
        : role === 'admin' && !canAdminPanel
          ? '🛡️ ADMIN (STAFF)'
          : canStaffPanel
            ? `🛡️ ${(userSession?.staffRole || 'STAFF').toUpperCase()}`
            : canNewsPanel
              ? '🎙️ PEWARTA LHNEWS'
              : 'WARGA KOTA';

    if (u?.id) {
      loginEls.forEach((el) => {
        el.classList.add('hidden');
        el.style.setProperty('display', 'none', 'important');
      });
      syncBodyModalLock();
      $('discord-profile-wrapper')?.classList.remove('hidden');
      $('mobile-drawer-profile')?.classList.remove('hidden');
      if ($('discord-nav-avatar')) {
        $('discord-nav-avatar').src = safeMediaUrl(u.avatarUrl, '/assets/Logo%20LHC.png');
        $('discord-nav-avatar').classList.toggle('founder-avatar-ring', isFounder);
      }
      $('discord-nav-crown')?.classList.toggle('hidden', !isFounder);
      const founderSlot = $('discord-dropdown-founder-slot');
      if (founderSlot) {
        founderSlot.innerHTML = isFounder
          ? '<div id="discord-dropdown-founder-banner" class="mb-1.5 px-2.5 py-1.5 rounded-xl founder-card-surface border text-center"><span class="founder-badge-pill inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider">👑 FOUNDER / OWNER</span></div>'
          : '';
      }
      if ($('discord-nav-name')) {
        $('discord-nav-name').textContent = u.displayName || u.username || 'Warga';
        $('discord-nav-name').classList.toggle('founder-name-gold', isFounder);
      }
      if ($('discord-nav-role-badge')) {
        $('discord-nav-role-badge').textContent = roleBadgeShort;
        $('discord-nav-role-badge').className = 'hidden lg:inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider ' + (
          isFounder
            ? 'bg-violet-500/20 text-violet-300 border border-violet-400/40'
            : role === 'admin'
              ? 'bg-purple-500/20 text-purple-200 border border-purple-400/35'
              : canStaffPanel
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                : 'bg-white/10 text-zinc-300'
        );
      }
      if ($('discord-dropdown-role-label')) {
        $('discord-dropdown-role-label').textContent = roleBadgeLong;
        $('discord-dropdown-role-label').className = 'font-bold ' + (
          isFounder ? 'text-violet-300' : role === 'admin' ? 'text-purple-300' : canStaffPanel ? 'text-emerald-300' : 'text-zinc-200'
        );
      }
      if ($('mobile-drawer-avatar')) {
        $('mobile-drawer-avatar').src = safeMediaUrl(u.avatarUrl, '/assets/Logo%20LHC.png');
        $('mobile-drawer-avatar').classList.toggle('founder-avatar-ring', isFounder);
      }
      $('mobile-drawer-crown')?.classList.toggle('hidden', !isFounder);
      if ($('mobile-drawer-role-badge')) {
        $('mobile-drawer-role-badge').textContent = roleBadgeLong;
        $('mobile-drawer-role-badge').classList.toggle('text-violet-300', isFounder);
      }
      if ($('mobile-drawer-name')) {
        $('mobile-drawer-name').textContent = u.displayName || u.username || 'Warga';
        $('mobile-drawer-name').classList.toggle('founder-name-gold', isFounder);
      }

      const navPanelSlot = $('discord-nav-panel-links');
      if (navPanelSlot) {
        const navParts = [];
        if (canAdminPanel) {
          navParts.push('<a id="discord-admin-link" href="/admin" class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-indigo-300 hover:bg-indigo-500/20 hover:text-white"><span>Admin Panel</span><span class="px-1.5 py-0.5 rounded bg-indigo-500/20 text-[9px] font-bold uppercase text-indigo-200">CMS</span></a>');
        }
        if (canStaffPanel) {
          navParts.push('<a id="discord-staff-link" href="/staff" class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 hover:text-white"><span>Staff Panel</span><span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-[9px] font-bold uppercase text-emerald-200">Ops</span></a>');
        }
        if (canNewsPanel) {
          navParts.push('<a id="discord-news-link" href="/news-panel" class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-violet-300 hover:bg-violet-500/20 hover:text-white"><span>Redaksi LHNews</span><span class="px-1.5 py-0.5 rounded bg-violet-500/20 text-[9px] font-bold uppercase text-zinc-200">Pers</span></a>');
        }
        navPanelSlot.innerHTML = navParts.join('');
      }

      const mobilePanelSlot = $('mobile-drawer-panel-links');
      if (mobilePanelSlot) {
        const mobParts = [];
        if (canAdminPanel) {
          mobParts.push('<a id="mobile-discord-admin" href="/admin" class="min-h-[44px] w-full flex items-center justify-center rounded-xl bg-indigo-600/20 border border-indigo-500/40 text-xs text-indigo-200 font-bold">Admin Panel</a>');
        }
        if (canStaffPanel) {
          mobParts.push('<a id="mobile-discord-staff" href="/staff" class="min-h-[44px] w-full flex items-center justify-center rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-xs text-emerald-200 font-bold">Staff Panel</a>');
        }
        if (canNewsPanel) {
          mobParts.push('<a id="mobile-discord-news" href="/news-panel" class="min-h-[44px] w-full flex items-center justify-center rounded-xl bg-violet-600/20 border border-violet-500/40 text-xs text-zinc-200 font-bold">Redaksi LHNews</a>');
        }
        mobilePanelSlot.innerHTML = mobParts.join('');
      }
    } else {
      loginEls.forEach((el) => {
        el.style.removeProperty('display');
        el.classList.remove('hidden');
      });
      $('discord-profile-wrapper')?.classList.add('hidden');
      $('mobile-drawer-profile')?.classList.add('hidden');
      $('discord-nav-crown')?.classList.add('hidden');
      $('mobile-drawer-crown')?.classList.add('hidden');
      if ($('discord-dropdown-founder-slot')) $('discord-dropdown-founder-slot').innerHTML = '';
      if ($('discord-nav-panel-links')) $('discord-nav-panel-links').innerHTML = '';
      if ($('mobile-drawer-panel-links')) $('mobile-drawer-panel-links').innerHTML = '';
    }
  }

  async function syncAuthUI() {
    if (!userSession) {
      const cached = readCachedSession();
      if (cached) {
        userSession = cached;
        applyAuthUIState();
      }
    }

    lastAuthCheckAt = Date.now();
    try {
      const response = await fetch(`/api/me?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' });
      if (response.ok) {
        const session = await response.json();
        if (session?.authenticated && session.user?.id) {
          const role = session.role || (session.isFounder ? 'owner' : session.isAdmin ? 'admin' : session.isStaff ? 'staff' : 'user');
          const canAdminPanel = Boolean(session.canAccessAdminPanel);
          const canStaffPanel = Boolean(session.canAccessStaffPanel || canAdminPanel || session.isStaff);
          userSession = {
            discordUser: {
              ...session.user,
              role,
              authType: session.authType || session.user.authType || 'discord',
            },
            authType: session.authType || session.user.authType || 'discord',
            role,
            can_access_admin_panel: canAdminPanel ? 1 : 0,
            is_lhnews: Boolean(session.canAccessNewsPanel || session.isLhNews || session.isOwner || role === 'owner') ? 1 : 0,
            isAdmin: canAdminPanel,
            canAccessCoreCms: canAdminPanel,
            isStaff: canStaffPanel,
            isLhNews: Boolean(session.canAccessNewsPanel || session.isLhNews || session.isOwner || role === 'owner'),
            isHelperOnly: Boolean(session.isHelperOnly),
            panelType: session.panelType || (canAdminPanel ? 'admin' : canStaffPanel ? 'staff' : 'none'),
            panelUrl: session.panelUrl || (canAdminPanel ? '/admin' : canStaffPanel ? '/staff' : '/'),
            canAccessAdminPanel: canAdminPanel,
            canAccessStaffPanel: canStaffPanel,
            canAccessNewsPanel: Boolean(session.canAccessNewsPanel || session.isLhNews || session.isOwner || role === 'owner'),
            isFounder: Boolean(session.isOwner || session.isFounder || role === 'owner'),
            staffRole: session.staffRole || '',
          };
          writeCachedSession(userSession);
          applyAuthUIState();
          loadUserProfile();
          return;
        }
        if (session && session.authenticated === false) {
          userSession = null;
          userProfile = null;
          clearCachedSession();
          applyAuthUIState();
          return;
        }
      } else if (response.status === 401) {
        userSession = null;
        userProfile = null;
        clearCachedSession();
        applyAuthUIState();
        return;
      } else {
        console.warn(`[LHC] Cek sesi sementara gagal (HTTP ${response.status}), mempertahankan sesi lokal.`);
        applyAuthUIState();
        return;
      }
    } catch (error) {
      console.warn('[LHC] Cek sesi sementara gagal, mempertahankan sesi lokal:', error);
      applyAuthUIState();
      return;
    }
    applyAuthUIState();
  }

  function initAuthUI() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('login') === 'success') {
        clearCachedSession();
        showToast('Berhasil login dengan akun Discord!');
        params.delete('login');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
      if (params.get('auth_error')) {
        const errCode = params.get('auth_error');
        const errMessages = {
          oauth_cancelled: 'Login Discord dibatalkan.',
          invalid_oauth_state: 'Sesi OAuth kedaluwarsa atau state tidak cocok. Silakan klik Login kembali.',
          discord_not_configured: 'Konfigurasi Discord OAuth belum aktif di server.',
          invalid_redirect_uri: 'Redirect URI Discord OAuth tidak valid.',
          token_exchange_failed: 'Gagal menukar kode otorisasi dengan Discord. Silakan coba lagi.',
          user_fetch_failed: 'Gagal mengambil profil akun dari Discord API.',
          callback_internal_error: 'Terjadi gangguan internal saat memproses login Discord.',
        };
        showToast(errMessages[errCode] || `Login Discord gagal (${errCode}).`);
        params.delete('auth_error');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
      if (params.get('unauthorized')) {
        const unauthType = params.get('unauthorized');
        showToast(unauthType === 'lhnews'
          ? 'Akses Redaksi LHNews khusus untuk Jurnalis LHNews atau Founder.'
          : 'Akses panel ditolak. Role Anda hanya memiliki akses halaman publik.');
        params.delete('unauthorized');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch {}
    syncAuthUI();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Date.now() - lastAuthCheckAt > 5 * 60 * 1000) {
        syncAuthUI();
      }
    });
    $('discord-profile-btn')?.addEventListener('click', (e) => { e.stopPropagation(); $('discord-nav-dropdown')?.classList.toggle('hidden'); });
    $('discord-nav-dropdown')?.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => $('discord-nav-dropdown')?.classList.add('hidden')));
    document.addEventListener('click', () => $('discord-nav-dropdown')?.classList.add('hidden'));
    const doLogout = async () => {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'include',
        });
      } catch (error) {
        console.error('[LHC] Gagal mengakhiri sesi Discord:', error);
      }
      userSession = null;
      userProfile = null;
      clearCachedSession();
      window.location.reload();
    };
    $('discord-logout-btn')?.addEventListener('click', doLogout);
    $('mobile-drawer-logout')?.addEventListener('click', doLogout);
    $('discord-login-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      openCitizenHub('identity');
    });
    $('mobile-discord-login')?.addEventListener('click', (e) => {
      e.preventDefault();
      openCitizenHub('identity');
    });
    initCitizenHubModal();
  }

  async function loadUserProfile(includeTickets = true) {
    if (!userSession?.discordUser?.id) return null;
    try {
      const qs = includeTickets ? '?include=tickets' : '';
      const res = await fetch(`/api/profile${qs}`, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.success && data.profile) {
        userProfile = data.profile;
        const customAv = userProfile.custom_avatar_url ? safeMediaUrl(userProfile.custom_avatar_url, '') : '';
        if (customAv) {
          if ($('discord-nav-avatar')) $('discord-nav-avatar').src = customAv;
          if ($('mobile-drawer-avatar')) $('mobile-drawer-avatar').src = customAv;
        }
        try {
          localStorage.setItem('lh_compact_mobile', userProfile.compact_mobile_ui ? '1' : '0');
          document.body.classList.toggle('compact-mobile', Boolean(userProfile.compact_mobile_ui));
        } catch {}
        populateProfileModal(data);
        return data;
      }
    } catch {}
    return null;
  }

  function populateProfileModal(data) {
    const p = data?.profile || userProfile;
    if (!p) return;
    const summary = data?.summary || {};
    const orders = Array.isArray(data?.orders) ? data.orders : [];

    if ($('prof-modal-avatar')) $('prof-modal-avatar').src = safeMediaUrl(p.avatar_url, '/assets/Logo%20LHC.png');
    if ($('prof-modal-display-name')) $('prof-modal-display-name').textContent = p.global_name || p.username || 'Warga LogHorizon';
    if ($('prof-modal-discord-meta')) {
      const isUcpAcc = String(p.discord_id || '').startsWith('ucp:');
      $('prof-modal-discord-meta').textContent = isUcpAcc
        ? `Akun UCP • @${p.username || '-'}`
        : `@${p.username || '-'} • ID: ${p.discord_id || '-'}`;
    }

    if ($('prof-ucp-name')) $('prof-ucp-name').value = p.ucp_name || '';
    if ($('prof-ic-name')) $('prof-ic-name').value = p.ic_name || '';
    if ($('prof-platform')) $('prof-platform').value = p.platform === 'Android' ? 'Android' : 'PC';
    if ($('prof-bio')) $('prof-bio').value = p.bio || '';
    if ($('prof-anonymous')) $('prof-anonymous').checked = Boolean(p.is_anonymous_spender);
    if ($('prof-notify-popup')) $('prof-notify-popup').checked = p.notify_popup !== false;
    if ($('prof-notify-sound')) $('prof-notify-sound').checked = p.notify_sound !== false;

    if ($('prof-summary-tier')) $('prof-summary-tier').textContent = summary.currentTier || 'Warga Reguler';
    if ($('prof-summary-monthly')) $('prof-summary-monthly').textContent = formatRp(summary.monthlyTotal || 0);
    if ($('prof-summary-alltime')) $('prof-summary-alltime').textContent = formatRp(summary.allTimeTotal || 0);

    const ordersEl = $('prof-orders-list');
    const history = Array.isArray(data?.history) ? data.history : [];
    if (ordersEl) {
      if (orders.length === 0 && history.length === 0) {
        ordersEl.innerHTML = '<div class="p-4 rounded-xl bg-black/30 border border-white/10 text-xs text-zinc-400 text-center">Belum ada riwayat pesanan atau transaksi donasi.</div>';
      } else {
        const historyHtml = history
          .map(
            (h) => `
              <div class="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <div class="text-xs font-bold text-white truncate">🏎️ ${escapeHtml(h.item_name)}</div>
                  <div class="text-[10px] text-zinc-400 truncate">IC: ${escapeHtml(h.ic_name)} • ${h.created_at ? new Date(h.created_at).toLocaleDateString('id-ID') : '-'}</div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <span class="text-xs font-bold text-emerald-300">${formatRp(h.amount)}</span>
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Tercatat</span>
                </div>
              </div>`
          )
          .join('');
        const pendingOrdersHtml = orders
          .filter((o) => o.status !== 'approved')
          .map((o) => {
            const stBadge =
              o.status === 'rejected'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">Ditolak</span>'
                : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-violet-300 border border-violet-500/30">Pending</span>';
            return `
              <div class="p-3 rounded-xl bg-black/35 border border-white/10 flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <div class="text-xs font-bold text-white truncate">${escapeHtml(o.vehicle_name)}</div>
                  <div class="text-[10px] text-zinc-400 truncate">IC: ${escapeHtml(o.ic_name)} • ${o.created_at ? new Date(o.created_at).toLocaleDateString('id-ID') : '-'}</div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <span class="text-xs font-bold text-indigo-300">${formatRp(o.price)}</span>
                  ${stBadge}
                </div>
              </div>`;
          })
          .join('');
        ordersEl.innerHTML = historyHtml + pendingOrdersHtml;
      }
    }
  }

  function syncBodyModalLock() {
    const hasOpenModal = ['order-modal', 'server-announcement-modal', 'citizen-hub-modal', 'gallery-lightbox-modal', 'command-palette-modal']
      .some((id) => $(id)?.classList.contains('open'));
    const mobileMenuOpen = $('mobile-menu')?.classList.contains('translate-x-0');
    document.body.classList.toggle('modal-open', Boolean(hasOpenModal || mobileMenuOpen));
  }

  function showModalEl(modal) {
    if (!modal) return;
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => modal.classList.add('open'));
    syncBodyModalLock();
  }

  function hideModalEl(modal) {
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    syncBodyModalLock();
    setTimeout(() => {
      if (!modal.classList.contains('open')) modal.classList.add('hidden');
    }, 220);
  }

  let activeHubTab = 'identity';

  function switchCitizenHubTab(tabId = 'identity', bugSubTab = 'create') {
    const validTabs = ['identity', 'orders', 'tickets'];
    activeHubTab = validTabs.includes(tabId) ? tabId : 'identity';
    const loggedIn = Boolean(userSession?.discordUser?.id);
    const modal = $('citizen-hub-modal');
    if (!modal) return;

    modal.querySelectorAll('.hub-tab-btn').forEach((btn) => {
      const sel = btn.getAttribute('data-hub-tab') === activeHubTab;
      btn.classList.toggle('active', sel);
      btn.setAttribute('aria-selected', sel ? 'true' : 'false');
      btn.classList.toggle('font-bold', sel);
      btn.classList.toggle('text-white', sel);
      btn.classList.toggle('font-semibold', !sel);
      btn.classList.toggle('text-zinc-300', !sel);
    });

    $('hub-guest-gate')?.classList.toggle('hidden', loggedIn);
    $('user-profile-form')?.classList.toggle('hidden', !loggedIn || activeHubTab !== 'identity');
    $('hub-panel-orders')?.classList.toggle('hidden', !loggedIn || activeHubTab !== 'orders');
    $('hub-panel-tickets')?.classList.toggle('hidden', !loggedIn || activeHubTab !== 'tickets');

    if (loggedIn && activeHubTab === 'tickets') {
      switchBugModalTab(bugSubTab);
    }
  }

  async function openCitizenHub(initialTab = 'identity', bugSubTab = 'create') {
    const modal = $('citizen-hub-modal');
    if (!modal) return;
    $('discord-nav-dropdown')?.classList.add('hidden');
    if ($('mobile-menu')?.classList.contains('translate-x-0')) {
      $('mobile-menu-close')?.click();
    }
    const u = userSession?.discordUser;
    if (u?.id) {
      const isUcpUser = String(u.id || '').startsWith('ucp:') || userSession?.authType === 'ucp';
      if ($('prof-modal-avatar')) $('prof-modal-avatar').src = safeMediaUrl(u.avatarUrl, '/assets/Logo%20LHC.png');
      if ($('prof-modal-display-name')) $('prof-modal-display-name').textContent = u.displayName || u.username || 'Warga LogHorizon';
      if ($('prof-modal-discord-meta')) {
        $('prof-modal-discord-meta').textContent = isUcpUser
          ? `Akun UCP • @${u.username || '-'}`
          : `@${u.username || '-'} • ID: ${u.id}`;
      }
      if ($('bug-identity-bar')) {
        $('bug-identity-bar').textContent = isUcpUser
          ? `Pelapor: ${u.displayName || u.username} (Akun UCP)`
          : `Pelapor: ${u.displayName || u.username} (Discord ID: ${u.id})`;
      }
      if (!userProfile) {
        loadUserProfile(true).then(() => {
          if ($('bug-ucp') && !$('bug-ucp').value && userProfile?.ucp_name) $('bug-ucp').value = userProfile.ucp_name;
          if ($('bug-ic') && !$('bug-ic').value && userProfile?.ic_name) $('bug-ic').value = userProfile.ic_name;
        }).catch(() => {});
      } else {
        if ($('bug-ucp') && !$('bug-ucp').value && userProfile.ucp_name) $('bug-ucp').value = userProfile.ucp_name;
        if ($('bug-ic') && !$('bug-ic').value && userProfile.ic_name) $('bug-ic').value = userProfile.ic_name;
      }
    } else {
      if ($('prof-modal-display-name')) $('prof-modal-display-name').textContent = 'Portal Warga LogHorizon';
      if ($('prof-modal-discord-meta')) $('prof-modal-discord-meta').textContent = 'Masuk via Discord atau Akun UCP Instan';
    }
    $('prof-error')?.classList.add('hidden');
    $('bug-form-error')?.classList.add('hidden');
    switchCitizenHubTab(initialTab, bugSubTab);
    showModalEl(modal);
  }

  function initCitizenHubModal() {
    const modal = $('citizen-hub-modal');
    if (!modal) return;
    const closeHub = () => {
      hideModalEl(modal);
    };
    $('close-citizen-hub-btn')?.addEventListener('click', closeHub);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeHub(); });

    modal.querySelectorAll('.hub-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchCitizenHubTab(btn.getAttribute('data-hub-tab') || 'identity', 'create');
      });
    });

    $('discord-profile-settings-btn')?.addEventListener('click', () => openCitizenHub('identity'));
    $('mobile-profile-settings-btn')?.addEventListener('click', () => openCitizenHub('identity'));

    // Instant UCP Login / Register Form
    let ucpAuthMode = 'login';
    const setUcpMode = (nextMode) => {
      ucpAuthMode = nextMode === 'register' ? 'register' : 'login';
      const isReg = ucpAuthMode === 'register';
      const loginTab = $('ucp-mode-login');
      const regTab = $('ucp-mode-register');
      if (loginTab) {
        loginTab.className = `min-h-[36px] rounded-lg text-xs cursor-pointer ${!isReg ? 'bg-violet-500/20 border border-violet-400/40 font-bold text-white' : 'border border-transparent font-semibold text-zinc-400 hover:text-white'}`;
      }
      if (regTab) {
        regTab.className = `min-h-[36px] rounded-lg text-xs cursor-pointer ${isReg ? 'bg-violet-500/20 border border-violet-400/40 font-bold text-white' : 'border border-transparent font-semibold text-zinc-400 hover:text-white'}`;
      }
      $('ucp-auth-ic-wrap')?.classList.toggle('hidden', !isReg);
      if ($('ucp-auth-submit')) {
        $('ucp-auth-submit').textContent = isReg ? 'Daftar & Langsung Masuk' : 'Masuk dengan Akun UCP';
      }
      $('ucp-auth-error')?.classList.add('hidden');
    };
    $('ucp-mode-login')?.addEventListener('click', () => setUcpMode('login'));
    $('ucp-mode-register')?.addEventListener('click', () => setUcpMode('register'));

    $('ucp-auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('ucp-auth-error');
      const submitBtn = $('ucp-auth-submit');
      if (errEl) errEl.classList.add('hidden');
      const payload = {
        mode: ucpAuthMode,
        ucp_username: $('ucp-auth-username')?.value.trim() || '',
        password: $('ucp-auth-pin')?.value || '',
        ic_name: ucpAuthMode === 'register' ? ($('ucp-auth-ic')?.value.trim() || '') : '',
      };
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = ucpAuthMode === 'register' ? 'Mendaftarkan...' : 'Memverifikasi...';
      }
      try {
        const res = await fetch('/api/auth/ucp-login', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Gagal masuk dengan akun UCP.');
        clearCachedSession();
        await syncAuthUI();
        if ($('ucp-auth-pin')) $('ucp-auth-pin').value = '';
        showToast(data.message || 'Berhasil masuk dengan akun UCP!');
        const u = userSession?.discordUser;
        if (u?.id) {
          if ($('prof-modal-display-name')) $('prof-modal-display-name').textContent = u.displayName || u.username || 'Warga';
          if ($('prof-modal-discord-meta')) $('prof-modal-discord-meta').textContent = `Akun UCP • @${u.username || '-'}`;
          if ($('bug-identity-bar')) $('bug-identity-bar').textContent = `Pelapor: ${u.displayName || u.username} (Akun UCP)`;
        }
        switchCitizenHubTab('identity');
      } catch (err) {
        if (errEl) {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden');
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = ucpAuthMode === 'register' ? 'Daftar & Langsung Masuk' : 'Masuk dengan Akun UCP';
        }
      }
    });

    $('user-profile-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('prof-error');
      const saveBtn = $('prof-save-btn');
      if (errEl) errEl.classList.add('hidden');
      const payload = {
        ucp_name: $('prof-ucp-name')?.value.trim() || '',
        ic_name: $('prof-ic-name')?.value.trim() || '',
        platform: $('prof-platform')?.value === 'Android' ? 'Android' : 'PC',
        bio: $('prof-bio')?.value.trim() || '',
        is_anonymous_spender: Boolean($('prof-anonymous')?.checked),
        notify_popup: Boolean($('prof-notify-popup')?.checked),
        notify_sound: Boolean($('prof-notify-sound')?.checked),
      };
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Menyimpan...'; }
      try {
        const res = await fetch('/api/profile', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Gagal menyimpan profil.');
        userProfile = data.profile;
        showToast('Pengaturan identitas & privasi berhasil disimpan!');
        await loadUserProfile(false);
        await loadAndRenderAllData(true, true);
      } catch (err) {
        if (errEl) { errEl.textContent = err.message; errEl.classList.remove('hidden'); }
      } finally {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Simpan Identitas & Privasi'; }
      }
    });
  }

  // =========================================================================
  // 2. NAVIGATION, HERO VIDEO & SERVER STATUS
  // =========================================================================
  let activeNavSection = 'beranda';

  function updateActiveNav(sectionId) {
    const normalized = (sectionId === 'hall-of-fame' || sectionId === 'donasi')
      ? 'donasi'
      : (sectionId === 'fraksi' || sectionId === 'karir' || sectionId === 'galeri' || sectionId === 'faq' || sectionId === 'tim')
        ? 'fraksi'
        : (sectionId === 'cara-main' || sectionId === 'spesifikasi' || sectionId === 'peraturan')
          ? 'cara-main'
          : 'beranda';
    activeNavSection = normalized;

    const desktopNav = $('desktop-nav');
    const pill = $('nav-active-pill');
    if (desktopNav && pill) {
      const links = Array.from(desktopNav.querySelectorAll('.nav-link[data-nav-section]'));
      const activeLink = links.find((a) => a.getAttribute('data-nav-section') === normalized) || links[0];
      links.forEach((a) => {
        if (a === activeLink) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      if (activeLink && desktopNav.offsetWidth > 0) {
        const left = activeLink.offsetLeft;
        const width = activeLink.offsetWidth;
        requestAnimationFrame(() => {
          pill.style.transform = `translate3d(${left}px, 0, 0) scaleX(${(width / 100).toFixed(4)})`;
          pill.style.opacity = '1';
        });
      }
    }

    const mobileDock = $('mobile-bottom-nav');
    if (mobileDock) {
      const mobileTabs = mobileDock.querySelectorAll('[data-mobile-tab]');
      const mobileMatch = ['beranda', 'cara-main', 'donasi', 'fraksi'].includes(normalized) ? normalized : 'beranda';
      mobileTabs.forEach((tab) => {
        if (tab.getAttribute('data-mobile-tab') === mobileMatch) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
      });
    }
  }

  function initNavigation() {
    if ($('current-year')) $('current-year').textContent = String(new Date().getFullYear());
    let lastScrollY = window.scrollY;
    let scrollRaf = 0;
    let isProgrammaticScrolling = false;
    let scrollUnlockTimer = null;
    const scrollMilestones = [
      { id: 'beranda', nav: 'beranda', top: 0 },
      { id: 'cara-main', nav: 'cara-main', top: 0 },
      { id: 'hall-of-fame', nav: 'donasi', top: 0 },
      { id: 'donasi', nav: 'donasi', top: 0 },
      { id: 'fraksi', nav: 'fraksi', top: 0 },
      { id: 'karir', nav: 'fraksi', top: 0 },
    ];

    const measureMilestones = () => {
      const y = window.scrollY;
      for (const m of scrollMilestones) {
        const el = $(m.id);
        m.top = el ? Math.round(el.getBoundingClientRect().top + y) : -1;
      }
    };

    const syncScrollSpy = (y) => {
      const docEl = document.documentElement;
      if (docEl && window.innerHeight + y >= docEl.scrollHeight - 40) {
        if (activeNavSection !== 'fraksi') updateActiveNav('fraksi');
        return;
      }
      const anchorY = y + Math.min(240, Math.round(window.innerHeight * 0.32));
      let nextNav = 'beranda';
      for (const m of scrollMilestones) {
        if (m.top >= 0 && m.top <= anchorY) {
          nextNav = m.nav;
        }
      }
      if (nextNav !== activeNavSection) {
        updateActiveNav(nextNav);
      }
    };

    const applyScrollUI = () => {
      scrollRaf = 0;
      const y = window.scrollY;
      const btt = $('back-to-top-btn');
      if (btt) {
        const show = y >= 650;
        btt.hidden = !show;
        btt.classList.toggle('hidden', !show);
        btt.classList.toggle('flex', show);
        btt.classList.toggle('opacity-0', !show);
        btt.classList.toggle('pointer-events-none', !show);
        btt.classList.toggle('translate-y-3', !show);
      }
      if (isProgrammaticScrolling) {
        lastScrollY = y;
        return;
      }
      const navPill = $('navbar-pill');
      if (navPill) {
        if (y <= 32) {
          navPill.classList.remove('navbar-compact');
        } else if (y > 80 && y > lastScrollY + 6) {
          navPill.classList.add('navbar-compact');
        } else if (y < lastScrollY - 6) {
          navPill.classList.remove('navbar-compact');
        }
      }
      lastScrollY = y;
      syncScrollSpy(y);
    };

    const lockScrollDuringSmoothNav = () => {
      isProgrammaticScrolling = true;
      if (scrollUnlockTimer) clearTimeout(scrollUnlockTimer);
      scrollUnlockTimer = setTimeout(() => {
        isProgrammaticScrolling = false;
        measureMilestones();
      }, 780);
    };

    const smoothScrollToHash = (hash, navKey) => {
      const id = String(hash || '').replace(/^#/, '');
      if (!id) return false;
      const target = $(id);
      if (!target) return false;
      const headerOffset = window.innerWidth >= 1024 ? 104 : 88;
      const targetTop = Math.max(0, Math.round(target.getBoundingClientRect().top + window.scrollY - headerOffset));
      if (navKey) updateActiveNav(navKey);
      lockScrollDuringSmoothNav();
      $('navbar-pill')?.classList.remove('navbar-compact');
      window.scrollTo({ top: targetTop, behavior: 'smooth' });
      try {
        if (window.location.hash !== `#${id}`) {
          history.replaceState(null, '', `#${id}`);
        }
      } catch {}
      return true;
    };

    const onScroll = () => {
      if (!scrollRaf) scrollRaf = requestAnimationFrame(applyScrollUI);
    };
    measureMilestones();
    updateActiveNav('beranda');
    applyScrollUI();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scrollend', () => {
      if (isProgrammaticScrolling) {
        isProgrammaticScrolling = false;
        if (scrollUnlockTimer) clearTimeout(scrollUnlockTimer);
        measureMilestones();
      }
    }, { passive: true });
    window.addEventListener('load', measureMilestones, { passive: true });
    $('back-to-top-btn')?.addEventListener('click', () => {
      lockScrollDuringSmoothNav();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    let resizeRaf = 0;
    window.addEventListener('resize', () => {
      if (!resizeRaf) {
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = 0;
          measureMilestones();
          updateActiveNav(activeNavSection);
        });
      }
    }, { passive: true });

    document.querySelectorAll('#desktop-nav .nav-link[href^="#"], #mobile-bottom-nav a[href^="#"], #mobile-menu a[href^="#"]').forEach((a) => {
      a.addEventListener('click', (e) => {
        const href = a.getAttribute('href') || '';
        const sec = a.getAttribute('data-nav-section') || a.getAttribute('data-mobile-tab') || '';
        if (href.startsWith('#') && href.length > 1) {
          if (smoothScrollToHash(href, sec)) {
            e.preventDefault();
          }
        }
      });
    });

    const drawer = $('mobile-menu');
    const openDrawer = () => {
      if (!drawer) return;
      drawer.classList.remove('hidden');
      drawer.classList.add('flex');
      drawer.setAttribute('aria-hidden', 'false');
      requestAnimationFrame(() => {
        drawer.classList.remove('translate-x-full');
        drawer.classList.add('translate-x-0');
        syncBodyModalLock();
      });
    };
    const closeDrawer = () => {
      if (!drawer) return;
      drawer.classList.add('translate-x-full');
      drawer.classList.remove('translate-x-0');
      drawer.setAttribute('aria-hidden', 'true');
      syncBodyModalLock();
      setTimeout(() => {
        if (drawer.classList.contains('translate-x-full')) {
          drawer.classList.add('hidden');
          drawer.classList.remove('flex');
        }
      }, 300);
    };

    $('navbar-mobile-menu-btn')?.addEventListener('click', openDrawer);
    $('mobile-dock-menu-btn')?.addEventListener('click', openDrawer);
    $('mobile-menu-close')?.addEventListener('click', closeDrawer);
    drawer?.querySelectorAll('a').forEach((a) => a.addEventListener('click', closeDrawer));

    $('copy-ip-btn')?.addEventListener('click', () => copyText($('copy-ip-btn')?.getAttribute('data-ip') || '82.25.36.26:7035', 'IP Server berhasil disalin!'));
    $('mobile-copy-ip-btn')?.addEventListener('click', () => copyText($('mobile-copy-ip-btn')?.getAttribute('data-ip') || '82.25.36.26:7035', 'IP Server berhasil disalin!'));
  }

  function getGlobalSettings() {
    const g = siteData.globalSettings && typeof siteData.globalSettings === 'object' ? siteData.globalSettings : {};
    const srv = siteData.server && typeof siteData.server === 'object' ? siteData.server : {};
    const rawIp = String(g.serverIp || (srv.ip ? `${srv.ip}:${srv.port || 7035}` : '82.25.36.26:7035')).trim();
    const ipParts = rawIp.split(':');
    const ip = ipParts[0] || srv.ip || '82.25.36.26';
    const port = Number(ipParts[1]) || Number(srv.port) || 7035;
    const serverIp = `${ip}:${port}`;
    const discordInviteUrl = safeLinkUrl(g.discordInviteUrl || srv.discordUrl, DEFAULT_DISCORD_INVITE_URL);
    const serverMode = String(g.serverMode || srv.mode || 'N:RP V0.1.6').trim();
    const heroVideoActive = g.heroVideoActive !== undefined ? Boolean(g.heroVideoActive) : srv.heroVideoActive !== false;
    const heroVideoUrl = String(g.heroVideoUrl ?? srv.heroVideoUrl ?? '/assets/bg-hero.mp4').trim();
    const downloadLinks = {
      ...(siteData.downloads || {}),
      ...(g.downloadLinks && typeof g.downloadLinks === 'object' ? g.downloadLinks : {}),
    };
    const welcomeBanner = {
      ...(siteData.announcement || {}),
      ...(g.welcomeBanner && typeof g.welcomeBanner === 'object' ? g.welcomeBanner : {}),
    };
    return {
      serverName: String(g.serverName || srv.name || 'LogHorizon City').trim(),
      discordInviteUrl,
      serverIp,
      ip,
      port,
      serverMode,
      heroVideoActive,
      heroVideoUrl,
      downloadLinks,
      welcomeBanner,
    };
  }

  function getGlobalDiscordUrl() {
    return getGlobalSettings().discordInviteUrl || DEFAULT_DISCORD_INVITE_URL;
  }

  function initHeroVideo() {
    const v = $('hero-bg-video');
    const btn = $('hero-mute-btn');
    const tooltip = $('hero-audio-tooltip');
    if (!v) return;
    const gs = getGlobalSettings();
    const nextSrc = safeMediaUrl(gs.heroVideoUrl, '/assets/bg-hero.mp4');
    if (!gs.heroVideoActive) {
      v.pause();
      v.classList.add('hidden');
      if (btn) btn.classList.add('hidden');
      return;
    }
    v.classList.remove('hidden');
    if (btn) btn.classList.remove('hidden');
    if (nextSrc && v.getAttribute('src') !== nextSrc) {
      v.setAttribute('src', nextSrc);
      v.load();
    }
    const syncAudioBtnState = () => {
      if (!btn) return;
      const isMuted = Boolean(v.muted);
      btn.dataset.muted = isMuted ? 'true' : 'false';
      btn.setAttribute('aria-pressed', isMuted ? 'false' : 'true');
      const label = isMuted ? 'Aktifkan Suara' : 'Matikan Suara';
      btn.setAttribute('title', label);
      btn.setAttribute('aria-label', `${label} video hero`);
      if (tooltip) tooltip.textContent = label;
    };
    v.muted = true;
    v.defaultMuted = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    syncAudioBtnState();
    v.play().catch(() => {
      const resume = () => { v.muted = true; syncAudioBtnState(); v.play().catch(() => {}); };
      document.addEventListener('touchstart', resume, { once: true, passive: true });
      document.addEventListener('click', resume, { once: true });
    });
    if (btn && !btn.dataset.bound) {
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        v.muted = !v.muted;
        if (!v.muted && v.paused) {
          v.play().catch(() => {});
        }
        syncAudioBtnState();
      });
    }
  }

  let smoothedPingMs = null;

  function normalizeClientPing(rawPing) {
    const num = Number(rawPing);
    if (!Number.isFinite(num) || num <= 0 || num > 350) {
      return smoothedPingMs ?? 64;
    }
    smoothedPingMs = smoothedPingMs === null
      ? Math.round(num)
      : Math.round(smoothedPingMs * 0.4 + num * 0.6);
    return smoothedPingMs;
  }

  async function checkServerStatus() {
    const lbl = $('status-label'), ply = $('status-players'), png = $('status-ping'), gm = $('status-gamemode'), dot = $('status-dot'), ring = $('status-ping-ring');
    const gs = getGlobalSettings();
    const ipPort = gs.serverIp;
    const defaultMode = gs.serverMode || 'N:RP V0.1.6';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      const res = await fetch(`/api/server-status?t=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      const data = await res.json();
      if (data?.online === false) {
        if (gm) gm.textContent = `${data.gamemode || defaultMode} • ${data.language || 'Indonesia'}`;
        if (lbl) { lbl.textContent = `Offline • ${ipPort}`; lbl.className = 'font-mono font-semibold text-rose-400 tracking-wide'; }
        if (ply) ply.textContent = `0 / ${data.maxPlayers ?? 100} Pemain`;
        if (png) png.textContent = 'Offline';
        if (dot) dot.className = 'relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500';
        if (ring) ring.className = 'hidden';
        return;
      }
      if (data?.online) {
        const modeTxt = `${data.gamemode || defaultMode} • ${data.language || 'Indonesia'}`;
        const pCount = data.players ?? 0;
        const pMax = data.maxPlayers ?? 100;
        if (gm) gm.textContent = modeTxt;
        if (lbl) { lbl.textContent = ipPort; lbl.className = 'font-mono font-semibold text-emerald-400 tracking-wide'; }
        if (ply) ply.textContent = `${pCount} / ${pMax} Pemain`;
        const cleanPing = normalizeClientPing(data.ping);
        if (png) png.textContent = `${cleanPing} ms`;
        if (!data.standby) {
          try { localStorage.setItem('lh_last_server_status', JSON.stringify({ ...data, ping: cleanPing, ip: ipPort, savedAt: Date.now() })); } catch {}
        }
        if (dot) dot.className = 'relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500';
        if (ring) ring.className = 'animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75';
        return;
      }
    } catch { clearTimeout(timer); }

    try {
      const cachedRaw = localStorage.getItem('lh_last_server_status');
      if (cachedRaw) {
        const c = JSON.parse(cachedRaw);
        if (String(c.ip || '') === ipPort && Date.now() - (c.savedAt || 0) < 2 * 60 * 1000) {
          if (lbl) { lbl.textContent = ipPort; lbl.className = 'font-mono font-semibold text-emerald-400 tracking-wide'; }
          if (ply) ply.textContent = `${c.players ?? 0} / ${c.maxPlayers ?? 100} Pemain`;
          if (png) png.textContent = `${c.ping ?? 64} ms`;
          if (gm) gm.textContent = `${c.gamemode || defaultMode} • ${c.language || 'Indonesia'}`;
          if (dot) dot.className = 'relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500';
          if (ring) ring.className = 'animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75';
          return;
        }
      }
    } catch {}

    if (lbl) { lbl.textContent = ipPort; lbl.className = 'font-mono font-semibold text-emerald-400 tracking-wide'; }
    if (ply) ply.textContent = `0 / 100 Pemain`;
    if (png) png.textContent = '64 ms';
    if (gm) gm.textContent = `${defaultMode} • Indonesia`;
    if (dot) dot.className = 'relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500';
    if (ring) ring.className = 'animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75';
  }

  // =========================================================================
  // 3. RENDER ALL SECTIONS
  // =========================================================================
  function updateFlashSaleBannerAndTimer() {
    const banner = $('flash-sale-banner');
    const countdownEl = $('flash-sale-countdown');
    const subEl = $('flash-sale-banner-sub');
    const nowMs = Date.now();
    const activeFlashVehicles = (siteData.vehicles || [])
      .map((v) => ({ v, pricing: resolveVehPricing(v, nowMs) }))
      .filter(({ pricing }) => pricing.isFlashSaleActive);

    if (flashSaleTimerId) {
      clearInterval(flashSaleTimerId);
      flashSaleTimerId = null;
    }

    if (activeFlashVehicles.length === 0) {
      if (banner) {
        banner.hidden = true;
        banner.classList.add('hidden');
        banner.setAttribute('aria-hidden', 'true');
      }
      return;
    }

    if (banner) {
      banner.hidden = false;
      banner.classList.remove('hidden');
      banner.setAttribute('aria-hidden', 'false');
    }
    if (subEl) {
      const maxPct = activeFlashVehicles.reduce((m, x) => Math.max(m, x.pricing.discountPercent || 0), 0);
      subEl.textContent = `${activeFlashVehicles.length} unit promo aktif${maxPct > 0 ? ` (hemat hingga ${maxPct}%)` : ''} • otomatis kembali normal saat waktu habis.`;
    }

    const tick = () => {
      const tickNow = Date.now();
      let anyJustExpired = false;
      let anyTimed = false;
      let nearestRemainingMs = 0;

      for (const { v } of activeFlashVehicles) {
        const endMs = v.flash_sale_end_at ? Date.parse(v.flash_sale_end_at) : NaN;
        if (Number.isFinite(endMs)) {
          anyTimed = true;
          const rem = endMs - tickNow;
          if (rem <= 0) {
            anyJustExpired = true;
          } else if (nearestRemainingMs === 0 || rem < nearestRemainingMs) {
            nearestRemainingMs = rem;
          }
        }
      }

      if (anyJustExpired || (anyTimed && nearestRemainingMs <= 0)) {
        if (banner) {
          banner.hidden = true;
          banner.classList.add('hidden');
          banner.setAttribute('aria-hidden', 'true');
        }
        renderVehicles();
        return;
      }

      if (countdownEl) {
        countdownEl.textContent = nearestRemainingMs > 0 ? formatFlashCountdown(nearestRemainingMs) : 'AKTIF';
      }

      document.querySelectorAll('[data-flash-countdown]').forEach((el) => {
        const endAt = el.getAttribute('data-flash-countdown');
        const endMs = endAt ? Date.parse(endAt) : NaN;
        if (Number.isFinite(endMs)) {
          const rem = endMs - tickNow;
          if (rem <= 0) {
            renderVehicles();
          } else {
            el.textContent = formatFlashCountdown(rem);
          }
        }
      });
    };

    tick();
    flashSaleTimerId = setInterval(() => {
      if (!document.hidden) tick();
    }, 1000);
  }

  function refreshOrderModalPriceDisplay() {
    const el = $('modal-vehicle-price');
    if (!el || !selectedVehicle) return;
    const basePricing = resolveVehPricing(selectedVehicle);
    const hasVoucher = Boolean(selectedVoucher && selectedVoucher.valid);
    const voucherCut = hasVoucher ? Number(selectedVoucher.discountAmount) || 0 : 0;
    const finalTotal = Math.max(0, hasVoucher ? Number(selectedVoucher.finalPrice ?? Math.max(0, basePricing.effectivePrice - voucherCut)) : basePricing.effectivePrice);
    const totalSaved = Math.max(0, basePricing.originalPrice - finalTotal);

    if (!basePricing.isDiscountActive && !hasVoucher) {
      el.textContent = formatRp(finalTotal);
      return;
    }

    const badges = [];
    if (basePricing.isDiscountActive) {
      const promoBadgeText = basePricing.promoBadge
        ? basePricing.promoBadge
        : basePricing.discountType === 'fixed'
          ? `⚡ HEMAT ${formatRp(basePricing.savedAmount)}`
          : `${basePricing.isFlashSaleActive ? '⚡ FLASH SALE' : 'DISKON'} -${basePricing.discountPercent}%`;
      badges.push(`<span class="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-[10px] font-extrabold text-violet-300">${escapeHtml(promoBadgeText)}</span>`);
    }
    if (hasVoucher) {
      const bonusTxt = selectedVoucher.voucher?.bonus_item ? ` + ${selectedVoucher.voucher.bonus_item}` : '';
      const discPart = voucherCut > 0 ? ` (-${formatRp(voucherCut)})` : '';
      badges.push(`<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-extrabold text-emerald-200">KODE ${escapeHtml(selectedVoucher.code)}${escapeHtml(discPart)}${escapeHtml(bonusTxt)}</span>`);
    }
    el.innerHTML = `${totalSaved > 0 ? `<div class="flex flex-wrap items-center gap-1.5"><span class="text-sm line-through text-zinc-500 font-semibold tabular-nums">${formatRp(basePricing.originalPrice)}</span>${badges.join('')}</div>` : `<div class="flex flex-wrap items-center gap-1.5 mb-1">${badges.join('')}</div>`}<div class="text-xl font-bold text-violet-400 tabular-nums">${formatRp(finalTotal)}</div>${totalSaved > 0 ? `<div class="text-[11px] font-semibold text-emerald-300 tabular-nums">Total Hemat: ${formatRp(totalSaved)}</div>` : ''}`;
  }

  function renderPropertyInfoBanner() {
    const wrap = $('property-auction-info-banner');
    if (!wrap) return;
    const info = { ...EMBEDDED_DATA.propertyInfo, ...(siteData.propertyInfo || {}) };
    const isActive = info.active !== false;
    wrap.classList.toggle('hidden', !isActive);
    if (!isActive) return;
    if ($('prop-info-ic-badge')) $('prop-info-ic-badge').textContent = info.icHouseBadge || 'Tersedia In-Game • Uang IC';
    if ($('prop-info-ic-title')) $('prop-info-ic-title').textContent = info.icHouseTitle || 'Rumah Small & Medium (Beli Pakai Uang IC)';
    if ($('prop-info-ic-desc')) $('prop-info-ic-desc').textContent = info.icHouseDescription || '';
    if ($('prop-info-auction-badge')) $('prop-info-auction-badge').textContent = info.auctionBadge || 'Jadwal Resmi • 1 Bulan Sekali';
    if ($('prop-info-auction-title')) $('prop-info-auction-title').textContent = info.auctionTitle || 'Lelang Resmi Kota (Sebulan Sekali)';
    if ($('prop-info-auction-desc')) $('prop-info-auction-desc').textContent = info.auctionDescription || '';
  }

  function syncPublicVehicleCategoryTabs() {
    const tabsEl = $('vehicle-category-tabs');
    if (!tabsEl) return;
    const defaultOrder = ['Rumah / Properti', 'Super Car', 'SUV & Offroad', 'Kendaraan Darat', 'Air Vehicle', 'Boats'];
    const cats = [];
    const seen = new Set();
    const push = (c) => {
      const clean = String(c || '').trim();
      if (!clean) return;
      const k = clean.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      cats.push(clean);
    };
    const activeInVehicles = new Set((siteData.vehicles || []).map((v) => String(v?.category || '').trim()).filter(Boolean));
    defaultOrder.forEach((c) => { if (activeInVehicles.size === 0 || activeInVehicles.has(c)) push(c); });
    if (Array.isArray(siteData.vehicleCategories)) siteData.vehicleCategories.forEach((c) => { if (activeInVehicles.has(c)) push(c); });
    activeInVehicles.forEach(push);

    const keySig = ['Semua', ...cats].join('|');
    if (tabsEl.dataset.catsSig !== keySig) {
      tabsEl.dataset.catsSig = keySig;
      if (activeCategory !== 'Semua' && !cats.includes(activeCategory)) activeCategory = 'Semua';
      tabsEl.innerHTML = ['Semua', ...cats]
        .map((cat) => {
          const isAct = activeCategory === cat;
          return `<button type="button" class="filter-btn${isAct ? ' active' : ''} shrink-0 min-h-[44px] px-4 py-2 rounded-xl pro-card text-xs sm:text-sm font-semibold ${isAct ? '' : 'text-zinc-300 hover:text-white'} cursor-pointer" data-filter="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`;
        })
        .join('');
      tabsEl.querySelectorAll('.filter-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCategory = btn.getAttribute('data-filter') || 'Semua';
          showAllVehicles = false;
          tabsEl.querySelectorAll('.filter-btn').forEach((b) => {
            const act = b === btn;
            b.classList.toggle('active', act);
            b.classList.toggle('text-zinc-300', !act);
          });
          renderVehicles();
        });
      });
    }
  }

  function renderVehicles() {
    renderPropertyInfoBanner();
    syncPublicVehicleCategoryTabs();
    const grid = $('donation-grid'), empty = $('catalog-empty'), toggleWrap = $('catalog-toggle-wrap'), toggleBtn = $('catalog-toggle-btn');
    if (!grid) return;
    const nowMs = Date.now();
    const q = searchQuery.trim().toLowerCase();
    const list = (siteData.vehicles || []).filter((v) => (activeCategory === 'Semua' || v.category === activeCategory) && (!q || String(v.name).toLowerCase().includes(q)));
    if (list.length === 0) {
      if (!isInitialDataLoaded) return;
      grid.innerHTML = '';
      if (empty) {
        empty.innerHTML = '<p class="text-zinc-300 font-semibold">Kendaraan tidak ditemukan.</p>';
        empty.classList.remove('hidden');
      }
      toggleWrap?.classList.add('hidden');
      updateFlashSaleBannerAndTimer();
      return;
    }
    if (empty) {
      empty.innerHTML = '';
      empty.classList.add('hidden');
    }
    const canCollapse = activeCategory === 'Semua' && !q && list.length > 9;
    const visibleList = canCollapse && !showAllVehicles ? list.slice(0, 9) : list;
    if (toggleWrap && toggleBtn) {
      toggleWrap.classList.toggle('hidden', !canCollapse);
      toggleBtn.textContent = showAllVehicles ? 'Ringkas Katalog' : `Lihat Semua Kendaraan (${list.length})`;
    }
    grid.innerHTML = visibleList.map((v) => {
      const sold = Number(v.sold) || 0, unlimited = isUnlimitedSlot(v), max = Number(getVehicleMaxSlots(v));
      const out = !unlimited && sold >= max;
      const pct = !unlimited ? Math.min(100, Math.round((sold / max) * 100)) : 0;
      const isPopular = POPULAR_VEHICLE_IDS.has(String(v.id || ''));
      const pricing = resolveVehPricing(v, nowMs);
      const badge = unlimited ? '<span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">UNLIMITED SLOT</span>'
        : `<span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-bold uppercase text-indigo-300">${sold}/${max} SLOT</span>`;
      const bar = !unlimited ? `<div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mt-2"><div class="h-full ${out ? 'bg-rose-500' : 'bg-indigo-500'}" style="width:${pct}%"></div></div>` : '';
      const description = v.description || v.specs || SPECS[String(v.name || '').toLowerCase()] || '';
      const cardHighlight = pricing.isFlashSaleActive
        ? 'flash-sale-card bg-gradient-to-b from-violet-500/[0.08] via-[#131217] to-[#111114]'
        : isPopular
          ? 'border-indigo-500/40 bg-gradient-to-b from-indigo-500/[0.06] to-[#111114]'
          : '';
      const popularBadge = isPopular && !pricing.isFlashSaleActive
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-indigo-500/20 text-indigo-200 border border-indigo-400/40 shrink-0">Populer</span>'
        : '';
      const isProperty = v.category === 'Rumah / Properti';
      const promoBadgeLabel = !pricing.isDiscountActive
        ? ''
        : pricing.promoBadge
          ? pricing.promoBadge
          : pricing.discountType === 'fixed'
            ? `⚡ HEMAT ${formatRp(pricing.savedAmount)}`
            : pricing.isFlashSaleActive
              ? `⚡ FLASH SALE -${pricing.discountPercent}%`
              : `DISKON ${pricing.discountPercent}%`;
      const promoCornerBadge = pricing.isDiscountActive
        ? `<span class="absolute bottom-2.5 left-3 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${pricing.isFlashSaleActive ? 'bg-violet-500' : 'bg-violet-400'} text-black shadow-lg">${escapeHtml(promoBadgeLabel)}</span>`
        : '';
      const priceBlockHtml = pricing.isDiscountActive
        ? `<div class="mt-2.5 space-y-1">
             <div class="flex flex-wrap items-center gap-2">
               <span class="text-sm font-semibold line-through text-zinc-500 tabular-nums">${formatRp(pricing.originalPrice)}</span>
               <span class="px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-400/35 text-[10px] font-extrabold text-violet-300">${escapeHtml(promoBadgeLabel)}</span>
             </div>
             <div class="text-xl sm:text-2xl font-bold text-violet-400 tabular-nums">${formatRp(pricing.effectivePrice)}</div>
             ${pricing.isFlashSaleActive && pricing.flashSaleEndAt ? `<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/50 border border-violet-400/30 text-[10px] font-mono text-zinc-200"><span>⏳</span><span data-flash-countdown="${escapeHtml(pricing.flashSaleEndAt)}">${formatFlashCountdown(pricing.remainingMs)}</span></div>` : ''}
           </div>`
        : `<div class="text-2xl font-extrabold text-indigo-300 mt-2">${formatRp(pricing.effectivePrice)}</div>`;

      return `
      <div class="pro-card h-full rounded-2xl overflow-hidden flex flex-col justify-between group ${cardHighlight} ${out ? 'opacity-75' : ''}">
        <div>
          <div class="relative aspect-video w-full overflow-hidden bg-[#0d0d10]">
            <img src="${escapeHtml(safeMediaUrl(v.image))}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" alt="${escapeHtml(v.name)}" loading="lazy" decoding="async" class="w-full h-full ${isProperty ? 'object-cover' : 'object-contain p-4'} transition-transform duration-300 group-hover:scale-105" />
            <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-black/70 text-indigo-300 border border-white/10">${escapeHtml(v.category)}</span>
            <span class="absolute top-3 right-3 px-2.5 py-1 rounded-full text-[10px] font-bold font-mono bg-black/70 text-zinc-200 border border-white/10">${isProperty ? 'HIGH CLASS' : `ID: ${escapeHtml(v.modelId)}`}</span>
            ${promoCornerBadge}
          </div>
          <div class="p-5">
            <div class="flex items-center justify-between gap-2">
              <h3 class="font-display text-xl font-bold text-white truncate">${escapeHtml(v.name)}</h3>
              ${popularBadge}
            </div>
            <p class="mt-1.5 min-h-12 text-xs leading-relaxed text-zinc-400">${escapeHtml(description)}</p>
            ${priceBlockHtml}
            <div class="mt-4 pt-3 border-t border-white/10">${badge}${bar}</div>
          </div>
        </div>
        <div class="px-5 pb-5">
          <button type="button" ${out ? 'disabled' : ''} data-vid="${escapeHtml(v.id)}" class="order-veh-btn min-h-[46px] w-full py-2.5 rounded-xl font-bold text-sm transition-colors ${out ? 'bg-white/5 text-zinc-500 border border-white/10 cursor-not-allowed' : pricing.isFlashSaleActive ? 'lh-btn-primary font-extrabold cursor-pointer' : 'bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer'}">${out ? 'Slot Penuh' : pricing.isFlashSaleActive ? '⚡ Ambil Flash Sale via Discord' : 'Order via Discord'}</button>
        </div>
      </div>`;
    }).join('');
    updateFlashSaleBannerAndTimer();
    grid.querySelectorAll('.order-veh-btn').forEach((b) => b.addEventListener('click', async () => {
      const v = (siteData.vehicles || []).find((x) => x.id === b.getAttribute('data-vid'));
      if (v) await openOrderForItem(v);
    }));
  }

  async function openOrderForItem(v) {
    if (!userSession?.discordUser?.id) {
      showToast('Silakan Login Discord terlebih dahulu untuk membeli donasi.');
      setTimeout(() => { window.location.href = '/api/auth/discord'; }, 700);
      return;
    }
    if (!v || !$('order-modal')) return;
    if (!userProfile) {
      await loadUserProfile(false);
    }
    selectedVehicle = v;
    selectedVoucher = null;
    if ($('order-voucher-code')) $('order-voucher-code').value = '';
    if ($('order-voucher-status')) { $('order-voucher-status').textContent = ''; $('order-voucher-status').classList.add('hidden'); }
    if ($('clear-voucher-btn')) $('clear-voucher-btn').classList.add('hidden');
    if ($('order-error')) $('order-error').classList.add('hidden');
    const isPropItem = v.category === 'Rumah / Properti' || v.id === 'custom-property';
    if ($('modal-vehicle-name')) $('modal-vehicle-name').textContent = v.name;
    if ($('modal-vehicle-model')) $('modal-vehicle-model').textContent = isPropItem ? 'Kategori Properti' : `ID: ${v.modelId}`;
    if ($('modal-vehicle-image')) {
      $('modal-vehicle-image').src = safeMediaUrl(v.image);
      $('modal-vehicle-image').className = isPropItem ? 'w-full h-full object-cover' : 'w-full h-full object-contain p-4';
    }
    if ($('modal-vehicle-category')) $('modal-vehicle-category').textContent = v.category;
    if ($('modal-vehicle-description')) $('modal-vehicle-description').textContent = v.description || v.specs || '';
    refreshOrderModalPriceDisplay();
    if ($('modal-vehicle-slot')) {
      const sold = Number(v.sold) || 0;
      const max = Number(getVehicleMaxSlots(v));
      $('modal-vehicle-slot').textContent = isUnlimitedSlot(v) ? 'UNLIMITED SLOT' : `${sold}/${max} SLOT`;
    }
    const u = userSession?.discordUser;
    const af = $('modal-discord-autofill');
    if (af) { af.classList.toggle('hidden', !u); if (u) af.textContent = `Terhubung sebagai Discord: @${u.username}`; }
    if ($('ucp-name')) $('ucp-name').value = userProfile?.ucp_name || '';
    if ($('character-name')) $('character-name').value = userProfile?.ic_name || '';
    showModalEl($('order-modal'));
  }

  function classifyFactionGroup(f) {
    const hay = `${f?.id || ''} ${f?.category || ''} ${f?.name || ''}`.toLowerCase();
    if (/kepolisian|paramedis|pemerintah|hukum|medis|pemerintahan/.test(hay)) return 'Instansi';
    if (/bennys|driftking|jaya-abadi|bengkel|otomotif|tuning|servis/.test(hay)) return 'Bengkel';
    if (/pring-sewu|pinky-tiger|sri-mersing|kuliner|hiburan|resto|club/.test(hay)) return 'Kuliner';
    return 'Layanan';
  }

  const DEFAULT_FACTION_SKINS = {
    'kepolisian-daerah': 'https://assets.open.mp/assets/images/skins/280.png',
    'paramedis-kota': 'https://assets.open.mp/assets/images/skins/274.png',
    'pring-sewu-beach-club': 'https://assets.open.mp/assets/images/skins/167.png',
    'pemerintah-daerah': 'https://assets.open.mp/assets/images/skins/147.png',
    'bennys-automotive': 'https://assets.open.mp/assets/images/skins/50.png',
    uber: 'https://assets.open.mp/assets/images/skins/255.png',
    'pinky-tiger-club': 'https://assets.open.mp/assets/images/skins/172.png',
    'pewarta-berita-kota': 'https://assets.open.mp/assets/images/skins/187.png',
    'driftking-workshop': 'https://assets.open.mp/assets/images/skins/268.png',
    'jaya-abadi': 'https://assets.open.mp/assets/images/skins/309.png',
    'sri-mersing-resto': 'https://assets.open.mp/assets/images/skins/168.png',
  };

  function resolveFactionSkinUrl(f) {
    const direct = f?.skinImage ? safeMediaUrl(f.skinImage, '') : '';
    if (direct) return direct;
    const key = String(f?.id || '').toLowerCase().trim();
    return DEFAULT_FACTION_SKINS[key] || '/assets/Logo%20LHC.png';
  }

  function renderFactions() {
    const grid = $('factions-grid');
    if (!grid) return;
    const dUrl = getGlobalDiscordUrl();
    const allFactions = Array.isArray(siteData.factions) ? siteData.factions : [];
    const list = activeFactionFilter === 'Semua'
      ? allFactions
      : allFactions.filter((f) => classifyFactionGroup(f) === activeFactionFilter);
    if (allFactions.length === 0 && !isInitialDataLoaded) return;

    grid.innerHTML = list.map((f) => {
      const open = f.isOpen !== undefined ? Boolean(f.isOpen) : String(f.status || 'Open Recruitment').toLowerCase().includes('open');
      const rawCustomPhoto = f.imageUrl || f.image_url || '';
      const customPhoto = rawCustomPhoto ? safeMediaUrl(rawCustomPhoto, '') : '';
      const skinUrl = resolveFactionSkinUrl(f);
      const catBadge = f.category ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/25 truncate max-w-[160px]">${f.icon && /[^\x00-\x7F]/.test(String(f.icon)) ? `${escapeHtml(f.icon)} ` : ''}${escapeHtml(f.category)}</span>` : '';
      const statusBadge = `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${open ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' : 'bg-rose-500/20 text-rose-200 border-rose-400/40'}">${escapeHtml(f.status || 'Open Recruitment')}</span>`;
      return `
      <article class="pro-card pro-card-interactive rounded-2xl overflow-hidden flex flex-col justify-between">
        <div>
          ${customPhoto ? `
            <div data-lightbox-src="${escapeHtml(customPhoto)}" data-lightbox-title="${escapeHtml(f.name)}" data-lightbox-caption="${escapeHtml(f.category || 'Instansi & Bisnis Kota')}" class="relative aspect-video w-full bg-[#09090d] overflow-hidden border-b border-white/10 group cursor-zoom-in">
              <img src="${escapeHtml(customPhoto)}" alt="${escapeHtml(f.name)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
              <div class="absolute inset-0 bg-gradient-to-t from-[#111116]/90 via-black/20 to-transparent pointer-events-none"></div>
              <div class="absolute top-2.5 left-2.5">${statusBadge}</div>
              <span class="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/70 border border-white/15 text-[10px] font-semibold text-zinc-200 pointer-events-none">🔍</span>
            </div>` : `
            <div class="relative h-40 w-full bg-gradient-to-b from-zinc-900/90 via-[#111116] to-[#0d0d12] overflow-hidden border-b border-white/10 flex items-end justify-center pt-4">
              <div class="absolute top-2.5 left-2.5 z-10">${statusBadge}</div>
              <img src="${escapeHtml(skinUrl)}" alt="Karakter ${escapeHtml(f.name)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';" class="h-32 w-auto object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.65)] transition-transform duration-300 hover:scale-105" />
            </div>`}
          <div class="p-5 pb-3">
            <div class="mb-2 flex items-center justify-between gap-2">${catBadge}</div>
            <h3 class="font-display text-lg font-bold text-white leading-tight">${escapeHtml(f.name)}</h3>
            <p class="text-xs text-zinc-400 mt-1.5 leading-relaxed">${escapeHtml(f.description)}</p>
          </div>
        </div>
        <div class="px-5 pb-5 pt-2">
          <a href="${escapeHtml(dUrl)}" target="_blank" rel="noopener noreferrer" class="min-h-[44px] w-full inline-flex items-center justify-center rounded-xl font-bold text-xs ${open ? 'bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-indigo-200' : 'bg-white/5 text-zinc-500 pointer-events-none'}">${open ? 'Daftar di Discord' : 'Tutup'}</a>
        </div>
      </article>`;
    }).join('');
  }

  function renderAllSections() {
    const gs = getGlobalSettings();
    const ipPort = gs.serverIp;
    const dUrl = gs.discordInviteUrl;
    if ($('nav-server-name')) $('nav-server-name').textContent = gs.serverName.toUpperCase();
    if ($('status-gamemode')) $('status-gamemode').textContent = `${gs.serverMode} • Indonesia`;
    if ($('copy-ip-btn')) $('copy-ip-btn').setAttribute('data-ip', ipPort);
    if ($('mobile-copy-ip-btn')) $('mobile-copy-ip-btn').setAttribute('data-ip', ipPort);
    if ($('hero-ip-text')) $('hero-ip-text').textContent = ipPort;
    const safeIpPort = /^[a-z0-9.-]+:\d{1,5}$/i.test(ipPort) ? ipPort : '82.25.36.26:7035';
    if ($('direct-connect-btn')) $('direct-connect-btn').setAttribute('href', `samp://${safeIpPort}`);
    if ($('mobile-direct-connect-btn')) $('mobile-direct-connect-btn').setAttribute('href', `samp://${safeIpPort}`);
    document.querySelectorAll('.discord-link').forEach((el) => el.setAttribute('href', dUrl));

    const ann = gs.welcomeBanner;
    if ($('announcement-bar')) {
      const show = ann && ann.active !== false && ann.text;
      $('announcement-bar').classList.toggle('hidden', !show);
      if (show) {
        if ($('announcement-text')) $('announcement-text').textContent = sanitizeLegacyIpText(ann.text);
        if ($('announcement-link')) $('announcement-link').setAttribute('href', safeLinkUrl(ann.link, '#update'));
      }
    }

    const dl = gs.downloadLinks || {};
    const safeIosInstallUrl = window.LHShared?.safeIosInstallUrl || ((u, fb = 'https://resa-mp.com') => (/^itms-services:\/\/\?action=download-manifest&url=/i.test(String(u || '').trim()) ? String(u).trim() : safeLinkUrl(u, fb)));
    if ($('dl-android-apk')) $('dl-android-apk').setAttribute('href', safeLinkUrl(dl.androidApkUrl || dl.androidLauncherUrl, 'https://resa-mp.com'));
    const isMediaFireUrl = (u) => /mediafire\.com\/file\//i.test(String(u || '').trim()) || (/mediafire\.com\/.+/i.test(String(u || '').trim()) && !isPlaceholderDownloadUrl(u));
    const androidPlayLabel = isMediaFireUrl(dl.androidPlayStoreUrl) ? 'Download Android via MediaFire' : 'Google Play Store';
    applyDownloadLink(
      $('dl-android-playstore'),
      dl.androidPlayStoreUrl,
      dUrl,
      androidPlayLabel,
      'Google Play (Segera Hadir • Via Discord)',
      'Segera hadir — cek panduan resmi di Discord'
    );
    if ($('dl-android-official')) $('dl-android-official').setAttribute('href', safeLinkUrl(dl.androidOfficialUrl, 'https://resa-mp.com'));
    if ($('dl-ios-ota')) $('dl-ios-ota').setAttribute('href', safeIosInstallUrl(dl.iosOtaManifestUrl, 'itms-services://?action=download-manifest&url=https%3A%2F%2Fresa-mp.com%2Fapi%2Fios%2Fmanifest'));
    if ($('dl-ios-ipa')) $('dl-ios-ipa').setAttribute('href', safeLinkUrl(dl.iosIpaUrl, 'https://resa-mp.com'));
    if ($('dl-ios-official')) $('dl-ios-official').setAttribute('href', safeLinkUrl(dl.iosOfficialUrl, 'https://resa-mp.com'));
    const pcUrl = dl.pcClientUrl;
    const pcLabel = isMediaFireUrl(pcUrl) ? 'Download via MediaFire — Paket GTA SA-MP PC' : 'Download Paket Bahan GTA SA-MP PC / Laptop';
    applyDownloadLink(
      $('dl-samp-pc'),
      pcUrl,
      dUrl,
      pcLabel,
      'Panduan & Link PC via Discord (Segera Hadir)',
      'Segera hadir — unduh paket PC melalui channel panduan Discord'
    );

    if ($('quick-start-grid') && ((siteData.joinSteps || []).length > 0 || isInitialDataLoaded)) {
      const stepsToRender = (siteData.joinSteps || []).length > 0 ? siteData.joinSteps : EMBEDDED_DATA.joinSteps;
      $('quick-start-grid').innerHTML = stepsToRender.map((it, i) => {
        const isDiscordStep = it.icon === 'ucp' || /discord\.(?:gg|com\/invite)/i.test(String(it.ctaUrl || ''));
        const stepCtaUrl = isDiscordStep ? dUrl : safeLinkUrl(it.ctaUrl, dUrl);
        return `
        <div class="pro-card rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <span class="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-indigo-600/20 border border-indigo-500/30 text-indigo-300 font-display font-bold text-base mb-3">${escapeHtml(it.step || String(i + 1).padStart(2, '0'))}</span>
            <h3 class="font-bold text-white text-sm sm:text-base mb-1.5">${escapeHtml(it.title)}</h3>
            <p class="text-xs text-zinc-400 leading-relaxed">${escapeHtml(it.description)}</p>
          </div>
          ${it.ctaLabel ? `<a href="${escapeHtml(stepCtaUrl)}" target="_blank" rel="noopener noreferrer" class="${isDiscordStep ? 'discord-link ' : ''}mt-4 min-h-[40px] inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-xs font-bold text-indigo-200">${escapeHtml(it.ctaLabel)} &rarr;</a>` : ''}
        </div>`;
      }).join('');
    }

    renderRules();
    renderCityEvents();
    renderServerUpdates();
    renderHomeNews();
    renderVehicles();
    renderFactions();

    if ($('badside-import-card')) {
      const b = siteData.badsideImport || EMBEDDED_DATA.badsideImport;
      const open = String(b.status || 'Open Import').toLowerCase().includes('open');
      $('badside-import-card').innerHTML = `
        <div class="pro-card rounded-2xl p-6 border-rose-500/30 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div class="space-y-2.5">
            <span class="inline-block px-3 py-1 rounded-full text-[11px] font-bold uppercase border ${open ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-zinc-800 text-zinc-400 border-white/10'}">${escapeHtml(b.status)}</span>
            <h3 class="font-display text-2xl font-bold text-white">${escapeHtml(b.title)}</h3>
            <p class="text-xs sm:text-sm text-zinc-400 max-w-2xl">${escapeHtml(b.description)}</p>
            <div class="flex flex-wrap gap-2 pt-1">${(b.tracks || []).map((t) => `<span class="px-3 py-1 rounded-full text-xs font-bold bg-rose-500/15 border border-rose-500/35 text-rose-200">${escapeHtml(t)}</span>`).join('')}</div>
          </div>
          <a href="${escapeHtml(dUrl)}" target="_blank" rel="noopener noreferrer" class="min-h-[46px] shrink-0 inline-flex items-center justify-center px-6 py-3 rounded-xl font-bold text-sm ${open ? 'bg-rose-600 hover:bg-rose-500 text-white' : 'bg-white/5 text-zinc-500 pointer-events-none'}">${open ? 'Ajukan Import via Discord' : 'Import Ditutup'}</a>
        </div>`;
    }

    if ($('gallery-grid') && ((siteData.gallery || []).length > 0 || isInitialDataLoaded)) {
      const galleryList = Array.isArray(siteData.gallery) && siteData.gallery.length > 0
        ? siteData.gallery
        : (EMBEDDED_DATA.gallery || []);
      $('gallery-grid').innerHTML = galleryList.map((g, idx) => `
        <button type="button" data-gallery-idx="${idx}" class="gallery-card-btn pro-card pro-card-interactive rounded-2xl overflow-hidden group text-left cursor-pointer w-full">
          <div class="aspect-video w-full overflow-hidden bg-[#0d0d10]"><img src="${escapeHtml(safeMediaUrl(g.image || g.imageUrl))}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" alt="${escapeHtml(g.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" /></div>
          <div class="p-4 flex items-center justify-between gap-2"><div><h3 class="font-bold text-white text-sm sm:text-base">${escapeHtml(g.title)}</h3><p class="text-xs text-zinc-400 mt-1">${escapeHtml(g.caption)}</p></div><span class="text-xs text-indigo-400 opacity-75 group-hover:opacity-100 shrink-0">🔍</span></div>
        </button>`).join('');
      $('gallery-grid').querySelectorAll('.gallery-card-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = galleryList[Number(btn.getAttribute('data-gallery-idx'))];
          const modal = $('gallery-lightbox-modal');
          if (!item || !modal) return;
          if ($('gallery-lightbox-img')) $('gallery-lightbox-img').src = safeMediaUrl(item.image || item.imageUrl, FALLBACK_IMG);
          if ($('gallery-lightbox-title')) $('gallery-lightbox-title').textContent = item.title || 'Galeri Kota';
          if ($('gallery-lightbox-caption')) $('gallery-lightbox-caption').textContent = item.caption || '';
          showModalEl(modal);
        });
      });
    }

    if ($('faq-accordion') && ((siteData.faq || []).length > 0 || isInitialDataLoaded)) {
      $('faq-accordion').innerHTML = (siteData.faq || []).map((it) => {
        const answerText = String(it.answer || '').replace(/Order via Discord/gi, 'Beli via Discord');
        return `
        <div class="accordion-item pro-card rounded-2xl">
          <button type="button" aria-expanded="false" class="accordion-trigger w-full flex items-center justify-between gap-3 p-5 text-left font-semibold text-sm sm:text-base text-white cursor-pointer"><span>${escapeHtml(it.question)}</span><svg class="accordion-chevron w-5 h-5 text-indigo-400 transition-transform duration-200 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg></button>
          <div class="accordion-content"><div class="accordion-inner px-5 pb-5 text-xs sm:text-sm text-zinc-400 leading-relaxed">${escapeHtml(answerText)}</div></div>
        </div>`;
      }).join('');
      $('faq-accordion').querySelectorAll('.accordion-trigger').forEach((tr) => tr.addEventListener('click', () => {
        const item = tr.closest('.accordion-item'), wasOpen = item?.classList.contains('open');
        $('faq-accordion').querySelectorAll('.accordion-item').forEach((el) => {
          el.classList.remove('open');
          el.querySelector('.accordion-trigger')?.setAttribute('aria-expanded', 'false');
        });
        if (!wasOpen && item) {
          item.classList.add('open');
          tr.setAttribute('aria-expanded', 'true');
        }
      }));
    }

    if ($('staff-grid') && ((siteData.staff || []).length > 0 || isInitialDataLoaded)) {
      const rawStaff = Array.isArray(siteData.staff) ? siteData.staff : [];
      const normalizeTeamDivision = (rawDiv, rawRole) => {
        const canonical = resolveCanonicalStaffRole(rawRole, rawDiv);
        const div = String(canonical.division || rawDiv || '').trim();
        const lowDiv = div.toLowerCase();
        const lowRole = String(rawRole || canonical.role || '').toLowerCase();
        if (lowDiv === 'founder' || lowDiv === 'founder & owner' || /\b(founder|owner)\b/.test(lowRole)) {
          return 'Founder';
        }
        if (lowDiv === 'developer' || /\b(dev|developer|scripter)\b/.test(lowRole)) {
          return 'Developer';
        }
        if (
          lowDiv === 'admin' ||
          lowDiv === 'pengurus' ||
          lowDiv === 'management' ||
          lowDiv === 'developer & admin' ||
          /\b(admin|pengurus|management)\b/.test(lowRole)
        ) {
          return 'Admin';
        }
        if (lowDiv === 'official streamer' || lowDiv === 'streamer' || /\b(streamer|creator|konten)\b/.test(lowRole)) {
          return 'Official Streamer';
        }
        return 'Staff & Helper';
      };

      const DIV_RANK = { Founder: 0, Developer: 1, Admin: 2, 'Staff & Helper': 3, 'Official Streamer': 4 };
      const HEAD_DIV_RANK = { Developer: 0, Admin: 1, 'Staff & Helper': 2, Founder: 3, 'Official Streamer': 4 };
      const getDivRank = (div) => (Object.prototype.hasOwnProperty.call(DIV_RANK, div) ? DIV_RANK[div] : 99);
      const getHeadRank = (div) => (Object.prototype.hasOwnProperty.call(HEAD_DIV_RANK, div) ? HEAD_DIV_RANK[div] : 99);
      const isHeadRole = (role) => /\b(head|lead|kepala)\b/i.test(String(role || ''));
      const personMap = new Map();

      const ingestPerson = (m, idx) => {
        if (!m || !m.name) return;
        const personKey = m.discordId ? `id:${String(m.discordId).trim()}` : `name:${String(m.name).toLowerCase().trim()}`;
        const canonical = resolveCanonicalStaffRole(m.role, m.division);
        const normDiv = normalizeTeamDivision(m.division, m.role);
        const roleEntries = [{ division: normDiv, role: canonical.role || m.role || normDiv }];
        if (Array.isArray(m.extraRoles)) {
          m.extraRoles.forEach((er) => {
            if (!er || (!er.role && !er.key)) return;
            const c = resolveCanonicalStaffRole(er.role || er.key, er.division);
            const erDiv = normalizeTeamDivision(er.division, er.role || er.key);
            roleEntries.push({ division: erDiv, role: c.role || er.role || erDiv });
          });
        }
        const existing = personMap.get(personKey);
        if (!existing) {
          personMap.set(personKey, { key: personKey, order: idx, base: { ...m }, entries: roleEntries });
        } else {
          if (!existing.base.avatar && m.avatar) existing.base.avatar = m.avatar;
          if (!existing.base.streamUrl && m.streamUrl) existing.base.streamUrl = m.streamUrl;
          existing.entries.push(...roleEntries);
        }
      };

      rawStaff.forEach((m, idx) => ingestPerson(m, idx));
      if (Array.isArray(siteData.divisionHeads)) {
        siteData.divisionHeads.forEach((h, idx) => ingestPerson(h, rawStaff.length + idx));
      }

      const people = [];
      personMap.forEach(({ key, order, base, entries }) => {
        const dedupedEntries = [];
        entries.forEach((e) => {
          const dup = dedupedEntries.some(
            (x) => x.division === e.division && x.role.toLowerCase() === e.role.toLowerCase()
          );
          if (!dup) dedupedEntries.push(e);
        });
        dedupedEntries.sort((a, b) => getDivRank(a.division) - getDivRank(b.division));
        const primary = dedupedEntries[0] || { division: 'Staff & Helper', role: 'Staff & Helper' };
        const uniqueRoles = [];
        dedupedEntries.forEach((e) => {
          if (e.role && !uniqueRoles.some((r) => r.toLowerCase() === e.role.toLowerCase())) {
            uniqueRoles.push(e.role);
          }
        });
        people.push({
          ...base,
          _key: key,
          _order: order,
          entries: dedupedEntries,
          division: primary.division,
          role: uniqueRoles.join(' • '),
          primaryRole: primary.role,
        });
      });

      const matchedDivisions = new Set();
      const pickForDivision = (predicate, rolePicker) => {
        const seen = new Set();
        const out = [];
        people.forEach((p) => {
          if (seen.has(p._key)) return;
          const matched = p.entries.filter((e) => predicate(e, p));
          if (!matched.length) return;
          seen.add(p._key);
          matchedDivisions.add(p._key);
          const picked = rolePicker ? rolePicker(matched, p) : matched[0];
          out.push({
            ...p,
            tierDivision: picked.division,
            tierRole: picked.role,
          });
        });
        return out;
      };

      const sortLeadsFirst = (list) =>
        [...list].sort((a, b) => {
          const aLead = isHeadRole(a.tierRole || a.role) ? 0 : 1;
          const bLead = isHeadRole(b.tierRole || b.role) ? 0 : 1;
          if (aLead !== bLead) return aLead - bLead;
          return a._order - b._order;
        });

      const founders = pickForDivision((e) => e.division === 'Founder');

      const developers = sortLeadsFirst(
        pickForDivision(
          (e) => e.division === 'Developer',
          (matched) => matched.find((e) => isHeadRole(e.role)) || matched[0]
        )
      );

      const admins = sortLeadsFirst(
        pickForDivision(
          (e) => e.division === 'Admin',
          (matched) => matched.find((e) => isHeadRole(e.role)) || matched[0]
        )
      );

      const streamers = pickForDivision((e) => e.division === 'Official Streamer');

      const staffHelper = sortLeadsFirst(
        pickForDivision(
          (e, p) => e.division === 'Staff & Helper' || !matchedDivisions.has(p._key),
          (matched) => matched.find((e) => isHeadRole(e.role)) || matched[0]
        )
      );

      const getStreamPlatformLabel = (url) => {
        const low = String(url || '').toLowerCase();
        if (low.includes('youtube.com') || low.includes('youtu.be')) return 'YouTube';
        if (low.includes('tiktok.com')) return 'TikTok';
        if (low.includes('kick.com')) return 'Kick';
        if (low.includes('twitch.tv')) return 'Twitch';
        return 'Channel Live';
      };

      const resolveAvatarSrc = (m) => {
        const directAv = m?.avatar ? safeMediaUrl(m.avatar, '') : '';
        const fetchedAv = m?.discordId ? safeMediaUrl(discordAvatars[String(m.discordId).trim()], '') : '';
        return directAv || fetchedAv || '/assets/Logo%20LHC.png';
      };

      const getHeadBadgeMeta = (division) => {
        if (division === 'Developer') {
          return {
            avatarMod: 'team-head-avatar--dev',
            pillCls: 'team-head-badge team-head-badge--dev',
            cardMod: 'team-head-card--dev',
            divLabel: 'Divisi Developer',
          };
        }
        if (division === 'Admin') {
          return {
            avatarMod: 'team-head-avatar--admin',
            pillCls: 'team-head-badge team-head-badge--admin',
            cardMod: 'team-head-card--admin',
            divLabel: 'Divisi Admin',
          };
        }
        return {
          avatarMod: 'team-head-avatar--staff',
          pillCls: 'team-head-badge team-head-badge--staff',
          cardMod: 'team-head-card--staff',
          divLabel: division || 'Staff & Helper',
        };
      };

      const sectionsHtml = [];

      // Baris 1: FOUNDER & OWNER (Centered Portrait Cards • Gaya imeroleplay.com/#staff)
      if (founders.length) {
        const founderCols = founders.length === 1 ? 'sm:grid-cols-1 max-w-xs mx-auto' : founders.length === 2 ? 'sm:grid-cols-2 max-w-2xl mx-auto' : 'sm:grid-cols-3 max-w-4xl mx-auto';
        sectionsHtml.push(`
          <div class="team-tier-block">
            <div class="team-tier-label-row">
              <div class="team-tier-label team-tier-label--founder">
                ${crownSvg('w-4 h-4 shrink-0')}
                <span>FOUNDER &amp; OWNER</span>
              </div>
              <span class="team-division-count tabular-nums whitespace-nowrap">${founders.length} Anggota</span>
            </div>
            <div class="grid grid-cols-1 ${founderCols} gap-5 w-full items-stretch">
              ${founders
                .map((m) => {
                  const avSrc = resolveAvatarSrc(m);
                  return `
                <article class="team-founder-card team-stagger-card">
                  <div class="team-founder-avatar">
                    <img
                      src="${escapeHtml(avSrc)}"
                      alt="${escapeHtml(m.name)}"
                      loading="lazy"
                      decoding="async"
                      onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';"
                      class="w-full h-full object-cover"
                    />
                  </div>
                  <div class="min-w-0 w-full text-center">
                    <h4 class="team-founder-name truncate" title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</h4>
                    <div class="team-founder-role truncate">FOUNDER &amp; OWNER</div>
                  </div>
                </article>`;
                })
                .join('')}
            </div>
          </div>`);
      }

      // Baris 2: DIVISI DEVELOPER & DIVISI ADMIN (2-Column Horizontal Cards)
      const renderDivisionBox = ({ title, members, iconSvg, variant }) => {
        if (!members.length) return '';
        const labelMod = variant === 'developer' ? 'team-tier-label--dev' : 'team-tier-label--admin';
        const avatarMod = variant === 'developer' ? 'team-pengurus-avatar--dev' : 'team-pengurus-avatar--admin';
        return `
          <div class="team-division-box">
            <div class="team-roster-header">
              <div class="team-tier-label ${labelMod}">
                ${iconSvg}
                <span>${escapeHtml(title)}</span>
              </div>
              <span class="team-division-count tabular-nums whitespace-nowrap">${members.length} Anggota</span>
            </div>
            <div class="flex flex-col gap-3">
              ${members
                .map((m) => {
                  const roleLabel = String(m.tierRole || m.role || m.division || '').trim();
                  const isLead = isHeadRole(roleLabel);
                  const pillCls = isLead
                    ? (variant === 'developer' ? 'team-role-pill team-role-pill--dev-lead' : 'team-role-pill team-role-pill--admin-lead')
                    : (variant === 'developer' ? 'team-role-pill team-role-pill--dev' : 'team-role-pill team-role-pill--admin');
                  return `
                <article class="team-pengurus-row-card${isLead ? ' team-pengurus-row-card--lead' : ''} team-stagger-card">
                  <div class="team-pengurus-avatar ${avatarMod}">
                    <img
                      src="${escapeHtml(resolveAvatarSrc(m))}"
                      alt="${escapeHtml(m.name)}"
                      loading="lazy"
                      decoding="async"
                      onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';"
                      class="w-full h-full object-cover"
                    />
                  </div>
                  <div class="min-w-0 flex-1">
                    <h4 class="team-pengurus-name truncate" title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</h4>
                    <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span class="${pillCls}" title="${escapeHtml(roleLabel)}">${escapeHtml(roleLabel)}</span>
                    </div>
                  </div>
                </article>`;
                })
                .join('')}
            </div>
          </div>`;
      };

      const devIcon = '<svg class="w-4 h-4 shrink-0 text-sky-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"/></svg>';
      const adminIcon = '<svg class="w-4 h-4 shrink-0 text-violet-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/></svg>';

      const devBoxHtml = renderDivisionBox({ title: 'DIVISI DEVELOPER', members: developers, iconSvg: devIcon, variant: 'developer' });
      const adminBoxHtml = renderDivisionBox({ title: 'DIVISI ADMIN', members: admins, iconSvg: adminIcon, variant: 'admin' });

      if (devBoxHtml || adminBoxHtml) {
        const twoCols = Boolean(devBoxHtml && adminBoxHtml);
        sectionsHtml.push(`
          <div class="grid grid-cols-1 ${twoCols ? 'lg:grid-cols-2' : ''} gap-6 items-start">
            ${devBoxHtml}
            ${adminBoxHtml}
          </div>`);
      }

      // Tier 4 & 5: Panel Lebar Penuh Ber-Border dengan Grid Avatar Bulat (DIVISI STAFF & HELPER + OFFICIAL STREAMER)
      const renderRosterPanel = (title, members, variant) => {
        if (!members.length) return '';
        const iconSvg =
          variant === 'streamer'
            ? '<svg class="w-4 h-4 shrink-0 text-violet-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>'
            : '<svg class="w-4 h-4 shrink-0 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"/></svg>';

        const countLabel = variant === 'streamer' ? `${members.length} Kreator` : `${members.length} Anggota`;
        const avatarMod = variant === 'streamer' ? 'team-roster-avatar--streamer' : 'team-roster-avatar--staff';
        const labelMod = variant === 'streamer' ? 'team-tier-label--streamer' : 'team-tier-label--staff';

        return `
          <div class="team-roster-panel">
            <div class="team-roster-header">
              <div class="team-tier-label ${labelMod}">
                ${iconSvg}
                <span>${escapeHtml(title)}</span>
              </div>
              <span class="team-division-count tabular-nums whitespace-nowrap">${countLabel}</span>
            </div>
            <div class="team-roster-grid">
              ${members
                .map((m) => {
                  const avSrc = resolveAvatarSrc(m);
                  const safeStream = variant === 'streamer' && m?.streamUrl ? safeLinkUrl(m.streamUrl, '') : '';
                  const isStaffLead = variant === 'staff' && isHeadRole(m.tierRole);
                  const innerHtml = `
                    <div class="team-roster-avatar ${avatarMod}">
                      <img
                        src="${escapeHtml(avSrc)}"
                        alt="${escapeHtml(m.name)}"
                        loading="lazy"
                        decoding="async"
                        onerror="this.onerror=null;this.src='/assets/Logo%20LHC.png';"
                        class="w-full h-full object-cover"
                      />
                    </div>
                    <div class="team-roster-name truncate" title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</div>
                    ${
                      safeStream
                        ? `<span class="team-roster-sub">${escapeHtml(getStreamPlatformLabel(safeStream))} ↗</span>`
                        : isStaffLead
                          ? `<span class="team-roster-sub text-emerald-400">Head Staff</span>`
                          : ''
                    }`;
                  return safeStream
                    ? `<a href="${escapeHtml(safeStream)}" target="_blank" rel="noopener noreferrer" class="team-avatar-item team-stagger-card group">${innerHtml}</a>`
                    : `<div class="team-avatar-item team-stagger-card">${innerHtml}</div>`;
                })
                .join('')}
            </div>
          </div>`;
      };

      sectionsHtml.push(renderRosterPanel('DIVISI STAFF & HELPER', staffHelper, 'staff'));
      sectionsHtml.push(renderRosterPanel('OFFICIAL STREAMER', streamers, 'streamer'));

      const staffGridEl = $('staff-grid');
      const rendered = sectionsHtml.filter(Boolean).join('');
      staffGridEl.innerHTML =
        rendered ||
        '<div class="team-roster-panel text-center py-8 text-sm text-zinc-400">Belum ada data Tim Pengelola yang terdaftar di database.</div>';
      window.LHMotion?.observeStagger?.(staffGridEl, '.team-stagger-card');
    }

    safeRun(renderTopSpenders);
  }

  function getSortedServerUpdates() {
    const list = Array.isArray(siteData.serverUpdates) ? siteData.serverUpdates : [];
    return [...list].sort((a, b) => {
      const pinDiff = (b?.is_pinned ? 1 : 0) - (a?.is_pinned ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      const timeDiff = Date.parse(b?.created_at || 0) - Date.parse(a?.created_at || 0);
      if (Number.isFinite(timeDiff) && timeDiff !== 0) return timeDiff;
      return Number(b?.id || 0) - Number(a?.id || 0);
    });
  }

  function getUpdateCategoryMeta(category) {
    switch (category) {
      case 'Website & Portal':
        return { label: 'Website & Portal', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30', dot: 'bg-indigo-400' };
      case 'Perbaikan Bug':
        return { label: 'Perbaikan Bug', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30', dot: 'bg-violet-400' };
      case 'Event Kota':
        return { label: 'Event Kota', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30', dot: 'bg-rose-400' };
      default:
        return { label: 'Server & Gameplay', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', dot: 'bg-emerald-400' };
    }
  }

  function buildChangelogCardHtml(item, { timeline = true } = {}) {
    const cat = getUpdateCategoryMeta(item.category);
    const pinned = Boolean(item.is_pinned);
    const highlights = Array.isArray(item.highlights) ? item.highlights.filter(Boolean) : [];
    const dateStr = formatWibDateTime(item.created_at || item.date);
    const surfaceCls = pinned
      ? 'bg-[#13131b] border-indigo-500/35'
      : 'bg-[#111114] border-white/10 hover:border-white/20';
    const mediaRaw = item.imageUrl || item.image_url || '';
    const mediaUrl = mediaRaw ? safeMediaUrl(mediaRaw, '') : '';
    const hasOverflowPoints = highlights.length > 4;
    const renderPointLi = (pt, hiddenExtra = false) => `
      <li class="${hiddenExtra ? 'update-extra-point hidden ' : ''}flex items-start gap-2.5">
        <span class="mt-2 w-1 h-1 rounded-full bg-zinc-400 shrink-0" aria-hidden="true"></span>
        <span>${escapeHtml(sanitizeLegacyIpText(pt))}</span>
      </li>`;

    return `
      <article class="relative rounded-2xl border p-4 sm:p-5 transition-colors ${surfaceCls}">
        ${timeline ? `<span aria-hidden="true" class="absolute -left-[25px] sm:-left-[33px] top-6 w-2.5 h-2.5 rounded-full ${pinned ? 'bg-indigo-400 ring-4 ring-indigo-500/20' : `${cat.dot} ring-4 ring-[#09090b]`}"></span>` : ''}
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2.5 py-0.5 rounded-md bg-white/[0.06] border border-white/10 font-mono text-[11px] font-bold text-white">${escapeHtml(item.version || 'Update')}</span>
            <span class="px-2.5 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider ${cat.cls}">${escapeHtml(cat.label)}</span>
            ${pinned ? '<span class="px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-400/35 text-[10px] font-bold uppercase tracking-wider text-zinc-200">Disematkan</span>' : ''}
          </div>
          <time class="text-[11px] font-mono text-zinc-400 tabular-nums" datetime="${escapeHtml(item.created_at || item.date || '')}">${escapeHtml(dateStr)}</time>
        </div>
        <h3 class="font-display text-lg sm:text-xl font-bold text-white leading-snug">${escapeHtml(sanitizeLegacyIpText(item.title || ''))}</h3>
        ${mediaUrl ? `
          <div data-lightbox-src="${escapeHtml(mediaUrl)}" data-lightbox-title="${escapeHtml(item.title || 'Catatan Pembaruan')}" data-lightbox-caption="${escapeHtml(`${item.version || 'Update'} • ${cat.label}`)}" class="mt-3 relative aspect-video max-w-md rounded-xl overflow-hidden border border-white/10 bg-[#09090d] group cursor-zoom-in">
            <img src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(item.title || 'Foto Update')}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
            <div class="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent pointer-events-none"></div>
            <span class="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/75 border border-white/15 text-[10px] font-semibold text-zinc-200 pointer-events-none">Perbesar</span>
          </div>` : ''}
        ${highlights.length > 0 ? `
          <ul class="mt-2.5 space-y-1.5 text-xs sm:text-sm text-zinc-300 leading-relaxed">
            ${highlights.map((pt, idx) => renderPointLi(pt, idx >= 4)).join('')}
          </ul>
          ${hasOverflowPoints ? `<button type="button" class="update-expand-btn mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-violet-300 hover:text-white cursor-pointer" data-expanded="false" data-extra-count="${highlights.length - 4}">Lihat selengkapnya (+${highlights.length - 4} poin)</button>` : ''}` : (item.summary ? `<p class="mt-2.5 text-xs sm:text-sm text-zinc-300 leading-relaxed">${escapeHtml(sanitizeLegacyIpText(item.summary))}</p>` : '')}
      </article>`;
  }

  function syncHeroUpdateBadge(sortedUpdates) {
    const verEl = $('hero-update-badge-version');
    const lblEl = $('hero-update-badge-label');
    const latest = sortedUpdates[0];
    if (!latest) return;
    if (verEl) verEl.textContent = latest.version || getGlobalSettings().serverMode || 'N:RP V0.1.6';
    if (lblEl) lblEl.textContent = latest.title || 'Update Terbaru';
  }

  let activeEventFilter = 'Semua';
  let eventCountdownTimerId = null;

  function formatWibDateTime(isoStr) {
    const ms = Date.parse(String(isoStr || ''));
    if (!Number.isFinite(ms)) return '-';
    try {
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ms)) + ' WIB';
    } catch {
      return String(isoStr);
    }
  }

  function resolveEventStatus(ev, nowMs = Date.now()) {
    const rawStart = ev?.startAt || ev?.start_at || '';
    const rawEnd = ev?.endAt || ev?.end_at || '';
    const startMs = Date.parse(String(rawStart));
    const endMs = rawEnd ? Date.parse(String(rawEnd)) : (Number.isFinite(startMs) ? startMs + 2 * 3600 * 1000 : NaN);
    if (!Number.isFinite(startMs)) return { code: 'upcoming', label: 'Akan Datang', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/35' };
    if (nowMs >= startMs && Number.isFinite(endMs) && nowMs <= endMs) {
      return { code: 'live', label: 'Sedang Berlangsung', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' };
    }
    if (Number.isFinite(endMs) && nowMs > endMs) {
      return { code: 'ended', label: 'Selesai', cls: 'bg-zinc-800 text-zinc-400 border-white/10' };
    }
    return { code: 'upcoming', label: 'Akan Datang', cls: 'bg-violet-500/15 text-violet-300 border-violet-400/35' };
  }

  function updateEventCountdownDom(targetEvent) {
    const dEl = $('cd-days'), hEl = $('cd-hours'), mEl = $('cd-mins'), sEl = $('cd-secs');
    const labelEl = $('next-event-countdown-label');
    if (!dEl || !hEl || !mEl || !sEl) return;
    const rawStart = targetEvent?.startAt || targetEvent?.start_at || '';
    if (!rawStart) {
      dEl.textContent = hEl.textContent = mEl.textContent = sEl.textContent = '00';
      return;
    }
    const nowMs = Date.now();
    const startMs = Date.parse(rawStart);
    const rawEnd = targetEvent?.endAt || targetEvent?.end_at || '';
    const endMs = rawEnd ? Date.parse(rawEnd) : startMs + 2 * 3600 * 1000;
    let diffMs = Math.max(0, startMs - nowMs);
    if (nowMs >= startMs && Number.isFinite(endMs) && nowMs < endMs) {
      diffMs = endMs - nowMs;
      if (labelEl) labelEl.textContent = 'Berakhir Dalam (Sedang Berlangsung)';
    } else if (nowMs >= endMs) {
      diffMs = 0;
      if (labelEl) labelEl.textContent = 'Event Telah Selesai';
    } else if (labelEl) {
      labelEl.textContent = 'Hitung Mundur (WIB)';
    }

    const totalSec = Math.floor(diffMs / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    dEl.textContent = String(days).padStart(2, '0');
    hEl.textContent = String(hours).padStart(2, '0');
    mEl.textContent = String(mins).padStart(2, '0');
    sEl.textContent = String(secs).padStart(2, '0');
  }

  function renderCityEvents() {
    const gridEl = $('city-events-grid');
    const emptyEl = $('city-events-empty');
    const heroCard = $('next-big-event-card');
    const filterBar = $('event-filter-bar');
    const rawEvents = Array.isArray(siteData.events)
      ? siteData.events
      : (Array.isArray(siteData.cityEvents) ? siteData.cityEvents : []);
    const events = rawEvents.map((e) => ({
      ...e,
      start_at: e.startAt || e.start_at || '',
      end_at: e.endAt || e.end_at || '',
      location_ic: e.location || e.location_ic || '',
      image_url: e.imageUrl || e.image_url || '',
      is_featured: Boolean(e.isPinned ?? e.is_featured),
    }));

    if (eventCountdownTimerId) {
      clearInterval(eventCountdownTimerId);
      eventCountdownTimerId = null;
    }

    if (events.length === 0) {
      if (heroCard) {
        heroCard.hidden = true;
        heroCard.classList.add('hidden');
        heroCard.setAttribute('aria-hidden', 'true');
      }
      if (filterBar) {
        filterBar.hidden = true;
        filterBar.classList.add('hidden');
        filterBar.setAttribute('aria-hidden', 'true');
      }
      if (gridEl) {
        gridEl.innerHTML = '';
        gridEl.hidden = true;
        gridEl.classList.add('hidden');
        gridEl.setAttribute('aria-hidden', 'true');
      }
      if (emptyEl) {
        emptyEl.textContent = 'Belum ada jadwal event mendatang.';
        emptyEl.hidden = false;
        emptyEl.classList.remove('hidden');
        emptyEl.removeAttribute('aria-hidden');
      }
      return;
    }

    if (filterBar) {
      filterBar.hidden = false;
      filterBar.classList.remove('hidden');
      filterBar.removeAttribute('aria-hidden');
    }

    const nowMs = Date.now();
    const sorted = [...events].sort((a, b) => {
      const sa = resolveEventStatus(a, nowMs).code === 'ended' ? 1 : 0;
      const sb = resolveEventStatus(b, nowMs).code === 'ended' ? 1 : 0;
      if (sa !== sb) return sa - sb;
      if (Boolean(a.is_featured) !== Boolean(b.is_featured)) return a.is_featured ? -1 : 1;
      return (Date.parse(a.start_at || '') || 0) - (Date.parse(b.start_at || '') || 0);
    });

    const primaryEvent =
      sorted.find((e) => e.is_featured && resolveEventStatus(e, nowMs).code !== 'ended') ||
      sorted.find((e) => resolveEventStatus(e, nowMs).code !== 'ended') ||
      sorted[0] ||
      null;

    if (heroCard) {
      heroCard.hidden = !primaryEvent;
      heroCard.classList.toggle('hidden', !primaryEvent);
      heroCard.setAttribute('aria-hidden', primaryEvent ? 'false' : 'true');
    }
    if (primaryEvent) {
      const st = resolveEventStatus(primaryEvent, nowMs);
      const primaryPoster = primaryEvent.image_url ? safeMediaUrl(primaryEvent.image_url, '') : '';
      const bannerWrap = $('next-event-banner-wrap');
      const bannerImg = $('next-event-banner-img');
      if (bannerWrap && bannerImg) {
        if (primaryPoster) {
          bannerImg.src = primaryPoster;
          bannerImg.alt = primaryEvent.title || 'Poster Event Utama';
          bannerWrap.setAttribute('data-lightbox-src', primaryPoster);
          bannerWrap.setAttribute('data-lightbox-title', primaryEvent.title || 'Event LogHorizon City');
          bannerWrap.setAttribute('data-lightbox-caption', `${formatWibDateTime(primaryEvent.start_at)} • ${primaryEvent.location_ic || 'Balai Kota'}`);
          bannerWrap.classList.remove('hidden');
        } else {
          bannerWrap.removeAttribute('data-lightbox-src');
          bannerWrap.classList.add('hidden');
        }
      }
      if ($('next-event-category')) $('next-event-category').textContent = primaryEvent.category || 'Event Komunitas';
      if ($('next-event-status')) {
        $('next-event-status').textContent = st.label;
        $('next-event-status').className = `px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${st.cls}`;
      }
      if ($('next-event-title')) $('next-event-title').textContent = primaryEvent.title || 'Event LogHorizon City';
      if ($('next-event-desc')) $('next-event-desc').textContent = primaryEvent.description || '';
      if ($('next-event-time')) $('next-event-time').textContent = `🗓️ ${formatWibDateTime(primaryEvent.start_at)}`;
      if ($('next-event-location')) $('next-event-location').textContent = `📍 ${primaryEvent.location_ic || 'Balai Kota'}`;
      if ($('next-event-reward')) {
        $('next-event-reward').textContent = primaryEvent.reward ? `🏆 ${primaryEvent.reward}` : '';
        $('next-event-reward').classList.toggle('hidden', !primaryEvent.reward);
      }
      updateEventCountdownDom(primaryEvent);
      eventCountdownTimerId = setInterval(() => {
        if (!document.hidden) updateEventCountdownDom(primaryEvent);
      }, 1000);
    }

    if (!gridEl) return;
    const filtered = activeEventFilter === 'Semua'
      ? sorted
      : sorted.filter((ev) => ev.category === activeEventFilter);

    if (filtered.length === 0) {
      gridEl.innerHTML = '';
      gridEl.hidden = true;
      gridEl.classList.add('hidden');
      gridEl.setAttribute('aria-hidden', 'true');
      if (emptyEl) {
        emptyEl.textContent = 'Belum ada event pada kategori ini.';
        emptyEl.hidden = false;
        emptyEl.classList.remove('hidden');
        emptyEl.removeAttribute('aria-hidden');
      }
      return;
    }

    gridEl.hidden = false;
    gridEl.classList.remove('hidden');
    gridEl.removeAttribute('aria-hidden');
    if (emptyEl) {
      emptyEl.hidden = true;
      emptyEl.classList.add('hidden');
      emptyEl.setAttribute('aria-hidden', 'true');
    }
    gridEl.innerHTML = filtered.map((ev) => {
      const st = resolveEventStatus(ev, nowMs);
      const posterUrl = ev.image_url ? safeMediaUrl(ev.image_url, '') : '';
      return `
        <article class="pro-card rounded-2xl overflow-hidden flex flex-col justify-between ${ev.is_featured ? 'border-indigo-400/35 bg-indigo-950/15' : ''}">
          <div>
            ${posterUrl ? `
              <div data-lightbox-src="${escapeHtml(posterUrl)}" data-lightbox-title="${escapeHtml(ev.title)}" data-lightbox-caption="${escapeHtml(`${formatWibDateTime(ev.start_at)} • ${ev.location_ic || 'Los Santos'}`)}" class="relative aspect-video w-full bg-[#09090d] overflow-hidden border-b border-white/10 group cursor-zoom-in">
                <img src="${escapeHtml(posterUrl)}" alt="${escapeHtml(ev.title)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
                <div class="absolute inset-0 bg-gradient-to-t from-[#111116]/90 via-black/20 to-transparent pointer-events-none"></div>
                <span class="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/75 border border-white/15 text-[10px] font-semibold text-zinc-200 pointer-events-none">🔍 Perbesar</span>
              </div>` : ''}
            <div class="p-4 sm:p-5 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-1.5">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 border border-indigo-400/30 text-indigo-200">${escapeHtml(ev.category)}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.cls}">${escapeHtml(st.label)}</span>
              </div>
              <h3 class="font-display text-base sm:text-lg font-bold text-white leading-snug">${escapeHtml(ev.title)}</h3>
              <p class="text-xs text-zinc-400 leading-relaxed line-clamp-2">${escapeHtml(ev.description || '')}</p>
            </div>
          </div>
          <div class="px-4 sm:px-5 pb-4 sm:pb-5 pt-3 border-t border-white/10 space-y-1 text-[11px]">
            <div class="font-mono text-indigo-300">🗓️ ${escapeHtml(formatWibDateTime(ev.start_at))}</div>
            <div class="text-zinc-300 truncate">📍 ${escapeHtml(ev.location_ic || 'Los Santos')}</div>
            ${ev.reward ? `<div class="text-violet-300 font-semibold truncate">🏆 ${escapeHtml(ev.reward)}</div>` : ''}
          </div>
        </article>`;
    }).join('');
  }

  function renderHomeNews() {
    const grid = $('home-news-grid');
    if (!grid) return;
    const sourceNews = Array.isArray(siteData.news)
      ? siteData.news
      : (Array.isArray(siteData.cityNews) ? siteData.cityNews : []);
    const articles = sourceNews
      .filter((a) => a && a.status !== 'draft')
      .slice(0, 3);
    if (articles.length === 0) {
      if (!isInitialDataLoaded) return;
      grid.innerHTML = '<div class="md:col-span-3 p-6 rounded-2xl pro-card text-center text-xs text-zinc-400">Belum ada berita terbaru.</div>';
      return;
    }
    grid.innerHTML = articles.map((a) => {
      const safeImg = escapeHtml(safeMediaUrl(a.cover_image, FALLBACK_IMG));
      const href = `/news?slug=${encodeURIComponent(a.slug || String(a.id || ''))}`;
      return `
        <a href="${href}" class="pro-card rounded-2xl overflow-hidden flex flex-col justify-between hover:border-violet-400/40 transition-colors group">
          <div>
            <div class="relative aspect-video bg-[#0c0c10] overflow-hidden">
              <img src="${safeImg}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" alt="${escapeHtml(a.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
              <div class="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                ${a.is_breaking ? '<span class="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[9px] font-extrabold uppercase">BREAKING</span>' : ''}
                <span class="px-2 py-0.5 rounded-full bg-black/75 border border-white/15 text-[10px] font-bold text-violet-300">${escapeHtml(a.category || 'Berita')}</span>
              </div>
            </div>
            <div class="p-4 space-y-1.5">
              <h3 class="font-display text-base font-bold text-white leading-snug line-clamp-2 group-hover:text-zinc-200 transition-colors">${escapeHtml(a.title)}</h3>
              <p class="text-xs text-zinc-400 leading-relaxed line-clamp-2">${escapeHtml(a.summary || '')}</p>
            </div>
          </div>
          <div class="px-4 pb-4 pt-2.5 border-t border-white/10 flex items-center justify-between text-[11px] text-zinc-400">
            <span class="truncate">Oleh: <strong class="text-zinc-200">${escapeHtml(a.author_ic_name || 'Redaksi')}</strong></span>
            <span class="text-violet-300 font-semibold shrink-0">Baca &rarr;</span>
          </div>
        </a>`;
    }).join('');
  }

  function renderServerUpdates() {
    const timelineEl = $('server-updates-timeline');
    const emptyEl = $('server-updates-empty');
    const countPill = $('update-count-pill');
    const toggleWrap = $('server-updates-toggle-wrap');
    const toggleBtn = $('toggle-all-updates-btn');
    const allUpdates = getSortedServerUpdates();
    syncHeroUpdateBadge(allUpdates);
    if (!timelineEl) return;

    const q = updateSearchQuery.trim().toLowerCase();
    const filtered = allUpdates.filter((item) => {
      const catMatch = activeUpdateFilter === 'Semua' || item.category === activeUpdateFilter;
      if (!catMatch) return false;
      if (!q) return true;
      const hay = `${item.version || ''} ${item.title || ''} ${item.category || ''} ${(item.highlights || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });

    if (countPill) {
      countPill.textContent = String(filtered.length);
    }

    if (filtered.length === 0) {
      if (!isInitialDataLoaded) return;
      timelineEl.innerHTML = '';
      timelineEl.hidden = true;
      timelineEl.classList.add('hidden');
      timelineEl.setAttribute('aria-hidden', 'true');
      if (emptyEl) {
        emptyEl.hidden = false;
        emptyEl.classList.remove('hidden');
        emptyEl.removeAttribute('aria-hidden');
      }
    } else {
      timelineEl.hidden = false;
      timelineEl.classList.remove('hidden');
      timelineEl.removeAttribute('aria-hidden');
      if (emptyEl) {
        emptyEl.hidden = true;
        emptyEl.classList.add('hidden');
        emptyEl.setAttribute('aria-hidden', 'true');
      }
      const visible = showAllUpdates ? filtered : filtered.slice(0, 3);
      timelineEl.innerHTML = visible
        .map((item) => buildChangelogCardHtml(item, { timeline: true }))
        .join('');
      timelineEl.querySelectorAll('.update-expand-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const card = btn.closest('article');
          const expanded = btn.getAttribute('data-expanded') === 'true';
          const next = !expanded;
          btn.setAttribute('data-expanded', next ? 'true' : 'false');
          card?.querySelectorAll('.update-extra-point').forEach((li) => li.classList.toggle('hidden', !next));
          const extraCount = btn.getAttribute('data-extra-count') || '';
          btn.textContent = next ? 'Tampilkan lebih sedikit' : `Lihat selengkapnya (+${extraCount} poin)`;
        });
      });
    }

    const canExpand = filtered.length > 3;
    if (toggleWrap && toggleBtn) {
      toggleWrap.classList.toggle('hidden', !canExpand);
      toggleBtn.innerHTML = showAllUpdates
        ? '<span>Tampilkan Lebih Sedikit</span>'
        : `<span>Lihat Semua Pembaruan (${filtered.length})</span>`;
    }
  }

  function renderRules() {
    const rules = siteData.rules || {};
    const q = rulesSearchQuery.trim().toLowerCase();
    const filterList = (arr) =>
      (Array.isArray(arr) ? arr : []).filter(
        (r) =>
          !q ||
          String(r.code || '').toLowerCase().includes(q) ||
          String(r.title || '').toLowerCase().includes(q) ||
          String(r.description || '').toLowerCase().includes(q)
      );
    const emptyHtml = '<div class="p-6 rounded-xl bg-black/30 border border-white/10 text-center text-xs sm:text-sm text-zinc-400">Tidak ada peraturan atau istilah yang cocok dengan pencarian Anda.</div>';
    const renderRuleAccordion = (items, badgeCls, defaultBadgeFn) => {
      if (!items.length) return emptyHtml;
      return items.map((r, i) => {
        const isOpen = q ? true : i === 0;
        const badgeText = r.code || defaultBadgeFn(i);
        return `
        <div class="accordion-item rounded-xl bg-black/30 border border-white/10 transition-colors ${isOpen ? 'open' : ''}">
          <button type="button" aria-expanded="${isOpen ? 'true' : 'false'}" class="accordion-trigger w-full flex items-center justify-between gap-3 p-4 text-left cursor-pointer">
            <span class="flex items-center gap-3 min-w-0">
              <span class="px-2.5 py-1 rounded-lg font-mono text-xs font-bold shrink-0 ${badgeCls}">${escapeHtml(badgeText)}</span>
              <span class="font-bold text-white text-sm sm:text-base">${escapeHtml(r.title)}</span>
            </span>
            <svg class="accordion-chevron w-4 h-4 text-indigo-400 transition-transform duration-200 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
          </button>
          <div class="accordion-content"><div class="accordion-inner px-4 pb-4 text-xs sm:text-sm text-zinc-400 leading-relaxed border-t border-white/5 pt-3">${escapeHtml(r.description)}</div></div>
        </div>`;
      }).join('');
    };

    const cityList = filterList(rules.cityRules);
    const crimList = filterList(rules.criminalRules);
    const glossList = filterList(rules.rpGlossary);
    if (!isInitialDataLoaded && !cityList.length && !crimList.length && !glossList.length) return;
    if ($('tab-city-rules')) $('tab-city-rules').innerHTML = renderRuleAccordion(cityList, 'bg-indigo-600/20 text-indigo-300', (i) => String(i + 1).padStart(2, '0'));
    if ($('tab-kriminal')) $('tab-kriminal').innerHTML = renderRuleAccordion(crimList, 'bg-rose-600/20 text-rose-300', (i) => `KR-0${i + 1}`);
    if ($('tab-kamus-rp')) $('tab-kamus-rp').innerHTML = renderRuleAccordion(glossList, 'bg-purple-600/20 text-purple-300', () => 'RP');

    document.querySelectorAll('#peraturan .accordion-trigger').forEach((tr) => {
      tr.addEventListener('click', () => {
        const item = tr.closest('.accordion-item');
        const container = tr.closest('.tab-panel');
        const wasOpen = item?.classList.contains('open');
        container?.querySelectorAll('.accordion-item').forEach((el) => {
          el.classList.remove('open');
          el.querySelector('.accordion-trigger')?.setAttribute('aria-expanded', 'false');
        });
        if (!wasOpen && item) {
          item.classList.add('open');
          tr.setAttribute('aria-expanded', 'true');
        }
      });
    });
  }

  function renderTopSpenders() {
    const podiumEl = $('top-spenders-podium');
    const listWrapEl = $('top-spenders-list-wrap');
    const listEl = $('top-spenders-list');
    const emptyEl = $('top-spenders-empty');
    const periodLabelEl = $('top-spenders-period-label');
    if (!podiumEl || !listEl) return;

    const currentMonthKey = siteData._currentMonthKey || getJakartaMonthKey();
    const monthLabel = formatMonthLabelId(currentMonthKey);
    const monthlyBtn = document.querySelector('.spender-period-btn[data-spender-period="monthly"]');
    if (monthlyBtn) {
      monthlyBtn.textContent = `Bulan Ini (${monthLabel})`;
    }

    const targetPeriod = activeSpenderPeriod === 'all_time' ? 'all_time' : 'monthly';
    if (periodLabelEl) {
      periodLabelEl.textContent = targetPeriod === 'all_time' ? 'Periode: All-Time' : `Periode: Bulan Ini (${monthLabel})`;
    }

    const rawList = Array.isArray(siteData.topSpenders) ? siteData.topSpenders : [];
    const filtered = rawList
      .filter((s) => {
        if (!s) return false;
        const p = s.periode === 'all_time' ? 'all_time' : 'monthly';
        if (p !== targetPeriod) return false;
        if (p === 'monthly' && s.month_key && s.month_key !== currentMonthKey) return false;
        return true;
      })
      .sort((a, b) => {
        const diff = (Number(b.total_donasi) || 0) - (Number(a.total_donasi) || 0);
        if (diff !== 0) return diff;
        const orderDiff = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
        if (orderDiff !== 0) return orderDiff;
        return (Number(a.id) || 0) - (Number(b.id) || 0);
      })
      .slice(0, 10);

    if (filtered.length === 0) {
      if (!isInitialDataLoaded) return;
      podiumEl.innerHTML = '';
      podiumEl.classList.add('hidden');
      if (listWrapEl) listWrapEl.classList.add('hidden');
      if (emptyEl) emptyEl.classList.remove('hidden');
      return;
    }

    podiumEl.classList.remove('hidden');
    if (emptyEl) emptyEl.classList.add('hidden');

    const getInitials = (name, isAnon) => {
      if (isAnon) return '👑';
      const parts = String(name || 'WK').replace(/[^A-Za-z0-9_ ]/g, '').split(/[_\s]+/).filter(Boolean);
      return parts.length >= 2
        ? (parts[0][0] + parts[1][0]).toUpperCase()
        : String(name || 'WK').slice(0, 2).toUpperCase();
    };

    const top3 = filtered.slice(0, 3);
    // Desktop visual order: #2 (left), #1 (center elevated), #3 (right); mobile keeps #1 -> #2 -> #3
    const podiumStyles = {
      1: {
        orderClass: 'order-1 md:order-2 md:-translate-y-4',
        cardClass: 'border-violet-400/50 bg-gradient-to-b from-violet-500/15 via-[#161224] to-[#0d0d14] shadow-[0_0_40px_rgba(139, 92, 246,0.18)]',
        crown: '👑',
        rankLabel: 'RANK #1 • EMAS',
        rankBadge: 'bg-violet-400/20 text-violet-300 border-violet-400/40',
        avatarRing: 'border-violet-400 bg-violet-500/20 text-zinc-200 w-20 h-20 text-2xl avatar-frame-sultan',
        amountClass: 'text-violet-300',
      },
      2: {
        orderClass: 'order-2 md:order-1',
        cardClass: 'border-slate-300/35 bg-gradient-to-b from-slate-400/15 via-[#13131f] to-[#0d0d14]',
        crown: '🥈',
        rankLabel: 'RANK #2 • PERAK',
        rankBadge: 'bg-slate-300/15 text-slate-200 border-slate-300/30',
        avatarRing: 'border-slate-300/70 bg-slate-400/15 text-slate-100 w-16 h-16 text-xl avatar-frame-silver',
        amountClass: 'text-slate-200',
      },
      3: {
        orderClass: 'order-3 md:order-3',
        cardClass: 'border-orange-400/35 bg-gradient-to-b from-orange-500/15 via-[#14121d] to-[#0d0d14]',
        crown: '🥉',
        rankLabel: 'RANK #3 • PERUNGGU',
        rankBadge: 'bg-orange-500/15 text-orange-300 border-orange-400/30',
        avatarRing: 'border-orange-400/70 bg-orange-500/15 text-orange-200 w-16 h-16 text-xl avatar-frame-bronze',
        amountClass: 'text-orange-300',
      },
    };

    podiumEl.innerHTML = top3.map((sp, i) => {
      const rank = i + 1;
      const st = podiumStyles[rank];
      const isAnon = Boolean(sp.is_anonymous);
      const displayName = isAnon ? 'Anonymous Sultan' : (sp.nama_ic || 'Warga_Kota');
      const discordTxt = isAnon ? 'Identitas Disamarkan' : (sp.discord_username ? `@${String(sp.discord_username).replace(/^@/, '')}` : 'Donatur Resmi');
      const badgeTitle = sp.badge_title || calculateSpenderTier(sp.total_donasi);
      const initials = getInitials(displayName, isAnon);
      const safeAvatar = !isAnon && sp.avatar ? safeMediaUrl(sp.avatar, '') : '';
      const avatarHtml = safeAvatar
        ? `<div class="${st.avatarRing} mx-auto rounded-full border-2 overflow-hidden bg-[#18181b] mb-3.5 shadow-inner flex items-center justify-center"><img src="${escapeHtml(safeAvatar)}" alt="${escapeHtml(displayName)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.remove();" class="w-full h-full object-cover" /></div>`
        : `<div class="${st.avatarRing} mx-auto rounded-full border-2 flex items-center justify-center font-display font-extrabold mb-3.5 shadow-inner">${escapeHtml(initials)}</div>`;

      return `
        <div class="${st.orderClass} rounded-2xl border p-6 text-center flex flex-col items-center justify-between transition-transform duration-300 hover:-translate-y-1 ${st.cardClass}">
          <div class="w-full">
            <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-extrabold tracking-wider border ${st.rankBadge} mb-4">
              <span>${st.crown}</span><span>${st.rankLabel}</span>
            </div>
            ${avatarHtml}
            <h3 class="font-display font-extrabold text-lg sm:text-xl text-white truncate px-2">${escapeHtml(displayName)}</h3>
            <p class="text-xs text-zinc-400 mt-0.5 truncate">${escapeHtml(discordTxt)}</p>
            <div class="mt-3 inline-block px-3 py-1 rounded-full text-[11px] font-bold bg-purple-500/15 text-purple-200 border border-purple-400/30">
              ✦ ${escapeHtml(badgeTitle)}
            </div>
          </div>
          <div class="mt-5 pt-4 border-t border-white/10 w-full">
            <div class="text-[10px] uppercase tracking-widest text-zinc-400">Total Donasi</div>
            <div class="font-display text-xl sm:text-2xl font-extrabold ${st.amountClass} mt-0.5">${formatRp(sp.total_donasi)}</div>
          </div>
        </div>`;
    }).join('');

    const rest = filtered.slice(3, 10);
    if (listWrapEl) listWrapEl.classList.toggle('hidden', rest.length === 0);
    listEl.innerHTML = rest.map((sp, i) => {
      const rank = i + 4;
      const isAnon = Boolean(sp.is_anonymous);
      const displayName = isAnon ? 'Anonymous Sultan' : (sp.nama_ic || 'Warga_Kota');
      const discordTxt = isAnon ? 'Identitas Disamarkan' : (sp.discord_username ? `@${String(sp.discord_username).replace(/^@/, '')}` : 'Donatur');
      const badgeTitle = sp.badge_title || calculateSpenderTier(sp.total_donasi);
      const initials = getInitials(displayName, isAnon);
      const safeAvatar = !isAnon && sp.avatar ? safeMediaUrl(sp.avatar, '') : '';
      const listAvatarHtml = safeAvatar
        ? `<div class="w-9 h-9 rounded-full overflow-hidden border border-white/15 bg-[#18181b] shrink-0 flex items-center justify-center"><img src="${escapeHtml(safeAvatar)}" alt="${escapeHtml(displayName)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.remove();" class="w-full h-full object-cover" /></div>`
        : `<div class="w-9 h-9 rounded-full bg-white/5 border border-white/15 text-zinc-200 font-bold text-xs flex items-center justify-center shrink-0">${escapeHtml(initials)}</div>`;

      return `
        <div class="px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-8 h-8 rounded-lg bg-purple-500/15 border border-purple-500/30 text-purple-200 font-display font-bold text-xs flex items-center justify-center shrink-0">#${rank}</span>
            ${listAvatarHtml}
            <div class="min-w-0">
              <div class="font-bold text-sm text-white truncate">${escapeHtml(displayName)}</div>
              <div class="text-[11px] text-zinc-400 truncate">${escapeHtml(discordTxt)}</div>
            </div>
          </div>
          <div class="flex items-center gap-3 sm:gap-4 ml-auto">
            <span class="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-violet-500/10 text-violet-300 border border-violet-500/25 whitespace-nowrap">${escapeHtml(badgeTitle)}</span>
            <span class="font-display font-bold text-sm sm:text-base text-white whitespace-nowrap">${formatRp(sp.total_donasi)}</span>
          </div>
        </div>`;
    }).join('');
  }

  // =========================================================================
  // 4. INTERACTIVE CONTROLS, AI CHAT & REAL-TIME SYNC
  // =========================================================================
  function initControls() {
    document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => {
      const t = b.getAttribute('data-tab');
      document.querySelectorAll('.tab-btn').forEach((x) => { x.classList.remove('active'); x.classList.add('text-zinc-300'); });
      b.classList.add('active'); b.classList.remove('text-zinc-300');
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${t}`));
    }));

    document.querySelectorAll('.filter-btn').forEach((b) => b.addEventListener('click', () => {
      activeCategory = b.getAttribute('data-filter') || 'Semua';
      document.querySelectorAll('.filter-btn').forEach((x) => { x.classList.remove('active'); x.classList.add('text-zinc-300'); });
      b.classList.add('active'); b.classList.remove('text-zinc-300');
      renderVehicles();
    }));

    $('catalog-toggle-btn')?.addEventListener('click', () => {
      showAllVehicles = !showAllVehicles;
      renderVehicles();
    });

    document.querySelectorAll('.faction-filter-btn').forEach((b) => b.addEventListener('click', () => {
      activeFactionFilter = b.getAttribute('data-faction-filter') || 'Semua';
      document.querySelectorAll('.faction-filter-btn').forEach((x) => { x.classList.remove('active'); x.classList.add('text-zinc-300'); });
      b.classList.add('active'); b.classList.remove('text-zinc-300');
      renderFactions();
    }));

    document.querySelectorAll('.info-hub-tab-btn').forEach((b) => b.addEventListener('click', () => {
      const target = b.getAttribute('data-info-tab') === 'updates' ? 'updates' : 'events';
      document.querySelectorAll('.info-hub-tab-btn').forEach((x) => {
        const active = x === b;
        x.classList.toggle('active', active);
        x.setAttribute('aria-selected', active ? 'true' : 'false');
        x.classList.toggle('font-bold', active);
        x.classList.toggle('font-semibold', !active);
        x.classList.toggle('text-zinc-300', !active);
      });
      const evPanel = $('info-panel-events');
      const updPanel = $('info-panel-updates');
      if (evPanel) {
        evPanel.hidden = target !== 'events';
        evPanel.classList.toggle('hidden', target !== 'events');
        evPanel.setAttribute('aria-hidden', target !== 'events' ? 'true' : 'false');
      }
      if (updPanel) {
        updPanel.hidden = target !== 'updates';
        updPanel.classList.toggle('hidden', target !== 'updates');
        updPanel.setAttribute('aria-hidden', target !== 'updates' ? 'true' : 'false');
      }
    }));

    document.querySelectorAll('.event-filter-btn').forEach((b) => b.addEventListener('click', () => {
      activeEventFilter = b.getAttribute('data-event-filter') || 'Semua';
      document.querySelectorAll('.event-filter-btn').forEach((x) => { x.classList.remove('active'); x.classList.add('text-zinc-300'); });
      b.classList.add('active'); b.classList.remove('text-zinc-300');
      renderCityEvents();
    }));

    document.querySelectorAll('.update-filter-btn').forEach((b) => b.addEventListener('click', () => {
      activeUpdateFilter = b.getAttribute('data-update-filter') || 'Semua';
      document.querySelectorAll('.update-filter-btn').forEach((x) => { x.classList.remove('active'); x.classList.add('text-zinc-300'); });
      b.classList.add('active'); b.classList.remove('text-zinc-300');
      renderServerUpdates();
    }));

    $('update-search-input')?.addEventListener('input', (e) => {
      updateSearchQuery = e.target.value || '';
      renderServerUpdates();
    });

    $('toggle-all-updates-btn')?.addEventListener('click', () => {
      showAllUpdates = !showAllUpdates;
      renderServerUpdates();
    });

    const switchPlatformTab = (tab) => {
      const target = tab === 'ios' ? 'ios' : tab === 'pc' ? 'pc' : 'android';
      document.querySelectorAll('.platform-tab-btn').forEach((b) => {
        const active = b.getAttribute('data-platform-tab') === target;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
        b.classList.toggle('text-zinc-300', !active);
      });
      $('platform-panel-android')?.classList.toggle('hidden', target !== 'android');
      $('platform-panel-ios')?.classList.toggle('hidden', target !== 'ios');
      $('platform-panel-pc')?.classList.toggle('hidden', target !== 'pc');
    };
    document.querySelectorAll('.platform-tab-btn').forEach((b) => {
      b.addEventListener('click', () => switchPlatformTab(b.getAttribute('data-platform-tab') || 'android'));
    });
    const uaPlatform = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/i.test(uaPlatform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
      switchPlatformTab('ios');
    } else if (/Android/i.test(uaPlatform)) {
      switchPlatformTab('android');
    } else {
      switchPlatformTab('pc');
    }

    $('order-custom-property-btn')?.addEventListener('click', () => {
      openOrderForItem({
        id: 'custom-property',
        name: 'Rumah & Properti Custom',
        modelId: 'CUSTOM',
        category: 'Properti Eksklusif',
        price: 0,
        unlimitedSlot: true,
        image: '/assets/house-high-class.jpg?v=20261223-gtasa',
        description: 'Hunian pribadi atau basecamp eksklusif dengan lokasi, interior, dan garasi custom (harga sesuai paket & konsultasi tim).',
      });
    });

    ['hero-update-badge', 'announcement-link'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('click', (e) => {
        const href = el.getAttribute('href') || '';
        const targetId = resolvePopupInternalSectionId(href);
        if (targetId && $(targetId)) {
          e.preventDefault();
          $(targetId).scrollIntoView({ behavior: 'smooth', block: 'start' });
          updateActiveNav(targetId);
          try { history.replaceState(null, '', `#${targetId}`); } catch {}
        }
      });
    });

    document.querySelectorAll('.spender-period-btn').forEach((b) => b.addEventListener('click', () => {
      activeSpenderPeriod = b.getAttribute('data-spender-period') === 'all_time' ? 'all_time' : 'monthly';
      document.querySelectorAll('.spender-period-btn').forEach((x) => {
        const isActive = x === b;
        x.classList.toggle('active', isActive);
        x.classList.toggle('text-white', isActive);
        x.classList.toggle('font-bold', isActive);
        x.classList.toggle('bg-gradient-to-r', isActive);
        x.classList.toggle('from-violet-600/80', isActive);
        x.classList.toggle('to-purple-600/80', isActive);
        x.classList.toggle('border', isActive);
        x.classList.toggle('border-violet-400/30', isActive);
        x.classList.toggle('text-zinc-300', !isActive);
        x.classList.toggle('font-semibold', !isActive);
      });
      renderTopSpenders();
    }));

    $('catalog-search')?.addEventListener('input', (e) => { searchQuery = e.target.value || ''; renderVehicles(); });
    $('rules-search')?.addEventListener('input', (e) => { rulesSearchQuery = e.target.value || ''; renderRules(); });

    const closeGalleryLightbox = () => {
      hideModalEl($('gallery-lightbox-modal'));
    };
    $('close-gallery-lightbox-btn')?.addEventListener('click', closeGalleryLightbox);
    $('gallery-lightbox-modal')?.addEventListener('click', (e) => { if (e.target === $('gallery-lightbox-modal')) closeGalleryLightbox(); });

    const closeOrd = () => {
      hideModalEl($('order-modal'));
    };
    $('close-modal-btn')?.addEventListener('click', closeOrd);
    $('order-modal')?.addEventListener('click', (e) => { if (e.target === $('order-modal')) closeOrd(); });

    const applyVoucherCheck = async () => {
      if (!selectedVehicle) return;
      const codeInput = $('order-voucher-code');
      const statusEl = $('order-voucher-status');
      const clearBtn = $('clear-voucher-btn');
      const applyBtn = $('apply-voucher-btn');
      const rawCode = String(codeInput?.value || '').trim().toUpperCase();
      if (!rawCode) {
        selectedVoucher = null;
        if (statusEl) { statusEl.textContent = 'Masukkan kode voucher terlebih dahulu.'; statusEl.className = 'mt-1.5 text-[11px] font-medium text-violet-300'; statusEl.classList.remove('hidden'); }
        refreshOrderModalPriceDisplay();
        return;
      }
      const basePr = resolveVehPricing(selectedVehicle);
      if (applyBtn) applyBtn.disabled = true;
      try {
        const res = await fetch(`/api/promo/validate?code=${encodeURIComponent(rawCode)}&price=${basePr.effectivePrice}`, { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.valid) {
          selectedVoucher = null;
          if (statusEl) { statusEl.textContent = data?.message || 'Kode promo / referral tidak valid.'; statusEl.className = 'mt-1.5 text-[11px] font-medium text-rose-400'; statusEl.classList.remove('hidden'); }
          if (clearBtn) clearBtn.classList.add('hidden');
        } else {
          selectedVoucher = { ...data, code: data.voucher?.code || rawCode };
          if (codeInput) codeInput.value = selectedVoucher.code;
          const cutTxt = Number(data.discountAmount) > 0 ? ` • Potongan -${formatRp(data.discountAmount)}` : '';
          const bonusTxt = data.voucher?.bonus_item ? ` • Bonus: ${data.voucher.bonus_item}` : '';
          if (statusEl) { statusEl.textContent = `${data.message}${cutTxt}${bonusTxt}`; statusEl.className = 'mt-1.5 text-[11px] font-semibold text-emerald-300'; statusEl.classList.remove('hidden'); }
          if (clearBtn) clearBtn.classList.remove('hidden');
        }
      } catch {
        selectedVoucher = null;
        if (statusEl) { statusEl.textContent = 'Gagal memvalidasi kode promo.'; statusEl.className = 'mt-1.5 text-[11px] font-medium text-rose-400'; statusEl.classList.remove('hidden'); }
      } finally {
        if (applyBtn) applyBtn.disabled = false;
        refreshOrderModalPriceDisplay();
      }
    };
    $('apply-voucher-btn')?.addEventListener('click', applyVoucherCheck);
    $('order-voucher-code')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); applyVoucherCheck(); }
    });
    $('clear-voucher-btn')?.addEventListener('click', () => {
      selectedVoucher = null;
      if ($('order-voucher-code')) $('order-voucher-code').value = '';
      if ($('order-voucher-status')) $('order-voucher-status').classList.add('hidden');
      if ($('clear-voucher-btn')) $('clear-voucher-btn').classList.add('hidden');
      refreshOrderModalPriceDisplay();
    });

    $('discord-order-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!selectedVehicle) return;
      const ucp = $('ucp-name')?.value.trim() || '', ic = $('character-name')?.value.trim() || '', err = $('order-error');
      const voucherInputCode = selectedVoucher?.valid ? selectedVoucher.code : ($('order-voucher-code')?.value.trim().toUpperCase() || '');
      if (err) err.classList.add('hidden');
      if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(ucp) || !/^[A-Za-z]+_[A-Za-z]+$/.test(ic)) {
        if (err) { err.textContent = 'Isi Nama UCP (min 3 karakter) & Karakter IC (Firstname_Lastname).'; err.classList.remove('hidden'); }
        return;
      }
      let serverPricing = null;
      try {
        const orderRes = await fetch('/api/orders', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ucp_name: ucp,
            ic_name: ic,
            vehicle_id: selectedVehicle.id,
            model_id: selectedVehicle.modelId,
            ...(voucherInputCode ? { voucher_code: voucherInputCode } : {}),
          }),
        });
        const orderParsed = window.LHShared?.safeParseResponse
          ? await window.LHShared.safeParseResponse(orderRes)
          : { data: await orderRes.json().catch(() => null) };
        const orderJson = orderParsed.data;
        if (!orderRes.ok || !orderJson?.success) {
          if (err) {
            err.textContent = orderJson?.message || orderJson?.error || 'Gagal mencatat order donasi. Coba lagi.';
            err.classList.remove('hidden');
          }
          return;
        }
        serverPricing = orderJson.pricing || null;
      } catch {
        if (err) {
          err.textContent = 'Gagal terhubung ke server untuk mencatat order.';
          err.classList.remove('hidden');
        }
        return;
      }
      await loadUserProfile();
      const dUrl = getGlobalDiscordUrl();
      const orderPricing = resolveVehPricing(selectedVehicle);
      const netPrice = Number(serverPricing?.finalPrice ?? (selectedVoucher?.valid ? selectedVoucher.finalPrice : orderPricing.effectivePrice));
      const vCode = serverPricing?.voucherCode || (selectedVoucher?.valid ? selectedVoucher.code : '');
      const vDisc = Number(serverPricing?.voucherDiscount ?? (selectedVoucher?.valid ? selectedVoucher.discountAmount : 0));
      const vStreamer = serverPricing?.voucherStreamer || selectedVoucher?.voucher?.streamer_name || '';
      const vBonusItem = serverPricing?.voucherBonusItem || selectedVoucher?.voucher?.bonus_item || '';

      const priceLines = [];
      const totalSaved = Math.max(0, orderPricing.originalPrice - netPrice);
      if (orderPricing.isDiscountActive) {
        const promoTag = orderPricing.discountType === 'fixed'
          ? `Hemat ${formatRp(orderPricing.savedAmount)}`
          : `Hemat ${orderPricing.discountPercent}%`;
        priceLines.push(`Harga Normal: ${formatRp(orderPricing.originalPrice)}`);
        priceLines.push(`Harga ${orderPricing.promoBadge || (orderPricing.isFlashSaleActive ? '⚡ FLASH SALE' : 'Promo')} (${promoTag}): ${formatRp(orderPricing.effectivePrice)}`);
      } else {
        priceLines.push(`Harga Katalog: ${formatRp(orderPricing.effectivePrice)}`);
      }
      if (vCode) {
        const streamerTag = vStreamer ? ` (Streamer/Owner: ${vStreamer})` : '';
        const discTag = vDisc > 0 ? ` (-${formatRp(vDisc)})` : '';
        priceLines.push(`Kode Promo/Referral: ${vCode}${streamerTag}${discTag}`);
        if (vBonusItem) priceLines.push(`Bonus Referral/Promo: ${vBonusItem}`);
        priceLines.push(`Total Akhir: ${formatRp(netPrice)}`);
      }
      if (totalSaved > 0) {
        priceLines.push(`Total Hemat: ${formatRp(totalSaved)}`);
      }

      const isOrderProp = selectedVehicle.category === 'Rumah / Properti' || selectedVehicle.id === 'custom-property';
      const itemLine = isOrderProp
        ? `Properti: ${selectedVehicle.name} (${selectedVehicle.category})`
        : `Kendaraan: ${selectedVehicle.name} (ID: ${selectedVehicle.modelId} • ${selectedVehicle.category})`;

      await copyText(
        `=== ORDER DONASI LOGHORIZON CITY ===\n${itemLine}\n${priceLines.join('\n')}\nUCP: ${ucp} | IC: ${ic}`,
        'Format order disalin! Membuka Discord...'
      );
      window.open(dUrl, '_blank', 'noopener,noreferrer');
      closeOrd();
    });
  }

  function initAiChat() {
    const win = $('ai-chat-window'), form = $('ai-chat-form'), input = $('ai-chat-input'), msgs = $('ai-chat-messages');
    if (!win || !form || !input || !msgs) return;
    $('ai-chat-toggle')?.addEventListener('click', () => {
      win.classList.toggle('hidden');
      const isOpen = !win.classList.contains('hidden');
      document.body.classList.toggle('ai-chat-open', isOpen);
      if (isOpen) input.focus();
    });
    $('ai-chat-close')?.addEventListener('click', () => {
      win.classList.add('hidden');
      document.body.classList.remove('ai-chat-open');
    });

    const addMsg = (txt, isUser) => {
      const d = document.createElement('div');
      d.className = isUser ? 'p-3 rounded-xl bg-indigo-600 text-white ml-6 text-xs sm:text-sm' : 'p-3 rounded-xl bg-white/5 border border-white/10 text-zinc-200 mr-4 text-xs sm:text-sm leading-relaxed';
      if (isUser) d.textContent = txt; else d.innerHTML = formatAiMd(txt);
      msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight;
      return d;
    };

    const ask = async (q) => {
      const text = q.trim();
      if (!text) return;
      addMsg(text, true);
      const wait = addMsg('', false);
      wait.innerHTML = `<div class="flex items-center gap-1.5 py-0.5"><span class="w-2 h-2 rounded-full bg-indigo-400 animate-bounce" style="animation-delay:0ms"></span><span class="w-2 h-2 rounded-full bg-indigo-400 animate-bounce" style="animation-delay:150ms"></span><span class="w-2 h-2 rounded-full bg-indigo-400 animate-bounce" style="animation-delay:300ms"></span><span class="text-xs text-zinc-400 ml-1">AI sedang mengetik...</span></div>`;
      try {
        const res = await fetch('/api/ai-chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text, mode: 'public', currentSiteData: siteData, userId: userSession?.discordUser?.id || 'visitor', platform: userProfile?.platform || '' }) });
        const data = await res.json();
        const badge = data?.providerBadge ? `<div class="mt-2 flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/10 text-[10px] text-zinc-400"><span class="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-400/25">${escapeHtml(data.providerBadge)}</span>${data?.logId ? `<span class="inline-flex items-center gap-1.5"><button type="button" class="pub-ai-fb px-1.5 py-0.5 rounded bg-white/5 hover:bg-emerald-500/20 cursor-pointer" data-log-id="${data.logId}" data-helpful="1">👍</button><button type="button" class="pub-ai-fb px-1.5 py-0.5 rounded bg-white/5 hover:bg-rose-500/20 cursor-pointer" data-log-id="${data.logId}" data-helpful="0">👎</button></span>` : ''}</div>` : '';
        wait.innerHTML = formatAiMd(data?.reply || data?.error || 'Maaf, coba beberapa detik lagi.') + badge;
        wait.querySelectorAll('.pub-ai-fb').forEach((fbBtn) => {
          fbBtn.addEventListener('click', async () => {
            const logId = Number(fbBtn.getAttribute('data-log-id'));
            const helpful = fbBtn.getAttribute('data-helpful') === '1';
            try {
              await fetch('/api/ai-memory', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'feedback', logId, helpful }) });
              fbBtn.parentElement.innerHTML = helpful ? '<span class="text-emerald-300">✓ Membantu</span>' : '<span class="text-violet-300">✓ Dicatat</span>';
            } catch {}
          });
        });
      } catch { wait.textContent = 'Gagal terhubung ke LogHorizon AI.'; }
      msgs.scrollTop = msgs.scrollHeight;
    };

    form.addEventListener('submit', (e) => { e.preventDefault(); const v = input.value; input.value = ''; ask(v); });
    document.querySelectorAll('.ai-quick-btn').forEach((b) => b.addEventListener('click', () => ask(b.getAttribute('data-prompt') || b.textContent)));
  }

  function mergeWithEmbeddedDefaults(incoming) {
    const src = incoming && typeof incoming === 'object' ? incoming : {};
    const fromD1 = Boolean(src._source === 'd1' || src._initialized === true || src.initialized === true);
    const recordsOrDefault = (value, fallback, allowEmpty) => {
      if (!Array.isArray(value)) return fallback;
      const records = value.filter((item) => item && typeof item === 'object' && !Array.isArray(item));
      return allowEmpty || records.length > 0 ? records : fallback;
    };
    const normalizeVehicles = (value) => {
      const incomingVehicles = Array.isArray(value) ? value : [];
      if (fromD1 && Array.isArray(value)) {
        return incomingVehicles
          .filter((v) => v && typeof v === 'object')
          .map((v) => {
            const maxSlot = getVehicleMaxSlots(v);
            const { isUnlimited: _iu, maxSlots: _ms, limit: _lim, stock: _stk, ...rest } = v;
            return {
              ...rest,
              sold: Math.max(0, Math.round(Number(v.sold ?? v.soldSlots) || 0)),
              maxSlot,
              isUnlimited: maxSlot <= 0,
              image: v.image || v.imageUrl || '/assets/Logo%20LHC.png',
            };
          });
      }
      const overridesByModelId = new Map();
      const customVehicles = [];
      for (const candidate of incomingVehicles) {
        if (!candidate || typeof candidate !== 'object') continue;
        const official = EMBEDDED_DATA.vehicles.find((vehicle) =>
          Number(vehicle.modelId) === Number(candidate.modelId) ||
          String(vehicle.name).trim().toLowerCase() === String(candidate.name || '').trim().toLowerCase() ||
          String(vehicle.id).trim().toLowerCase() === String(candidate.id || '').trim().toLowerCase()
        );
        if (!official) {
          if (candidate._isCustom === true || (candidate.name && Number(candidate.modelId) > 0)) {
            customVehicles.push(candidate);
          }
          continue;
        }
        overridesByModelId.set(official.modelId, candidate);
      }
      const base = EMBEDDED_DATA.vehicles.map((vehicle) => {
        const cand = overridesByModelId.get(vehicle.modelId);
        if (!cand) return vehicle;
        const candMax = getVehicleMaxSlots(cand);
        const max = cand._maxSlotOverridden || candMax > 0 ? candMax : getVehicleMaxSlots(vehicle);
        const unlimited = max <= 0;
        const sold = Math.max(0, Math.round(Number(cand.sold ?? cand.soldSlots) || 0));
        const { isUnlimited: _origUnlim, ...baseVeh } = vehicle;
        return {
          ...baseVeh,
          category: cand._categoryOverridden && cand.category ? cand.category : vehicle.category,
          description: cand._descriptionOverridden && cand.description ? cand.description : vehicle.description,
          image: cand._imageOverridden && (cand.image || cand.imageUrl) ? (cand.image || cand.imageUrl) : vehicle.image,
          price: cand._priceOverridden && Number.isFinite(Number(cand.price)) ? Number(cand.price) : vehicle.price,
          maxSlot: max,
          ...(unlimited ? { isUnlimited: true } : {}),
          sold: max > 0 ? Math.min(sold, max) : sold,
          ...(cand.original_price ? { original_price: Number(cand.original_price) } : {}),
          ...(cand.discount_type ? { discount_type: String(cand.discount_type) } : {}),
          ...(cand.discount_amount ? { discount_amount: Number(cand.discount_amount) } : {}),
          ...(cand.discount_percent ? { discount_percent: Number(cand.discount_percent) } : {}),
          ...(cand.discount_price !== undefined && cand.discount_price !== null && cand.discount_price !== '' ? { discount_price: Number(cand.discount_price) } : {}),
          ...(cand.promo_badge ? { promo_badge: String(cand.promo_badge) } : {}),
          ...(cand.is_flash_sale ? { is_flash_sale: true } : {}),
          ...(cand.flash_sale_end_at ? { flash_sale_end_at: String(cand.flash_sale_end_at) } : {}),
        };
      });
      return [...base, ...customVehicles];
    };
    const incomingRules = src.rules && typeof src.rules === 'object' ? src.rules : {};
    const mergedGlobal = {
      ...EMBEDDED_DATA.globalSettings,
      ...(src.globalSettings && typeof src.globalSettings === 'object' ? src.globalSettings : {}),
      downloadLinks: {
        ...EMBEDDED_DATA.globalSettings.downloadLinks,
        ...(src.downloads || {}),
        ...(src.globalSettings?.downloadLinks || {}),
      },
      welcomeBanner: {
        ...EMBEDDED_DATA.globalSettings.welcomeBanner,
        ...(src.announcement || {}),
        ...(src.globalSettings?.welcomeBanner || {}),
      },
    };
    const resolvedEvents = recordsOrDefault(src.events ?? src.cityEvents, fromD1 ? [] : EMBEDDED_DATA.cityEvents, fromD1);
    const resolvedUpdates = recordsOrDefault(src.updates ?? src.serverUpdates, fromD1 ? [] : EMBEDDED_DATA.serverUpdates, fromD1);
    const resolvedNews = recordsOrDefault(src.news ?? src.cityNews, fromD1 ? [] : EMBEDDED_DATA.cityNews, fromD1);
    return {
      ...EMBEDDED_DATA,
      ...src,
      globalSettings: mergedGlobal,
      server: { ...EMBEDDED_DATA.server, ...(src.server || {}) },
      announcement: { ...EMBEDDED_DATA.announcement, ...(src.announcement || {}) },
      popupAnnouncement: { ...EMBEDDED_DATA.popupAnnouncement, ...(src.popupAnnouncement || {}) },
      propertyInfo: { ...EMBEDDED_DATA.propertyInfo, ...(src.propertyInfo || {}) },
      downloads: { ...EMBEDDED_DATA.downloads, ...(src.downloads || {}) },
      badsideImport: {
        ...EMBEDDED_DATA.badsideImport,
        ...(src.badsideImport || {}),
        tracks: Array.isArray(src.badsideImport?.tracks)
          ? src.badsideImport.tracks
          : EMBEDDED_DATA.badsideImport.tracks,
      },
      rules: {
        ...EMBEDDED_DATA.rules,
        ...incomingRules,
        cityRules: recordsOrDefault(incomingRules.cityRules, EMBEDDED_DATA.rules.cityRules, fromD1),
        criminalRules: recordsOrDefault(incomingRules.criminalRules, EMBEDDED_DATA.rules.criminalRules, fromD1),
        rpGlossary: recordsOrDefault(incomingRules.rpGlossary, EMBEDDED_DATA.rules.rpGlossary, fromD1),
      },
      vehicles: normalizeVehicles(src.vehicles),
      factions: (() => {
        const legacyIds = new Set(['police', 'government', 'ems', 'transportation', 'bengkel', 'restaurant', 'military']);
        const list = recordsOrDefault(src.factions, EMBEDDED_DATA.factions, fromD1);
        if (!fromD1 && list.length === 7 && list.every((f) => legacyIds.has(String(f?.id || '')))) {
          return EMBEDDED_DATA.factions;
        }
        return list;
      })(),
      gallery: recordsOrDefault(src.gallery, EMBEDDED_DATA.gallery, fromD1),
      faq: recordsOrDefault(src.faq, EMBEDDED_DATA.faq, fromD1),
      staff: recordsOrDefault(src.staff, EMBEDDED_DATA.staff, fromD1),
      joinSteps: (() => {
        const list = recordsOrDefault(src.joinSteps, EMBEDDED_DATA.joinSteps, fromD1);
        if (!fromD1 && list.length === 5 && String(list[0]?.title || '').trim() === 'Wajib Gabung Discord Resmi') {
          return EMBEDDED_DATA.joinSteps;
        }
        return list;
      })(),
      divisionHeads: recordsOrDefault(src.divisionHeads, EMBEDDED_DATA.divisionHeads, true),
      topSpenders: recordsOrDefault(src.topSpenders, fromD1 ? [] : EMBEDDED_DATA.topSpenders, fromD1),
      serverUpdates: resolvedUpdates,
      updates: resolvedUpdates,
      cityEvents: resolvedEvents,
      events: resolvedEvents,
      cityNews: resolvedNews,
      news: resolvedNews,
    };
  }

  async function loadAndRenderAllData(isLive = false, force = false) {
    const prevGs = getGlobalSettings();
    const prevIpPort = prevGs.serverIp;
    const prevMode = prevGs.serverMode;
    let valid = false;
    try {
      const fetchUrl = isLive && force ? `/api/site-data?t=${Date.now()}` : '/api/site-data';
      const fetchOpts = isLive && force ? { cache: 'no-store' } : undefined;
      const res = await fetch(fetchUrl, fetchOpts);
      if (res.ok) {
        const j = await res.json();
        if (j && typeof j === 'object' && (j._source === 'd1' || j.initialized === true || Array.isArray(j.vehicles))) {
          valid = true;
          if (j._source === 'd1') loadedFromD1 = true;
          else if (loadedFromD1 && isLive) return;
          if (!isLive || force || (j._updatedAt && j._updatedAt !== lastUpdatedAt)) {
            siteData = mergeWithEmbeddedDefaults(j);
            lastUpdatedAt = j._updatedAt || lastUpdatedAt;
          } else return;
        }
      }
    } catch {}

    if (!valid && !(loadedFromD1 && isLive)) {
      try {
        const sRes = await fetch(`./data/site-data.json?t=${Date.now()}`, { cache: 'no-store' });
        if (sRes.ok) {
          const sj = await sRes.json();
          if (sj && Array.isArray(sj.vehicles) && sj.vehicles.length > 0) { siteData = mergeWithEmbeddedDefaults(sj); valid = true; }
        }
      } catch {}
    }

    if (!valid && !isLive) siteData = JSON.parse(JSON.stringify(EMBEDDED_DATA));
    if (!isLive || force) {
      try { const av = await fetch(`/api/discord-avatars?t=${Date.now()}`, { cache: 'no-store' }); if (av.ok) discordAvatars = (await av.json())?.avatars || {}; } catch {}
    }
    isInitialDataLoaded = true;
    const nextGs = getGlobalSettings();
    if (nextGs.serverIp !== prevIpPort || nextGs.serverMode !== prevMode) {
      safeRun(() => checkServerStatus());
    }
    safeRun(initHeroVideo);
    safeRun(renderAllSections);
    safeRun(populateAndBindPopupAnnouncement);
    safeRun(maybeShowPopupAnnouncement);
  }

  function closePopupAnnouncementModal({ forever = false } = {}) {
    const modal = $('server-announcement-modal');
    if (!modal) return;
    hideModalEl(modal);
    const versionKey = modal.dataset.versionKey || '';
    if (versionKey) {
      sessionClosedPopupVersions.add(versionKey);
      try { sessionStorage.setItem('lh_session_closed_popup_v', versionKey); } catch {}
      if (forever) {
        try { localStorage.setItem('lh_dismissed_popup_v', versionKey); } catch {}
      }
    }
    setTimeout(() => { if (typeof maybeShowDeferredPwaBanner === 'function') maybeShowDeferredPwaBanner(); }, 500);
  }

  function resolvePopupInternalSectionId(rawHref) {
    const raw = String(rawHref || '').trim();
    if (!raw || raw === '#') return null;
    let hash = '';
    if (raw.startsWith('#')) {
      hash = raw.slice(1);
    } else {
      try {
        const parsed = new URL(raw, window.location.origin);
        const sameOrigin = parsed.origin === window.location.origin;
        const samePage =
          parsed.pathname === window.location.pathname ||
          parsed.pathname === '/' ||
          parsed.pathname === '/index.html';
        if (sameOrigin && samePage && parsed.hash.length > 1) {
          hash = parsed.hash.slice(1);
        }
      } catch {}
    }
    if (!hash) return null;
    if (!$(hash) && ['fraksi', 'factions', 'faction', 'instansi'].includes(hash.toLowerCase())) {
      return $('karir') ? 'karir' : null;
    }
    if (!$(hash) && ['update', 'updates', 'changelog', 'changelogs', 'pembaruan'].includes(hash.toLowerCase())) {
      return $('update') ? 'update' : null;
    }
    return $(hash) ? hash : null;
  }

  function populateAndBindPopupAnnouncement() {
    const modal = $('server-announcement-modal');
    const infoBtn = $('navbar-info-server-btn');
    const popup = siteData.popupAnnouncement;
    const hasContent = Boolean(popup && popup.active && (String(popup.title || '').trim() || String(popup.message || '').trim()));

    if (infoBtn) {
      infoBtn.classList.toggle('hidden', !hasContent);
      infoBtn.classList.toggle('inline-flex', hasContent);
      if (!infoBtn.dataset.bound) {
        infoBtn.dataset.bound = '1';
        infoBtn.addEventListener('click', () => openPopupAnnouncementModal(true));
      }
    }
    if (!modal || !hasContent) return null;

    const badgeEl = $('popup-ann-modal-badge');
    const titleEl = $('popup-ann-modal-title');
    const msgEl = $('popup-ann-modal-message');
    const ctaEl = $('popup-ann-modal-cta');
    const bannerWrap = $('popup-ann-modal-banner-wrap');
    const bannerImg = $('popup-ann-modal-banner-img');
    const safeBanner = safeMediaUrl(popup.banner_url || popup.imageUrl || popup.image_url, '');
    if (bannerWrap && bannerImg) {
      if (safeBanner) {
        bannerImg.src = safeBanner;
        bannerImg.alt = popup.title || 'Banner Pengumuman Kota';
        bannerWrap.setAttribute('data-lightbox-src', safeBanner);
        bannerWrap.setAttribute('data-lightbox-title', popup.title || 'Pengumuman Kota');
        bannerWrap.setAttribute('data-lightbox-caption', popup.badge || 'PENGUMUMAN PENTING');
        bannerWrap.classList.remove('hidden');
      } else {
        bannerWrap.removeAttribute('data-lightbox-src');
        bannerWrap.classList.add('hidden');
      }
    }
    if (badgeEl) badgeEl.textContent = popup.badge || 'PENGUMUMAN PENTING';
    if (titleEl) titleEl.textContent = sanitizeLegacyIpText(popup.title || 'Pengumuman LogHorizon City');
    if (msgEl) msgEl.textContent = sanitizeLegacyIpText(popup.message || '');
    if (ctaEl) {
      const ctaText = String(popup.ctaText || '').trim();
      const rawCtaUrl = String(popup.ctaUrl || '').trim();
      const isDiscordCta = rawCtaUrl.toLowerCase() === 'discord' || /discord\.(?:gg|com\/invite)/i.test(rawCtaUrl);
      const ctaUrl = isDiscordCta ? getGlobalDiscordUrl() : safeLinkUrl(rawCtaUrl, '');
      if (ctaText && ctaUrl && ctaUrl !== '#') {
        ctaEl.textContent = ctaText;
        ctaEl.href = ctaUrl;
        ctaEl.classList.toggle('discord-link', isDiscordCta);
        if (/^https?:/i.test(ctaUrl) && !resolvePopupInternalSectionId(ctaUrl)) {
          ctaEl.target = '_blank';
          ctaEl.rel = 'noopener noreferrer';
        } else {
          ctaEl.removeAttribute('target');
          ctaEl.removeAttribute('rel');
        }
        ctaEl.classList.remove('hidden');
      } else {
        ctaEl.classList.add('hidden');
      }
    }

    const announcementVersionKey = `${popup.version || 1}:${String(popup.title || '').trim()}:${String(popup.message || '').trim()}:${safeBanner}`;
    modal.dataset.versionKey = announcementVersionKey;
    if (!modal.dataset.bound) {
      modal.dataset.bound = '1';
      $('close-popup-ann-btn')?.addEventListener('click', () => closePopupAnnouncementModal());
      $('dismiss-popup-ann-btn')?.addEventListener('click', () => closePopupAnnouncementModal());
      $('never-show-popup-ann-btn')?.addEventListener('click', () => closePopupAnnouncementModal({ forever: true }));
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          closePopupAnnouncementModal();
          return;
        }
        const trigger = e.target.closest('a[href], [data-popup-target]');
        if (!trigger || !modal.contains(trigger)) return;
        const rawTarget = trigger.getAttribute('data-popup-target') || trigger.getAttribute('href') || '';
        const sectionId = resolvePopupInternalSectionId(rawTarget);
        if (sectionId) {
          e.preventDefault();
          closePopupAnnouncementModal();
          requestAnimationFrame(() => {
            const targetEl = $(sectionId);
            if (targetEl) {
              targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
              updateActiveNav(sectionId);
              try { history.replaceState(null, '', `#${sectionId}`); } catch {}
            }
          });
          return;
        }
        if (rawTarget && rawTarget !== '#') {
          closePopupAnnouncementModal();
        }
      });
    }
    return announcementVersionKey;
  }

  function openPopupAnnouncementModal(manual = false) {
    const modal = $('server-announcement-modal');
    const versionKey = populateAndBindPopupAnnouncement();
    if (!modal || !versionKey) return;

    if (!manual) {
      if (userProfile && userProfile.notify_popup === false) return;
      if (sessionClosedPopupVersions.has(versionKey)) return;
      try {
        if (localStorage.getItem('lh_dismissed_popup_v') === versionKey) return;
        if (sessionStorage.getItem('lh_session_closed_popup_v') === versionKey) return;
      } catch {}
    }

    showModalEl(modal);
  }

  function maybeShowPopupAnnouncement() {
    openPopupAnnouncementModal(false);
  }

  function initCommandPalette() {
    const modal = $('command-palette-modal');
    const input = $('cmdk-input');
    const resultsEl = $('cmdk-results');
    if (!modal || !input || !resultsEl) return;

    let flatItems = [];
    let selectedIndex = 0;
    let lastTriggerEl = null;

    const scrollToSection = (sectionId) => {
      const target = $(sectionId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        updateActiveNav(sectionId);
      }
    };

    const getPaletteItems = () => {
      const gs = getGlobalSettings();
      const ipPort = gs.serverIp;
      const safeIp = /^[a-z0-9.-]+:\d{1,5}$/i.test(ipPort) ? ipPort : '82.25.36.26:7035';
      const dUrl = gs.discordInviteUrl;

      const items = [
        {
          id: 'act-copy-ip',
          group: 'Aksi Cepat Warga',
          title: `Salin IP Server (${safeIp})`,
          subtitle: 'Salin alamat IP SA-MP ke clipboard',
          badge: 'IP',
          keywords: 'copy ip address server connect samp',
          run: () => copyText(safeIp, 'IP Server berhasil disalin!'),
        },
        {
          id: 'act-direct-connect',
          group: 'Aksi Cepat Warga',
          title: 'Quick Connect SA-MP',
          subtitle: `Buka launcher ke samp://${safeIp}`,
          badge: 'SA-MP',
          keywords: 'play main connect launcher samp',
          run: () => { window.location.href = `samp://${safeIp}`; },
        },
        {
          id: 'act-profile',
          group: 'Aksi Cepat Warga',
          title: userSession?.discordUser?.id ? 'Buka Citizen Hub & Profil Akun' : 'Login Discord Warga',
          subtitle: userSession?.discordUser?.id ? 'Kelola identitas UCP/IC, privasi Anonymous Sultan, order, & tiket bug' : 'Masuk dengan akun Discord resmi',
          badge: 'Akun',
          keywords: 'profil profile settings pengaturan akun ucp ic donasi login citizen hub',
          run: () => {
            if (userSession?.discordUser?.id) openCitizenHub('identity');
            else window.location.href = '/api/auth/discord';
          },
        },
        {
          id: 'act-lhnews',
          group: 'Aksi Cepat Warga',
          title: 'Buka Koran Digital LHNews',
          subtitle: 'Baca berita kota, kriminal kepolisian, otomotif & hiburan warga',
          badge: 'LHNews',
          keywords: 'lhnews berita koran artikel breaking news jurnalis',
          run: () => {
            window.location.href = '/news';
          },
        },
        {
          id: 'act-ai',
          group: 'Aksi Cepat Warga',
          title: 'Tanya LogHorizon AI Guide',
          subtitle: 'Tanyakan cara daftar UCP, starterpack, atau fraksi',
          badge: 'AI',
          keywords: 'tanya ai bantuan bot guide starterpack',
          run: () => {
            const win = $('ai-chat-window');
            if (win) {
              win.classList.remove('hidden');
              $('ai-chat-input')?.focus();
            }
          },
        },
        {
          id: 'act-discord',
          group: 'Aksi Cepat Warga',
          title: 'Gabung Server Discord Resmi',
          subtitle: 'Pusat komunitas, UCP, dan tiket whitelist',
          badge: 'Discord',
          keywords: 'discord server tiket whitelist komunitas',
          run: () => window.open(dUrl, '_blank', 'noopener,noreferrer'),
        },
        {
          id: 'act-update-kota',
          group: 'Aksi Cepat Warga',
          title: 'Update Kota (Catatan Pembaruan)',
          subtitle: 'Lihat changelog terbaru server, portal, bug fix, & event',
          badge: 'Update',
          keywords: 'update kota changelog pembaruan patch notes versi terbaru',
          run: () => scrollToSection('update'),
        },
        {
          id: 'act-bug-report',
          group: 'Aksi Cepat Warga',
          title: 'Lapor Bug & Kendala (Web / In-Game)',
          subtitle: 'Buat tiket laporan baru atau cek tanggapan staff',
          badge: 'Tiket',
          keywords: 'lapor bug report tiket error kendala bantuan dev',
          run: () => openBugReportModal('create'),
        },
      ];

      if (siteData.popupAnnouncement?.active && (siteData.popupAnnouncement?.title || siteData.popupAnnouncement?.message)) {
        items.push({
          id: 'act-announcement',
          group: 'Aksi Cepat Warga',
          title: 'Lihat Pengumuman Server Terbaru',
          subtitle: siteData.popupAnnouncement.title || 'Info kota terbaru',
          badge: 'Info',
          keywords: 'pengumuman info announcement event',
          run: () => openPopupAnnouncementModal(true),
        });
      }

      if (userSession?.canAccessAdminPanel) {
        items.push({
          id: 'act-admin',
          group: 'Aksi Cepat Warga',
          title: 'Buka Admin Panel CMS',
          subtitle: 'Kelola katalog, 11 fraksi, staff & izin panel, laporan bug, & AI Copilot',
          badge: 'Admin',
          keywords: 'admin panel dashboard cms staff copilot bug',
          run: () => { window.location.href = '/admin'; },
        });
      }
      if (userSession?.canAccessStaffPanel || userSession?.canAccessAdminPanel || userSession?.isStaff) {
        items.push({
          id: 'act-staff',
          group: 'Aksi Cepat Warga',
          title: 'Buka Staff Panel',
          subtitle: 'Tangani tiket bug, status rekrutmen 11 faction, update & FAQ warga',
          badge: 'Staff',
          keywords: 'staff panel tiket bug faction ucp warga',
          run: () => { window.location.href = '/staff'; },
        });
      }

      const pages = [
        ['beranda', 'Beranda & Status Server', 'Status live pemain, ping, dan tombol connect', 'beranda home awal status'],
        ['update', 'Catatan Pembaruan Kota', 'Timeline update server, portal, bug fix, & event', 'update changelog pembaruan patch notes versi'],
        ['cara-main', 'Cara Main & Download Launcher', '4 langkah gabung + download PC & Android', 'cara main download launcher ucp'],
        ['spesifikasi', 'Spesifikasi PC & Android', 'Kebutuhan perangkat untuk bermain SA-MP', 'spec spesifikasi pc android ram'],
        ['peraturan', 'Peraturan Kota & Kamus RP', 'City rules, kriminal, dan istilah RDM/VDM/MG/PG', 'peraturan rules kamus rdm vdm mg pg'],
        ['hall-of-fame', 'Leaderboard Top Spender', 'Podium donatur bulanan dan sepanjang masa', 'leaderboard top spender podium sultan'],
        ['donasi', 'Katalog Donasi Kendaraan', 'Daftar 44 kendaraan eksklusif dan slot tersedia', 'donasi katalog mobil motor pesawat kapal'],
        ['fraksi', '11 Fraksi & Bisnis Whitelist', 'Daftar instansi resmi & Open Import Badside', 'fraksi faction instansi bisnis badside loker'],
        ['galeri', 'Galeri Suasana Kota', 'Cuplikan distrik utama LogHorizon City', 'galeri foto showcase kota'],
        ['faq', 'Pertanyaan Umum (FAQ)', 'Jawaban cepat seputar voice chat & Android', 'faq tanya jawab voice'],
        ['tim', 'Tim Pengelola & Staff', 'Founder, Developer, Admin, Helper, Streamer', 'tim staff founder developer admin helper'],
      ];
      for (const [id, title, subtitle, keywords] of pages) {
        items.push({
          id: `nav-${id}`,
          group: 'Navigasi Halaman',
          title,
          subtitle,
          badge: 'Bagian',
          keywords,
          run: () => scrollToSection(id),
        });
      }

      for (const f of (siteData.factions || [])) {
        if (!f?.name) continue;
        items.push({
          id: `fac-${f.id || f.name}`,
          group: '11 Fraksi Whitelist',
          title: f.name,
          subtitle: `${f.category || 'Instansi'} • ${f.status || 'Open Recruitment'}`,
          badge: f.status === 'Tutup' ? 'Tutup' : 'Open',
          keywords: `${f.category || ''} ${f.description || ''} fraksi faction`,
          run: () => scrollToSection('karir'),
        });
      }

      for (const v of (siteData.vehicles || [])) {
        if (!v?.name) continue;
        const slotMax = getVehicleMaxSlots(v);
        const slotTxt = slotMax <= 0 ? 'Unlimited' : `${v.sold || 0}/${slotMax} Slot`;
      const cmdkPricing = resolveVehPricing(v);
      const isCmdkProp = v.category === 'Rumah / Properti';
      const cmdkPromo = cmdkPricing.isDiscountActive && cmdkPricing.promoBadge ? ` • ${cmdkPricing.promoBadge}` : '';
        items.push({
          id: `veh-${v.id || v.modelId}`,
          group: isCmdkProp ? 'Properti & Rumah' : 'Katalog Kendaraan',
          title: v.name,
          subtitle: `${v.category} • ${formatRp(cmdkPricing.effectivePrice)}${cmdkPromo} • ${slotTxt}`,
          badge: isCmdkProp ? 'PROPERTI' : `ID ${v.modelId}`,
          keywords: `${v.category || ''} ${v.description || ''} ${isCmdkProp ? 'rumah properti high class lelang promo' : 'kendaraan mobil'} donasi`,
          run: () => {
            const catInput = $('catalog-search');
            if (catInput) {
              catInput.value = v.name;
              searchQuery = v.name;
              activeCategory = 'Semua';
              document.querySelectorAll('.filter-btn').forEach((b) => {
                const isAll = b.getAttribute('data-filter') === 'Semua';
                b.classList.toggle('active', isAll);
                b.classList.toggle('text-zinc-300', !isAll);
              });
              renderVehicles();
            }
            scrollToSection('donasi');
          },
        });
      }

      for (const u of getSortedServerUpdates().slice(0, 8)) {
        if (!u?.title) continue;
        items.push({
          id: `upd-${u.id || u.version}`,
          group: 'Update Kota Terbaru',
          title: `${u.version ? `${u.version} — ` : ''}${u.title}`,
          subtitle: `${u.category || 'Update'} • ${(u.highlights || [])[0] || ''}`,
          badge: u.is_pinned ? 'Pinned' : 'Update',
          keywords: `${u.version || ''} ${u.category || ''} ${(u.highlights || []).join(' ')} update changelog pembaruan`,
          run: () => scrollToSection('update'),
        });
      }

      return items;
    };

    const scoreMatch = (query, item) => {
      if (!query) return 1;
      const q = query.toLowerCase().trim();
      const title = item.title.toLowerCase();
      const sub = (item.subtitle || '').toLowerCase();
      const hay = `${title} ${sub} ${(item.keywords || '').toLowerCase()}`;
      if (title === q) return 100;
      if (title.startsWith(q)) return 80;
      if (title.includes(q)) return 65;
      if (hay.includes(q)) return 45;
      let qi = 0;
      for (let i = 0; i < hay.length && qi < q.length; i++) {
        if (hay[i] === q[qi]) qi++;
      }
      return qi === q.length ? 20 : 0;
    };

    const updateSelection = (nextIdx) => {
      if (flatItems.length === 0) {
        input.removeAttribute('aria-activedescendant');
        return;
      }
      selectedIndex = ((nextIdx % flatItems.length) + flatItems.length) % flatItems.length;
      const optionEls = resultsEl.querySelectorAll('[role="option"]');
      optionEls.forEach((el, idx) => {
        const isSel = idx === selectedIndex;
        el.setAttribute('aria-selected', isSel ? 'true' : 'false');
        if (isSel) {
          input.setAttribute('aria-activedescendant', el.id);
          el.scrollIntoView({ block: 'nearest' });
        }
      });
    };

    const renderResults = (query = '') => {
      const all = getPaletteItems();
      const scored = all
        .map((item) => ({ item, score: scoreMatch(query, item) }))
        .filter((x) => x.score > 0);
      if (query.trim()) scored.sort((a, b) => b.score - a.score);

      const limited = query.trim()
        ? scored.slice(0, 18).map((x) => x.item)
        : [
            ...all.filter((x) => x.group === 'Aksi Cepat Warga'),
            ...all.filter((x) => x.group === 'Navigasi Halaman'),
            ...all.filter((x) => x.group === '11 Fraksi Whitelist').slice(0, 4),
          ];

      flatItems = limited;
      selectedIndex = 0;

      if (limited.length === 0) {
        resultsEl.innerHTML = `<div class="p-6 text-center text-xs text-zinc-400">Tidak ada hasil untuk "<span class="text-white font-semibold">${escapeHtml(query)}</span>". Coba kata kunci lain seperti <span class="text-indigo-300">Bullet</span>, <span class="text-indigo-300">Kepolisian</span>, atau <span class="text-indigo-300">Salin IP</span>.</div>`;
        input.removeAttribute('aria-activedescendant');
        return;
      }

      const grouped = new Map();
      limited.forEach((item, idx) => {
        if (!grouped.has(item.group)) grouped.set(item.group, []);
        grouped.get(item.group).push({ item, idx });
      });

      resultsEl.innerHTML = Array.from(grouped.entries())
        .map(([groupName, entries]) => `
          <div>
            <div class="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">${escapeHtml(groupName)}</div>
            <div class="space-y-1">
              ${entries.map(({ item, idx }) => `
                <button
                  type="button"
                  id="cmdk-opt-${idx}"
                  role="option"
                  data-cmdk-idx="${idx}"
                  aria-selected="${idx === 0 ? 'true' : 'false'}"
                  class="cmdk-item w-full text-left px-3 py-2.5 rounded-xl border border-transparent hover:bg-white/[0.06] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div class="min-w-0">
                    <div class="text-xs sm:text-sm font-semibold text-white truncate">${escapeHtml(item.title)}</div>
                    <div class="text-[11px] text-zinc-400 truncate">${escapeHtml(item.subtitle || '')}</div>
                  </div>
                  <span class="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-[10px] font-mono text-indigo-200 shrink-0">${escapeHtml(item.badge || '')}</span>
                </button>
              `).join('')}
            </div>
          </div>
        `).join('');

      resultsEl.querySelectorAll('[data-cmdk-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-cmdk-idx'));
          const chosen = flatItems[idx];
          if (!chosen) return;
          closePalette();
          safeRun(chosen.run);
        });
      });

      updateSelection(0);
    };

    const openPalette = () => {
      if (modal.classList.contains('open')) return;
      lastTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      input.value = '';
      renderResults('');
      showModalEl(modal);
      input.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(() => input.focus());
    };

    const closePalette = () => {
      if (!modal.classList.contains('open')) return;
      hideModalEl(modal);
      input.setAttribute('aria-expanded', 'false');
      if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
        lastTriggerEl.focus();
      }
      lastTriggerEl = null;
    };

    $('navbar-cmdk-btn')?.addEventListener('click', openPalette);
    $('cmdk-close-btn')?.addEventListener('click', closePalette);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closePalette();
    });

    input.addEventListener('input', () => renderResults(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        updateSelection(selectedIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        updateSelection(selectedIndex - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = flatItems[selectedIndex];
        if (chosen) {
          closePalette();
          safeRun(chosen.run);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closePalette();
      }
    });

    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (modal.classList.contains('open')) closePalette();
        else openPalette();
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        const isEditable = tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable;
        if (!isEditable && !modal.classList.contains('open')) {
          e.preventDefault();
          openPalette();
        }
      }
    });
  }

  // =========================================================================
  // PUSAT LAPORAN & BUG TRACKER WARGA
  // =========================================================================
  function getBugStatusMeta(status) {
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
        return { label: 'Terbuka (OPEN)', cls: 'bg-violet-500/15 text-violet-300 border-violet-400/35' };
    }
  }

  function switchBugModalTab(tabId) {
    const active = tabId === 'history' ? 'history' : 'create';
    const loggedIn = Boolean(userSession?.discordUser?.id);
    document.querySelectorAll('.bug-modal-tab-btn').forEach((btn) => {
      const sel = btn.getAttribute('data-bug-tab') === active;
      btn.setAttribute('aria-selected', sel ? 'true' : 'false');
      btn.classList.toggle('bg-indigo-600/25', sel);
      btn.classList.toggle('border-indigo-400/40', sel);
      btn.classList.toggle('text-white', sel);
      btn.classList.toggle('font-bold', sel);
      btn.classList.toggle('border-transparent', !sel);
      btn.classList.toggle('text-zinc-400', !sel);
    });
    $('bug-report-form')?.classList.toggle('hidden', !loggedIn || active !== 'create');
    $('bug-history-panel')?.classList.toggle('hidden', !loggedIn || active !== 'history');
    if (loggedIn && active === 'history') {
      loadMyBugReports();
    }
  }

  async function openBugReportModal(initialTab = 'create') {
    await openCitizenHub('tickets', initialTab);
  }

  async function loadMyBugReports() {
    const listEl = $('my-bug-reports-list');
    if (!listEl || !userSession?.discordUser?.id) return;
    listEl.innerHTML = '<div class="text-center py-8 text-xs text-zinc-400">Memuat tiket laporan Anda...</div>';
    try {
      const res = await fetch('/api/bug-reports', { credentials: 'include', cache: 'no-store' });
      const parsed = window.LHShared?.safeParseResponse
        ? await window.LHShared.safeParseResponse(res)
        : { data: await res.json().catch(() => ({})) };
      const data = parsed.data;
      if (!res.ok || !data?.success) throw new Error(data?.message || data?.error || 'Gagal memuat tiket.');
      const reports = Array.isArray(data.reports) ? data.reports : [];
      if (reports.length === 0) {
        listEl.innerHTML = '<div class="rounded-xl bg-[#0b0b10] border border-white/10 p-6 text-center text-xs text-zinc-400">Belum ada laporan bug yang dikirim. Gunakan tab <strong class="text-white">Buat Laporan Baru</strong> untuk membuat tiket pertama.</div>';
        return;
      }
      listEl.innerHTML = reports.map((r) => {
        const st = getBugStatusMeta(r.status);
        const replies = Array.isArray(r.replies) ? r.replies : [];
        const repliesHtml = replies.length
          ? `<div class="mt-3 pt-3 border-t border-white/10 space-y-2">
              <div class="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Thread Tanggapan (${replies.length})</div>
              ${replies.map((rep) => {
                const isFounderReply = Boolean(rep.is_founder);
                const cardCls = isFounderReply
                  ? 'founder-card-surface border border-violet-400/50'
                  : rep.is_staff
                    ? 'bg-indigo-950/35 border border-indigo-500/30'
                    : 'bg-black/40 border border-white/10';
                const rolePill = isFounderReply
                  ? '<span class="founder-badge-pill inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider">👑 FOUNDER / OWNER</span>'
                  : rep.is_staff
                    ? `<span class="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-[9px] font-bold uppercase text-indigo-200">${escapeHtml(rep.sender_role || 'Staff')}</span>`
                    : '<span class="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[9px] font-semibold uppercase text-zinc-400">Warga</span>';
                const attachHtml = rep.attachment_url
                  ? `<div class="mt-2"><button type="button" data-lb-media="${escapeHtml(rep.attachment_url)}" class="citizen-lb-btn inline-block rounded-lg overflow-hidden border border-white/15 bg-black/50 cursor-zoom-in"><img src="${escapeHtml(safeMediaUrl(rep.attachment_url))}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" loading="lazy" decoding="async" alt="Lampiran Balasan" class="h-20 w-auto object-cover" /></button></div>`
                  : '';
                return `
                  <div class="rounded-xl p-2.5 text-xs ${cardCls}">
                    <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <div class="flex items-center gap-1.5 min-w-0">
                        ${isFounderReply ? crownSvg('w-3.5 h-3.5') : ''}
                        <span class="font-bold truncate ${isFounderReply ? 'founder-name-gold' : 'text-white'}">${escapeHtml(rep.sender_name || 'User')}</span>
                        ${rolePill}
                      </div>
                      <span class="text-[10px] text-zinc-500 font-mono">${escapeHtml(formatDateShortId(rep.created_at))}</span>
                    </div>
                    <p class="text-zinc-200 whitespace-pre-line leading-relaxed">${escapeHtml(rep.message)}</p>
                    ${attachHtml}
                  </div>`;
              }).join('')}
            </div>`
          : '<div class="mt-2 text-[11px] text-zinc-500 italic">Menunggu tanggapan awal dari Staff / Helper.</div>';
        const evidenceHtml = r.evidence_url
          ? (window.LHShared?.isImageUrl && window.LHShared.isImageUrl(r.evidence_url)
            ? `<div class="pt-1 flex flex-wrap items-center gap-2"><button type="button" data-lb-media="${escapeHtml(r.evidence_url)}" class="citizen-lb-btn rounded-xl overflow-hidden border border-white/15 bg-zinc-900 cursor-zoom-in inline-flex flex-col"><img src="${escapeHtml(safeMediaUrl(r.evidence_url))}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" loading="lazy" decoding="async" alt="Bukti" class="h-20 w-auto object-cover" /><span class="text-[10px] text-zinc-300 bg-black/75 px-2 py-0.5">Perbesar Bukti</span></button></div>`
            : `<div><a href="${escapeHtml(safeLinkUrl(r.evidence_url, '#'))}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 underline">Lihat Link Bukti ↗</a></div>`)
          : '';
        const handlerBadgeHtml = window.LHShared?.renderHandlerBadgeHtml
          ? `<div class="pt-1 flex flex-wrap items-center gap-1.5"><span class="text-[11px] text-zinc-400 font-medium">Ditangani oleh:</span>${window.LHShared.renderHandlerBadgeHtml(r)}</div>`
          : (r.handled_by_name ? `<div class="text-[11px] text-emerald-300">Ditangani oleh: <span class="font-semibold">${escapeHtml(r.handled_by_name)}</span></div>` : '');
        return `
          <div class="rounded-xl bg-[#0b0b10] border border-white/10 p-4 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 font-mono text-[11px] font-bold text-indigo-200">${escapeHtml(r.ticket_code)}</span>
                <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${st.cls}">${escapeHtml(st.label)}</span>
                <span class="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] text-zinc-300">${escapeHtml(r.category)}</span>
              </div>
              <span class="text-[10px] font-mono text-zinc-400">${escapeHtml(formatDateShortId(r.created_at))}</span>
            </div>
            <h4 class="font-bold text-sm text-white">${escapeHtml(r.title)}</h4>
            <p class="text-xs text-zinc-400 whitespace-pre-line leading-relaxed">${escapeHtml(r.description)}</p>
            ${evidenceHtml}
            ${handlerBadgeHtml}
            ${repliesHtml}
            <form class="citizen-bug-reply-form mt-3 space-y-2" data-report-id="${r.id}">
              <input type="hidden" class="citizen-reply-attachment" value="" />
              <div class="flex flex-wrap items-center gap-2">
                <input type="text" required minlength="2" maxlength="1000" placeholder="Tambah info, balas, atau Ctrl+V screenshot..." class="citizen-reply-text flex-1 min-w-[180px] px-3 py-2 rounded-xl bg-[#111116] border border-white/10 focus:border-indigo-500 focus:outline-none text-xs text-white" />
                <label class="min-h-[34px] px-2.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[11px] font-semibold text-zinc-200 cursor-pointer shrink-0 inline-flex items-center gap-1">
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="citizen-reply-file hidden" />
                  <span>Foto</span>
                </label>
                <button type="submit" class="min-h-[34px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shrink-0 cursor-pointer">Balas</button>
              </div>
              <div class="citizen-reply-attach-status hidden text-[11px] text-emerald-300"></div>
            </form>
          </div>`;
      }).join('');

      listEl.querySelectorAll('.citizen-lb-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const url = btn.getAttribute('data-lb-media');
          if (url && typeof window.openLightboxMedia === 'function') {
            window.openLightboxMedia(url, 'Bukti Lampiran Laporan');
          }
        });
      });

      listEl.querySelectorAll('.citizen-bug-reply-form').forEach((form) => {
        const fileInp = form.querySelector('.citizen-reply-file');
        const attInp = form.querySelector('.citizen-reply-attachment');
        const statusEl = form.querySelector('.citizen-reply-attach-status');
        const uploadReplyImg = async (file) => {
          if (!file || !window.LHShared?.uploadCompressedImage) return;
          if (statusEl) {
            statusEl.textContent = 'Mengompres & mengunggah lampiran...';
            statusEl.className = 'citizen-reply-attach-status text-[11px] text-violet-300';
            statusEl.classList.remove('hidden');
          }
          try {
            const up = await window.LHShared.uploadCompressedImage(file);
            if (attInp) attInp.value = up.url;
            if (statusEl) {
              statusEl.textContent = 'Lampiran foto siap dikirim bersama balasan.';
              statusEl.className = 'citizen-reply-attach-status text-[11px] text-emerald-300';
            }
          } catch (err) {
            if (statusEl) {
              statusEl.textContent = err?.message || 'Gagal mengunggah foto.';
              statusEl.className = 'citizen-reply-attach-status text-[11px] text-rose-300';
            }
          }
        };
        fileInp?.addEventListener('change', () => {
          const f = fileInp.files?.[0];
          if (f) uploadReplyImg(f);
        });
        form.addEventListener('paste', (ev) => {
          const items = ev.clipboardData?.items;
          if (!items) return;
          for (const item of items) {
            if (item.kind === 'file' && String(item.type || '').startsWith('image/')) {
              const blob = item.getAsFile();
              if (blob) {
                ev.preventDefault();
                uploadReplyImg(blob);
                break;
              }
            }
          }
        });
        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const reportId = Number(form.getAttribute('data-report-id'));
          const inp = form.querySelector('.citizen-reply-text');
          const btn = form.querySelector('button[type="submit"]');
          const msg = inp?.value.trim() || '';
          const att = attInp?.value.trim() || '';
          if (msg.length < 2) return;
          if (btn) btn.disabled = true;
          try {
            const resReply = await fetch('/api/bug-reports', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'reply', report_id: reportId, message: msg, attachment_url: att }),
            });
            const repParsed = window.LHShared?.safeParseResponse
              ? await window.LHShared.safeParseResponse(resReply)
              : { data: await resReply.json().catch(() => ({})) };
            const repJson = repParsed.data;
            if (!resReply.ok || !repJson?.success) throw new Error(repJson?.message || repJson?.error || 'Gagal mengirim balasan.');
            showToast('Balasan terkirim ke tiket.');
            await loadMyBugReports();
          } catch (err) {
            showToast(err?.message || 'Gagal mengirim balasan.');
          } finally {
            if (btn) btn.disabled = false;
          }
        });
      });
    } catch (err) {
      listEl.innerHTML = `<div class="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 text-xs text-rose-300">${escapeHtml(err?.message || 'Gagal memuat tiket laporan.')}</div>`;
    }
  }

  function initBugReportModal() {
    const modal = $('citizen-hub-modal');
    if (!modal) return;
    window.openLightboxMedia = function openPublicLightboxMedia(url, title = 'Lampiran Bukti Foto', caption = 'Klik di luar atau tombol X untuk menutup preview') {
      const lb = $('gallery-lightbox-modal');
      const img = $('gallery-lightbox-img');
      if (!lb) return;
      if (img) {
        const resolved = window.LHShared?.safeEvidenceImageUrl
          ? window.LHShared.safeEvidenceImageUrl(url, FALLBACK_IMG)
          : safeMediaUrl(url, FALLBACK_IMG);
        img.onerror = () => {
          img.onerror = null;
          img.src = FALLBACK_IMG;
        };
        img.src = resolved;
      }
      if ($('gallery-lightbox-title')) $('gallery-lightbox-title').textContent = title || 'Preview Media';
      if ($('gallery-lightbox-caption')) $('gallery-lightbox-caption').textContent = caption || 'Klik di luar atau tombol X untuk menutup preview';
      showModalEl(lb);
    };
    if (!document.body.dataset.lhLightboxBound) {
      document.body.dataset.lhLightboxBound = '1';
      document.addEventListener('click', (e) => {
        const trigger = e.target.closest?.('[data-lightbox-src]');
        if (!trigger) return;
        const src = trigger.getAttribute('data-lightbox-src');
        if (!src) return;
        window.openLightboxMedia(
          src,
          trigger.getAttribute('data-lightbox-title') || 'Preview Media Kota',
          trigger.getAttribute('data-lightbox-caption') || 'Klik di luar atau tombol X untuk menutup preview'
        );
      });
    }
    const evidenceUploader = window.LHShared?.mountImageUploader
      ? window.LHShared.mountImageUploader($('bug-evidence-uploader'), {
          inputEl: '#bug-evidence',
          urlContainerEl: '#bug-evidence-url-wrap',
          pasteTarget: '#citizen-hub-modal',
          allowPaste: true,
          label: 'Upload Foto Bukti (Auto-Kompres)',
          hint: 'Drag & drop, pilih foto, atau tekan Ctrl+V paste screenshot langsung di sini',
        })
      : null;
    modal.querySelectorAll('.bug-modal-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchBugModalTab(btn.getAttribute('data-bug-tab') || 'create'));
    });

    $('nav-open-bug-report')?.addEventListener('click', () => openBugReportModal('create'));
    $('mobile-open-bug-report')?.addEventListener('click', () => openBugReportModal('create'));
    $('footer-open-bug-report')?.addEventListener('click', () => openBugReportModal('create'));
    $('faq-bug-report-btn')?.addEventListener('click', () => openBugReportModal('create'));

    $('bug-report-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('bug-form-error');
      const submitBtn = $('bug-submit-btn');
      if (errEl) errEl.classList.add('hidden');
      const payload = {
        category: $('bug-category')?.value || 'Bug In-Game / Server',
        priority: $('bug-priority')?.value || 'Normal',
        ucp_name: $('bug-ucp')?.value.trim() || '',
        character_name: $('bug-ic')?.value.trim() || '',
        title: $('bug-title')?.value.trim() || '',
        description: $('bug-desc')?.value.trim() || '',
        evidence_url: $('bug-evidence')?.value.trim() || '',
      };
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Mengirim...';
      }
      try {
        const res = await fetch('/api/bug-reports', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const parsed = window.LHShared?.safeParseResponse
          ? await window.LHShared.safeParseResponse(res)
          : { data: await res.json().catch(() => ({})) };
        const json = parsed.data;
        if (!res.ok || !json?.success) {
          throw new Error(json?.message || json?.error || 'Gagal mengirim laporan bug.');
        }
        $('bug-title').value = '';
        $('bug-desc').value = '';
        $('bug-evidence').value = '';
        if (evidenceUploader) evidenceUploader.clear();
        showToast(`Tiket ${json.report?.ticket_code || ''} terkirim!`);
        switchBugModalTab('history');
      } catch (err) {
        if (errEl) {
          errEl.textContent = err?.message || 'Gagal mengirim laporan.';
          errEl.classList.remove('hidden');
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Kirim Laporan Bug';
        }
      }
    });
  }

  // =========================================================================
  // 5. OPTIONAL SMART PWA INSTALL PROMPT (NON-INTRUSIVE & DISMISSIBLE)
  // =========================================================================
  const PWA_DISMISSED_KEY = 'lh_pwa_dismissed';
  let deferredInstallPrompt = null;
  let pendingPwaBanner = false;

  function isPwaStandalone() {
    return (
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator.standalone === true
    );
  }

  function detectPwaDevice() {
    const ua = navigator.userAgent || '';
    const isIOS = (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) && !window.MSStream;
    const isAndroid = /Android/i.test(ua);
    return { isIOS, isAndroid };
  }

  function hidePwaBanner(persistDismiss = false) {
    const banner = $('pwa-install-banner');
    if (banner) {
      banner.classList.remove('show');
      banner.setAttribute('aria-hidden', 'true');
      setTimeout(() => {
        if (!banner.classList.contains('show')) {
          banner.hidden = true;
          banner.classList.add('hidden');
        }
      }, 280);
    }
    pendingPwaBanner = false;
    if (persistDismiss) {
      try { localStorage.setItem(PWA_DISMISSED_KEY, '1'); } catch {}
    }
  }

  function showPwaBanner(force = false) {
    const banner = $('pwa-install-banner');
    if (!banner || isPwaStandalone()) return;
    if (!force) {
      try {
        if (localStorage.getItem(PWA_DISMISSED_KEY) === '1') return;
      } catch {}
      if ($('server-announcement-modal')?.classList.contains('open')) {
        pendingPwaBanner = true;
        return;
      }
    }

    const { isIOS, isAndroid } = detectPwaDevice();
    const descEl = $('pwa-install-desc');
    const iosStepsEl = $('pwa-ios-steps');
    const actionBtn = $('pwa-install-action-btn');
    const dismissBtn = $('pwa-dismiss-btn');

    if (isIOS) {
      if (descEl) descEl.textContent = 'Tambahkan portal ke layar utama iPhone / iPad Anda dalam 2 langkah mudah:';
      if (iosStepsEl) {
        iosStepsEl.innerHTML = '<div>1. Ketuk ikon <strong class="text-violet-300">Share</strong> (kotak dengan panah ke atas) di Safari.</div><div>2. Pilih <strong class="text-violet-300">Add to Home Screen</strong> lalu ketuk Tambah.</div>';
        iosStepsEl.classList.remove('hidden');
      }
      actionBtn?.classList.add('hidden');
      if (dismissBtn) dismissBtn.textContent = 'Tutup / Lanjut di Safari';
    } else if (isAndroid) {
      if (descEl) descEl.textContent = 'Pasang di layar utama HP Android untuk akses 1-ketuk (100% opsional).';
      if (iosStepsEl) {
        iosStepsEl.innerHTML = '';
        iosStepsEl.classList.add('hidden');
      }
      actionBtn?.classList.remove('hidden');
      if (actionBtn) actionBtn.textContent = 'Pasang di HP';
      if (dismissBtn) dismissBtn.textContent = 'Lanjut di Browser';
    } else {
      if (descEl) descEl.textContent = 'Pasang sebagai aplikasi ringan di Desktop Anda (opsional, kapan saja bisa dihapus).';
      if (iosStepsEl) {
        iosStepsEl.innerHTML = '';
        iosStepsEl.classList.add('hidden');
      }
      actionBtn?.classList.remove('hidden');
      if (actionBtn) actionBtn.textContent = 'Pasang di Desktop';
      if (dismissBtn) dismissBtn.textContent = 'Lanjut di Browser';
    }

    pendingPwaBanner = false;
    banner.hidden = false;
    banner.classList.remove('hidden');
    banner.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => banner.classList.add('show'));
  }

  function maybeShowDeferredPwaBanner() {
    if (pendingPwaBanner && !$('server-announcement-modal')?.classList.contains('open')) {
      showPwaBanner(false);
    }
  }

  async function triggerPwaInstallAction() {
    const { isIOS } = detectPwaDevice();
    if (isIOS) {
      showPwaBanner(true);
      return;
    }
    if (deferredInstallPrompt) {
      try {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        if (choice?.outcome === 'accepted') {
          hidePwaBanner(false);
          $('footer-install-app-btn')?.classList.add('hidden');
          $('mobile-install-app-btn')?.classList.add('hidden');
          showToast('Aplikasi LogHorizon City siap dipasang!');
          return;
        }
      } catch {}
    } else {
      showToast('Klik ikon Install (+) di address bar / menu browser untuk memasang app.');
    }
  }

  function initPwaSupport() {
    window.LHShared?.registerServiceWorker?.();
    if (isPwaStandalone()) return;

    const { isIOS } = detectPwaDevice();
    const syncOptionalButtons = () => {
      const canOffer = Boolean(deferredInstallPrompt || isIOS || !isPwaStandalone());
      $('footer-install-app-btn')?.classList.toggle('hidden', !canOffer);
      $('mobile-install-app-btn')?.classList.toggle('hidden', !canOffer);
    };

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      syncOptionalButtons();
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      hidePwaBanner(false);
      $('footer-install-app-btn')?.classList.add('hidden');
      $('mobile-install-app-btn')?.classList.add('hidden');
    });

    $('pwa-install-action-btn')?.addEventListener('click', triggerPwaInstallAction);
    $('pwa-dismiss-btn')?.addEventListener('click', () => hidePwaBanner(true));
    $('pwa-close-btn')?.addEventListener('click', () => hidePwaBanner(true));
    $('footer-install-app-btn')?.addEventListener('click', () => showPwaBanner(true));
    $('mobile-install-app-btn')?.addEventListener('click', () => {
      if ($('mobile-menu')?.classList.contains('translate-x-0')) $('mobile-menu-close')?.click();
      showPwaBanner(true);
    });

    syncOptionalButtons();
    setTimeout(() => showPwaBanner(false), 2500);
  }

  function initScrollReveal() {
    const sections = Array.from(document.querySelectorAll('main > section[id]'));
    if (!sections.length) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reduced || typeof IntersectionObserver === 'undefined') {
      sections.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const pending = new Set();
    const markVisible = (el) => {
      el.classList.add('is-visible');
      pending.delete(el);
    };
    const revealInView = () => {
      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      const docBottom = Math.ceil((window.scrollY || window.pageYOffset || 0) + vh);
      const maxScroll = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
      const nearBottom = maxScroll > 0 && docBottom >= maxScroll - 160;
      for (const el of Array.from(pending)) {
        const rect = el.getBoundingClientRect();
        if (nearBottom || (rect.top <= vh + 120 && rect.bottom >= -120)) {
          markVisible(el);
          observer.unobserve(el);
        }
      }
      if (pending.size === 0) {
        window.removeEventListener('scroll', onScrollReveal);
      }
    };
    let scrollTicking = false;
    const onScrollReveal = () => {
      if (scrollTicking) return;
      scrollTicking = true;
      requestAnimationFrame(() => {
        scrollTicking = false;
        revealInView();
      });
    };
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            markVisible(entry.target);
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '120px 0px 120px 0px', threshold: 0 }
    );
    sections.forEach((el, idx) => {
      if (idx === 0 || el.getBoundingClientRect().top <= (window.innerHeight || 800) + 120) {
        el.classList.add('is-visible');
        return;
      }
      el.classList.add('lh-reveal');
      pending.add(el);
      observer.observe(el);
    });
    if (pending.size > 0) {
      window.addEventListener('scroll', onScrollReveal, { passive: true });
      setTimeout(() => {
        revealInView();
        // Safety fallback so tall sections never remain invisible
        for (const el of Array.from(pending)) {
          if (el.getBoundingClientRect().top <= (window.innerHeight || 800) + 240) {
            markVisible(el);
            observer.unobserve(el);
          }
        }
      }, 1200);
    }
  }

  function init() {
    try {
      if (localStorage.getItem('lh_compact_mobile') === '1') {
        document.body.classList.add('compact-mobile');
      }
    } catch {}
    safeRun(initScrollReveal);
    safeRun(() => window.LHMotion?.attachSpringPress?.(document));
    safeRun(renderAllSections);
    safeRun(initAuthUI);
    safeRun(initBugReportModal);
    safeRun(initNavigation);
    safeRun(initHeroVideo);
    safeRun(initControls);
    safeRun(initCommandPalette);
    safeRun(initAiChat);
    safeRun(initPwaSupport);
    safeRun(() => checkServerStatus());
    setInterval(() => { if (!document.hidden) safeRun(() => checkServerStatus()); }, 20000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) safeRun(() => checkServerStatus());
    });
    safeRun(() => loadAndRenderAllData(false, true));
    if (typeof BroadcastChannel !== 'undefined') {
      new BroadcastChannel('lhcity_cms_sync').addEventListener('message', (e) => {
        if (['CMS_UPDATED', 'NEWS_UPDATED', 'EVENTS_UPDATED', 'cms_updated', 'news_updated', 'events_updated'].includes(e.data?.type)) {
          safeRun(() => loadAndRenderAllData(true, true));
        }
      });
    }
    window.addEventListener('storage', (e) => {
      if (e.key === 'lh_cms_last_published') safeRun(() => loadAndRenderAllData(true, true));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      $('discord-nav-dropdown')?.classList.add('hidden');
      const cmdk = $('command-palette-modal');
      if (cmdk?.classList.contains('open')) {
        $('cmdk-close-btn')?.click();
        return;
      }
      if ($('server-announcement-modal')?.classList.contains('open')) {
        closePopupAnnouncementModal();
      }
      ['order-modal', 'citizen-hub-modal', 'gallery-lightbox-modal'].forEach((id) => {
        const m = $(id);
        if (m?.classList.contains('open')) {
          hideModalEl(m);
        }
      });
      syncBodyModalLock();
      const aiWin = $('ai-chat-window');
      if (aiWin && !aiWin.classList.contains('hidden')) {
        aiWin.classList.add('hidden');
        document.body.classList.remove('ai-chat-open');
      }
      const mobMenu = $('mobile-menu');
      if (mobMenu && !mobMenu.classList.contains('hidden')) $('mobile-menu-close')?.click();
    });
  }

  const initializePage = () => safeRun(init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initializePage);
  else initializePage();
})();
