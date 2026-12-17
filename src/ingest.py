"""PDF ingestion pipeline: loading, text splitting, embedding, and FAISS storage."""

from __future__ import annotations

from pathlib import Path

from langchain_community.document_loaders import PyPDFLoader
from langchain_community.vectorstores import FAISS
from langchain_core.documents import Document
from langchain_google_genai import GoogleGenerativeAIEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter

from src.config import (
    CHUNK_OVERLAP,
    CHUNK_SIZE,
    EMBEDDING_MODEL,
    GOOGLE_API_KEY,
    VECTORSTORE_DIR,
)


def load_pdfs(file_paths: list[str]) -> list[Document]:
    """Load one or more PDF files into LangChain ``Document`` objects.

    Each returned ``Document`` preserves a clean filename in ``metadata["source"]``
    and the 0-based page index in ``metadata["page"]``. Blank pages are skipped,
    and an informative ``ValueError`` is raised if a file is unreadable or yields
    no extractable text (such as a scanned image-only PDF).

    Args:
        file_paths: List of filesystem paths to PDF files.

    Returns:
        A list of page-level ``Document`` objects with extractable text.

    Raises:
        ValueError: If ``file_paths`` is empty, a file is not a valid PDF,
            a PDF cannot be parsed, or a PDF contains no extractable text.
        FileNotFoundError: If any provided file path does not exist.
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
        for idx, doc in enumerate(pages):
            text = (doc.page_content or "").strip()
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

        if not extracted_pages:
            raise ValueError(
                f"No extractable text was found in '{path.name}'. "
                "The PDF may be empty or contain only scanned images (OCR is required)."
            )

        all_documents.extend(extracted_pages)

    return all_documents


def split_documents(
    documents: list[Document],
    chunk_size: int = CHUNK_SIZE,
    chunk_overlap: int = CHUNK_OVERLAP,
) -> list[Document]:
    """Split page-level ``Document`` objects into overlapping text chunks.

    Args:
        documents: Page-level documents produced by :func:`load_pdfs`.
        chunk_size: Maximum character length per chunk. Defaults to ``CHUNK_SIZE``.
        chunk_overlap: Character overlap between adjacent chunks. Defaults to ``CHUNK_OVERLAP``.

    Returns:
        A list of chunked ``Document`` objects preserving source and page metadata.

    Raises:
        ValueError: If ``documents`` is empty or splitting produces no chunks.
    """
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
    """Embed document chunks with Gemini embeddings, build a FAISS index, and save it locally.

    Args:
        chunks: Chunked ``Document`` objects to index.
        save_path: Local directory where the FAISS index files will be persisted.
            Defaults to ``VECTORSTORE_DIR``.
        vectorstore_dir: Optional alias for ``save_path``. When provided, takes
            precedence over ``save_path``.
        embeddings: Optional pre-initialized ``GoogleGenerativeAIEmbeddings`` client.

    Returns:
        The constructed ``FAISS`` vector store instance.

    Raises:
        ValueError: If ``chunks`` is empty.
        RuntimeError: If embedding generation or local persistence fails.
    """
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
) -> dict[str, int]:
    """Run the end-to-end PDF ingestion pipeline and persist the FAISS vector store.

    Args:
        file_paths: List of filesystem paths to PDF files to ingest.
        save_path: Local directory where the FAISS index will be saved.
            Defaults to ``VECTORSTORE_DIR``.
        vectorstore_dir: Optional alias for ``save_path``. When provided, takes
            precedence over ``save_path``.
        embeddings: Optional pre-initialized ``GoogleGenerativeAIEmbeddings`` client.

    Returns:
        Summary statistics dictionary with keys:
        ``files_processed``, ``total_pages``, and ``total_chunks``.
    """
    documents = load_pdfs(file_paths)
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
