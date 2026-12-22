<div align="center">

<img src="frontend/public/docmind-icon.svg" alt="DocMind Logo" width="88" height="88" />

# DocMind

### AI-Powered LMS & Grounded Multi-PDF Study Assistant

*Turn lecture PDFs, scanned notes, and past papers into an interactive, citation-backed study workspace in English and Sinhala.*

<p>
  <img src="https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Tailwind_CSS_v4-0F172A?style=flat-square&logo=tailwindcss&logoColor=38BDF8" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/LangChain-1C3C3C?style=flat-square&logo=langchain&logoColor=white" alt="LangChain" />
  <img src="https://img.shields.io/badge/FAISS-0467DF?style=flat-square&logo=meta&logoColor=white" alt="FAISS" />
  <img src="https://img.shields.io/badge/Google_Gemini-4285F4?style=flat-square&logo=googlegemini&logoColor=white" alt="Google Gemini" />
  <img src="https://img.shields.io/badge/Mermaid.js-FF3670?style=flat-square&logo=mermaid&logoColor=white" alt="Mermaid.js" />
</p>

<p>
  <a href="#live-demo"><strong>Live Demo</strong> <sub>(Coming Soon · Vercel)</sub></a>
  &nbsp;&middot;&nbsp;
  <a href="#visual-showcase"><strong>Showcase</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#system-architecture"><strong>Architecture</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#developer-details--setup"><strong>Local Setup</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="https://github.com/Prabanimaheesha/pdf-rag-assistant/issues/new"><strong>Report Bug</strong></a>
</p>

</div>

---

## Visual Showcase

### Grounded Q&A with Clickable Side PDF Viewer
<div align="center">
  <img src="docs/screenshots/Gemini_Generated_Image_3af4845c2386e773%20(3).jpeg" alt="DocMind Split-Screen Grounded Q&A and Side PDF Viewer" width="100%" />
  <p><em>Every claim cites exact lecture pages as clickable pills that jump straight to the source inside a resizable NotebookLM-style PDF viewer.</em></p>
</div>

### Multi-Project LMS Study Dashboard
<div align="center">
  <img src="docs/screenshots/Gemini_Generated_Image_3af4845c2386e773%20(1).jpeg" alt="DocMind Project Home Dashboard" width="100%" />
  <p><em>Isolated subject workspaces with one-click study chips (Exam Cheat Sheet, Practice MCQs, Visual Mind Map), source filtering, and multi-chat history.</em></p>
</div>

### Feature Highlights

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/Gemini_Generated_Image_3af4845c2386e773%20(2).jpeg" alt="Interactive Active-Recall MCQ Mode" width="100%" />
      <p><strong>Interactive Active-Recall MCQs</strong><br /><sub>Clickable A–D quiz cards with instant feedback, live scoring, page citations, and targeted mistake review.</sub></p>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/Gemini_Generated_Image_1ca8f096fab16e8d.jpeg" alt="Bilingual English and Sinhala Voice Input" width="100%" />
      <p><strong>Bilingual English &amp; Sinhala Voice Input</strong><br /><sub>Free browser Web Speech API mic with live transcription and one-click switching between <code>EN</code> and <code>සිං</code>.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/Gemini_Generated_Image_3af4845c2386e773%20(4).jpeg" alt="Two-Layer Tutor Rules Modal" width="100%" />
      <p><strong>Two-Layer Per-Project Tutor Rules</strong><br /><sub>Non-negotiable anti-hallucination grounding paired with customizable tone, language, and exam-format presets.</sub></p>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/Gemini_Generated_Image_3af4845c2386e773.jpeg" alt="Create Isolated Subject Project Modal" width="100%" />
      <p><strong>Isolated Subject Workspaces</strong><br /><sub>Organize courses into dedicated projects—each with its own PDF library, FAISS index, rules, and chat threads.</sub></p>
    </td>
  </tr>
</table>

---

## Key Features

### Grounded Multi-PDF RAG & Clickable Side PDF Viewer
- **Strict Anti-Hallucination Grounding:** Answers, summaries, MCQs, and past paper solutions come strictly from the active project's PDFs—out-of-scope questions are refused cleanly instead of guessed.
- **Interactive Page Citations & Side PDF Viewer:** Inline single/multi-page pills (e.g., `[Lecture_04.pdf, p. 12]`) open a resizable split-pane PDF viewer jumped directly to the exact page.
- **Single-PDF Focus Mode:** Query across an entire course library or click any individual lecture PDF in the sidebar to restrict retrieval via metadata filtering.

### Multimodal Scanned Notes & Past Paper Solver
- **Scanned Lecture Notes Transcription:** Automatically detects image-only PDFs during ingestion and falls back to **Gemini Multimodal Vision** to transcribe slides while preserving exact page numbers.
- **Dedicated Past Paper Solver (Multi-Query RAG):** Upload a text PDF, scanned exam, or photo (`.pdf`, `.png`, `.jpg`, `.webp`) with optional instructions (e.g., *"Only Q1 & Q2"* or *"Answer in Sinhala"*). DocMind extracts each question, retrieves supporting lecture chunks per question without polluting the FAISS index, and streams an exam-ready guide.

### Bilingual English/Sinhala Voice & Tutor Rules
- **Natural Bilingual Tutoring:** Responds fluently in clear English or natural spoken Sinhala (`සිංහල`)—including romanized Singlish prompts—while preserving technical terminology and enforcing a **Source-Document Language Policy** for exam outputs.
- **Native Browser Voice Input (`EN` / `සිං`):** Zero-cost Web Speech API microphone built into the composer with real-time transcription (`en-US` & `si-LK`).
- **Two-Layer Tutor Rules:** Hardcoded academic grounding stays locked while students customize teaching style, bullet density, or default language per project.

### Active Recall MCQs & Mermaid Visual Mind Maps
- **Interactive Quiz Cards:** Automatically upgrades MCQ outputs into interactive cards with A–D selection, hidden explanations until answered, live `Score: X / N`, MMR diversity across PDFs (up to 30 questions), and a **`Review Mistakes (N)`** follow-up action.
- **Mermaid.js Mind Maps & Flowcharts:** Generates grounded visual diagrams inside a dark-themed viewer with zoom, fullscreen modal, raw code toggle, SVG download, and safe error fallback.
- **Streaming & Clean Exports:** Token-by-token SSE streaming with **Stop Generating**, one-click study action chips, raw Markdown (`.md`) download, and print-ready **Export as PDF** supporting full Sinhala Unicode glyph shaping and rendered diagrams.

---

## System Architecture

```mermaid
flowchart LR
    subgraph INGEST["1. Ingestion & Indexing"]
        direction TB
        A["PDF Upload & Scanned Notes"] --> B["pypdf + Gemini Vision OCR"]
        B --> C["Chunking (1000 / 200 Overlap)"]
        C --> D["Gemini Embeddings (001)"]
    end

    subgraph STORE["2. Isolated Workspace"]
        direction TB
        E[("Project-Isolated FAISS Index")]
        F[("Stored PDFs & Project Metadata")]
    end

    subgraph API["3. FastAPI RAG Engine"]
        direction TB
        G["Query Contextualizer (Flash-Lite)"]
        H["Filtered / MMR & Past Paper RAG"]
        I["Gemini 3.5 Flash (SSE Stream)"]
        G --> H --> I
    end

    subgraph UI["4. React 19 Study UI"]
        direction TB
        J["React 19 Chat, MCQs, Voice & Mind Maps"]
        K["Resizable Side PDF Viewer (Page Jump)"]
        J -. "Click Citation Pill" .-> K
    end

    D --> E
    A --> F
    E --> H
    I -- "Server-Sent Events" --> J
    F -- "Inline PDF Stream" --> K
```

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend UI** | React 19, Vite 6, Tailwind CSS v4, `lucide-react`, `react-markdown`, `remark-gfm`, Mermaid.js 13, Web Speech API |
| **Backend API** | FastAPI, Uvicorn (SSE Streaming), Pydantic, `python-multipart` |
| **AI & RAG Pipeline** | LangChain (`langchain-core`, `langchain-community`, `langchain-google-genai`), FAISS (`faiss-cpu`), Google Gemini (`gemini-3.5-flash`, `gemini-3.5-flash-lite`, `gemini-embedding-001`), `pypdf` |
| **Workspace & Prototype** | Local Project-Isolated FAISS + JSON Chat Persistence, Dockerfile, Legacy Streamlit UI (`app.py`) |

---

## Developer Details & Setup

<details>
<summary><strong>Project Structure</strong> — click to expand</summary>

<br />

```text
pdf-rag-assistant/
├── api.py                      # FastAPI server (REST, SSE streaming & inline PDF serving)
├── app.py                      # Legacy Streamlit prototype (optional)
├── Dockerfile                  # Backend container configuration
├── requirements.txt            # Python dependencies
├── .env.example                # Environment variable template
├── docs/
│   └── screenshots/            # Showcase screenshots for documentation
├── src/
│   ├── config.py               # Central model, chunking, retrieval & env configuration
│   ├── ingest.py               # PDF loader, scanned-PDF Gemini Vision fallback & FAISS builder
│   ├── rag_chain.py            # Retrieval, MMR diversity, contextualizer, SSE & Past Paper solver
│   └── workspace_manager.py    # Local isolated project storage, PDF persistence & multi-chat manager
└── frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js          # Dev proxy (/api -> http://127.0.0.1:8000)
    ├── public/                 # Official DocMind SVG icon & brand logo
    └── src/
        ├── App.jsx             # Main workspace state, SSE streaming & split PDF viewer layout
        ├── api/docmindApi.js   # REST + SSE client & user-friendly error sanitization
        ├── components/         # Sidebar, ProjectHome, ChatComposer, MessageItem, InteractiveMcqQuiz, MermaidDiagram, PdfViewerPanel, Modals
        └── utils/              # Citation parser, MCQ parser, Mermaid sanitizer, PDF/Markdown export
```

> Local workspaces (`vectorstore/projects/`), uploaded PDFs, FAISS indexes, and chat histories remain private on your machine and are excluded via `.gitignore`.

</details>

<details>
<summary><strong>Local Setup & Development Instructions</strong> — click to expand</summary>

<br />

### Prerequisites
- **Python 3.10+**
- **Node.js 18+** and **npm**
- A **Google Gemini API Key** from [Google AI Studio](https://aistudio.google.com/apikey)

### 1. Clone & Configure Environment
```bash
git clone https://github.com/Prabanimaheesha/pdf-rag-assistant.git
cd pdf-rag-assistant
```

Copy `.env.example` to `.env` and add your Gemini API key:

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

**macOS / Linux:**
```bash
cp .env.example .env
```

Update `.env`:
```dotenv
GOOGLE_API_KEY=your_gemini_api_key_here
```

### 2. Start the Backend (FastAPI)

**Windows (PowerShell):**
```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn api:app --reload --port 8000
```

**macOS / Linux:**
```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
uvicorn api:app --reload --port 8000
```

### 3. Start the Frontend (React + Vite)
In a second terminal:
```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** in your browser *(Chrome or Edge recommended for native voice input and built-in PDF page rendering)*.

</details>

---

## Live Demo

> **Deployment Status:** Live frontend deployment on **Vercel** + hosted FastAPI backend is **Coming Soon**. Stay tuned or run DocMind locally in under 2 minutes using the setup guide above.

---

## License

This project is open source and available for educational and portfolio use.
