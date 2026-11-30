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
 * - image    : URL foto kendaraan dari Multi Theft Auto Wiki (otomatis fallback ke ./assets/vehicle-placeholder.svg jika gagal muat)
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
    image: 'https://wiki.multitheftauto.com/images/Vehicle_411.jpg',
  },
  {
    id: 'turismo',
    name: 'Turismo',
    category: 'Super Car',
    price: 320000,
    sold: 0,
    maxSlot: 5,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_451.jpg',
  },
  {
    id: 'bullet',
    name: 'Bullet',
    category: 'Super Car',
    price: 310000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_541.jpg',
  },
  {
    id: 'cheetah',
    name: 'Cheetah',
    category: 'Super Car',
    price: 290000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_415.jpg',
  },
  {
    id: 'banshee',
    name: 'Banshee',
    category: 'Super Car',
    price: 275000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_429.jpg',
  },
  {
    id: 'super-gt',
    name: 'Super GT',
    category: 'Super Car',
    price: 265000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_506.jpg',
  },
  {
    id: 'hotring-racer',
    name: 'Hotring Racer',
    category: 'Super Car',
    price: 300000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_494.jpg',
  },
  {
    id: 'zr-350',
    name: 'ZR-350',
    category: 'Super Car',
    price: 240000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_477.jpg',
  },
  {
    id: 'buffalo',
    name: 'Buffalo',
    category: 'Super Car',
    price: 220000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_402.jpg',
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
    image: 'https://wiki.multitheftauto.com/images/Vehicle_470.jpg',
  },
  {
    id: 'sandking',
    name: 'Sandking',
    category: 'SUV & Offroad',
    price: 250000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_495.jpg',
  },
  {
    id: 'fbi-rancher',
    name: 'FBI Rancher',
    category: 'SUV & Offroad',
    price: 260000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_490.jpg',
  },
  {
    id: 'bf-injection',
    name: 'BF Injection',
    category: 'SUV & Offroad',
    price: 165000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_424.jpg',
  },
  {
    id: 'mesa',
    name: 'Mesa',
    category: 'SUV & Offroad',
    price: 150000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_500.jpg',
  },
  {
    id: 'quadbike',
    name: 'Quadbike',
    category: 'SUV & Offroad',
    price: 115000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_471.jpg',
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
    image: 'https://wiki.multitheftauto.com/images/Vehicle_434.jpg',
  },
  {
    id: 'bloodring-banger',
    name: 'Bloodring Banger',
    category: 'Kendaraan Darat',
    price: 195000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_504.jpg',
  },
  {
    id: 'kart',
    name: 'Kart',
    category: 'Kendaraan Darat',
    price: 120000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_571.jpg',
  },
  {
    id: 'journey',
    name: 'Journey',
    category: 'Kendaraan Darat',
    price: 175000,
    sold: 0,
    maxSlot: 5,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_508.jpg',
  },
  {
    id: 'roadtrain',
    name: 'Roadtrain',
    category: 'Kendaraan Darat',
    price: 225000,
    sold: 0,
    maxSlot: 5,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_515.jpg',
  },
  {
    id: 'taxi',
    name: 'Taxi',
    category: 'Kendaraan Darat',
    price: 130000,
    sold: 0,
    maxSlot: 5,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_420.jpg',
  },
  {
    id: 'club',
    name: 'Club',
    category: 'Kendaraan Darat',
    price: 110000,
    sold: 0,
    maxSlot: null,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_589.jpg',
  },
  {
    id: 'euros',
    name: 'Euros',
    category: 'Kendaraan Darat',
    price: 160000,
    sold: 0,
    maxSlot: null,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_587.jpg',
  },
  {
    id: 'vincent',
    name: 'Vincent',
    category: 'Kendaraan Darat',
    price: 100000,
    sold: 0,
    maxSlot: null,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_540.jpg',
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
    image: 'https://wiki.multitheftauto.com/images/Vehicle_487.jpg',
  },
  {
    id: 'shamal',
    name: 'Shamal',
    category: 'Air Vehicle',
    price: 350000,
    sold: 0,
    maxSlot: 3,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_519.jpg',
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
    image: 'https://wiki.multitheftauto.com/images/Vehicle_454.jpg',
  },
  {
    id: 'speeder',
    name: 'Speeder',
    category: 'Boats',
    price: 135000,
    sold: 0,
    maxSlot: null,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_452.jpg',
  },
  {
    id: 'squalo',
    name: 'Squalo',
    category: 'Boats',
    price: 155000,
    sold: 0,
    maxSlot: null,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_446.jpg',
  },
  {
    id: 'jetmax',
    name: 'Jetmax',
    category: 'Boats',
    price: 170000,
    sold: 0,
    maxSlot: null,
    image: 'https://wiki.multitheftauto.com/images/Vehicle_493.jpg',
  },
];
