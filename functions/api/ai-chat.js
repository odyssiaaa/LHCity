/**
 * LogHorizon City — Cloudflare Pages Function: /api/ai-chat
 * Mendukung mode "public" (LogHorizon AI Guide) dan mode "admin" (AI CMS Copilot)
 */

import {
  getAdminDiscordIds,
  jsonResponse,
  verifyTokenPayload,
} from '../_auth.js';

const GEMINI_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-3.8-flash-lite',
  'gemini-3.8-flash',
  'gemini-2.0-flash',
];

function extractJsonFromText(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Tidak menemukan objek JSON valid dalam respons AI.');
  }
}

function parseRupiahAmount(raw) {
  const lower = String(raw || '').toLowerCase().trim();
  const numMatch = lower.match(/(\d+(?:[.,]\d+)*)\s*(rb|ribu|k|jt|juta)?/);
  if (!numMatch) return null;
  const digits = Number(numMatch[1].replace(/[.,]/g, ''));
  if (!Number.isFinite(digits)) return null;
  const unit = numMatch[2] || '';
  if (unit === 'rb' || unit === 'ribu' || unit === 'k') return digits * 1000;
  if (unit === 'jt' || unit === 'juta') return digits * 1000000;
  return digits;
}

function tryLocalAdminCommand(message, siteData) {
  const q = String(message || '').trim();
  const lower = q.toLowerCase();
  const cloned = JSON.parse(JSON.stringify(siteData));

  // 1. Mass update semua harga kendaraan
  if (/(semua\s+(?:harga\s+)?kendaraan|kendaraan.*semua)/.test(lower) && /harga/.test(lower)) {
    const amountMatch = lower.match(/(?:jadi|ke|=)\s*(?:rp\.?\s*)?(\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta))?)/i);
    const price = amountMatch ? parseRupiahAmount(amountMatch[1]) : null;
    if (price !== null && price >= 0 && Array.isArray(cloned.vehicles)) {
      cloned.vehicles = cloned.vehicles.map((v) => ({ ...v, price }));
      return {
        reply: `Semua harga (${cloned.vehicles.length} kendaraan) berhasil diubah menjadi Rp ${price.toLocaleString('id-ID')}.`,
        updatedData: cloned,
      };
    }
  }

  // 2. Reset semua slot terjual kendaraan
  if (/(reset|nolkan|kosongkan).*(semua\s+)?slot/.test(lower) || /semua\s+slot.*(reset|0|nol)/.test(lower)) {
    if (Array.isArray(cloned.vehicles)) {
      cloned.vehicles = cloned.vehicles.map((v) => ({ ...v, sold: 0 }));
      return {
        reply: `Slot terjual untuk seluruh ${cloned.vehicles.length} kendaraan berhasil di-reset menjadi 0.`,
        updatedData: cloned,
      };
    }
  }

  // 3. Buka / Tutup semua faction
  if (/(buka|open|tutup|close).*(semua\s+)?(faction|instansi)/.test(lower) && /semua/.test(lower)) {
    const isClose = /(tutup|close)/.test(lower);
    const nextStatus = isClose ? 'Tutup' : 'Open Recruitment';
    if (Array.isArray(cloned.factions)) {
      cloned.factions = cloned.factions.map((f) => ({
        ...f,
        status: nextStatus,
        quota: isClose ? 'Penuh' : f.quota === 'Penuh' ? 'Terbuka' : f.quota,
      }));
      return {
        reply: `Status seluruh ${cloned.factions.length} instansi/faction berhasil diubah menjadi "${nextStatus}".`,
        updatedData: cloned,
      };
    }
  }

  // 4. Buka / Tutup faction spesifik (cth: "Tutup rekrutmen Police")
  if (/(buka|open|tutup|close).*(rekrutmen|recruitment|faction|instansi)?/.test(lower) && Array.isArray(cloned.factions)) {
    const matchedFaction = cloned.factions.find((f) => {
      const fname = String(f.name || '').toLowerCase();
      const fid = String(f.id || '').toLowerCase();
      return (fid && lower.includes(fid)) || fname.split(/[(\s)]+/).some((tok) => tok.length >= 3 && lower.includes(tok));
    });
    if (matchedFaction && !/kendaraan|mobil|motor|slot|harga/.test(lower)) {
      const isClose = /(tutup|close)/.test(lower);
      matchedFaction.status = isClose ? 'Tutup' : 'Open Recruitment';
      const quotaMatch = q.match(/kuota(?:nya)?\s+(?:jadi|menjadi|=)\s+([^\.,]+)/i);
      if (quotaMatch) {
        matchedFaction.quota = quotaMatch[1].trim();
      } else if (isClose) {
        matchedFaction.quota = 'Penuh';
      }
      return {
        reply: `Rekrutmen ${matchedFaction.name} diubah menjadi "${matchedFaction.status}" (Kuota: ${matchedFaction.quota}).`,
        updatedData: cloned,
      };
    }
  }

  // 5. Ubah harga atau slot kendaraan spesifik
  if (Array.isArray(cloned.vehicles)) {
    const matchedVeh = cloned.vehicles.find((v) => {
      const vname = String(v.name || '').toLowerCase();
      return vname.length >= 3 && lower.includes(vname);
    });
    if (matchedVeh) {
      const changes = [];
      const priceMatch = lower.match(/harga(?:\s+[a-z0-9\s]+)?\s+(?:jadi|menjadi|=)\s*(?:rp\.?\s*)?(\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta))?)/i);
      if (priceMatch) {
        const nextPrice = parseRupiahAmount(priceMatch[1]);
        if (nextPrice !== null) {
          matchedVeh.price = nextPrice;
          changes.push(`harga Rp ${nextPrice.toLocaleString('id-ID')}`);
        }
      }
      const slotMatch = lower.match(/(?:slot(?:\s+terjual)?|sold)\s+(?:[a-z0-9\s]+\s+)?(?:jadi|menjadi|=)\s*(\d+)(?:\s*\/\s*(\d+))?/i);
      if (slotMatch) {
        matchedVeh.sold = Math.max(0, Number(slotMatch[1]) || 0);
        if (slotMatch[2]) matchedVeh.maxSlot = Math.max(1, Number(slotMatch[2]) || 1);
        changes.push(`slot terjual ${matchedVeh.sold}/${matchedVeh.maxSlot ?? 'Unlim'}`);
      }
      if (changes.length > 0) {
        return {
          reply: `${matchedVeh.name} diperbarui: ${changes.join(', ')}.`,
          updatedData: cloned,
        };
      }
    }
  }

  return null;
}

async function callGeminiWithFallback(apiKey, payload, timeoutMs = 4000) {
  let lastError = 'Gagal menghubungi Gemini API.';
  let lastStatus = 502;

  for (const model of GEMINI_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const bodyPayload =
        model.includes('2.0') && payload.generationConfig?.responseMimeType
          ? {
              ...payload,
              generationConfig: {
                ...payload.generationConfig,
                responseMimeType: undefined,
              },
            }
          : payload;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(bodyPayload),
      });
      const data = await res.json();
      if (res.ok) {
        return { ok: true, status: res.status, data, model };
      }
      lastStatus = res.status;
      lastError = (data && data.error && data.error.message) || `HTTP ${res.status} (${model})`;
    } catch (err) {
      lastError = err.name === 'AbortError' ? `Timeout ${Math.round(timeoutMs / 1000)}s (${model})` : (err.message || `Network error (${model})`);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return { ok: false, status: lastStatus, error: lastError };
}

function buildSmartLocalFallback(message, siteData) {
  const q = String(message || '').toLowerCase();
  const srv = (siteData && siteData.server) || {
    name: 'LogHorizon City',
    ip: '95.135.92.147',
    port: 5032,
    discordUrl: 'https://discord.gg/GHypKuzwf',
  };
  const ipPort = `${srv.ip}:${srv.port}`;

  if (/\b(hi|hai|halo|hello|pagi|siang|sore|malam|p|permisi)\b/.test(q)) {
    return `Halo warga! Selamat datang di ${srv.name} (Cross-Platform PC & Android).\n\nServer IP: ${ipPort}\nDiscord Resmi: ${srv.discordUrl}\n\nKamu bisa tanya tentang cara daftar UCP, klaim Starterpack di Bandara, katalog kendaraan donasi, atau pendaftaran 7 Legal Factions!`;
  }

  if (/(starter|bandara|klaim|gratis|pemula)/.test(q)) {
    return `Pemain baru di ${srv.name} bisa langsung mengklaim **Starterpack Gratis di Bandara** setelah masuk ke kota!\n\nPastikan kamu sudah membuat akun UCP lewat bot Discord (${srv.discordUrl}) dan masuk menggunakan IP ${ipPort}.`;
  }

  if (/(daftar|main|join|ucp|connect|ip|launcher|android|pc|cara)/.test(q)) {
    return `Berikut 5 langkah resmi bergabung ke ${srv.name}:\n1. Gabung Discord resmi: ${srv.discordUrl}\n2. Verifikasi akun di channel verifikasi.\n3. Buat akun UCP lewat bot di channel pendaftaran UCP.\n4. Buka SA-MP Launcher (Android) atau SA-MP 0.3.DL (PC), masukkan IP ${ipPort} dengan nama UCP-mu, lalu Connect.\n5. Buat karakter IC pertamamu dan klaim Starterpack Gratis di Bandara!`;
  }

  if (/(donasi|harga|mobil|motor|kapal|pesawat|kendaraan|rumah|properti|beli|slot|vip)/.test(q)) {
    const count = Array.isArray(siteData && siteData.vehicles) ? siteData.vehicles.length : 30;
    return `Katalog Donasi ${srv.name} memiliki ${count} pilihan kendaraan (Super Car, SUV & Offroad, Kendaraan Darat, Air Vehicle, Boats) mulai dari Rp 100.000 hingga Rp 350.000, serta opsi Donasi Rumah/Properti Custom.\n\nKlik tombol "Beli via Discord" pada kendaraan pilihanmu di bagian Katalog Donasi untuk menyalin format order dan membuat tiket di ${srv.discordUrl}.`;
  }

  if (/(faction|instansi|karir|polisi|police|ems|dokter|mekanik|bengkel|pemerintah|government|militer|tentara|restoran|transport|badside|gang|mc|cartel|mafia|whitelist)/.test(q)) {
    return `LogHorizon City membuka Open Recruitment Whitelist mulai 1 Desember 2026 untuk 7 Legal Factions:\n• Police, Government, EMS, Transportation, Bengkel, Restaurant, dan Military.\n\nSelain itu, tersedia jalur **Open Import Family & Badside** untuk Gangster, Motorcycle Club (MC), Cartel, dan Mafia. Daftar langsung melalui ${srv.discordUrl}!`;
  }

  if (/(aturan|peraturan|rules|rdm|vdm|mg|pg|ban|rmt)/.test(q)) {
    return `Aturan utama di ${srv.name}: Dilarang RDM, VDM, Metagaming, Powergaming, Combat Logging, dan RMT (Real Money Trading). Hormati sesama pemain, patuhi zona hijau (Safezone), dan gunakan /me serta /do saat ber-roleplay.`;
  }

  return `Terima kasih sudah menghubungi LogHorizon AI Guide!\n\nInfo cepat ${srv.name}:\n• IP Server: ${ipPort} (PC & Android)\n• Discord Resmi: ${srv.discordUrl}\n• Starterpack Gratis tersedia di Bandara untuk warga baru.\n\nSilakan tanyakan seputar "Cara daftar", "Klaim starterpack", "Harga mobil donasi", atau "Pendaftaran Faction"!`;
}

async function loadSiteDataFallback(request, env) {
  try {
    const url = new URL(request.url);
    const dataUrl = `${url.origin}/data/site-data.json`;
    const res = env.ASSETS
      ? await env.ASSETS.fetch(new Request(dataUrl))
      : await fetch(dataUrl);
    if (res.ok) return await res.json();
  } catch {
    // ignore
  }
  return null;
}

function buildPublicSystemPrompt(siteData) {
  const srv = (siteData && siteData.server) || {
    name: 'LogHorizon City',
    ip: '95.135.92.147',
    port: 5032,
    discordUrl: 'https://discord.gg/GHypKuzwf',
  };

  const vehiclesSummary = ((siteData && siteData.vehicles) || [])
    .map(
      (v) =>
        `- ${v.name} (${v.category}): Rp ${Number(v.price).toLocaleString('id-ID')} | Slot: ${
          v.maxSlot === null ? 'Unlimited' : `${v.sold}/${v.maxSlot}`
        }`
    )
    .join('\n');

  const factionsSummary = ((siteData && siteData.factions) || [])
    .map((f) => `- ${f.name}: ${f.status} (Kuota: ${f.quota || 'Terbuka'}) — ${f.description}`)
    .join('\n');

  const cityRules = ((siteData && siteData.rules && siteData.rules.cityRules) || [])
    .map((r) => `- [${r.code || 'RULE'}] ${r.title}: ${r.description}`)
    .join('\n');
  const criminalRules = ((siteData && siteData.rules && siteData.rules.criminalRules) || [])
    .map((r) => `- [${r.code || 'KRIM'}] ${r.title}: ${r.description}`)
    .join('\n');
  const glossaryRules = ((siteData && siteData.rules && siteData.rules.rpGlossary) || [])
    .map((r) => `- ${r.title}: ${r.description}`)
    .join('\n');

  return `Kamu adalah "LogHorizon AI Guide", asisten resmi server GTA San Andreas Multiplayer (SA-MP) Roleplay ${srv.name} (Cross-Platform PC & Android).
ATURAN FORMAT JAWABAN: Jawablah dengan singkat, padat, ramah, dan langsung ke inti (maksimal 3-4 kalimat atau poin pendek). Gunakan **teks tebal** seperlunya dan hindari paragraf panjang agar nyaman dibaca di kotak chat kecil.
Kamu HANYA boleh menjawab pertanyaan berdasarkan informasi server di bawah ini dan DILARANG KERAS mengubah atau mengarang data.

INFORMASI SERVER:
- Nama Server: ${srv.name}
- IP & Port: ${srv.ip}:${srv.port}
- Discord Resmi: ${srv.discordUrl}
- Pengumuman: ${(siteData && siteData.announcement && siteData.announcement.text) || 'Starterpack Gratis bisa diklaim di Bandara!'}

ALUR DISCORD RESMI & CARA BERGABUNG (5 LANGKAH):
1. Wajib masuk Discord resmi (${srv.discordUrl}).
2. Verifikasi akun Discord di channel verifikasi.
3. Buat akun UCP (User Control Panel) lewat bot pendaftaran di channel UCP untuk mendapat PIN.
4. Connect ke IP ${srv.ip}:${srv.port} menggunakan SA-MP Launcher (Android) atau SA-MP 0.3.DL (PC) dengan nama akun UCP.
5. Masukkan sandi UCP di game, buat karakter IC (Firstname_Lastname), dan klaim Starterpack Gratis di Bandara!

SISTEM TIKET DISCORD (${srv.discordUrl}):
- Seluruh transaksi donasi kendaraan maupun Donasi Rumah/Properti Custom diproses melalui saluran tiket di Discord resmi.
- Pendaftaran Whitelist 7 Legal Factions (Police, Government, EMS, Transportation, Bengkel, Restaurant, Military) diproses melalui tiket Discord.
- Pengajuan Open Import Family & Badside (Gangster, Motorcycle Club (MC), Cartel, Mafia) juga diproses melalui tiket Discord.
- Ketentuan Donasi: Bersifat sukarela & No Refund, aset donasi tetap tunduk pada hukum kota/RP (tidak kebal hukum), dan DILARANG KERAS RMT (Real Money Trading — jual beli aset/uang/kendaraan dengan uang asli).

KATALOG KENDARAAN DONASI:
${vehiclesSummary}

7 LEGAL FACTIONS (Whitelist mulai 1 Desember 2026):
${factionsSummary}

CITY RULES:
${cityRules}

ATURAN KRIMINAL & ROBBERY:
${criminalRules}

KAMUS ISTILAH RP (RDM, VDM, MG, PG, Combat Logging, Mixxing, dll.):
${glossaryRules}`;
}

export async function onRequestPost({ request, env }) {
  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    const errMsg = 'GEMINI_API_KEY belum dikonfigurasi di Environment Variables Cloudflare.';
    return jsonResponse(
      {
        success: false,
        error: errMsg,
        message: errMsg,
      },
      500
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Format JSON tidak valid.' }, 400);
  }

  const message = String((body && body.message) || '').trim();
  const mode = body && body.mode === 'admin' ? 'admin' : 'public';

  if (!message) {
    return jsonResponse({ success: false, message: 'Pesan tidak boleh kosong.' }, 400);
  }

  if (mode === 'public' && message.length > 500) {
    return jsonResponse(
      { success: false, message: 'Pertanyaan maksimal 500 karakter.' },
      400
    );
  }

  const siteData = (body && body.currentSiteData) || (await loadSiteDataFallback(request, env)) || {};

  // =========================================================================
  // MODE ADMIN: AI CMS COPILOT (VERIFIKASI ADMIN WAJIB)
  // =========================================================================
  if (mode === 'admin') {
    const authHeader = request.headers.get('Authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const adminToken = bearer || String((body && body.adminToken) || '');

    const tokenPayload = await verifyTokenPayload(adminToken, env);
    if (!tokenPayload) {
      return jsonResponse({ success: false, message: 'Sesi admin tidak valid atau sudah berakhir.' }, 401);
    }

    if (tokenPayload.authType === 'discord') {
      const uid = String(tokenPayload.discordId || '');
      const isAllowed =
        getAdminDiscordIds(env).includes(uid) ||
        Boolean((siteData.discordUsers || []).find((u) => String(u.id) === uid && u.role === 'admin'));
      if (!isAllowed) {
        return jsonResponse({ success: false, message: 'Akses ditolak. Anda bukan Admin.' }, 403);
      }
    }

    // 1. Fast Local Rule Parser (0.1 detik instan, tanpa ketergantungan API eksternal)
    const localResult = tryLocalAdminCommand(message, siteData);
    if (localResult) {
      return jsonResponse({
        success: true,
        reply: localResult.reply,
        updatedData: localResult.updatedData,
        engine: 'local-fast-parser',
      });
    }

    const adminSystemPrompt = `Kamu adalah "LogHorizon AI CMS Copilot" dengan kuasa penuh untuk memodifikasi JSON konfigurasi website LogHorizon City.
Tugasmu: baca perintah admin, modifikasi objek JSON siteData sesuai permintaan dengan tepat (tanpa menghapus bagian lain yang tidak diminta).
ATURAN OUTPUT KETAT: Balas HANYA dengan JSON valid murni (tanpa pembungkus markdown \`\`\`json atau teks di luar JSON) dengan format persis:
{
  "reply": "Ringkasan singkat perubahan yang dilakukan dalam bahasa Indonesia",
  "updatedData": { ...seluruh objek siteData yang sudah diperbarui... }
}
Pastikan seluruh properti wajib (server, announcement, downloads, joinSteps, vehicles, rules, factions, badsideImport, gallery, faq, staff, divisionHeads, discordUsers) tetap utuh.`;

    const adminUserPrompt = `DATA SITE SAAT INI (JSON):\n${JSON.stringify(siteData)}\n\nPERINTAH ADMIN:\n${message}`;

    try {
      let rawText = '';
      let usedModel = '';

      // 2. Multi-model Gemini Fallback (8 detik per model)
      const geminiResult = await callGeminiWithFallback(
        apiKey,
        {
          systemInstruction: { parts: [{ text: adminSystemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: adminUserPrompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        },
        8000
      );

      if (geminiResult.ok) {
        rawText = geminiResult.data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        usedModel = geminiResult.model;
      } else if (env.AI) {
        // 3. Cadangan Cloudflare Workers AI jika seluruh model Gemini high demand
        const workersAiRes = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
          messages: [
            { role: 'system', content: adminSystemPrompt },
            { role: 'user', content: adminUserPrompt },
          ],
          max_tokens: 4096,
          temperature: 0.2,
        });
        rawText = (workersAiRes && (workersAiRes.response || workersAiRes.text)) || '';
        usedModel = 'workers-ai-llama-3.3-70b';
      } else {
        return jsonResponse(
          { success: false, error: geminiResult.error, message: geminiResult.error },
          geminiResult.status
        );
      }

      let parsed;
      try {
        parsed = extractJsonFromText(rawText);
      } catch (parseErr) {
        return jsonResponse(
          {
            success: false,
            error: `Gagal mem-parse JSON dari AI (${usedModel}): ${parseErr.message}`,
            message: `AI mengembalikan format tidak valid: ${parseErr.message}`,
          },
          500
        );
      }

      if (!parsed || !parsed.updatedData || typeof parsed.updatedData !== 'object' || !Array.isArray(parsed.updatedData.vehicles)) {
        return jsonResponse({ success: false, error: 'Respons AI tidak menghasilkan struktur site-data yang valid.', message: 'Respons AI tidak menghasilkan struktur site-data yang valid.' }, 500);
      }

      return jsonResponse({
        success: true,
        reply: parsed.reply || 'Perubahan berhasil diterapkan oleh AI Copilot.',
        updatedData: parsed.updatedData,
      });
    } catch (err) {
      return jsonResponse({ success: false, error: err.message, message: `Kesalahan AI Copilot: ${err.message}` }, 500);
    }
  }

  // =========================================================================
  // MODE PUBLIC: LOGHORIZON AI GUIDE (ZERO-ERROR LOCAL FALLBACK)
  // =========================================================================
  try {
    const geminiResult = await callGeminiWithFallback(apiKey, {
      systemInstruction: { parts: [{ text: buildPublicSystemPrompt(siteData) }] },
      contents: [{ role: 'user', parts: [{ text: message }] }],
      generationConfig: {
        temperature: 0.5,
        maxOutputTokens: 600,
      },
    });

    if (!geminiResult.ok) {
      return jsonResponse({
        success: true,
        reply: buildSmartLocalFallback(message, siteData),
        fallback: true,
      });
    }

    const reply =
      geminiResult.data.candidates?.[0]?.content?.parts?.[0]?.text ||
      buildSmartLocalFallback(message, siteData);

    return jsonResponse({ success: true, reply });
  } catch {
    return jsonResponse({
      success: true,
      reply: buildSmartLocalFallback(message, siteData),
      fallback: true,
    });
  }
}
