/**
 * DocMind API Client (Multi-Chat Projects)
 *
 * Routing mode:
 *  - Local dev (`import.meta.env.DEV`) OR explicit `VITE_API_BASE_URL` -> FastAPI backend
 *  - Production without `VITE_API_BASE_URL` (Vercel Free Tier) -> Vercel Standalone Adapter
 */

import * as standaloneApi from './vercelStandaloneApi';

const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const API_BASE = `${API_ORIGIN}/api`;

export const IS_VERCEL_STANDALONE = !import.meta.env.DEV && !API_ORIGIN;

export function sanitizeErrorMessage(rawMessage, fallback = 'An unexpected error occurred.') {
  const text = typeof rawMessage === 'string' ? rawMessage.trim() : '';
  if (!text) return fallback;
  const lower = text.toLowerCase();
  if (
    lower.includes('resource_exhausted') ||
    lower.includes('429') ||
    lower.includes('quota exceeded') ||
    lower.includes('rate limit') ||
    lower.includes('rate-limit') ||
    lower.includes('too many requests') ||
    lower.includes('generate_content_free_tier_requests') ||
    lower.includes('exceeded your current quota')
  ) {
    return IS_VERCEL_STANDALONE
      ? 'Gemini API daily quota reached (429). Please wait for the quota to reset or update GOOGLE_API_KEY in Vercel Environment Variables.'
      : 'Gemini API daily quota reached (429). Please wait for the quota to reset or update your API key in .env.';
  }
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key')
  ) {
    return IS_VERCEL_STANDALONE
      ? 'Gemini API authentication failed. Please check GOOGLE_API_KEY in Vercel Environment Variables.'
      : 'Gemini API authentication failed. Please check your GOOGLE_API_KEY in .env.';
  }
  return text;
}

async function parseError(response, fallback) {
  try {
    const data = await response.json();
    if (typeof data?.detail === 'string' && data.detail.trim()) {
      return sanitizeErrorMessage(data.detail, fallback);
    }
    if (typeof data?.message === 'string' && data.message.trim()) {
      return sanitizeErrorMessage(data.message, fallback);
    }
  } catch {
    // Ignore non-JSON error responses
  }
  if (response.status === 429) {
    return sanitizeErrorMessage('429', fallback);
  }
  return fallback;
}

export async function listProjects() {
  if (IS_VERCEL_STANDALONE) return standaloneApi.listProjects();
  const res = await fetch(`${API_BASE}/projects`);
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not load projects.'));
  }
  return res.json();
}

export async function createProject(name) {
  if (IS_VERCEL_STANDALONE) return standaloneApi.createProject(name);
  const res = await fetch(`${API_BASE}/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not create project.'));
  }
  return res.json();
}

export async function renameProject(projectId, name) {
  if (IS_VERCEL_STANDALONE) return standaloneApi.renameProject(projectId, name);
  const res = await fetch(`${API_BASE}/projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not rename project.'));
  }
  return res.json();
}

export async function deleteProject(projectId) {
  if (IS_VERCEL_STANDALONE) return standaloneApi.deleteProject(projectId);
  const res = await fetch(`${API_BASE}/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not delete project.'));
  }
  return res.json();
}

export async function getDefaultRules() {
  if (IS_VERCEL_STANDALONE) return standaloneApi.getDefaultRules();
  const res = await fetch(`${API_BASE}/rules/default`);
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not load default rules.'));
  }
  return res.json();
}

export async function updateProjectRules(projectId, customRules) {
  if (IS_VERCEL_STANDALONE) return standaloneApi.updateProjectRules(projectId, customRules);
  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/rules`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ custom_rules: customRules }),
    }
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not save project rules.'));
  }
  return res.json();
}

export async function uploadProjectPdfs(projectId, files) {
  if (IS_VERCEL_STANDALONE) return standaloneApi.uploadProjectPdfs(projectId, files);
  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }

  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/pdfs`,
    {
      method: 'POST',
      body: formData,
    }
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not process the uploaded PDF(s).'));
  }
  return res.json();
}

export async function removeProjectPdf(projectId, filename) {
  if (IS_VERCEL_STANDALONE) return standaloneApi.removeProjectPdf(projectId, filename);
  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/pdfs/${encodeURIComponent(filename)}`,
    {
      method: 'DELETE',
    }
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not remove that PDF.'));
  }
  return res.json();
}

export function getProjectPdfUrl(projectId, filename, page = 1) {
  if (IS_VERCEL_STANDALONE) {
    return standaloneApi.getProjectPdfUrl(projectId, filename, page);
  }
  const base = `${API_BASE}/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(filename)}`;
  const targetPage = Math.max(1, Number(page) || 1);
  return `${base}#page=${targetPage}`;
}

export async function checkProjectPdfAvailable(projectId, filename) {
  if (IS_VERCEL_STANDALONE) {
    return standaloneApi.checkProjectPdfAvailable(projectId, filename);
  }
  const url = `${API_BASE}/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(filename)}`;
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

// ===== Multi-Chat Thread Endpoints =====
export async function listChats(projectId) {
  if (IS_VERCEL_STANDALONE) return standaloneApi.listChats(projectId);
  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/chats`
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not load chats.'));
  }
  return res.json();
}

export async function createChat(projectId, title = 'New Chat') {
  if (IS_VERCEL_STANDALONE) return standaloneApi.createChat(projectId, title);
  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/chats`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    }
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not create a new chat.'));
  }
  return res.json();
}

export async function getChat(projectId, chatId) {
  if (IS_VERCEL_STANDALONE) return standaloneApi.getChat(projectId, chatId);
  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/chats/${encodeURIComponent(chatId)}`
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not load that chat.'));
  }
  return res.json();
}

export async function renameChat(projectId, chatId, title) {
  if (IS_VERCEL_STANDALONE) return standaloneApi.renameChat(projectId, chatId, title);
  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/chats/${encodeURIComponent(chatId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    }
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not rename chat.'));
  }
  return res.json();
}

export async function deleteChat(projectId, chatId) {
  if (IS_VERCEL_STANDALONE) return standaloneApi.deleteChat(projectId, chatId);
  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/chats/${encodeURIComponent(chatId)}`,
    {
      method: 'DELETE',
    }
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not delete chat.'));
  }
  return res.json();
}

async function consumeSseStream(
  res,
  { onStatus, onToken, onSources, onTitle, onDone, onError } = {}
) {
  if (!res.body) {
    throw new Error('Streaming is not supported by this browser.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let finished = false;

  const processLine = (rawLine) => {
    const line = rawLine.trimEnd();
    if (!line.startsWith('data:')) return;
    const jsonStr = line.slice(5).trim();
    if (!jsonStr) return;

    let evt;
    try {
      evt = JSON.parse(jsonStr);
    } catch {
      return;
    }

    if (evt.type === 'status' && typeof evt.message === 'string') {
      onStatus?.(evt.message);
    } else if (evt.type === 'token' && typeof evt.content === 'string') {
      onToken?.(evt.content);
    } else if (evt.type === 'sources' && Array.isArray(evt.sources)) {
      onSources?.(evt.sources);
    } else if (evt.type === 'title' && typeof evt.title === 'string') {
      onTitle?.(evt.title);
    } else if (evt.type === 'done') {
      finished = true;
      onDone?.();
    } else if (evt.type === 'error') {
      finished = true;
      onError?.(
        sanitizeErrorMessage(
          evt.message,
          'An error occurred while generating the answer.'
        )
      );
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      processLine(line);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    for (const line of buffer.split(/\r?\n/)) {
      processLine(line);
    }
  }

  if (!finished) {
    onDone?.();
  }
}

/**
 * Stream live grounded tokens, citations, and auto-title inside a specific chat thread.
 */
export async function streamChatMessage(
  projectId,
  chatId,
  question,
  { selectedPdf = null, onToken, onSources, onTitle, onDone, onError, signal } = {}
) {
  if (IS_VERCEL_STANDALONE) {
    return standaloneApi.streamChatMessage(projectId, chatId, question, {
      selectedPdf,
      onToken,
      onSources,
      onTitle,
      onDone,
      onError: (msg) => onError?.(sanitizeErrorMessage(msg, 'An error occurred while generating the answer.')),
      signal,
    });
  }

  const payload = { question };
  if (selectedPdf) {
    payload.selected_pdf = selectedPdf;
  }

  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/chats/${encodeURIComponent(chatId)}/stream`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(payload),
      signal,
    }
  );

  if (!res.ok) {
    const msg = await parseError(res, 'Could not generate a response right now.');
    throw new Error(msg);
  }

  await consumeSseStream(res, { onToken, onSources, onTitle, onDone, onError });
}

/**
 * Stream grounded past paper solutions inside a specific chat thread.
 */
export async function streamSolvePastPaperInChat(
  projectId,
  chatId,
  file,
  instructions = '',
  { onStatus, onToken, onSources, onTitle, onDone, onError, signal } = {}
) {
  if (IS_VERCEL_STANDALONE) {
    return standaloneApi.streamSolvePastPaperInChat(
      projectId,
      chatId,
      file,
      instructions,
      {
        onStatus,
        onToken,
        onSources,
        onTitle,
        onDone,
        onError: (msg) => onError?.(sanitizeErrorMessage(msg, 'Could not solve the past paper right now.')),
        signal,
      }
    );
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('instructions', instructions || '');

  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/chats/${encodeURIComponent(chatId)}/solve-paper/stream`,
    {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream',
      },
      body: formData,
      signal,
    }
  );

  if (!res.ok) {
    const msg = await parseError(res, 'Could not solve the past paper right now.');
    throw new Error(msg);
  }

  await consumeSseStream(res, {
    onStatus,
    onToken,
    onSources,
    onTitle,
    onDone,
    onError,
  });
}
