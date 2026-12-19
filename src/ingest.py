"""PDF ingestion pipeline: loading (with scanned-PDF Gemini Vision fallback), splitting, and FAISS storage."""

from __future__ import annotations

import base64
import re
from pathlib import Path
from typing import Any

from langchain_community.document_loaders import PyPDFLoader
from langchain_community.vectorstores import FAISS
from langchain_core.documents import Document
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter

from src.config import (
    CHUNK_OVERLAP,
    CHUNK_SIZE,
    EMBEDDING_MODEL,
    FAST_LLM_MODEL,
    GOOGLE_API_KEY,
    VECTORSTORE_DIR,
)

MIN_AVG_CHARS_PER_PAGE: int = 30
MAX_SCANNED_PDF_SIZE_BYTES: int = 20 * 1024 * 1024  # 20 MB

_PAGE_MARKER_RE = re.compile(
    r"(?im)^\s*-{2,}\s*Page\s+(\d+)\s*-{2,}\s*$"
)

SCANNED_PDF_TRANSCRIPTION_PROMPT: str = """You transcribe scanned lecture note PDFs accurately for an academic search index.

Rules:
1. Read EVERY page of the attached PDF carefully and transcribe all readable text, headings, slide titles, bullet points, definitions, tables, formulas, and diagram labels faithfully.
2. Preserve the original language of the lecture notes (English, Sinhala Unicode, or mixed).
3. Separate every page clearly by starting each page with an exact marker on its own line:
   --- Page 1 ---
   --- Page 2 ---
   (using 1-based page numbers matching the PDF).
4. Do NOT summarize, skip details, or invent text that is not visible in the document.
5. If a page is completely blank, omit it. If the entire PDF has no readable text at all, output ONLY: NO_READABLE_TEXT"""


def _extract_vision_text(content: Any) -> str:
    """Normalize LangChain ``AIMessage.content`` into a clean string."""
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and item.get("type") == "text":
                parts.append(str(item.get("text", "")))
        return "".join(parts).strip()
    return str(content).strip() if content is not None else ""


def _create_vision_transcriber() -> ChatGoogleGenerativeAI:
    """Create a fast multimodal Gemini client for transcribing scanned lecture PDFs."""
    kwargs: dict[str, Any] = {
        "model": FAST_LLM_MODEL,
        "google_api_key": GOOGLE_API_KEY,
    }
    if "thinking_config" in ChatGoogleGenerativeAI.model_fields:
        kwargs["thinking_config"] = {
            "thinking_level": "MINIMAL",
            "include_thoughts": False,
        }
    return ChatGoogleGenerativeAI(**kwargs)


def _parse_transcribed_pages(
    raw_text: str,
    source_name: str,
    total_pages: int,
) -> list[Document]:
    """Parse ``--- Page N ---`` delimited transcription text into ``Document`` pages."""
    cleaned = (raw_text or "").strip()
    if not cleaned or cleaned.upper() == "NO_READABLE_TEXT":
        return []

    matches = list(_PAGE_MARKER_RE.finditer(cleaned))
    if not matches:
        return [
            Document(
                page_content=cleaned,
                metadata={"source": source_name, "page": 0},
            )
        ]

    docs: list[Document] = []
    for idx, match in enumerate(matches):
        try:
            page_num = int(match.group(1))
        except ValueError:
            page_num = idx + 1

        # Clamp within sensible bounds and convert to 0-based page index
        if total_pages > 0:
            page_num = min(max(1, page_num), total_pages)
        else:
            page_num = max(1, page_num)

        start = match.end()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(cleaned)
        body = cleaned[start:end].strip()
        if not body or body.upper() == "NO_READABLE_TEXT":
            continue

        docs.append(
            Document(
                page_content=body,
                metadata={"source": source_name, "page": page_num - 1},
            )
        )

    return docs


def transcribe_scanned_pdf(
    pdf_path: Path,
    total_pages: int = 1,
    vision_llm: Any | None = None,
) -> list[Document]:
    """Transcribe a scanned/image-only lecture PDF via Gemini multimodal vision."""
    file_size = pdf_path.stat().st_size
    if file_size > MAX_SCANNED_PDF_SIZE_BYTES:
        max_mb = MAX_SCANNED_PDF_SIZE_BYTES // (1024 * 1024)
        raise ValueError(
            f"Scanned PDF '{pdf_path.name}' exceeds the {max_mb} MB limit for automatic "
            "vision transcription. Please compress or split the PDF into smaller files."
        )

    pdf_bytes = pdf_path.read_bytes()
    encoded_b64 = base64.b64encode(pdf_bytes).decode("utf-8")

    model = vision_llm if vision_llm is not None else _create_vision_transcriber()
    messages = [
        SystemMessage(content=SCANNED_PDF_TRANSCRIPTION_PROMPT),
        HumanMessage(
            content=[
                {
                    "type": "text",
                    "text": (
                        f"Filename: {pdf_path.name} ({total_pages} page(s)).\n"
                        "Transcribe every page cleanly using --- Page N --- markers."
                    ),
                },
                {
                    "type": "file",
                    "base64": encoded_b64,
                    "mime_type": "application/pdf",
                },
            ]
        ),
    ]

    try:
        response = model.invoke(messages)
    except Exception as exc:
        raise RuntimeError(
            f"Failed to read scanned PDF '{pdf_path.name}' with Gemini vision: {exc}"
        ) from exc

    raw_text = _extract_vision_text(response.content)
    docs = _parse_transcribed_pages(
        raw_text,
        source_name=pdf_path.name,
        total_pages=total_pages,
    )
    if not docs:
        raise ValueError(
            f"No readable text was found in '{pdf_path.name}'. "
            "The PDF appears to be blank or illegible."
        )
    return docs


def load_pdfs(
    file_paths: list[str],
    vision_llm: Any | None = None,
) -> list[Document]:
    """Load one or more PDF files into LangChain ``Document`` objects.

    Fast-paths text-based PDFs via ``PyPDFLoader``. When a PDF yields no
    selectable text or fewer than ``MIN_AVG_CHARS_PER_PAGE`` meaningful
    characters per page (indicating a scanned/image-only PDF), automatically
    falls back to Gemini multimodal vision transcription preserving page
    boundaries and ``source`` / 0-based ``page`` metadata.
    """
    if not file_paths:
        raise ValueError("No PDF file paths were provided for ingestion.")

    all_documents: list[Document] = []

    for raw_path in file_paths:
        path = Path(raw_path)

        if not path.is_file():
            raise FileNotFoundError(f"PDF file not found: '{raw_path}'")

        if path.suffix.lower() != ".pdf":
            raise ValueError(
                f"Unsupported file format for '{path.name}'. Only PDF (.pdf) files are supported."
            )

        try:
            loader = PyPDFLoader(str(path))
            pages = loader.load()
        except Exception as exc:
            raise ValueError(
                f"Failed to parse PDF '{path.name}'. The file may be corrupted or encrypted: {exc}"
            ) from exc

        if not pages:
            raise ValueError(
                f"No pages could be read from '{path.name}'. The PDF appears to be empty."
            )

        extracted_pages: list[Document] = []
        total_meaningful_chars = 0

        for idx, doc in enumerate(pages):
            text = (doc.page_content or "").strip()
            total_meaningful_chars += len(re.sub(r"\s+", "", text))
            if not text:
                continue

            raw_page = doc.metadata.get("page", idx)
            try:
                page_number = int(raw_page)
            except (TypeError, ValueError):
                page_number = idx

            doc.metadata["source"] = path.name
            doc.metadata["page"] = page_number
            extracted_pages.append(doc)

        avg_chars_per_page = total_meaningful_chars / len(pages)

        if extracted_pages and avg_chars_per_page >= MIN_AVG_CHARS_PER_PAGE:
            all_documents.extend(extracted_pages)
            continue

        # Scanned / sparse-text PDF -> automatic Gemini Vision fallback
        try:
            transcribed_pages = transcribe_scanned_pdf(
                path,
                total_pages=len(pages),
                vision_llm=vision_llm,
            )
            all_documents.extend(transcribed_pages)
        except Exception:
            if extracted_pages:
                # Preserve partial selectable text if vision is unavailable
                all_documents.extend(extracted_pages)
            else:
                raise

    return all_documents


def split_documents(
    documents: list[Document],
    chunk_size: int = CHUNK_SIZE,
    chunk_overlap: int = CHUNK_OVERLAP,
) -> list[Document]:
    """Split page-level ``Document`` objects into overlapping text chunks."""
    if not documents:
        raise ValueError("Cannot split an empty list of documents.")

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        length_function=len,
        add_start_index=True,
    )
    chunks = [
        chunk
        for chunk in splitter.split_documents(documents)
        if (chunk.page_content or "").strip()
    ]

    if not chunks:
        raise ValueError("Text splitting produced no non-empty chunks.")

    return chunks


def create_vectorstore(
    chunks: list[Document],
    save_path: str = VECTORSTORE_DIR,
    vectorstore_dir: str | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
) -> FAISS:
    """Embed document chunks with Gemini embeddings, build a FAISS index, and save it locally."""
    if not chunks:
        raise ValueError("Cannot create a vector store from an empty list of chunks.")

    embedding_client = (
        embeddings
        if embeddings is not None
        else GoogleGenerativeAIEmbeddings(
            model=EMBEDDING_MODEL,
            google_api_key=GOOGLE_API_KEY,
        )
    )

    try:
        vectorstore = FAISS.from_documents(chunks, embedding_client)
    except Exception as exc:
        raise RuntimeError(
            f"Failed to embed document chunks and build FAISS index: {exc}"
        ) from exc

    target_dir = Path(vectorstore_dir if vectorstore_dir is not None else save_path)
    try:
        target_dir.mkdir(parents=True, exist_ok=True)
        vectorstore.save_local(str(target_dir))
    except Exception as exc:
        raise RuntimeError(
            f"Failed to save FAISS index to '{target_dir}': {exc}"
        ) from exc

    return vectorstore


def ingest_pdfs(
    file_paths: list[str],
    save_path: str = VECTORSTORE_DIR,
    vectorstore_dir: str | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
    vision_llm: Any | None = None,
) -> dict[str, int]:
    """Run the end-to-end PDF ingestion pipeline and persist the FAISS vector store."""
    documents = load_pdfs(file_paths, vision_llm=vision_llm)
    chunks = split_documents(documents)
    target_dir = vectorstore_dir if vectorstore_dir is not None else save_path
    create_vectorstore(
        chunks,
        save_path=target_dir,
        embeddings=embeddings,
    )

    return {
        "files_processed": len(file_paths),
        "total_pages": len(documents),
        "total_chunks": len(chunks),
    }
