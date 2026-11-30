/**
 * LogHorizon City — Data Katalog Kendaraan Donasi
 *
 * Panduan Edit Admin:
 * - id       : ID unik kendaraan (tanpa spasi)
 * - name     : Nama tampilan kendaraan
 * - category : "Super Car" | "SUV & Offroad" | "Kendaraan Darat" | "Air Vehicle" | "Boats"
 * - price    : Harga dalam Rupiah (angka, contoh: 250000)
 * - sold     : Jumlah slot yang sudah terisi (default: 0)
 * - maxSlot  : Kuota maksimal slot (angka, atau null jika Unlimited)
 * - image    : URL foto kendaraan (otomatis fallback ke ./assets/vehicle-placeholder.svg jika gagal muat)
 */

window.VEHICLE_CATALOG = [
  // =========================================================================
  // SUPER CAR
  // =========================================================================
  {
    id: 'infernus',
    name: 'Infernus',
    category: 'Super Car',
    price: 350000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/9/9e/Infernus-GTASA-front.jpg',
  },
  {
    id: 'turismo',
    name: 'Turismo',
    category: 'Super Car',
    price: 320000,
    sold: 0,
    maxSlot: 5,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/7/75/Turismo-GTASA-front.jpg',
  },
  {
    id: 'bullet',
    name: 'Bullet',
    category: 'Super Car',
    price: 310000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/3/3e/Bullet-GTASA-front.jpg',
  },
  {
    id: 'cheetah',
    name: 'Cheetah',
    category: 'Super Car',
    price: 290000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/f/f1/Cheetah-GTASA-front.jpg',
  },
  {
    id: 'banshee',
    name: 'Banshee',
    category: 'Super Car',
    price: 275000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/4/48/Banshee-GTASA-front.jpg',
  },
  {
    id: 'super-gt',
    name: 'Super GT',
    category: 'Super Car',
    price: 265000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/8/87/SuperGT-GTASA-front.jpg',
  },
  {
    id: 'hotring-racer',
    name: 'Hotring Racer',
    category: 'Super Car',
    price: 300000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/4/45/HotringRacer-GTASA-front.jpg',
  },
  {
    id: 'zr-350',
    name: 'ZR-350',
    category: 'Super Car',
    price: 240000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/4/44/ZR-350-GTASA-front.jpg',
  },
  {
    id: 'buffalo',
    name: 'Buffalo',
    category: 'Super Car',
    price: 220000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/1/14/Buffalo-GTASA-front.jpg',
  },

  // =========================================================================
  // SUV & OFFROAD
  // =========================================================================
  {
    id: 'patriot',
    name: 'Patriot',
    category: 'SUV & Offroad',
    price: 230000,
    sold: 0,
    maxSlot: 6,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/9/9f/Patriot-GTASA-front.jpg',
  },
  {
    id: 'sandking',
    name: 'Sandking',
    category: 'SUV & Offroad',
    price: 250000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/9/9a/Sandking-GTASA-front.jpg',
  },
  {
    id: 'fbi-rancher',
    name: 'FBI Rancher',
    category: 'SUV & Offroad',
    price: 260000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/3/3c/FBIRancher-GTASA-front.jpg',
  },
  {
    id: 'bf-injection',
    name: 'BF Injection',
    category: 'SUV & Offroad',
    price: 165000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/5/50/BFInjection-GTASA-front.jpg',
  },
  {
    id: 'mesa',
    name: 'Mesa',
    category: 'SUV & Offroad',
    price: 150000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/6/63/Mesa-GTASA-front.jpg',
  },
  {
    id: 'quadbike',
    name: 'Quadbike',
    category: 'SUV & Offroad',
    price: 115000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/6/67/Quad-GTASA-front.jpg',
  },

  // =========================================================================
  // KENDARAAN DARAT
  // =========================================================================
  {
    id: 'hotknife',
    name: 'Hotknife',
    category: 'Kendaraan Darat',
    price: 210000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/1/12/Hotknife-GTASA-front.jpg',
  },
  {
    id: 'bloodring-banger',
    name: 'Bloodring Banger',
    category: 'Kendaraan Darat',
    price: 195000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/4/4c/BloodringBanger-GTASA-front.jpg',
  },
  {
    id: 'kart',
    name: 'Kart',
    category: 'Kendaraan Darat',
    price: 120000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/d/dc/Kart-GTASA-front.jpg',
  },
  {
    id: 'journey',
    name: 'Journey',
    category: 'Kendaraan Darat',
    price: 175000,
    sold: 0,
    maxSlot: 5,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/0/0a/Journey-GTASA-front.jpg',
  },
  {
    id: 'roadtrain',
    name: 'Roadtrain',
    category: 'Kendaraan Darat',
    price: 225000,
    sold: 0,
    maxSlot: 5,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/4/45/Roadtrain-GTASA-front.jpg',
  },
  {
    id: 'taxi',
    name: 'Taxi',
    category: 'Kendaraan Darat',
    price: 130000,
    sold: 0,
    maxSlot: 5,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/3/3c/Taxi-GTASA-front.jpg',
  },
  {
    id: 'club',
    name: 'Club',
    category: 'Kendaraan Darat',
    price: 110000,
    sold: 0,
    maxSlot: null,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/e/ec/Club-GTASA-front.jpg',
  },
  {
    id: 'euros',
    name: 'Euros',
    category: 'Kendaraan Darat',
    price: 160000,
    sold: 0,
    maxSlot: null,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/e/e1/Euros-GTASA-front.jpg',
  },
  {
    id: 'vincent',
    name: 'Vincent',
    category: 'Kendaraan Darat',
    price: 100000,
    sold: 0,
    maxSlot: null,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/f/f2/Vincent-GTASA-front.jpg',
  },

  // =========================================================================
  // AIR VEHICLE
  // =========================================================================
  {
    id: 'maverick',
    name: 'Maverick',
    category: 'Air Vehicle',
    price: 330000,
    sold: 0,
    maxSlot: 5,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/6/63/Maverick-GTASA-front.jpg',
  },
  {
    id: 'shamal',
    name: 'Shamal',
    category: 'Air Vehicle',
    price: 350000,
    sold: 0,
    maxSlot: 3,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/6/6a/Shamal-GTASA-front.jpg',
  },

  // =========================================================================
  // BOATS (UNLIMITED)
  // =========================================================================
  {
    id: 'tropic',
    name: 'Tropic',
    category: 'Boats',
    price: 145000,
    sold: 0,
    maxSlot: null,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/2/2c/Tropic-GTASA-front.jpg',
  },
  {
    id: 'speeder',
    name: 'Speeder',
    category: 'Boats',
    price: 135000,
    sold: 0,
    maxSlot: null,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/b/b7/Speeder-GTASA-front.jpg',
  },
  {
    id: 'squalo',
    name: 'Squalo',
    category: 'Boats',
    price: 155000,
    sold: 0,
    maxSlot: null,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/c/c8/Squalo-GTASA-front.jpg',
  },
  {
    id: 'jetmax',
    name: 'Jetmax',
    category: 'Boats',
    price: 170000,
    sold: 0,
    maxSlot: null,
    image: 'https://static.wikia.nocookie.net/gtawiki/images/c/c3/Jetmax-GTASA-front.jpg',
  },
];
