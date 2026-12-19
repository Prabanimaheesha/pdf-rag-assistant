# Software Requirements Specification (SRS): PDF RAG Assistant

## 1. Project Overview
Build a production-style **PDF Retrieval-Augmented Generation (RAG) Assistant** in Python that allows users to upload one or more PDF documents, index them into a local FAISS vector database using Gemini embeddings, and ask natural language questions via a clean Streamlit chat interface. Every answer must be strictly grounded in the uploaded PDFs and include exact source citations (filename, page number, and text excerpt).

## 2. Tech Stack & Constraints
- **Language:** Python 3.10+
- **UI Framework:** Streamlit
- **LLM & Embeddings:** Google Gemini API via `langchain-google-genai` (API key loaded from `.env` as `GOOGLE_API_KEY`)
- **PDF Parsing:** `pypdf` (`PyPDFLoader`)
- **Text Splitting:** `langchain-text-splitters` (`RecursiveCharacterTextSplitter`)
- **Vector Store:** Local `faiss-cpu` persisted in `vectorstore/`
- **Environment Management:** `python-dotenv`

### Strict Agent Rules
1. **DO NOT** overwrite, delete, or modify `.env`, `.gitignore`, or `requirements.txt` unless explicitly requested.
2. **Phased Execution:** Only implement the specific Phase requested in the user's prompt.
3. **Modern LangChain:** Avoid deprecated legacy chains (like `langchain.chains.RetrievalQA`). Use `langchain_core` prompts/messages or direct runnable invocations so it stays compatible with current LangChain versions.
4. **Code Quality:** Write modular, well-documented Python with type hints, docstrings, and graceful error handling (missing API key, scanned/empty PDFs, corrupted files).

## 3. Target Folder Structure
```text
pdf-rag-assistant/
├── data/                  # Optional local test PDFs
├── vectorstore/           # Persisted FAISS index (gitignored)
├── src/
│   ├── __init__.py
│   ├── config.py          # Central configuration (models, chunk params, paths)
│   ├── ingest.py          # PDF loading, chunking, embedding, FAISS creation
│   └── rag_chain.py       # Retrieval, grounding prompt, Gemini generation, citations
├── app.py                 # Streamlit Chat UI
├── .env                   # Already configured by user (DO NOT MODIFY)
├── .gitignore
├── requirements.txt
└── SRS.md
```
## 4. Phased Implementation Plan

### Phase 1: Configuration & Ingestion Pipeline (src/config.py, src/ingest.py)
- Create `src/__init__.py`, `src/config.py`, and `src/ingest.py`.
- `src/config.py`:
  - Load `.env` using `python-dotenv`.
  - Validate `GOOGLE_API_KEY` exists (raise a clear error message if missing).
  - Centralize settings: `CHUNK_SIZE = 1000`, `CHUNK_OVERLAP = 200`, `TOP_K = 4`, `VECTORSTORE_DIR = "vectorstore"`, `EMBEDDING_MODEL = "models/gemini-embedding-001"`, and `LLM_MODEL = "gemini-2.5-flash"`.
- `src/ingest.py`:
  - Function `load_pdfs(file_paths: list[str])`: Load PDFs via `PyPDFLoader`, preserve clean filename (`source`) and page numbers (`page`), and raise a helpful error if a PDF has no extractable text (e.g., scanned image PDF).
  - Function `split_documents(documents)`: Use `RecursiveCharacterTextSplitter` with configured chunk size and overlap.
  - Function `create_vectorstore(chunks, save_path)`: Embed chunks via `GoogleGenerativeAIEmbeddings`, build a FAISS index, and save locally to `vectorstore/`.
  - Wrapper function `ingest_pdfs(file_paths: list[str]) -> dict`: Runs the full pipeline and returns summary stats (`files_processed`, `total_pages`, `total_chunks`).

### Phase 2: Retrieval & Grounded Generation (src/rag_chain.py)
- Load the saved FAISS index from `vectorstore/` (`allow_dangerous_deserialization=True`).
- Retrieve top-`k` relevant chunks for a user query using similarity search.
- Construct a strict Anti-Hallucination System Prompt:
  - Answer ONLY using the retrieved PDF context.
  - If the answer is not found in the context, respond clearly: "I could not find that information in the uploaded document(s)."
  - Support answering in the same language as the user's question when appropriate.
- Invoke `ChatGoogleGenerativeAI` (`temperature=0.2`).
- Return a structured dictionary containing:
  - `"answer"`: string response from Gemini.
  - `"sources"`: list of dicts, each with `"source"` (filename string), `"page"` (1-based page int), and `"snippet"` (text excerpt string).

### Phase 3: Streamlit Chat UI (app.py)
- Configure page title (`PDF RAG Assistant`), icon, and wide layout with a clean dark-friendly aesthetic.
- Sidebar:
  - Multi-PDF uploader (`accept_multiple_files=True`, `type=["pdf"]`).
  - "Process PDFs" button: Saves uploaded files temporarily, runs `ingest_pdfs()`, shows progress spinner and summary metrics (pages & chunks indexed).
  - "Clear Chat" button to reset conversation history.
  - Display list of currently indexed documents.
- Main Chat Interface:
  - Maintain conversation state in `st.session_state.messages`.
  - Render chat bubbles with `st.chat_message` and input box with `st.chat_input`.
  - Under each assistant response, display an expandable "Sources & Citations" (`st.expander`) showing each source filename, page number, and text snippet.
  - Show a friendly prompt asking the user to upload and process a PDF first if no vectorstore exists yet.