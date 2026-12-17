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