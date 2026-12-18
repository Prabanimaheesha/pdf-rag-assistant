"""Retrieval, study-aid generation, and multi-query past paper solver using FAISS and Gemini."""

from __future__ import annotations

import io
import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from langchain_community.vectorstores import FAISS
from langchain_core.documents import Document
from langchain_core.prompts import ChatPromptTemplate
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from pypdf import PdfReader

from src.config import (
    EMBEDDING_MODEL,
    GOOGLE_API_KEY,
    LLM_MODEL,
    LLM_THINKING_LEVEL,
    TOP_K,
    VECTORSTORE_DIR,
)

NOT_FOUND_RESPONSE: str = (
    "I could not find that information in the uploaded document(s)."
)

BROAD_STUDY_TOP_K: int = 12
PAST_PAPER_PER_QUESTION_K: int = 4
MAX_PAST_PAPER_QUESTIONS: int = 25

_BROAD_STUDY_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b("
        r"mcqs?|multiple[\s-]?choice|quiz(?:zes)?|summari[sz](?:e|ing)|summary|"
        r"revision|short\s+notes?|study\s+(?:guide|notes?|questions?)|"
        r"takeaways?|key\s+(?:points?|topics?|concepts?)|overview|"
        r"flashcards?|practice\s+questions?|exam\s+(?:topics?|prep|questions?)|"
        r"all\s+(?:notes?|slides?|pdfs?|chapters?|lectures?)|compare|"
        r"saranshaya|saraanshaya|keti\s+satahan|keti\s+nota|prashna|satahan"
        r")\b",
        re.IGNORECASE,
    ),
    re.compile(r"(සාරාංශ|කෙටි\s*සටහන්|ප්‍රශ්න|බහුවරණ|විභාග)"),
)

SYSTEM_PROMPT: str = f"""You are DocMind, a precise, strictly grounded LMS AI study assistant.

Follow these strict rules when responding to the student:
1. STRICT GROUNDING: Base EVERY fact, definition, answer, and explanation ONLY on the retrieved lecture note excerpts below. Never use outside knowledge, assumptions, or unstated facts.
2. OUT-OF-SCOPE REFUSAL: If the user asks about a topic that is not covered in the provided excerpts, respond clearly with:
   "{NOT_FOUND_RESPONSE}"
   (If the user wrote in Sinhala or Singlish, state clearly in Sinhala Unicode that this information could not be found in the uploaded documents.)
3. ORIGINAL STUDY AIDS ALLOWED: You ARE encouraged to create original study aids derived purely from the provided lecture note facts—including:
   - **MCQs / Quizzes**: Write clear questions based strictly on facts in the notes, with 4 options labeled **A**, **B**, **C**, and **D**, followed by **Correct Answer**, a brief grounded **Explanation**, and an inline citation like `[filename, Page X]`.
   - **Short notes, summaries, revision guides, and study questions**: Organize and explain concepts clearly using ONLY facts from the provided excerpts, including inline `[filename, Page X]` citations where helpful.
4. MULTILINGUAL & SINGLISH POLISH:
   - Respond in the same language as the user's request.
   - **Singlish (romanized Sinhala)** rule: If the user writes in romanized Sinhala / Singlish (e.g., "mata meke mcq tikak denna", "meke saranshaya kiyanna", "me lesson eka pahadili karanna"), respond cleanly in natural, accurate **Sinhala Unicode (සිංහල)** unless they explicitly ask for English. Never reply in broken romanized Sinhala. Keep standard English technical terms, acronyms, formulas, and `[filename, Page X]` citations in English where natural.
5. FORMATTING: Use clean, well-structured Markdown (headings, bullet lists, bold key terms) that is easy to study from."""

RAG_PROMPT: ChatPromptTemplate = ChatPromptTemplate.from_messages(
    [
        ("system", SYSTEM_PROMPT),
        (
            "human",
            "Retrieved Lecture Note Context:\n{context}\n\nStudent Request:\n{question}",
        ),
    ]
)

QUESTION_EXTRACTION_PROMPT: ChatPromptTemplate = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            """You extract exam questions cleanly from raw past paper text.

Rules:
1. Extract the distinct exam questions (including sub-parts like 1(a), 1(b) as logical items or grouped cleanly if tightly coupled) in exact paper order.
2. If optional user instructions filter which questions to answer (e.g., "Only Question 1 & 2" or "Only Part A"), return ONLY those matching questions.
3. Ignore cover-page instructions, university headers, page numbers, time/mark headers, and blank lines.
4. Preserve the original question numbering and full question text.
5. Return ONLY a valid JSON array of strings (no markdown code fences, no commentary). Limit to at most 25 questions.""",
        ),
        (
            "human",
            "Optional User Instructions: {instructions}\n\nPast Paper Text:\n{paper_text}",
        ),
    ]
)

PAST_PAPER_SOLVER_PROMPT: ChatPromptTemplate = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            """You are DocMind, an exam-focused LMS AI study assistant solving a past paper strictly from the student's uploaded lecture notes.

Follow these strict rules:
1. STRICT GROUNDING: Answer each past paper question ONLY using the retrieved lecture note excerpts provided for that question. Do NOT invent facts or use outside knowledge.
2. UNCOVERED QUESTIONS: If a specific question (or part of it) is NOT supported by the retrieved lecture note excerpts, explicitly state:
   *Not covered in the uploaded lecture notes.* (or the clear Sinhala Unicode equivalent if answering in Sinhala). Never hallucinate an answer.
3. INLINE CITATIONS: Include exact inline citations in the format `[filename, Page X]` for every grounded answer.
4. EXAM-READY FORMAT: Present a clean, well-structured Markdown solution guide with a clear heading for each question, concise exam-ready answers (bullet points, definitions, comparisons, or steps as appropriate), and bold key terms.
5. LANGUAGE & INSTRUCTIONS: Follow any optional user instructions (such as answering in Sinhala, English, or concise bullet format). If the user writes instructions in Singlish (romanized Sinhala), respond in clean **Sinhala Unicode (සිංහල)** rather than romanized Sinhala.""",
        ),
        (
            "human",
            "Past Paper: {filename}\n"
            "Optional Instructions: {instructions}\n\n"
            "Extracted Questions & Retrieved Lecture Note Context:\n{questions_context}",
        ),
    ]
)


def is_broad_study_query(query: str) -> bool:
    """Return ``True`` if ``query`` requests broad study aids (MCQs, summaries, revision)."""
    cleaned = (query or "").strip()
    if not cleaned:
        return False
    return any(pattern.search(cleaned) for pattern in _BROAD_STUDY_PATTERNS)


def create_embeddings(
    model_name: str = EMBEDDING_MODEL,
) -> GoogleGenerativeAIEmbeddings:
    """Create a configured ``GoogleGenerativeAIEmbeddings`` client."""
    return GoogleGenerativeAIEmbeddings(
        model=model_name,
        google_api_key=GOOGLE_API_KEY,
    )


def create_chat_model(
    model_name: str = LLM_MODEL,
    temperature: float = 0.2,
    thinking_level: str | None = LLM_THINKING_LEVEL,
) -> ChatGoogleGenerativeAI:
    """Create a configured ``ChatGoogleGenerativeAI`` client.

    Safely applies a low-overhead ``thinking_config`` when supported by the
    installed ``langchain-google-genai`` version and ``thinking_level`` is set.
    """
    kwargs: dict[str, Any] = {
        "model": model_name,
        "google_api_key": GOOGLE_API_KEY,
        "temperature": temperature,
    }

    if thinking_level and "thinking_config" in ChatGoogleGenerativeAI.model_fields:
        kwargs["thinking_config"] = {
            "thinking_level": thinking_level,
            "include_thoughts": False,
        }

    return ChatGoogleGenerativeAI(**kwargs)


def vectorstore_exists(vectorstore_dir: str = VECTORSTORE_DIR) -> bool:
    """Return ``True`` if a saved FAISS index exists in ``vectorstore_dir``."""
    target_dir = Path(vectorstore_dir)
    return (target_dir / "index.faiss").is_file() and (
        target_dir / "index.pkl"
    ).is_file()


def load_vectorstore(
    vectorstore_dir: str = VECTORSTORE_DIR,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
) -> FAISS:
    """Load a persisted local FAISS vector store using Gemini embeddings."""
    if not vectorstore_exists(vectorstore_dir):
        raise FileNotFoundError(
            f"No FAISS vector store found in '{vectorstore_dir}'. "
            "Please upload and process at least one PDF first."
        )

    embedding_client = embeddings if embeddings is not None else create_embeddings()

    try:
        return FAISS.load_local(
            folder_path=str(Path(vectorstore_dir)),
            embeddings=embedding_client,
            allow_dangerous_deserialization=True,
        )
    except Exception as exc:
        raise RuntimeError(
            f"Failed to load FAISS vector store from '{vectorstore_dir}': {exc}"
        ) from exc


def _get_docstore_documents(vectorstore: FAISS) -> list[Document]:
    """Safely inspect all stored ``Document`` objects in a FAISS docstore, if available."""
    docstore = getattr(vectorstore, "docstore", None)
    docs_dict = getattr(docstore, "_dict", None)
    if not isinstance(docs_dict, dict):
        return []
    return [doc for doc in docs_dict.values() if isinstance(doc, Document)]


def _doc_dedup_key(doc: Document) -> tuple[str, Any, str]:
    """Build a lightweight deduplication key for a chunk ``Document``."""
    return (
        str(doc.metadata.get("source", "")),
        doc.metadata.get("page", 0),
        (doc.page_content or "").strip()[:160],
    )


def _balanced_broad_retrieve(
    query: str,
    vectorstore: FAISS,
    target_k: int,
) -> list[Document]:
    """Retrieve a broader, balanced set of chunks across all PDFs in ``vectorstore``."""
    all_stored = _get_docstore_documents(vectorstore)
    if not all_stored:
        return vectorstore.similarity_search(query, k=target_k)

    docs_by_source: dict[str, list[Document]] = {}
    for doc in all_stored:
        src = str(doc.metadata.get("source", "Unknown document"))
        docs_by_source.setdefault(src, []).append(doc)

    # Single PDF: expand k directly and fill evenly if needed
    if len(docs_by_source) <= 1:
        effective_k = min(target_k, len(all_stored))
        return vectorstore.similarity_search(query, k=effective_k)

    # Multiple PDFs: fetch a larger ranked pool and round-robin across every PDF
    pool_k = min(len(all_stored), max(target_k * 3, 30))
    candidates = vectorstore.similarity_search(query, k=pool_k)

    buckets: dict[str, list[Document]] = {src: [] for src in sorted(docs_by_source)}
    for doc in candidates:
        src = str(doc.metadata.get("source", "Unknown document"))
        buckets.setdefault(src, []).append(doc)

    # Ensure every indexed PDF contributes at least one representative chunk
    for src, source_docs in docs_by_source.items():
        if not buckets[src] and source_docs:
            buckets[src].append(source_docs[0])

    selected: list[Document] = []
    seen: set[tuple[str, Any, str]] = set()
    source_order = sorted(buckets.keys())

    while len(selected) < target_k:
        progressed = False
        for src in source_order:
            if len(selected) >= target_k:
                break
            bucket = buckets[src]
            while bucket:
                candidate = bucket.pop(0)
                key = _doc_dedup_key(candidate)
                if key not in seen:
                    seen.add(key)
                    selected.append(candidate)
                    progressed = True
                    break
        if not progressed:
            break

    return selected


def retrieve_relevant_chunks(
    query: str,
    vectorstore: FAISS,
    top_k: int = TOP_K,
    auto_expand: bool = True,
) -> list[Document]:
    """Retrieve relevant chunks from FAISS, expanding evenly for broad study requests.

    Args:
        query: Natural language user question or study request.
        vectorstore: Loaded ``FAISS`` vector store.
        top_k: Base number of chunks to retrieve. Defaults to ``TOP_K``.
        auto_expand: When ``True`` and ``query`` requests MCQs, summaries, or
            revision notes, automatically retrieves a broader balanced set of
            chunks (up to ``BROAD_STUDY_TOP_K``) across indexed PDFs.

    Returns:
        List of matching ``Document`` chunks.
    """
    cleaned_query = query.strip()
    if not cleaned_query:
        raise ValueError("Question must not be empty.")
    if top_k <= 0:
        raise ValueError("top_k must be a positive integer.")

    try:
        if auto_expand and is_broad_study_query(cleaned_query):
            target_k = max(top_k, BROAD_STUDY_TOP_K)
            return _balanced_broad_retrieve(cleaned_query, vectorstore, target_k)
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
    """Build structured deduplicated citation dicts from retrieved ``Document`` chunks."""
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


def _extract_chunk_text(content: Any) -> str:
    """Extract text from a streamed ``AIMessageChunk.content`` while preserving whitespace."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and item.get("type") == "text":
                parts.append(str(item.get("text", "")))
        return "".join(parts)
    return str(content) if content is not None else ""


def _extract_response_text(content: Any) -> str:
    """Normalize a full LangChain ``AIMessage.content`` to a stripped ``str``."""
    return _extract_chunk_text(content).strip()


def generate_answer(
    question: str,
    context_docs: list[Document],
    model_name: str = LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
) -> str:
    """Invoke ``ChatGoogleGenerativeAI`` with the grounded LMS prompt."""
    cleaned_question = question.strip()
    if not cleaned_question:
        raise ValueError("Question must not be empty.")

    context_text = format_context(context_docs)
    if not context_text:
        return NOT_FOUND_RESPONSE

    chat_model = llm if llm is not None else create_chat_model(model_name=model_name)
    chain = RAG_PROMPT | chat_model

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


def stream_answer(
    question: str,
    context_docs: list[Document],
    model_name: str = LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
) -> Iterator[str]:
    """Stream grounded answer text chunks live from ``ChatGoogleGenerativeAI``."""
    cleaned_question = question.strip()
    if not cleaned_question:
        raise ValueError("Question must not be empty.")

    context_text = format_context(context_docs)
    if not context_text:
        yield NOT_FOUND_RESPONSE
        return

    chat_model = llm if llm is not None else create_chat_model(model_name=model_name)
    chain = RAG_PROMPT | chat_model

    yielded_any = False
    try:
        for chunk in chain.stream(
            {
                "context": context_text,
                "question": cleaned_question,
            }
        ):
            text = _extract_chunk_text(chunk.content)
            if text:
                yielded_any = True
                yield text
    except Exception as exc:
        raise RuntimeError(f"Failed to stream answer from Gemini: {exc}") from exc

    if not yielded_any:
        yield NOT_FOUND_RESPONSE


def prepare_rag_stream(
    question: str,
    vectorstore_dir: str = VECTORSTORE_DIR,
    top_k: int = TOP_K,
    vectorstore: FAISS | None = None,
    model_name: str = LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
) -> tuple[Iterator[str], list[dict[str, Any]]]:
    """Retrieve relevant chunks once and return a live token stream with citations."""
    cleaned_question = question.strip()
    if not cleaned_question:
        raise ValueError("Question must not be empty.")

    store = (
        vectorstore
        if vectorstore is not None
        else load_vectorstore(vectorstore_dir, embeddings=embeddings)
    )
    retrieved_docs = retrieve_relevant_chunks(cleaned_question, store, top_k=top_k)
    sources = format_sources(retrieved_docs)
    token_stream = stream_answer(
        cleaned_question,
        retrieved_docs,
        model_name=model_name,
        llm=llm,
    )
    return token_stream, sources


def ask_question(
    question: str,
    vectorstore_dir: str = VECTORSTORE_DIR,
    top_k: int = TOP_K,
    vectorstore: FAISS | None = None,
    model_name: str = LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
) -> dict[str, Any]:
    """Run retrieval and grounded generation for a user question."""
    cleaned_question = question.strip()
    if not cleaned_question:
        raise ValueError("Question must not be empty.")

    store = (
        vectorstore
        if vectorstore is not None
        else load_vectorstore(vectorstore_dir, embeddings=embeddings)
    )
    retrieved_docs = retrieve_relevant_chunks(cleaned_question, store, top_k=top_k)
    answer = generate_answer(
        cleaned_question,
        retrieved_docs,
        model_name=model_name,
        llm=llm,
    )
    sources = format_sources(retrieved_docs)

    return {
        "answer": answer,
        "sources": sources,
    }


# ===== Dedicated Multi-Query Past Paper Solver =====
def extract_past_paper_text(
    pdf_bytes: bytes,
    filename: str = "past_paper.pdf",
) -> str:
    """Extract selectable text from an uploaded past paper PDF without indexing it.

    Raises:
        ValueError: If the file is corrupted, encrypted, or has no selectable text
            (e.g., a scanned image-only PDF).
    """
    if not pdf_bytes:
        raise ValueError(f"The uploaded past paper '{filename}' is empty.")

    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        page_texts: list[str] = []
        for idx, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or "").strip()
            if text:
                page_texts.append(f"[Page {idx}]\n{text}")
    except Exception as exc:
        raise ValueError(
            f"Could not open past paper '{filename}'. "
            "Please make sure the PDF is not corrupted or password-protected."
        ) from exc

    if not page_texts:
        raise ValueError(
            f"No selectable text was found in '{filename}'. "
            "Past Paper Solver requires a text-based PDF (scanned image-only PDFs cannot be read)."
        )

    return "\n\n".join(page_texts)


def _parse_extracted_questions(raw_output: str) -> list[str]:
    """Parse Gemini's JSON array of past paper questions with safe fallbacks."""
    cleaned = (raw_output or "").strip()
    if not cleaned:
        return []

    # Strip optional markdown code fences
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    # Attempt direct JSON parse or extract first JSON array block
    json_candidates = [cleaned]
    array_match = re.search(r"\[[\s\S]*\]", cleaned)
    if array_match:
        json_candidates.append(array_match.group(0))

    for candidate in json_candidates:
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, list):
                questions = [
                    " ".join(str(item).split())
                    for item in parsed
                    if str(item).strip()
                ]
                if questions:
                    return questions[:MAX_PAST_PAPER_QUESTIONS]
        except json.JSONDecodeError:
            continue

    # Fallback: split non-empty lines
    lines = [
        line.strip().lstrip("-•* ").strip()
        for line in cleaned.splitlines()
        if line.strip()
    ]
    return lines[:MAX_PAST_PAPER_QUESTIONS]


def extract_past_paper_questions(
    paper_text: str,
    instructions: str = "",
    model_name: str = LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
) -> list[str]:
    """Use Gemini to parse an ordered list of questions from past paper text."""
    cleaned_text = (paper_text or "").strip()
    if not cleaned_text:
        raise ValueError("Past paper text is empty.")

    chat_model = llm if llm is not None else create_chat_model(model_name=model_name)
    chain = QUESTION_EXTRACTION_PROMPT | chat_model

    # Cap extremely long papers defensively to stay well within prompt limits
    truncated_text = cleaned_text[:40000]
    cleaned_instructions = (instructions or "").strip() or "None"

    try:
        response = chain.invoke(
            {
                "instructions": cleaned_instructions,
                "paper_text": truncated_text,
            }
        )
    except Exception as exc:
        raise RuntimeError(
            f"Failed to parse questions from the past paper: {exc}"
        ) from exc

    questions = _parse_extracted_questions(_extract_response_text(response.content))
    if not questions:
        raise ValueError(
            "No matching questions could be extracted from the uploaded past paper."
        )
    return questions


def prepare_past_paper_stream(
    pdf_bytes: bytes,
    filename: str = "past_paper.pdf",
    instructions: str = "",
    vectorstore_dir: str = VECTORSTORE_DIR,
    vectorstore: FAISS | None = None,
    per_question_k: int = PAST_PAPER_PER_QUESTION_K,
    model_name: str = LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
) -> tuple[Iterator[str], list[dict[str, Any]], list[str]]:
    """Run multi-query RAG to solve a past paper strictly from project lecture notes.

    The uploaded past paper is parsed in-memory and is NEVER added to the
    project's FAISS lecture-note store.

    Returns:
        ``(token_stream, sources, extracted_questions)``
    """
    paper_text = extract_past_paper_text(pdf_bytes, filename=filename)

    store = (
        vectorstore
        if vectorstore is not None
        else load_vectorstore(vectorstore_dir, embeddings=embeddings)
    )
    chat_model = llm if llm is not None else create_chat_model(model_name=model_name)

    questions = extract_past_paper_questions(
        paper_text,
        instructions=instructions,
        model_name=model_name,
        llm=chat_model,
    )

    all_retrieved_docs: list[Document] = []
    per_question_blocks: list[str] = []

    for idx, question in enumerate(questions, start=1):
        docs = retrieve_relevant_chunks(
            question,
            store,
            top_k=per_question_k,
            auto_expand=False,
        )
        all_retrieved_docs.extend(docs)
        ctx = format_context(docs)
        if not ctx:
            ctx = "No relevant lecture note excerpts found."
        per_question_blocks.append(
            f"### Extracted Question {idx}\n{question}\n\n"
            f"Relevant Lecture Note Excerpts:\n{ctx}"
        )

    sources = format_sources(all_retrieved_docs)
    questions_context = "\n\n====================================\n\n".join(
        per_question_blocks
    )
    cleaned_instructions = (instructions or "").strip() or "Answer all extracted questions clearly."

    def _solution_stream() -> Iterator[str]:
        chain = PAST_PAPER_SOLVER_PROMPT | chat_model
        yielded_any = False
        try:
            for chunk in chain.stream(
                {
                    "filename": filename,
                    "instructions": cleaned_instructions,
                    "questions_context": questions_context,
                }
            ):
                text = _extract_chunk_text(chunk.content)
                if text:
                    yielded_any = True
                    yield text
        except Exception as exc:
            raise RuntimeError(
                f"Failed to stream past paper solutions from Gemini: {exc}"
            ) from exc

        if not yielded_any:
            yield NOT_FOUND_RESPONSE

    return _solution_stream(), sources, questions
