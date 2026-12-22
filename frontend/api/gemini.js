/**
 * Vercel Serverless Function: Zero-dependency Google Gemini REST Proxy
 *
 * Reads GOOGLE_API_KEY (or GEMINI_API_KEY) strictly on the server and proxies:
 *  - Standard JSON text/multimodal generation (`stream: false`)
 *  - Server-Sent Events token streaming (`stream: true`)
 *  - Multimodal base64 inputs (scanned lecture PDFs & Past Paper images/PDFs)
 */

export const config = {
  maxDuration: 60,
  api: {
    bodyParser: {
      sizeLimit: '10mb',
    },
  },
};

const GEMINI_API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.5-flash').trim();
const FAST_MODEL = (process.env.GEMINI_FAST_MODEL || 'gemini-3.5-flash-lite').trim();
const VALID_MODEL_RE = /^gemini-[a-z0-9._-]+$/i;

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
}

function scrubSecrets(message, apiKey) {
  let cleaned = typeof message === 'string' ? message : String(message || '');
  if (apiKey) {
    cleaned = cleaned.split(apiKey).join('[REDACTED]');
  }
  return cleaned.replace(/key=[^&\s"']+/gi, 'key=[REDACTED]');
}

function friendlyUpstreamError(status, rawMessage, apiKey) {
  const safe = scrubSecrets(rawMessage, apiKey).trim();
  const lower = safe.toLowerCase();

  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota exceeded') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return 'Gemini API daily quota reached (429). Please wait for the quota to reset or update GOOGLE_API_KEY in Vercel Environment Variables.';
  }
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied')
  ) {
    return 'Gemini API authentication failed. Please verify GOOGLE_API_KEY in Vercel Environment Variables.';
  }
  if (status === 503 || (lower.includes('503') && lower.includes('overloaded'))) {
    return 'Gemini is temporarily busy (503). Please try again in a few moments.';
  }
  return safe || `Gemini request failed (HTTP ${status || 500}).`;
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return req.body.trim() ? JSON.parse(req.body) : {};
  }
  if (Buffer.isBuffer(req.body)) {
    const str = req.body.toString('utf-8').trim();
    return str ? JSON.parse(str) : {};
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  return raw ? JSON.parse(raw) : {};
}

function resolveModel(body) {
  if (typeof body?.model === 'string' && VALID_MODEL_RE.test(body.model.trim())) {
    return body.model.trim();
  }
  if (body?.tier === 'fast') {
    return FAST_MODEL;
  }
  return DEFAULT_MODEL;
}

function normalizeParts(parts) {
  if (!Array.isArray(parts)) return [];
  const normalized = [];
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    if (typeof part.text === 'string') {
      normalized.push({ text: part.text });
    } else if (part.inlineData && typeof part.inlineData === 'object') {
      const mimeType = String(part.inlineData.mimeType || '').trim();
      const data = String(part.inlineData.data || '').trim();
      if (mimeType && data) {
        normalized.push({ inlineData: { mimeType, data } });
      }
    } else if (part.inline_data && typeof part.inline_data === 'object') {
      const mimeType = String(part.inline_data.mime_type || '').trim();
      const data = String(part.inline_data.data || '').trim();
      if (mimeType && data) {
        normalized.push({ inlineData: { mimeType, data } });
      }
    }
  }
  return normalized;
}

function buildGeminiPayload(body) {
  let contents = null;

  if (Array.isArray(body?.contents) && body.contents.length > 0) {
    contents = body.contents.map((turn) => ({
      role: turn?.role === 'model' ? 'model' : 'user',
      parts: normalizeParts(turn?.parts),
    })).filter((turn) => turn.parts.length > 0);
  } else if (Array.isArray(body?.parts) && body.parts.length > 0) {
    const parts = normalizeParts(body.parts);
    if (parts.length > 0) {
      contents = [{ role: 'user', parts }];
    }
  } else if (typeof body?.prompt === 'string' && body.prompt.trim()) {
    contents = [{ role: 'user', parts: [{ text: body.prompt }] }];
  }

  if (!contents || contents.length === 0) {
    return null;
  }

  const generationConfig = {
    maxOutputTokens:
      typeof body?.maxOutputTokens === 'number' && body.maxOutputTokens > 0
        ? Math.min(Math.floor(body.maxOutputTokens), 16384)
        : 8192,
  };

  if (typeof body?.temperature === 'number' && Number.isFinite(body.temperature)) {
    generationConfig.temperature = Math.min(Math.max(body.temperature, 0), 2);
  }

  if (typeof body?.responseMimeType === 'string' && body.responseMimeType.trim()) {
    generationConfig.responseMimeType = body.responseMimeType.trim();
  }

  const payload = {
    contents,
    generationConfig,
  };

  if (typeof body?.systemInstruction === 'string' && body.systemInstruction.trim()) {
    payload.systemInstruction = {
      parts: [{ text: body.systemInstruction }],
    };
  }

  return payload;
}

function extractTextFromGeminiJson(data) {
  const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
  if (candidates.length === 0) return '';
  const parts = Array.isArray(candidates[0]?.content?.parts)
    ? candidates[0].content.parts
    : [];
  return parts
    .filter((p) => p && typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('');
}

async function readUpstreamErrorDetail(upstream, apiKey) {
  try {
    const text = await upstream.text();
    if (!text) return friendlyUpstreamError(upstream.status, '', apiKey);
    try {
      const parsed = JSON.parse(text);
      const msg = parsed?.error?.message || parsed?.message || text;
      return friendlyUpstreamError(upstream.status, msg, apiKey);
    } catch {
      return friendlyUpstreamError(upstream.status, text, apiKey);
    }
  } catch {
    return friendlyUpstreamError(upstream.status, '', apiKey);
  }
}

function writeSseFrame(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ detail: 'Method not allowed. Use POST.' });
    return;
  }

  const apiKey = (
    process.env.GOOGLE_API_KEY ||
    process.env.GEMINI_API_KEY ||
    ''
  ).trim();

  if (!apiKey) {
    res.status(500).json({
      detail:
        'Server Gemini API key is missing. Add GOOGLE_API_KEY in Vercel Project Settings → Environment Variables.',
    });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    res.status(400).json({ detail: 'Invalid JSON request body.' });
    return;
  }

  const geminiPayload = buildGeminiPayload(body);
  if (!geminiPayload) {
    res.status(400).json({
      detail: 'Request must include non-empty prompt, parts, or contents.',
    });
    return;
  }

  const model = resolveModel(body);
  const isStream = Boolean(body?.stream);
  const endpoint = isStream
    ? `${GEMINI_API_ROOT}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`
    : `${GEMINI_API_ROOT}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const abortController = new AbortController();
  const handleClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  req.on('close', handleClose);

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(isStream ? { Accept: 'text/event-stream' } : {}),
      },
      body: JSON.stringify(geminiPayload),
      signal: abortController.signal,
    });

    if (!upstream.ok) {
      const detail = await readUpstreamErrorDetail(upstream, apiKey);
      const statusCode = upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
      res.status(statusCode).json({ detail });
      return;
    }

    if (!isStream) {
      const data = await upstream.json();
      const text = extractTextFromGeminiJson(data);
      res.status(200).json({ text, model });
      return;
    }

    // Stream SSE tokens directly to browser
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    if (!upstream.body) {
      writeSseFrame(res, { type: 'error', message: 'Upstream did not return a stream.' });
      res.end();
      return;
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    const emitLines = (lines) => {
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;

        let parsed;
        try {
          parsed = JSON.parse(jsonStr);
        } catch {
          continue;
        }

        if (parsed?.error?.message) {
          writeSseFrame(res, {
            type: 'error',
            message: friendlyUpstreamError(
              parsed.error.code || 500,
              parsed.error.message,
              apiKey
            ),
          });
          continue;
        }

        const chunkText = extractTextFromGeminiJson(parsed);
        if (chunkText) {
          writeSseFrame(res, { type: 'token', content: chunkText });
        }
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      emitLines(lines);
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      emitLines(buffer.split(/\r?\n/));
    }

    if (!res.writableEnded) {
      writeSseFrame(res, { type: 'done' });
      res.end();
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      if (!res.writableEnded) res.end();
      return;
    }
    const safeMsg = friendlyUpstreamError(500, err?.message || 'Gemini proxy error.', apiKey);
    if (res.headersSent) {
      if (!res.writableEnded) {
        writeSseFrame(res, { type: 'error', message: safeMsg });
        res.end();
      }
    } else {
      res.status(502).json({ detail: safeMsg });
    }
  } finally {
    req.off('close', handleClose);
  }
}
