/**
 * LogHorizon City — Cloudflare D1 SQL Database Helper
 * Auto-initializes tables one-by-one and seeds initial data from data/site-data.json if empty.
 */

import defaultSiteData from '../data/site-data.json';

export const DEFAULT_DISCORD_INVITE_URL = 'https://discord.gg/XkyGGmVaH3';
const LEGACY_DISCORD_INVITE_URLS = new Set([
  'https://discord.gg/GHypKuzwf',
  'http://discord.gg/GHypKuzwf',
]);

const OFFICIAL_VEHICLES_LIST = Object.freeze(
  Array.isArray(defaultSiteData?.vehicles) ? defaultSiteData.vehicles : []
);
const OFFICIAL_VEHICLES_BY_MODEL_ID = new Map(
  OFFICIAL_VEHICLES_LIST.map((vehicle) => [Number(vehicle.modelId), vehicle])
);
const OFFICIAL_VEHICLES_BY_NAME = new Map(
  OFFICIAL_VEHICLES_LIST.map((vehicle) => [
    String(vehicle.name || '').trim().toLocaleLowerCase('id-ID').replace(/\s+/g, ' '),
    vehicle,
  ])
);
const OFFICIAL_VEHICLES_BY_ID = new Map(
  OFFICIAL_VEHICLES_LIST.map((vehicle) => [
    String(vehicle.id || '').trim().toLocaleLowerCase('id-ID').replace(/\s+/g, ' '),
    vehicle,
  ])
);

export function getDefaultSiteData() {
  return JSON.parse(JSON.stringify(defaultSiteData || {}));
}

export function parseServerIpPort(rawIp, fallbackIp = '82.25.36.26', fallbackPort = 7035) {
  const clean = String(rawIp || '').trim();
  if (!clean) {
    const port = Number(fallbackPort) || 7035;
    return { ip: String(fallbackIp || '82.25.36.26'), port, serverIp: `${fallbackIp || '82.25.36.26'}:${port}` };
  }
  const match = clean.match(/^([a-z0-9.-]{3,100})(?::(\d{1,5}))?$/i);
  if (match) {
    const ip = match[1];
    const portNum = match[2] ? Number(match[2]) : Number(fallbackPort) || 7035;
    const port = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 7035;
    return { ip, port, serverIp: `${ip}:${port}` };
  }
  const port = Number(fallbackPort) || 7035;
  return { ip: String(fallbackIp || '82.25.36.26'), port, serverIp: `${fallbackIp || '82.25.36.26'}:${port}` };
}

export function syncGlobalSettings(siteData, { preferGlobal = false, previousServerIp = '' } = {}) {
  if (!siteData || typeof siteData !== 'object') return siteData;
  const defaults = getDefaultSiteData();
  const defGlobal = defaults.globalSettings || {};
  const existingGlobal = siteData.globalSettings && typeof siteData.globalSettings === 'object' ? siteData.globalSettings : {};
  const srv = siteData.server && typeof siteData.server === 'object' ? siteData.server : {};
  const dl = siteData.downloads && typeof siteData.downloads === 'object' ? siteData.downloads : {};
  const ann = siteData.announcement && typeof siteData.announcement === 'object' ? siteData.announcement : {};
  const cleanChannelId = /^\d{17,20}$/.test(String(existingGlobal.discordUpdateChannelId || '').trim())
    ? String(existingGlobal.discordUpdateChannelId).trim()
    : '1575522888981946473';
  const discordUpdateWebhookUrl = String(existingGlobal.discordUpdateWebhookUrl || '').trim();
  const webhookBugReport = String(existingGlobal.webhookBugReport || '').trim();
  const webhookPromo = String(existingGlobal.webhookPromo || '').trim();

  const serverIpFromSrv = srv.ip ? `${srv.ip}:${srv.port || 7035}` : '';
  const resolvedIp = parseServerIpPort(
    preferGlobal
      ? (existingGlobal.serverIp || serverIpFromSrv || defGlobal.serverIp)
      : (serverIpFromSrv || existingGlobal.serverIp || defGlobal.serverIp),
    srv.ip || '82.25.36.26',
    srv.port || 7035
  );

  const normalizeInvite = (val) => {
    const trimmed = String(val || '').trim();
    if (!trimmed || LEGACY_DISCORD_INVITE_URLS.has(trimmed)) return '';
    return trimmed;
  };
  const globalInvite = normalizeInvite(existingGlobal.discordInviteUrl);
  const srvInvite = normalizeInvite(srv.discordUrl);
  const discordInviteUrl =
    (preferGlobal ? (globalInvite || srvInvite) : (srvInvite || globalInvite)) || DEFAULT_DISCORD_INVITE_URL;

  const serverName =
    String((preferGlobal ? existingGlobal.serverName || srv.name : srv.name || existingGlobal.serverName) || 'LogHorizon City').trim();
  const serverMode =
    String((preferGlobal ? existingGlobal.serverMode || srv.mode : srv.mode || existingGlobal.serverMode) || 'N:RP V0.1.6').trim();
  const heroVideoActive = preferGlobal
    ? (existingGlobal.heroVideoActive !== undefined ? Boolean(existingGlobal.heroVideoActive) : srv.heroVideoActive !== false)
    : (srv.heroVideoActive !== undefined ? Boolean(srv.heroVideoActive) : existingGlobal.heroVideoActive !== false);
  const heroVideoUrl = String(
    (preferGlobal ? existingGlobal.heroVideoUrl ?? srv.heroVideoUrl : srv.heroVideoUrl ?? existingGlobal.heroVideoUrl) ||
      defGlobal.heroVideoUrl ||
      '/assets/bg-hero.mp4'
  ).trim().replace(/^\.\/assets\//, '/assets/');

  const DEFAULT_PC_MEDIAFIRE_URL = 'https://www.mediafire.com/file/qepgvmrnteb6cbs/Bahan_GTA_SAMP_PC_LAPTOP.rar/file';
  const existingDl = existingGlobal.downloadLinks && typeof existingGlobal.downloadLinks === 'object' ? existingGlobal.downloadLinks : {};
  const PLACEHOLDER_DL_RE = /^https?:\/\/(?:www\.)?(?:google\.com|mediafire\.com)\/?$/i;
  const pickDl = (key, fallbackUrl, legacyPattern = null, { preserveEmpty = false } = {}) => {
    const rawPrimary = preferGlobal ? existingDl[key] : dl[key];
    const rawSecondary = preferGlobal ? dl[key] : existingDl[key];
    if (preserveEmpty && rawPrimary === '') return '';
    const candidate = String((rawPrimary !== undefined && rawPrimary !== null && rawPrimary !== '' ? rawPrimary : rawSecondary) || '').trim();
    if (!candidate || candidate === '#') return fallbackUrl;
    if (PLACEHOLDER_DL_RE.test(candidate)) return fallbackUrl;
    if (legacyPattern && legacyPattern.test(candidate)) return fallbackUrl;
    return candidate;
  };
  const DEFAULT_DL = {
    androidApkUrl: 'https://resa-mp.com',
    androidPlayStoreUrl: '',
    androidOfficialUrl: 'https://resa-mp.com',
    iosOtaManifestUrl: 'itms-services://?action=download-manifest&url=https%3A%2F%2Fresa-mp.com%2Fapi%2Fios%2Fmanifest',
    iosIpaUrl: 'https://resa-mp.com',
    iosOfficialUrl: 'https://resa-mp.com',
    pcClientUrl: DEFAULT_PC_MEDIAFIRE_URL,
  };
  const androidApkUrl = pickDl('androidApkUrl', pickDl('androidLauncherUrl', DEFAULT_DL.androidApkUrl, /ru\.unisamp_mobile\.launcher/i));
  const downloadLinks = {
    androidApkUrl,
    androidPlayStoreUrl: pickDl('androidPlayStoreUrl', DEFAULT_DL.androidPlayStoreUrl),
    androidOfficialUrl: pickDl('androidOfficialUrl', DEFAULT_DL.androidOfficialUrl),
    iosOtaManifestUrl: pickDl('iosOtaManifestUrl', DEFAULT_DL.iosOtaManifestUrl),
    iosIpaUrl: pickDl('iosIpaUrl', DEFAULT_DL.iosIpaUrl),
    iosOfficialUrl: pickDl('iosOfficialUrl', DEFAULT_DL.iosOfficialUrl),
    pcClientUrl: pickDl('pcClientUrl', DEFAULT_DL.pcClientUrl, /^https?:\/\/sa-mp\.mp\/?$/i, { preserveEmpty: !preferGlobal }),
    androidLauncherUrl: androidApkUrl,
  };

  const existingBanner = existingGlobal.welcomeBanner && typeof existingGlobal.welcomeBanner === 'object' ? existingGlobal.welcomeBanner : {};
  const welcomeBanner = {
    active: preferGlobal
      ? (existingBanner.active !== undefined ? Boolean(existingBanner.active) : ann.active !== false)
      : (ann.active !== undefined ? Boolean(ann.active) : existingBanner.active !== false),
    text: String((preferGlobal ? existingBanner.text ?? ann.text : ann.text ?? existingBanner.text) || defaults.announcement?.text || '').trim(),
    link: String((preferGlobal ? existingBanner.link ?? ann.link : ann.link ?? existingBanner.link) || '#update').trim(),
  };

  siteData.globalSettings = {
    serverName,
    discordInviteUrl,
    serverIp: resolvedIp.serverIp,
    serverMode,
    heroVideoActive,
    heroVideoUrl,
    downloadLinks,
    welcomeBanner,
    discordUpdateChannelId: cleanChannelId,
    discordUpdateWebhookUrl,
    webhookBugReport,
    webhookPromo,
  };
  siteData.server = {
    ...srv,
    name: serverName,
    host: resolvedIp.ip,
    ip: resolvedIp.ip,
    port: resolvedIp.port,
    maxPlayers: Number(srv.maxPlayers) > 0 ? Number(srv.maxPlayers) : 100,
    language: String(srv.language || 'Indonesia').trim() || 'Indonesia',
    mode: serverMode,
    discordUrl: discordInviteUrl,
    heroVideoActive,
    heroVideoUrl,
  };
  siteData.downloads = { ...downloadLinks };
  siteData.announcement = { ...welcomeBanner };
  if (siteData.popupAnnouncement && typeof siteData.popupAnnouncement === 'object') {
    const cleanBanner = sanitizeSafeMediaUrl(siteData.popupAnnouncement.banner_url ?? siteData.popupAnnouncement.imageUrl ?? siteData.popupAnnouncement.image_url, '');
    const { imageUrl: _dupImg, image_url: _dupImgSnake, ...restPopup } = siteData.popupAnnouncement;
    siteData.popupAnnouncement = {
      ...restPopup,
      banner_url: cleanBanner,
    };
  }

  if (Array.isArray(siteData.joinSteps)) {
    siteData.joinSteps = siteData.joinSteps.map((step) => {
      if (!step || typeof step !== 'object') return step;
      const nextStep = { ...step };
      if (
        nextStep.icon === 'ucp' ||
        /discord\.(?:gg|com\/invite)/i.test(String(nextStep.ctaUrl || ''))
      ) {
        nextStep.ctaUrl = discordInviteUrl;
      }
      if (previousServerIp && previousServerIp !== resolvedIp.serverIp) {
        if (typeof nextStep.title === 'string' && nextStep.title.includes(previousServerIp)) {
          nextStep.title = nextStep.title.replaceAll(previousServerIp, resolvedIp.serverIp);
        }
        if (typeof nextStep.description === 'string' && nextStep.description.includes(previousServerIp)) {
          nextStep.description = nextStep.description.replaceAll(previousServerIp, resolvedIp.serverIp);
        }
      }
      return nextStep;
    });
  }
  if (previousServerIp && previousServerIp !== resolvedIp.serverIp && Array.isArray(siteData.faq)) {
    siteData.faq = siteData.faq.map((item) => {
      if (!item || typeof item.answer !== 'string') return item;
      return item.answer.includes(previousServerIp)
        ? { ...item, answer: item.answer.replaceAll(previousServerIp, resolvedIp.serverIp) }
        : item;
    });
  }
  return siteData;
}

export async function touchSiteConfigUpdatedAt(db) {
  if (!db) return new Date().toISOString();
  const nowIso = new Date().toISOString();
  try {
    await db
      .prepare("UPDATE site_config SET updated_at = ? WHERE key = 'site_data'")
      .bind(nowIso)
      .run();
  } catch {}
  return nowIso;
}

export function resolveVehicleMaxSlot(vehicle) {
  const raw = vehicle?.maxSlot ?? vehicle?.maxSlots ?? vehicle?.limit ?? vehicle?.stock;
  if (raw === null || raw === undefined || raw === '') return -1;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : -1;
}

export function isUnlimitedVehicleSlot(vehicle) {
  return resolveVehicleMaxSlot(vehicle) <= 0;
}

export function getOfficialVehiclePrice(category, maxSlot, _isUnlimited = false) {
  if (category === 'Rumah / Properti') return 50000;
  const parsedMax = Number(maxSlot);
  const unlimited = maxSlot === null || maxSlot === undefined || maxSlot === '' || !Number.isFinite(parsedMax) || parsedMax <= 0;
  if (unlimited) return 25000;
  const prices = {
    'Super Car': { 1: 50000, 2: 45000, 3: 40000 },
    'Air Vehicle': { 1: 50000, 2: 45000, 3: 40000 },
    Boats: { 2: 40000, 3: 35000 },
    'SUV & Offroad': { 2: 40000, 3: 35000, 4: 30000 },
    'Kendaraan Darat': { 2: 40000, 3: 35000, 4: 35000, 5: 30000 },
  };
  return prices[category]?.[Math.round(parsedMax)] ?? null;
}

const VEHICLE_CATEGORY_ORDER = ['Rumah / Properti', 'Super Car', 'Air Vehicle', 'Boats', 'SUV & Offroad', 'Kendaraan Darat'];

export function getJakartaMonthKey(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 7);
  }
}

export function calculateSpenderTier(totalAmount) {
  const val = Math.max(0, Number(totalAmount) || 0);
  if (val >= 500000) return '👑 Sultan LogHorizon';
  if (val >= 250000) return '💎 Diamond Donatur';
  if (val >= 125000) return '🥇 Royal Gold Donatur';
  if (val >= 60000) return '🥈 Silver Supporter';
  return '🥉 Bronze Citizen';
}

export const OFFICIAL_STAFF_ROLES = [
  { role: 'Founder', division: 'Founder', color: 'amber' },
  { role: 'Lead Developer', division: 'Developer', color: 'sky' },
  { role: 'Developer', division: 'Developer', color: 'sky' },
  { role: 'Head Admin', division: 'Admin', color: 'purple' },
  { role: 'Admin', division: 'Admin', color: 'purple' },
  { role: 'Head Staff & Helper', division: 'Staff & Helper', color: 'emerald' },
  { role: 'Staff & Helper', division: 'Staff & Helper', color: 'emerald' },
  { role: 'Official Streamer', division: 'Official Streamer', color: 'rose' },
];

export function resolveCanonicalStaffRole(rawRole, rawDivision) {
  const r = String(rawRole || '').trim().toLowerCase();
  const d = String(rawDivision || '').trim().toLowerCase();

  if (/\b(founder|owner)\b/.test(r) || (/\b(founder|owner)\b/.test(d) && !r)) {
    return { role: 'Founder', division: 'Founder' };
  }
  if (/\b(lead|head|kepala)\b.*\b(dev|developer)\b/.test(r)) {
    return { role: 'Lead Developer', division: 'Developer' };
  }
  if (/\b(dev|developer|scripter)\b/.test(r) || (d === 'developer' && !r)) {
    return { role: 'Developer', division: 'Developer' };
  }
  if (/\b(head|lead|kepala)\b.*\badmin\b/.test(r)) {
    return { role: 'Head Admin', division: 'Admin' };
  }
  if (/\badmin\b/.test(r) || (d === 'admin' && !r)) {
    return { role: 'Admin', division: 'Admin' };
  }
  if (/\b(head|lead|kepala)\b.*\b(staff|helper)\b/.test(r)) {
    return { role: 'Head Staff & Helper', division: 'Staff & Helper' };
  }
  if (/\b(pengurus|management)\b/.test(r) || /\b(pengurus|management|developer & admin)\b/.test(d)) {
    return /\b(dev|developer|scripter)\b/.test(r)
      ? { role: 'Developer', division: 'Developer' }
      : { role: 'Admin', division: 'Admin' };
  }
  if (/\b(streamer|creator|konten)\b/.test(r) || d === 'official streamer' || d === 'streamer') {
    return { role: 'Official Streamer', division: 'Official Streamer' };
  }
  return { role: 'Staff & Helper', division: 'Staff & Helper' };
}

export function sanitizeSafeMediaUrl(raw, fallback = '/assets/vehicle-placeholder.svg') {
  const val = String(raw ?? '').trim();
  if (!val) return fallback;
  if (/^\/api\/media\?id=img_[A-Za-z0-9_-]{6,40}$/.test(val)) {
    return val;
  }
  const normalized = val.replace(/^\.\/assets\//, '/assets/').replace(/ /g, '%20');
  const localPath = normalized.split(/[?#]/, 1)[0];
  if (
    /^\/assets\/[A-Za-z0-9._/%-]+$/.test(localPath) &&
    !localPath.split('/').includes('..') &&
    !/\.html?$/i.test(localPath) &&
    /^[A-Za-z0-9._~!$&'()*+,;=:@%/?-]+$/.test(normalized)
  ) {
    return normalized.slice(0, 500);
  }
  if (val.length <= 500) {
    try {
      const parsed = new URL(val);
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
        return parsed.href;
      }
    } catch {}
  }
  return fallback;
}

export function validateOptionalMediaUrl(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  const safe = sanitizeSafeMediaUrl(trimmed, '');
  if (!safe) {
    throw new Error('URL gambar tidak valid. Gunakan protokol https://, upload media, atau path lokal /assets/.');
  }
  return safe;
}

export function normalizeStaffCatalog(staffList) {
  return (Array.isArray(staffList) ? staffList : [])
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const canonical = resolveCanonicalStaffRole(item.role, item.division);
      const streamUrl = String(item.streamUrl || '').trim();
      const seenExtra = new Set([canonical.role.toLowerCase()]);
      const extraRoles = [];
      if (Array.isArray(item.extraRoles)) {
        for (const er of item.extraRoles) {
          if (!er || typeof er !== 'object') continue;
          const c = resolveCanonicalStaffRole(er.role || er.key, er.division);
          const keyLower = c.role.toLowerCase();
          if (seenExtra.has(keyLower)) continue;
          seenExtra.add(keyLower);
          extraRoles.push({ key: c.role, division: c.division, role: c.role });
        }
      }
      const nextItem = {
        ...item,
        division: canonical.division,
        role: canonical.role,
        ...(item.avatar ? { avatar: sanitizeSafeMediaUrl(item.avatar, '') } : {}),
      };
      if (!nextItem.avatar) delete nextItem.avatar;
      if (extraRoles.length > 0) {
        nextItem.extraRoles = extraRoles;
      } else {
        delete nextItem.extraRoles;
      }
      if (streamUrl) {
        try {
          const parsedStream = new URL(streamUrl);
          if (parsedStream.protocol === 'https:' && !parsedStream.username && !parsedStream.password) {
            nextItem.streamUrl = parsedStream.href;
          } else {
            delete nextItem.streamUrl;
          }
        } catch {
          delete nextItem.streamUrl;
        }
      } else {
        delete nextItem.streamUrl;
      }
      return nextItem;
    });
}

function normalizeVehicleKey(value) {
  return String(value || '').trim().toLocaleLowerCase('id-ID').replace(/\s+/g, ' ');
}

export function resolveVehicleEffectivePricing(vehicle, nowMs = Date.now()) {
  const rawPrice = Math.max(0, Math.round(Number(vehicle?.price) || 0));
  const rawOriginal = Math.max(0, Math.round(Number(vehicle?.original_price ?? vehicle?.price) || 0));
  const basePrice = rawOriginal > 0 ? Math.max(rawOriginal, rawPrice) : rawPrice;
  const rawPromoBadge = String(vehicle?.promo_badge || '').trim();

  const isFlashFlag = Boolean(vehicle?.is_flash_sale);
  const flashEndStr = String(vehicle?.flash_sale_end_at || '').trim();
  const flashEndMs = flashEndStr ? Date.parse(flashEndStr) : NaN;
  const flashExpired = isFlashFlag && Number.isFinite(flashEndMs) && flashEndMs <= nowMs;

  if (flashExpired) {
    return {
      originalPrice: basePrice,
      effectivePrice: basePrice,
      discountPercent: 0,
      discountType: 'percent',
      discountAmount: 0,
      savedAmount: 0,
      isDiscountActive: false,
      isFlashSaleActive: false,
      flashSaleEndAt: '',
      promoBadge: '',
      remainingMs: 0,
    };
  }

  let effectivePrice = basePrice;
  let discountPercent = 0;
  let discountType = 'percent';
  let savedAmount = 0;
  const rawType = String(vehicle?.discount_type || '').toLowerCase().trim();
  const rawFixedAmount = Number(vehicle?.discount_amount);
  const rawPercent = Number(vehicle?.discount_percent);
  const rawDiscountPrice = Number(vehicle?.discount_price);

  if (rawType === 'fixed' && Number.isFinite(rawFixedAmount) && rawFixedAmount > 0 && basePrice > 0) {
    const cut = Math.min(basePrice, Math.max(0, Math.round(rawFixedAmount)));
    effectivePrice = Math.max(0, basePrice - cut);
    savedAmount = Math.max(0, basePrice - effectivePrice);
    discountPercent = savedAmount > 0 ? Math.min(99, Math.max(1, Math.round((savedAmount / basePrice) * 100))) : 0;
    discountType = 'fixed';
  } else if (rawType !== 'fixed' && Number.isFinite(rawPercent) && rawPercent > 0 && rawPercent < 100 && basePrice > 0) {
    discountPercent = Math.min(95, Math.max(1, Math.round(rawPercent)));
    const roundedThousand = Math.round((basePrice * (100 - discountPercent)) / 100000) * 1000;
    effectivePrice = roundedThousand >= 1000 && roundedThousand < basePrice
      ? roundedThousand
      : Math.max(0, Math.round((basePrice * (100 - discountPercent)) / 100));
    savedAmount = Math.max(0, basePrice - effectivePrice);
    discountType = 'percent';
  } else if (Number.isFinite(rawDiscountPrice) && rawDiscountPrice >= 0 && rawDiscountPrice < basePrice) {
    effectivePrice = Math.max(0, Math.round(rawDiscountPrice));
    savedAmount = Math.max(0, basePrice - effectivePrice);
    discountPercent = savedAmount > 0 ? Math.min(99, Math.max(1, Math.round((savedAmount / basePrice) * 100))) : 0;
    discountType = rawType === 'fixed' ? 'fixed' : 'percent';
  }

  const isDiscountActive = effectivePrice < basePrice && savedAmount > 0;
  const isFlashSaleActive = isFlashFlag && (!Number.isFinite(flashEndMs) || flashEndMs > nowMs);
  const remainingMs = isFlashSaleActive && Number.isFinite(flashEndMs) ? Math.max(0, flashEndMs - nowMs) : 0;

  return {
    originalPrice: basePrice,
    effectivePrice: isDiscountActive ? effectivePrice : basePrice,
    discountPercent: isDiscountActive ? discountPercent : 0,
    discountType: isDiscountActive ? discountType : 'percent',
    discountAmount: isDiscountActive ? savedAmount : 0,
    savedAmount: isDiscountActive ? savedAmount : 0,
    isDiscountActive,
    isFlashSaleActive,
    flashSaleEndAt: isFlashSaleActive ? flashEndStr : '',
    promoBadge: isDiscountActive ? rawPromoBadge : '',
    remainingMs,
  };
}

function extractVehiclePromoFields(vehicle) {
  if (!vehicle || typeof vehicle !== 'object') return {};
  const pricing = resolveVehicleEffectivePricing(vehicle);
  if (!pricing.isDiscountActive && !pricing.isFlashSaleActive) return {};
  return {
    original_price: pricing.originalPrice,
    ...(pricing.isDiscountActive ? { discount_type: pricing.discountType } : {}),
    ...(pricing.isDiscountActive && pricing.discountType === 'fixed' && pricing.savedAmount > 0 ? { discount_amount: pricing.savedAmount } : {}),
    ...(pricing.discountPercent > 0 ? { discount_percent: pricing.discountPercent } : {}),
    ...(pricing.isDiscountActive ? { discount_price: pricing.effectivePrice } : {}),
    ...(pricing.promoBadge ? { promo_badge: pricing.promoBadge } : {}),
    ...(pricing.isFlashSaleActive ? { is_flash_sale: true } : {}),
    ...(pricing.flashSaleEndAt ? { flash_sale_end_at: pricing.flashSaleEndAt } : {}),
  };
}

function normalizeSingleVehicleEntry(vehicle, official = null, fallbackIndex = 0) {
  const promoFields = extractVehiclePromoFields(vehicle);
  const pricing = resolveVehicleEffectivePricing(vehicle);
  if (official && !vehicle._isCustom) {
    const hasMaxSlotOverride = Boolean(vehicle._maxSlotOverridden);
    const hasPriceOverride = Boolean(vehicle._priceOverridden);
    const hasCategoryOverride = Boolean(vehicle._categoryOverridden);
    const hasDescriptionOverride = Boolean(vehicle._descriptionOverridden);
    const hasImageOverride = Boolean(vehicle._imageOverridden);
    const cleanCustomCat = String(vehicle.category || '').trim().slice(0, 40);
    const category = hasCategoryOverride && cleanCustomCat ? cleanCustomCat : official.category;
    const rawCand = vehicle.maxSlot ?? vehicle.maxSlots ?? vehicle.limit ?? vehicle.stock;
    const hasExplicitCand = rawCand !== null && rawCand !== undefined && rawCand !== '' && Number.isFinite(Number(rawCand));
    const rawMaxSlot = hasMaxSlotOverride || hasExplicitCand
      ? Number(rawCand)
      : Number(official.maxSlot);
    const unlimited = !Number.isFinite(rawMaxSlot) || rawMaxSlot <= 0;
    const maxSlot = unlimited ? -1 : Math.max(1, Math.round(rawMaxSlot));
    const sold = Math.max(0, Math.round(Number(vehicle.sold ?? vehicle.soldSlots) || 0));
    const description = hasDescriptionOverride && String(vehicle.description || '').trim()
      ? String(vehicle.description).trim()
      : String(official.description || official.specs || '').trim();
    const canonicalPrice = Number.isFinite(Number(official.price)) && Number(official.price) >= 0
      ? Math.round(Number(official.price))
      : getOfficialVehiclePrice(category, maxSlot, unlimited) ?? 0;
    const price = hasPriceOverride && Number.isFinite(Number(vehicle.price)) ? Math.max(0, Math.round(Number(vehicle.price))) : canonicalPrice;
    const image = hasImageOverride && String(vehicle.image || vehicle.imageUrl || '').trim()
      ? sanitizeSafeMediaUrl(vehicle.image || vehicle.imageUrl, '/assets/vehicle-placeholder.svg')
      : official.image;
    const finalSold = unlimited ? sold : Math.min(sold, maxSlot);
    const {
      specs: _sp,
      imageUrl: _iu,
      soldSlots: _ss,
      maxSlots: _ms,
      isUnlimited: _iuFlag,
      limit: _lim,
      stock: _stk,
      original_price: _op,
      discount_type: _dt,
      discount_amount: _da,
      discount_percent: _dp,
      discount_price: _dpr,
      promo_badge: _pb,
      is_flash_sale: _ifs,
      flash_sale_end_at: _fse,
      flashSalePrice: _fsp,
      ...cleanOfficial
    } = official;
    return {
      ...cleanOfficial,
      category,
      description,
      image,
      price,
      sold: finalSold,
      maxSlot,
      ...(unlimited ? { isUnlimited: true } : {}),
      ...promoFields,
      ...(pricing.isFlashSaleActive && pricing.isDiscountActive ? { flashSalePrice: pricing.effectivePrice } : {}),
      ...(hasPriceOverride ? { _priceOverridden: true } : {}),
      ...(hasMaxSlotOverride ? { _maxSlotOverridden: true } : {}),
      ...(hasCategoryOverride ? { _categoryOverridden: true } : {}),
      ...(hasDescriptionOverride ? { _descriptionOverridden: true } : {}),
      ...(hasImageOverride ? { _imageOverridden: true } : {}),
      _catalogIndex: fallbackIndex,
    };
  }

  const customName = String(vehicle.name || '').trim();
  const customModelId = Number(vehicle.modelId);
  const rawCand = vehicle.maxSlot ?? vehicle.maxSlots ?? vehicle.limit ?? vehicle.stock;
  const maxSlotRaw = (rawCand === null || rawCand === undefined || rawCand === '') ? -1 : Number(rawCand);
  const unlimited = !Number.isFinite(maxSlotRaw) || maxSlotRaw <= 0;
  const normMax = unlimited ? -1 : Math.max(1, Math.round(maxSlotRaw));
  const sold = Math.max(0, Math.round(Number(vehicle.sold ?? vehicle.soldSlots) || 0));
  const cleanCustomCat = String(vehicle.category || '').trim().slice(0, 40);
  const category = cleanCustomCat || 'Kendaraan Darat';
  const description = String(vehicle.description || vehicle.specs || `Kendaraan ${category} eksklusif LogHorizon City.`).trim();
  const image = sanitizeSafeMediaUrl(vehicle.image ?? vehicle.imageUrl, '/assets/vehicle-placeholder.svg');
  const finalSold = unlimited ? sold : Math.min(sold, normMax);
  return {
    id: String(vehicle.id || customName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `veh-${customModelId || fallbackIndex + 1}`),
    name: customName,
    modelId: Number.isFinite(customModelId) && customModelId > 0 ? Math.round(customModelId) : 9000 + fallbackIndex + 1,
    category,
    description,
    price: Math.max(0, Math.round(Number(vehicle.price) || 50000)),
    sold: finalSold,
    maxSlot: normMax,
    ...(unlimited ? { isUnlimited: true } : {}),
    ...promoFields,
    ...(pricing.isFlashSaleActive && pricing.isDiscountActive ? { flashSalePrice: pricing.effectivePrice } : {}),
    image,
    _isCustom: true,
    _catalogIndex: fallbackIndex,
  };
}

export function normalizeVehicleCatalog(vehicles, { preserveExactList = false } = {}) {
  const officialVehicles = OFFICIAL_VEHICLES_LIST;
  const byModelId = OFFICIAL_VEHICLES_BY_MODEL_ID;
  const byName = OFFICIAL_VEHICLES_BY_NAME;

  if (preserveExactList) {
    if (!Array.isArray(vehicles)) return [];
    const seenKeys = new Set();
    const exactList = [];
    for (let i = 0; i < vehicles.length; i += 1) {
      const candidate = vehicles[i];
      if (!candidate || typeof candidate !== 'object') continue;
      const official = byModelId.get(Number(candidate.modelId)) || byName.get(normalizeVehicleKey(candidate.name)) ||
        OFFICIAL_VEHICLES_BY_ID.get(normalizeVehicleKey(candidate.id));
      const cname = String(candidate.name || official?.name || '').trim();
      if (!cname) continue;
      const dedupeKey = official && !candidate._isCustom ? `m:${official.modelId}` : `c:${normalizeVehicleKey(cname)}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      exactList.push(normalizeSingleVehicleEntry(candidate, official || null, i));
    }
    return exactList
      .sort((a, b) => {
        const ai = VEHICLE_CATEGORY_ORDER.indexOf(a.category);
        const bi = VEHICLE_CATEGORY_ORDER.indexOf(b.category);
        const rankA = ai === -1 ? 999 : ai;
        const rankB = bi === -1 ? 999 : bi;
        const categoryDiff = rankA - rankB || String(a.category || '').localeCompare(String(b.category || ''));
        return categoryDiff || b.price - a.price || a._catalogIndex - b._catalogIndex;
      })
      .map(({ _catalogIndex, ...vehicle }) => vehicle);
  }

  const soldByModelId = new Map();
  const overridesByModelId = new Map();
  const customVehicles = [];
  const seenCustomKeys = new Set();

  for (const vehicle of Array.isArray(vehicles) ? vehicles : []) {
    if (!vehicle || typeof vehicle !== 'object') continue;
    const official = byModelId.get(Number(vehicle.modelId)) || byName.get(normalizeVehicleKey(vehicle.name)) ||
      OFFICIAL_VEHICLES_BY_ID.get(normalizeVehicleKey(vehicle.id));
    if (!official) {
      const customName = String(vehicle.name || '').trim();
      const customModelId = Number(vehicle.modelId);
      if ((vehicle._isCustom === true || (Number.isFinite(customModelId) && customModelId > 0)) && customName) {
        const key = normalizeVehicleKey(customName);
        if (!seenCustomKeys.has(key)) {
          seenCustomKeys.add(key);
          customVehicles.push(normalizeSingleVehicleEntry(vehicle, null, customVehicles.length));
        }
      }
      continue;
    }
    const modelId = Number(official.modelId);
    const sold = Math.max(0, Math.round(Number(vehicle.sold ?? vehicle.soldSlots) || 0));
    soldByModelId.set(modelId, Math.max(soldByModelId.get(modelId) || 0, sold));

    const prevOverride = overridesByModelId.get(modelId) || {};
    const nextOverride = { ...prevOverride };
    if (vehicle._priceOverridden === true && Number.isFinite(Number(vehicle.price)) && Number(vehicle.price) >= 0) {
      nextOverride.price = Math.round(Number(vehicle.price));
      nextOverride._priceOverridden = true;
    }
    const candMax = vehicle.maxSlot ?? vehicle.maxSlots ?? vehicle.limit ?? vehicle.stock;
    if (vehicle._maxSlotOverridden === true && candMax !== null && candMax !== undefined && candMax !== '' && Number.isFinite(Number(candMax))) {
      nextOverride.maxSlot = Math.round(Number(candMax));
      nextOverride._maxSlotOverridden = true;
    }
    if (vehicle._categoryOverridden === true && VEHICLE_CATEGORY_ORDER.includes(vehicle.category)) {
      nextOverride.category = vehicle.category;
      nextOverride._categoryOverridden = true;
    }
    if (vehicle._descriptionOverridden === true && String(vehicle.description || '').trim()) {
      nextOverride.description = String(vehicle.description).trim();
      nextOverride._descriptionOverridden = true;
    }
    if (vehicle._imageOverridden === true && String(vehicle.image || vehicle.imageUrl || '').trim()) {
      nextOverride.image = sanitizeSafeMediaUrl(vehicle.image || vehicle.imageUrl, '/assets/vehicle-placeholder.svg');
      nextOverride._imageOverridden = true;
    }
    const promoFields = extractVehiclePromoFields(vehicle);
    if (Object.keys(promoFields).length > 0) {
      Object.assign(nextOverride, promoFields);
      nextOverride._promoOverridden = true;
    }
    if (
      nextOverride._priceOverridden ||
      nextOverride._maxSlotOverridden ||
      nextOverride._categoryOverridden ||
      nextOverride._descriptionOverridden ||
      nextOverride._imageOverridden ||
      nextOverride._promoOverridden
    ) {
      overridesByModelId.set(modelId, nextOverride);
    }
  }

  const baseList = officialVehicles.map((vehicle, index) => {
    const modelId = Number(vehicle.modelId);
    const override = overridesByModelId.get(modelId) || {};
    const sold = soldByModelId.get(modelId) || 0;
    return normalizeSingleVehicleEntry({ ...vehicle, ...override, sold }, vehicle, index);
  });

  return [...baseList, ...customVehicles.map((v, i) => ({ ...v, _catalogIndex: baseList.length + i }))]
    .sort((a, b) => {
      const categoryDiff = VEHICLE_CATEGORY_ORDER.indexOf(a.category) - VEHICLE_CATEGORY_ORDER.indexOf(b.category);
      return categoryDiff || b.price - a.price || a._catalogIndex - b._catalogIndex;
    })
    .map(({ _catalogIndex, ...vehicle }) => vehicle);
}

async function syncVehicleTable(db, vehicles) {
  const { results } = await db
    .prepare('SELECT model_id, name, category, description, price, sold, max_slot, image, sort_order FROM vehicles ORDER BY sort_order')
    .all();
  const current = Array.isArray(results) ? results : [];
  const matches = current.length === vehicles.length && current.every((row, index) => {
    const vehicle = vehicles[index];
    return Number(row.model_id) === Number(vehicle.modelId) &&
      normalizeVehicleKey(row.name) === normalizeVehicleKey(vehicle.name) &&
      row.category === vehicle.category &&
      row.description === vehicle.description &&
      Number(row.price) === Number(vehicle.price) &&
      Number(row.sold) === Number(vehicle.sold) &&
      Number(row.max_slot) === Number(vehicle.maxSlot) &&
      row.image === vehicle.image &&
      Number(row.sort_order) === index;
  });
  if (matches) {
    await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS vehicles_model_id_unique ON vehicles(model_id)').run();
    await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS vehicles_name_unique ON vehicles(name COLLATE NOCASE)').run();
    return;
  }
  console.warn(`[D1 vehicle catalog] Repairing vehicle table (${current.length} rows found; ${vehicles.length} expected).`);

  const statements = [
    db.prepare('DELETE FROM vehicles'),
    ...vehicles.map((vehicle, index) => db
      .prepare(
        `INSERT INTO vehicles (model_id, name, category, description, price, sold, max_slot, image, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        Number(vehicle.modelId),
        vehicle.name,
        vehicle.category,
        vehicle.description,
        Number(vehicle.price),
        Number(vehicle.sold),
        Number(vehicle.maxSlot),
        vehicle.image,
        index
      )),
  ];
  await db.batch(statements);
  await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS vehicles_model_id_unique ON vehicles(model_id)').run();
  await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS vehicles_name_unique ON vehicles(name COLLATE NOCASE)').run();
}

async function ensureVehicleTableSchema(db) {
  const { results } = await db.prepare('PRAGMA table_info(vehicles)').all();
  const columns = new Set((Array.isArray(results) ? results : []).map((column) => column.name));
  const requiredColumns = ['model_id', 'name', 'category', 'description', 'price', 'sold', 'max_slot', 'image', 'sort_order'];
  if (requiredColumns.every((column) => columns.has(column))) return;
  if (columns.size > 0) {
    console.warn('[D1 vehicle catalog] Rebuilding an outdated vehicles table schema.');
    await db.prepare('DROP TABLE vehicles').run();
  }
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS vehicles (
        model_id INTEGER PRIMARY KEY,
        name TEXT NOT NULL COLLATE NOCASE UNIQUE,
        category TEXT NOT NULL,
        description TEXT NOT NULL,
        price INTEGER NOT NULL,
        sold INTEGER NOT NULL DEFAULT 0,
        max_slot INTEGER NOT NULL,
        image TEXT NOT NULL,
        sort_order INTEGER NOT NULL UNIQUE
      )`
    )
    .run();
}

function buildVehicleCatalogKnowledge(vehicles, propertyInfo = null) {
  const lines = vehicles.map((vehicle) => {
    const slots = isUnlimitedVehicleSlot(vehicle) ? 'Unlimited Slot' : `${vehicle.maxSlot} Slot`;
    const pricing = resolveVehicleEffectivePricing(vehicle);
    const priceText = pricing.isDiscountActive
      ? `Harga Normal Rp${pricing.originalPrice.toLocaleString('id-ID')} -> Promo${pricing.promoBadge ? ` (${pricing.promoBadge})` : ''} Rp${pricing.effectivePrice.toLocaleString('id-ID')}`
      : `Rp${pricing.effectivePrice.toLocaleString('id-ID')}`;
    return `- ${vehicle.name} (ID ${vehicle.modelId}), ${vehicle.category}, ${slots}: ${priceText}; ${vehicle.description}.`;
  });
  const propSummary = propertyInfo && typeof propertyInfo === 'object'
    ? `\n\nInformasi Properti & Lelang Resmi:\n- ${propertyInfo.icHouseTitle || 'Rumah Small & Medium'}: ${propertyInfo.icHouseDescription || 'Tersedia bebas in-game dengan Uang IC tanpa donasi OOC.'}\n- ${propertyInfo.auctionTitle || 'Lelang Resmi Kota (Sebulan Sekali)'}: ${propertyInfo.auctionDescription || 'Setiap 1 bulan sekali diadakan lelang resmi untuk Rumah Mappingan Eksklusif dan Kendaraan Limited Edition.'}`
    : '';
  return `Katalog Donasi Kendaraan & Properti Eksklusif LogHorizon City — harga kendaraan berkisar Rp25.000 (Unlimited Slot / tier dasar) hingga maksimal Rp50.000 (tier tertinggi / Hypercar). Kendaraan Limited menampilkan kuota terjual/total, dan penuh jika kuota habis.\n${lines.join('\n')}${propSummary}`;
}

const CATALOG_PRICING_YEAREND_MIGRATION_KEY = 'catalog_pricing_v2026_yearend';
const CITY_ASSETS_NEWS_MIGRATION_KEY = 'city_assets_news_v2026_12_23';
const CITY_NEWS_35PLUS_MIGRATION_KEY = 'city_news_35plus_v2026_12_23';
const CITY_ASSETS_GTASA_V64_KEY = 'city_assets_gtasa_v64';
const GTASA_ASSET_VER = 'v=20261223-gtasa';

function withGtasaAssetVersion(url) {
  const s = String(url || '').trim();
  const bare = s.split('?', 1)[0];
  if (
    bare === '/assets/news-night-crowd.jpg' ||
    bare === '/assets/news-car-meet.jpg' ||
    bare === '/assets/news-pd-patrol.jpg' ||
    bare === '/assets/house-high-class.jpg' ||
    bare === '/assets/gallery-vinewood.jpg' ||
    bare === '/assets/gallery-san-fierro.jpg' ||
    bare === '/assets/gallery-dock-harbor.jpg'
  ) {
    return `${bare}?${GTASA_ASSET_VER}`;
  }
  return s;
}

function isValidCitizenAccountId(id) {
  const s = String(id || '').trim();
  return /^\d{17,20}$/.test(s) || /^ucp:[a-z0-9_.-]{3,32}$/.test(s);
}

const EXTRA_GALLERY_ITEMS_V2026 = [
  {
    title: 'Bukit Vinewood & Skyline Los Santos',
    caption: 'Panorama senja dari perbukitan Vinewood menghadap gemerlap pencakar langit Downtown Los Santos.',
    image: `/assets/gallery-vinewood.jpg?${GTASA_ASSET_VER}`,
  },
  {
    title: 'Jembatan Gant Bridge San Fierro',
    caption: 'Ikon jembatan gantung merah San Fierro diselimuti kabut senja pesisir dan lampu kota.',
    image: `/assets/gallery-san-fierro.jpg?${GTASA_ASSET_VER}`,
  },
  {
    title: 'Pelabuhan Kargo Ocean Docks',
    caption: 'Pusat logistik maritim, dermaga peti kemas, dan jalur distribusi kargo pekerja kota.',
    image: `/assets/gallery-dock-harbor.jpg?${GTASA_ASSET_VER}`,
  },
];

const BREAKING_NEWS_35PLUS = {
  slug: 'rekor-baru-warga-loghorizon-tembus-35-aktif-tadi-malam',
  title: 'Rekor Baru! Aktivitas Kota LogHorizon Membludak Tadi Malam, Tembus Lebih dari 35 Warga Aktif',
  category: 'Breaking News',
  author_ic_name: 'Redaksi LHNews',
  author_role_title: 'Pewarta Berita Kota LOGHORIZON CITY',
  cover_image: `/assets/news-night-crowd.jpg?${GTASA_ASSET_VER}`,
  summary:
    'Suasana malam di LogHorizon City mencatat pencapaian luar biasa setelah jumlah populasi aktif menembus angka lebih dari 35 warga secara bersamaan, menandai tingginya antusiasme komunitas dalam berbagai aktivitas roleplay di seluruh penjuru kota.',
  content:
    'LOGHORIZON CITY, LHNews — Suasana malam di penjuru LogHorizon City tampak jauh lebih hidup dan semarak dari biasanya. Berdasarkan pantauan langsung tim redaksi di lapangan pada Selasa malam (22/12), jumlah warga yang beraktivitas secara bersamaan di dalam kota sukses menembus rekor baru, yakni mencapai lebih dari 35 warga aktif.\n\nSejak memasuki jam sibuk malam hari, titik-titik keramaian utama seperti area pusat kota, bengkel mekanik, rumah sakit, hingga kawasan hiburan dipadati oleh para penduduk yang menjalankan rutinitas harian mereka. Arus lalu lintas kendaraan roda dua maupun roda empat terlihat ramai namun tetap kondusif di bawah pengawasan jajaran kepolisian yang berpatroli.\n\nLonjakan populasi ini turut menggerakkan roda perekonomian lokal. Sejumlah pelaku usaha kuliner, pekerja logistik, hingga penyedia jasa bengkel mengaku kewalahan melayani tingginya permintaan warga yang memesan kebutuhan konsumsi maupun perawatan kendaraan sepanjang malam.\n\nSelain aktivitas pekerjaan harian, interaksi sosial antarwarga dan komunitas juga berlangsung hangat. Banyak pendatang baru yang terlihat berbaur dengan warga senior untuk mengenal lingkungan kota, mencari pekerjaan, hingga membangun relasi bisnis maupun keluarga.\n\nPihak pengelola kota mengapresiasi tingginya antusiasme serta kedisiplinan seluruh warga yang tetap menjaga kualitas interaksi dan ketertiban selama jam sibuk berlangsung. Dengan tren pertumbuhan warga yang terus meningkat menjelang akhir tahun ini, LogHorizon City diproyeksikan akan semakin ramai dengan hadirnya berbagai agenda kota dan pembaruan fasilitas dalam waktu dekat.',
  created_at: '2026-12-23T00:15:00.000Z',
};

async function ensureLatestCityNewsMigration(db) {
  const flag = await db
    .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
    .bind(CITY_NEWS_35PLUS_MIGRATION_KEY)
    .first();
  if (flag?.value === '1') return false;
  const nowIso = new Date().toISOString();
  const reactionsJson = '{"like":46,"shock":19,"laugh":4}';
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO city_news (slug, title, summary, content, category, cover_image, author_discord_id, author_ic_name, author_role_title, is_breaking, status, views, reactions, reactions_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, 1, 'published', 248, ?, ?, ?, ?)`
      )
      .bind(
        BREAKING_NEWS_35PLUS.slug,
        BREAKING_NEWS_35PLUS.title,
        BREAKING_NEWS_35PLUS.summary,
        BREAKING_NEWS_35PLUS.content,
        BREAKING_NEWS_35PLUS.category,
        BREAKING_NEWS_35PLUS.cover_image,
        BREAKING_NEWS_35PLUS.author_ic_name,
        BREAKING_NEWS_35PLUS.author_role_title,
        reactionsJson,
        reactionsJson,
        BREAKING_NEWS_35PLUS.created_at,
        nowIso
      ),
    db
      .prepare("UPDATE city_news SET cover_image = '/assets/news-pd-patrol.jpg', updated_at = ? WHERE slug = 'patroli-terpadu-kepolisian-daerah-pengawasan-jalur-logistik'")
      .bind(nowIso),
    db
      .prepare("UPDATE city_news SET cover_image = '/assets/news-car-meet.jpg', updated_at = ? WHERE slug = 'geliat-modifikasi-otomotif-bengkel-jaya-abadi-driftking'")
      .bind(nowIso),
    db
      .prepare("UPDATE city_news SET cover_image = '/assets/gallery-santa-maria.jpg', updated_at = ? WHERE slug = 'grand-opening-pring-sewu-beach-club-santa-maria'")
      .bind(nowIso),
    db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind(CITY_NEWS_35PLUS_MIGRATION_KEY, '1', nowIso),
  ]);
  return true;
}

async function applyGtasaAssetsV64Migration(db, parsed) {
  const nowIso = new Date().toISOString();
  if (Array.isArray(parsed.vehicles)) {
    parsed.vehicles = parsed.vehicles.map((v) => {
      if (!v || typeof v !== 'object') return v;
      const nextImg = withGtasaAssetVersion(v.image);
      if (nextImg !== v.image) return { ...v, image: nextImg };
      return v;
    });
  }
  if (Array.isArray(parsed.gallery)) {
    parsed.gallery = parsed.gallery.map((g) => {
      if (!g || typeof g !== 'object') return g;
      const nextImg = withGtasaAssetVersion(g.image || g.imageUrl);
      if (nextImg !== (g.image || g.imageUrl)) return { ...g, image: nextImg };
      return g;
    });
  }
  const configPayload = { ...parsed };
  delete configPayload.discordUsers;
  delete configPayload.registeredUsers;
  delete configPayload.donationOrders;
  delete configPayload.donationHistory;
  delete configPayload.topSpenders;
  delete configPayload.serverUpdates;
  delete configPayload.events;
  delete configPayload.cityEvents;
  delete configPayload.cityNews;
  delete configPayload.news;
  delete configPayload.promos;
  delete configPayload.initialized;
  delete configPayload._initialized;
  delete configPayload._currentMonthKey;
  delete configPayload._updatedAt;
  delete configPayload._migratedCatalog;

  await db.batch([
    db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('site_data', JSON.stringify(configPayload), nowIso),
    db
      .prepare("UPDATE city_news SET cover_image = '/assets/news-night-crowd.jpg?v=20261223-gtasa', updated_at = ? WHERE slug = 'rekor-baru-warga-loghorizon-tembus-35-aktif-tadi-malam'")
      .bind(nowIso),
    db
      .prepare("UPDATE city_news SET cover_image = '/assets/news-pd-patrol.jpg?v=20261223-gtasa', updated_at = ? WHERE slug = 'patroli-terpadu-kepolisian-daerah-pengawasan-jalur-logistik'")
      .bind(nowIso),
    db
      .prepare("UPDATE city_news SET cover_image = '/assets/news-car-meet.jpg?v=20261223-gtasa', updated_at = ? WHERE slug = 'geliat-modifikasi-otomotif-bengkel-jaya-abadi-driftking'")
      .bind(nowIso),
    db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind(CITY_ASSETS_GTASA_V64_KEY, '1', nowIso),
  ]);
  return nowIso;
}

async function applyCityAssetsAndNewsMigration(db, parsed) {
  await ensureLatestCityNewsMigration(db);
  const defaults = getDefaultSiteData();
  const nowIso = new Date().toISOString();

  if (Array.isArray(parsed.vehicles)) {
    parsed.vehicles = parsed.vehicles.map((v) => {
      if (!v || typeof v !== 'object') return v;
      if (String(v.id || '').toLowerCase() === 'rumah-high-class') {
        const next = { ...v, image: `/assets/house-high-class.jpg?${GTASA_ASSET_VER}` };
        delete next.imageUrl;
        return next;
      }
      return v;
    });
  }

  const baseGallery = Array.isArray(parsed.gallery) && parsed.gallery.length > 0
    ? [...parsed.gallery]
    : (Array.isArray(defaults.gallery) ? [...defaults.gallery] : []);
  const existingImages = new Set(baseGallery.map((g) => String(g?.image || g?.imageUrl || '').trim()));
  for (const extra of EXTRA_GALLERY_ITEMS_V2026) {
    if (!existingImages.has(extra.image)) {
      baseGallery.push({ ...extra });
      existingImages.add(extra.image);
    }
  }
  parsed.gallery = baseGallery;

  const configPayload = { ...parsed };
  delete configPayload.discordUsers;
  delete configPayload.registeredUsers;
  delete configPayload.donationOrders;
  delete configPayload.donationHistory;
  delete configPayload.topSpenders;
  delete configPayload.serverUpdates;
  delete configPayload.events;
  delete configPayload.cityEvents;
  delete configPayload.cityNews;
  delete configPayload.news;
  delete configPayload.promos;
  delete configPayload.initialized;
  delete configPayload._initialized;
  delete configPayload._currentMonthKey;
  delete configPayload._updatedAt;
  delete configPayload._migratedCatalog;

  await db.batch([
    db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('site_data', JSON.stringify(configPayload), nowIso),
    db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind(CITY_ASSETS_NEWS_MIGRATION_KEY, '1', nowIso),
  ]);
  return nowIso;
}

function clearStalePromoFields(item) {
  if (!item || typeof item !== 'object') return item;
  const copy = { ...item };
  delete copy.original_price;
  delete copy.discount_type;
  delete copy.discount_amount;
  delete copy.discount_percent;
  delete copy.discount_price;
  delete copy.promo_badge;
  delete copy.is_flash_sale;
  delete copy.flash_sale_end_at;
  delete copy.flashSalePrice;
  return copy;
}

async function applyYearEndCatalogMigration(db, parsed) {
  const defaults = getDefaultSiteData();
  const defaultHouse = (defaults.vehicles || []).find((v) => v.id === 'rumah-high-class') || {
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
    image: '/assets/house-high-class.jpg',
  };

  const incomingList = Array.isArray(parsed.vehicles) ? parsed.vehicles : [];
  let hasHouse = false;
  const migratedList = incomingList.map((raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    const official =
      OFFICIAL_VEHICLES_BY_MODEL_ID.get(Number(raw.modelId)) ||
      OFFICIAL_VEHICLES_BY_NAME.get(normalizeVehicleKey(raw.name)) ||
      OFFICIAL_VEHICLES_BY_ID.get(normalizeVehicleKey(raw.id));

    if ((official && official.id === 'rumah-high-class') || String(raw.id || '').toLowerCase() === 'rumah-high-class') {
      hasHouse = true;
      return {
        ...raw,
        ...defaultHouse,
        sold: Math.max(0, Math.round(Number(raw.sold ?? raw.soldSlots) || 0)),
      };
    }

    if (official && !raw._isCustom) {
      let next = { ...raw, price: official.price };
      delete next._priceOverridden;
      if (Number(next.original_price) > official.price) {
        next = clearStalePromoFields(next);
      }
      return next;
    }

    if (String(raw.category || '') !== 'Rumah / Properti') {
      const unlimited = isUnlimitedVehicleSlot(raw);
      const oldPrice = Math.max(0, Math.round(Number(raw.price) || 0));
      let nextPrice = oldPrice;
      if (unlimited) {
        nextPrice = 25000;
      } else if (oldPrice > 50000) {
        nextPrice = Math.min(50000, Math.max(30000, Math.round((oldPrice / 3) / 5000) * 5000));
      } else if (oldPrice < 25000) {
        nextPrice = 25000;
      }
      let next = { ...raw, price: nextPrice };
      if (Number(next.original_price) > nextPrice) {
        next = clearStalePromoFields(next);
      }
      return next;
    }

    return raw;
  });

  if (!hasHouse) {
    migratedList.unshift({ ...defaultHouse });
  }

  parsed.vehicles = normalizeVehicleCatalog(migratedList, { preserveExactList: true });

  if (!parsed.propertyInfo || typeof parsed.propertyInfo !== 'object') {
    parsed.propertyInfo = JSON.parse(JSON.stringify(defaults.propertyInfo || {}));
  }
  if (!Array.isArray(parsed.vehicleCategories) || parsed.vehicleCategories.length === 0) {
    parsed.vehicleCategories = JSON.parse(JSON.stringify(defaults.vehicleCategories || VEHICLE_CATEGORY_ORDER));
  } else if (!parsed.vehicleCategories.includes('Rumah / Properti')) {
    parsed.vehicleCategories.unshift('Rumah / Properti');
  }

  const nowIso = new Date().toISOString();
  const configPayload = { ...parsed };
  delete configPayload.discordUsers;
  delete configPayload.registeredUsers;
  delete configPayload.donationOrders;
  delete configPayload.donationHistory;
  delete configPayload.topSpenders;
  delete configPayload.serverUpdates;
  delete configPayload.updates;
  delete configPayload.cityEvents;
  delete configPayload.events;
  delete configPayload.cityNews;
  delete configPayload.news;
  delete configPayload.promos;
  delete configPayload.initialized;
  delete configPayload._initialized;
  delete configPayload._currentMonthKey;
  delete configPayload._updatedAt;
  delete configPayload._migratedCatalog;

  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('site_data', JSON.stringify(configPayload), nowIso)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind(CATALOG_PRICING_YEAREND_MIGRATION_KEY, '1', nowIso)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('vehicle_catalog_v1', '2', nowIso)
    .run();
  await syncVehicleTable(db, parsed.vehicles);

  const topic = 'Katalog Donasi Kendaraan Resmi';
  const content = buildVehicleCatalogKnowledge(parsed.vehicles, parsed.propertyInfo);
  const existingKnowledge = await db
    .prepare('SELECT id, content FROM ai_knowledge_base WHERE topic = ? LIMIT 1')
    .bind(topic)
    .first();
  if (!existingKnowledge) {
    await db
      .prepare('INSERT INTO ai_knowledge_base (category, topic, content, source) VALUES (?, ?, ?, ?)')
      .bind('vehicles', topic, content, 'system')
      .run();
  } else if (existingKnowledge.content !== content) {
    await db
      .prepare("UPDATE ai_knowledge_base SET content = ?, source = 'system', updated_at = ? WHERE id = ?")
      .bind(content, nowIso, existingKnowledge.id)
      .run();
  }
  return nowIso;
}

async function syncOfficialVehicleCatalog(db, siteData, updatedAt, { preserveExactList = false } = {}) {
  const migration = await db
    .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
    .bind('vehicle_catalog_v1')
    .first();
  const vehicles = normalizeVehicleCatalog(siteData.vehicles, { preserveExactList });
  siteData.vehicles = vehicles;
  const configPayload = { ...siteData };
  delete configPayload.discordUsers;
  delete configPayload.registeredUsers;
  delete configPayload.donationOrders;
  delete configPayload.donationHistory;
  delete configPayload.topSpenders;
  delete configPayload.serverUpdates;
  delete configPayload._currentMonthKey;
  delete configPayload._updatedAt;
  const serialized = JSON.stringify(configPayload);
  const storedPayload = await db
    .prepare('SELECT value, updated_at FROM site_config WHERE key = ? LIMIT 1')
    .bind('site_data')
    .first();
  let syncedAt = storedPayload?.updated_at || updatedAt;
  if (migration?.value !== '2' || storedPayload?.value !== serialized) {
    syncedAt = new Date().toISOString();
    await db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('site_data', serialized, syncedAt)
      .run();
    await db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('vehicle_catalog_v1', '2', syncedAt)
      .run();
  }
  await syncVehicleTable(db, vehicles);

  const topic = 'Katalog Donasi Kendaraan Resmi';
  const content = buildVehicleCatalogKnowledge(vehicles, siteData.propertyInfo || null);
  const existingKnowledge = await db
    .prepare('SELECT id, content FROM ai_knowledge_base WHERE topic = ? LIMIT 1')
    .bind(topic)
    .first();
  if (!existingKnowledge) {
    await db
      .prepare('INSERT INTO ai_knowledge_base (category, topic, content, source) VALUES (?, ?, ?, ?)')
      .bind('vehicles', topic, content, 'system')
      .run();
  } else if (existingKnowledge.content !== content) {
    await db
      .prepare("UPDATE ai_knowledge_base SET content = ?, source = 'system', updated_at = ? WHERE id = ?")
      .bind(content, new Date().toISOString(), existingKnowledge.id)
      .run();
  }
  return syncedAt;
}

const _ensuredDbs = new WeakMap();

export async function ensureTables(db) {
  if (!db) return;
  if (_ensuredDbs.has(db)) {
    return _ensuredDbs.get(db);
  }
  const runPromise = _runEnsureTables(db).catch((err) => {
    _ensuredDbs.delete(db);
    throw err;
  });
  _ensuredDbs.set(db, runPromise);
  return runPromise;
}

async function _runEnsureTables(db) {
  const ddlStatements = [
    db.prepare("CREATE TABLE IF NOT EXISTS site_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT DEFAULT (datetime('now')))"),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS verification_settings (
        guild_id TEXT PRIMARY KEY,
        config_json TEXT NOT NULL,
        message_id TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare("CREATE TABLE IF NOT EXISTS discord_users (id TEXT PRIMARY KEY, username TEXT NOT NULL, avatar TEXT, role TEXT DEFAULT 'member', last_login TEXT DEFAULT (datetime('now')))"),
    db.prepare("CREATE TABLE IF NOT EXISTS top_spenders (id INTEGER PRIMARY KEY AUTOINCREMENT, nama_ic TEXT NOT NULL, discord_id TEXT DEFAULT '', discord_username TEXT DEFAULT '', total_donasi INTEGER NOT NULL DEFAULT 0, badge_title TEXT DEFAULT '🥉 Bronze Citizen', periode TEXT NOT NULL DEFAULT 'monthly', month_key TEXT DEFAULT '', is_anonymous INTEGER NOT NULL DEFAULT 0, avatar TEXT DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))"),
    db.prepare("CREATE TABLE IF NOT EXISTS registered_users (discord_id TEXT PRIMARY KEY, username TEXT NOT NULL, global_name TEXT DEFAULT '', avatar TEXT DEFAULT '', avatar_url TEXT DEFAULT '', custom_avatar_url TEXT DEFAULT '', banner_preset TEXT DEFAULT 'obsidian', avatar_frame TEXT DEFAULT 'default', ucp_name TEXT DEFAULT '', ic_name TEXT DEFAULT '', faction_name TEXT DEFAULT '', platform TEXT DEFAULT 'PC', device TEXT DEFAULT 'PC', bio TEXT DEFAULT '', is_anonymous_spender INTEGER NOT NULL DEFAULT 0, is_anonymous_sultan INTEGER NOT NULL DEFAULT 0, show_online_status INTEGER NOT NULL DEFAULT 1, notify_popup INTEGER NOT NULL DEFAULT 1, notify_sound INTEGER NOT NULL DEFAULT 1, compact_mobile_ui INTEGER NOT NULL DEFAULT 0, session_version INTEGER NOT NULL DEFAULT 1, role TEXT NOT NULL DEFAULT 'user', can_access_admin_panel INTEGER NOT NULL DEFAULT 0, is_lhnews INTEGER NOT NULL DEFAULT 0, permission_managed INTEGER NOT NULL DEFAULT 0, ucp_password_hash TEXT DEFAULT '', ucp_password_salt TEXT DEFAULT '', session_token TEXT DEFAULT '', session_expires_at TEXT DEFAULT '', total_donated INTEGER NOT NULL DEFAULT 0, total_donation_month INTEGER NOT NULL DEFAULT 0, total_donation_all INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')), last_login_at TEXT DEFAULT (datetime('now')))"),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS user_sessions (
        session_id TEXT PRIMARY KEY,
        discord_id TEXT NOT NULL,
        user_agent TEXT DEFAULT '',
        device_label TEXT DEFAULT '',
        browser_label TEXT DEFAULT '',
        ip_hint TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now')),
        last_active_at TEXT DEFAULT (datetime('now'))
      )`
    ),
    db.prepare("CREATE TABLE IF NOT EXISTS donation_orders (id INTEGER PRIMARY KEY AUTOINCREMENT, order_code TEXT DEFAULT '', discord_id TEXT NOT NULL, discord_username TEXT DEFAULT '', ucp_name TEXT NOT NULL, ic_name TEXT NOT NULL, item_type TEXT DEFAULT 'vehicle', item_id TEXT DEFAULT '', item_name TEXT DEFAULT '', vehicle_id TEXT DEFAULT '', vehicle_name TEXT NOT NULL, model_id INTEGER DEFAULT 0, base_price INTEGER NOT NULL DEFAULT 0, final_price INTEGER NOT NULL DEFAULT 0, price INTEGER NOT NULL DEFAULT 0, promo_code TEXT DEFAULT '', voucher_code TEXT NOT NULL DEFAULT '', streamer_name TEXT DEFAULT '', discount_amount INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))"),
    db.prepare("CREATE TABLE IF NOT EXISTS donation_history (id INTEGER PRIMARY KEY AUTOINCREMENT, discord_id TEXT DEFAULT '', username TEXT DEFAULT '', ic_name TEXT NOT NULL, item_name TEXT NOT NULL DEFAULT 'Donasi Paket / Custom', amount INTEGER NOT NULL DEFAULT 0, month_key TEXT NOT NULL DEFAULT '', created_at TEXT DEFAULT (datetime('now')))"),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS finance_transactions (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL DEFAULT 'expense',
        category TEXT NOT NULL DEFAULT 'Operasional Lainnya',
        title TEXT NOT NULL,
        amount INTEGER NOT NULL DEFAULT 0,
        description TEXT DEFAULT '',
        proof_image TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        submitted_by_id TEXT DEFAULT '',
        submitted_by_name TEXT DEFAULT '',
        approved_by_id TEXT DEFAULT '',
        approved_by_name TEXT DEFAULT '',
        month_key TEXT NOT NULL DEFAULT '',
        created_at TEXT DEFAULT (datetime('now')),
        approved_at TEXT DEFAULT ''
      )`
    ),
    db.prepare("CREATE TABLE IF NOT EXISTS ai_knowledge_base (id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT DEFAULT 'general', topic TEXT NOT NULL, content TEXT NOT NULL, source TEXT DEFAULT 'admin', usage_count INTEGER NOT NULL DEFAULT 0, updated_at TEXT DEFAULT (datetime('now')))"),
    db.prepare("CREATE TABLE IF NOT EXISTS ai_chat_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, role_type TEXT NOT NULL DEFAULT 'public', user_id TEXT DEFAULT 'anonymous', prompt TEXT NOT NULL, response TEXT NOT NULL, provider_used TEXT DEFAULT '', was_helpful INTEGER DEFAULT NULL, created_at TEXT DEFAULT (datetime('now')))"),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS server_updates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        version TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Server & Gameplay',
        highlights TEXT NOT NULL DEFAULT '[]',
        image_url TEXT NOT NULL DEFAULT '',
        is_pinned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS bug_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_code TEXT NOT NULL UNIQUE,
        user_discord_id TEXT NOT NULL,
        discord_id TEXT DEFAULT '',
        user_discord_name TEXT NOT NULL DEFAULT '',
        username TEXT DEFAULT '',
        ucp_name TEXT DEFAULT '',
        character_name TEXT DEFAULT '',
        ic_name TEXT DEFAULT '',
        category TEXT NOT NULL DEFAULT 'Bug In-Game / Server',
        priority TEXT NOT NULL DEFAULT 'Normal',
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        evidence_url TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'OPEN',
        handled_by_discord_id TEXT DEFAULT '',
        handled_by_name TEXT DEFAULT '',
        handled_by TEXT DEFAULT '',
        handled_by_role TEXT DEFAULT '',
        handled_by_avatar TEXT DEFAULT '',
        handled_by_is_founder INTEGER NOT NULL DEFAULT 0,
        replies_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS report_replies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        report_id INTEGER NOT NULL,
        sender_discord_id TEXT NOT NULL DEFAULT '',
        sender_name TEXT NOT NULL DEFAULT '',
        sender_role TEXT NOT NULL DEFAULT 'Warga',
        is_staff INTEGER NOT NULL DEFAULT 0,
        is_founder INTEGER NOT NULL DEFAULT 0,
        message TEXT NOT NULL,
        attachment_url TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS uploaded_images (
        id TEXT PRIMARY KEY,
        uploader_discord_id TEXT NOT NULL DEFAULT '',
        mime_type TEXT NOT NULL,
        data_base64 TEXT NOT NULL,
        byte_size INTEGER NOT NULL DEFAULT 0,
        filename TEXT NOT NULL DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS admin_audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_discord_id TEXT NOT NULL DEFAULT '',
        actor_name TEXT NOT NULL DEFAULT 'System',
        actor_role TEXT NOT NULL DEFAULT 'Admin',
        action_type TEXT NOT NULL,
        action TEXT DEFAULT '',
        target TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL,
        detail TEXT DEFAULT '',
        source TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT DEFAULT (datetime('now'))
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS promo_codes (
        code TEXT PRIMARY KEY,
        type TEXT NOT NULL DEFAULT 'promo',
        owner_name TEXT NOT NULL DEFAULT '',
        discount_percent INTEGER NOT NULL DEFAULT 0,
        discount_flat INTEGER NOT NULL DEFAULT 0,
        bonus_item TEXT NOT NULL DEFAULT '',
        max_uses INTEGER NOT NULL DEFAULT 0,
        used_count INTEGER NOT NULL DEFAULT 0,
        total_revenue INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT (datetime('now'))
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS promo_vouchers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        promo_type TEXT NOT NULL DEFAULT 'promo',
        label TEXT NOT NULL DEFAULT '',
        streamer_name TEXT NOT NULL DEFAULT '',
        discount_type TEXT NOT NULL DEFAULT 'percent',
        discount_value INTEGER NOT NULL DEFAULT 10,
        bonus_item TEXT NOT NULL DEFAULT '',
        max_uses INTEGER NOT NULL DEFAULT 0,
        used_count INTEGER NOT NULL DEFAULT 0,
        total_revenue INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        expires_at TEXT NOT NULL DEFAULT '',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS city_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Event Komunitas',
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL DEFAULT '',
        location_ic TEXT NOT NULL DEFAULT '',
        reward TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        image_url TEXT NOT NULL DEFAULT '',
        is_featured INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL DEFAULT '',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS city_news (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        summary TEXT DEFAULT '',
        content TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Breaking News',
        cover_image TEXT DEFAULT '',
        author_discord_id TEXT DEFAULT '',
        author_ic_name TEXT DEFAULT '',
        author_role_title TEXT DEFAULT 'Jurnalis LHNews',
        is_breaking INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'published',
        views INTEGER NOT NULL DEFAULT 0,
        reactions TEXT NOT NULL DEFAULT '{"like":0,"shock":0,"laugh":0}',
        reactions_json TEXT NOT NULL DEFAULT '{"like":0,"shock":0,"laugh":0}',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS news_reactions_log (
        news_id INTEGER NOT NULL,
        user_key TEXT NOT NULL,
        reaction TEXT NOT NULL,
        reaction_type TEXT DEFAULT '',
        updated_at TEXT DEFAULT (datetime('now')),
        PRIMARY KEY (news_id, user_key)
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS news_views_log (
        news_id INTEGER NOT NULL,
        viewer_key TEXT NOT NULL,
        viewed_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (news_id, viewer_key)
      )`
    ),
  ];

  if (typeof db.batch === 'function') {
    await db.batch(ddlStatements);
  } else {
    for (const stmt of ddlStatements) {
      await stmt.run();
    }
  }

  await ensureVehicleTableSchema(db);

  const migrationTables = [
    'top_spenders',
    'registered_users',
    'bug_reports',
    'report_replies',
    'donation_orders',
    'promo_vouchers',
    'promo_codes',
    'city_news',
    'news_reactions_log',
    'admin_audit_logs',
    'server_updates',
    'city_events',
  ];
  const tableColsMap = new Map();
  try {
    const pragmaStmts = migrationTables.map((t) => db.prepare(`PRAGMA table_info(${t})`));
    const pragmaResults = typeof db.batch === 'function'
      ? await db.batch(pragmaStmts)
      : await Promise.all(pragmaStmts.map((s) => s.all()));
    migrationTables.forEach((t, idx) => {
      const rows = Array.isArray(pragmaResults?.[idx]?.results) ? pragmaResults[idx].results : [];
      tableColsMap.set(t, new Set(rows.map((c) => c.name)));
    });
  } catch (pragmaErr) {
    console.warn('[D1 PRAGMA batch warning, falling back]:', pragmaErr?.message || pragmaErr);
  }

  const getExistingCols = async (tableName) => {
    if (tableColsMap.has(tableName)) return tableColsMap.get(tableName);
    const { results } = await db.prepare(`PRAGMA table_info(${tableName})`).all();
    const set = new Set((Array.isArray(results) ? results : []).map((c) => c.name));
    tableColsMap.set(tableName, set);
    return set;
  };

  const alterStmts = [];
  const queueAddColumns = async (tableName, columns) => {
    try {
      const existingCols = await getExistingCols(tableName);
      for (const [col, def] of columns) {
        if (!existingCols.has(col)) {
          alterStmts.push({ tableName, col, stmt: db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${col} ${def}`) });
        }
      }
    } catch (err) {
      console.warn(`[D1 ${tableName} migration warning]:`, err?.message || err);
    }
  };

  let backfillTopSpenderMonth = false;
  try {
    const colNames = await getExistingCols('top_spenders');
    if (!colNames.has('discord_id')) {
      alterStmts.push({ tableName: 'top_spenders', col: 'discord_id', stmt: db.prepare("ALTER TABLE top_spenders ADD COLUMN discord_id TEXT DEFAULT ''") });
    }
    if (!colNames.has('month_key')) {
      alterStmts.push({ tableName: 'top_spenders', col: 'month_key', stmt: db.prepare("ALTER TABLE top_spenders ADD COLUMN month_key TEXT DEFAULT ''") });
      backfillTopSpenderMonth = true;
    }
  } catch (err) {
    console.warn('[D1 top_spenders migration warning]:', err?.message || err);
  }

  await queueAddColumns('registered_users', [
    ['avatar', "TEXT DEFAULT ''"],
    ['ucp_name', "TEXT DEFAULT ''"],
    ['ic_name', "TEXT DEFAULT ''"],
    ['platform', "TEXT DEFAULT 'PC'"],
    ['device', "TEXT DEFAULT 'PC'"],
    ['bio', "TEXT DEFAULT ''"],
    ['is_anonymous_spender', 'INTEGER NOT NULL DEFAULT 0'],
    ['is_anonymous_sultan', 'INTEGER NOT NULL DEFAULT 0'],
    ['notify_popup', 'INTEGER NOT NULL DEFAULT 1'],
    ['notify_sound', 'INTEGER NOT NULL DEFAULT 1'],
    ['total_donated', 'INTEGER NOT NULL DEFAULT 0'],
    ['total_donation_month', 'INTEGER NOT NULL DEFAULT 0'],
    ['total_donation_all', 'INTEGER NOT NULL DEFAULT 0'],
    ['avatar_frame', "TEXT DEFAULT 'default'"],
    ['custom_avatar_url', "TEXT DEFAULT ''"],
    ['banner_preset', "TEXT DEFAULT 'obsidian'"],
    ['faction_name', "TEXT DEFAULT ''"],
    ['show_online_status', 'INTEGER NOT NULL DEFAULT 1'],
    ['compact_mobile_ui', 'INTEGER NOT NULL DEFAULT 0'],
    ['session_version', 'INTEGER NOT NULL DEFAULT 1'],
    ['role', "TEXT NOT NULL DEFAULT 'user'"],
    ['can_access_admin_panel', 'INTEGER NOT NULL DEFAULT 0'],
    ['is_lhnews', 'INTEGER NOT NULL DEFAULT 0'],
    ['permission_managed', 'INTEGER NOT NULL DEFAULT 0'],
    ['ucp_password_hash', "TEXT DEFAULT ''"],
    ['ucp_password_salt', "TEXT DEFAULT ''"],
    ['session_token', "TEXT DEFAULT ''"],
    ['session_expires_at', "TEXT DEFAULT ''"],
    ['created_at', "TEXT DEFAULT ''"],
    ['updated_at', "TEXT DEFAULT ''"],
  ]);

  await queueAddColumns('bug_reports', [
    ['discord_id', "TEXT DEFAULT ''"],
    ['username', "TEXT DEFAULT ''"],
    ['ic_name', "TEXT DEFAULT ''"],
    ['handled_by_discord_id', "TEXT DEFAULT ''"],
    ['handled_by', "TEXT DEFAULT ''"],
    ['handled_by_avatar', "TEXT DEFAULT ''"],
    ['handled_by_is_founder', 'INTEGER NOT NULL DEFAULT 0'],
    ['replies_json', "TEXT NOT NULL DEFAULT '[]'"],
  ]);

  await queueAddColumns('report_replies', [
    ['is_founder', 'INTEGER NOT NULL DEFAULT 0'],
    ['attachment_url', "TEXT DEFAULT ''"],
  ]);

  await queueAddColumns('donation_orders', [
    ['order_code', "TEXT DEFAULT ''"],
    ['item_type', "TEXT DEFAULT 'vehicle'"],
    ['item_id', "TEXT DEFAULT ''"],
    ['item_name', "TEXT DEFAULT ''"],
    ['base_price', 'INTEGER NOT NULL DEFAULT 0'],
    ['final_price', 'INTEGER NOT NULL DEFAULT 0'],
    ['promo_code', "TEXT DEFAULT ''"],
    ['voucher_code', "TEXT NOT NULL DEFAULT ''"],
    ['streamer_name', "TEXT DEFAULT ''"],
    ['discount_amount', 'INTEGER NOT NULL DEFAULT 0'],
  ]);

  await queueAddColumns('promo_vouchers', [
    ['promo_type', "TEXT NOT NULL DEFAULT 'promo'"],
    ['bonus_item', "TEXT NOT NULL DEFAULT ''"],
    ['total_revenue', 'INTEGER NOT NULL DEFAULT 0'],
  ]);

  await queueAddColumns('promo_codes', [
    ['total_revenue', 'INTEGER NOT NULL DEFAULT 0'],
    ['bonus_item', "TEXT NOT NULL DEFAULT ''"],
  ]);

  await queueAddColumns('city_news', [
    ['reactions_json', 'TEXT NOT NULL DEFAULT \'{"like":0,"shock":0,"laugh":0}\''],
  ]);

  await queueAddColumns('news_reactions_log', [
    ['reaction_type', "TEXT DEFAULT ''"],
  ]);

  await queueAddColumns('admin_audit_logs', [
    ['action', "TEXT DEFAULT ''"],
    ['detail', "TEXT DEFAULT ''"],
  ]);

  await queueAddColumns('server_updates', [
    ['image_url', "TEXT NOT NULL DEFAULT ''"],
  ]);

  await queueAddColumns('city_events', [
    ['image_url', "TEXT NOT NULL DEFAULT ''"],
  ]);

  for (const item of alterStmts) {
    try {
      await item.stmt.run();
    } catch (colErr) {
      console.warn(`[D1 ${item.tableName}.${item.col} migration warning]:`, colErr?.message || colErr);
    }
  }

  if (backfillTopSpenderMonth) {
    try {
      await db
        .prepare("UPDATE top_spenders SET month_key = ? WHERE periode = 'monthly' AND (month_key IS NULL OR month_key = '')")
        .bind(getJakartaMonthKey())
        .run();
    } catch {}
  }

  try {
    await db
      .prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_donation_orders_order_code ON donation_orders(order_code) WHERE order_code IS NOT NULL AND order_code != ''")
      .run();
  } catch (err) {
    console.warn('[D1 donation_orders index warning]:', err?.message || err);
  }

  // Backfill alias columns & sinkronisasi dua arah promo_vouchers <-> promo_codes (aman dijalankan berulang)
  const syncStmts = [
    db.prepare("UPDATE registered_users SET avatar = avatar_url WHERE COALESCE(avatar, '') = '' AND COALESCE(avatar_url, '') != ''"),
    db.prepare("UPDATE registered_users SET device = platform WHERE COALESCE(device, '') = '' AND COALESCE(platform, '') != ''"),
    db.prepare('UPDATE registered_users SET is_anonymous_sultan = is_anonymous_spender WHERE is_anonymous_sultan = 0 AND is_anonymous_spender = 1'),
    db.prepare('UPDATE registered_users SET total_donation_all = total_donated WHERE total_donation_all = 0 AND total_donated > 0'),
    db.prepare("UPDATE registered_users SET created_at = last_login_at WHERE COALESCE(created_at, '') = '' AND COALESCE(last_login_at, '') != ''"),
    db.prepare("UPDATE registered_users SET updated_at = last_login_at WHERE COALESCE(updated_at, '') = '' AND COALESCE(last_login_at, '') != ''"),
    db.prepare("UPDATE donation_orders SET item_id = vehicle_id WHERE COALESCE(item_id, '') = '' AND COALESCE(vehicle_id, '') != ''"),
    db.prepare("UPDATE donation_orders SET item_name = vehicle_name WHERE COALESCE(item_name, '') = '' AND COALESCE(vehicle_name, '') != ''"),
    db.prepare('UPDATE donation_orders SET final_price = price WHERE final_price = 0 AND price > 0'),
    db.prepare('UPDATE donation_orders SET base_price = price + discount_amount WHERE base_price = 0 AND price > 0'),
    db.prepare("UPDATE donation_orders SET promo_code = voucher_code WHERE COALESCE(promo_code, '') = '' AND COALESCE(voucher_code, '') != ''"),
    db.prepare("UPDATE donation_orders SET order_code = 'ORD-' || id WHERE COALESCE(order_code, '') = ''"),
    db.prepare("UPDATE bug_reports SET discord_id = user_discord_id WHERE COALESCE(discord_id, '') = '' AND COALESCE(user_discord_id, '') != ''"),
    db.prepare("UPDATE bug_reports SET username = user_discord_name WHERE COALESCE(username, '') = '' AND COALESCE(user_discord_name, '') != ''"),
    db.prepare("UPDATE bug_reports SET ic_name = character_name WHERE COALESCE(ic_name, '') = '' AND COALESCE(character_name, '') != ''"),
    db.prepare("UPDATE bug_reports SET handled_by = handled_by_name WHERE COALESCE(handled_by, '') = '' AND COALESCE(handled_by_name, '') != ''"),
    db.prepare("UPDATE city_news SET reactions_json = reactions WHERE COALESCE(reactions_json, '') IN ('', '{}') AND COALESCE(reactions, '') != ''"),
    db.prepare("UPDATE news_reactions_log SET reaction_type = reaction WHERE COALESCE(reaction_type, '') = '' AND COALESCE(reaction, '') != ''"),
    db.prepare("UPDATE admin_audit_logs SET action = action_type WHERE COALESCE(action, '') = '' AND COALESCE(action_type, '') != ''"),
    db.prepare("UPDATE admin_audit_logs SET detail = summary WHERE COALESCE(detail, '') = '' AND COALESCE(summary, '') != ''"),
    db.prepare(
      `INSERT OR IGNORE INTO promo_codes (code, type, owner_name, discount_percent, discount_flat, bonus_item, max_uses, used_count, total_revenue, is_active, created_at)
       SELECT UPPER(code), promo_type, streamer_name,
              CASE WHEN discount_type = 'percent' THEN discount_value ELSE 0 END,
              CASE WHEN discount_type = 'fixed' THEN discount_value ELSE 0 END,
              bonus_item, max_uses, used_count, COALESCE(total_revenue, 0), is_active, created_at
       FROM promo_vouchers`
    ),
    db.prepare(
      `INSERT OR IGNORE INTO promo_vouchers (code, promo_type, label, streamer_name, discount_type, discount_value, bonus_item, max_uses, used_count, total_revenue, is_active, expires_at, created_at, updated_at)
       SELECT UPPER(code), type, CASE WHEN COALESCE(owner_name, '') != '' THEN 'Promo ' || owner_name ELSE 'Promo ' || UPPER(code) END,
              owner_name,
              CASE WHEN discount_flat > 0 AND discount_percent = 0 THEN 'fixed' ELSE 'percent' END,
              CASE WHEN discount_flat > 0 AND discount_percent = 0 THEN discount_flat ELSE discount_percent END,
              bonus_item, max_uses, used_count, COALESCE(total_revenue, 0), is_active, '', created_at, created_at
       FROM promo_codes`
    ),
  ];
  if (typeof db.batch === 'function') {
    try {
      await db.batch(syncStmts);
    } catch {
      for (const stmt of syncStmts) {
        try {
          await stmt.run();
        } catch {}
      }
    }
  } else {
    for (const stmt of syncStmts) {
      try {
        await stmt.run();
      } catch {}
    }
  }
}

export async function getVerificationSettings(db, guildId) {
  await ensureTables(db);
  const row = await db
    .prepare('SELECT config_json, message_id, updated_at FROM verification_settings WHERE guild_id = ? LIMIT 1')
    .bind(String(guildId))
    .first();
  if (!row) return null;
  return {
    config: JSON.parse(row.config_json),
    messageId: String(row.message_id || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function saveVerificationSettings(db, { guildId, config, messageId }) {
  await ensureTables(db);
  const updatedAt = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO verification_settings (guild_id, config_json, message_id, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(guild_id) DO UPDATE SET
         config_json = excluded.config_json,
         message_id = excluded.message_id,
         updated_at = excluded.updated_at`
    )
    .bind(String(guildId), JSON.stringify(config), String(messageId || ''), updatedAt)
    .run();
  return updatedAt;
}

export function normalizeTopSpender(item = {}) {
  const periode = item.periode === 'all_time' ? 'all_time' : 'monthly';
  const total = Math.max(0, Math.round(Number(item.total_donasi ?? item.totalDonasi ?? 0) || 0));
  const rawBadge = String(item.badge_title ?? item.badgeTitle ?? '').trim();
  const badge_title = !rawBadge || rawBadge === '__auto__' ? calculateSpenderTier(total) : rawBadge;
  const month_key =
    periode === 'monthly'
      ? String(item.month_key ?? item.monthKey ?? '').trim() || getJakartaMonthKey()
      : '';
  const namaIc = String(item.nama_ic ?? item.namaIc ?? item.name ?? 'Warga_Kota').trim() || 'Warga_Kota';
  const discordId = String(item.discord_id ?? item.discordId ?? '').trim();
  return {
    ...(item.id !== undefined && item.id !== null && Number.isFinite(Number(item.id)) ? { id: Number(item.id) } : {}),
    nama_ic: namaIc,
    discord_id: discordId,
    discord_username: String(item.discord_username ?? item.discordUsername ?? '').trim(),
    total_donasi: total,
    badge_title,
    periode,
    month_key,
    is_anonymous: Boolean(item.is_anonymous ?? item.isAnonymous),
    avatar: String(item.avatar || '').trim(),
    sort_order: Number.isFinite(Number(item.sort_order ?? item.sortOrder)) ? Number(item.sort_order ?? item.sortOrder) : 0,
  };
}

export async function isDatabaseInitialized(db) {
  if (!db) return false;
  await ensureTables(db);
  const initFlag = await db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('initialized').first();
  if (initFlag?.value === '1') return true;
  const existingSite = await db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('site_data').first();
  if (existingSite?.value) {
    await db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('initialized', '1', new Date().toISOString())
      .run();
    return true;
  }
  return false;
}

export async function ensureTopSpendersSeeded(db) {
  await ensureTables(db);
  const seededFlag = await db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('top_spenders_seeded').first();
  if (seededFlag?.value === '1') return;
  const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM top_spenders').first();
  const count = Number(countRow?.cnt || 0);
  if (count > 0 || (await isDatabaseInitialized(db))) {
    if (count > 0) {
      await db.prepare("INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, '1', ?)").bind('top_spenders_seeded', new Date().toISOString()).run();
    }
    return;
  }

  const seedData = getDefaultSiteData();
  const initialSpenders = Array.isArray(seedData?.topSpenders) ? seedData.topSpenders : [];
  const nowIso = new Date().toISOString();
  for (const raw of initialSpenders) {
    const s = normalizeTopSpender(raw);
    await db
      .prepare(
        `INSERT INTO top_spenders (nama_ic, discord_id, discord_username, total_donasi, badge_title, periode, month_key, is_anonymous, avatar, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        s.nama_ic,
        s.discord_id,
        s.discord_username,
        s.total_donasi,
        s.badge_title,
        s.periode,
        s.month_key,
        s.is_anonymous ? 1 : 0,
        s.avatar,
        s.sort_order,
        nowIso,
        nowIso
      )
      .run();
  }

  await db
    .prepare("INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, '1', ?)")
    .bind('top_spenders_seeded', nowIso)
    .run();
}

export async function getTopSpendersFromDb(db, periode = null, { currentMonthOnly = false } = {}) {
  await ensureTopSpendersSeeded(db);
  const currentMonth = getJakartaMonthKey();
  const query =
    periode === 'monthly' || periode === 'all_time'
      ? db
          .prepare(
            `SELECT id, nama_ic, discord_id, discord_username, total_donasi, badge_title, periode, month_key, is_anonymous, avatar, sort_order, created_at, updated_at
             FROM top_spenders
             WHERE periode = ?
             ORDER BY total_donasi DESC, sort_order ASC, id ASC`
          )
          .bind(periode)
      : db.prepare(
          `SELECT id, nama_ic, discord_id, discord_username, total_donasi, badge_title, periode, month_key, is_anonymous, avatar, sort_order, created_at, updated_at
           FROM top_spenders
           ORDER BY total_donasi DESC, sort_order ASC, id ASC`
        );

  const { results } = await query.all();
  const mapped = (Array.isArray(results) ? results : []).map((row) => ({
    ...normalizeTopSpender(row),
    created_at: row.created_at || '',
    updated_at: row.updated_at || '',
  }));
  if (!currentMonthOnly) return mapped;
  const currentMonthlyMatches = mapped.filter((item) => item.periode !== 'monthly' || item.month_key === currentMonth);
  const hasCurrentMonthly = currentMonthlyMatches.some((item) => item.periode === 'monthly');
  return hasCurrentMonthly ? currentMonthlyMatches : mapped;
}

export async function accumulateTopSpenderDonation(db, input = {}) {
  await ensureTables(db);
  const nowIso = new Date().toISOString();
  const currentMonth = getJakartaMonthKey();
  const periode = input.periode === 'all_time' ? 'all_time' : 'monthly';
  const amount = Math.max(0, Math.round(Number(input.amount ?? input.total_donasi ?? 0) || 0));
  const discordId = String(input.discord_id ?? input.discordId ?? '').trim();
  const discordUsername = String(input.discord_username ?? input.discordUsername ?? '').trim().replace(/^@/, '');
  const namaIc = String(input.nama_ic ?? input.name ?? '').trim() || discordUsername || 'Warga_Kota';
  const avatar = String(input.avatar || '').trim();
  const autoTier = input.auto_tier !== false;
  const mode = input.mode === 'set' ? 'set' : 'add';
  const syncAllTime = input.sync_all_time !== false && periode === 'monthly';

  const upsertForPeriod = async (targetPeriod) => {
    const targetMonthKey = targetPeriod === 'monthly' ? currentMonth : '';
    const { results } = await db
      .prepare(
        targetPeriod === 'monthly'
          ? 'SELECT * FROM top_spenders WHERE periode = ? AND month_key = ?'
          : 'SELECT * FROM top_spenders WHERE periode = ?'
      )
      .bind(...(targetPeriod === 'monthly' ? [targetPeriod, targetMonthKey] : [targetPeriod]))
      .all();

    const rows = Array.isArray(results) ? results : [];
    const existing = rows.find((r) => {
      if (discordId && String(r.discord_id || '').trim() === discordId) return true;
      if (discordUsername && String(r.discord_username || '').trim().replace(/^@/, '').toLowerCase() === discordUsername.toLowerCase()) return true;
      return namaIc && String(r.nama_ic || '').trim().toLowerCase() === namaIc.toLowerCase();
    });

    if (existing) {
      const nextTotal = mode === 'set' && targetPeriod === periode
        ? amount
        : (Number(existing.total_donasi) || 0) + amount;
      const nextBadge =
        autoTier || !input.badge_title || input.badge_title === '__auto__'
          ? calculateSpenderTier(nextTotal)
          : String(input.badge_title).trim();
      const nextAvatar = avatar || String(existing.avatar || '').trim();
      const nextDiscordId = discordId || String(existing.discord_id || '').trim();
      const nextDiscordUsername = discordUsername || String(existing.discord_username || '').trim();
      const nextNamaIc = namaIc && namaIc !== 'Warga_Kota' ? namaIc : existing.nama_ic;
      const nextAnon = typeof input.is_anonymous === 'boolean' ? (input.is_anonymous ? 1 : 0) : Number(existing.is_anonymous || 0);

      await db
        .prepare(
          `UPDATE top_spenders
           SET nama_ic = ?, discord_id = ?, discord_username = ?, total_donasi = ?, badge_title = ?, is_anonymous = ?, avatar = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(nextNamaIc, nextDiscordId, nextDiscordUsername, nextTotal, nextBadge, nextAnon, nextAvatar, nowIso, existing.id)
        .run();
      return { id: existing.id, total_donasi: nextTotal, badge_title: nextBadge, accumulated: true };
    }

    const nextBadge =
      autoTier || !input.badge_title || input.badge_title === '__auto__'
        ? calculateSpenderTier(amount)
        : String(input.badge_title).trim();
    const res = await db
      .prepare(
        `INSERT INTO top_spenders (nama_ic, discord_id, discord_username, total_donasi, badge_title, periode, month_key, is_anonymous, avatar, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        namaIc,
        discordId,
        discordUsername,
        amount,
        nextBadge,
        targetPeriod,
        targetMonthKey,
        input.is_anonymous ? 1 : 0,
        avatar,
        Number(input.sort_order || 0),
        nowIso,
        nowIso
      )
      .run();
    return { id: res?.meta?.last_row_id || null, total_donasi: amount, badge_title: nextBadge, accumulated: false };
  };

  const primaryResult = await upsertForPeriod(periode);
  if (syncAllTime && amount > 0) {
    await upsertForPeriod('all_time');
  }
  if (discordId && amount > 0) {
    try {
      const monthColClause = periode === 'monthly' ? ', total_donation_month = COALESCE(total_donation_month, 0) + ?' : '';
      const binds = periode === 'monthly'
        ? [amount, amount, amount, nowIso, discordId]
        : [amount, amount, nowIso, discordId];
      await db
        .prepare(
          `UPDATE registered_users
           SET total_donated = COALESCE(total_donated, 0) + ?,
               total_donation_all = COALESCE(total_donation_all, 0) + ?${monthColClause},
               updated_at = ?
           WHERE discord_id = ?`
        )
        .bind(...binds)
        .run();
    } catch {}
  }
  if (amount > 0 && mode === 'add') {
    const itemName = String(input.item_name || input.vehicle_name || 'Donasi Paket / Custom').trim() || 'Donasi Paket / Custom';
    try {
      await recordDonationHistory(db, {
        discord_id: discordId,
        username: discordUsername,
        ic_name: namaIc,
        item_name: itemName,
        amount,
        month_key: currentMonth,
      });
    } catch {}
  }
  await touchSiteConfigUpdatedAt(db);
  return primaryResult;
}

export async function recordDonationHistory(db, entry = {}) {
  if (!db) return null;
  await ensureTables(db);
  const amount = Math.max(0, Math.round(Number(entry.amount || 0) || 0));
  if (amount <= 0) return null;
  const res = await db
    .prepare(
      `INSERT INTO donation_history (discord_id, username, ic_name, item_name, amount, month_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      String(entry.discord_id || '').trim(),
      String(entry.username || '').trim().replace(/^@/, ''),
      String(entry.ic_name || 'Warga_Kota').trim(),
      String(entry.item_name || 'Donasi Paket / Custom').trim(),
      amount,
      String(entry.month_key || getJakartaMonthKey()).trim(),
      new Date().toISOString()
    )
    .run();
  return res?.meta?.last_row_id || null;
}

export async function getDonationHistoryFromDb(db, { discordId = null, limit = 300 } = {}) {
  if (!db) return [];
  await ensureTables(db);
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 300));
  const query = discordId
    ? db
        .prepare(
          `SELECT id, discord_id, username, ic_name, item_name, amount, month_key, created_at
           FROM donation_history WHERE discord_id = ? ORDER BY id DESC LIMIT ?`
        )
        .bind(String(discordId), safeLimit)
    : db
        .prepare(
          `SELECT id, discord_id, username, ic_name, item_name, amount, month_key, created_at
           FROM donation_history ORDER BY id DESC LIMIT ?`
        )
        .bind(safeLimit);
  const { results } = await query.all();
  return Array.isArray(results) ? results : [];
}

export function normalizeRegisteredRole(rawRole) {
  const r = String(rawRole || '').trim().toLowerCase();
  if (r === 'owner' || r === 'founder') return 'owner';
  if (r === 'admin') return 'admin';
  if (r === 'staff' || r === 'helper') return 'staff';
  if (r === 'lhnews' || r === 'news' || r === 'journalist' || r === 'pewarta') return 'lhnews';
  return 'user';
}

export async function upsertRegisteredUser(
  db,
  {
    discordId,
    username,
    globalName,
    avatarUrl,
    role = undefined,
    canAccessAdminPanel = undefined,
    isLhNews = undefined,
    sessionTokenHash = '',
    sessionExpiresAt = '',
    forceOwner = false,
  }
) {
  if (!db || !/^\d{17,20}$/.test(String(discordId || ''))) return;
  await ensureTables(db);
  const nowIso = new Date().toISOString();
  const existing = await db
    .prepare('SELECT role, can_access_admin_panel, is_lhnews, permission_managed FROM registered_users WHERE discord_id = ? LIMIT 1')
    .bind(String(discordId))
    .first();

  const isManaged = Number(existing?.permission_managed) === 1;
  let nextRole = existing ? normalizeRegisteredRole(existing.role) : 'user';
  let nextCanAdmin = existing ? (Number(existing.can_access_admin_panel) === 1 ? 1 : 0) : 0;
  let nextIsLhNews = existing ? (Number(existing.is_lhnews) === 1 ? 1 : 0) : 0;

  if (forceOwner) {
    nextRole = 'owner';
    nextCanAdmin = 1;
    nextIsLhNews = 1;
  } else if (!isManaged && role !== undefined) {
    nextRole = normalizeRegisteredRole(role);
    if (nextRole === 'owner') {
      nextCanAdmin = 1;
      nextIsLhNews = 1;
    } else if (nextRole === 'user') {
      nextCanAdmin = 0;
      if (isLhNews !== undefined) nextIsLhNews = isLhNews ? 1 : 0;
    } else if (nextRole === 'lhnews') {
      nextCanAdmin = 0;
      nextIsLhNews = 1;
    } else if (canAccessAdminPanel !== undefined) {
      nextCanAdmin = canAccessAdminPanel ? 1 : 0;
    } else {
      nextCanAdmin = nextRole === 'admin' ? 1 : 0;
    }
  }

  const nextTokenHash = String(sessionTokenHash || '');
  const nextExpiresAt = String(sessionExpiresAt || '');

  await db
    .prepare(
      `INSERT INTO registered_users (
         discord_id, username, global_name, avatar, avatar_url, role, can_access_admin_panel, is_lhnews,
         session_token, session_expires_at, created_at, updated_at, last_login_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(discord_id) DO UPDATE SET
         username = excluded.username,
         global_name = excluded.global_name,
         avatar = excluded.avatar,
         avatar_url = excluded.avatar_url,
         role = ?,
         can_access_admin_panel = ?,
         is_lhnews = ?,
         session_token = CASE WHEN ? != '' THEN ? ELSE registered_users.session_token END,
         session_expires_at = CASE WHEN ? != '' THEN ? ELSE registered_users.session_expires_at END,
         updated_at = excluded.updated_at,
         last_login_at = excluded.last_login_at`
    )
    .bind(
      String(discordId),
      String(username || 'User'),
      String(globalName || username || 'User'),
      String(avatarUrl || ''),
      String(avatarUrl || ''),
      nextRole,
      nextCanAdmin,
      nextIsLhNews,
      nextTokenHash,
      nextExpiresAt,
      nowIso,
      nowIso,
      nowIso,
      nextRole,
      nextCanAdmin,
      nextIsLhNews,
      nextTokenHash,
      nextTokenHash,
      nextExpiresAt,
      nextExpiresAt
    )
    .run();
}

export async function updateUserPermissionInDb(
  db,
  { discordId, username = '', globalName = '', avatarUrl = '', role = 'user', canAccessAdminPanel = false, isLhNews = undefined }
) {
  const uid = String(discordId || '').trim();
  if (!/^\d{17,20}$/.test(uid)) throw new Error('Discord ID tidak valid.');
  await ensureTables(db);
  const normRole = normalizeRegisteredRole(role);
  const canAdminInt = normRole === 'owner' ? 1 : (normRole === 'admin' || normRole === 'staff') ? (canAccessAdminPanel ? 1 : 0) : 0;
  let isLhNewsInt = normRole === 'owner' || normRole === 'lhnews' ? 1 : 0;
  if (isLhNews !== undefined && normRole !== 'owner') {
    isLhNewsInt = isLhNews ? 1 : 0;
  } else if (isLhNews === undefined && normRole !== 'owner' && normRole !== 'lhnews') {
    const existingRow = await db.prepare('SELECT is_lhnews FROM registered_users WHERE discord_id = ? LIMIT 1').bind(uid).first();
    isLhNewsInt = Number(existingRow?.is_lhnews) === 1 ? 1 : 0;
  }
  const nowIso = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO registered_users (
         discord_id, username, global_name, avatar_url, role, can_access_admin_panel, is_lhnews, permission_managed, last_login_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(discord_id) DO UPDATE SET
         role = excluded.role,
         can_access_admin_panel = excluded.can_access_admin_panel,
         is_lhnews = excluded.is_lhnews,
         permission_managed = 1`
    )
    .bind(
      uid,
      String(username || `User_${uid.slice(-4)}`),
      String(globalName || username || `User_${uid.slice(-4)}`),
      String(avatarUrl || ''),
      normRole,
      canAdminInt,
      isLhNewsInt,
      nowIso
    )
    .run();

  const duRole = normRole === 'owner' ? 'founder' : normRole === 'admin' ? 'admin' : normRole === 'staff' ? 'staff' : 'member';
  await db
    .prepare(
      `INSERT INTO discord_users (id, username, avatar, role, last_login)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET role = excluded.role`
    )
    .bind(uid, String(globalName || username || `User_${uid.slice(-4)}`), String(avatarUrl || ''), duRole, nowIso)
    .run();

  return {
    discord_id: uid,
    role: normRole,
    can_access_admin_panel: canAdminInt,
    is_lhnews: isLhNewsInt,
    permission_managed: 1,
  };
}

let _lastBackfillAt = 0;

export async function backfillRegisteredUsers(db, staffList = []) {
  if (!db) return;
  const nowMs = Date.now();
  if (_lastBackfillAt > 0 && nowMs - _lastBackfillAt < 60000) return;
  _lastBackfillAt = nowMs;

  await ensureTables(db);
  const nowIso = new Date().toISOString();
  const backfillStmts = [];

  try {
    const [duRes, tsRes] = typeof db.batch === 'function'
      ? await db.batch([
          db.prepare('SELECT id, username, avatar, last_login FROM discord_users'),
          db.prepare("SELECT discord_id, discord_username, nama_ic, avatar, MAX(total_donasi) AS max_don FROM top_spenders WHERE COALESCE(discord_id, '') != '' GROUP BY discord_id"),
        ])
      : await Promise.all([
          db.prepare('SELECT id, username, avatar, last_login FROM discord_users').all(),
          db.prepare("SELECT discord_id, discord_username, nama_ic, avatar, MAX(total_donasi) AS max_don FROM top_spenders WHERE COALESCE(discord_id, '') != '' GROUP BY discord_id").all(),
        ]);

    for (const u of Array.isArray(duRes?.results) ? duRes.results : []) {
      const uid = String(u?.id || '').trim();
      if (!/^\d{17,20}$/.test(uid)) continue;
      backfillStmts.push(
        db
          .prepare(
            `INSERT INTO registered_users (discord_id, username, global_name, avatar_url, last_login_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(discord_id) DO UPDATE SET
               avatar_url = CASE WHEN COALESCE(registered_users.avatar_url, '') = '' THEN excluded.avatar_url ELSE registered_users.avatar_url END`
          )
          .bind(uid, String(u.username || 'User'), String(u.username || 'User'), String(u.avatar || ''), String(u.last_login || nowIso))
      );
    }

    for (const s of Array.isArray(staffList) ? staffList : []) {
      const uid = String(s?.discordId || s?.discord_id || '').trim();
      if (!/^\d{17,20}$/.test(uid)) continue;
      const uname = String(s?.name || `Staff_${uid.slice(-4)}`).trim();
      backfillStmts.push(
        db
          .prepare(
            `INSERT INTO registered_users (discord_id, username, global_name, avatar_url, last_login_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(discord_id) DO UPDATE SET
               avatar_url = CASE WHEN COALESCE(registered_users.avatar_url, '') = '' THEN excluded.avatar_url ELSE registered_users.avatar_url END`
          )
          .bind(uid, uname, uname, String(s?.avatar || ''), nowIso)
      );
    }

    for (const t of Array.isArray(tsRes?.results) ? tsRes.results : []) {
      const uid = String(t?.discord_id || '').trim();
      if (!/^\d{17,20}$/.test(uid)) continue;
      const uname = String(t?.discord_username || t?.nama_ic || `User_${uid.slice(-4)}`).trim();
      backfillStmts.push(
        db
          .prepare(
            `INSERT INTO registered_users (discord_id, username, global_name, avatar_url, ic_name, total_donated, last_login_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(discord_id) DO NOTHING`
          )
          .bind(uid, uname, uname, String(t?.avatar || ''), String(t?.nama_ic || ''), Number(t?.max_don || 0), nowIso)
      );
    }

    const CHUNK_SIZE = 50;
    for (let i = 0; i < backfillStmts.length; i += CHUNK_SIZE) {
      const chunk = backfillStmts.slice(i, i + CHUNK_SIZE);
      if (typeof db.batch === 'function') {
        await db.batch(chunk);
      } else {
        for (const stmt of chunk) await stmt.run();
      }
    }
  } catch (err) {
    console.warn('[D1 backfillRegisteredUsers warning]:', err?.message || err);
  }
}

export async function getRegisteredUsersFromDb(db) {
  await ensureTables(db);
  const { results } = await db
    .prepare(
      `SELECT discord_id, username, global_name, avatar, avatar_url, custom_avatar_url, ucp_name, ic_name, faction_name,
              platform, device, bio, is_anonymous_spender, is_anonymous_sultan, notify_popup, notify_sound, role,
              can_access_admin_panel, is_lhnews, permission_managed, session_expires_at,
              total_donated, total_donation_month, total_donation_all, created_at, updated_at, last_login_at
       FROM registered_users
       ORDER BY last_login_at DESC`
    )
    .all();
  return (Array.isArray(results) ? results : []).map((row) => {
    const isAnon = Boolean(row.is_anonymous_spender || row.is_anonymous_sultan);
    const totalAll = Math.max(Number(row.total_donation_all || 0), Number(row.total_donated || 0));
    return {
      ...row,
      avatar: String(row.avatar || row.avatar_url || ''),
      avatar_url: String(row.avatar_url || row.avatar || ''),
      device: String(row.device || row.platform || 'PC'),
      platform: String(row.platform || row.device || 'PC'),
      role: normalizeRegisteredRole(row.role),
      can_access_admin_panel: Number(row.can_access_admin_panel) === 1 ? 1 : 0,
      is_lhnews: Number(row.is_lhnews) === 1 ? 1 : 0,
      permission_managed: Number(row.permission_managed) === 1 ? 1 : 0,
      is_anonymous_spender: isAnon,
      is_anonymous_sultan: isAnon ? 1 : 0,
      notify_popup: row.notify_popup === undefined || row.notify_popup === null ? true : Boolean(row.notify_popup),
      notify_sound: row.notify_sound === undefined || row.notify_sound === null ? true : Boolean(row.notify_sound),
      total_donated: totalAll,
      total_donation_month: Number(row.total_donation_month || 0),
      total_donation_all: totalAll,
    };
  });
}

export async function getRegisteredUserById(db, discordId) {
  const uid = String(discordId || '').trim();
  if (!isValidCitizenAccountId(uid)) return null;
  await ensureTables(db);
  const row = await db
    .prepare(
      `SELECT discord_id, username, global_name, avatar, avatar_url, custom_avatar_url, banner_preset, avatar_frame,
              ucp_name, ic_name, faction_name, platform, device, bio, is_anonymous_spender, is_anonymous_sultan, show_online_status,
              notify_popup, notify_sound, compact_mobile_ui, session_version, role, can_access_admin_panel, is_lhnews,
              permission_managed, session_expires_at, total_donated, total_donation_month, total_donation_all,
              created_at, updated_at, last_login_at
       FROM registered_users WHERE discord_id = ? LIMIT 1`
    )
    .bind(uid)
    .first();
  if (!row) return null;
  const isAnon = Boolean(row.is_anonymous_spender || row.is_anonymous_sultan);
  const totalAll = Math.max(Number(row.total_donation_all || 0), Number(row.total_donated || 0));
  return {
    ...row,
    avatar: String(row.avatar || row.avatar_url || ''),
    avatar_url: String(row.avatar_url || row.avatar || ''),
    custom_avatar_url: String(row.custom_avatar_url || ''),
    banner_preset: String(row.banner_preset || 'obsidian'),
    avatar_frame: String(row.avatar_frame || 'default'),
    faction_name: String(row.faction_name || ''),
    device: String(row.device || row.platform || 'PC'),
    platform: String(row.platform || row.device || 'PC'),
    role: normalizeRegisteredRole(row.role),
    can_access_admin_panel: Number(row.can_access_admin_panel) === 1 ? 1 : 0,
    is_lhnews: Number(row.is_lhnews) === 1 ? 1 : 0,
    permission_managed: Number(row.permission_managed) === 1 ? 1 : 0,
    is_anonymous_spender: isAnon,
    is_anonymous_sultan: isAnon ? 1 : 0,
    show_online_status: row.show_online_status === undefined || row.show_online_status === null ? true : Boolean(row.show_online_status),
    notify_popup: row.notify_popup === undefined || row.notify_popup === null ? true : Boolean(row.notify_popup),
    notify_sound: row.notify_sound === undefined || row.notify_sound === null ? true : Boolean(row.notify_sound),
    compact_mobile_ui: Boolean(row.compact_mobile_ui),
    session_version: Math.max(1, Number(row.session_version) || 1),
    total_donated: totalAll,
    total_donation_month: Number(row.total_donation_month || 0),
    total_donation_all: totalAll,
  };
}

export async function updateRegisteredUserProfile(db, discordId, fields = {}) {
  const uid = String(discordId || '').trim();
  if (!isValidCitizenAccountId(uid)) throw new Error('ID akun warga tidak valid.');
  await ensureTables(db);

  const existing = await getRegisteredUserById(db, uid);
  if (!existing) {
    throw new Error('Akun warga belum tercatat di database.');
  }

  const ucpName = fields.ucp_name !== undefined ? String(fields.ucp_name).trim().slice(0, 32) : existing.ucp_name || '';
  const icName = fields.ic_name !== undefined ? String(fields.ic_name).trim().slice(0, 40) : existing.ic_name || '';
  const factionName = fields.faction_name !== undefined ? String(fields.faction_name).trim().slice(0, 60) : existing.faction_name || '';
  const rawDevice = fields.platform ?? fields.device;
  const platform = rawDevice === 'Android' ? 'Android' : rawDevice === 'PC' ? 'PC' : existing.platform || 'PC';
  const bio = fields.bio !== undefined ? String(fields.bio).trim().slice(0, 160) : existing.bio || '';
  const customAvatarUrl =
    fields.custom_avatar_url !== undefined ? String(fields.custom_avatar_url || '').trim() : existing.custom_avatar_url || '';
  const bannerPreset =
    fields.banner_preset !== undefined ? String(fields.banner_preset || 'obsidian').trim() : existing.banner_preset || 'obsidian';
  const avatarFrame =
    fields.avatar_frame !== undefined ? String(fields.avatar_frame || 'default').trim() : existing.avatar_frame || 'default';
  const isAnon =
    typeof fields.is_anonymous_spender === 'boolean'
      ? fields.is_anonymous_spender
      : Boolean(existing.is_anonymous_spender);
  const showOnlineStatus =
    typeof fields.show_online_status === 'boolean' ? fields.show_online_status : Boolean(existing.show_online_status);
  const notifyPopup =
    typeof fields.notify_popup === 'boolean' ? fields.notify_popup : Boolean(existing.notify_popup);
  const notifySound =
    typeof fields.notify_sound === 'boolean' ? fields.notify_sound : Boolean(existing.notify_sound);
  const compactMobileUi =
    typeof fields.compact_mobile_ui === 'boolean' ? fields.compact_mobile_ui : Boolean(existing.compact_mobile_ui);

  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE registered_users
       SET ucp_name = ?, ic_name = ?, faction_name = ?, platform = ?, device = ?, bio = ?,
           custom_avatar_url = ?, banner_preset = ?, avatar_frame = ?,
           is_anonymous_spender = ?, is_anonymous_sultan = ?, show_online_status = ?, notify_popup = ?, notify_sound = ?, compact_mobile_ui = ?,
           updated_at = ?
       WHERE discord_id = ?`
    )
    .bind(
      ucpName,
      icName,
      factionName,
      platform,
      platform,
      bio,
      customAvatarUrl,
      bannerPreset,
      avatarFrame,
      isAnon ? 1 : 0,
      isAnon ? 1 : 0,
      showOnlineStatus ? 1 : 0,
      notifyPopup ? 1 : 0,
      notifySound ? 1 : 0,
      compactMobileUi ? 1 : 0,
      nowIso,
      uid
    )
    .run();

  // Sinkronkan status privasi Anonymous Sultan ke tabel top_spenders milik warga ini
  await db
    .prepare('UPDATE top_spenders SET is_anonymous = ?, updated_at = ? WHERE discord_id = ?')
    .bind(isAnon ? 1 : 0, new Date().toISOString(), uid)
    .run();

  return getRegisteredUserById(db, uid);
}

export function parseDeviceFromUserAgent(ua = '') {
  const s = String(ua || '');
  let deviceLabel = 'Perangkat Web';
  if (/iPhone/i.test(s)) deviceLabel = 'iPhone (iOS)';
  else if (/iPad/i.test(s)) deviceLabel = 'iPad (iPadOS)';
  else if (/Android/i.test(s)) deviceLabel = 'Android';
  else if (/Windows NT/i.test(s)) deviceLabel = 'Windows PC';
  else if (/Macintosh|Mac OS X/i.test(s)) deviceLabel = 'macOS';
  else if (/Linux/i.test(s)) deviceLabel = 'Linux Desktop';

  let browserLabel = 'Browser';
  if (/Edg\//i.test(s)) browserLabel = 'Microsoft Edge';
  else if (/OPR\/|Opera/i.test(s)) browserLabel = 'Opera';
  else if (/Firefox\//i.test(s)) browserLabel = 'Firefox';
  else if (/Chrome\//i.test(s) && !/Chromium/i.test(s)) browserLabel = 'Chrome';
  else if (/Safari\//i.test(s) && !/Chrome\//i.test(s)) browserLabel = 'Safari';

  return { deviceLabel, browserLabel };
}

export function maskIpHint(ip = '') {
  const raw = String(ip || '').trim();
  if (!raw || raw === 'unknown') return '-';
  if (raw.includes('.')) {
    const parts = raw.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
  }
  if (raw.includes(':')) {
    const segs = raw.split(':').filter(Boolean);
    if (segs.length >= 2) return `${segs.slice(0, 3).join(':')}:xxxx`;
  }
  return raw.slice(0, 12);
}

export async function getUserSessionVersion(db, discordId) {
  const uid = String(discordId || '').trim();
  if (!isValidCitizenAccountId(uid) || !db) return 1;
  try {
    const row = await db.prepare('SELECT session_version FROM registered_users WHERE discord_id = ? LIMIT 1').bind(uid).first();
    return Math.max(1, Number(row?.session_version) || 1);
  } catch {
    return 1;
  }
}

export async function upsertUserSession(db, { sessionId, discordId, userAgent = '', ipHint = '' }) {
  const sid = String(sessionId || '').trim().slice(0, 80);
  const uid = String(discordId || '').trim();
  if (!sid || !isValidCitizenAccountId(uid) || !db) return null;
  await ensureTables(db);
  const ua = String(userAgent || '').slice(0, 250);
  const { deviceLabel, browserLabel } = parseDeviceFromUserAgent(ua);
  const safeIpHint = String(ipHint || '-').slice(0, 48);
  const nowIso = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO user_sessions (session_id, discord_id, user_agent, device_label, browser_label, ip_hint, created_at, last_active_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET
         user_agent = excluded.user_agent,
         device_label = excluded.device_label,
         browser_label = excluded.browser_label,
         ip_hint = excluded.ip_hint,
         last_active_at = excluded.last_active_at`
    )
    .bind(sid, uid, ua, deviceLabel, browserLabel, safeIpHint, nowIso, nowIso)
    .run();

  try {
    const { results } = await db
      .prepare('SELECT session_id FROM user_sessions WHERE discord_id = ? ORDER BY last_active_at DESC')
      .bind(uid)
      .all();
    const list = Array.isArray(results) ? results : [];
    if (list.length > 15) {
      const toDelete = list.slice(15);
      for (const item of toDelete) {
        await db.prepare('DELETE FROM user_sessions WHERE session_id = ?').bind(item.session_id).run();
      }
    }
  } catch {}
  return sid;
}

export async function getUserSessionsFromDb(db, discordId) {
  const uid = String(discordId || '').trim();
  if (!isValidCitizenAccountId(uid) || !db) return [];
  await ensureTables(db);
  const { results } = await db
    .prepare(
      `SELECT session_id, discord_id, device_label, browser_label, ip_hint, created_at, last_active_at
       FROM user_sessions
       WHERE discord_id = ?
       ORDER BY last_active_at DESC`
    )
    .bind(uid)
    .all();
  return Array.isArray(results) ? results : [];
}

export async function deleteUserSessionById(db, sessionId) {
  const sid = String(sessionId || '').trim();
  if (!sid || !db) return;
  await ensureTables(db);
  await db.prepare('DELETE FROM user_sessions WHERE session_id = ?').bind(sid).run();
}

export async function revokeOtherUserSessions(db, discordId, keepSessionId = '') {
  const uid = String(discordId || '').trim();
  if (!isValidCitizenAccountId(uid) || !db) return 1;
  await ensureTables(db);

  await db
    .prepare('UPDATE registered_users SET session_version = COALESCE(session_version, 1) + 1 WHERE discord_id = ?')
    .bind(uid)
    .run();

  if (keepSessionId) {
    await db
      .prepare('DELETE FROM user_sessions WHERE discord_id = ? AND session_id != ?')
      .bind(uid, String(keepSessionId))
      .run();
  } else {
    await db.prepare('DELETE FROM user_sessions WHERE discord_id = ?').bind(uid).run();
  }

  return getUserSessionVersion(db, uid);
}

export async function createDonationOrder(db, order = {}) {
  await ensureTables(db);
  const nowIso = new Date().toISOString();
  const orderCode = String(
    order.order_code || `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`
  ).trim().slice(0, 40);
  const discordId = String(order.discord_id || '').trim();
  const discordUsername = String(order.discord_username || '').trim();
  const ucpName = String(order.ucp_name || '').trim().slice(0, 32);
  const icName = String(order.ic_name || '').trim().slice(0, 40);
  const itemType = String(order.item_type || (order.vehicle_id === 'custom-property' ? 'property' : 'vehicle')).trim().slice(0, 32);
  const vehicleId = String(order.item_id ?? order.vehicle_id ?? '').trim();
  const vehicleName = String(order.item_name ?? order.vehicle_name ?? '').trim();
  const modelId = Number(order.model_id || 0) || 0;
  const finalPrice = Math.max(0, Math.round(Number(order.final_price ?? order.price ?? 0) || 0));
  const discountAmount = Math.max(0, Math.round(Number(order.discount_amount || 0) || 0));
  const basePrice = Math.max(finalPrice, Math.round(Number(order.base_price ?? (finalPrice + discountAmount)) || 0));
  const voucherCode = String(order.promo_code ?? order.voucher_code ?? '').trim().toUpperCase().slice(0, 24);
  const streamerName = String(order.streamer_name || '').trim().slice(0, 80);

  const res = await db
    .prepare(
      `INSERT INTO donation_orders (
         order_code, discord_id, discord_username, ucp_name, ic_name,
         item_type, item_id, item_name, vehicle_id, vehicle_name, model_id,
         base_price, final_price, price, promo_code, voucher_code, streamer_name, discount_amount,
         status, created_at, updated_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    )
    .bind(
      orderCode,
      discordId,
      discordUsername,
      ucpName,
      icName,
      itemType,
      vehicleId,
      vehicleName,
      vehicleId,
      vehicleName,
      modelId,
      basePrice,
      finalPrice,
      finalPrice,
      voucherCode,
      voucherCode,
      streamerName,
      discountAmount,
      nowIso,
      nowIso
    )
    .run();

  // Auto-isi ucp_name / ic_name pada registered_users jika masih kosong
  if (isValidCitizenAccountId(discordId)) {
    try {
      await db
        .prepare(
          `UPDATE registered_users
           SET ucp_name = CASE WHEN COALESCE(ucp_name, '') = '' THEN ? ELSE ucp_name END,
               ic_name = CASE WHEN COALESCE(ic_name, '') = '' THEN ? ELSE ic_name END,
               updated_at = ?
           WHERE discord_id = ?`
        )
        .bind(ucpName, icName, nowIso, discordId)
        .run();
    } catch {}
  }

  return res?.meta?.last_row_id || null;
}

export async function getDonationOrdersFromDb(db, { discordId = null, limit = 100 } = {}) {
  await ensureTables(db);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 100));
  const cols = `id, order_code, discord_id, discord_username, ucp_name, ic_name,
                item_type, item_id, item_name, vehicle_id, vehicle_name, model_id,
                base_price, final_price, price, promo_code, voucher_code, streamer_name, discount_amount,
                status, created_at, updated_at`;
  const query = discordId
    ? db
        .prepare(
          `SELECT ${cols}
           FROM donation_orders WHERE discord_id = ? ORDER BY id DESC LIMIT ?`
        )
        .bind(String(discordId), safeLimit)
    : db
        .prepare(
          `SELECT ${cols}
           FROM donation_orders ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, id DESC LIMIT ?`
        )
        .bind(safeLimit);
  const { results } = await query.all();
  return (Array.isArray(results) ? results : []).map((row) => {
    const promo = String(row.promo_code || row.voucher_code || '').trim();
    const finalP = Number(row.final_price || row.price || 0);
    const baseP = Number(row.base_price || (finalP + Number(row.discount_amount || 0)));
    return {
      ...row,
      order_code: String(row.order_code || `ORD-${row.id}`),
      item_type: String(row.item_type || 'vehicle'),
      item_id: String(row.item_id || row.vehicle_id || ''),
      item_name: String(row.item_name || row.vehicle_name || ''),
      vehicle_id: String(row.vehicle_id || row.item_id || ''),
      vehicle_name: String(row.vehicle_name || row.item_name || ''),
      base_price: baseP,
      final_price: finalP,
      price: finalP,
      promo_code: promo,
      voucher_code: promo,
      streamer_name: String(row.streamer_name || ''),
      discount_amount: Number(row.discount_amount || 0),
    };
  });
}

export async function incrementVehicleSoldInDb(db, vehicleMatch = {}) {
  const row = await ensureSchemaAndSeed(db);
  if (!row || !row.value) return null;
  const parsed = JSON.parse(row.value);
  const targetId = String(vehicleMatch.vehicle_id || '').trim().toLowerCase();
  const targetModelId = Number(vehicleMatch.model_id || 0) || 0;
  const targetName = String(vehicleMatch.vehicle_name || '').trim().toLowerCase();

  let updatedVehicle = null;
  if (Array.isArray(parsed.vehicles)) {
    parsed.vehicles = parsed.vehicles.map((v) => {
      const match =
        (targetId && String(v.id || '').toLowerCase() === targetId) ||
        (targetModelId > 0 && Number(v.modelId) === targetModelId) ||
        (targetName && String(v.name || '').toLowerCase() === targetName);
      if (!match) return v;
      if (isUnlimitedVehicleSlot(v)) {
        updatedVehicle = v;
        return v;
      }
      const maxSlot = Number(v.maxSlot) || 1;
      const nextSold = Math.min(maxSlot, (Number(v.sold ?? v.soldSlots) || 0) + 1);
      updatedVehicle = { ...v, sold: nextSold, soldSlots: nextSold };
      return updatedVehicle;
    });
  }

  if (updatedVehicle) {
    const nowIso = new Date().toISOString();
    const configPayload = { ...parsed };
    delete configPayload.discordUsers;
    delete configPayload.registeredUsers;
    delete configPayload.donationOrders;
    delete configPayload.topSpenders;
    delete configPayload.serverUpdates;
    delete configPayload._currentMonthKey;
    delete configPayload._updatedAt;
    await db
      .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('site_data', JSON.stringify(configPayload), nowIso)
      .run();
    await syncVehicleTable(db, parsed.vehicles);
  }
  return updatedVehicle;
}

export async function approveDonationOrder(db, orderId, approver = {}) {
  await ensureTables(db);
  const id = Number(orderId);
  if (!Number.isFinite(id) || id <= 0) throw new Error('ID Order tidak valid.');
  const order = await db.prepare('SELECT * FROM donation_orders WHERE id = ? LIMIT 1').bind(id).first();
  if (!order) throw new Error('Order donasi tidak ditemukan.');
  if (order.status === 'approved') throw new Error('Order ini sudah dikonfirmasi sebelumnya.');

  const nowIso = new Date().toISOString();
  await db
    .prepare("UPDATE donation_orders SET status = 'approved', updated_at = ? WHERE id = ?")
    .bind(nowIso, id)
    .run();

  const orderAmount = Math.round(Number(order.final_price || order.price) || 0);
  const regUser = order.discord_id ? await getRegisteredUserById(db, order.discord_id) : null;
  await accumulateTopSpenderDonation(db, {
    discord_id: order.discord_id || '',
    discord_username: order.discord_username || regUser?.username || '',
    nama_ic: order.ic_name || regUser?.ic_name || order.discord_username || 'Warga_Kota',
    avatar: regUser?.avatar_url || '',
    item_name: order.item_name || order.vehicle_name || 'Donasi Paket / Custom',
    amount: orderAmount,
    periode: 'monthly',
    auto_tier: true,
    sync_all_time: true,
    is_anonymous: Boolean(regUser?.is_anonymous_spender || regUser?.is_anonymous_sultan),
    mode: 'add',
  });

  await incrementVehicleSoldInDb(db, {
    vehicle_id: order.item_id || order.vehicle_id,
    model_id: order.model_id,
    vehicle_name: order.item_name || order.vehicle_name,
  });

  const usedPromoCode = normalizeVoucherCode(order.promo_code || order.voucher_code || '');
  if (usedPromoCode && orderAmount > 0) {
    try {
      await db
        .prepare('UPDATE promo_codes SET total_revenue = COALESCE(total_revenue, 0) + ? WHERE UPPER(code) = ?')
        .bind(orderAmount, usedPromoCode)
        .run();
      await db
        .prepare('UPDATE promo_vouchers SET total_revenue = COALESCE(total_revenue, 0) + ?, updated_at = ? WHERE UPPER(code) = ?')
        .bind(orderAmount, nowIso, usedPromoCode)
        .run();
    } catch {}
  }

  if (orderAmount > 0) {
    try {
      await createFinanceTransaction(db, {
        type: 'income',
        category: 'Donasi & VIP',
        title: `Donasi ${order.vehicle_name || 'Kendaraan'} — ${order.ic_name || order.discord_username || 'Warga'}`,
        amount: orderAmount,
        description: `Auto-catat dari ACC Order #${order.id} (UCP: ${order.ucp_name || '-'}, Discord: ${order.discord_username || order.discord_id || '-'})`,
        status: 'approved',
        submitted_by_id: approver?.discordId || 'system',
        submitted_by_name: approver?.name || 'Sistem Order Donasi',
        approved_by_id: approver?.discordId || 'system',
        approved_by_name: approver?.name || 'Auto-ACC Order',
        month_key: getJakartaMonthKey(),
      });
    } catch (finErr) {
      console.warn('[Finance] Auto-record order income warning:', finErr?.message || finErr);
    }
  }

  return { order: { ...order, status: 'approved', updated_at: nowIso } };
}

export async function saveTopSpendersToDb(db, spenders = []) {
  await ensureTables(db);
  const nowIso = new Date().toISOString();
  const spenderStmts = [db.prepare('DELETE FROM top_spenders')];

  for (const raw of Array.isArray(spenders) ? spenders : []) {
    if (!raw || typeof raw !== 'object') continue;
    const s = normalizeTopSpender(raw);
    spenderStmts.push(
      db
        .prepare(
          `INSERT INTO top_spenders (nama_ic, discord_id, discord_username, total_donasi, badge_title, periode, month_key, is_anonymous, avatar, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          s.nama_ic,
          s.discord_id,
          s.discord_username,
          s.total_donasi,
          s.badge_title,
          s.periode,
          s.month_key,
          s.is_anonymous ? 1 : 0,
          s.avatar,
          s.sort_order,
          nowIso,
          nowIso
        )
    );
  }

  spenderStmts.push(
    db.prepare("INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, '1', ?)").bind('top_spenders_seeded', nowIso)
  );
  if (typeof db.batch === 'function') {
    await db.batch(spenderStmts);
  } else {
    for (const st of spenderStmts) await st.run();
  }
  await touchSiteConfigUpdatedAt(db);
}

export function sanitizeFactionsList(factions) {
  return (Array.isArray(factions) ? factions : [])
    .filter((f) => f && typeof f === 'object')
    .map((f) => {
      const { quota, imageUrl: _dupImageUrl, ...rest } = f;
      const safeImage = sanitizeSafeMediaUrl(rest.image_url ?? f.imageUrl, '');
      const safeSkin = sanitizeSafeMediaUrl(rest.skinImage, '');
      const isOpen =
        rest.isOpen !== undefined
          ? Boolean(rest.isOpen)
          : !/closed|tutup/i.test(String(rest.status || 'Open Recruitment'));
      const statusText = rest.status
        ? String(rest.status).trim()
        : (isOpen ? 'Open Recruitment' : 'Closed Recruitment');
      return {
        ...rest,
        status: statusText,
        isOpen,
        image_url: safeImage,
        ...(safeSkin ? { skinImage: safeSkin } : {}),
      };
    });
}

async function syncFactionCatalogKnowledge(db, factions) {
  if (!db) return;
  const list = sanitizeFactionsList(factions);
  if (list.length === 0) return;
  const topic = 'Daftar 11 Faction & Bisnis Resmi (Whitelist)';
  const content = `Daftar ${list.length} Instansi & Bisnis Resmi (Whitelist) LogHorizon City — pendaftaran melalui tiket Discord resmi:\n${list
    .map((f) => `- ${f.name}${f.category ? ` [${f.category}]` : ''} (${f.status || 'Open Recruitment'}): ${f.description || ''}`)
    .join('\n')}`;
  try {
    const existing = await db
      .prepare('SELECT id, content FROM ai_knowledge_base WHERE topic = ? LIMIT 1')
      .bind(topic)
      .first();
    if (!existing) {
      await db
        .prepare('INSERT INTO ai_knowledge_base (category, topic, content, source) VALUES (?, ?, ?, ?)')
        .bind('factions', topic, content, 'system')
        .run();
    } else if (existing.content !== content) {
      await db
        .prepare("UPDATE ai_knowledge_base SET category = 'factions', content = ?, source = 'system', updated_at = ? WHERE id = ?")
        .bind(content, new Date().toISOString(), existing.id)
        .run();
    }
  } catch (err) {
    console.warn('[D1 faction knowledge sync warning]:', err?.message || err);
  }
}

function healMissingSiteSections(parsed, defaults, { isInitialized = false } = {}) {
  let healed = false;
  const target = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};

  if (!target.server || typeof target.server !== 'object') {
    target.server = { ...(defaults.server || {}) };
    healed = true;
  } else {
    if (!target.server.name && defaults.server?.name) {
      target.server.name = defaults.server.name;
      healed = true;
    }
    if (!target.server.ip && defaults.server?.ip) {
      target.server.ip = defaults.server.ip;
      healed = true;
    }
    if (!target.server.port && defaults.server?.port) {
      target.server.port = defaults.server.port;
      healed = true;
    }
    if (!target.server.discordUrl && defaults.server?.discordUrl) {
      target.server.discordUrl = defaults.server.discordUrl;
      healed = true;
    }
  }

  for (const key of ['announcement', 'popupAnnouncement', 'downloads', 'badsideImport', 'propertyInfo']) {
    if (!target[key] || typeof target[key] !== 'object') {
      target[key] = JSON.parse(JSON.stringify(defaults[key] || {}));
      healed = true;
    }
  }

  if (!target.rules || typeof target.rules !== 'object') {
    target.rules = JSON.parse(JSON.stringify(defaults.rules || {}));
    healed = true;
  } else {
    for (const rKey of ['cityRules', 'criminalRules', 'rpGlossary']) {
      if (!Array.isArray(target.rules[rKey]) || (!isInitialized && target.rules[rKey].length === 0)) {
        target.rules[rKey] = JSON.parse(JSON.stringify(defaults.rules?.[rKey] || []));
        healed = true;
      }
    }
  }

  for (const arrKey of ['gallery', 'faq', 'joinSteps', 'staff', 'vehicles']) {
    if (!Array.isArray(target[arrKey]) || (!isInitialized && target[arrKey].length === 0)) {
      target[arrKey] = JSON.parse(JSON.stringify(defaults[arrKey] || []));
      healed = true;
    }
  }
  if (target.server && typeof target.server === 'object') {
    if (!target.server.mode) {
      target.server.mode = defaults.server?.mode || 'N:RP V0.1.6';
      healed = true;
    }
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(String(target.server.ip || ''))) {
      target.server.ip = '82.25.36.26';
      target.server.port = 7035;
      healed = true;
    }
  }
  const legacyFactionIds = new Set(['police', 'government', 'ems', 'transportation', 'bengkel', 'restaurant', 'military']);
  if (
    !Array.isArray(target.factions) ||
    (!isInitialized && target.factions.length === 0) ||
    (target.factions.length === 7 && target.factions.every((f) => legacyFactionIds.has(String(f?.id || ''))))
  ) {
    target.factions = JSON.parse(JSON.stringify(defaults.factions || []));
    healed = true;
  }

  return { parsed: target, healed };
}

export async function ensureSchemaAndSeed(db) {
  await ensureTables(db);

  const existing = await db
    .prepare('SELECT value, updated_at FROM site_config WHERE key = ? LIMIT 1')
    .bind('site_data')
    .first();

  if (existing && existing.value) {
    let parsed = null;
    let corrupt = false;
    try {
      parsed = JSON.parse(existing.value);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        corrupt = true;
      }
    } catch {
      corrupt = true;
    }

    if (!corrupt && parsed) {
      let updatedAt = existing.updated_at || new Date().toISOString();
      const defaults = getDefaultSiteData();
      const initializedFlag = await isDatabaseInitialized(db);
      const prevStaffJson = JSON.stringify(parsed.staff || []);
      parsed.staff = normalizeStaffCatalog(parsed.staff);
      let needsWrite = JSON.stringify(parsed.staff) !== prevStaffJson;

      const prevFactionsJson = JSON.stringify(parsed.factions || []);
      const { healed } = healMissingSiteSections(parsed, defaults, { isInitialized: initializedFlag });
      if (healed) needsWrite = true;

      const ipMigration = await db
        .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
        .bind('server_ip_migration_v3')
        .first();
      if (ipMigration?.value !== '82.25.36.26:7035') {
        parsed.server.ip = '82.25.36.26';
        parsed.server.port = 7035;
        parsed.server.mode = parsed.server.mode || 'N:RP V0.1.6';
        needsWrite = true;
        updatedAt = new Date().toISOString();
        await db
          .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
          .bind('server_ip_migration_v3', '82.25.36.26:7035', updatedAt)
          .run();
        await db.prepare('DELETE FROM site_config WHERE key = ?').bind('server_status_cache').run();
      }

      const factionsMigration = await db
        .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
        .bind('factions_11_migration_v1')
        .first();
      if (factionsMigration?.value !== '1') {
        parsed.factions = JSON.parse(JSON.stringify(defaults.factions || []));
        needsWrite = true;
        updatedAt = new Date().toISOString();
        await db
          .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
          .bind('factions_11_migration_v1', '1', updatedAt)
          .run();
      }
      parsed.factions = sanitizeFactionsList(parsed.factions);
      if (JSON.stringify(parsed.factions) !== prevFactionsJson) {
        needsWrite = true;
      }
      const dec2026PopupMigration = await db
        .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
        .bind('popup_announcement_dec2026_v1')
        .first();
      if (dec2026PopupMigration?.value !== '1') {
        parsed.popupAnnouncement = JSON.parse(JSON.stringify(defaults.popupAnnouncement));
        needsWrite = true;
        updatedAt = new Date().toISOString();
        await db
          .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
          .bind('popup_announcement_dec2026_v1', '1', updatedAt)
          .run();
      }

      const changelogLinksMigration = await db
        .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
        .bind('changelog_links_migration_v1')
        .first();
      if (changelogLinksMigration?.value !== '1') {
        if (!parsed.announcement || typeof parsed.announcement !== 'object') {
          parsed.announcement = JSON.parse(JSON.stringify(defaults.announcement || {}));
        } else if (!parsed.announcement.link || parsed.announcement.link === '#cara-main') {
          parsed.announcement.link = '#update';
        }
        if (parsed.popupAnnouncement && parsed.popupAnnouncement.ctaUrl === '#karir') {
          parsed.popupAnnouncement.ctaUrl = '#update';
          parsed.popupAnnouncement.ctaText = 'Lihat Catatan Pembaruan';
          parsed.popupAnnouncement.version = 20261212;
        }
        needsWrite = true;
        updatedAt = new Date().toISOString();
        await db
          .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
          .bind('changelog_links_migration_v1', '1', updatedAt)
          .run();
      }

      const discordInviteMigration = await db
        .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
        .bind('discord_invite_global_v1')
        .first();
      if (discordInviteMigration?.value !== '1') {
        if (!parsed.server || typeof parsed.server !== 'object') parsed.server = {};
        if (!parsed.server.discordUrl || LEGACY_DISCORD_INVITE_URLS.has(parsed.server.discordUrl)) {
          parsed.server.discordUrl = DEFAULT_DISCORD_INVITE_URL;
        }
        if (!parsed.globalSettings || typeof parsed.globalSettings !== 'object') parsed.globalSettings = {};
        if (!parsed.globalSettings.discordInviteUrl || LEGACY_DISCORD_INVITE_URLS.has(parsed.globalSettings.discordInviteUrl)) {
          parsed.globalSettings.discordInviteUrl = DEFAULT_DISCORD_INVITE_URL;
        }
        if (parsed.popupAnnouncement && LEGACY_DISCORD_INVITE_URLS.has(parsed.popupAnnouncement.ctaUrl)) {
          parsed.popupAnnouncement.ctaUrl = parsed.globalSettings.discordInviteUrl;
        }
        syncGlobalSettings(parsed, { preferGlobal: true });
        needsWrite = true;
        updatedAt = new Date().toISOString();
        await db
          .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
          .bind('discord_invite_global_v1', '1', updatedAt)
          .run();
      } else {
        const beforeGlobal = JSON.stringify(parsed.globalSettings || {});
        syncGlobalSettings(parsed);
        if (JSON.stringify(parsed.globalSettings || {}) !== beforeGlobal) needsWrite = true;
      }

      if (needsWrite) {
        const configPayload = { ...parsed };
        delete configPayload.discordUsers;
        delete configPayload.registeredUsers;
        delete configPayload.donationOrders;
        delete configPayload.donationHistory;
        delete configPayload.topSpenders;
        delete configPayload.serverUpdates;
        delete configPayload._currentMonthKey;
        delete configPayload._updatedAt;
        updatedAt = new Date().toISOString();
        await db
          .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
          .bind('site_data', JSON.stringify(configPayload), updatedAt)
          .run();
      }
      const pricingMigration = await db
        .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
        .bind(CATALOG_PRICING_YEAREND_MIGRATION_KEY)
        .first();
      if (pricingMigration?.value !== '1') {
        updatedAt = await applyYearEndCatalogMigration(db, parsed);
      }
      const assetsNewsMigration = await db
        .prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1')
        .bind(CITY_ASSETS_NEWS_MIGRATION_KEY)
        .first();
      if (assetsNewsMigration?.value !== '1') {
        updatedAt = await applyCityAssetsAndNewsMigration(db, parsed);
      }
      updatedAt = await syncOfficialVehicleCatalog(db, parsed, updatedAt, { preserveExactList: initializedFlag });
      await syncFactionCatalogKnowledge(db, parsed.factions);
      return { value: JSON.stringify(parsed), updatedAt };
    }
    console.warn('[D1 site_data] Detected corrupt JSON in site_config; re-seeding from default site-data.json.');
  }

  const seedData = getDefaultSiteData();
  if (!seedData || typeof seedData !== 'object') {
    return null;
  }

  const nowIso = new Date().toISOString();
  const initialUsers = Array.isArray(seedData.discordUsers) ? seedData.discordUsers : [];
  const configPayload = syncGlobalSettings({
    ...seedData,
    factions: sanitizeFactionsList(seedData.factions),
  }, { preferGlobal: true });
  delete configPayload.discordUsers;
  delete configPayload.registeredUsers;
  delete configPayload.donationOrders;
  delete configPayload.donationHistory;
  delete configPayload.topSpenders;
  delete configPayload.serverUpdates;
  delete configPayload._currentMonthKey;
  delete configPayload._updatedAt;

  const serialized = JSON.stringify(configPayload);
  await db
    .prepare(
      `INSERT OR REPLACE INTO site_config (key, value, updated_at)
       VALUES (?, ?, ?)`
    )
    .bind('site_data', serialized, nowIso)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('server_ip_migration_v3', '82.25.36.26:7035', nowIso)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('factions_11_migration_v1', '1', nowIso)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('popup_announcement_dec2026_v1', '1', nowIso)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('changelog_links_migration_v1', '1', nowIso)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('discord_invite_global_v1', '1', nowIso)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind(CATALOG_PRICING_YEAREND_MIGRATION_KEY, '1', nowIso)
    .run();
  await ensureLatestCityNewsMigration(db);
  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind(CITY_ASSETS_NEWS_MIGRATION_KEY, '1', nowIso)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('initialized', '1', nowIso)
    .run();

  for (const u of initialUsers) {
    if (!u || !u.id) continue;
    await db
      .prepare(
        `INSERT INTO discord_users (id, username, avatar, role, last_login)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`
      )
      .bind(
        String(u.id),
        String(u.username || 'User'),
        String(u.avatar || ''),
        u.role === 'admin' ? 'admin' : 'member',
        String(u.lastLogin || nowIso)
      )
      .run();
  }

  const parsedConfig = { ...configPayload };
  const updatedAt = await syncOfficialVehicleCatalog(db, parsedConfig, nowIso);
  await syncFactionCatalogKnowledge(db, parsedConfig.factions);
  return { value: JSON.stringify(parsedConfig), updatedAt };
}

function filterCurrentMonthSpenders(rows = []) {
  const currentMonth = getJakartaMonthKey();
  const mapped = (Array.isArray(rows) ? rows : []).map((row) => ({
    ...normalizeTopSpender(row),
    ...(row.created_at ? { created_at: row.created_at } : {}),
    ...(row.updated_at ? { updated_at: row.updated_at } : {}),
  }));
  const currentMonthlyMatches = mapped.filter((item) => item.periode !== 'monthly' || item.month_key === currentMonth);
  const hasCurrentMonthly = currentMonthlyMatches.some((item) => item.periode === 'monthly');
  return hasCurrentMonthly ? currentMonthlyMatches : mapped;
}

function normalizeLocalAssetUrl(value) {
  return typeof value === 'string' ? value.replace(/^\.\/assets\//, '/assets/') : value;
}

function stripPublicDuplicatesFromSiteData(parsed) {
  if (!parsed || typeof parsed !== 'object') return parsed;
  if (parsed.server && typeof parsed.server === 'object' && typeof parsed.server.heroVideoUrl === 'string') {
    parsed.server.heroVideoUrl = normalizeLocalAssetUrl(parsed.server.heroVideoUrl);
  }
  const DEFAULT_PC_MEDIAFIRE_URL = 'https://www.mediafire.com/file/qepgvmrnteb6cbs/Bahan_GTA_SAMP_PC_LAPTOP.rar/file';
  const PLACEHOLDER_DL_RE = /^https?:\/\/(?:www\.)?(?:google\.com|mediafire\.com)\/?$/i;
  if (parsed.globalSettings && typeof parsed.globalSettings === 'object') {
    if (typeof parsed.globalSettings.heroVideoUrl === 'string') {
      parsed.globalSettings.heroVideoUrl = normalizeLocalAssetUrl(parsed.globalSettings.heroVideoUrl);
    }
    if (parsed.globalSettings.downloadLinks && typeof parsed.globalSettings.downloadLinks === 'object') {
      const gsDl = parsed.globalSettings.downloadLinks;
      if (PLACEHOLDER_DL_RE.test(String(gsDl.androidPlayStoreUrl || '').trim())) {
        gsDl.androidPlayStoreUrl = '';
      }
      if (gsDl.pcClientUrl === undefined || PLACEHOLDER_DL_RE.test(String(gsDl.pcClientUrl || '').trim())) {
        gsDl.pcClientUrl = DEFAULT_PC_MEDIAFIRE_URL;
      }
    }
  }
  if (parsed.downloads && typeof parsed.downloads === 'object') {
    if (PLACEHOLDER_DL_RE.test(String(parsed.downloads.androidPlayStoreUrl || '').trim())) {
      parsed.downloads.androidPlayStoreUrl = '';
    }
    if (parsed.downloads.pcClientUrl === undefined || PLACEHOLDER_DL_RE.test(String(parsed.downloads.pcClientUrl || '').trim())) {
      parsed.downloads.pcClientUrl = DEFAULT_PC_MEDIAFIRE_URL;
    }
  }
  if (Array.isArray(parsed.gallery)) {
    parsed.gallery = parsed.gallery.map((g) =>
      g && typeof g === 'object' && typeof g.image === 'string'
        ? { ...g, image: normalizeLocalAssetUrl(g.image) }
        : g
    );
  }
  if (Array.isArray(parsed.vehicles)) {
    parsed.vehicles = parsed.vehicles.map((v) => {
      if (!v || typeof v !== 'object') return v;
      const { specs, imageUrl, soldSlots, maxSlots, ...rest } = v;
      if (typeof rest.image === 'string') rest.image = normalizeLocalAssetUrl(rest.image);
      if (rest.flashSalePrice === null || rest.flashSalePrice === undefined) delete rest.flashSalePrice;
      return rest;
    });
  }
  if (Array.isArray(parsed.factions)) {
    parsed.factions = parsed.factions.map((f) => {
      if (!f || typeof f !== 'object') return f;
      const { imageUrl, quota, ...rest } = f;
      if (rest.image_url === undefined && imageUrl !== undefined) rest.image_url = imageUrl;
      if (typeof rest.image_url === 'string') rest.image_url = normalizeLocalAssetUrl(rest.image_url);
      return rest;
    });
  }
  if (Array.isArray(parsed.serverUpdates)) {
    parsed.serverUpdates = parsed.serverUpdates.map((u) =>
      u && typeof u === 'object' && typeof u.image_url === 'string'
        ? { ...u, image_url: normalizeLocalAssetUrl(u.image_url) }
        : u
    );
  }
  if (Array.isArray(parsed.events)) {
    parsed.events = parsed.events.map((ev) =>
      ev && typeof ev === 'object' && typeof ev.image_url === 'string'
        ? { ...ev, image_url: normalizeLocalAssetUrl(ev.image_url) }
        : ev
    );
  }
  if (Array.isArray(parsed.cityNews)) {
    parsed.cityNews = parsed.cityNews.map((n) =>
      n && typeof n === 'object' && typeof n.cover_image === 'string'
        ? { ...n, cover_image: normalizeLocalAssetUrl(n.cover_image) }
        : n
    );
  }
  if (parsed.popupAnnouncement && typeof parsed.popupAnnouncement === 'object') {
    const { imageUrl, image_url, ...restPopup } = parsed.popupAnnouncement;
    if (restPopup.banner_url === undefined && (imageUrl || image_url)) {
      restPopup.banner_url = imageUrl || image_url;
    }
    if (typeof restPopup.banner_url === 'string') {
      restPopup.banner_url = normalizeLocalAssetUrl(restPopup.banner_url);
    }
    parsed.popupAnnouncement = restPopup;
  }
  delete parsed.team;
  delete parsed.updates;
  delete parsed.cityEvents;
  delete parsed.news;
  delete parsed._initialized;
  return parsed;
}

async function runBatchedSiteDataRead(db, { includeAdminData = false } = {}) {
  if (includeAdminData) {
    const stmts = [
      db.prepare('SELECT value, updated_at FROM site_config WHERE key = ? LIMIT 1').bind('site_data'),
      db.prepare('SELECT id, username, avatar, role, last_login AS lastLogin FROM discord_users ORDER BY last_login DESC'),
      db.prepare('SELECT id, nama_ic, discord_id, discord_username, total_donasi, badge_title, periode, month_key, is_anonymous, avatar, sort_order, created_at, updated_at FROM top_spenders ORDER BY total_donasi DESC, sort_order ASC, id ASC'),
      db.prepare('SELECT id, version, title, category, highlights, image_url, is_pinned, created_at FROM server_updates ORDER BY is_pinned DESC, created_at DESC, id DESC LIMIT 50'),
      db.prepare('SELECT id, title, category, start_at, end_at, location_ic, reward, description, image_url, is_featured, created_by, created_at, updated_at FROM city_events ORDER BY is_featured DESC, start_at ASC, id DESC LIMIT 50'),
      db.prepare("SELECT id, slug, title, summary, category, cover_image, author_discord_id, author_ic_name, author_role_title, is_breaking, status, views, reactions, created_at, updated_at FROM city_news WHERE status = 'published' ORDER BY is_breaking DESC, created_at DESC, id DESC LIMIT 6"),
      db.prepare('SELECT * FROM promo_vouchers ORDER BY is_active DESC, id DESC LIMIT 100'),
      db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind(CATALOG_PRICING_YEAREND_MIGRATION_KEY),
      db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind(CITY_ASSETS_NEWS_MIGRATION_KEY),
      db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind(CITY_ASSETS_GTASA_V64_KEY),
    ];
    return await db.batch(stmts);
  }

  const stmts = [
    db.prepare('SELECT value, updated_at FROM site_config WHERE key = ? LIMIT 1').bind('site_data'),
    db.prepare('SELECT id, avatar FROM discord_users'),
    db.prepare('SELECT id, nama_ic, discord_id, discord_username, total_donasi, badge_title, periode, month_key, is_anonymous, avatar, sort_order FROM top_spenders ORDER BY total_donasi DESC, sort_order ASC, id ASC'),
    db.prepare('SELECT id, version, title, category, highlights, image_url, is_pinned, created_at FROM server_updates ORDER BY is_pinned DESC, created_at DESC, id DESC LIMIT 50'),
    db.prepare('SELECT id, title, category, start_at, end_at, location_ic, reward, description, image_url, is_featured FROM city_events ORDER BY is_featured DESC, start_at ASC, id DESC LIMIT 50'),
    db.prepare("SELECT id, slug, title, summary, category, cover_image, author_ic_name, author_role_title, is_breaking, status, views, reactions, created_at FROM city_news WHERE status = 'published' ORDER BY is_breaking DESC, created_at DESC, id DESC LIMIT 6"),
    db.prepare('SELECT code, promo_type, streamer_name, discount_type, discount_value, bonus_item, max_uses, used_count, is_active FROM promo_vouchers WHERE is_active = 1 ORDER BY id DESC LIMIT 50'),
    db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind(CATALOG_PRICING_YEAREND_MIGRATION_KEY),
    db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind(CITY_ASSETS_NEWS_MIGRATION_KEY),
    db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind(CITY_ASSETS_GTASA_V64_KEY),
  ];
  return await db.batch(stmts);
}

export async function getSiteDataFromDb(db, { includeAdminData = true } = {}) {
  try {
    let batchResults = null;
    try {
      batchResults = await runBatchedSiteDataRead(db, { includeAdminData });
    } catch (fastErr) {
      // Table/column missing on cold or outdated DB -> migrate once, then retry batch
      console.warn('[D1 getSiteDataFromDb] Fast batch failed, running ensureSchemaAndSeed:', fastErr?.message || fastErr);
      await ensureSchemaAndSeed(db);
      batchResults = await runBatchedSiteDataRead(db, { includeAdminData });
    }

    let configRow = batchResults?.[0]?.results?.[0] || null;
    if (!configRow || !configRow.value) {
      await ensureSchemaAndSeed(db);
      batchResults = await runBatchedSiteDataRead(db, { includeAdminData });
      configRow = batchResults?.[0]?.results?.[0] || null;
    }
    if (!configRow || !configRow.value) {
      return null;
    }

    const rawJson = String(configRow.value);
    const parsed = JSON.parse(rawJson);
    const pricingMigrationFlag = batchResults?.[7]?.results?.[0]?.value || '';
    if (pricingMigrationFlag !== '1') {
      try {
        configRow.updated_at = await applyYearEndCatalogMigration(db, parsed);
        parsed._migratedCatalog = true;
      } catch (migErr) {
        console.warn('[D1 catalog_pricing_v2026_yearend migration warning]:', migErr?.message || migErr);
      }
    }

    const discordUsersRows = Array.isArray(batchResults?.[1]?.results) ? batchResults[1].results : [];
    const topSpendersRows = Array.isArray(batchResults?.[2]?.results) ? batchResults[2].results : [];
    const serverUpdatesRows = Array.isArray(batchResults?.[3]?.results) ? batchResults[3].results : [];
    const cityEventsRows = Array.isArray(batchResults?.[4]?.results) ? batchResults[4].results : [];
    let cityNewsRows = Array.isArray(batchResults?.[5]?.results) ? batchResults[5].results : [];
    const promoRows = Array.isArray(batchResults?.[6]?.results) ? batchResults[6].results : [];

    const assetsNewsFlag = batchResults?.[8]?.results?.[0]?.value || '';
    if (assetsNewsFlag !== '1') {
      try {
        configRow.updated_at = await applyCityAssetsAndNewsMigration(db, parsed);
        parsed._migratedCatalog = true;
        const freshNewsRes = await db
          .prepare(
            includeAdminData
              ? "SELECT id, slug, title, summary, category, cover_image, author_discord_id, author_ic_name, author_role_title, is_breaking, status, views, reactions, created_at, updated_at FROM city_news WHERE status = 'published' ORDER BY is_breaking DESC, created_at DESC, id DESC LIMIT 6"
              : "SELECT id, slug, title, summary, category, cover_image, author_ic_name, author_role_title, is_breaking, status, views, reactions, created_at FROM city_news WHERE status = 'published' ORDER BY is_breaking DESC, created_at DESC, id DESC LIMIT 6"
          )
          .all();
        if (Array.isArray(freshNewsRes?.results)) {
          cityNewsRows = freshNewsRes.results;
        }
      } catch (migErr) {
        console.warn('[D1 city_assets_news_v2026_12_23 migration warning]:', migErr?.message || migErr);
      }
    }

    const gtasaV64Flag = batchResults?.[9]?.results?.[0]?.value || '';
    if (gtasaV64Flag !== '1') {
      try {
        configRow.updated_at = await applyGtasaAssetsV64Migration(db, parsed);
        parsed._migratedCatalog = true;
        const freshNewsRes = await db
          .prepare(
            includeAdminData
              ? "SELECT id, slug, title, summary, category, cover_image, author_discord_id, author_ic_name, author_role_title, is_breaking, status, views, reactions, created_at, updated_at FROM city_news WHERE status = 'published' ORDER BY is_breaking DESC, created_at DESC, id DESC LIMIT 6"
              : "SELECT id, slug, title, summary, category, cover_image, author_ic_name, author_role_title, is_breaking, status, views, reactions, created_at FROM city_news WHERE status = 'published' ORDER BY is_breaking DESC, created_at DESC, id DESC LIMIT 6"
          )
          .all();
        if (Array.isArray(freshNewsRes?.results)) {
          cityNewsRows = freshNewsRes.results;
        }
      } catch (migErr) {
        console.warn('[D1 city_assets_gtasa_v64 migration warning]:', migErr?.message || migErr);
      }
    }

    parsed.discordUsers = discordUsersRows;
    if (includeAdminData) {
      await backfillRegisteredUsers(db, parsed.staff);
      const [regUsers, orders, history] = await Promise.all([
        getRegisteredUsersFromDb(db),
        getDonationOrdersFromDb(db, { limit: 100 }),
        getDonationHistoryFromDb(db, { limit: 300 }),
      ]);
      parsed.registeredUsers = regUsers;
      parsed.donationOrders = orders;
      parsed.donationHistory = history;
    }

    parsed.topSpenders = filterCurrentMonthSpenders(topSpendersRows);
    parsed.serverUpdates = serverUpdatesRows.map((row) => {
      const u = normalizeServerUpdate(row);
      const { summary, imageUrl, isPinned, date, ...lean } = u;
      return lean;
    });
    parsed.events = cityEventsRows
      .map((row) => {
        const ev = normalizeCityEventRow(row);
        if (!ev) return null;
        const { startAt, endAt, location, imageUrl, isPinned, ...lean } = ev;
        return lean;
      })
      .filter(Boolean);
    parsed.cityNews = cityNewsRows
      .map((row) => {
        const n = normalizeNewsRow(row);
        if (!n) return null;
        const { reactions_json, content, ...lean } = n;
        return lean;
      })
      .filter(Boolean);
    parsed.promos = promoRows
      .map((row) => {
        const v = normalizeVoucherRow(row);
        if (!v) return null;
        if (!includeAdminData) {
          return {
            code: v.code,
            type: v.type,
            ownerName: v.ownerName,
            discountPercent: v.discountPercent,
            discountFlat: v.discountFlat,
            bonusItem: v.bonusItem,
            maxUses: v.maxUses,
            usedCount: v.usedCount,
            isActive: v.isActive,
          };
        }
        return v;
      })
      .filter(Boolean);

    const curMode = String(parsed.globalSettings?.serverMode || parsed.server?.mode || '').trim();
    if (!curMode || /^N:RP\s+V?0\.1\.5$/i.test(curMode)) {
      const pinnedVer = parsed.serverUpdates.find((u) => u?.is_pinned && /^v?(\d+\.\d+\.\d+)$/i.test(String(u.version || '').trim()));
      const verMatch = pinnedVer ? String(pinnedVer.version || '').trim().match(/^v?(\d+\.\d+\.\d+)$/i) : null;
      const syncedMode = verMatch ? `N:RP V${verMatch[1]}` : (curMode || 'N:RP V0.1.6');
      if (parsed.server && typeof parsed.server === 'object') parsed.server.mode = syncedMode;
      if (parsed.globalSettings && typeof parsed.globalSettings === 'object') parsed.globalSettings.serverMode = syncedMode;
    }

    if (Array.isArray(parsed.vehicles)) {
      parsed.vehicles = parsed.vehicles.map((v) => {
        if (!v || typeof v !== 'object') return v;
        const resolvedMax = resolveVehicleMaxSlot(v);
        const { maxSlots: _ms, limit: _lim, stock: _stk, isUnlimited: _iu, ...rest } = v;
        return {
          ...rest,
          maxSlot: resolvedMax,
          ...(resolvedMax <= 0 ? { isUnlimited: true } : {}),
        };
      });
    }

    stripPublicDuplicatesFromSiteData(parsed);
    parsed.initialized = true;
    parsed._currentMonthKey = getJakartaMonthKey();
    parsed._updatedAt = configRow.updated_at || new Date().toISOString();
    return parsed;
  } catch (err) {
    console.error('[D1 getSiteDataFromDb Error]:', err);
    throw err;
  }
}

export async function saveSiteDataToDb(db, siteData) {
  await ensureSchemaAndSeed(db);

  const nowIso = new Date().toISOString();
  const users = Array.isArray(siteData.discordUsers) ? siteData.discordUsers : [];
  const hasTopSpenders = Array.isArray(siteData.topSpenders);
  const safeGallery = Array.isArray(siteData.gallery)
    ? siteData.gallery.map((g) =>
        g && typeof g === 'object'
          ? { ...g, image: sanitizeSafeMediaUrl(g.image, '/assets/vehicle-placeholder.svg') }
          : g
      )
    : siteData.gallery;
  const safePopupAnnouncement =
    siteData.popupAnnouncement && typeof siteData.popupAnnouncement === 'object'
      ? {
          ...siteData.popupAnnouncement,
          banner_url: sanitizeSafeMediaUrl(siteData.popupAnnouncement.banner_url ?? siteData.popupAnnouncement.imageUrl ?? siteData.popupAnnouncement.image_url, ''),
          imageUrl: sanitizeSafeMediaUrl(siteData.popupAnnouncement.banner_url ?? siteData.popupAnnouncement.imageUrl ?? siteData.popupAnnouncement.image_url, ''),
        }
      : siteData.popupAnnouncement;
  const staffInput = Array.isArray(siteData.staff)
    ? siteData.staff
    : Array.isArray(siteData.team)
      ? siteData.team
      : [];
  const configPayload = syncGlobalSettings({
    ...siteData,
    ...(safeGallery ? { gallery: safeGallery } : {}),
    ...(safePopupAnnouncement ? { popupAnnouncement: safePopupAnnouncement } : {}),
    vehicles: normalizeVehicleCatalog(siteData.vehicles, { preserveExactList: true }),
    staff: normalizeStaffCatalog(staffInput),
    factions: sanitizeFactionsList(siteData.factions),
  }, { preferGlobal: Boolean(siteData._preferGlobalSettings) });
  delete configPayload.team;
  delete configPayload.discordUsers;
  delete configPayload.registeredUsers;
  delete configPayload.donationOrders;
  delete configPayload.donationHistory;
  delete configPayload.topSpenders;
  delete configPayload.serverUpdates;
  delete configPayload.updates;
  delete configPayload.cityEvents;
  delete configPayload.events;
  delete configPayload.cityNews;
  delete configPayload.news;
  delete configPayload.promos;
  delete configPayload.initialized;
  delete configPayload._initialized;
  delete configPayload._preferGlobalSettings;
  delete configPayload._currentMonthKey;
  delete configPayload._updatedAt;

  const configWrites = [
    db
      .prepare(
        `INSERT OR REPLACE INTO site_config (key, value, updated_at)
         VALUES (?, ?, ?)`
      )
      .bind('site_data', JSON.stringify(configPayload), nowIso),
    db
      .prepare("INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, '1', ?)")
      .bind('initialized', nowIso),
    db.prepare('DELETE FROM site_config WHERE key = ?').bind('server_status_cache'),
  ];
  if (typeof db.batch === 'function') {
    await db.batch(configWrites);
  } else {
    for (const st of configWrites) await st.run();
  }
  await syncOfficialVehicleCatalog(db, configPayload, nowIso, { preserveExactList: true });
  await syncFactionCatalogKnowledge(db, configPayload.factions);

  const userStmts = [db.prepare('DELETE FROM discord_users')];
  for (const u of users) {
    if (!u || !u.id) continue;
    userStmts.push(
      db
        .prepare(
          `INSERT INTO discord_users (id, username, avatar, role, last_login)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(
          String(u.id),
          String(u.username || 'User'),
          String(u.avatar || ''),
          u.role === 'admin' ? 'admin' : 'member',
          String(u.lastLogin || nowIso)
        )
    );
  }
  if (typeof db.batch === 'function') {
    await db.batch(userStmts);
  } else {
    for (const st of userStmts) await st.run();
  }

  if (hasTopSpenders) {
    await saveTopSpendersToDb(db, siteData.topSpenders);
  }

  return nowIso;
}

export async function saveCmsSectionToDb(db, section, value) {
  const jsonPaths = {
    globalSettings: '$.globalSettings',
    server: '$.server',
    downloads: '$.downloads',
    vehicles: '$.vehicles',
    staff: '$.staff',
    factions: '$.factions',
    announcement: '$.announcement',
    popupAnnouncement: '$.popupAnnouncement',
    rules: '$.rules',
    faq: '$.faq',
    joinSteps: '$.joinSteps',
    badsideImport: '$.badsideImport',
    propertyInfo: '$.propertyInfo',
    vehicleCategories: '$.vehicleCategories',
  };
  const jsonPath = jsonPaths[section];
  if (!jsonPath) throw new Error(`Unsupported CMS section: ${section}`);

  await ensureSchemaAndSeed(db);
  const nextValue = section === 'factions' ? sanitizeFactionsList(value) : value;
  const nowIso = new Date().toISOString();
  const result = await db
    .prepare(
      `UPDATE site_config
       SET value = json_set(value, ?, json(?)), updated_at = ?
       WHERE key = 'site_data'`
    )
    .bind(jsonPath, JSON.stringify(nextValue), nowIso)
    .run();
  if (!result?.meta?.changes) throw new Error(`Could not update CMS section: ${section}`);

  if (section === 'vehicles') {
    const row = await db.prepare("SELECT value FROM site_config WHERE key = 'site_data' LIMIT 1").first();
    if (!row?.value) throw new Error('Updated site data was not available for vehicle synchronization.');
    await syncOfficialVehicleCatalog(db, JSON.parse(row.value), nowIso);
  }
  if (section === 'factions') {
    await syncFactionCatalogKnowledge(db, nextValue);
  }
  if (section === 'staff') {
    await backfillRegisteredUsers(db, Array.isArray(nextValue) ? nextValue : []);
  }
  return nowIso;
}

export async function upsertDiscordUser(db, { id, username, avatar, role, forceAdmin = false }) {
  await ensureTables(db);

  const nowIso = new Date().toISOString();
  const existing = await db
    .prepare('SELECT role FROM discord_users WHERE id = ? LIMIT 1')
    .bind(String(id))
    .first();

  const resolvedRole =
    forceAdmin || (existing && existing.role === 'admin') || role === 'admin'
      ? 'admin'
      : 'member';

  await db
    .prepare(
      `INSERT INTO discord_users (id, username, avatar, role, last_login)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         username = excluded.username,
         avatar = excluded.avatar,
         role = ?,
         last_login = excluded.last_login`
    )
    .bind(
      String(id),
      String(username || 'User'),
      String(avatar || ''),
      resolvedRole,
      nowIso,
      resolvedRole
    )
    .run();

  return resolvedRole;
}

export const FINANCE_CATEGORIES = [
  'Donasi & VIP',
  'Sewa VPS & Hosting',
  'Domain & Infrastruktur',
  'Script & Mapping',
  'Event & Hadiah',
  'Promosi & Streamer',
  'Sponsorship',
  'Saldo Awal Kas',
  'Operasional Lainnya',
];

export async function createFinanceTransaction(db, entry = {}) {
  await ensureTables(db);
  const nowIso = new Date().toISOString();
  const id = String(entry.id || `fin_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`).trim();
  const type = entry.type === 'income' ? 'income' : 'expense';
  const category = FINANCE_CATEGORIES.includes(String(entry.category || '').trim())
    ? String(entry.category).trim()
    : 'Operasional Lainnya';
  const title = String(entry.title || '').trim().slice(0, 180);
  const amount = Math.max(0, Math.round(Number(entry.amount) || 0));
  const description = String(entry.description || '').trim().slice(0, 1000);
  const proof_image = String(entry.proof_image || '').trim();
  const status = ['pending', 'approved', 'rejected'].includes(entry.status) ? entry.status : 'pending';
  const submitted_by_id = String(entry.submitted_by_id || '').trim();
  const submitted_by_name = String(entry.submitted_by_name || '').trim().slice(0, 120);
  const approved_by_id = status === 'approved' ? String(entry.approved_by_id || submitted_by_id).trim() : '';
  const approved_by_name = status === 'approved' ? String(entry.approved_by_name || submitted_by_name).trim().slice(0, 120) : '';
  const month_key = /^\d{4}-\d{2}$/.test(String(entry.month_key || '').trim())
    ? String(entry.month_key).trim()
    : getJakartaMonthKey();
  const approved_at = status === 'approved' ? String(entry.approved_at || nowIso) : '';

  if (!title) throw new Error('Judul transaksi wajib diisi.');
  if (amount <= 0) throw new Error('Nominal transaksi harus lebih dari Rp 0.');

  await db
    .prepare(
      `INSERT INTO finance_transactions (
        id, type, category, title, amount, description, proof_image, status,
        submitted_by_id, submitted_by_name, approved_by_id, approved_by_name,
        month_key, created_at, approved_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      type,
      category,
      title,
      amount,
      description,
      proof_image,
      status,
      submitted_by_id,
      submitted_by_name,
      approved_by_id,
      approved_by_name,
      month_key,
      nowIso,
      approved_at
    )
    .run();

  return {
    id,
    type,
    category,
    title,
    amount,
    description,
    proof_image,
    status,
    submitted_by_id,
    submitted_by_name,
    approved_by_id,
    approved_by_name,
    month_key,
    created_at: nowIso,
    approved_at,
  };
}

export async function getFinanceTransactionsFromDb(db, { monthKey = '', status = '', limit = 300 } = {}) {
  await ensureTables(db);
  const clauses = [];
  const binds = [];
  if (monthKey && monthKey !== 'all') {
    clauses.push('month_key = ?');
    binds.push(String(monthKey).trim());
  }
  if (status && ['pending', 'approved', 'rejected'].includes(status)) {
    clauses.push('status = ?');
    binds.push(status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const maxLimit = Math.min(Math.max(1, Number(limit) || 300), 1000);
  const { results } = await db
    .prepare(`SELECT * FROM finance_transactions ${where} ORDER BY created_at DESC LIMIT ?`)
    .bind(...binds, maxLimit)
    .all();
  return Array.isArray(results) ? results : [];
}

export async function getFinanceSummaryFromDb(db, { monthKey = '' } = {}) {
  await ensureTables(db);
  const allRows = await getFinanceTransactionsFromDb(db, { limit: 1000 });
  const targetMonth = monthKey && monthKey !== 'all' ? String(monthKey).trim() : '';
  const scopedRows = targetMonth ? allRows.filter((r) => r.month_key === targetMonth) : allRows;

  let allTimeIncome = 0;
  let allTimeExpense = 0;
  let scopedIncome = 0;
  let scopedExpense = 0;
  let pendingCount = 0;
  const expenseByCategory = {};

  for (const r of allRows) {
    const amt = Math.max(0, Number(r.amount) || 0);
    if (r.status === 'pending') pendingCount += 1;
    if (r.status === 'approved') {
      if (r.type === 'income') allTimeIncome += amt;
      else allTimeExpense += amt;
    }
  }

  for (const r of scopedRows) {
    const amt = Math.max(0, Number(r.amount) || 0);
    if (r.status === 'approved') {
      if (r.type === 'income') {
        scopedIncome += amt;
      } else {
        scopedExpense += amt;
        const cat = r.category || 'Operasional Lainnya';
        expenseByCategory[cat] = (expenseByCategory[cat] || 0) + amt;
      }
    }
  }

  const categoryBreakdown = Object.entries(expenseByCategory)
    .map(([category, total]) => ({
      category,
      total,
      percent: scopedExpense > 0 ? Math.round((total / scopedExpense) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);

  return {
    netBalance: allTimeIncome - allTimeExpense,
    allTimeIncome,
    allTimeExpense,
    periodIncome: scopedIncome,
    periodExpense: scopedExpense,
    pendingCount,
    categoryBreakdown,
    currentMonthKey: getJakartaMonthKey(),
  };
}

export async function reviewFinanceTransaction(db, id, action, reviewer = {}) {
  await ensureTables(db);
  const txId = String(id || '').trim();
  if (!txId) throw new Error('ID transaksi tidak valid.');
  const existing = await db.prepare('SELECT * FROM finance_transactions WHERE id = ? LIMIT 1').bind(txId).first();
  if (!existing) throw new Error('Transaksi tidak ditemukan.');
  const nextStatus = action === 'reject' ? 'rejected' : 'approved';
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE finance_transactions
       SET status = ?, approved_by_id = ?, approved_by_name = ?, approved_at = ?
       WHERE id = ?`
    )
    .bind(
      nextStatus,
      String(reviewer.discordId || ''),
      String(reviewer.name || 'Founder/Developer').slice(0, 120),
      nowIso,
      txId
    )
    .run();
  return { ...existing, status: nextStatus, approved_by_id: reviewer.discordId || '', approved_by_name: reviewer.name || 'Founder/Developer', approved_at: nowIso };
}

export async function deleteFinanceTransaction(db, id) {
  await ensureTables(db);
  const txId = String(id || '').trim();
  if (!txId) throw new Error('ID transaksi tidak valid.');
  await db.prepare('DELETE FROM finance_transactions WHERE id = ?').bind(txId).run();
  return true;
}

export const SERVER_UPDATE_CATEGORIES = [
  'Server & Gameplay',
  'Website & Portal',
  'Perbaikan Bug',
  'Event Kota',
];

export function normalizeServerUpdateCategory(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 'Server & Gameplay';
  if (SERVER_UPDATE_CATEGORIES.some((c) => c.toLowerCase() === s)) {
    return SERVER_UPDATE_CATEGORIES.find((c) => c.toLowerCase() === s);
  }
  if (/(website|portal|web|ui|ux|tampilan|navigasi)/i.test(s)) return 'Website & Portal';
  if (/(bug|fix|perbaikan|error|glitch|crash)/i.test(s)) return 'Perbaikan Bug';
  if (/(event|acara|lomba|turnamen|kompetisi)/i.test(s)) return 'Event Kota';
  return 'Server & Gameplay';
}

export function normalizeServerUpdateHighlights(raw) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        list = trimmed.split(/\r?\n/);
      }
    } else {
      list = trimmed.split(/\r?\n/);
    }
  }
  return list
    .map((item) =>
      String(item || '')
        .replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '')
        .trim()
        .slice(0, 280)
    )
    .filter(Boolean)
    .slice(0, 15);
}

export function normalizeServerUpdate(item = {}) {
  const version = String(item.version ?? '').trim().slice(0, 60);
  const title = String(item.title ?? '').trim().slice(0, 160);
  const category = normalizeServerUpdateCategory(item.category);
  const highlights = normalizeServerUpdateHighlights(item.highlights ?? item.summary);
  const image_url = sanitizeSafeMediaUrl(item.image_url ?? item.imageUrl ?? item.banner_url, '');
  const is_pinned = Boolean(item.is_pinned === true || Number(item.is_pinned) === 1 || item.isPinned === true);
  const created_at = String(item.created_at || item.date || new Date().toISOString()).trim();
  return {
    ...(item.id !== undefined && item.id !== null && Number.isFinite(Number(item.id))
      ? { id: Number(item.id) }
      : {}),
    version,
    title,
    category,
    highlights,
    summary: highlights.join('\n'),
    image_url,
    imageUrl: image_url,
    is_pinned,
    isPinned: is_pinned,
    created_at,
    date: created_at,
  };
}

export async function ensureServerUpdatesSeeded(db) {
  await ensureTables(db);
  const seeded = await db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('server_updates_seeded_v1').first();
  if (seeded?.value === '1') return;
  const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM server_updates').first();
  const count = Number(countRow?.cnt || 0);
  if (count > 0 || (await isDatabaseInitialized(db))) {
    if (count > 0) {
      await db.prepare("INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, '1', ?)").bind('server_updates_seeded_v1', new Date().toISOString()).run();
    }
    return;
  }

  const seedData = getDefaultSiteData();
  const initialUpdates = Array.isArray(seedData?.serverUpdates) ? seedData.serverUpdates : [];
  for (const raw of initialUpdates) {
    const u = normalizeServerUpdate(raw);
    if (!u.version || !u.title) continue;
    await db
      .prepare(
        `INSERT INTO server_updates (version, title, category, highlights, is_pinned, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        u.version,
        u.title,
        u.category,
        JSON.stringify(u.highlights),
        u.is_pinned ? 1 : 0,
        u.created_at || new Date().toISOString()
      )
      .run();
  }

  await db
    .prepare("INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, '1', ?)")
    .bind('server_updates_seeded_v1', new Date().toISOString())
    .run();
}

export async function getServerUpdatesFromDb(db, { category = '', limit = 50 } = {}) {
  await ensureServerUpdatesSeeded(db);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const cleanCat = String(category || '').trim();
  const hasCatFilter = Boolean(cleanCat && cleanCat.toLowerCase() !== 'semua' && cleanCat.toLowerCase() !== 'all');
  const normalizedCat = hasCatFilter ? normalizeServerUpdateCategory(cleanCat) : '';

  const query = hasCatFilter
    ? db
        .prepare(
          `SELECT id, version, title, category, highlights, image_url, is_pinned, created_at
           FROM server_updates
           WHERE category = ?
           ORDER BY is_pinned DESC, created_at DESC, id DESC
           LIMIT ?`
        )
        .bind(normalizedCat, safeLimit)
    : db
        .prepare(
          `SELECT id, version, title, category, highlights, image_url, is_pinned, created_at
           FROM server_updates
           ORDER BY is_pinned DESC, created_at DESC, id DESC
           LIMIT ?`
        )
        .bind(safeLimit);

  const { results } = await query.all();
  return (Array.isArray(results) ? results : []).map((row) => normalizeServerUpdate(row));
}

export async function createServerUpdate(db, entry = {}) {
  await ensureServerUpdatesSeeded(db);
  const validatedImageUrl = validateOptionalMediaUrl(entry.image_url ?? entry.imageUrl ?? entry.banner_url);
  const normalized = normalizeServerUpdate({
    ...entry,
    image_url: validatedImageUrl,
    created_at: entry.created_at || new Date().toISOString(),
  });
  if (!normalized.version) throw new Error('Versi atau label tanggal pembaruan wajib diisi.');
  if (!normalized.title) throw new Error('Judul pembaruan wajib diisi.');
  if (normalized.highlights.length === 0) throw new Error('Minimal 1 poin perubahan wajib diisi.');

  const res = await db
    .prepare(
      `INSERT INTO server_updates (version, title, category, highlights, image_url, is_pinned, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      normalized.version,
      normalized.title,
      normalized.category,
      JSON.stringify(normalized.highlights),
      normalized.image_url,
      normalized.is_pinned ? 1 : 0,
      normalized.created_at
    )
    .run();

  const id = Number(res?.meta?.last_row_id || 0);
  await touchSiteConfigUpdatedAt(db);
  if (id > 0) {
    const row = await db
      .prepare('SELECT id, version, title, category, highlights, image_url, is_pinned, created_at FROM server_updates WHERE id = ? LIMIT 1')
      .bind(id)
      .first();
    if (row) return normalizeServerUpdate(row);
  }
  return { ...normalized, id };
}

export async function updateServerUpdate(db, id, patch = {}) {
  await ensureServerUpdatesSeeded(db);
  const targetId = Number(id);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    throw new Error('ID catatan pembaruan tidak valid.');
  }
  const existingRow = await db
    .prepare('SELECT id, version, title, category, highlights, image_url, is_pinned, created_at FROM server_updates WHERE id = ? LIMIT 1')
    .bind(targetId)
    .first();
  if (!existingRow) {
    throw new Error('Catatan pembaruan tidak ditemukan.');
  }
  const existing = normalizeServerUpdate(existingRow);
  const hasImagePatch = patch.image_url !== undefined || patch.imageUrl !== undefined || patch.banner_url !== undefined;
  const validatedImageUrl = hasImagePatch
    ? validateOptionalMediaUrl(patch.image_url ?? patch.imageUrl ?? patch.banner_url)
    : existing.image_url;
  const merged = normalizeServerUpdate({
    id: targetId,
    version: patch.version !== undefined ? patch.version : existing.version,
    title: patch.title !== undefined ? patch.title : existing.title,
    category: patch.category !== undefined ? patch.category : existing.category,
    highlights: patch.highlights !== undefined ? patch.highlights : (patch.summary !== undefined ? patch.summary : existing.highlights),
    image_url: validatedImageUrl,
    is_pinned: patch.is_pinned !== undefined ? patch.is_pinned : (patch.isPinned !== undefined ? patch.isPinned : existing.is_pinned),
    created_at: existing.created_at,
  });

  if (!merged.version) throw new Error('Versi atau label tanggal pembaruan wajib diisi.');
  if (!merged.title) throw new Error('Judul pembaruan wajib diisi.');
  if (merged.highlights.length === 0) throw new Error('Minimal 1 poin perubahan wajib diisi.');

  await db
    .prepare(
      `UPDATE server_updates
       SET version = ?, title = ?, category = ?, highlights = ?, image_url = ?, is_pinned = ?
       WHERE id = ?`
    )
    .bind(
      merged.version,
      merged.title,
      merged.category,
      JSON.stringify(merged.highlights),
      merged.image_url,
      merged.is_pinned ? 1 : 0,
      targetId
    )
    .run();

  await touchSiteConfigUpdatedAt(db);
  return merged;
}

export async function deleteServerUpdate(db, id) {
  await ensureServerUpdatesSeeded(db);
  const targetId = Number(id);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    throw new Error('ID catatan pembaruan tidak valid.');
  }
  const res = await db.prepare('DELETE FROM server_updates WHERE id = ?').bind(targetId).run();
  if (!res?.meta?.changes) {
    throw new Error('Catatan pembaruan tidak ditemukan.');
  }
  await touchSiteConfigUpdatedAt(db);
  return true;
}

// =========================================================================
// BUG REPORTS & STAFF SUPPORT TRACKER (bug_reports + report_replies)
// =========================================================================
export const BUG_REPORT_CATEGORIES = [
  'Bug In-Game / Server',
  'Bug Website / Portal',
  'Kendala Akun / UCP',
];

export const BUG_REPORT_PRIORITIES = ['Normal', 'Penting', 'Kritis'];

export const BUG_REPORT_STATUSES = [
  'OPEN',
  'IN_PROGRESS',
  'ESCALATED_TO_DEV',
  'RESOLVED',
  'REJECTED',
];

export function normalizeBugReportCategory(raw) {
  const s = String(raw || '').toLowerCase();
  if (/web|portal|halaman|tampilan|situs|mobile|desktop|chrome|browser|navbar|katalog/i.test(s)) {
    return 'Bug Website / Portal';
  }
  if (/akun|ucp|discord|login|oauth|password|whitelist|verif|sesi|session/i.test(s)) {
    return 'Kendala Akun / UCP';
  }
  return 'Bug In-Game / Server';
}

export function normalizeBugReportPriority(raw) {
  const s = String(raw || '').toLowerCase();
  if (/kritis|critical|urgent|darurat|crash|fatal/i.test(s)) return 'Kritis';
  if (/penting|high|tinggi|medium|prioritas/i.test(s)) return 'Penting';
  return 'Normal';
}

export function normalizeBugReportStatus(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (BUG_REPORT_STATUSES.includes(s)) return s;
  if (/MENUNGGU|WAIT|OPEN/.test(s)) return 'OPEN';
  if (/PROGRESS|CEK|PROSES|TINJAU/.test(s)) return 'IN_PROGRESS';
  if (/ESCALAT|ESKALASI|DEV|DEVELOPER/.test(s)) return 'ESCALATED_TO_DEV';
  if (/RESOLV|FIX|SELESAI|DONE|CLOSED/.test(s)) return 'RESOLVED';
  if (/REJECT|TOLAK|INVALID|DUPLICATE/.test(s)) return 'REJECTED';
  return 'OPEN';
}

function normalizeBugReportRow(row = {}) {
  const discordId = String(row.user_discord_id || row.discord_id || '').trim();
  const username = String(row.user_discord_name || row.username || '').trim();
  const icName = String(row.character_name || row.ic_name || '').trim();
  const handledBy = String(row.handled_by_name || row.handled_by || '').trim();
  const repliesJson = typeof row.replies_json === 'string' && row.replies_json.trim()
    ? row.replies_json
    : JSON.stringify(Array.isArray(row.replies) ? row.replies : []);
  return {
    id: Number(row.id) || 0,
    ticket_code: String(row.ticket_code || '').trim(),
    user_discord_id: discordId,
    discord_id: discordId,
    user_discord_name: username,
    username,
    ucp_name: String(row.ucp_name || '').trim(),
    character_name: icName,
    ic_name: icName,
    category: normalizeBugReportCategory(row.category),
    priority: normalizeBugReportPriority(row.priority),
    title: String(row.title || '').trim(),
    description: String(row.description || '').trim(),
    evidence_url: String(row.evidence_url || '').trim(),
    status: normalizeBugReportStatus(row.status),
    handled_by_discord_id: String(row.handled_by_discord_id || '').trim(),
    handled_by_name: handledBy,
    handled_by: handledBy,
    handled_by_role: String(row.handled_by_role || '').trim(),
    handled_by_avatar: String(row.handled_by_avatar || '').trim(),
    handled_by_is_founder: Boolean(row.handled_by_is_founder),
    replies_json: repliesJson,
    reply_count: Number(row.reply_count) || 0,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || row.created_at || ''),
    ...(Array.isArray(row.replies) ? { replies: row.replies } : {}),
  };
}

function normalizeReportReplyRow(row = {}) {
  return {
    id: Number(row.id) || 0,
    report_id: Number(row.report_id) || 0,
    sender_discord_id: String(row.sender_discord_id || '').trim(),
    sender_name: String(row.sender_name || '').trim() || 'Warga',
    sender_role: String(row.sender_role || '').trim() || 'Warga',
    is_staff: Boolean(row.is_staff),
    is_founder: Boolean(row.is_founder),
    message: String(row.message || '').trim(),
    attachment_url: String(row.attachment_url || '').trim(),
    created_at: String(row.created_at || ''),
  };
}

export async function createBugReport(db, entry = {}) {
  await ensureTables(db);
  const nowIso = new Date().toISOString();
  const maxRow = await db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM bug_reports').first();
  let seq = (Number(maxRow?.max_id) || 0) + 1001;

  const title = String(entry.title || '').trim().slice(0, 140);
  const description = String(entry.description || '').trim().slice(0, 3000);
  if (!title || !description) {
    throw new Error('Judul dan deskripsi laporan bug wajib diisi.');
  }

  const discordId = String(entry.user_discord_id ?? entry.discord_id ?? '').trim();
  const username = String(entry.user_discord_name ?? entry.username ?? '').trim().slice(0, 80);
  const ucpName = String(entry.ucp_name || '').trim().slice(0, 40);
  const icName = String(entry.character_name ?? entry.ic_name ?? '').trim().slice(0, 60);

  let insertedId = 0;
  let ticketCode = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    ticketCode = `RPT-${seq + attempt}`;
    try {
      const res = await db
        .prepare(
          `INSERT INTO bug_reports
             (ticket_code, user_discord_id, discord_id, user_discord_name, username, ucp_name, character_name, ic_name, category, priority, title, description, evidence_url, status, handled_by_name, handled_by, handled_by_role, replies_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', '', '', '', '[]', ?, ?)`
        )
        .bind(
          ticketCode,
          discordId,
          discordId,
          username,
          username,
          ucpName,
          icName,
          icName,
          normalizeBugReportCategory(entry.category),
          normalizeBugReportPriority(entry.priority),
          title,
          description,
          String(entry.evidence_url || '').trim().slice(0, 300),
          nowIso,
          nowIso
        )
        .run();
      insertedId = Number(res?.meta?.last_row_id) || 0;
      break;
    } catch (err) {
      if (attempt === 4) throw err;
    }
  }

  const row = insertedId
    ? await db.prepare('SELECT * FROM bug_reports WHERE id = ? LIMIT 1').bind(insertedId).first()
    : await db.prepare('SELECT * FROM bug_reports WHERE ticket_code = ? LIMIT 1').bind(ticketCode).first();
  return normalizeBugReportRow({ ...(row || {}), reply_count: 0, replies: [] });
}

export async function getBugReportsFromDb(
  db,
  { discordId = '', status = '', category = '', priority = '', search = '', limit = 100, includeReplies = false } = {}
) {
  await ensureTables(db);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 100));
  const where = [];
  const params = [];

  if (discordId) {
    where.push('user_discord_id = ?');
    params.push(String(discordId).trim());
  }
  if (status && status !== 'ALL') {
    where.push('status = ?');
    params.push(normalizeBugReportStatus(status));
  }
  if (category && category !== 'ALL') {
    where.push('category = ?');
    params.push(normalizeBugReportCategory(category));
  }
  if (priority && priority !== 'ALL') {
    where.push('priority = ?');
    params.push(normalizeBugReportPriority(priority));
  }
  if (search) {
    const like = `%${String(search).trim().toLowerCase()}%`;
    where.push('(LOWER(ticket_code) LIKE ? OR LOWER(title) LIKE ? OR LOWER(user_discord_name) LIKE ? OR LOWER(character_name) LIKE ?)');
    params.push(like, like, like, like);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await db
    .prepare(
      `SELECT b.*, (SELECT COUNT(*) FROM report_replies rr WHERE rr.report_id = b.id) AS reply_count
       FROM bug_reports b
       ${whereSql}
       ORDER BY CASE b.status
         WHEN 'OPEN' THEN 0
         WHEN 'ESCALATED_TO_DEV' THEN 1
         WHEN 'IN_PROGRESS' THEN 2
         ELSE 3
       END ASC, b.updated_at DESC, b.id DESC
       LIMIT ?`
    )
    .bind(...params, safeLimit)
    .all();

  const list = (Array.isArray(results) ? results : []).map(normalizeBugReportRow);
  if (includeReplies && list.length > 0) {
    const repliesMap = new Map();
    const ids = list.map((r) => r.id).filter(Boolean);
    if (ids.length > 0) {
      const placeholders = ids.map(() => '?').join(',');
      const { results: repRows } = await db
        .prepare(`SELECT * FROM report_replies WHERE report_id IN (${placeholders}) ORDER BY created_at ASC, id ASC`)
        .bind(...ids)
        .all();
      for (const rep of Array.isArray(repRows) ? repRows : []) {
        const norm = normalizeReportReplyRow(rep);
        if (!repliesMap.has(norm.report_id)) repliesMap.set(norm.report_id, []);
        repliesMap.get(norm.report_id).push(norm);
      }
      for (const r of list) {
        r.replies = repliesMap.get(r.id) || [];
      }
    }
  }
  return list;
}

export async function getBugReportByIdOrCode(db, idOrCode) {
  await ensureTables(db);
  const raw = String(idOrCode || '').trim();
  if (!raw) return null;
  const numId = Number(raw);
  const row = Number.isFinite(numId) && numId > 0 && /^\d+$/.test(raw)
    ? await db.prepare('SELECT * FROM bug_reports WHERE id = ? LIMIT 1').bind(numId).first()
    : await db.prepare('SELECT * FROM bug_reports WHERE UPPER(ticket_code) = UPPER(?) LIMIT 1').bind(raw.replace(/^#/, '')).first();
  if (!row) return null;
  const { results: repRows } = await db
    .prepare('SELECT * FROM report_replies WHERE report_id = ? ORDER BY created_at ASC, id ASC')
    .bind(Number(row.id))
    .all();
  const replies = (Array.isArray(repRows) ? repRows : []).map(normalizeReportReplyRow);
  return normalizeBugReportRow({ ...row, reply_count: replies.length, replies });
}

export async function addBugReportReply(db, {
  reportId,
  senderDiscordId = '',
  senderName = 'Warga',
  senderRole = 'Warga',
  senderAvatar = '',
  isStaff = false,
  isFounder = false,
  message = '',
  attachmentUrl = '',
}) {
  await ensureTables(db);
  const targetId = Number(reportId);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    throw new Error('ID tiket laporan tidak valid.');
  }
  const cleanMsg = String(message || '').trim().slice(0, 2000);
  if (!cleanMsg) {
    throw new Error('Isi balasan tidak boleh kosong.');
  }
  const cleanAttachment = String(attachmentUrl || '').trim().slice(0, 400);
  const existing = await db
    .prepare('SELECT id, handled_by_name, handled_by_role, handled_by_discord_id FROM bug_reports WHERE id = ? LIMIT 1')
    .bind(targetId)
    .first();
  if (!existing) {
    throw new Error('Tiket laporan tidak ditemukan.');
  }

  const nowIso = new Date().toISOString();
  const res = await db
    .prepare(
      `INSERT INTO report_replies (report_id, sender_discord_id, sender_name, sender_role, is_staff, is_founder, message, attachment_url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      targetId,
      String(senderDiscordId || '').trim(),
      String(senderName || 'Warga').trim().slice(0, 80),
      String(senderRole || (isStaff ? 'Staff' : 'Warga')).trim().slice(0, 60),
      isStaff ? 1 : 0,
      isFounder ? 1 : 0,
      cleanMsg,
      cleanAttachment,
      nowIso
    )
    .run();

  const { results: allRepRows } = await db
    .prepare('SELECT * FROM report_replies WHERE report_id = ? ORDER BY created_at ASC, id ASC')
    .bind(targetId)
    .all();
  const repliesJson = JSON.stringify((Array.isArray(allRepRows) ? allRepRows : []).map(normalizeReportReplyRow));

  const shouldAssignHandler = isStaff && !String(existing.handled_by_name || '').trim();
  if (shouldAssignHandler) {
    const cleanHandler = String(senderName || '').trim().slice(0, 80);
    await db
      .prepare(
        `UPDATE bug_reports
         SET updated_at = ?, handled_by_discord_id = ?, handled_by_name = ?, handled_by = ?, handled_by_role = ?, handled_by_avatar = ?, handled_by_is_founder = ?, replies_json = ?
         WHERE id = ?`
      )
      .bind(
        nowIso,
        String(senderDiscordId || '').trim(),
        cleanHandler,
        cleanHandler,
        String(senderRole || 'Staff').trim().slice(0, 60),
        String(senderAvatar || '').trim().slice(0, 400),
        isFounder ? 1 : 0,
        repliesJson,
        targetId
      )
      .run();
  } else {
    await db
      .prepare('UPDATE bug_reports SET updated_at = ?, replies_json = ? WHERE id = ?')
      .bind(nowIso, repliesJson, targetId)
      .run();
  }

  return normalizeReportReplyRow({
    id: Number(res?.meta?.last_row_id) || 0,
    report_id: targetId,
    sender_discord_id: senderDiscordId,
    sender_name: senderName,
    sender_role: senderRole,
    is_staff: isStaff,
    is_founder: isFounder,
    message: cleanMsg,
    attachment_url: cleanAttachment,
    created_at: nowIso,
  });
}

export async function updateBugReportStatus(db, reportId, {
  status,
  priority,
  handledByDiscordId = '',
  handledByName = '',
  handledByRole = '',
  handledByAvatar = '',
  handledByIsFounder = false,
  forceClaim = false,
} = {}) {
  await ensureTables(db);
  const targetId = Number(reportId);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    throw new Error('ID tiket laporan tidak valid.');
  }
  const existing = await db.prepare('SELECT * FROM bug_reports WHERE id = ? LIMIT 1').bind(targetId).first();
  if (!existing) {
    throw new Error('Tiket laporan tidak ditemukan.');
  }

  const nextStatus = status !== undefined ? normalizeBugReportStatus(status) : normalizeBugReportStatus(existing.status);
  const nextPriority = priority !== undefined ? normalizeBugReportPriority(priority) : normalizeBugReportPriority(existing.priority);
  const hasExistingHandler = Boolean(String(existing.handled_by_name || '').trim());
  const shouldSetHandler = (forceClaim || !hasExistingHandler) && Boolean(String(handledByName || '').trim());
  const nextHandlerDiscordId = shouldSetHandler
    ? String(handledByDiscordId || '').trim()
    : String(existing.handled_by_discord_id || '').trim();
  const nextHandlerName = shouldSetHandler
    ? String(handledByName || '').trim().slice(0, 80)
    : String(existing.handled_by_name || '').trim().slice(0, 80);
  const nextHandlerRole = shouldSetHandler
    ? String(handledByRole || '').trim().slice(0, 60)
    : String(existing.handled_by_role || '').trim().slice(0, 60);
  const nextHandlerAvatar = shouldSetHandler
    ? String(handledByAvatar || '').trim().slice(0, 400)
    : String(existing.handled_by_avatar || '').trim().slice(0, 400);
  const nextHandlerFounder = shouldSetHandler
    ? (handledByIsFounder ? 1 : 0)
    : (existing.handled_by_is_founder ? 1 : 0);
  const nowIso = new Date().toISOString();

  await db
    .prepare(
      `UPDATE bug_reports
       SET status = ?, priority = ?, handled_by_discord_id = ?, handled_by_name = ?, handled_by = ?, handled_by_role = ?, handled_by_avatar = ?, handled_by_is_founder = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      nextStatus,
      nextPriority,
      nextHandlerDiscordId,
      nextHandlerName,
      nextHandlerName,
      nextHandlerRole,
      nextHandlerAvatar,
      nextHandlerFounder,
      nowIso,
      targetId
    )
    .run();

  return getBugReportByIdOrCode(db, targetId);
}

export async function deleteBugReport(db, reportId) {
  await ensureTables(db);
  const targetId = Number(reportId);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    throw new Error('ID tiket laporan tidak valid.');
  }
  await db.prepare('DELETE FROM report_replies WHERE report_id = ?').bind(targetId).run();
  const res = await db.prepare('DELETE FROM bug_reports WHERE id = ?').bind(targetId).run();
  if (!res?.meta?.changes) {
    throw new Error('Tiket laporan tidak ditemukan.');
  }
  return true;
}

// =========================================================================
// ADMIN AUDIT LOGS
// =========================================================================
export async function recordAdminAuditLog(db, entry = {}) {
  if (!db) return null;
  try {
    await ensureTables(db);
    const nowIso = new Date().toISOString();
    const actionVal = String(entry.actionType || entry.action || 'CMS_UPDATE').trim().slice(0, 64);
    const detailVal = String(entry.summary || entry.detail || '-').trim().slice(0, 500);
    const res = await db
      .prepare(
        `INSERT INTO admin_audit_logs (actor_discord_id, actor_name, actor_role, action_type, action, target, summary, detail, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        String(entry.actorDiscordId || '').trim().slice(0, 32),
        String(entry.actorName || 'Admin').trim().slice(0, 80),
        String(entry.actorRole || 'Admin').trim().slice(0, 60),
        actionVal,
        actionVal,
        String(entry.target || '').trim().slice(0, 120),
        detailVal,
        detailVal,
        entry.source === 'ai_copilot' ? 'ai_copilot' : 'manual',
        nowIso
      )
      .run();
    return res?.meta?.last_row_id || null;
  } catch (err) {
    console.warn('[AuditLog] Failed to record entry:', err?.message || err);
    return null;
  }
}

export async function getAdminAuditLogsFromDb(db, { limit = 80, source = '', actionType = '' } = {}) {
  await ensureTables(db);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 80));
  const filters = [];
  const binds = [];
  if (source === 'manual' || source === 'ai_copilot') {
    filters.push('source = ?');
    binds.push(source);
  }
  if (actionType && String(actionType).trim()) {
    filters.push('action_type = ?');
    binds.push(String(actionType).trim());
  }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const { results } = await db
    .prepare(
      `SELECT id, actor_discord_id, actor_name, actor_role, action_type, COALESCE(NULLIF(action, ''), action_type) AS action,
              target, summary, COALESCE(NULLIF(detail, ''), summary) AS detail, source, created_at
       FROM admin_audit_logs ${where} ORDER BY id DESC LIMIT ?`
    )
    .bind(...binds, safeLimit)
    .all();
  return Array.isArray(results) ? results : [];
}

// =========================================================================
// PROMO VOUCHERS & STREAMER REFERRAL CODES
// =========================================================================
export function normalizeVoucherCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
}

export function normalizeVoucherRow(row) {
  if (!row || typeof row !== 'object') return null;
  const streamerName = String(row.streamer_name ?? row.owner_name ?? '').trim();
  const explicitType = String(row.promo_type ?? row.type ?? '').trim().toLowerCase();
  const promoType = explicitType === 'streamer' || explicitType === 'promo'
    ? explicitType
    : (streamerName && !/^(promo|event|opening)/i.test(streamerName) ? 'streamer' : 'promo');
  const discountType = row.discount_type === 'fixed' ? 'fixed' : 'percent';
  const rawVal = Math.max(0, Math.round(Number(row.discount_value) || 0));
  const bonusItem = String(row.bonus_item || '').trim();
  const discountValue = rawVal === 0 && bonusItem ? 0 : Math.max(1, rawVal);

  return {
    id: Number(row.id) || 0,
    code: normalizeVoucherCode(row.code),
    type: promoType,
    promo_type: promoType,
    ownerName: streamerName,
    owner_name: streamerName,
    streamer_name: streamerName,
    label: String(row.label || '').trim(),
    discount_type: discountType,
    discount_value: discountValue,
    discountPercent: discountType === 'percent' ? discountValue : 0,
    discount_percent: discountType === 'percent' ? discountValue : 0,
    discountFlat: discountType === 'fixed' ? discountValue : 0,
    discount_flat: discountType === 'fixed' ? discountValue : 0,
    bonusItem,
    bonus_item: bonusItem,
    maxUses: Math.max(0, Math.round(Number(row.max_uses) || 0)),
    max_uses: Math.max(0, Math.round(Number(row.max_uses) || 0)),
    usedCount: Math.max(0, Math.round(Number(row.used_count) || 0)),
    used_count: Math.max(0, Math.round(Number(row.used_count) || 0)),
    isActive: Boolean(Number(row.is_active) === 1 || row.is_active === true),
    is_active: Boolean(Number(row.is_active) === 1 || row.is_active === true),
    totalRevenue: Math.max(0, Math.round(Number(row.total_revenue) || 0)),
    total_revenue: Math.max(0, Math.round(Number(row.total_revenue) || 0)),
    expires_at: String(row.expires_at || '').trim(),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export async function ensurePromoVouchersSeeded(db) {
  await ensureTables(db);
  const flag = await db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('promo_vouchers_seeded').first();
  if (flag?.value === '1') return;
  const existingCount = await db.prepare('SELECT COUNT(*) AS total FROM promo_vouchers').first();
  if (Number(existingCount?.total || 0) === 0 && !(await isDatabaseInitialized(db))) {
    const nowIso = new Date().toISOString();
    await db.batch([
      db.prepare(
        `INSERT OR IGNORE INTO promo_vouchers (code, promo_type, label, streamer_name, discount_type, discount_value, bonus_item, max_uses, used_count, total_revenue, is_active, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, '', ?, ?)`
      ).bind('BUDI10', 'streamer', 'Referral Streamer BudiLive', 'BudiLive', 'percent', 10, 'Bonus $5.000 In-Game + Sticker Eksklusif', 0, nowIso, nowIso),
      db.prepare(
        `INSERT OR IGNORE INTO promo_codes (code, type, owner_name, discount_percent, discount_flat, bonus_item, max_uses, used_count, total_revenue, is_active, created_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, 0, 0, 1, ?)`
      ).bind('BUDI10', 'streamer', 'BudiLive', 10, 'Bonus $5.000 In-Game + Sticker Eksklusif', 0, nowIso),
      db.prepare(
        `INSERT OR IGNORE INTO promo_vouchers (code, promo_type, label, streamer_name, discount_type, discount_value, bonus_item, max_uses, used_count, total_revenue, is_active, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, '', ?, ?)`
      ).bind('LHRP2026', 'promo', 'Promo Resmi LogHorizon City', 'Event Kota LHRP', 'percent', 10, 'Bonus $5.000 In-Game', 100, nowIso, nowIso),
      db.prepare(
        `INSERT OR IGNORE INTO promo_codes (code, type, owner_name, discount_percent, discount_flat, bonus_item, max_uses, used_count, total_revenue, is_active, created_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, 0, 0, 1, ?)`
      ).bind('LHRP2026', 'promo', 'Event Kota LHRP', 10, 'Bonus $5.000 In-Game', 100, nowIso),
    ]);
  }
  await db.prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)').bind('promo_vouchers_seeded', '1', new Date().toISOString()).run();
}

export async function getVouchersFromDb(db, { onlyActive = false } = {}) {
  await ensurePromoVouchersSeeded(db);
  const where = onlyActive ? 'WHERE is_active = 1' : '';
  const { results } = await db
    .prepare(`SELECT * FROM promo_vouchers ${where} ORDER BY is_active DESC, id DESC LIMIT 100`)
    .all();
  return (Array.isArray(results) ? results : []).map(normalizeVoucherRow).filter(Boolean);
}

export async function getVouchersWithStatsFromDb(db) {
  const vouchers = await getVouchersFromDb(db);
  const { results: orderRows } = await db
    .prepare(
      `SELECT UPPER(COALESCE(NULLIF(promo_code, ''), voucher_code)) AS code,
              COUNT(*) AS total_orders,
              SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved_orders,
              SUM(COALESCE(NULLIF(final_price, 0), price)) AS total_order_value,
              SUM(CASE WHEN status = 'approved' THEN COALESCE(NULLIF(final_price, 0), price) ELSE 0 END) AS approved_revenue
       FROM donation_orders
       WHERE TRIM(COALESCE(NULLIF(promo_code, ''), voucher_code)) != ''
       GROUP BY UPPER(COALESCE(NULLIF(promo_code, ''), voucher_code))`
    )
    .all();

  const statsMap = new Map();
  for (const row of Array.isArray(orderRows) ? orderRows : []) {
    const codeKey = normalizeVoucherCode(row.code);
    if (!codeKey) continue;
    statsMap.set(codeKey, {
      totalOrders: Number(row.total_orders || 0),
      approvedOrders: Number(row.approved_orders || 0),
      totalOrderValue: Number(row.total_order_value || 0),
      approvedRevenue: Number(row.approved_revenue || 0),
    });
  }

  return vouchers.map((v) => {
    const stat = statsMap.get(v.code) || {
      totalOrders: 0,
      approvedOrders: 0,
      totalOrderValue: 0,
      approvedRevenue: 0,
    };
    const reconciledRevenue = Math.max(Number(v.total_revenue || 0), Number(stat.approvedRevenue || 0));
    return {
      ...v,
      totalRevenue: reconciledRevenue,
      total_revenue: reconciledRevenue,
      stats: {
        ...stat,
        approvedRevenue: reconciledRevenue,
      },
    };
  });
}

export async function validateVoucherCode(db, rawCode, basePrice = 0) {
  await ensurePromoVouchersSeeded(db);
  const code = normalizeVoucherCode(rawCode);
  if (!code || code.length < 3) {
    return { valid: false, message: 'Kode promo / referral minimal 3 karakter.' };
  }
  const pcRow = await db.prepare('SELECT * FROM promo_codes WHERE UPPER(code) = ? LIMIT 1').bind(code).first();
  const pvRow = await db.prepare('SELECT * FROM promo_vouchers WHERE UPPER(code) = ? LIMIT 1').bind(code).first();
  let voucher = null;
  if (pcRow) {
    const discountType = Number(pcRow.discount_flat || 0) > 0 && Number(pcRow.discount_percent || 0) === 0 ? 'fixed' : 'percent';
    const discountValue = discountType === 'fixed' ? Number(pcRow.discount_flat || 0) : Number(pcRow.discount_percent || 0);
    voucher = normalizeVoucherRow({
      id: pvRow?.id || 0,
      code: pcRow.code,
      promo_type: pcRow.type,
      streamer_name: pcRow.owner_name,
      label: pvRow?.label || '',
      discount_type: discountType,
      discount_value: discountValue,
      bonus_item: pcRow.bonus_item || pvRow?.bonus_item || '',
      max_uses: pcRow.max_uses,
      used_count: Math.max(Number(pcRow.used_count || 0), Number(pvRow?.used_count || 0)),
      total_revenue: Math.max(Number(pcRow.total_revenue || 0), Number(pvRow?.total_revenue || 0)),
      is_active: pcRow.is_active,
      expires_at: pvRow?.expires_at || '',
      created_at: pcRow.created_at || pvRow?.created_at || '',
      updated_at: pvRow?.updated_at || pcRow.created_at || '',
    });
  } else if (pvRow) {
    voucher = normalizeVoucherRow(pvRow);
  }
  if (!voucher) {
    return { valid: false, message: `Kode "${code}" tidak ditemukan.` };
  }
  if (!voucher.is_active) {
    return { valid: false, message: `Kode "${code}" sedang nonaktif.` };
  }
  if (voucher.expires_at) {
    const expMs = Date.parse(voucher.expires_at);
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      return { valid: false, message: `Kode "${code}" sudah kedaluwarsa.` };
    }
  }
  if (voucher.max_uses > 0 && voucher.used_count >= voucher.max_uses) {
    return { valid: false, message: `Kuota pemakaian kode "${code}" sudah habis (${voucher.used_count}/${voucher.max_uses}).` };
  }

  const price = Math.max(0, Math.round(Number(basePrice) || 0));
  let discountAmount = 0;
  if (price > 0 && voucher.discount_value > 0) {
    if (voucher.discount_type === 'fixed') {
      discountAmount = Math.min(Math.max(0, price - 1000), voucher.discount_value);
    } else {
      const pct = Math.min(80, Math.max(1, voucher.discount_value));
      const rawDiscount = Math.round((price * pct) / 100000) * 1000 || Math.round((price * pct) / 100);
      discountAmount = Math.min(Math.max(0, price - 1000), rawDiscount);
    }
  }
  const finalPrice = Math.max(0, price - discountAmount);

  const ownerTxt = voucher.streamer_name
    ? (voucher.promo_type === 'streamer' ? `Referral Streamer ${voucher.streamer_name}` : `${voucher.streamer_name}`)
    : 'Promo Kota';
  const bonusTxt = voucher.bonus_item ? ` + ${voucher.bonus_item}` : '';

  return {
    valid: true,
    message: `${ownerTxt} (${voucher.code}) aktif!${discountAmount > 0 ? ` Hemat Rp ${discountAmount.toLocaleString('id-ID')}` : ''}${bonusTxt}`,
    voucher,
    discountAmount,
    finalPrice,
  };
}

export async function upsertVoucher(db, input = {}) {
  await ensurePromoVouchersSeeded(db);
  const code = normalizeVoucherCode(input.code);
  if (code.length < 3) {
    throw new Error('Kode promo wajib diisi (minimal 3 karakter huruf/angka).');
  }
  const streamerName = String(input.streamer_name ?? input.owner_name ?? '').trim().slice(0, 60);
  const bonusItem = String(input.bonus_item ?? '').trim().slice(0, 120);
  const rawType = String(input.promo_type ?? input.type ?? '').trim().toLowerCase();
  const promoType = rawType === 'streamer' || rawType === 'promo'
    ? rawType
    : (streamerName ? 'streamer' : 'promo');

  const rawDiscType = input.discount_type === 'fixed' || (Number(input.discount_flat) > 0 && !Number(input.discount_percent))
    ? 'fixed'
    : 'percent';
  const rawVal = Math.max(0, Math.round(Number(
    rawDiscType === 'fixed'
      ? (input.discount_value ?? input.discount_flat ?? 0)
      : (input.discount_value ?? input.discount_percent ?? 0)
  ) || 0));

  const discountValue = rawVal === 0 && bonusItem
    ? 0
    : (rawDiscType === 'percent' ? Math.min(80, Math.max(1, rawVal || 10)) : Math.min(5000000, Math.max(1000, rawVal || 10000)));
  const maxUses = Math.max(0, Math.round(Number(input.max_uses) || 0));
  const isActive = input.is_active === false || input.is_active === 0 ? 0 : 1;
  const label = String(input.label || (streamerName ? `Kode ${promoType === 'streamer' ? 'Referral' : 'Promo'} ${streamerName}` : `Promo ${code}`)).trim().slice(0, 80);
  const expiresAt = String(input.expires_at || '').trim().slice(0, 40);
  const nowIso = new Date().toISOString();

  const existingById = Number(input.id) > 0
    ? await db.prepare('SELECT id FROM promo_vouchers WHERE id = ? LIMIT 1').bind(Number(input.id)).first()
    : null;
  const existingByCode = existingById || await db.prepare('SELECT id FROM promo_vouchers WHERE UPPER(code) = ? LIMIT 1').bind(code).first();

  const syncPromoCodeTable = async (targetRow) => {
    if (!targetRow) return;
    const discPct = targetRow.discount_type === 'percent' ? Number(targetRow.discount_value || 0) : 0;
    const discFlat = targetRow.discount_type === 'fixed' ? Number(targetRow.discount_value || 0) : 0;
    await db
      .prepare(
        `INSERT INTO promo_codes (code, type, owner_name, discount_percent, discount_flat, bonus_item, max_uses, used_count, total_revenue, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           type = excluded.type,
           owner_name = excluded.owner_name,
           discount_percent = excluded.discount_percent,
           discount_flat = excluded.discount_flat,
           bonus_item = excluded.bonus_item,
           max_uses = excluded.max_uses,
           is_active = excluded.is_active`
      )
      .bind(
        code,
        promoType,
        streamerName,
        discPct,
        discFlat,
        bonusItem,
        maxUses,
        Number(targetRow.used_count || 0),
        Number(targetRow.total_revenue || 0),
        isActive,
        targetRow.created_at || nowIso
      )
      .run();
  };

  if (existingByCode?.id) {
    const prevRow = await db.prepare('SELECT code FROM promo_vouchers WHERE id = ? LIMIT 1').bind(existingByCode.id).first();
    await db
      .prepare(
        `UPDATE promo_vouchers
         SET code = ?, promo_type = ?, label = ?, streamer_name = ?, discount_type = ?, discount_value = ?, bonus_item = ?, max_uses = ?, is_active = ?, expires_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(code, promoType, label, streamerName, rawDiscType, discountValue, bonusItem, maxUses, isActive, expiresAt, nowIso, existingByCode.id)
      .run();
    if (prevRow?.code && normalizeVoucherCode(prevRow.code) !== code) {
      await db.prepare('DELETE FROM promo_codes WHERE UPPER(code) = ?').bind(normalizeVoucherCode(prevRow.code)).run();
    }
    const row = await db.prepare('SELECT * FROM promo_vouchers WHERE id = ? LIMIT 1').bind(existingByCode.id).first();
    await syncPromoCodeTable(row);
    await touchSiteConfigUpdatedAt(db);
    return normalizeVoucherRow(row);
  }

  const res = await db
    .prepare(
      `INSERT INTO promo_vouchers (code, promo_type, label, streamer_name, discount_type, discount_value, bonus_item, max_uses, used_count, total_revenue, is_active, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`
    )
    .bind(code, promoType, label, streamerName, rawDiscType, discountValue, bonusItem, maxUses, isActive, expiresAt, nowIso, nowIso)
    .run();
  const row = await db.prepare('SELECT * FROM promo_vouchers WHERE id = ? LIMIT 1').bind(res?.meta?.last_row_id).first();
  await syncPromoCodeTable(row);
  await touchSiteConfigUpdatedAt(db);
  return normalizeVoucherRow(row);
}

export async function incrementVoucherUsage(db, rawCode) {
  await ensureTables(db);
  const code = normalizeVoucherCode(rawCode);
  if (!code) return false;
  const nowIso = new Date().toISOString();
  await db.batch([
    db.prepare('UPDATE promo_vouchers SET used_count = used_count + 1, updated_at = ? WHERE UPPER(code) = ?').bind(nowIso, code),
    db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE UPPER(code) = ?').bind(code),
  ]);
  await touchSiteConfigUpdatedAt(db);
  return true;
}

export async function deleteVoucher(db, id) {
  await ensureTables(db);
  const targetId = Number(id);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    throw new Error('ID voucher tidak valid.');
  }
  const existing = await db.prepare('SELECT code FROM promo_vouchers WHERE id = ? LIMIT 1').bind(targetId).first();
  const res = await db.prepare('DELETE FROM promo_vouchers WHERE id = ?').bind(targetId).run();
  if (!res?.meta?.changes) {
    throw new Error('Kode voucher tidak ditemukan.');
  }
  if (existing?.code) {
    await db.prepare('DELETE FROM promo_codes WHERE UPPER(code) = ?').bind(normalizeVoucherCode(existing.code)).run();
  }
  await touchSiteConfigUpdatedAt(db);
  return true;
}

// =========================================================================
// CITY EVENTS & SCHEDULE CALENDAR (WIB / Asia/Jakarta)
// =========================================================================
const OFFICIAL_EVENT_CATEGORIES = new Set(['Balap Resmi', 'Event Komunitas', 'RP Besar', 'Maintenance']);

export function normalizeCityEventCategory(raw) {
  const txt = String(raw || '').trim();
  if (OFFICIAL_EVENT_CATEGORIES.has(txt)) return txt;
  const low = txt.toLowerCase();
  if (/balap|race|drift|drag|touring/.test(low)) return 'Balap Resmi';
  if (/rp\s*besar|gang|faction|sidang|operasi/.test(low)) return 'RP Besar';
  if (/maint|perbaikan|patch|restart/.test(low)) return 'Maintenance';
  return 'Event Komunitas';
}

function buildWibIsoDaysFromNow(daysOffset = 2, hourWib = 20, minuteWib = 0) {
  const jakartaMs = Date.now() + 7 * 3600 * 1000 + daysOffset * 86400 * 1000;
  const d = new Date(jakartaMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(hourWib).padStart(2, '0');
  const mm = String(minuteWib).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:${mm}:00+07:00`;
}

export function normalizeCityEventRow(row) {
  if (!row || typeof row !== 'object') return null;
  const startAt = String(row.start_at ?? row.startAt ?? '').trim();
  const endAt = String(row.end_at ?? row.endAt ?? '').trim();
  const location = String(row.location_ic ?? row.location ?? '').trim();
  const imageUrl = sanitizeSafeMediaUrl(row.image_url ?? row.imageUrl ?? row.banner_url, '');
  const isPinned = Boolean(Number(row.is_featured) === 1 || row.is_featured === true || row.isPinned === true);
  return {
    id: Number(row.id) || 0,
    title: String(row.title || '').trim(),
    category: normalizeCityEventCategory(row.category),
    start_at: startAt,
    startAt,
    end_at: endAt,
    endAt,
    location_ic: location,
    location,
    reward: String(row.reward || '').trim(),
    description: String(row.description || '').trim(),
    image_url: imageUrl,
    imageUrl,
    is_featured: isPinned,
    isPinned,
    created_by: String(row.created_by || '').trim(),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export async function ensureCityEventsSeeded(db) {
  await ensureTables(db);
  const [flagV2, flagV1, initialized] = await Promise.all([
    db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('city_events_seeded_v2').first(),
    db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('city_events_seeded').first(),
    isDatabaseInitialized(db),
  ]);
  if (flagV2?.value === '1') return;
  const countRow = await db.prepare('SELECT COUNT(*) AS total FROM city_events').first();
  if (Number(countRow?.total || 0) === 0 && !initialized) {
    const nowIso = new Date().toISOString();
    await db.batch([
      db.prepare(
        `INSERT INTO city_events (title, category, start_at, end_at, location_ic, reward, description, is_featured, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        'Grand Prix Street Racing Los Santos',
        'Balap Resmi',
        buildWibIsoDaysFromNow(2, 20, 0),
        buildWibIsoDaysFromNow(2, 22, 0),
        'Sirkuit Santa Maria Beach → Pier',
        'Uang IC $250.000 + Trofi Juara Kota',
        'Kompetisi balap jalanan legal kelas Sport & Super Car yang diawasi Kepolisian & Paramedis LogHorizon City.',
        1,
        'System Seed',
        nowIso,
        nowIso
      ),
      db.prepare(
        `INSERT INTO city_events (title, category, start_at, end_at, location_ic, reward, description, is_featured, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        'Konvoi Akbar & Pasar Malam Warga',
        'Event Komunitas',
        buildWibIsoDaysFromNow(4, 19, 30),
        buildWibIsoDaysFromNow(4, 21, 30),
        'Bandara LS → Taman Balai Kota',
        'Doorprize $50.000 IC & Voucher Modifikasi Bengkel',
        'Ajang kumpul seluruh warga baru dan veteran, konvoi kendaraan keliling kota, serta bazar kuliner 11 bisnis resmi.',
        0,
        'System Seed',
        nowIso,
        nowIso
      ),
      db.prepare(
        `INSERT INTO city_events (title, category, start_at, end_at, location_ic, reward, description, is_featured, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        'Sidang Raya Pemerintah & Operasi Gabungan',
        'RP Besar',
        buildWibIsoDaysFromNow(6, 21, 0),
        buildWibIsoDaysFromNow(6, 23, 0),
        'Balai Kota Pershing Square',
        'Roleplay Politik, Pajak Bisnis & Penghargaan Warga Teladan',
        'Rapat terbuka Pemerintah Kota bersama instansi SAPD, EMS, serta pimpinan 11 fraksi & bisnis resmi.',
        0,
        'System Seed',
        nowIso,
        nowIso
      ),
    ]);
  }
  await db.prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)').bind('city_events_seeded_v2', '1', new Date().toISOString()).run();
}

export async function getCityEventsFromDb(db, { limit = 50 } = {}) {
  await ensureCityEventsSeeded(db);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const { results } = await db
    .prepare('SELECT * FROM city_events ORDER BY is_featured DESC, start_at ASC, id DESC LIMIT ?')
    .bind(safeLimit)
    .all();
  return (Array.isArray(results) ? results : []).map(normalizeCityEventRow).filter(Boolean);
}

function normalizeWibDateTimeInput(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(s)) {
    return `${s.length === 16 ? `${s}:00` : s}+07:00`;
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : '';
}

export async function upsertCityEvent(db, input = {}, actorName = 'Staff') {
  await ensureCityEventsSeeded(db);
  const title = String(input.title || '').trim().slice(0, 120);
  if (title.length < 3) {
    throw new Error('Judul event wajib diisi minimal 3 karakter.');
  }
  const startAt = normalizeWibDateTimeInput(input.start_at ?? input.startAt);
  if (!startAt) {
    throw new Error('Tanggal & jam mulai event (WIB) wajib valid.');
  }
  const rawEndAt = input.end_at ?? input.endAt;
  const endAt = rawEndAt ? normalizeWibDateTimeInput(rawEndAt) : '';
  const category = normalizeCityEventCategory(input.category);
  const locationIc = String(input.location_ic ?? input.location ?? '').trim().slice(0, 120);
  const reward = String(input.reward || '').trim().slice(0, 120);
  const description = String(input.description || '').trim().slice(0, 800);
  const imageUrl = validateOptionalMediaUrl(input.image_url ?? input.imageUrl ?? input.banner_url);
  const isFeatured =
    input.is_featured === true || Number(input.is_featured) === 1 || input.isPinned === true || Number(input.isPinned) === 1
      ? 1
      : 0;
  const nowIso = new Date().toISOString();

  if (isFeatured === 1) {
    await db.prepare('UPDATE city_events SET is_featured = 0 WHERE is_featured = 1').run();
  }

  const targetId = Number(input.id || 0);
  if (targetId > 0) {
    await db
      .prepare(
        `UPDATE city_events
         SET title = ?, category = ?, start_at = ?, end_at = ?, location_ic = ?, reward = ?, description = ?, image_url = ?, is_featured = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(title, category, startAt, endAt, locationIc, reward, description, imageUrl, isFeatured, nowIso, targetId)
      .run();
    const row = await db.prepare('SELECT * FROM city_events WHERE id = ? LIMIT 1').bind(targetId).first();
    if (!row) throw new Error('Jadwal event tidak ditemukan.');
    await touchSiteConfigUpdatedAt(db);
    return normalizeCityEventRow(row);
  }

  const res = await db
    .prepare(
      `INSERT INTO city_events (title, category, start_at, end_at, location_ic, reward, description, image_url, is_featured, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(title, category, startAt, endAt, locationIc, reward, description, imageUrl, isFeatured, String(actorName || 'Staff').slice(0, 60), nowIso, nowIso)
    .run();
  const row = await db.prepare('SELECT * FROM city_events WHERE id = ? LIMIT 1').bind(res?.meta?.last_row_id).first();
  await touchSiteConfigUpdatedAt(db);
  return normalizeCityEventRow(row);
}

export async function deleteCityEvent(db, id) {
  await ensureTables(db);
  const targetId = Number(id);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    throw new Error('ID event tidak valid.');
  }
  const res = await db.prepare('DELETE FROM city_events WHERE id = ?').bind(targetId).run();
  if (!res?.meta?.changes) {
    throw new Error('Jadwal event tidak ditemukan.');
  }
  await touchSiteConfigUpdatedAt(db);
  return true;
}

export async function saveUploadedImage(db, {
  id,
  uploaderDiscordId = '',
  mimeType = 'image/webp',
  dataBase64 = '',
  byteSize = 0,
  filename = 'upload.webp',
}) {
  await ensureTables(db);
  const cleanId = String(id || '').trim();
  if (!/^img_[A-Za-z0-9_-]{6,40}$/.test(cleanId)) {
    throw new Error('ID media tidak valid.');
  }
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO uploaded_images (id, uploader_discord_id, mime_type, data_base64, byte_size, filename, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      cleanId,
      String(uploaderDiscordId || '').trim(),
      String(mimeType || 'image/webp').trim(),
      String(dataBase64 || '').trim(),
      Math.max(0, Number(byteSize) || 0),
      String(filename || 'upload.webp').trim().slice(0, 120),
      nowIso
    )
    .run();
  return getUploadedImageById(db, cleanId);
}

export async function getUploadedImageById(db, id) {
  await ensureTables(db);
  const cleanId = String(id || '').trim();
  if (!/^img_[A-Za-z0-9_-]{6,40}$/.test(cleanId)) return null;
  const row = await db
    .prepare('SELECT id, uploader_discord_id, mime_type, data_base64, byte_size, filename, created_at FROM uploaded_images WHERE id = ? LIMIT 1')
    .bind(cleanId)
    .first();
  return row || null;
}

// =========================================================================
// LHNEWS — KORAN DIGITAL KOTA (PEWARTA BERITA KOTA LOGHORIZON CITY)
// =========================================================================
const OFFICIAL_NEWS_CATEGORIES = new Set([
  'Breaking News',
  'Kriminal & Kepolisian',
  'Bisnis & Otomotif',
  'Hiburan & Gaya Hidup',
  'Gosip Warga',
]);

export function normalizeNewsCategory(raw) {
  const txt = String(raw || '').trim();
  if (OFFICIAL_NEWS_CATEGORIES.has(txt)) return txt;
  const low = txt.toLowerCase();
  if (/kriminal|polisi|sapd|perampok|baku\s*tembak|penangkapan/.test(low)) return 'Kriminal & Kepolisian';
  if (/bisnis|otomotif|bengkel|modif|mobil|showroom|ekonomi/.test(low)) return 'Bisnis & Otomotif';
  if (/hibur|club|resto|musik|pantai|event|gaya/.test(low)) return 'Hiburan & Gaya Hidup';
  if (/gosip|warga|unik|viral|kabar/.test(low)) return 'Gosip Warga';
  return 'Breaking News';
}

export function slugifyNewsTitle(raw) {
  const base = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 72);
  return base || `berita-${Date.now()}`;
}

export function parseNewsReactions(raw) {
  const base = { like: 0, shock: 0, laugh: 0 };
  if (!raw) return base;
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (obj && typeof obj === 'object') {
      base.like = Math.max(0, Math.round(Number(obj.like) || 0));
      base.shock = Math.max(0, Math.round(Number(obj.shock) || 0));
      base.laugh = Math.max(0, Math.round(Number(obj.laugh) || 0));
    }
  } catch {}
  return base;
}

export function normalizeNewsRow(row) {
  if (!row || typeof row !== 'object') return null;
  return {
    id: Number(row.id) || 0,
    slug: String(row.slug || ''),
    title: String(row.title || '').trim(),
    summary: String(row.summary || '').trim(),
    content: String(row.content || '').trim(),
    category: normalizeNewsCategory(row.category),
    cover_image: sanitizeSafeMediaUrl(row.cover_image, '/assets/vehicle-placeholder.svg'),
    author_discord_id: String(row.author_discord_id || '').trim(),
    author_ic_name: String(row.author_ic_name || 'Redaksi LHNews').trim(),
    author_role_title: String(row.author_role_title || 'Jurnalis LHNews').trim(),
    is_breaking: Boolean(Number(row.is_breaking) === 1 || row.is_breaking === true),
    status: row.status === 'draft' ? 'draft' : 'published',
    views: Math.max(0, Math.round(Number(row.views) || 0)),
    reactions: parseNewsReactions(row.reactions || row.reactions_json),
    reactions_json: typeof row.reactions_json === 'string' && row.reactions_json.trim()
      ? row.reactions_json
      : JSON.stringify(parseNewsReactions(row.reactions)),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export function stripPublicNewsFields(article) {
  if (!article || typeof article !== 'object') return article;
  const { author_discord_id, content, ...safeArticle } = article;
  return safeArticle;
}

export async function ensureCityNewsSeeded(db) {
  await ensureTables(db);
  const flag = await db.prepare('SELECT value FROM site_config WHERE key = ? LIMIT 1').bind('city_news_seeded').first();
  if (flag?.value !== '1') {
    const countRow = await db.prepare('SELECT COUNT(*) AS total FROM city_news').first();
    if (Number(countRow?.total || 0) === 0 && !(await isDatabaseInitialized(db))) {
      const now = Date.now();
      const t1 = new Date(now - 2 * 3600 * 1000).toISOString();
      const t2 = new Date(now - 6 * 3600 * 1000).toISOString();
      const t3 = new Date(now - 14 * 3600 * 1000).toISOString();
      await db.batch([
        db.prepare(
          `INSERT OR IGNORE INTO city_news (slug, title, summary, content, category, cover_image, author_discord_id, author_ic_name, author_role_title, is_breaking, status, views, reactions, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'published', 142, '{"like":24,"shock":6,"laugh":3}', ?, ?)`
        ).bind(
          'grand-opening-pring-sewu-beach-club-santa-maria',
          'Grand Opening Pring Sewu Beach Club Diserbu Ratusan Warga Pesisir Santa Maria',
          'Suasana malam pesisir Santa Maria Beach berubah meriah saat Pring Sewu resmi membuka panggung musik terbuka dan kuliner malam untuk seluruh warga kota.',
          'SANTA MARIA BEACH — Ratusan warga LogHorizon City memadati kawasan pesisir Santa Maria sejak pukul 19.30 WIB untuk menghadiri peresmian Pring Sewu Beach Club.\n\nAcara dibuka dengan iring-iringan kendaraan klasik dan modern di sepanjang promenade pantai, diikuti sajian musik DJ serta menu hidangan khas yang disiapkan pengelola bisnis resmi kota.\n\nPengelola mengajak warga menjaga ketertiban lalu lintas di area parkir agar suasana hiburan malam kota tetap aman, nyaman, dan ramah bagi warga baru maupun veteran.',
          'Hiburan & Gaya Hidup',
          '/assets/gallery-santa-maria.jpg',
          '',
          'Aira_Nadine',
          'Pewarta Berita Kota LOGHORIZON CITY',
          t1,
          t1
        ),
        db.prepare(
          `INSERT OR IGNORE INTO city_news (slug, title, summary, content, category, cover_image, author_discord_id, author_ic_name, author_role_title, is_breaking, status, views, reactions, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'published', 198, '{"like":31,"shock":14,"laugh":2}', ?, ?)`
        ).bind(
          'patroli-terpadu-kepolisian-daerah-pengawasan-jalur-logistik',
          'Kepolisian Daerah Perketat Patroli Jalur Logistik & Kawasan Pusat Kota Malam Hari',
          'Unit patroli Kepolisian Daerah mengerahkan personel gabungan di jalur utama kota demi menekan aksi kejahatan jalanan dan memastikan keamanan pekerja malam.',
          'DOWNTOWN LOS SANTOS — Aparat Kepolisian Daerah LogHorizon City resmi meningkatkan intensitas patroli terpadu di persimpangan utama, kawasan bank, dan jalur angkutan trucker pada jam rawan malam.\n\nKepala Regu Patroli menyampaikan bahwa pemeriksaan surat kendaraan serta kesiapan medis bersama tim Paramedis berjalan tertib dengan respons cepat melalui layanan darurat kota.\n\nWarga diimbau segera melapor apabila menemukan aktivitas mencurigakan serta selalu mematuhi batas kecepatan di area padat.',
          'Kriminal & Kepolisian',
          '/assets/news-pd-patrol.jpg',
          '',
          'Raka_Pratama',
          'Koresponden Kriminal LHNews',
          t2,
          t2
        ),
        db.prepare(
          `INSERT OR IGNORE INTO city_news (slug, title, summary, content, category, cover_image, author_discord_id, author_ic_name, author_role_title, is_breaking, status, views, reactions, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'published', 115, '{"like":19,"shock":3,"laugh":7}', ?, ?)`
        ).bind(
          'geliat-modifikasi-otomotif-bengkel-jaya-abadi-driftking',
          'Geliat Otomotif Kota: Bengkel Jaya Abadi & DriftKing Ramai Antrean Tuning Jelang Akhir Pekan',
          'Menjelang jadwal balap resmi kota, dua bengkel legendaris mencatat lonjakan kunjungan mekanik untuk servis mesin dan penyetelan kaki-kaki.',
          'LAS VENTURAS STRIP — Deru mesin sport terdengar bersahutan sejak sore di bengkel resmi kota seiring persiapan para pembalap menghadapi agenda balap akhir pekan.\n\nPara mekanik Bengkel Jaya Abadi dan DriftKing Workshop mengaku sibuk menangani pengecekan mesin, perbaikan bodi, hingga konsultasi setelan suspensi agar kendaraan siap tampil prima.\n\nPengunjung juga memanfaatkan layanan katering setempat sambil berdiskusi mengenai teknik berkendara aman di jalan raya.',
          'Bisnis & Otomotif',
          '/assets/news-car-meet.jpg',
          '',
          'Dimas_Kencana',
          'Jurnalis Otomotif LHNews',
          t3,
          t3
        ),
      ]);
    }
    await db.prepare('INSERT OR REPLACE INTO site_config (key, value, updated_at) VALUES (?, ?, ?)').bind('city_news_seeded', '1', new Date().toISOString()).run();
  }
  await ensureLatestCityNewsMigration(db);
}

export async function getCityNewsFromDb(db, { onlyPublished = true, category = '', query = '', limit = 50 } = {}) {
  await ensureCityNewsSeeded(db);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const conds = [];
  const binds = [];
  if (onlyPublished) {
    conds.push("status = 'published'");
  }
  if (category && category !== 'Semua') {
    conds.push('category = ?');
    binds.push(normalizeNewsCategory(category));
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { results } = await db
    .prepare(`SELECT * FROM city_news ${where} ORDER BY is_breaking DESC, created_at DESC, id DESC LIMIT ?`)
    .bind(...binds, safeLimit)
    .all();

  const items = (Array.isArray(results) ? results : []).map(normalizeNewsRow).filter(Boolean);
  const q = String(query || '').trim().toLowerCase();
  if (!q) return items;
  return items.filter((a) =>
    `${a.title} ${a.summary} ${a.category} ${a.author_ic_name}`.toLowerCase().includes(q)
  );
}

export async function getCityNewsByIdOrSlug(db, idOrSlug, { onlyPublished = true } = {}) {
  await ensureCityNewsSeeded(db);
  const raw = String(idOrSlug || '').trim();
  if (!raw) return null;
  const isNum = /^\d+$/.test(raw);
  const pubClause = onlyPublished ? "AND status = 'published'" : '';
  const row = await db
    .prepare(`SELECT * FROM city_news WHERE ${isNum ? 'id = ?' : 'slug = ?'} ${pubClause} LIMIT 1`)
    .bind(isNum ? Number(raw) : raw)
    .first();
  return normalizeNewsRow(row);
}

export async function getUserNewsReaction(db, newsId, userKey) {
  const targetId = Number(newsId);
  const key = String(userKey || '').trim().slice(0, 120);
  if (!Number.isFinite(targetId) || targetId <= 0 || !key) return null;
  await ensureTables(db);
  const row = await db
    .prepare('SELECT reaction FROM news_reactions_log WHERE news_id = ? AND user_key = ? LIMIT 1')
    .bind(targetId, key)
    .first();
  const r = String(row?.reaction || '');
  return ['like', 'shock', 'laugh'].includes(r) ? r : null;
}

export async function recordUniqueCityNewsView(db, id, viewerKey, windowMs = 1800000) {
  const targetId = Number(id);
  const key = String(viewerKey || '').trim().slice(0, 120);
  if (!Number.isFinite(targetId) || targetId <= 0) return { views: 0, counted: false };
  await ensureTables(db);
  const currentRow = await db.prepare("SELECT views FROM city_news WHERE id = ? AND status = 'published' LIMIT 1").bind(targetId).first();
  if (!currentRow) return { views: 0, counted: false };
  const currentViews = Math.max(0, Number(currentRow.views) || 0);
  if (!key) return { views: currentViews, counted: false };

  const nowMs = Date.now();
  const prior = await db
    .prepare('SELECT viewed_at FROM news_views_log WHERE news_id = ? AND viewer_key = ? LIMIT 1')
    .bind(targetId, key)
    .first();
  if (prior && nowMs - Number(prior.viewed_at || 0) < windowMs) {
    return { views: currentViews, counted: false };
  }

  await db.batch([
    db
      .prepare('INSERT OR REPLACE INTO news_views_log (news_id, viewer_key, viewed_at) VALUES (?, ?, ?)')
      .bind(targetId, key, nowMs),
    db
      .prepare("UPDATE city_news SET views = views + 1 WHERE id = ? AND status = 'published'")
      .bind(targetId),
  ]);
  const updated = await db.prepare('SELECT views FROM city_news WHERE id = ? LIMIT 1').bind(targetId).first();
  return { views: Math.max(currentViews + 1, Number(updated?.views || 0)), counted: true };
}

export async function toggleCityNewsReaction(db, id, userKey, reactionType) {
  const targetId = Number(id);
  const cleanKey = String(userKey || '').trim().slice(0, 120);
  const key = ['like', 'shock', 'laugh'].includes(String(reactionType)) ? String(reactionType) : null;
  if (!Number.isFinite(targetId) || targetId <= 0 || !key || !cleanKey) {
    throw new Error('Reaksi atau identitas berita tidak valid.');
  }
  await ensureTables(db);
  const row = await db.prepare("SELECT reactions FROM city_news WHERE id = ? AND status = 'published' LIMIT 1").bind(targetId).first();
  if (!row) throw new Error('Artikel berita tidak ditemukan.');

  const reactions = parseNewsReactions(row.reactions);
  const existing = await db
    .prepare('SELECT reaction FROM news_reactions_log WHERE news_id = ? AND user_key = ? LIMIT 1')
    .bind(targetId, cleanKey)
    .first();
  const prevType = ['like', 'shock', 'laugh'].includes(String(existing?.reaction || ''))
    ? String(existing.reaction)
    : null;
  const nowIso = new Date().toISOString();

  let userReaction = key;
  const stmts = [];

  const reactionsJson = JSON.stringify(reactions);
  if (prevType === key) {
    reactions[key] = Math.max(0, (reactions[key] || 0) - 1);
    userReaction = null;
    stmts.push(
      db.prepare('DELETE FROM news_reactions_log WHERE news_id = ? AND user_key = ?').bind(targetId, cleanKey)
    );
  } else if (prevType) {
    reactions[prevType] = Math.max(0, (reactions[prevType] || 0) - 1);
    reactions[key] = (reactions[key] || 0) + 1;
    stmts.push(
      db
        .prepare('UPDATE news_reactions_log SET reaction = ?, reaction_type = ?, updated_at = ? WHERE news_id = ? AND user_key = ?')
        .bind(key, key, nowIso, targetId, cleanKey)
    );
  } else {
    reactions[key] = (reactions[key] || 0) + 1;
    stmts.push(
      db
        .prepare('INSERT INTO news_reactions_log (news_id, user_key, reaction, reaction_type, updated_at) VALUES (?, ?, ?, ?, ?)')
        .bind(targetId, cleanKey, key, key, nowIso)
    );
  }

  const nextReactionsJson = JSON.stringify(reactions);
  stmts.push(
    db.prepare('UPDATE city_news SET reactions = ?, reactions_json = ? WHERE id = ?').bind(nextReactionsJson, nextReactionsJson, targetId)
  );
  await db.batch(stmts);
  return { reactions, userReaction };
}

export async function incrementCityNewsViews(db, id, viewerKey = '') {
  const res = await recordUniqueCityNewsView(db, id, viewerKey);
  return res.views;
}

export async function incrementCityNewsReaction(db, id, reactionType, userKey = '') {
  const res = await toggleCityNewsReaction(db, id, userKey, reactionType);
  return res.reactions;
}

export async function upsertCityNews(db, input = {}, actor = {}) {
  await ensureCityNewsSeeded(db);
  const title = String(input.title || '').trim().slice(0, 150);
  const content = String(input.content || '').trim().slice(0, 25000);
  if (title.length < 4) throw new Error('Judul berita minimal 4 karakter.');
  if (content.length < 15) throw new Error('Isi artikel minimal 15 karakter.');

  const summary = String(input.summary || '').trim().slice(0, 320) || content.replace(/\s+/g, ' ').slice(0, 180);
  const category = normalizeNewsCategory(input.category);
  const coverImage = sanitizeSafeMediaUrl(input.cover_image, '/assets/vehicle-placeholder.svg');
  const authorIcName = String(input.author_ic_name || actor.icName || actor.username || 'Redaksi LHNews').trim().slice(0, 60);
  const authorRoleTitle = String(input.author_role_title || 'Jurnalis LHNews').trim().slice(0, 80);
  const isBreaking = input.is_breaking === true || Number(input.is_breaking) === 1 ? 1 : 0;
  const status = input.status === 'draft' ? 'draft' : 'published';
  const nowIso = new Date().toISOString();

  const targetId = Number(input.id || 0);
  if (targetId > 0) {
    const existing = await db.prepare('SELECT id, author_discord_id FROM city_news WHERE id = ? LIMIT 1').bind(targetId).first();
    if (!existing) throw new Error('Artikel berita tidak ditemukan.');
    if (!actor.isOwner && String(existing.author_discord_id || '') !== String(actor.discordId || '')) {
      throw new Error('Anda hanya dapat mengedit artikel yang Anda tulis sendiri.');
    }
    await db
      .prepare(
        `UPDATE city_news
         SET title = ?, summary = ?, content = ?, category = ?, cover_image = ?, author_ic_name = ?, author_role_title = ?, is_breaking = ?, status = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(title, summary, content, category, coverImage, authorIcName, authorRoleTitle, isBreaking, status, nowIso, targetId)
      .run();
    const updated = await db.prepare('SELECT * FROM city_news WHERE id = ? LIMIT 1').bind(targetId).first();
    await touchSiteConfigUpdatedAt(db);
    return normalizeNewsRow(updated);
  }

  let slug = slugifyNewsTitle(title);
  const dup = await db.prepare('SELECT id FROM city_news WHERE slug = ? LIMIT 1').bind(slug).first();
  if (dup) slug = `${slug.slice(0, 58)}-${Date.now().toString(36).slice(-5)}`;

  const res = await db
    .prepare(
      `INSERT INTO city_news (slug, title, summary, content, category, cover_image, author_discord_id, author_ic_name, author_role_title, is_breaking, status, views, reactions, reactions_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '{"like":0,"shock":0,"laugh":0}', '{"like":0,"shock":0,"laugh":0}', ?, ?)`
    )
    .bind(
      slug,
      title,
      summary,
      content,
      category,
      coverImage,
      String(actor.discordId || ''),
      authorIcName,
      authorRoleTitle,
      isBreaking,
      status,
      nowIso,
      nowIso
    )
    .run();
  const inserted = await db.prepare('SELECT * FROM city_news WHERE id = ? LIMIT 1').bind(res?.meta?.last_row_id).first();
  await touchSiteConfigUpdatedAt(db);
  return normalizeNewsRow(inserted);
}

export async function deleteCityNews(db, id, actor = {}) {
  await ensureTables(db);
  const targetId = Number(id);
  if (!Number.isFinite(targetId) || targetId <= 0) throw new Error('ID berita tidak valid.');
  const existing = await db.prepare('SELECT id, author_discord_id FROM city_news WHERE id = ? LIMIT 1').bind(targetId).first();
  if (!existing) throw new Error('Artikel berita tidak ditemukan.');
  if (!actor.isOwner && String(existing.author_discord_id || '') !== String(actor.discordId || '')) {
    throw new Error('Anda hanya dapat menghapus artikel yang Anda tulis sendiri.');
  }
  await db.batch([
    db.prepare('DELETE FROM news_reactions_log WHERE news_id = ?').bind(targetId),
    db.prepare('DELETE FROM news_views_log WHERE news_id = ?').bind(targetId),
    db.prepare('DELETE FROM city_news WHERE id = ?').bind(targetId),
  ]);
  await touchSiteConfigUpdatedAt(db);
  return true;
}
