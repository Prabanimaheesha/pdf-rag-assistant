"""Retrieval and grounded answer generation pipeline using FAISS and Gemini."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from langchain_community.vectorstores import FAISS
from langchain_core.documents import Document
from langchain_core.prompts import ChatPromptTemplate
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings

from src.config import (
    EMBEDDING_MODEL,
    GOOGLE_API_KEY,
    LLM_MODEL,
    TOP_K,
    VECTORSTORE_DIR,
)

NOT_FOUND_RESPONSE: str = (
    "I could not find that information in the uploaded document(s)."
)

SYSTEM_PROMPT: str = f"""You are a precise, grounded PDF document assistant.

Follow these strict rules when answering the user's question:
1. Answer ONLY using the provided PDF context excerpts below. Do not use outside knowledge, assumptions, or unstated facts.
2. If the answer is not explicitly supported by the provided context, respond clearly with:
   "{NOT_FOUND_RESPONSE}"
3. Answer in the same language as the user's question when appropriate. If the answer is not in the context and the user asks in English, use the exact sentence above; if they ask in another language, state clearly in that language that the information could not be found in the uploaded document(s).
4. Be concise, accurate, and directly grounded in the retrieved text."""

RAG_PROMPT: ChatPromptTemplate = ChatPromptTemplate.from_messages(
    [
        ("system", SYSTEM_PROMPT),
        (
            "human",
            "Retrieved PDF Context:\n{context}\n\nUser Question:\n{question}",
        ),
    ]
)


def vectorstore_exists(vectorstore_dir: str = VECTORSTORE_DIR) -> bool:
    """Return ``True`` if a saved FAISS index exists in ``vectorstore_dir``."""
    target_dir = Path(vectorstore_dir)
    return (target_dir / "index.faiss").is_file() and (
        target_dir / "index.pkl"
    ).is_file()


def load_vectorstore(vectorstore_dir: str = VECTORSTORE_DIR) -> FAISS:
    """Load a persisted local FAISS vector store using Gemini embeddings.

    Args:
        vectorstore_dir: Directory containing ``index.faiss`` and ``index.pkl``.
            Defaults to ``VECTORSTORE_DIR``.

    Returns:
        The loaded ``FAISS`` vector store instance.

    Raises:
        FileNotFoundError: If no FAISS index exists at ``vectorstore_dir``.
        RuntimeError: If loading the FAISS index fails.
    """
    if not vectorstore_exists(vectorstore_dir):
        raise FileNotFoundError(
            f"No FAISS vector store found in '{vectorstore_dir}'. "
            "Please upload and process at least one PDF first."
        )

    embeddings = GoogleGenerativeAIEmbeddings(
        model=EMBEDDING_MODEL,
        google_api_key=GOOGLE_API_KEY,
    )

    try:
        return FAISS.load_local(
            folder_path=str(Path(vectorstore_dir)),
            embeddings=embeddings,
            allow_dangerous_deserialization=True,
        )
    except Exception as exc:
        raise RuntimeError(
            f"Failed to load FAISS vector store from '{vectorstore_dir}': {exc}"
        ) from exc


def retrieve_relevant_chunks(
    query: str,
    vectorstore: FAISS,
    top_k: int = TOP_K,
) -> list[Document]:
    """Retrieve the top-``k`` most similar chunks from FAISS for ``query``.

    Args:
        query: Natural language user question.
        vectorstore: Loaded ``FAISS`` vector store.
        top_k: Maximum number of chunks to retrieve. Defaults to ``TOP_K``.

    Returns:
        List of matching ``Document`` chunks ordered by similarity.

    Raises:
        ValueError: If ``query`` is empty or ``top_k`` is not positive.
        RuntimeError: If similarity search fails.
    """
    cleaned_query = query.strip()
    if not cleaned_query:
        raise ValueError("Question must not be empty.")
    if top_k <= 0:
        raise ValueError("top_k must be a positive integer.")

    try:
        return vectorstore.similarity_search(cleaned_query, k=top_k)
    except Exception as exc:
        raise RuntimeError(f"Failed to retrieve relevant chunks: {exc}") from exc


def _to_one_based_page(raw_page: Any) -> int:
    """Convert a 0-based ``PyPDFLoader`` page index into a 1-based page integer."""
    try:
        page_idx = int(raw_page)
    except (TypeError, ValueError):
        return 1
    return page_idx + 1 if page_idx >= 0 else 1


def _build_snippet(text: str, max_chars: int = 300) -> str:
    """Return a clean, single-line text excerpt truncated to ``max_chars``."""
    normalized = " ".join((text or "").split())
    if len(normalized) <= max_chars:
        return normalized
    return normalized[: max_chars - 3].rstrip() + "..."


def format_context(documents: list[Document]) -> str:
    """Format retrieved chunks with filename and 1-based page headers for the LLM."""
    formatted_sections: list[str] = []
    for doc in documents:
        source = str(doc.metadata.get("source", "Unknown document"))
        page = _to_one_based_page(doc.metadata.get("page", 0))
        content = (doc.page_content or "").strip()
        if not content:
            continue
        formatted_sections.append(f"[Source: {source} | Page {page}]\n{content}")
    return "\n\n---\n\n".join(formatted_sections)


def format_sources(
    documents: list[Document],
    max_snippet_chars: int = 300,
) -> list[dict[str, Any]]:
    """Build structured citation dictionaries from retrieved ``Document`` chunks.

    Each citation dictionary contains:
    - ``"source"``: clean filename string
    - ``"page"``: 1-based page integer
    - ``"snippet"``: excerpt string from the chunk
    """
    citations: list[dict[str, Any]] = []
    seen: set[tuple[str, int, str]] = set()

    for doc in documents:
        source = str(doc.metadata.get("source", "Unknown document"))
        page = _to_one_based_page(doc.metadata.get("page", 0))
        snippet = _build_snippet(doc.page_content, max_chars=max_snippet_chars)

        key = (source, page, snippet)
        if key in seen:
            continue
        seen.add(key)

        citations.append(
            {
                "source": source,
                "page": page,
                "snippet": snippet,
            }
        )

    return citations


def _extract_response_text(content: Any) -> str:
    """Normalize LangChain ``AIMessage.content`` (string or content blocks) to ``str``."""
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and item.get("type") == "text":
                parts.append(str(item.get("text", "")))
        return "\n".join(part for part in parts if part).strip()
    return str(content).strip() if content is not None else ""


def generate_answer(
    question: str,
    context_docs: list[Document],
    model_name: str = LLM_MODEL,
) -> str:
    """Invoke ``ChatGoogleGenerativeAI`` with the anti-hallucination prompt.

    Args:
        question: User's natural language question.
        context_docs: Retrieved ``Document`` chunks to ground the response.
        model_name: Gemini chat model name. Defaults to ``LLM_MODEL`` from config.

    Returns:
        Grounded answer string from Gemini.

    Raises:
        ValueError: If ``question`` is empty.
        RuntimeError: If invoking the Gemini chat model fails.
    """
    cleaned_question = question.strip()
    if not cleaned_question:
        raise ValueError("Question must not be empty.")

    context_text = format_context(context_docs)
    if not context_text:
        return NOT_FOUND_RESPONSE

    llm = ChatGoogleGenerativeAI(
        model=model_name,
        google_api_key=GOOGLE_API_KEY,
        temperature=0.2,
    )
    chain = RAG_PROMPT | llm

    try:
        response = chain.invoke(
            {
                "context": context_text,
                "question": cleaned_question,
            }
        )
    except Exception as exc:
        raise RuntimeError(f"Failed to generate answer with Gemini: {exc}") from exc

    answer = _extract_response_text(response.content)
    return answer if answer else NOT_FOUND_RESPONSE


def ask_question(
    question: str,
    vectorstore_dir: str = VECTORSTORE_DIR,
    top_k: int = TOP_K,
    vectorstore: FAISS | None = None,
    model_name: str = LLM_MODEL,
) -> dict[str, Any]:
    """Run retrieval and grounded generation for a user question.

    Args:
        question: Natural language query about the indexed PDF(s).
        vectorstore_dir: Directory containing the saved FAISS index. Ignored if
            ``vectorstore`` is passed directly. Defaults to ``VECTORSTORE_DIR``.
        top_k: Number of top chunks to retrieve. Defaults to ``TOP_K``.
        vectorstore: Optional pre-loaded ``FAISS`` instance to reuse across queries.
        model_name: Gemini chat model name. Defaults to ``LLM_MODEL`` from config.

    Returns:
        Dictionary with keys:
        - ``"answer"`` (``str``): Grounded Gemini response.
        - ``"sources"`` (``list[dict[str, Any]]``): Citation entries with
          ``"source"`` (str), ``"page"`` (1-based int), and ``"snippet"`` (str).
    """
    cleaned_question = question.strip()
    if not cleaned_question:
        raise ValueError("Question must not be empty.")

    store = vectorstore if vectorstore is not None else load_vectorstore(vectorstore_dir)
    retrieved_docs = retrieve_relevant_chunks(cleaned_question, store, top_k=top_k)
    answer = generate_answer(cleaned_question, retrieved_docs, model_name=model_name)
    sources = format_sources(retrieved_docs)

    return {
        "answer": answer,
        "sources": sources,
    }
