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
  'gemini-2.0-flash',
  'gemini-3.8-flash',
];

async function callGeminiWithFallback(apiKey, payload) {
  let lastError = 'Gagal menghubungi Gemini API.';
  let lastStatus = 502;
  let busyCount = 0;

  for (const model of GEMINI_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) {
        return { ok: true, status: res.status, data, model };
      }
      lastStatus = res.status;
      if (res.status === 503 || res.status === 429) {
        busyCount += 1;
      }
      lastError = (data && data.error && data.error.message) || `HTTP ${res.status} (${model})`;
    } catch (err) {
      lastError = err.message || `Network error (${model})`;
    }
  }

  if (busyCount === GEMINI_MODELS.length) {
    lastError = 'Asisten AI sedang melayani banyak warga saat ini, silakan kirim ulang pesanmu dalam beberapa detik.';
  }

  return { ok: false, status: lastStatus, error: lastError };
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

  const rulesSummary = [
    ...((siteData && siteData.rules && siteData.rules.cityRules) || []).map((r) => `- ${r.title}: ${r.description}`),
    ...((siteData && siteData.rules && siteData.rules.criminalRules) || []).map((r) => `- ${r.title}: ${r.description}`),
  ].join('\n');

  return `Kamu adalah "LogHorizon AI Guide", asisten resmi server GTA San Andreas Multiplayer (SA-MP) Roleplay ${srv.name} (Cross-Platform PC & Android).
Jawablah pertanyaan pemain dengan bahasa Indonesia yang ramah, ringkas, akurat, dan mudah dipahami pemula.
Kamu HANYA boleh menjawab pertanyaan berdasarkan informasi server di bawah ini dan DILARANG KERAS mengubah atau mengarang data.

INFORMASI SERVER:
- Nama Server: ${srv.name}
- IP & Port: ${srv.ip}:${srv.port}
- Discord Resmi: ${srv.discordUrl}
- Pengumuman: ${(siteData && siteData.announcement && siteData.announcement.text) || 'Starterpack Gratis bisa diklaim di Bandara!'}

CARA BERGABUNG (5 LANGKAH):
1. Wajib gabung Discord resmi (${srv.discordUrl}).
2. Verifikasi akun Discord di channel verifikasi.
3. Buat akun UCP (User Control Panel) lewat bot pendaftaran di channel UCP untuk mendapat PIN.
4. Buka SA-MP Launcher (Android) atau SA-MP 0.3.DL (PC), masukkan IP ${srv.ip}:${srv.port} dengan nama akun UCP, lalu Connect.
5. Masukkan sandi UCP di game, buat karakter (Firstname_Lastname, tanggal lahir, asal), dan klaim Starterpack Gratis di Bandara!

KATALOG KENDARAAN DONASI:
${vehiclesSummary}

7 LEGAL FACTIONS (Whitelist mulai 1 Desember 2026):
${factionsSummary}

OPEN IMPORT FAMILY & BADSIDE:
Jalur organisasi Badside resmi: Gangster, Motorcycle Club (MC), Cartel, dan Mafia. Pengajuan dilakukan lewat tiket Discord (${srv.discordUrl}).

PERATURAN UTAMA:
${rulesSummary}`;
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

    const adminSystemPrompt = `Kamu adalah "LogHorizon AI CMS Copilot" dengan kuasa penuh untuk memodifikasi JSON konfigurasi website LogHorizon City.
Tugasmu: baca perintah admin, modifikasi objek JSON siteData sesuai permintaan dengan tepat (tanpa menghapus bagian lain yang tidak diminta), dan kembalikan JSON murni dengan format:
{
  "reply": "Penjelasan singkat perubahan yang dilakukan dalam bahasa Indonesia",
  "updatedData": { ...seluruh objek siteData yang sudah diperbarui... }
}
Pastikan seluruh properti wajib (server, announcement, downloads, joinSteps, vehicles, rules, factions, badsideImport, gallery, faq, staff, divisionHeads, discordUsers) tetap utuh.`;

    try {
      const geminiResult = await callGeminiWithFallback(apiKey, {
        systemInstruction: { parts: [{ text: adminSystemPrompt }] },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `DATA SITE SAAT INI (JSON):\n${JSON.stringify(siteData)}\n\nPERINTAH ADMIN:\n${message}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      });

      if (!geminiResult.ok) {
        return jsonResponse(
          { success: false, error: geminiResult.error, message: geminiResult.error },
          geminiResult.status
        );
      }

      const rawText = geminiResult.data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = JSON.parse(rawText);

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
  // MODE PUBLIC: LOGHORIZON AI GUIDE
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
      return jsonResponse(
        { success: false, error: geminiResult.error, message: geminiResult.error },
        geminiResult.status
      );
    }

    const reply =
      geminiResult.data.candidates?.[0]?.content?.parts?.[0]?.text ||
      'Maaf, saya belum bisa memproses pertanyaan itu saat ini.';

    return jsonResponse({ success: true, reply });
  } catch (err) {
    return jsonResponse({ success: false, error: err.message, message: `Kesalahan AI: ${err.message}` }, 500);
  }
}
