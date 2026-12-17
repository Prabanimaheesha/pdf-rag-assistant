"""ChatGPT Projects & Gemini-inspired Streamlit UI for the PDF RAG Assistant."""

from __future__ import annotations

import html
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
    --danger-soft: rgba(242, 139, 130, 0.16);
    --danger-text: #F28B82;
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
    padding-top: 1.5rem !important;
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
    padding-top: 1.15rem;
}

[data-testid="stSidebar"] .stMarkdown,
[data-testid="stSidebar"] label,
[data-testid="stSidebar"] p,
[data-testid="stSidebar"] span {
    color: var(--text-primary);
}

/* "+ New Project" popover button */
[data-testid="stSidebar"] [data-testid="stPopover"] > button {
    background-color: var(--bg-hover) !important;
    color: var(--text-primary) !important;
    border: 1px solid var(--border-subtle) !important;
    border-radius: 999px !important;
    padding: 0.55rem 1rem !important;
    font-weight: 500 !important;
    font-size: 0.92rem !important;
    transition: background-color 0.15s ease, border-color 0.15s ease;
}

[data-testid="stSidebar"] [data-testid="stPopover"] > button:hover {
    background-color: #323437 !important;
    border-color: #4A4D51 !important;
}

/* Popover panel styling */
[data-testid="stPopoverBody"] {
    background-color: var(--bg-surface) !important;
    border: 1px solid var(--border-subtle) !important;
    border-radius: 14px !important;
}

/* Sidebar project selector & action buttons */
[data-testid="stSidebar"] .stButton > button[kind="primary"] {
    background-color: var(--bg-hover) !important;
    color: var(--text-primary) !important;
    border: 1px solid rgba(138, 180, 248, 0.45) !important;
    border-radius: 11px !important;
    padding: 0.42rem 0.72rem !important;
    font-weight: 550 !important;
    font-size: 0.88rem !important;
    justify-content: flex-start !important;
    text-align: left !important;
}

[data-testid="stSidebar"] .stButton > button[kind="secondary"] {
    background-color: transparent !important;
    color: var(--text-primary) !important;
    border: 1px solid transparent !important;
    border-radius: 11px !important;
    padding: 0.42rem 0.72rem !important;
    font-weight: 450 !important;
    font-size: 0.88rem !important;
    justify-content: flex-start !important;
    text-align: left !important;
    transition: background-color 0.15s ease, border-color 0.15s ease;
}

[data-testid="stSidebar"] .stButton > button[kind="secondary"]:hover {
    background-color: var(--bg-hover) !important;
    border-color: var(--border-subtle) !important;
}

/* Compact icon/remove buttons inside sidebar columns */
[data-testid="stSidebar"] [data-testid="stHorizontalBlock"] [data-testid="stColumn"]:last-child .stButton > button {
    justify-content: center !important;
    padding: 0.35rem 0.35rem !important;
    color: var(--text-muted) !important;
    min-height: 2rem !important;
}

[data-testid="stSidebar"] [data-testid="stHorizontalBlock"] [data-testid="stColumn"]:last-child .stButton > button:hover {
    background-color: var(--danger-soft) !important;
    border-color: transparent !important;
    color: var(--danger-text) !important;
}

/* Sidebar file uploader */
[data-testid="stSidebar"] [data-testid="stFileUploader"] section {
    background-color: var(--bg-main) !important;
    border: 1px dashed var(--border-subtle) !important;
    border-radius: 14px !important;
    padding: 0.75rem !important;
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

[data-testid="stSidebar"] [data-testid="stFileUploaderFile"] {
    display: none !important;
}

.sidebar-section-label {
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-muted);
    margin: 1.25rem 0 0.5rem 0.15rem;
}

.ready-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.8rem;
    color: #81C995;
    margin: 0.25rem 0 0.55rem 0.15rem;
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
    gap: 0.4rem;
    padding: 0.46rem 0.68rem;
    border-radius: 10px;
    background-color: var(--bg-hover);
    border: 1px solid var(--border-subtle);
    font-size: 0.82rem;
    color: var(--text-primary);
    line-height: 1.3;
    min-height: 2.15rem;
}

.pdf-chip-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.pdf-chip-meta {
    color: var(--text-muted);
    font-size: 0.75rem;
    white-space: nowrap;
    flex-shrink: 0;
}

.sidebar-empty-note {
    font-size: 0.83rem;
    color: var(--text-muted);
    padding: 0.2rem 0.15rem;
}

/* ===== Active Project Header Pill ===== */
.project-header-wrap {
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 1.25rem;
}

.project-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.42rem 0.95rem;
    border-radius: 999px;
    background-color: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    font-size: 0.88rem;
    color: var(--text-primary);
    font-weight: 500;
}

.project-pill-meta {
    color: var(--text-muted);
    font-weight: 400;
}

/* ===== Welcoming Empty State & Hero Greeting ===== */
.hero-wrap {
    text-align: center;
    padding: 2.75rem 0.5rem 1.85rem 0.5rem;
}

.hero-title {
    font-size: clamp(1.8rem, 3.1vw, 2.35rem);
    font-weight: 600;
    letter-spacing: -0.02em;
    margin: 0 0 0.6rem 0;
    background: linear-gradient(90deg, #E3E3E3 0%, #8AB4F8 58%, #C58AF9 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
}

.hero-subtitle {
    color: var(--text-muted);
    font-size: 0.98rem;
    margin: 0 auto;
    max-width: 540px;
    line-height: 1.5;
}

.onboarding-hint {
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 0.75rem 1.5rem;
    margin: 1.75rem auto 0 auto;
    padding: 1rem 1.35rem;
    max-width: 580px;
    border-radius: 16px;
    background-color: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    color: var(--text-primary);
    font-size: 0.91rem;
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
    from src.config import EMBEDDING_MODEL, LLM_MODEL, LLM_THINKING_LEVEL, TOP_K
    from src.rag_chain import (
        create_chat_model,
        create_embeddings,
        load_vectorstore,
        prepare_rag_stream,
        vectorstore_exists,
    )
    from src.workspace_manager import (
        add_pdfs_to_project,
        clear_chat_history,
        create_project,
        delete_project,
        get_project_faiss_dir,
        list_projects,
        load_chat_history,
        remove_pdf_from_project,
        save_chat_history,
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
    """Cache the Gemini embeddings client across reruns and projects."""
    return create_embeddings(model_name=model_name)


@st.cache_resource(show_spinner=False)
def get_chat_client(
    model_name: str = LLM_MODEL,
    thinking_level: str | None = LLM_THINKING_LEVEL,
) -> Any:
    """Cache the Gemini chat client across reruns and projects."""
    return create_chat_model(model_name=model_name, thinking_level=thinking_level)


@st.cache_resource(show_spinner=False)
def get_cached_project_vectorstore(
    project_id: str,
    index_version: int,
) -> Any | None:
    """Cache an isolated project's loaded index keyed by ``(project_id, index_version)``."""
    _ = index_version
    index_dir = get_project_faiss_dir(project_id)
    if not vectorstore_exists(str(index_dir)):
        return None
    return load_vectorstore(
        vectorstore_dir=str(index_dir),
        embeddings=get_embeddings_client(),
    )


def _format_page_count(count: int) -> str:
    """Return a human-friendly page count string."""
    return "1 page" if count == 1 else f"{count} pages"


def _format_pdf_count(count: int) -> str:
    """Return a human-friendly PDF count label."""
    if count == 0:
        return "No PDFs yet"
    return "1 PDF" if count == 1 else f"{count} PDFs"


def _trim_excerpt(text: str, max_chars: int = 180) -> str:
    """Shorten a citation excerpt cleanly for compact display."""
    cleaned = " ".join((text or "").split())
    if len(cleaned) <= max_chars:
        return cleaned
    return cleaned[: max_chars - 1].rstrip() + "…"


def _friendly_pdf_error(exc: Exception) -> str:
    """Convert backend PDF errors into friendly, jargon-free guidance."""
    lower = str(exc).lower()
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
    return "Something went wrong while reading your PDF. Please try again."


def _init_session_state(projects: list[dict[str, Any]]) -> None:
    """Initialize Streamlit session state and ensure active project selection is valid."""
    defaults: dict[str, Any] = {
        "active_project_id": None,
        "pending_prompt": None,
        "project_error": None,
        "upload_error": None,
        "upload_notice": None,
        "uploader_nonces": {},
        "failed_upload_signatures": {},
    }
    for key, value in defaults.items():
        if key not in st.session_state:
            st.session_state[key] = value

    project_ids = [str(p["id"]) for p in projects]
    if not project_ids:
        st.session_state.active_project_id = None
    elif st.session_state.active_project_id not in project_ids:
        st.session_state.active_project_id = project_ids[0]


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


def _render_sidebar(
    projects: list[dict[str, Any]],
    active_project: dict[str, Any] | None,
) -> None:
    """Render the ChatGPT Projects-style sidebar."""
    with st.sidebar:
        # 1. Prominent "+ New Project" creation control
        with st.popover("＋  New Project", width="stretch"):
            with st.form("create_project_form", clear_on_submit=True):
                new_name = st.text_input(
                    "Project name",
                    placeholder="e.g. Multimedia, XML, Biology",
                )
                submitted = st.form_submit_button(
                    "Create Project",
                    type="primary",
                    width="stretch",
                )
                if submitted:
                    try:
                        created = create_project(new_name)
                        st.session_state.active_project_id = created["id"]
                        st.session_state.pending_prompt = None
                        st.session_state.project_error = None
                        st.session_state.upload_error = None
                        st.session_state.upload_notice = None
                        st.rerun()
                    except ValueError as exc:
                        st.session_state.project_error = str(exc)

        if st.session_state.project_error:
            st.error(st.session_state.project_error)

        # 2. Projects list
        st.markdown(
            '<div class="sidebar-section-label">Projects</div>',
            unsafe_allow_html=True,
        )

        if not projects:
            st.markdown(
                '<div class="sidebar-empty-note">No projects yet. Create one above to get started.</div>',
                unsafe_allow_html=True,
            )
            return

        active_id = str(active_project["id"]) if active_project else None

        for project in projects:
            pid = str(project["id"])
            pname = str(project["name"])
            is_active = pid == active_id

            col_proj, col_del = st.columns(
                [0.82, 0.18],
                gap="small",
                vertical_alignment="center",
            )
            with col_proj:
                if st.button(
                    f"📁  {pname}",
                    key=f"select_project_{pid}",
                    type="primary" if is_active else "secondary",
                    width="stretch",
                ):
                    if not is_active:
                        st.session_state.active_project_id = pid
                        st.session_state.pending_prompt = None
                        st.session_state.project_error = None
                        st.session_state.upload_error = None
                        st.session_state.upload_notice = None
                        st.rerun()
            with col_del:
                if st.button(
                    "×",
                    key=f"delete_project_{pid}",
                    help=f"Delete {pname}",
                    width="stretch",
                ):
                    try:
                        delete_project(pid)
                        get_cached_project_vectorstore.clear()
                        if is_active:
                            remaining = [p["id"] for p in projects if p["id"] != pid]
                            st.session_state.active_project_id = (
                                remaining[0] if remaining else None
                            )
                        st.session_state.pending_prompt = None
                        st.session_state.upload_error = None
                        st.session_state.upload_notice = None
                        st.rerun()
                    except Exception:
                        st.session_state.project_error = (
                            "Couldn't delete that project. Please try again."
                        )

        if active_project is None:
            return

        # 3. Active Project Files section
        st.markdown(
            '<div class="sidebar-section-label">Project Files</div>',
            unsafe_allow_html=True,
        )

        nonce = int(st.session_state.uploader_nonces.get(active_id, 0))
        uploaded_files = st.file_uploader(
            "Add PDFs",
            type=["pdf"],
            accept_multiple_files=True,
            key=f"uploader_{active_id}_{nonce}",
        )

        if uploaded_files:
            upload_sig = tuple(
                sorted((Path(f.name).name, int(f.size)) for f in uploaded_files)
            )
            failed_sig = st.session_state.failed_upload_signatures.get(active_id)
            if upload_sig != failed_sig:
                spinner_label = (
                    "Reading your PDF..."
                    if len(uploaded_files) == 1
                    else "Reading your PDFs..."
                )
                try:
                    with st.spinner(spinner_label):
                        outcome = add_pdfs_to_project(
                            active_id,
                            uploaded_files,
                            embeddings=get_embeddings_client(),
                        )
                    st.session_state.upload_error = None
                    st.session_state.failed_upload_signatures.pop(active_id, None)
                    skipped = outcome.get("skipped_files", [])
                    added = outcome.get("added_files", [])
                    if skipped and not added:
                        st.session_state.upload_notice = (
                            "Already in this project: " + ", ".join(skipped)
                        )
                    else:
                        st.session_state.upload_notice = None
                    st.session_state.uploader_nonces[active_id] = nonce + 1
                    st.rerun()
                except Exception as exc:
                    st.session_state.upload_error = _friendly_pdf_error(exc)
                    st.session_state.upload_notice = None
                    st.session_state.failed_upload_signatures[active_id] = upload_sig

        if st.session_state.upload_error:
            st.error(st.session_state.upload_error)
        elif st.session_state.upload_notice:
            st.info(st.session_state.upload_notice)

        project_pdfs: list[dict[str, Any]] = list(active_project.get("pdfs", []))
        if project_pdfs:
            st.markdown(
                '<div class="ready-badge"><span class="ready-dot"></span>Ready to chat</div>',
                unsafe_allow_html=True,
            )
            for pdf in project_pdfs:
                filename = str(pdf.get("filename", "Document.pdf"))
                pages_text = _format_page_count(int(pdf.get("pages", 0)))
                safe_name = html.escape(filename)

                col_chip, col_rm = st.columns(
                    [0.84, 0.16],
                    gap="small",
                    vertical_alignment="center",
                )
                with col_chip:
                    st.markdown(
                        f"""
                        <div class="pdf-chip" title="{safe_name}">
                            <span class="pdf-chip-name">📄 {safe_name}</span>
                            <span class="pdf-chip-meta">· {pages_text}</span>
                        </div>
                        """,
                        unsafe_allow_html=True,
                    )
                with col_rm:
                    if st.button(
                        "×",
                        key=f"remove_pdf_{active_id}_{filename}",
                        help=f"Remove {filename}",
                        width="stretch",
                    ):
                        try:
                            with st.spinner("Updating project files..."):
                                remove_pdf_from_project(
                                    active_id,
                                    filename,
                                    embeddings=get_embeddings_client(),
                                )
                            get_cached_project_vectorstore.clear()
                            st.session_state.upload_error = None
                            st.session_state.upload_notice = None
                            st.rerun()
                        except Exception:
                            st.session_state.upload_error = (
                                "Couldn't remove that PDF. Please try again."
                            )
        else:
            st.markdown(
                '<div class="sidebar-empty-note">Add PDFs above to start chatting in this project.</div>',
                unsafe_allow_html=True,
            )

        # 4. Clear Chat (active project only)
        st.divider()
        current_history = load_chat_history(active_id)
        if st.button(
            "Clear Chat",
            key=f"clear_chat_{active_id}",
            width="stretch",
            disabled=not current_history,
        ):
            clear_chat_history(active_id)
            st.session_state.pending_prompt = None
            st.rerun()


def _handle_question(
    project: dict[str, Any],
    messages: list[dict[str, Any]],
    question: str,
) -> None:
    """Stream a grounded answer strictly from ``project``'s PDFs and persist chat history."""
    cleaned = question.strip()
    if not cleaned:
        return

    project_id = str(project["id"])
    index_version = int(project.get("index_version", 0))
    faiss_dir = get_project_faiss_dir(project_id)

    messages.append({"role": "user", "content": cleaned})
    with st.chat_message("user"):
        st.markdown(cleaned)

    with st.chat_message("assistant"):
        try:
            with st.spinner("Searching your PDFs..."):
                store = get_cached_project_vectorstore(project_id, index_version)
                token_stream, sources = prepare_rag_stream(
                    question=cleaned,
                    vectorstore_dir=str(faiss_dir),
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

            messages.append(
                {
                    "role": "assistant",
                    "content": answer,
                    "sources": sources,
                }
            )
            save_chat_history(project_id, messages)
        except Exception:
            st.error(
                "Sorry, I couldn't answer that right now. Please try asking again."
            )


def _render_no_projects_state() -> None:
    """Display friendly onboarding when no projects exist yet."""
    st.markdown(
        """
        <div class="hero-wrap">
            <h1 class="hero-title">Hi! Organize your PDFs into Projects</h1>
            <p class="hero-subtitle">
                Create a dedicated project for each subject so your documents and chats stay neatly separated.
            </p>
            <div class="onboarding-hint">
                <span class="onboarding-step">
                    <span class="step-num">1</span>
                    Click "+ New Project" in the sidebar
                </span>
                <span class="onboarding-step">
                    <span class="step-num">2</span>
                    Upload PDFs and start chatting
                </span>
            </div>
        </div>
        """,
        unsafe_allow_html=True,
    )
    st.chat_input(
        "Create a project in the sidebar to start chatting...",
        disabled=True,
    )


def _render_empty_project_state(project: dict[str, Any], has_pdfs: bool) -> None:
    """Display centered greeting and either PDF upload prompt or starter prompt cards."""
    safe_name = html.escape(str(project["name"]))

    if not has_pdfs:
        st.markdown(
            f"""
            <div class="hero-wrap">
                <h1 class="hero-title">Welcome to {safe_name}</h1>
                <p class="hero-subtitle">
                    Upload one or more PDFs in the sidebar to ask questions grounded strictly in this project.
                </p>
                <div class="onboarding-hint">
                    <span class="onboarding-step">
                        <span class="step-num">1</span>
                        Add PDFs under Project Files in the sidebar
                    </span>
                    <span class="onboarding-step">
                        <span class="step-num">2</span>
                        Ask any question below
                    </span>
                </div>
            </div>
            """,
            unsafe_allow_html=True,
        )
        return

    st.markdown(
        f"""
        <div class="hero-wrap">
            <h1 class="hero-title">Ask anything about {safe_name}</h1>
            <p class="hero-subtitle">
                Answers are grounded strictly in this project’s PDFs—with exact page references.
            </p>
        </div>
        """,
        unsafe_allow_html=True,
    )

    for row_start in range(0, len(STARTER_PROMPTS), 2):
        col_left, col_right = st.columns(2, gap="small")
        row_items = STARTER_PROMPTS[row_start : row_start + 2]
        for col, (icon, prompt_text) in zip((col_left, col_right), row_items):
            with col:
                if st.button(
                    f"{icon}  {prompt_text}",
                    key=f"starter_{project['id']}_{prompt_text}",
                    width="stretch",
                ):
                    st.session_state.pending_prompt = prompt_text
                    st.rerun()


def _render_main_chat(active_project: dict[str, Any] | None) -> None:
    """Render the active project header, empty states, chat history, and pill input."""
    if active_project is None:
        _render_no_projects_state()
        return

    project_id = str(active_project["id"])
    project_name = str(active_project["name"])
    project_pdfs = list(active_project.get("pdfs", []))
    pdf_count = len(project_pdfs)
    has_pdfs = pdf_count > 0

    safe_name = html.escape(project_name)
    pdf_count_label = _format_pdf_count(pdf_count)
    st.markdown(
        f"""
        <div class="project-header-wrap">
            <span class="project-pill">
                📁 {safe_name}
                <span class="project-pill-meta">· {pdf_count_label}</span>
            </span>
        </div>
        """,
        unsafe_allow_html=True,
    )

    messages = load_chat_history(project_id)
    pending_prompt = st.session_state.pending_prompt
    if pending_prompt:
        st.session_state.pending_prompt = None

    if not has_pdfs:
        _render_empty_project_state(active_project, has_pdfs=False)
        st.chat_input(
            f"Add a PDF to {project_name} to start chatting...",
            disabled=True,
        )
        return

    if not messages and not pending_prompt:
        _render_empty_project_state(active_project, has_pdfs=True)
    else:
        for message in messages:
            role = message.get("role", "assistant")
            content = message.get("content", "")
            sources = message.get("sources", [])

            with st.chat_message(role):
                st.markdown(content)
                if role == "assistant" and sources:
                    _render_sources(sources)

    if pending_prompt:
        _handle_question(active_project, messages, pending_prompt)

    if user_prompt := st.chat_input(f"Ask anything about {project_name}..."):
        if not messages:
            st.session_state.pending_prompt = user_prompt
            st.rerun()
        else:
            _handle_question(active_project, messages, user_prompt)


def main() -> None:
    """Entry point for the Projects-enabled PDF RAG Assistant."""
    projects = list_projects()
    _init_session_state(projects)

    active_id = st.session_state.active_project_id
    active_project = next((p for p in projects if p["id"] == active_id), None)

    _render_sidebar(projects, active_project)
    _render_main_chat(active_project)


if __name__ == "__main__":
    main()
