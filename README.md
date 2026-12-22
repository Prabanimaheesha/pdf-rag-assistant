<div align="center">

<img src="frontend/public/docmind-icon.svg" alt="DocMind Logo" width="88" height="88" />

# DocMind

### AI-Powered LMS & PDF Study Assistant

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
  <a href="#system-architecture"><strong>Architecture</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#developer-details--setup"><strong>Local Setup</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="https://github.com/Prabanimaheesha/pdf-rag-assistant/issues/new"><strong>Report Bug</strong></a>
</p>

</div>

---

## Visual Showcase

### 1. Multi-Project LMS Study Dashboard
<img src="docs/screenshots/01-lms-dashboard.jpeg" alt="Multi-Project LMS Study Dashboard" width="100%" />

Organize courses into isolated subject workspaces with one-click study chips (`Exam Cheat Sheet`, `10 Practice MCQs`, `Key Definitions`, `Key Exam Topics`, `Visual Mind Map`), single-PDF search/filtering, and persistent multi-chat history.

---

### 2. Two-Layer Tutor Rules
<img src="docs/screenshots/02-tutor-rules.jpeg" alt="Two-Layer Tutor Rules" width="100%" />

Non-negotiable academic PDF grounding stays locked at all times to prevent hallucinations, while per-project custom rules let you tailor tone, language defaults, and exam-format presets for each subject.

---

### 3. Project & Workspace Creation
<img src="docs/screenshots/03-create-project.jpeg" alt="Project and Workspace Creation" width="100%" />

Spin up dedicated subject folders in seconds—keeping each course's uploaded PDFs, FAISS vector index, tutor rules, and conversation threads cleanly isolated from one another.

---

### 4. Bilingual English & Sinhala Voice Input
<img src="docs/screenshots/04-bilingual-voice.jpeg" alt="Bilingual English and Sinhala Voice Input" width="100%" />

Ask questions hands-free with built-in browser Web Speech API voice input supporting live transcription and one-click switching between English (`en-US`) and Sinhala (`si-LK`).

---

### 5. Interactive Active-Recall MCQs
<img src="docs/screenshots/05-interactive-mcq.jpeg" alt="Interactive Active-Recall MCQs" width="100%" />

Generated quizzes automatically upgrade into clickable A–D active-recall cards with instant green/rose feedback, hidden-until-answered explanations, live score tracking, and clickable page citation pills.

---

### 6. Grounded Q&A with Clickable Side PDF Viewer
<img src="docs/screenshots/06-side-pdf-viewer.jpeg" alt="Grounded Q&A with Clickable Side PDF Viewer" width="100%" />

Every grounded claim displays interactive inline page citations (e.g., `p. 12`) that open the resizable NotebookLM-style split-pane PDF viewer and jump straight to the exact source page for instant verification.

---

## Key Capabilities

- **Grounded Multi-PDF RAG & Side PDF Viewer:** Strict anti-hallucination retrieval across all course PDFs or a single focused document, paired with clickable page-level citation pills.
- **Multimodal Scanned Notes & Past Paper Solver:** Automatic **Gemini Vision** fallback transcribes scanned/image-only lecture PDFs with page boundaries intact, while the dedicated **Past Paper Solver** answers uploaded exam PDFs/photos via multi-query RAG without polluting your FAISS index.
- **Bilingual Tutoring & Voice (`EN` / `සිං`):** Fluent English, natural spoken Sinhala (`සිංහල`), and romanized Singlish support with Source-Document Language Policy, native voice input, and two-layer Tutor Rules.
- **Active Recall, Mermaid Mind Maps & Exports:** Interactive MCQ cards (up to 30 questions with MMR diversity and `Review Mistakes`), zoomable Mermaid.js mind maps/flowcharts, SSE token streaming with Stop Generating, and Sinhala-safe PDF/Markdown exports.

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
| **Storage & Tooling** | Local Project-Isolated FAISS + JSON Chat Persistence, Dockerfile, Legacy Streamlit UI (`app.py`) |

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
│   └── screenshots/            # Full-width showcase screenshots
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

> > **Live Demo:** [🚀 Try DocMind Live on Vercel](https://pdf-rag-assistant-ivory.vercel.app) — Deployed as a standalone web app on Vercel. You can also run the full local FastAPI + FAISS setup in under 2 minutes using the guide above.

---

## License

This project is open source and available for educational and portfolio use.
