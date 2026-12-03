/**
 * LogHorizon City — Multi-AI Provider Cascade & Auto-Fallback Router
 * Urutan Cascade:
 * 1. Google Gemini (gemini-2.5-flash -> gemini-2.0-flash)
 * 2. Groq API (llama-3.3-70b-versatile)
 * 3. Mistral AI (mistral-small-latest)
 * 4. OpenRouter Free (meta-llama/llama-3.3-70b-instruct:free -> google/gemma-2-9b-it:free)
 * 5. Cloudflare Workers AI (@cf/meta/llama-3.1-8b-instruct)
 * 6. Smart Local Rule-Based Engine (ditangani caller bila semua provider gagal)
 */

const DEFAULT_TIMEOUT_MS = 8000;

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
        max_tokens: requireJson ? 4096 : 700,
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
    { role: 'system', content: systemPrompt },
    ...historyMessages
      .filter((m) => m && m.content && (m.role === 'user' || m.role === 'assistant'))
      .map((m) => ({ role: m.role, content: String(m.content).slice(0, 1200) })),
    { role: 'user', content: userPrompt },
  ];

  // 1. Google Gemini (gemini-2.5-flash -> gemini-2.0-flash)
  if (env.GEMINI_API_KEY) {
    const geminiModels = ['gemini-2.5-flash', 'gemini-2.0-flash'];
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
                maxOutputTokens: requireJson ? 4096 : 700,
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
          return {
            ok: true,
            text: text.trim(),
            providerUsed: 'Gemini',
            modelUsed: model,
            providerBadge: attempts === 1 ? 'Powered by Gemini' : `Fallback: Gemini (${model})`,
            errors,
          };
        }
        errors.push(`Gemini/${model} (${res.status}): ${data?.error?.message || 'Empty'}`);
      } catch (err) {
        errors.push(`Gemini/${model}: ${err.name === 'AbortError' ? 'Timeout' : err.message}`);
      }
    }
  }

  // 2. Groq API (llama-3.3-70b-versatile)
  if (env.GROQ_API_KEY) {
    attempts += 1;
    const model = 'llama-3.3-70b-versatile';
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
      return {
        ok: true,
        text,
        providerUsed: 'Groq',
        modelUsed: model,
        providerBadge: attempts === 1 ? 'Powered by Groq Llama-3.3' : 'Fallback: Groq Llama-3.3',
        errors,
      };
    } catch (err) {
      errors.push(err.message || 'Groq error');
    }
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
      return {
        ok: true,
        text,
        providerUsed: 'Mistral',
        modelUsed: model,
        providerBadge: attempts === 1 ? 'Powered by Mistral AI' : 'Fallback: Mistral Small',
        errors,
      };
    } catch (err) {
      errors.push(err.message || 'Mistral error');
    }
  }

  // 4. OpenRouter Free Models
  if (env.OPENROUTER_API_KEY) {
    const orModels = ['meta-llama/llama-3.3-70b-instruct:free', 'google/gemma-2-9b-it:free'];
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
        return {
          ok: true,
          text,
          providerUsed: 'OpenRouter',
          modelUsed: model,
          providerBadge: attempts === 1 ? `Powered by OpenRouter` : `Fallback: OpenRouter`,
          errors,
        };
      } catch (err) {
        errors.push(err.message || `OpenRouter/${model} error`);
      }
    }
  }

  // 5. Cloudflare Workers AI (Opsional)
  if (env.AI && typeof env.AI.run === 'function') {
    attempts += 1;
    const model = '@cf/meta/llama-3.1-8b-instruct';
    try {
      const res = await withTimeout(
        env.AI.run(model, {
          messages: chatMessages,
          max_tokens: requireJson ? 4096 : 700,
          temperature: requireJson ? 0.2 : 0.5,
        }),
        timeoutMs,
        'workers-ai'
      );
      const text = (res && (res.response || res.result?.response)) || '';
      if (typeof text === 'string' && text.trim()) {
        return {
          ok: true,
          text: text.trim(),
          providerUsed: 'WorkersAI',
          modelUsed: model,
          providerBadge: attempts === 1 ? 'Powered by Workers AI' : 'Fallback: Workers AI',
          errors,
        };
      }
      errors.push('WorkersAI: empty response');
    } catch (err) {
      errors.push(`WorkersAI: ${err.message}`);
    }
  }

  return {
    ok: false,
    providerUsed: 'LocalRuleEngine',
    modelUsed: 'rule-based-v1',
    providerBadge: 'Fallback: Smart Local Engine',
    errors,
  };
}
