"""ChatGPT & Gemini-inspired Streamlit Chat UI for the PDF RAG Assistant."""

from __future__ import annotations

import html
import tempfile
from pathlib import Path
from typing import Any

import streamlit as st

st.set_page_config(
    page_title="PDF RAG Assistant",
    page_icon="✨",
    layout="wide",
    initial_sidebar_state="expanded",
)

STARTER_PROMPTS: list[tuple[str, str]] = [
    ("📝", "Summarize this document"),
    ("🎯", "List the key takeaways"),
    ("💡", "Explain the main concepts simply"),
    ("❓", "Generate 5 study questions"),
]

CUSTOM_CSS = """
<style>
/* ===== Base Dark Theme Palette (ChatGPT / Gemini inspired) ===== */
:root {
    --bg-main: #131314;
    --bg-surface: #1E1F20;
    --bg-hover: #282A2C;
    --text-primary: #E3E3E3;
    --text-muted: #9AA0A6;
    --border-subtle: #333537;
    --accent: #8AB4F8;
    --accent-soft: rgba(138, 180, 248, 0.14);
}

html, body, [data-testid="stAppViewContainer"], .stApp {
    background-color: var(--bg-main) !important;
    color: var(--text-primary) !important;
    font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}

/* ===== Hide Default Streamlit Clutter (keep sidebar toggle accessible) ===== */
#MainMenu,
footer,
[data-testid="stDecoration"],
[data-testid="stStatusWidget"],
[data-testid="stAppDeployButton"],
.stDeployButton,
[data-testid="stToolbarActions"] {
    display: none !important;
}

[data-testid="stHeader"] {
    background: transparent !important;
}

/* Keep sidebar expand/collapse button clearly visible */
[data-testid="collapsedControl"],
[data-testid="stExpandSidebarButton"],
[data-testid="stSidebarCollapseButton"] {
    color: var(--text-primary) !important;
}

/* ===== Centered Main Chat Column ===== */
[data-testid="stMainBlockContainer"],
.main .block-container {
    max-width: 780px !important;
    margin: 0 auto !important;
    padding-top: 2rem !important;
    padding-bottom: 6.5rem !important;
    padding-left: 1.25rem !important;
    padding-right: 1.25rem !important;
}

/* ===== Minimal Dark Sidebar ===== */
[data-testid="stSidebar"] {
    background-color: var(--bg-surface) !important;
    border-right: 1px solid var(--border-subtle) !important;
}

[data-testid="stSidebar"] > div:first-child {
    padding-top: 1.25rem;
}

[data-testid="stSidebar"] .stMarkdown,
[data-testid="stSidebar"] label,
[data-testid="stSidebar"] p,
[data-testid="stSidebar"] span {
    color: var(--text-primary);
}

/* Sidebar primary "+ New Chat" button */
[data-testid="stSidebar"] .stButton > button {
    background-color: var(--bg-hover) !important;
    color: var(--text-primary) !important;
    border: 1px solid var(--border-subtle) !important;
    border-radius: 999px !important;
    padding: 0.55rem 1rem !important;
    font-weight: 500 !important;
    font-size: 0.92rem !important;
    transition: background-color 0.15s ease, border-color 0.15s ease;
}

[data-testid="stSidebar"] .stButton > button:hover {
    background-color: #323437 !important;
    border-color: #4A4D51 !important;
}

/* Sidebar file uploader */
[data-testid="stSidebar"] [data-testid="stFileUploader"] section {
    background-color: var(--bg-main) !important;
    border: 1px dashed var(--border-subtle) !important;
    border-radius: 14px !important;
    padding: 0.85rem !important;
}

[data-testid="stSidebar"] [data-testid="stFileUploader"] section:hover {
    border-color: var(--accent) !important;
    background-color: #18191B !important;
}

[data-testid="stSidebar"] [data-testid="stFileUploader"] button {
    background-color: var(--bg-hover) !important;
    color: var(--text-primary) !important;
    border: 1px solid var(--border-subtle) !important;
    border-radius: 999px !important;
}

/* Hide Streamlit's verbose built-in uploader file list in favor of clean chips */
[data-testid="stSidebar"] [data-testid="stFileUploaderFile"] {
    display: none !important;
}

.sidebar-section-label {
    font-size: 0.78rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
    margin: 1.35rem 0 0.55rem 0.15rem;
}

.ready-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.82rem;
    color: #81C995;
    margin: 0.25rem 0 0.65rem 0.15rem;
}

.ready-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background-color: #81C995;
    display: inline-block;
}

.pdf-chip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.55rem 0.75rem;
    margin-bottom: 0.45rem;
    border-radius: 12px;
    background-color: var(--bg-hover);
    border: 1px solid var(--border-subtle);
    font-size: 0.85rem;
    color: var(--text-primary);
    line-height: 1.35;
}

.pdf-chip-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.pdf-chip-meta {
    color: var(--text-muted);
    font-size: 0.78rem;
    white-space: nowrap;
    flex-shrink: 0;
}

.sidebar-empty-note {
    font-size: 0.84rem;
    color: var(--text-muted);
    padding: 0.25rem 0.15rem;
}

/* ===== Welcoming Empty State & Hero Greeting ===== */
.hero-wrap {
    text-align: center;
    padding: 3.75rem 0.5rem 2rem 0.5rem;
}

.hero-title {
    font-size: clamp(1.85rem, 3.2vw, 2.45rem);
    font-weight: 600;
    letter-spacing: -0.02em;
    margin: 0 0 0.6rem 0;
    background: linear-gradient(90deg, #E3E3E3 0%, #8AB4F8 58%, #C58AF9 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
}

.hero-subtitle {
    color: var(--text-muted);
    font-size: 1rem;
    margin: 0 auto;
    max-width: 540px;
    line-height: 1.5;
}

.onboarding-hint {
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 0.75rem 1.5rem;
    margin: 1.85rem auto 0 auto;
    padding: 1rem 1.35rem;
    max-width: 560px;
    border-radius: 16px;
    background-color: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    color: var(--text-primary);
    font-size: 0.92rem;
}

.onboarding-step {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
}

.step-num {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background-color: var(--accent-soft);
    color: var(--accent);
    font-size: 0.78rem;
    font-weight: 600;
}

/* Starter prompt cards in main area */
.main .stButton > button,
[data-testid="stMainBlockContainer"] .stButton > button {
    background-color: var(--bg-surface) !important;
    color: var(--text-primary) !important;
    border: 1px solid var(--border-subtle) !important;
    border-radius: 16px !important;
    padding: 0.95rem 1.1rem !important;
    text-align: left !important;
    justify-content: flex-start !important;
    font-size: 0.93rem !important;
    font-weight: 450 !important;
    min-height: 3.5rem !important;
    transition: background-color 0.16s ease, border-color 0.16s ease, transform 0.12s ease;
}

.main .stButton > button:hover,
[data-testid="stMainBlockContainer"] .stButton > button:hover {
    background-color: var(--bg-hover) !important;
    border-color: #4A4D51 !important;
    transform: translateY(-1px);
}

/* ===== Clean Chat Bubbles ===== */
[data-testid="stChatMessage"] {
    background-color: transparent !important;
    padding: 0.55rem 0 !important;
    gap: 0.85rem !important;
}

/* Right-align user messages as sleek rounded bubbles */
[data-testid="stChatMessage"]:has([data-testid="stChatMessageAvatarUser"]) {
    flex-direction: row-reverse !important;
}

[data-testid="stChatMessage"]:has([data-testid="stChatMessageAvatarUser"]) [data-testid="stChatMessageContent"] {
    background-color: var(--bg-hover) !important;
    border: 1px solid var(--border-subtle) !important;
    border-radius: 20px 20px 6px 20px !important;
    padding: 0.75rem 1.1rem !important;
    max-width: 78% !important;
    flex: 0 1 auto !important;
    margin-left: auto !important;
}

/* Assistant replies: open, airy, readable typography */
[data-testid="stChatMessage"]:has([data-testid="stChatMessageAvatarAssistant"]) [data-testid="stChatMessageContent"] {
    color: var(--text-primary) !important;
    line-height: 1.65 !important;
    font-size: 0.98rem !important;
    padding-top: 0.15rem !important;
}

[data-testid="stChatMessageContent"] p {
    line-height: 1.65 !important;
    margin-bottom: 0.65rem;
}

[data-testid="stChatMessageContent"] p:last-child {
    margin-bottom: 0;
}

/* ===== Compact, Unobtrusive Citations Expander ===== */
[data-testid="stChatMessage"] [data-testid="stExpander"] {
    margin-top: 0.75rem !important;
    border: 1px solid var(--border-subtle) !important;
    border-radius: 12px !important;
    background-color: var(--bg-surface) !important;
    overflow: hidden;
}

[data-testid="stChatMessage"] [data-testid="stExpander"] summary {
    padding: 0.45rem 0.85rem !important;
    font-size: 0.84rem !important;
    color: var(--text-muted) !important;
}

[data-testid="stChatMessage"] [data-testid="stExpander"] summary:hover {
    color: var(--text-primary) !important;
    background-color: var(--bg-hover) !important;
}

.citation-card {
    padding: 0.6rem 0.75rem;
    margin-bottom: 0.45rem;
    border-radius: 10px;
    background-color: var(--bg-main);
    border: 1px solid var(--border-subtle);
}

.citation-card:last-child {
    margin-bottom: 0;
}

.citation-badge {
    display: inline-block;
    font-size: 0.76rem;
    font-weight: 500;
    color: var(--accent);
    background-color: var(--accent-soft);
    padding: 0.16rem 0.55rem;
    border-radius: 999px;
    margin-bottom: 0.35rem;
}

.citation-excerpt {
    font-size: 0.84rem;
    color: var(--text-muted);
    line-height: 1.48;
    margin: 0;
}

/* ===== Sleek Rounded Pill Chat Input ===== */
[data-testid="stBottom"],
[data-testid="stBottomBlockContainer"] {
    background-color: var(--bg-main) !important;
}

[data-testid="stBottomBlockContainer"] {
    max-width: 780px !important;
    margin: 0 auto !important;
    padding-bottom: 1.25rem !important;
    padding-left: 1.25rem !important;
    padding-right: 1.25rem !important;
}

[data-testid="stChatInput"] {
    background-color: var(--bg-surface) !important;
    border: 1px solid var(--border-subtle) !important;
    border-radius: 28px !important;
    padding: 0.2rem 0.45rem !important;
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.28);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

[data-testid="stChatInput"]:focus-within {
    border-color: var(--accent) !important;
    box-shadow: 0 4px 24px rgba(138, 180, 248, 0.14);
}

[data-testid="stChatInput"] > div {
    background-color: transparent !important;
    border: none !important;
}

[data-testid="stChatInput"] textarea {
    color: var(--text-primary) !important;
    font-size: 0.96rem !important;
}

[data-testid="stChatInput"] textarea::placeholder {
    color: var(--text-muted) !important;
}

[data-testid="stChatInputSubmitButton"] {
    background-color: var(--bg-hover) !important;
    color: var(--text-primary) !important;
    border-radius: 50% !important;
}

[data-testid="stChatInputSubmitButton"]:hover {
    background-color: var(--accent) !important;
    color: #131314 !important;
}
</style>
"""

st.markdown(CUSTOM_CSS, unsafe_allow_html=True)

# Import backend modules cleanly so missing API keys display a friendly message
try:
    from src.config import EMBEDDING_MODEL, LLM_MODEL, LLM_THINKING_LEVEL, TOP_K, VECTORSTORE_DIR
    from src.ingest import ingest_pdfs
    from src.rag_chain import (
        create_chat_model,
        create_embeddings,
        load_vectorstore,
        prepare_rag_stream,
        vectorstore_exists,
    )
except ValueError:
    st.markdown(
        """
        <div class="hero-wrap">
            <h1 class="hero-title">Hi! Ask anything about your PDFs</h1>
            <p class="hero-subtitle">Please add your Google API key in <code>.env</code> and refresh to start chatting.</p>
        </div>
        """,
        unsafe_allow_html=True,
    )
    st.stop()


@st.cache_resource(show_spinner=False)
def get_embeddings_client(model_name: str = EMBEDDING_MODEL) -> Any:
    """Cache the Gemini embeddings client across reruns and user messages."""
    return create_embeddings(model_name=model_name)


@st.cache_resource(show_spinner=False)
def get_chat_client(
    model_name: str = LLM_MODEL,
    thinking_level: str | None = LLM_THINKING_LEVEL,
) -> Any:
    """Cache the Gemini chat client across reruns and user messages."""
    return create_chat_model(model_name=model_name, thinking_level=thinking_level)


@st.cache_resource(show_spinner=False)
def get_cached_vectorstore(vectorstore_dir: str, store_version: int = 0) -> Any | None:
    """Cache the loaded FAISS index in memory until invalidated by new uploads."""
    _ = store_version
    if not vectorstore_exists(vectorstore_dir):
        return None
    return load_vectorstore(
        vectorstore_dir=vectorstore_dir,
        embeddings=get_embeddings_client(),
    )


def _format_page_count(count: int) -> str:
    """Return a human-friendly page count string."""
    return "1 page" if count == 1 else f"{count} pages"


def _trim_excerpt(text: str, max_chars: int = 180) -> str:
    """Shorten a citation excerpt cleanly for compact display."""
    cleaned = " ".join((text or "").split())
    if len(cleaned) <= max_chars:
        return cleaned
    return cleaned[: max_chars - 1].rstrip() + "…"


def _friendly_pdf_error(exc: Exception) -> str:
    """Convert backend PDF ingestion exceptions into friendly, jargon-free text."""
    message = str(exc)
    lower = message.lower()
    if "no extractable text" in lower or "scanned" in lower:
        return (
            "We couldn't find readable text in that PDF. "
            "It looks like a scanned image or an empty document."
        )
    if "corrupted" in lower or "encrypted" in lower or "failed to parse" in lower:
        return (
            "We couldn't open that PDF. Please check that the file isn't "
            "damaged or password-protected."
        )
    if "not found" in lower:
        return "We couldn't read the uploaded file. Please try uploading it again."
    return "Something went wrong while reading your PDF. Please try again."


def _extract_doc_summaries(vectorstore: Any) -> list[dict[str, Any]]:
    """Return sorted ``[{"name": str, "pages": int}]`` entries from a loaded store."""
    docstore = getattr(vectorstore, "docstore", None)
    docs_dict = getattr(docstore, "_dict", {}) if docstore is not None else {}

    pages_by_file: dict[str, set[Any]] = {}
    for doc in docs_dict.values():
        metadata = getattr(doc, "metadata", {}) or {}
        filename = str(metadata.get("source", "Document.pdf"))
        page = metadata.get("page", 0)
        pages_by_file.setdefault(filename, set()).add(page)

    return [
        {"name": name, "pages": len(pages)}
        for name, pages in sorted(pages_by_file.items())
    ]


def _init_session_state() -> None:
    """Initialize session state and load previously saved PDFs from cache if present."""
    defaults: dict[str, Any] = {
        "messages": [],
        "indexed_docs": [],
        "store_hydrated": False,
        "store_version": 0,
        "last_upload_signature": None,
        "pending_prompt": None,
        "upload_error": None,
    }
    for key, value in defaults.items():
        if key not in st.session_state:
            st.session_state[key] = value

    if not st.session_state.store_hydrated and vectorstore_exists(VECTORSTORE_DIR):
        try:
            store = get_cached_vectorstore(
                VECTORSTORE_DIR,
                st.session_state.store_version,
            )
            st.session_state.indexed_docs = (
                _extract_doc_summaries(store) if store is not None else []
            )
        except Exception:
            st.session_state.indexed_docs = []
        finally:
            st.session_state.store_hydrated = True


def _auto_process_uploads(
    uploaded_files: list[Any],
    upload_signature: tuple[tuple[str, int], ...],
) -> None:
    """Automatically process newly uploaded PDFs once per unique upload selection."""
    st.session_state.upload_error = None

    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp_root = Path(tmp_dir)
        saved_paths: list[str] = []
        seen_names: set[str] = set()

        for uploaded_file in uploaded_files:
            safe_name = Path(uploaded_file.name).name
            if safe_name in seen_names:
                continue
            seen_names.add(safe_name)

            dest_path = tmp_root / safe_name
            dest_path.write_bytes(uploaded_file.getvalue())
            saved_paths.append(str(dest_path))

        spinner_label = (
            "Reading your PDF..."
            if len(saved_paths) == 1
            else "Reading your PDFs..."
        )
        try:
            with st.spinner(spinner_label):
                ingest_pdfs(saved_paths, save_path=VECTORSTORE_DIR)
                # Invalidate cached vectorstore so subsequent queries use the new PDFs
                get_cached_vectorstore.clear()
                st.session_state.store_version += 1
                store = get_cached_vectorstore(
                    VECTORSTORE_DIR,
                    st.session_state.store_version,
                )
        except Exception as exc:
            st.session_state.upload_error = _friendly_pdf_error(exc)
            st.session_state.last_upload_signature = upload_signature
            return

    st.session_state.indexed_docs = (
        _extract_doc_summaries(store) if store is not None else []
    )
    st.session_state.store_hydrated = True
    st.session_state.last_upload_signature = upload_signature


def _render_sources(sources: list[dict[str, Any]]) -> None:
    """Render compact, collapsed-by-default citations below an assistant reply."""
    if not sources:
        return

    count = len(sources)
    ref_word = "reference" if count == 1 else "references"
    with st.expander(f"📎 Sources · {count} {ref_word}", expanded=False):
        cards_html: list[str] = []
        for citation in sources:
            filename = html.escape(str(citation.get("source", "Document.pdf")))
            page = citation.get("page", 1)
            excerpt = html.escape(_trim_excerpt(str(citation.get("snippet", ""))))
            cards_html.append(
                f"""
                <div class="citation-card">
                    <span class="citation-badge">{filename} · Page {page}</span>
                    <p class="citation-excerpt">“{excerpt}”</p>
                </div>
                """
            )
        st.markdown("".join(cards_html), unsafe_allow_html=True)


def _render_sidebar() -> None:
    """Render the minimal ChatGPT/Gemini-style sidebar."""
    with st.sidebar:
        if st.button("＋  New Chat", width="stretch"):
            st.session_state.messages = []
            st.session_state.pending_prompt = None
            st.rerun()

        st.markdown(
            '<div class="sidebar-section-label">Your PDFs</div>',
            unsafe_allow_html=True,
        )

        uploaded_files = st.file_uploader(
            "Add PDFs",
            type=["pdf"],
            accept_multiple_files=True,
        )

        if uploaded_files:
            upload_signature = tuple(
                sorted((Path(f.name).name, int(f.size)) for f in uploaded_files)
            )
            if upload_signature != st.session_state.last_upload_signature:
                _auto_process_uploads(uploaded_files, upload_signature)

        if st.session_state.upload_error:
            st.error(st.session_state.upload_error)

        indexed_docs: list[dict[str, Any]] = st.session_state.indexed_docs
        if indexed_docs:
            st.markdown(
                '<div class="ready-badge"><span class="ready-dot"></span>Ready to chat</div>',
                unsafe_allow_html=True,
            )
            chips_html: list[str] = []
            for doc in indexed_docs:
                safe_name = html.escape(str(doc["name"]))
                pages_text = _format_page_count(int(doc.get("pages", 0)))
                chips_html.append(
                    f"""
                    <div class="pdf-chip" title="{safe_name}">
                        <span class="pdf-chip-name">📄 {safe_name}</span>
                        <span class="pdf-chip-meta">· {pages_text}</span>
                    </div>
                    """
                )
            st.markdown("".join(chips_html), unsafe_allow_html=True)
        else:
            st.markdown(
                '<div class="sidebar-empty-note">Add one or more PDFs above to get started.</div>',
                unsafe_allow_html=True,
            )


def _handle_question(question: str) -> None:
    """Submit a user question, stream the grounded reply live, and persist to history."""
    cleaned = question.strip()
    if not cleaned:
        return

    st.session_state.messages.append({"role": "user", "content": cleaned})
    with st.chat_message("user"):
        st.markdown(cleaned)

    with st.chat_message("assistant"):
        try:
            with st.spinner("Searching your PDFs..."):
                store = get_cached_vectorstore(
                    VECTORSTORE_DIR,
                    st.session_state.store_version,
                )
                token_stream, sources = prepare_rag_stream(
                    question=cleaned,
                    vectorstore_dir=VECTORSTORE_DIR,
                    top_k=TOP_K,
                    vectorstore=store,
                    llm=get_chat_client(),
                    embeddings=get_embeddings_client(),
                )

            streamed_output = st.write_stream(token_stream)
            answer = (
                streamed_output
                if isinstance(streamed_output, str)
                else "".join(str(part) for part in streamed_output)
            ).strip()

            if sources:
                _render_sources(sources)

            st.session_state.messages.append(
                {
                    "role": "assistant",
                    "content": answer,
                    "sources": sources,
                }
            )
        except Exception:
            st.error(
                "Sorry, I couldn't answer that right now. Please try asking again."
            )


def _render_empty_state(has_docs: bool) -> None:
    """Render the centered hero greeting and either onboarding hint or starter cards."""
    st.markdown(
        """
        <div class="hero-wrap">
            <h1 class="hero-title">Hi! Ask anything about your PDFs</h1>
            <p class="hero-subtitle">
                Get clear, accurate answers grounded directly in your documents—with exact page references.
            </p>
        </div>
        """,
        unsafe_allow_html=True,
    )

    if not has_docs:
        st.markdown(
            """
            <div class="onboarding-hint">
                <span class="onboarding-step">
                    <span class="step-num">1</span>
                    Upload a PDF in the sidebar
                </span>
                <span class="onboarding-step">
                    <span class="step-num">2</span>
                    Ask any question below
                </span>
            </div>
            """,
            unsafe_allow_html=True,
        )
        return

    # 2x2 grid of clickable starter prompt cards
    for row_start in range(0, len(STARTER_PROMPTS), 2):
        col_left, col_right = st.columns(2, gap="small")
        row_items = STARTER_PROMPTS[row_start : row_start + 2]
        for col, (icon, prompt_text) in zip((col_left, col_right), row_items):
            with col:
                if st.button(
                    f"{icon}  {prompt_text}",
                    key=f"starter_{prompt_text}",
                    width="stretch",
                ):
                    st.session_state.pending_prompt = prompt_text
                    st.rerun()


def _render_main_chat() -> None:
    """Render the centered chat area, empty state, message history, and pill input."""
    has_docs = (
        bool(st.session_state.indexed_docs)
        or vectorstore_exists(VECTORSTORE_DIR)
    )

    pending_prompt = st.session_state.pending_prompt
    if pending_prompt:
        st.session_state.pending_prompt = None

    if not st.session_state.messages and not pending_prompt:
        _render_empty_state(has_docs)
    else:
        for message in st.session_state.messages:
            role = message.get("role", "assistant")
            content = message.get("content", "")
            sources = message.get("sources", [])

            with st.chat_message(role):
                st.markdown(content)
                if role == "assistant" and sources:
                    _render_sources(sources)

    if pending_prompt and has_docs:
        _handle_question(pending_prompt)

    placeholder = (
        "Ask anything about your PDFs..."
        if has_docs
        else "Upload a PDF in the sidebar to start chatting..."
    )
    if user_prompt := st.chat_input(placeholder, disabled=not has_docs):
        if not st.session_state.messages:
            # Re-run cleanly so the empty-state hero clears before showing the first reply
            st.session_state.pending_prompt = user_prompt
            st.rerun()
        else:
            _handle_question(user_prompt)


def main() -> None:
    """Entry point for the Streamlit application."""
    _init_session_state()
    _render_sidebar()
    _render_main_chat()


if __name__ == "__main__":
    main()
