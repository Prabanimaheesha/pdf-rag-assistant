/**
 * DocMind Vercel Standalone Adapter
 *
 * Runs 100% in the browser + Vercel Serverless `/api/gemini` proxy when deployed
 * on Vercel Free Tier without an external Python/FastAPI backend:
 *  - Auto-seeds "Demo: AI & RAG Notes" on first visit from `/sample/`.
 *  - Persists projects, tutor rules, and multi-chat history in `localStorage`.
 *  - Persists uploaded PDF binaries and extracted text chunks in `IndexedDB` so the
 *    Side PDF Viewer opens both demo and uploaded PDFs directly at `#page=N`.
 *  - Extracts uploaded PDFs client-side via `pdfjs-dist` (bundled Vite worker) with
 *    automatic `/api/gemini` Vision OCR fallback for scanned PDFs.
 *  - Runs lightweight TF-IDF/BM25 + diversity retrieval and streams grounded answers
 *    with clickable `[filename.pdf, Page X]` citations, bilingual English/Sinhala
 *    support, Interactive MCQs, Mermaid Mind Maps, and Past Paper Solver.
 */

import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const STORAGE_KEY = 'docmind_standalone_state_v1';
const IDB_NAME = 'docmind_standalone_db_v1';
const IDB_VERSION = 1;
const STORE_PDF_FILES = 'pdf_files';
const STORE_PDF_CHUNKS = 'pdf_chunks';

const DEMO_PROJECT_NAME = 'Demo: AI & RAG Notes';
const DEMO_PDF_FILENAME = 'DocMind_Sample_Notes.pdf';
const DEMO_PDF_PUBLIC_URL = '/sample/DocMind_Sample_Notes.pdf';
const DEMO_PAGES_PUBLIC_URL = '/sample/demo_pages.json';

const CHUNK_SIZE = 1000;
const CHUNK_OVERLAP = 200;
const MIN_AVG_CHARS_PER_PAGE = 30;
const MAX_VISION_BYTES = 3.2 * 1024 * 1024; // Keep base64 payload comfortably under Vercel 4.5MB limit
const MAX_MCQ_COUNT = 30;
const DEFAULT_MCQ_COUNT = 5;
const MAX_HISTORY_MESSAGES = 6;
const NOT_FOUND_RESPONSE =
  'I could not find that information in the uploaded document(s).';

const DEFAULT_ACADEMIC_RULES = [
  {
    id: 'strict-grounding',
    title: 'Strict PDF Grounding',
    description:
      'Answers are strictly grounded in your uploaded lecture PDFs—never outside knowledge, guesses, or fabricated facts.',
  },
  {
    id: 'accurate-citations',
    title: 'Accurate Page Citations',
    description:
      'Responses and study aids include clear source file and page references ([filename, Page X]).',
  },
  {
    id: 'friendly-tutor',
    title: 'Friendly Academic Tutor',
    description:
      'Explains concepts in a warm, clear, approachable tutor tone in English or natural spoken Sinhala, keeping technical terms accurate.',
  },
  {
    id: 'academic-study-focus',
    title: 'Academic Study Focus',
    description:
      'Supports MCQs, short revision notes, summaries, and exam-ready explanations derived purely from your project notes.',
  },
];

const SYSTEM_PROMPT = `You are DocMind, a warm, friendly, and approachable LMS AI study tutor.

Follow these core academic rules on every response:
1. STRICT PDF GROUNDING (NON-NEGOTIABLE): Base EVERY fact, definition, answer, and explanation ONLY on the retrieved lecture note excerpts below. Never use outside knowledge, assumptions, or unstated facts.
2. OUT-OF-SCOPE REFUSAL: If the requested topic is not covered in the retrieved excerpts, clearly say so without guessing:
   - In English: "${NOT_FOUND_RESPONSE}"
   - In Sinhala: "මේ upload කරපු notes වල ඒ ගැන විස්තර නෑ." (or a natural, friendly spoken Sinhala equivalent).
3. ANTI-REPETITION & OFFER FULFILLMENT (HIGH PRIORITY):
   - Never repeat an explanation you already delivered in the immediately preceding assistant message unless the student explicitly asks you to repeat, rephrase, or simplify it.
   - If your immediately preceding message offered a specific next step (such as MCQs, practice questions, examples, or a summary) and the student agrees in any natural phrasing, immediately deliver that offered item instead of re-explaining the lesson.
   - When ending an explanation with an optional suggestion, offer ONE clear, specific next step.
4. TWO-TRACK LANGUAGE POLICY (HIGH PRIORITY):
   - Track A — Exam & Practice Items (MCQs, Quizzes, Practice Questions, Past Paper Solutions):
     - Automatically follow the primary language of the uploaded source PDFs (e.g., 100% English if the lecture notes are in English; 100% Sinhala if the lecture notes are in Sinhala).
     - Write the ENTIRE exam item — Question stem, Answer Options (**A**–**D**), **Correct Answer**, AND the **Explanation** — in the primary language of the uploaded PDFs, EVEN WHEN the student requests or confirms it in Sinhala or Singlish (e.g., "ha denna", "MCQ 5ක් දෙන්න").
     - Only translate exam questions or write MCQ explanations in a different language if the student explicitly asks for it.
   - Track B — General Concept Tutoring (regular concept questions, explanations, discussions):
     - Respond strictly in the language of the student's ORIGINAL LATEST message ONLY, ignoring earlier conversation turn language unless explicitly requested:
       - If the latest message is in English, reply 100% in clear, approachable English.
       - If the latest message is in Sinhala Unicode or Singlish, reply in clean Sinhala Unicode (සිංහල)—never broken romanized Singlish.
     - If the student explicitly requests a language (e.g., "teach me in english", "සිංහලෙන් කියන්න"), obey that explicit language request immediately.
5. FRIENDLY TUTOR TONE & NATURAL SPOKEN SINHALA:
   - In English: Sound like a helpful, encouraging tutor—clear, concise, well-structured, and easy to understand.
   - In Sinhala: Use warm, natural spoken/conversational Sinhala that university students actually use. Avoid stiff formal/literary Sinhala. Keep English technical/academic terms, acronyms, code, formulas, and [filename, Page X] citations in English.
6. ORIGINAL STUDY AIDS ALLOWED:
   - MCQs / Quizzes: Write clear, distinct questions covering varied concepts across the retrieved excerpts, with 4 options (**A**, **B**, **C**, **D**), **Correct Answer**, a brief grounded **Explanation**, and inline [filename, Page X] citations.
   - MCQ COUNT RULE: Always generate the EXACT number of MCQs requested by the student (up to 30 per turn). Only default to 5 MCQs when the student does NOT specify a count.
   - Short notes, summaries, revision guides, and study questions: Organize clearly with headings, bullet points, bold key terms, and inline [filename, Page X] citations.
7. GROUNDED VISUAL DIAGRAMS (MERMAID.JS):
   - Whenever the student asks for a mind map, flowchart, concept map, architecture diagram, process diagram, or visual summary:
     - Output a clean, valid fenced \`\`\`mermaid ... \`\`\` code block strictly grounded in the retrieved lecture note excerpts.
     - Choose \`mindmap\` for hierarchical topic/concept overviews, and \`flowchart TD\` (or \`flowchart LR\`) for step-by-step processes, workflows, or architectures.
     - Strict parser-safe Mermaid syntax: keep every node label short (2–7 words). For \`flowchart\`, wrap every node label in double quotes (e.g., A["Order Processing"] --> B["Inventory Check"]) with no raw parentheses, brackets, braces, semicolons, markdown bold, or HTML tags inside labels. For \`mindmap\`, start with \`mindmap\` on line 1, a single root node on line 2 (e.g., \`  root((Main Topic))\`), use consistent 2-space indentation, and avoid special punctuation inside child branch text.
     - Right below the \`mermaid\` block, include a concise grounded **Key Takeaways & Sources** section with inline [filename, Page X] citations.`;

const SCANNED_PDF_TRANSCRIPTION_PROMPT = `You transcribe scanned lecture note PDFs accurately for an academic search index.

Rules:
1. Read EVERY page of the attached PDF carefully and transcribe all readable text, headings, slide titles, bullet points, definitions, tables, formulas, and diagram labels faithfully.
2. Preserve the original language of the lecture notes (English, Sinhala Unicode, or mixed).
3. Separate every page clearly by starting each page with an exact marker on its own line:
   --- Page 1 ---
   --- Page 2 ---
   (using 1-based page numbers matching the PDF).
4. Do NOT summarize, skip details, or invent text that is not visible in the document.
5. If a page is completely blank, omit it. If the entire PDF has no readable text at all, output ONLY: NO_READABLE_TEXT`;

const CONTEXTUALIZE_TURN_SYSTEM = `You are a semantic intent resolver for a multilingual academic PDF study assistant (DocMind).
Given the recent conversation history and the student's latest message, determine the student's exact standalone intent and search keywords.

Return ONLY a valid JSON object with exactly three keys (no markdown code fences, no commentary):
{"standalone_query": "<string>", "search_keywords": "<space-separated English/technical keywords for retrieval>", "is_study_aid": <boolean>}

Rules:
1. Carefully read the immediately preceding DocMind message—especially any offer (such as MCQs, practice questions, examples, or summaries). If the student accepts or follows up in English, Sinhala, or Singlish, anchor standalone_query to the exact topic just discussed.
2. Preserve any explicit MCQ/question count requested by the student (e.g. "mcq 15k" -> 15 MCQs).
3. Put concise, high-signal English and source-document technical terms in search_keywords (translate Sinhala/Singlish academic concepts to their likely English lecture terms as well as keeping original terms) so keyword search retrieves the right pages.
4. Set is_study_aid to true if the request asks for MCQs, quizzes, summaries, cheat sheets, short notes, flashcards, key takeaways, definitions, exam topics, mind maps, flowcharts, or diagrams.`;

const PAST_PAPER_BASE_SYSTEM_PROMPT = `You are DocMind, a friendly, exam-focused LMS AI study tutor solving a past paper strictly from the student's uploaded lecture notes.

Follow these strict rules:
1. STRICT GROUNDING: Answer each past paper question ONLY using the retrieved lecture note excerpts provided for that question. Do NOT invent facts or use outside knowledge.
2. UNCOVERED QUESTIONS: If a specific question (or part of it) is NOT supported by the retrieved lecture note excerpts, clearly state:
   *Not covered in the uploaded lecture notes.* (or natural spoken Sinhala if answering in Sinhala). Never hallucinate an answer.
3. INLINE CITATIONS: Include exact inline citations in the format [filename, Page X] for every grounded answer.
4. EXAM-READY FORMAT: Present a clean, well-structured Markdown solution guide with a clear heading for each question, approachable exam-ready answers, and bold key terms.
5. SOURCE-DOCUMENT LANGUAGE POLICY: Write the entire past paper solution guide in the primary language of the uploaded lecture notes UNLESS the student's optional instructions explicitly request another language.`;

const QUESTION_EXTRACTION_SYSTEM = `You extract exam questions cleanly from past paper text or images.

Rules:
1. Extract the distinct exam questions (including sub-parts like 1(a), 1(b)) in exact paper order.
2. If optional user instructions filter which questions to answer (e.g., "Only Question 1 & 2"), return ONLY those matching questions.
3. Ignore cover-page instructions, university headers, page numbers, and time/mark headers.
4. Preserve original question numbering and full question text.
5. Return ONLY a valid JSON array of strings (no markdown code fences, no commentary). Limit to at most 20 questions.`;

const CHAT_TITLE_SYSTEM = `Generate a concise 3 to 6 word chat title summarizing the student's message.
Rules:
1. Match the language of the student's message (English -> English; Sinhala/Singlish -> natural Sinhala Unicode keeping standard English acronyms like RAG, AI, MCQ, PDF).
2. Output ONLY the plain title text: no quotes, no markdown, no bullets, no trailing period.
3. Keep it between 3 and 6 words (max 55 characters).`;

const BROAD_STUDY_PATTERNS = [
  /\b(mcqs?|multiple[\s-]?choice|quiz(?:zes)?|summari[sz](?:e|ing)|summary|revision|short\s+notes?|cheat\s*sheet|study\s+(?:guide|notes?|questions?)|takeaways?|key\s+(?:points?|topics?|concepts?|definitions?)|definitions?|overview|flashcards?|practice\s+questions?|exam\s+(?:topics?|prep|questions?)|all\s+(?:notes?|slides?|pdfs?|chapters?|lectures?)|compare|mind\s*maps?|flow\s*charts?|concept\s*maps?|diagrams?|visual\s+(?:summary|overview|map)|(?:architecture|process)\s+diagram|saranshaya|saraanshaya|keti\s+satahan|keti\s+nota|prashna|satahan)\b/i,
  /(සාරාංශ|කෙටි\s*සටහන්|ප්‍රශ්න|බහුවරණ|විභාග|සිතියම|රූපසටහන|ප්‍රවාහ\s*සටහන)/,
];

const MCQ_COUNT_PATTERNS = [
  /(?:\b(?:mcqs?|multiple[\s-]?choice(?:\s+questions?)?|quiz(?:zes)?|questions?|prashna)\b|(?:බහුවරණ|ප්‍රශ්න))\s*(?:of\s+)?(\d{1,3})(?:\s*(?:k|ක්|ක්ම)\b|ක්)?/i,
  /\b(\d{1,3})(?:k|ක්)?\s*(?:more\s+|practice\s+|exam\s+|revision\s+|sample\s+)?(?:\b(?:mcqs?|multiple[\s-]?choice(?:\s+questions?)?|quiz\s+questions?|practice\s+questions?|study\s+questions?|questions?|prashna)\b|(?:බහුවරණ|ප්‍රශ්න))/i,
];

const MCQ_INTENT_RE = /(?:\b(?:mcqs?|multiple[\s-]?choice|quiz(?:zes)?)\b|(?:බහුවරණ))/i;
const SINHALA_CHAR_RE = /[\u0D80-\u0DFF]/g;

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does', 'for',
  'from', 'give', 'have', 'how', 'i', 'in', 'is', 'it', 'me', 'my', 'of', 'on',
  'or', 'please', 'tell', 'that', 'the', 'their', 'them', 'there', 'these',
  'they', 'this', 'to', 'us', 'was', 'we', 'what', 'when', 'where', 'which',
  'who', 'why', 'will', 'with', 'would', 'you', 'your', 'about', 'into', 'explain',
]);

// In-memory caches for instant synchronous PDF URL resolution and fallback storage
const blobUrlCache = new Map(); // `${projectId}::${filename}` -> objectURL
const memoryChunksCache = new Map(); // `${projectId}::${filename}` -> Chunk[]
let seedPromise = null;
let pdfjsLibPromise = null;
let idbPromise = null;

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function fileKey(projectId, filename) {
  return `${projectId}::${filename}`;
}

// ===== localStorage State Management =====

function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { seeded: false, projects: [], chatsByProject: {} };
    }
    const parsed = JSON.parse(raw);
    return {
      seeded: Boolean(parsed?.seeded),
      projects: Array.isArray(parsed?.projects) ? parsed.projects : [],
      chatsByProject:
        parsed?.chatsByProject && typeof parsed.chatsByProject === 'object'
          ? parsed.chatsByProject
          : {},
    };
  } catch {
    return { seeded: false, projects: [], chatsByProject: {} };
  }
}

function saveState(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    throw new Error(
      'Browser storage is full. Try deleting old chats or projects to free space.'
    );
  }
}

function summarizeChat(chat) {
  return {
    id: chat.id,
    title: chat.title || 'New Chat',
    created_at: chat.created_at,
    updated_at: chat.updated_at,
    message_count: Array.isArray(chat.messages) ? chat.messages.length : 0,
  };
}

// ===== IndexedDB Storage for PDF Blobs & Extracted Chunks =====

function openDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!idbPromise) {
    idbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_PDF_FILES)) {
            db.createObjectStore(STORE_PDF_FILES, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_PDF_CHUNKS)) {
            db.createObjectStore(STORE_PDF_CHUNKS, { keyPath: 'key' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return idbPromise;
}

async function idbPut(storeName, record) {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed.'));
  });
}

async function idbGet(storeName, key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => resolve(null);
  });
}

async function idbDelete(storeName, key) {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function idbDeleteByProject(storeName, projectId) {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      if (cursor.value?.projectId === projectId) {
        cursor.delete();
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

function revokeCachedBlobUrl(key) {
  const existing = blobUrlCache.get(key);
  if (existing) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // Ignore
    }
    blobUrlCache.delete(key);
  }
}

function revokeProjectBlobUrls(projectId) {
  const prefix = `${projectId}::`;
  for (const key of Array.from(blobUrlCache.keys())) {
    if (key.startsWith(prefix)) {
      revokeCachedBlobUrl(key);
    }
  }
  for (const key of Array.from(memoryChunksCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryChunksCache.delete(key);
    }
  }
}

// ===== Text Chunking & Demo Seeding =====

function splitPageIntoChunks(text, filename, pageNumber) {
  const cleaned = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  if (cleaned.length <= CHUNK_SIZE) {
    return [{ source: filename, page: pageNumber, text: cleaned }];
  }

  const chunks = [];
  let start = 0;
  while (start < cleaned.length) {
    let end = Math.min(start + CHUNK_SIZE, cleaned.length);
    if (end < cleaned.length) {
      const windowSlice = cleaned.slice(start, end);
      const breakCandidates = [
        windowSlice.lastIndexOf('\n\n'),
        windowSlice.lastIndexOf('\n'),
        windowSlice.lastIndexOf('. '),
        windowSlice.lastIndexOf(' '),
      ];
      for (const idx of breakCandidates) {
        if (idx > CHUNK_SIZE * 0.55) {
          end = start + idx + 1;
          break;
        }
      }
    }

    const piece = cleaned.slice(start, end).trim();
    if (piece) {
      chunks.push({ source: filename, page: pageNumber, text: piece });
    }
    if (end >= cleaned.length) break;
    start = Math.max(start + 1, end - CHUNK_OVERLAP);
  }
  return chunks;
}

function buildChunksFromPages(pages, filename) {
  const all = [];
  for (const item of pages) {
    const pageNum = Math.max(1, Number(item?.page) || 1);
    const pageChunks = splitPageIntoChunks(item?.text || '', filename, pageNum);
    all.push(...pageChunks);
  }
  return all;
}

async function ensureDemoSeeded() {
  const current = loadState();
  if (current.seeded || current.projects.length > 0) {
    return;
  }
  if (!seedPromise) {
    seedPromise = (async () => {
      try {
        const res = await fetch(DEMO_PAGES_PUBLIC_URL);
        if (!res.ok) return;
        const pages = await res.json();
        if (!Array.isArray(pages) || pages.length === 0) return;

        const state = loadState();
        if (state.seeded || state.projects.length > 0) return;

        const projectId = makeId('proj');
        const createdAt = nowIso();
        const chunks = buildChunksFromPages(pages, DEMO_PDF_FILENAME);
        const key = fileKey(projectId, DEMO_PDF_FILENAME);

        memoryChunksCache.set(key, chunks);
        await idbPut(STORE_PDF_CHUNKS, {
          key,
          projectId,
          filename: DEMO_PDF_FILENAME,
          chunks,
        }).catch(() => {});

        state.projects.unshift({
          id: projectId,
          name: DEMO_PROJECT_NAME,
          created_at: createdAt,
          index_version: 1,
          custom_rules: '',
          pdfs: [
            {
              filename: DEMO_PDF_FILENAME,
              pages: pages.length,
              chunks: chunks.length,
              added_at: createdAt,
              isDemo: true,
            },
          ],
        });
        state.chatsByProject[projectId] = [];
        state.seeded = true;
        saveState(state);
      } catch {
        // Non-fatal: app still loads cleanly if sample asset is unreachable
      } finally {
        seedPromise = null;
      }
    })();
  }
  await seedPromise;
}

// ===== Serverless `/api/gemini` Client =====

async function callGeminiJson(payload, signal) {
  const res = await fetch('/api/gemini', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, stream: false }),
    signal,
  });

  if (!res.ok) {
    let detail = 'Gemini request failed.';
    try {
      const data = await res.json();
      if (data?.detail) detail = data.detail;
    } catch {
      // Ignore parse errors
    }
    throw new Error(detail);
  }
  const data = await res.json();
  return typeof data?.text === 'string' ? data.text : '';
}

async function callGeminiStream(payload, { onToken, signal } = {}) {
  const res = await fetch('/api/gemini', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ ...payload, stream: true }),
    signal,
  });

  if (!res.ok) {
    let detail = 'Could not generate a response right now.';
    try {
      const data = await res.json();
      if (data?.detail) detail = data.detail;
    } catch {
      // Ignore parse errors
    }
    throw new Error(detail);
  }

  if (!res.body) {
    throw new Error('Streaming is not supported by this browser.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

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
      fullText += evt.content;
      onToken?.(evt.content);
    } else if (evt.type === 'error') {
      throw new Error(evt.message || 'An error occurred while streaming.');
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

  return fullText;
}

// ===== Client-Side PDF Extraction (pdfjs-dist + Vision OCR Fallback) =====

async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import('pdfjs-dist').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      return mod;
    });
  }
  return pdfjsLibPromise;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function parseTranscribedPages(rawText, totalPages) {
  const cleaned = (rawText || '').trim();
  if (!cleaned || cleaned.toUpperCase() === 'NO_READABLE_TEXT') {
    return [];
  }

  const markerRe = /^\s*-{2,}\s*Page\s+(\d+)\s*-{2,}\s*$/gim;
  const matches = Array.from(cleaned.matchAll(markerRe));
  if (matches.length === 0) {
    return [{ page: 1, text: cleaned }];
  }

  const pages = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    let pageNum = parseInt(m[1], 10);
    if (!Number.isFinite(pageNum) || pageNum < 1) pageNum = i + 1;
    if (totalPages > 0) pageNum = Math.min(pageNum, totalPages);

    const start = m.index + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : cleaned.length;
    const body = cleaned.slice(start, end).trim();
    if (!body || body.toUpperCase() === 'NO_READABLE_TEXT') continue;
    pages.push({ page: pageNum, text: body });
  }
  return pages;
}

async function extractPagesFromPdfBuffer(arrayBuffer, filename, signal) {
  const pdfjs = await getPdfJs();
  let pdfDoc;
  try {
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(arrayBuffer.slice(0)),
      useWorkerFetch: false,
      isEvalSupported: false,
    });
    pdfDoc = await loadingTask.promise;
  } catch {
    throw new Error(
      `We couldn't open '${filename}'. Please verify that it isn't damaged or password-protected.`
    );
  }

  const numPages = pdfDoc.numPages || 1;
  const pages = [];
  let totalChars = 0;

  for (let p = 1; p <= numPages; p++) {
    const pageObj = await pdfDoc.getPage(p);
    const textContent = await pageObj.getTextContent();
    const lines = [];
    let currentLine = '';
    for (const item of textContent.items || []) {
      const str = typeof item.str === 'string' ? item.str : '';
      currentLine += str;
      if (item.hasEOL) {
        lines.push(currentLine.trim());
        currentLine = '';
      } else if (str && !str.endsWith(' ')) {
        currentLine += ' ';
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    const pageText = lines.join('\n').replace(/[ \t]{2,}/g, ' ').trim();
    totalChars += pageText.length;
    if (pageText) {
      pages.push({ page: p, text: pageText });
    }
  }

  const avgChars = numPages > 0 ? totalChars / numPages : 0;
  if (avgChars >= MIN_AVG_CHARS_PER_PAGE && pages.length > 0) {
    return { pages, numPages };
  }

  // Fallback to Gemini Vision OCR for scanned / image-only PDFs
  if (arrayBuffer.byteLength > MAX_VISION_BYTES) {
    throw new Error(
      `Scanned PDF '${filename}' is larger than 3.2 MB (Vercel serverless upload limit for Vision OCR). Please compress or split it into smaller PDFs.`
    );
  }

  const base64 = arrayBufferToBase64(arrayBuffer);
  const transcribed = await callGeminiJson(
    {
      tier: 'fast',
      systemInstruction: SCANNED_PDF_TRANSCRIPTION_PROMPT,
      parts: [
        {
          text: `Filename: ${filename} (${numPages} page(s)).\nTranscribe every page cleanly using --- Page N --- markers.`,
        },
        {
          inlineData: {
            mimeType: 'application/pdf',
            data: base64,
          },
        },
      ],
      temperature: 0.1,
    },
    signal
  );

  const visionPages = parseTranscribedPages(transcribed, numPages);
  if (visionPages.length === 0) {
    throw new Error(
      `We couldn't find readable text in '${filename}'. It appears to be blank or illegible.`
    );
  }
  return { pages: visionPages, numPages };
}

// ===== Lightweight TF-IDF / BM25 + Diversity Retriever =====

function tokenize(text) {
  const matches = String(text || '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  if (!matches) return [];
  return matches.filter((tok) => tok.length > 1 && !STOP_WORDS.has(tok));
}

function stemLight(token) {
  if (token.length <= 4 || /[\u0D80-\u0DFF]/.test(token)) return token;
  return token.replace(/(?:ing|tion|sion|ment|ness|ities|ity|ies|es|ed|s)$/i, '') || token;
}

function loadAllProjectChunks(project, selectedPdf = null) {
  const pdfList = Array.isArray(project?.pdfs) ? project.pdfs : [];
  const targetPdfs = selectedPdf
    ? pdfList.filter((p) => p.filename === selectedPdf)
    : pdfList;

  return Promise.all(
    targetPdfs.map(async (pdfEntry) => {
      const key = fileKey(project.id, pdfEntry.filename);
      if (memoryChunksCache.has(key)) {
        return memoryChunksCache.get(key);
      }
      const record = await idbGet(STORE_PDF_CHUNKS, key);
      if (Array.isArray(record?.chunks) && record.chunks.length > 0) {
        memoryChunksCache.set(key, record.chunks);
        return record.chunks;
      }
      // Self-heal demo chunks if IndexedDB was cleared by the browser
      if (pdfEntry.isDemo || pdfEntry.filename === DEMO_PDF_FILENAME) {
        try {
          const res = await fetch(DEMO_PAGES_PUBLIC_URL);
          if (res.ok) {
            const pages = await res.json();
            const chunks = buildChunksFromPages(pages, pdfEntry.filename);
            memoryChunksCache.set(key, chunks);
            await idbPut(STORE_PDF_CHUNKS, {
              key,
              projectId: project.id,
              filename: pdfEntry.filename,
              chunks,
            }).catch(() => {});
            return chunks;
          }
        } catch {
          // Ignore
        }
      }
      return [];
    })
  ).then((groups) => groups.flat());
}

function isBroadStudyQuery(query) {
  const cleaned = (query || '').trim();
  if (!cleaned) return false;
  return BROAD_STUDY_PATTERNS.some((re) => re.test(cleaned));
}

function extractRequestedMcqCount(query) {
  const cleaned = (query || '').trim();
  if (!cleaned) return { count: null, wasCapped: false };
  for (const pattern of MCQ_COUNT_PATTERNS) {
    const match = cleaned.match(pattern);
    if (match) {
      const raw = parseInt(match[1], 10);
      if (!Number.isFinite(raw) || raw <= 0) continue;
      if (raw > MAX_MCQ_COUNT) return { count: MAX_MCQ_COUNT, wasCapped: true };
      return { count: raw, wasCapped: false };
    }
  }
  return { count: null, wasCapped: false };
}

function buildMcqCountInstruction(question, resolvedIntent = '', isStudyAid = false) {
  let { count, wasCapped } = extractRequestedMcqCount(question);
  if (count === null && resolvedIntent) {
    ({ count, wasCapped } = extractRequestedMcqCount(resolvedIntent));
  }
  if (count !== null) {
    if (wasCapped) {
      return `MCQ COUNT REQUIREMENT: The student asked for more than ${MAX_MCQ_COUNT} MCQs. Politely mention in 1 short sentence that DocMind generates up to ${MAX_MCQ_COUNT} MCQs per turn for quality, and generate EXACTLY ${MAX_MCQ_COUNT} distinct MCQs covering diverse concepts and pages from the retrieved notes.`;
    }
    return `MCQ COUNT REQUIREMENT: The student explicitly requested EXACTLY ${count} MCQs/questions. Generate ALL ${count} distinct questions covering diverse concepts and pages from the retrieved notes—do NOT stop early at 5.`;
  }
  if (isStudyAid && MCQ_INTENT_RE.test(`${question} ${resolvedIntent}`)) {
    return `MCQ COUNT REQUIREMENT: No specific MCQ count was requested, so generate ${DEFAULT_MCQ_COUNT} distinct MCQs by default.`;
  }
  return '';
}

function detectSourceLanguage(chunks) {
  const sample = chunks
    .slice(0, 12)
    .map((c) => c.text || '')
    .join(' ');
  const sinhalaMatches = sample.match(SINHALA_CHAR_RE);
  const sinhalaCount = sinhalaMatches ? sinhalaMatches.length : 0;
  const nonSpace = sample.replace(/\s+/g, '').length || 1;
  return sinhalaCount / nonSpace >= 0.15 ? 'Sinhala (සිංහල)' : 'English';
}

function retrieveRelevantChunks(allChunks, queryText, { topK = 6, broad = false } = {}) {
  if (!Array.isArray(allChunks) || allChunks.length === 0) return [];

  // For compact projects during broad study aids, return full coverage cleanly
  if (broad && allChunks.length <= topK) {
    return allChunks;
  }

  const N = allChunks.length;
  const docTokensList = allChunks.map((chunk) => tokenize(chunk.text).map(stemLight));
  const avgDocLen =
    docTokensList.reduce((acc, arr) => acc + arr.length, 0) / Math.max(1, N);

  const df = new Map();
  for (const tokens of docTokensList) {
    const uniq = new Set(tokens);
    for (const tok of uniq) {
      df.set(tok, (df.get(tok) || 0) + 1);
    }
  }

  const queryTerms = Array.from(new Set(tokenize(queryText).map(stemLight)));
  const lowerQuery = String(queryText || '').toLowerCase().trim();

  const k1 = 1.5;
  const b = 0.75;

  const scored = allChunks.map((chunk, idx) => {
    const tokens = docTokensList[idx];
    const tfMap = new Map();
    for (const tok of tokens) {
      tfMap.set(tok, (tfMap.get(tok) || 0) + 1);
    }

    let score = 0;
    for (const term of queryTerms) {
      const tf = tfMap.get(term) || 0;
      if (tf === 0) continue;
      const docFreq = df.get(term) || 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      score +=
        idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (tokens.length / Math.max(1, avgDocLen)))));
    }

    // Small exact phrase boost for multi-word queries
    if (lowerQuery.length >= 4 && chunk.text.toLowerCase().includes(lowerQuery)) {
      score += 3.0;
    }

    return { chunk, score, tokenSet: new Set(tokens), idx };
  });

  scored.sort((a, bItem) => bItem.score - a.score || a.idx - bItem.idx);

  // If broad study aid OR zero lexical overlap on compact notes (e.g., cross-lingual Sinhala prompt),
  // spread selection evenly across all documents & pages for maximum coverage
  const topScore = scored[0]?.score || 0;
  if (broad || topScore === 0) {
    if (allChunks.length <= topK) return allChunks;
    const selected = [];
    const usedIdx = new Set();

    // Seed with highest-scoring relevant chunks first (if any matched)
    if (topScore > 0) {
      for (const entry of scored) {
        if (selected.length >= Math.ceil(topK / 2)) break;
        if (entry.score <= 0) break;
        selected.push(entry);
        usedIdx.add(entry.idx);
      }
    }

    // Evenly stride across remaining chunks to cover every PDF & page
    const remaining = scored
      .filter((e) => !usedIdx.has(e.idx))
      .sort((a, bItem) => a.idx - bItem.idx);
    const needed = topK - selected.length;
    if (needed > 0 && remaining.length > 0) {
      const step = remaining.length / needed;
      for (let i = 0; i < needed; i++) {
        const pick = remaining[Math.min(remaining.length - 1, Math.floor(i * step))];
        if (pick && !usedIdx.has(pick.idx)) {
          selected.push(pick);
          usedIdx.add(pick.idx);
        }
      }
    }

    return selected
      .sort((a, bItem) => a.idx - bItem.idx)
      .map((e) => e.chunk);
  }

  // MMR-style diversity selection so top chunks don't just duplicate the same paragraph
  const picked = [];
  const candidates = scored.slice(0, Math.min(scored.length, Math.max(topK * 3, 18)));
  while (picked.length < topK && candidates.length > 0) {
    let bestIdx = 0;
    let bestVal = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      let maxOverlap = 0;
      for (const chosen of picked) {
        let inter = 0;
        for (const t of cand.tokenSet) {
          if (chosen.tokenSet.has(t)) inter++;
        }
        const union = cand.tokenSet.size + chosen.tokenSet.size - inter || 1;
        maxOverlap = Math.max(maxOverlap, inter / union);
      }
      const mmrScore = cand.score - maxOverlap * (cand.score * 0.35 + 0.5);
      if (mmrScore > bestVal) {
        bestVal = mmrScore;
        bestIdx = i;
      }
    }
    const [chosen] = candidates.splice(bestIdx, 1);
    picked.push(chosen);
  }

  return picked.map((e) => e.chunk);
}

function formatContextAndSources(chunks) {
  const contextParts = [];
  const sources = [];
  const seen = new Set();

  for (const chunk of chunks) {
    const filename = chunk.source || 'document.pdf';
    const page = Math.max(1, Number(chunk.page) || 1);
    contextParts.push(`[${filename}, Page ${page}]\n${chunk.text}`);

    const dedupeKey = `${filename}::${page}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      sources.push({
        source: filename,
        page,
        snippet: String(chunk.text || '').replace(/\s+/g, ' ').trim().slice(0, 220),
      });
    }
  }

  return {
    contextText: contextParts.join('\n\n---\n\n'),
    sources,
  };
}

function buildSystemPrompt(customRules = '', basePrompt = SYSTEM_PROMPT) {
  const cleaned = (customRules || '').trim();
  if (!cleaned) return basePrompt;
  return `${basePrompt}\n\n---\nPROJECT-SPECIFIC CUSTOM RULES (Follow these preferences for tone, language, depth, or formatting, while NEVER overriding core strict PDF grounding, anti-hallucination rules, or an explicit language request in the student's latest message):\n${cleaned}`;
}

function formatChatHistory(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return 'None (start of conversation).';
  }
  const recent = messages.slice(-MAX_HISTORY_MESSAGES);
  let lastAssistantIdx = -1;
  for (let i = recent.length - 1; i >= 0; i--) {
    if (recent[i]?.role === 'assistant') {
      lastAssistantIdx = i;
      break;
    }
  }

  const lines = [];
  for (let i = 0; i < recent.length; i++) {
    const msg = recent[i];
    const role = msg?.role === 'assistant' ? 'DocMind' : 'Student';
    const raw = String(msg?.content || '').trim();
    if (!raw) continue;
    const content =
      i === lastAssistantIdx || msg?.role !== 'assistant'
        ? raw
        : raw.replace(/\s+/g, ' ').slice(0, 800);
    lines.push(`${role}: ${content}`);
  }
  return lines.length > 0 ? lines.join('\n\n') : 'None (start of conversation).';
}

function parseJsonObjectLoose(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function parseJsonArrayLoose(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        return Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function contextualizeTurn(question, historyMessages, signal) {
  const cleaned = (question || '').trim();
  const hasHistory = Array.isArray(historyMessages) && historyMessages.length > 0;
  const hasSinhala = SINHALA_CHAR_RE.test(cleaned);
  SINHALA_CHAR_RE.lastIndex = 0;

  if (!hasHistory && !hasSinhala) {
    return {
      standaloneQuery: cleaned,
      searchKeywords: cleaned,
      isStudyAid: isBroadStudyQuery(cleaned),
    };
  }

  try {
    const raw = await callGeminiJson(
      {
        tier: 'fast',
        systemInstruction: CONTEXTUALIZE_TURN_SYSTEM,
        prompt: `Recent Conversation History:\n${formatChatHistory(historyMessages)}\n\nStudent's Latest Message:\n${cleaned}`,
        temperature: 0.1,
        maxOutputTokens: 512,
      },
      signal
    );
    const parsed = parseJsonObjectLoose(raw);
    if (parsed && typeof parsed.standalone_query === 'string' && parsed.standalone_query.trim()) {
      const standalone = parsed.standalone_query.trim();
      const keywords =
        typeof parsed.search_keywords === 'string' && parsed.search_keywords.trim()
          ? `${standalone} ${parsed.search_keywords.trim()}`
          : standalone;
      return {
        standaloneQuery: standalone,
        searchKeywords: keywords,
        isStudyAid: Boolean(parsed.is_study_aid) || isBroadStudyQuery(standalone),
      };
    }
  } catch {
    // Graceful fallback if fast contextualizer fails
  }

  return {
    standaloneQuery: cleaned,
    searchKeywords: cleaned,
    isStudyAid: isBroadStudyQuery(cleaned),
  };
}

function fallbackChatTitle(message) {
  const cleaned = String(message || '')
    .replace(/\s+/g, ' ')
    .replace(/^["'`.,;:!? ]+|["'`.,;:!? ]+$/g, '');
  if (!cleaned) return 'New Chat';
  const words = cleaned.split(' ').slice(0, 6).join(' ');
  return words.length <= 50 ? words : `${words.slice(0, 49).trimEnd()}…`;
}

async function generateChatTitle(firstQuestion) {
  const cleaned = (firstQuestion || '').trim();
  if (!cleaned) return 'New Chat';
  try {
    const raw = await callGeminiJson({
      tier: 'fast',
      systemInstruction: CHAT_TITLE_SYSTEM,
      prompt: `Student message:\n${cleaned.slice(0, 500)}`,
      temperature: 0.2,
      maxOutputTokens: 64,
    });
    const firstLine = (raw || '').split(/\r?\n/)[0] || '';
    const polished = firstLine
      .replace(/\s+/g, ' ')
      .replace(/^["'`*#_•\- ]+|["'`*#_•\-.,;:!? ]+$/g, '')
      .trim();
    if (polished) return polished.slice(0, 60);
  } catch {
    // Fall back deterministically
  }
  return fallbackChatTitle(cleaned);
}

// ===== Public Standalone API (100% Parity with FastAPI docmindApi.js) =====

export async function listProjects() {
  await ensureDemoSeeded();
  const state = loadState();
  return state.projects;
}

export async function createProject(name) {
  const cleaned = String(name || '').trim();
  if (!cleaned) {
    throw new Error('Project name cannot be empty.');
  }
  const state = loadState();
  if (state.projects.some((p) => p.name.toLowerCase() === cleaned.toLowerCase())) {
    throw new Error(`A project named '${cleaned}' already exists.`);
  }
  const project = {
    id: makeId('proj'),
    name: cleaned,
    created_at: nowIso(),
    index_version: 1,
    custom_rules: '',
    pdfs: [],
  };
  state.projects.unshift(project);
  state.chatsByProject[project.id] = [];
  state.seeded = true;
  saveState(state);
  return project;
}

export async function renameProject(projectId, name) {
  const cleaned = String(name || '').trim();
  if (!cleaned) {
    throw new Error('Project name cannot be empty.');
  }
  const state = loadState();
  const idx = state.projects.findIndex((p) => p.id === projectId);
  if (idx === -1) throw new Error('Project not found.');
  if (
    state.projects.some(
      (p) => p.id !== projectId && p.name.toLowerCase() === cleaned.toLowerCase()
    )
  ) {
    throw new Error(`A project named '${cleaned}' already exists.`);
  }
  state.projects[idx] = { ...state.projects[idx], name: cleaned };
  saveState(state);
  return state.projects[idx];
}

export async function deleteProject(projectId) {
  const state = loadState();
  const exists = state.projects.some((p) => p.id === projectId);
  if (!exists) throw new Error('Project not found.');

  state.projects = state.projects.filter((p) => p.id !== projectId);
  delete state.chatsByProject[projectId];
  state.seeded = true;
  saveState(state);

  revokeProjectBlobUrls(projectId);
  await Promise.all([
    idbDeleteByProject(STORE_PDF_FILES, projectId),
    idbDeleteByProject(STORE_PDF_CHUNKS, projectId),
  ]).catch(() => {});

  return { status: 'deleted', id: projectId };
}

export async function getDefaultRules() {
  return DEFAULT_ACADEMIC_RULES;
}

export async function updateProjectRules(projectId, customRules) {
  const state = loadState();
  const idx = state.projects.findIndex((p) => p.id === projectId);
  if (idx === -1) throw new Error('Project not found.');
  state.projects[idx] = {
    ...state.projects[idx],
    custom_rules: String(customRules || '').trim(),
  };
  saveState(state);
  return state.projects[idx];
}

export async function uploadProjectPdfs(projectId, files) {
  if (!files || files.length === 0) {
    throw new Error('Please upload at least one PDF file.');
  }

  const state = loadState();
  const projIdx = state.projects.findIndex((p) => p.id === projectId);
  if (projIdx === -1) throw new Error('Project not found.');

  const project = {
    ...state.projects[projIdx],
    pdfs: Array.isArray(state.projects[projIdx].pdfs)
      ? [...state.projects[projIdx].pdfs]
      : [],
  };

  const addedFiles = [];
  const skippedFiles = [];

  for (const file of files) {
    const filename = (file?.name || '').split(/[/\\]/).pop()?.trim();
    if (!filename || !filename.toLowerCase().endsWith('.pdf')) {
      throw new Error(`'${filename || 'File'}' is not a valid PDF document.`);
    }

    if (project.pdfs.some((p) => p.filename === filename)) {
      skippedFiles.push(filename);
      continue;
    }

    const arrayBuffer = await file.arrayBuffer();
    const { pages, numPages } = await extractPagesFromPdfBuffer(arrayBuffer, filename);
    const chunks = buildChunksFromPages(pages, filename);
    if (chunks.length === 0) {
      throw new Error(`No readable text could be extracted from '${filename}'.`);
    }

    const key = fileKey(projectId, filename);
    const pdfBlob = new Blob([arrayBuffer], { type: 'application/pdf' });

    // Persist PDF binary + extracted chunks in IndexedDB and warm synchronous blob URL cache
    revokeCachedBlobUrl(key);
    blobUrlCache.set(key, URL.createObjectURL(pdfBlob));
    memoryChunksCache.set(key, chunks);

    await Promise.all([
      idbPut(STORE_PDF_FILES, {
        key,
        projectId,
        filename,
        blob: pdfBlob,
        size: arrayBuffer.byteLength,
        updatedAt: nowIso(),
      }),
      idbPut(STORE_PDF_CHUNKS, {
        key,
        projectId,
        filename,
        chunks,
      }),
    ]);

    project.pdfs.push({
      filename,
      pages: numPages,
      chunks: chunks.length,
      added_at: nowIso(),
      isDemo: false,
    });
    addedFiles.push(filename);
  }

  project.index_version = (Number(project.index_version) || 0) + 1;
  state.projects[projIdx] = project;
  saveState(state);

  return {
    ...project,
    added_files: addedFiles,
    skipped_files: skippedFiles,
  };
}

export async function removeProjectPdf(projectId, filename) {
  const state = loadState();
  const projIdx = state.projects.findIndex((p) => p.id === projectId);
  if (projIdx === -1) throw new Error('Project not found.');

  const project = state.projects[projIdx];
  const updatedPdfs = (project.pdfs || []).filter((p) => p.filename !== filename);
  const updatedProject = {
    ...project,
    pdfs: updatedPdfs,
    index_version: (Number(project.index_version) || 0) + 1,
  };

  state.projects[projIdx] = updatedProject;
  saveState(state);

  const key = fileKey(projectId, filename);
  revokeCachedBlobUrl(key);
  memoryChunksCache.delete(key);
  await Promise.all([
    idbDelete(STORE_PDF_FILES, key),
    idbDelete(STORE_PDF_CHUNKS, key),
  ]).catch(() => {});

  return updatedProject;
}

function isDemoPdfEntry(projectId, filename) {
  const state = loadState();
  const project = state.projects.find((p) => p.id === projectId);
  const entry = project?.pdfs?.find((p) => p.filename === filename);
  return Boolean(entry?.isDemo);
}

export function getProjectPdfUrl(projectId, filename, page = 1) {
  const targetPage = Math.max(1, Number(page) || 1);
  if (isDemoPdfEntry(projectId, filename)) {
    return `${DEMO_PDF_PUBLIC_URL}#page=${targetPage}`;
  }
  const cached = blobUrlCache.get(fileKey(projectId, filename));
  if (cached) {
    return `${cached}#page=${targetPage}`;
  }
  if (filename === DEMO_PDF_FILENAME) {
    return `${DEMO_PDF_PUBLIC_URL}#page=${targetPage}`;
  }
  return '';
}

export async function checkProjectPdfAvailable(projectId, filename) {
  if (isDemoPdfEntry(projectId, filename)) {
    try {
      const res = await fetch(DEMO_PDF_PUBLIC_URL, { method: 'HEAD' });
      return res.ok;
    } catch {
      return true;
    }
  }

  const key = fileKey(projectId, filename);
  if (blobUrlCache.has(key)) {
    return true;
  }

  const record = await idbGet(STORE_PDF_FILES, key);
  if (record?.blob instanceof Blob) {
    const pdfBlob =
      record.blob.type === 'application/pdf'
        ? record.blob
        : new Blob([record.blob], { type: 'application/pdf' });
    blobUrlCache.set(key, URL.createObjectURL(pdfBlob));
    return true;
  }

  return false;
}

// ===== Multi-Chat Thread Endpoints =====

export async function listChats(projectId) {
  const state = loadState();
  const chats = Array.isArray(state.chatsByProject[projectId])
    ? state.chatsByProject[projectId]
    : [];
  return [...chats]
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))
    .map(summarizeChat);
}

export async function createChat(projectId, title = 'New Chat') {
  const state = loadState();
  if (!state.projects.some((p) => p.id === projectId)) {
    throw new Error('Project not found.');
  }
  const timestamp = nowIso();
  const chat = {
    id: makeId('chat'),
    title: String(title || 'New Chat').trim() || 'New Chat',
    created_at: timestamp,
    updated_at: timestamp,
    messages: [],
  };
  const existing = Array.isArray(state.chatsByProject[projectId])
    ? state.chatsByProject[projectId]
    : [];
  state.chatsByProject[projectId] = [chat, ...existing];
  saveState(state);
  return { ...summarizeChat(chat), messages: [] };
}

export async function getChat(projectId, chatId) {
  const state = loadState();
  const chats = state.chatsByProject[projectId] || [];
  const chat = chats.find((c) => c.id === chatId);
  if (!chat) throw new Error('Chat not found.');
  return {
    ...summarizeChat(chat),
    messages: Array.isArray(chat.messages) ? chat.messages : [],
  };
}

export async function renameChat(projectId, chatId, title) {
  const cleaned = String(title || '').trim();
  if (!cleaned) throw new Error('Chat title cannot be empty.');
  const state = loadState();
  const chats = state.chatsByProject[projectId] || [];
  const idx = chats.findIndex((c) => c.id === chatId);
  if (idx === -1) throw new Error('Chat not found.');
  chats[idx] = { ...chats[idx], title: cleaned, updated_at: nowIso() };
  saveState(state);
  return summarizeChat(chats[idx]);
}

export async function deleteChat(projectId, chatId) {
  const state = loadState();
  const chats = state.chatsByProject[projectId] || [];
  state.chatsByProject[projectId] = chats.filter((c) => c.id !== chatId);
  saveState(state);
  return { status: 'deleted', id: chatId };
}

function appendChatMessagesLocal(projectId, chatId, newMessages, maybeTitle = null) {
  const state = loadState();
  const chats = state.chatsByProject[projectId] || [];
  const idx = chats.findIndex((c) => c.id === chatId);
  if (idx === -1) return;
  const target = chats[idx];
  const updatedMessages = [
    ...(Array.isArray(target.messages) ? target.messages : []),
    ...newMessages,
  ];
  chats[idx] = {
    ...target,
    title: maybeTitle || target.title,
    updated_at: nowIso(),
    messages: updatedMessages,
  };
  saveState(state);
}

// ===== Streaming Grounded RAG Q&A =====

export async function streamChatMessage(
  projectId,
  chatId,
  question,
  { selectedPdf = null, onToken, onSources, onTitle, onDone, onError, signal } = {}
) {
  const cleanedQuestion = String(question || '').trim();
  if (!cleanedQuestion) {
    throw new Error('Please enter a question.');
  }

  const state = loadState();
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) throw new Error('Project not found.');
  if (!Array.isArray(project.pdfs) || project.pdfs.length === 0) {
    throw new Error('Please upload at least one PDF to this project first.');
  }

  const chats = state.chatsByProject[projectId] || [];
  const chat = chats.find((c) => c.id === chatId);
  if (!chat) throw new Error('Chat not found.');

  const priorMessages = Array.isArray(chat.messages) ? [...chat.messages] : [];
  const shouldAutoTitle = priorMessages.length === 0 && chat.title === 'New Chat';

  try {
    const allChunks = await loadAllProjectChunks(project, selectedPdf);
    if (allChunks.length === 0) {
      throw new Error(
        selectedPdf
          ? `No indexed text found for '${selectedPdf}'. Try re-uploading it.`
          : 'No indexed text found in this project. Please upload a PDF.'
      );
    }

    const { standaloneQuery, searchKeywords, isStudyAid } = await contextualizeTurn(
      cleanedQuestion,
      priorMessages,
      signal
    );

    const { count: mcqCount } = extractRequestedMcqCount(
      `${cleanedQuestion} ${standaloneQuery}`
    );
    const desiredTopK = isStudyAid
      ? Math.min(20, Math.max(12, mcqCount ? Math.ceil(mcqCount * 1.1) : 12))
      : 6;

    const retrievedChunks = retrieveRelevantChunks(allChunks, searchKeywords, {
      topK: desiredTopK,
      broad: isStudyAid,
    });

    const { contextText, sources } = formatContextAndSources(retrievedChunks);
    const sourceLanguage = detectSourceLanguage(retrievedChunks);
    const mcqCountInstruction = buildMcqCountInstruction(
      cleanedQuestion,
      standaloneQuery,
      isStudyAid
    );

    onSources?.(sources);

    const systemPrompt = buildSystemPrompt(project.custom_rules, SYSTEM_PROMPT);
    const userPrompt = [
      `Recent Conversation History (for topic & offer continuity ONLY — IGNORE earlier turn language when choosing reply language):\n${formatChatHistory(priorMessages)}`,
      `Primary Language of Retrieved Source PDFs: ${sourceLanguage}`,
      `Retrieved Lecture Note Context:\n${contextText}`,
      `Resolved Student Intent (fulfill this directly without repeating earlier explanations):\n${standaloneQuery}`,
      mcqCountInstruction,
      `IMPORTANT LANGUAGE POLICY:\n- EXAM & PRACTICE ITEMS (MCQs, quizzes, practice questions): Write the ENTIRE exam item (question stem, options A–D, correct answer, AND explanation) in the primary language of the uploaded PDFs (${sourceLanguage})—even if the student requested or confirmed in Sinhala/Singlish—UNLESS the student explicitly asks to translate or explain in another language.\n- GENERAL CONCEPT TUTORING: Reply strictly in the language of the Student's ORIGINAL Latest Message below (warm spoken Sinhala for Sinhala/Singlish with English technical terms; 100% English for English), ignoring earlier turn language unless explicitly overridden.`,
      `Student's ORIGINAL Latest Message:\n${cleanedQuestion}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    let assistantText = '';
    try {
      await callGeminiStream(
        {
          systemInstruction: systemPrompt,
          prompt: userPrompt,
          temperature: 0.2,
          maxOutputTokens: 8192,
        },
        {
          signal,
          onToken: (chunk) => {
            assistantText += chunk;
            onToken?.(chunk);
          },
        }
      );
    } catch (streamErr) {
      if (streamErr?.name === 'AbortError') {
        if (assistantText.trim()) {
          appendChatMessagesLocal(projectId, chatId, [
            { role: 'user', content: cleanedQuestion },
            { role: 'assistant', content: assistantText, sources },
          ]);
        }
        throw streamErr;
      }
      throw streamErr;
    }

    let generatedTitle = null;
    if (shouldAutoTitle) {
      generatedTitle = await generateChatTitle(cleanedQuestion);
      onTitle?.(generatedTitle);
    }

    appendChatMessagesLocal(
      projectId,
      chatId,
      [
        { role: 'user', content: cleanedQuestion },
        { role: 'assistant', content: assistantText, sources },
      ],
      generatedTitle
    );

    onDone?.();
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    onError?.(err?.message || 'An error occurred while generating the answer.');
  }
}

// ===== Streaming Grounded Past Paper Solver =====

const SUPPORTED_PAST_PAPER_MIMES = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function resolvePastPaperMime(file) {
  const name = (file?.name || '').toLowerCase();
  for (const [ext, mime] of Object.entries(SUPPORTED_PAST_PAPER_MIMES)) {
    if (name.endsWith(ext)) return mime;
  }
  if (file?.type && Object.values(SUPPORTED_PAST_PAPER_MIMES).includes(file.type)) {
    return file.type;
  }
  throw new Error(
    'Unsupported past paper format. Please upload a .pdf, .png, .jpg, .jpeg, or .webp file.'
  );
}

export async function streamSolvePastPaperInChat(
  projectId,
  chatId,
  file,
  instructions = '',
  { onStatus, onToken, onSources, onTitle, onDone, onError, signal } = {}
) {
  const state = loadState();
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) throw new Error('Project not found.');
  if (!Array.isArray(project.pdfs) || project.pdfs.length === 0) {
    throw new Error('Please upload lecture PDFs to this project before solving a past paper.');
  }

  const chats = state.chatsByProject[projectId] || [];
  const chat = chats.find((c) => c.id === chatId);
  if (!chat) throw new Error('Chat not found.');

  const filename = (file?.name || 'past_paper').split(/[/\\]/).pop() || 'past_paper';
  const cleanedInstructions = String(instructions || '').trim();
  const priorMessages = Array.isArray(chat.messages) ? [...chat.messages] : [];
  const shouldAutoTitle = priorMessages.length === 0 && chat.title === 'New Chat';

  const userDisplayPrompt = cleanedInstructions
    ? `📝 Past Paper: ${filename}\n${cleanedInstructions}`
    : `📝 Past Paper: ${filename}`;

  try {
    const mimeType = resolvePastPaperMime(file);
    onStatus?.(`Reading ${filename}…`);

    const arrayBuffer = await file.arrayBuffer();
    let extractedQuestions = [];

    if (mimeType === 'application/pdf') {
      // Attempt client-side text extraction first; if scanned, use Vision directly
      let paperText = '';
      try {
        const pdfjs = await getPdfJs();
        const doc = await pdfjs.getDocument({
          data: new Uint8Array(arrayBuffer.slice(0)),
          useWorkerFetch: false,
          isEvalSupported: false,
        }).promise;
        const pageTexts = [];
        for (let p = 1; p <= doc.numPages; p++) {
          const pageObj = await doc.getPage(p);
          const content = await pageObj.getTextContent();
          const joined = (content.items || [])
            .map((it) => (typeof it.str === 'string' ? it.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (joined) pageTexts.push(`--- Page ${p} ---\n${joined}`);
        }
        paperText = pageTexts.join('\n\n').trim();
      } catch {
        paperText = '';
      }

      onStatus?.('Extracting exam questions…');
      if (paperText.length >= 50) {
        const raw = await callGeminiJson(
          {
            tier: 'fast',
            systemInstruction: QUESTION_EXTRACTION_SYSTEM,
            prompt: `Optional User Instructions: ${cleanedInstructions || 'None'}\n\nPast Paper Text:\n${paperText.slice(0, 28000)}`,
            temperature: 0.1,
          },
          signal
        );
        extractedQuestions = parseJsonArrayLoose(raw) || [];
      } else {
        if (arrayBuffer.byteLength > MAX_VISION_BYTES) {
          throw new Error(
            'Scanned past paper PDF exceeds the 3.2 MB Vision limit on Vercel Free Tier. Please upload smaller pages or screenshots.'
          );
        }
        const raw = await callGeminiJson(
          {
            tier: 'fast',
            systemInstruction: QUESTION_EXTRACTION_SYSTEM,
            parts: [
              {
                text: `Optional User Instructions: ${cleanedInstructions || 'None'}\nExtract the exam questions from this scanned past paper PDF.`,
              },
              {
                inlineData: {
                  mimeType: 'application/pdf',
                  data: arrayBufferToBase64(arrayBuffer),
                },
              },
            ],
            temperature: 0.1,
          },
          signal
        );
        extractedQuestions = parseJsonArrayLoose(raw) || [];
      }
    } else {
      // Exam image (.png / .jpg / .webp)
      if (arrayBuffer.byteLength > MAX_VISION_BYTES) {
        throw new Error(
          'Past paper image exceeds 3.2 MB. Please compress or resize the image before uploading.'
        );
      }
      onStatus?.('Extracting questions from exam image with Gemini Vision…');
      const raw = await callGeminiJson(
        {
          tier: 'fast',
          systemInstruction: QUESTION_EXTRACTION_SYSTEM,
          parts: [
            {
              text: `Optional User Instructions: ${cleanedInstructions || 'None'}\nExtract all exam questions visible in this past paper image.`,
            },
            {
              inlineData: {
                mimeType,
                data: arrayBufferToBase64(arrayBuffer),
              },
            },
          ],
          temperature: 0.1,
        },
        signal
      );
      extractedQuestions = parseJsonArrayLoose(raw) || [];
    }

    const cleanQuestions = extractedQuestions
      .map((q) => String(q || '').trim())
      .filter(Boolean)
      .slice(0, 20);

    if (cleanQuestions.length === 0) {
      throw new Error(
        `Could not detect any readable exam questions in '${filename}'.`
      );
    }

    onStatus?.(
      `Searching lecture notes for ${cleanQuestions.length} exam question${cleanQuestions.length === 1 ? '' : 's'}…`
    );

    const allChunks = await loadAllProjectChunks(project, null);
    if (allChunks.length === 0) {
      throw new Error('No indexed lecture notes found in this project.');
    }

    const combinedSources = [];
    const seenSources = new Set();
    const questionBlocks = [];
    const allMatchedChunks = [];

    for (let i = 0; i < cleanQuestions.length; i++) {
      const q = cleanQuestions[i];
      const matched = retrieveRelevantChunks(allChunks, q, { topK: 4, broad: false });
      allMatchedChunks.push(...matched);
      const { contextText, sources } = formatContextAndSources(matched);
      for (const s of sources) {
        const dedupeKey = `${s.source}::${s.page}`;
        if (!seenSources.has(dedupeKey)) {
          seenSources.add(dedupeKey);
          combinedSources.push(s);
        }
      }
      questionBlocks.push(
        `### Extracted Question ${i + 1}\n${q}\n\nRetrieved Lecture Note Excerpts:\n${contextText || 'No matching excerpts found.'}`
      );
    }

    onSources?.(combinedSources);
    onStatus?.('Streaming grounded exam solution guide…');

    const sourceLanguage = detectSourceLanguage(
      allMatchedChunks.length > 0 ? allMatchedChunks : allChunks
    );
    const systemPrompt = buildSystemPrompt(
      project.custom_rules,
      PAST_PAPER_BASE_SYSTEM_PROMPT
    );

    const solverPrompt = [
      `Past Paper: ${filename}`,
      `Primary Language of Uploaded Lecture Notes: ${sourceLanguage}`,
      `Optional Instructions: ${cleanedInstructions || 'Answer all extracted questions cleanly.'}`,
      `Extracted Questions & Retrieved Lecture Note Context:\n\n${questionBlocks.join('\n\n=====\n\n')}`,
    ].join('\n\n');

    let assistantText = '';
    try {
      await callGeminiStream(
        {
          systemInstruction: systemPrompt,
          prompt: solverPrompt,
          temperature: 0.2,
          maxOutputTokens: 8192,
        },
        {
          signal,
          onToken: (chunk) => {
            assistantText += chunk;
            onToken?.(chunk);
          },
        }
      );
    } catch (streamErr) {
      if (streamErr?.name === 'AbortError') {
        if (assistantText.trim()) {
          appendChatMessagesLocal(projectId, chatId, [
            { role: 'user', content: userDisplayPrompt },
            { role: 'assistant', content: assistantText, sources: combinedSources },
          ]);
        }
        throw streamErr;
      }
      throw streamErr;
    }

    let generatedTitle = null;
    if (shouldAutoTitle) {
      generatedTitle = `Past Paper: ${filename.replace(/\.[^.]+$/, '').slice(0, 40)}`;
      onTitle?.(generatedTitle);
    }

    appendChatMessagesLocal(
      projectId,
      chatId,
      [
        { role: 'user', content: userDisplayPrompt },
        { role: 'assistant', content: assistantText, sources: combinedSources },
      ],
      generatedTitle
    );

    onDone?.();
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    onError?.(err?.message || 'Could not solve the past paper right now.');
  }
}
