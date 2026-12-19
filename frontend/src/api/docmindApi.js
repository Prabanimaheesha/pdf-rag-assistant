/**
 * DocMind FastAPI & SSE Streaming API Client
 */

const API_BASE = '/api';

async function parseError(response, fallback) {
  try {
    const data = await response.json();
    if (typeof data?.detail === 'string' && data.detail.trim()) {
      return data.detail;
    }
    if (typeof data?.message === 'string' && data.message.trim()) {
      return data.message;
    }
  } catch {
    // Ignore non-JSON error responses
  }
  return fallback;
}

export async function listProjects() {
  const res = await fetch(`${API_BASE}/projects`);
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not load projects.'));
  }
  return res.json();
}

export async function createProject(name) {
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

export async function deleteProject(projectId) {
  const res = await fetch(`${API_BASE}/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not delete project.'));
  }
  return res.json();
}

export async function getDefaultRules() {
  const res = await fetch(`${API_BASE}/rules/default`);
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not load default rules.'));
  }
  return res.json();
}

export async function updateProjectRules(projectId, customRules) {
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

export async function getChatHistory(projectId) {
  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/chat`
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not load chat history.'));
  }
  return res.json();
}

export async function clearChatHistory(projectId) {
  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/chat`,
    {
      method: 'DELETE',
    }
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Could not clear chat history.'));
  }
  return res.json();
}

async function consumeSseStream(
  res,
  { onToken, onSources, onDone, onError } = {}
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

    if (evt.type === 'token' && typeof evt.content === 'string') {
      onToken?.(evt.content);
    } else if (evt.type === 'sources' && Array.isArray(evt.sources)) {
      onSources?.(evt.sources);
    } else if (evt.type === 'done') {
      finished = true;
      onDone?.();
    } else if (evt.type === 'error') {
      finished = true;
      onError?.(evt.message || 'An error occurred while generating the answer.');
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
 * Stream live grounded tokens & citations from POST /api/projects/{id}/chat/stream
 */
export async function streamProjectChat(
  projectId,
  question,
  { selectedPdf = null, onToken, onSources, onDone, onError, signal } = {}
) {
  const payload = { question };
  if (selectedPdf) {
    payload.selected_pdf = selectedPdf;
  }

  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/chat/stream`,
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

  await consumeSseStream(res, { onToken, onSources, onDone, onError });
}

/**
 * Stream grounded past paper solutions from POST /api/projects/{id}/solve-paper/stream
 */
export async function streamSolvePastPaper(
  projectId,
  file,
  instructions = '',
  { onToken, onSources, onDone, onError, signal } = {}
) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('instructions', instructions || '');

  const res = await fetch(
    `${API_BASE}/projects/${encodeURIComponent(projectId)}/solve-paper/stream`,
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

  await consumeSseStream(res, { onToken, onSources, onDone, onError });
}
