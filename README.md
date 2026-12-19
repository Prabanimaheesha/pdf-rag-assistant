# DocMind — AI-Powered LMS & PDF Study Assistant

**DocMind** is a full-stack Retrieval-Augmented Generation (RAG) study workspace built for university students and self-learners. Upload your lecture PDFs (including scanned notes), organize subjects into isolated projects, ask questions in **English or Sinhala**, practice with interactive active-recall MCQs, solve past papers strictly from your lecture notes, and generate visual Mermaid mind maps & flowcharts—all backed by clickable page-level citations and an embedded NotebookLM-style PDF viewer.

---

## Key Features

### Grounded Multi-PDF RAG & Citation Verification
- **Strict Anti-Hallucination Grounding:** Every answer, summary, MCQ, and past paper solution is derived strictly from the active project's uploaded PDFs. Out-of-scope questions are refused clearly instead of hallucinated.
- **Clickable Single & Multi-Page Citations + Side PDF Viewer:** Inline citations (e.g., `[Lecture_04.pdf, Page 12, 18]`) and collapsible source cards render as interactive cyan pills that open a resizable NotebookLM-style side PDF viewer jumped straight to the exact page.
- **Single-PDF Metadata Filtering:** Query across all uploaded lecture notes in a project or click any individual PDF in the sidebar to focus retrieval strictly on that single document.

### Multimodal Vision (Scanned Notes & Past Paper Solver)
- **Scanned Lecture Notes Support:** Automatically detects image-only / scanned PDFs during ingestion and falls back to Google Gemini Multimodal Vision to transcribe pages with page boundaries preserved before indexing into FAISS.
- **Dedicated Past Paper Solver (Multi-Query RAG):** Upload a text PDF, scanned PDF, or exam photo (`.pdf`, `.png`, `.jpg`, `.jpeg`, `.webp`) with optional instructions (e.g., *"Only Question 1 & 2"* or *"Answer in Sinhala"*). DocMind extracts each question, searches your project's lecture notes per question without polluting your FAISS index, and streams a grounded exam-ready solution guide.

### Bilingual Tutoring & Source-Document Language Policy
- **Friendly English & Natural Spoken Sinhala:** Responds in clear, approachable English or natural spoken Sinhala Unicode (`සිංහල`)—including when students type in romanized Singlish—while keeping technical terms accurate.
- **Source-Document Language Policy:** Exam items (MCQs, quizzes, past paper solutions, and visual diagrams) automatically match the primary language of the uploaded lecture PDFs unless explicitly overridden by the student.
- **Semantic Follow-Up Contextualization:** Understands natural conversational follow-ups across English, Sinhala, and Singlish without repeating prior explanations.

### Active Recall, Visual Diagrams & Student Productivity
- **Interactive MCQ Mode (Active Recall):** Completed MCQ responses upgrade automatically into interactive quiz cards with clickable A–D options, instant green/rose feedback, hidden explanations until answered/revealed, live `Score: X / N` tracking, flexible user-requested question counts (default 5, up to 30 with MMR diversity across PDFs), and a **`Review Mistakes (N)`** button that asks DocMind to break down only the questions you missed.
- **Auto Visual Mind Maps & Flowcharts (Mermaid.js):** Generates grounded `mindmap` and `flowchart` diagrams with a dark-themed interactive viewer featuring zoom controls, fullscreen modal, raw source toggle, SVG download, safe error fallback, and print-friendly PDF export.
- **One-Click Study Action Chips:** Launch `Exam Cheat Sheet`, `10 Practice MCQs`, `Key Definitions`, `Key Exam Topics`, or `Visual Mind Map` in one click from the project home screen.
- **Free Browser Voice Input (`EN` / `සිං`):** Native Web Speech API microphone button inside the chat composer with live real-time transcription and one-click switching between English (`en-US`) and Sinhala (`si-LK`).
- **Live Streaming, Stop Generating & Clean Exports:** Token-by-token SSE streaming with an instant **Stop Generating** control, copy-to-clipboard, raw Markdown (`.md`) download, and white-paper academic **Export as PDF** preserving full English + Sinhala Unicode glyph shaping and rendered Mermaid diagrams.

### Multi-Project & Multi-Chat Workspace
- **Isolated Subject Projects:** Create, inline-rename (`⋯` menu), and delete local projects—each with its own PDF library, isolated FAISS vectorstore, custom tutor rules, and multiple independent chat threads with auto-generated titles.
- **Two-Layer Tutor Rules:** Core academic grounding rules stay non-negotiable while students can customize tone, formatting, or language defaults per project via the **Rules** modal.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Backend API** | FastAPI, Uvicorn (SSE Streaming), Pydantic |
| **AI & RAG Pipeline** | LangChain (`langchain-core`, `langchain-community`, `langchain-google-genai`), FAISS (`faiss-cpu`), Google Gemini (`gemini-3.5-flash`, `gemini-3.5-flash-lite`, `models/gemini-embedding-001`), `pypdf` |
| **Frontend UI** | React 19, Vite, Tailwind CSS v4, `lucide-react`, `react-markdown`, `remark-gfm`, Mermaid.js, Web Speech API |
| **Alternative UI** | Streamlit (`app.py` legacy prototype retained alongside the full React + FastAPI app) |

---

## Project Structure

```text
pdf-rag-assistant/
├── api.py                      # FastAPI server (REST + SSE streaming + inline PDF serving)
├── app.py                      # Legacy Streamlit UI (optional)
├── requirements.txt            # Python dependencies
├── .env.example                # Safe environment variable template
├── src/
│   ├── config.py               # Central model, chunking, retrieval & env configuration
│   ├── ingest.py               # PDF loader, scanned-PDF Gemini Vision fallback, FAISS builder
│   ├── rag_chain.py            # Retrieval, MMR diversity, contextualizer, streaming & Past Paper solver
│   └── workspace_manager.py    # Local isolated project storage, PDF persistence & multi-chat manager
└── frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js          # Dev proxy (/api -> http://127.0.0.1:8000)
    ├── public/                 # Official DocMind brand icon & logo
    └── src/
        ├── App.jsx             # Main workspace state, SSE streaming & split PDF viewer layout
        ├── api/docmindApi.js   # REST + SSE streaming client & friendly error sanitization
        ├── components/         # Sidebar, ProjectHome, ChatComposer, MessageItem, InteractiveMcqQuiz, MermaidDiagram, PdfViewerPanel, Modals
        └── utils/              # Citation parser, MCQ parser, Mermaid sanitizer, PDF/Markdown export
```

> Local workspaces (`vectorstore/projects/`), uploaded PDFs, FAISS indexes, and chat histories are stored strictly on your machine and excluded via `.gitignore`.

---

## Local Setup

### Prerequisites
- **Python 3.10+**
- **Node.js 18+** and **npm**
- A **Google Gemini API Key** from [Google AI Studio](https://aistudio.google.com/apikey)

### 1. Clone the Repository & Configure Environment
```bash
git clone https://github.com/<your-username>/pdf-rag-assistant.git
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

Edit `.env`:
```dotenv
GOOGLE_API_KEY=your_gemini_api_key_here
```

### 2. Backend Setup (FastAPI)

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

### 3. Frontend Setup (React + Vite)
Open a second terminal:
```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** in your browser (Chrome or Edge recommended for native voice input and built-in PDF page rendering).

---

## License

This project is open source and available for educational and portfolio use.
