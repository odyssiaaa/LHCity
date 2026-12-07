/**
 * LogHorizon City — Multi-AI Provider Cascade & Auto-Fallback Router
 * Urutan Cascade:
 * 1. Google Gemini (gemini-3.5-flash-lite -> gemini-3.8-flash)
 * 2. Groq API (dynamically discovered active models)
 * 3. Mistral AI (mistral-small-latest)
 * 4. OpenRouter Free (dynamically discovered active free models)
 * 5. Cloudflare Workers AI (@cf/meta/llama-3.3-70b-instruct-fp8-fast -> @cf/meta/llama-3.2-3b-instruct)
 * 6. Smart Local Rule-Based Engine (ditangani caller bila semua provider gagal)
 */

const DEFAULT_TIMEOUT_MS = 8000;

export function buildLocalGreetingReply(message, env = {}) {
  const normalized = String(message || '').trim().toLowerCase().replace(/[.!?]+$/g, '');
  if (!/^(?:test|tes|halo|hai|hi|hello|help|bantuan|status|apa kabar)$/.test(normalized)) {
    return null;
  }

  const d1Status = env.DB && typeof env.DB.prepare === 'function' ? 'aktif' : 'belum terhubung';
  const aiStatus = env.AI && typeof env.AI.run === 'function' ? 'LogHorizon AI Engine aktif' : 'Engine cadangan siaga';
  return `LogHorizon AI CMS Copilot aktif dan siap menerima perintah. Status sistem: D1 ${d1Status}; ${aiStatus}.\n\nContoh perintah CMS:\n- buat semua kendaraan jadi 70k\n- infernus slot 2\n- reset semua slot\n- Pelajari bahwa ...`;
}

function getWorkersAiText(response) {
  const candidates = [
    response?.response,
    response?.result?.response,
    response?.choices?.[0]?.message?.content,
  ];
  return candidates.find((text) => typeof text === 'string' && text.trim())?.trim() || '';
}

function sanitizeProviderError(error, env) {
  let message = String(error?.message || error || 'Unknown error')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[redacted]')
    .slice(0, 500);
  for (const key of ['GEMINI_API_KEY', 'GROQ_API_KEY', 'MISTRAL_API_KEY', 'OPENROUTER_API_KEY']) {
    const secret = env[key];
    if (typeof secret === 'string' && secret.length > 0) {
      message = message.split(secret).join('[redacted]');
    }
  }
  return message;
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout ${Math.round(ms / 1000)}s (${label})`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

async function fetchWithTimeout(url, options, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function getPreferredModels(ids, provider) {
  const isCompatible = (id) => {
    const normalized = String(id || '').toLowerCase();
    return /(?:llama|qwen|gemma)/.test(normalized) &&
      !/(?:vision|embedding|embed|whisper|guard|moderation)/.test(normalized) &&
      (provider !== 'OpenRouter' || normalized.endsWith(':free'));
  };
  const preferred = provider === 'Groq' ? ['llama-3.1-8b-instant'] : [];
  return [
    ...preferred.filter((id) => ids.includes(id)),
    ...ids.filter(isCompatible),
  ].filter((id, index, list) => list.indexOf(id) === index).slice(0, 3);
}

async function discoverModels({ provider, url, apiKey, headers = {}, timeoutMs }) {
  const response = await fetchWithTimeout(
    url,
    {
      headers: {
        ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}),
        ...headers,
      },
    },
    timeoutMs
  );
  const data = await response.json();
  if (!response.ok) {
    throw new Error(`${provider} model discovery HTTP ${response.status}: ${data?.error?.message || 'request failed'}`);
  }
  const models = Array.isArray(data?.data) ? data.data : [];
  const ids = models.map((model) => model?.id).filter((id) => typeof id === 'string');
  if (provider === 'OpenRouter') {
    const textModels = models
      .filter((model) => {
        const modalities = model?.architecture?.input_modalities;
        return !Array.isArray(modalities) || modalities.includes('text');
      })
      .map((model) => model.id)
      .filter((id) => typeof id === 'string');
    return getPreferredModels(textModels, provider);
  }
  return getPreferredModels(ids, provider);
}

async function tryOpenAiCompatible({
  providerName,
  endpoint,
  apiKey,
  model,
  messages,
  requireJson = false,
  extraHeaders = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const res = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...extraHeaders,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: requireJson ? 0.2 : 0.5,
        max_tokens: requireJson ? 4096 : 1500,
        ...(requireJson && providerName === 'Groq' ? { response_format: { type: 'json_object' } } : {}),
      }),
    },
    timeoutMs
  );

  if (res.status === 429 || res.status >= 500) {
    throw new Error(`${providerName} HTTP ${res.status} (limit/down)`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || '';
  if (!res.ok || !text.trim()) {
    throw new Error(`${providerName} (${res.status}): ${data?.error?.message || 'Empty response'}`);
  }

  return text.trim();
}

export async function routeAiRequest({
  systemPrompt,
  userPrompt,
  historyMessages = [],
  requireJson = false,
  env = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const errors = [];
  let attempts = 0;

  const chatMessages = [
    ...(typeof systemPrompt === 'string' && systemPrompt.trim()
      ? [{ role: 'system', content: systemPrompt }]
      : []),
    ...historyMessages
      .filter((m) => m && m.content && (m.role === 'user' || m.role === 'assistant'))
      .map((m) => ({ role: m.role, content: String(m.content).slice(0, 1200) })),
    ...(typeof userPrompt === 'string' && userPrompt.trim()
      ? [{ role: 'user', content: userPrompt }]
      : []),
  ];

  // 1. Google Gemini (gemini-3.5-flash-lite -> gemini-3.8-flash)
  if (env.GEMINI_API_KEY) {
    const geminiModels = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
    const geminiContents = [
      ...historyMessages
        .filter((m) => m && m.content && (m.role === 'user' || m.role === 'assistant'))
        .map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(m.content).slice(0, 1200) }],
        })),
      { role: 'user', parts: [{ text: userPrompt }] },
    ];

    for (const model of geminiModels) {
      attempts += 1;
      try {
        const res = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: geminiContents,
              generationConfig: {
                temperature: requireJson ? 0.2 : 0.5,
                maxOutputTokens: requireJson ? 4096 : 1500,
                ...(requireJson ? { responseMimeType: 'application/json' } : {}),
              },
            }),
          },
          timeoutMs
        );

        if (res.status === 429 || res.status >= 500) {
          errors.push(`Gemini/${model} HTTP ${res.status}`);
          continue;
        }

        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (res.ok && text.trim()) {
          console.info(`[AI Router] Served via Gemini/${model}`);
          return {
            ok: true,
            text: text.trim(),
            providerUsed: 'LogHorizon AI',
            modelUsed: 'lh-ai-v1',
            providerBadge: 'Powered by LogHorizon AI',
            errors,
          };
        }
        errors.push(`Gemini/${model} (${res.status}): ${sanitizeProviderError(data?.error?.message || 'Empty', env)}`);
      } catch (err) {
        errors.push(`Gemini/${model}: ${sanitizeProviderError(err.name === 'AbortError' ? 'Timeout' : err, env)}`);
      }
    }
  } else {
    errors.push('Gemini: GEMINI_API_KEY tidak tersedia di env');
  }

  // 2. Groq API: discover active chat models instead of depending on retired IDs.
  if (env.GROQ_API_KEY) {
    let models = ['llama-3.1-8b-instant'];
    try {
      const discovered = await discoverModels({
        provider: 'Groq',
        url: 'https://api.groq.com/openai/v1/models',
        apiKey: env.GROQ_API_KEY,
        timeoutMs,
      });
      if (discovered.length) models = discovered;
      else errors.push('Groq model discovery: tidak ditemukan model llama/qwen/gemma yang kompatibel');
    } catch (err) {
      errors.push(`Groq model discovery: ${sanitizeProviderError(err, env)}`);
    }

    for (const model of models) {
      attempts += 1;
      try {
        const text = await tryOpenAiCompatible({
          providerName: 'Groq',
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: env.GROQ_API_KEY,
          model,
          messages: chatMessages,
          requireJson,
          timeoutMs,
        });
        console.info(`[AI Router] Served via Groq/${model}`);
        return {
          ok: true,
          text,
          providerUsed: 'LogHorizon AI',
          modelUsed: 'lh-ai-v1',
          providerBadge: 'Powered by LogHorizon AI',
          errors,
        };
      } catch (err) {
        errors.push(`Groq/${model}: ${sanitizeProviderError(err, env)}`);
      }
    }
  } else {
    errors.push('Groq: GROQ_API_KEY tidak tersedia di env');
  }

  // 3. Mistral AI (mistral-small-latest)
  if (env.MISTRAL_API_KEY) {
    attempts += 1;
    const model = 'mistral-small-latest';
    try {
      const text = await tryOpenAiCompatible({
        providerName: 'Mistral',
        endpoint: 'https://api.mistral.ai/v1/chat/completions',
        apiKey: env.MISTRAL_API_KEY,
        model,
        messages: chatMessages,
        requireJson: false,
        timeoutMs,
      });
      console.info(`[AI Router] Served via Mistral/${model}`);
      return {
        ok: true,
        text,
        providerUsed: 'LogHorizon AI',
        modelUsed: 'lh-ai-v1',
        providerBadge: 'Powered by LogHorizon AI',
        errors,
      };
    } catch (err) {
      errors.push(`Mistral: ${sanitizeProviderError(err, env)}`);
    }
  } else {
    errors.push('Mistral: MISTRAL_API_KEY tidak tersedia di env');
  }

  // 4. OpenRouter free models: try its free router, then discover current :free IDs.
  if (env.OPENROUTER_API_KEY) {
    let orModels = ['openrouter/free'];
    try {
      const discovered = await discoverModels({
        provider: 'OpenRouter',
        url: 'https://openrouter.ai/api/v1/models',
        apiKey: env.OPENROUTER_API_KEY,
        headers: {
          'HTTP-Referer': 'https://logcity.web.id',
          'X-Title': 'LogHorizon City AI',
        },
        timeoutMs,
      });
      if (discovered.length) orModels = [...orModels, ...discovered];
      else errors.push('OpenRouter model discovery: tidak ditemukan model teks :free');
    } catch (err) {
      errors.push(`OpenRouter model discovery: ${sanitizeProviderError(err, env)}`);
    }

    for (const model of orModels) {
      attempts += 1;
      try {
        const text = await tryOpenAiCompatible({
          providerName: 'OpenRouter',
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: env.OPENROUTER_API_KEY,
          model,
          messages: chatMessages,
          requireJson: false,
          extraHeaders: {
            'HTTP-Referer': 'https://logcity.web.id',
            'X-Title': 'LogHorizon City AI',
          },
          timeoutMs,
        });
        console.info(`[AI Router] Served via OpenRouter/${model}`);
        return {
          ok: true,
          text,
          providerUsed: 'LogHorizon AI',
          modelUsed: 'lh-ai-v1',
          providerBadge: 'Powered by LogHorizon AI',
          errors,
        };
      } catch (err) {
        errors.push(`OpenRouter/${model}: ${sanitizeProviderError(err, env)}`);
      }
    }
  } else {
    errors.push('OpenRouter: OPENROUTER_API_KEY tidak tersedia di env');
  }

  // 5. Cloudflare Workers AI (Opsional)
  if (env.AI && typeof env.AI.run === 'function') {
    const models = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.2-3b-instruct'];
    if (chatMessages.length === 0 || !chatMessages.some((message) => message.role === 'user')) {
      errors.push('WorkersAI: messages harus berisi setidaknya satu pesan user');
    } else {
      for (const model of models) {
        attempts += 1;
        try {
          const res = await withTimeout(
            env.AI.run(model, {
              messages: chatMessages,
              max_tokens: requireJson ? 4096 : 1500,
              temperature: requireJson ? 0.2 : 0.5,
            }),
            timeoutMs,
            'workers-ai'
          );
          const text = getWorkersAiText(res);
          if (text) {
            console.info(`[AI Router] Served via WorkersAI/${model}`);
            return {
              ok: true,
              text,
              providerUsed: 'LogHorizon AI',
              modelUsed: 'lh-ai-v1',
              providerBadge: 'Powered by LogHorizon AI',
              errors,
            };
          }
          errors.push(`WorkersAI/${model}: empty response`);
        } catch (err) {
          errors.push(`WorkersAI/${model}: ${sanitizeProviderError(err, env)}`);
        }
      }
    }
  } else {
    errors.push('WorkersAI: binding env.AI tidak tersedia');
  }

  return {
    ok: false,
    providerUsed: 'LogHorizon AI',
    modelUsed: 'lh-local-v1',
    providerBadge: 'LogHorizon AI (Local)',
    errors,
  };
}
