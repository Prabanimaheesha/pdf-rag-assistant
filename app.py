"""Streamlit Chat UI for the PDF RAG Assistant."""

from __future__ import annotations

import html
import tempfile
from pathlib import Path
from typing import Any

import streamlit as st

st.set_page_config(
    page_title="PDF RAG Assistant",
    page_icon="📄",
    layout="wide",
    initial_sidebar_state="expanded",
)

# Subtle dark-friendly CSS polish that respects Streamlit's active theme
st.markdown(
    """
    <style>
    .block-container {
        padding-top: 1.75rem;
        padding-bottom: 2.5rem;
        max-width: 1100px;
    }
    .app-subtitle {
        opacity: 0.75;
        font-size: 0.98rem;
        margin-top: -0.5rem;
        margin-bottom: 1.25rem;
    }
    .doc-pill {
        display: block;
        padding: 0.45rem 0.7rem;
        margin-bottom: 0.4rem;
        border-radius: 0.5rem;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background-color: rgba(148, 163, 184, 0.08);
        font-size: 0.88rem;
        word-break: break-word;
    }
    .citation-header {
        font-weight: 600;
        font-size: 0.9rem;
        margin-bottom: 0.3rem;
    }
    .citation-snippet {
        font-size: 0.88rem;
        opacity: 0.88;
        line-height: 1.45;
    }
    </style>
    """,
    unsafe_allow_html=True,
)

# Import backend modules gracefully so missing API keys display a clean UI error
try:
    from src.config import LLM_MODEL, TOP_K, VECTORSTORE_DIR
    from src.ingest import ingest_pdfs
    from src.rag_chain import ask_question, load_vectorstore, vectorstore_exists
except ValueError as config_exc:
    st.title("📄 PDF RAG Assistant")
    st.error(f"Configuration error: {config_exc}")
    st.stop()


def _extract_index_metadata(vectorstore: Any) -> tuple[list[str], dict[str, int]]:
    """Derive indexed filenames and summary stats from an existing FAISS store."""
    docstore = getattr(vectorstore, "docstore", None)
    docs_dict = getattr(docstore, "_dict", {}) if docstore is not None else {}

    filenames: set[str] = set()
    page_keys: set[tuple[str, Any]] = set()

    for doc in docs_dict.values():
        metadata = getattr(doc, "metadata", {}) or {}
        source = str(metadata.get("source", "Unknown document"))
        page = metadata.get("page", 0)
        filenames.add(source)
        page_keys.add((source, page))

    sorted_files = sorted(filenames)
    stats = {
        "files_processed": len(sorted_files),
        "total_pages": len(page_keys),
        "total_chunks": len(docs_dict),
    }
    return sorted_files, stats


def _init_session_state() -> None:
    """Initialize Streamlit session state and hydrate from an existing FAISS index."""
    if "messages" not in st.session_state:
        st.session_state.messages = []
    if "indexed_files" not in st.session_state:
        st.session_state.indexed_files = []
    if "ingestion_stats" not in st.session_state:
        st.session_state.ingestion_stats = None
    if "vectorstore" not in st.session_state:
        st.session_state.vectorstore = None
    if "index_hydrated" not in st.session_state:
        st.session_state.index_hydrated = False

    if not st.session_state.index_hydrated and vectorstore_exists(VECTORSTORE_DIR):
        try:
            store = load_vectorstore(VECTORSTORE_DIR)
            files, stats = _extract_index_metadata(store)
            st.session_state.vectorstore = store
            st.session_state.indexed_files = files
            st.session_state.ingestion_stats = stats
        except Exception as exc:
            st.warning(
                f"Found an existing vectorstore in `{VECTORSTORE_DIR}`, "
                f"but could not load it automatically: {exc}"
            )
        finally:
            st.session_state.index_hydrated = True


def _process_uploaded_pdfs(uploaded_files: list[Any]) -> None:
    """Save uploaded PDFs to a temporary folder, run ingestion, and update state."""
    if not uploaded_files:
        st.warning("Please upload at least one PDF file first.")
        return

    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp_root = Path(tmp_dir)
        saved_paths: list[str] = []
        clean_names: list[str] = []
        seen_names: set[str] = set()

        for uploaded_file in uploaded_files:
            safe_name = Path(uploaded_file.name).name
            if safe_name in seen_names:
                continue
            seen_names.add(safe_name)

            dest_path = tmp_root / safe_name
            dest_path.write_bytes(uploaded_file.getvalue())
            saved_paths.append(str(dest_path))
            clean_names.append(safe_name)

        try:
            with st.spinner("Processing PDFs, creating embeddings, and building FAISS index..."):
                stats = ingest_pdfs(saved_paths, save_path=VECTORSTORE_DIR)
                store = load_vectorstore(VECTORSTORE_DIR)
        except (ValueError, FileNotFoundError) as exc:
            st.error(f"Could not process PDF(s): {exc}")
            return
        except RuntimeError as exc:
            st.error(f"Indexing failed: {exc}")
            return
        except Exception as exc:
            st.error(f"An unexpected error occurred while processing PDFs: {exc}")
            return

    st.session_state.vectorstore = store
    st.session_state.indexed_files = sorted(clean_names)
    st.session_state.ingestion_stats = stats
    st.session_state.index_hydrated = True

    st.success(
        f"Indexed {stats['files_processed']} file(s) "
        f"({stats['total_pages']} page(s), {stats['total_chunks']} chunk(s))."
    )


def _render_sources(sources: list[dict[str, Any]]) -> None:
    """Display retrieved citations inside an expandable section."""
    if not sources:
        return

    with st.expander(f"Sources & Citations ({len(sources)})", expanded=False):
        for idx, citation in enumerate(sources, start=1):
            filename = str(citation.get("source", "Unknown document"))
            page = citation.get("page", 1)
            snippet = str(citation.get("snippet", "")).strip()

            with st.container(border=True):
                st.markdown(f"**{idx}. `{filename}` — Page {page}**")
                if snippet:
                    st.caption(f'"{snippet}"')


def _render_sidebar() -> None:
    """Render the sidebar for PDF uploads, indexing controls, and chat management."""
    with st.sidebar:
        st.header("📚 Document Knowledge Base")
        st.caption("Upload one or more text-based PDFs to index locally with FAISS.")

        uploaded_files = st.file_uploader(
            "Upload PDF files",
            type=["pdf"],
            accept_multiple_files=True,
            help="Select one or more PDF documents. Scanned image-only PDFs without text cannot be indexed.",
        )

        if st.button(
            "Process PDFs",
            type="primary",
            width="stretch",
            disabled=not uploaded_files,
        ):
            _process_uploaded_pdfs(uploaded_files)

        stats = st.session_state.ingestion_stats
        if stats:
            st.divider()
            st.subheader("Index Summary")
            col_pages, col_chunks = st.columns(2)
            col_pages.metric("Pages", stats.get("total_pages", 0))
            col_chunks.metric("Chunks", stats.get("total_chunks", 0))

        st.divider()
        st.subheader("Indexed Documents")
        indexed_files: list[str] = st.session_state.indexed_files
        if indexed_files:
            for filename in indexed_files:
                safe_label = html.escape(filename)
                st.markdown(
                    f'<div class="doc-pill">📄 {safe_label}</div>',
                    unsafe_allow_html=True,
                )
        else:
            st.caption("No documents indexed yet.")

        st.divider()
        if st.button(
            "Clear Chat",
            width="stretch",
            disabled=not st.session_state.messages,
        ):
            st.session_state.messages = []
            st.rerun()

        st.caption(f"Model: `{LLM_MODEL}` · Top-K: `{TOP_K}`")


def _render_chat_interface() -> None:
    """Render the main header, empty-state guidance, chat history, and query input."""
    st.title("📄 PDF RAG Assistant")
    st.markdown(
        '<p class="app-subtitle">'
        "Ask natural language questions grounded strictly in your uploaded PDF documents, "
        "backed by exact page citations."
        "</p>",
        unsafe_allow_html=True,
    )

    has_index = (
        st.session_state.vectorstore is not None or vectorstore_exists(VECTORSTORE_DIR)
    )

    if not has_index:
        st.info(
            "No indexed PDFs found yet. Use the sidebar on the left to upload one or more "
            "PDF documents and click **Process PDFs** to get started."
        )
        st.chat_input(
            "Upload and process a PDF in the sidebar to start asking questions...",
            disabled=True,
        )
        return

    if not st.session_state.messages:
        st.caption(
            "Documents are ready. Ask a question below — answers are strictly grounded in "
            "the indexed PDFs."
        )

    # Render existing chat history
    for message in st.session_state.messages:
        role = message.get("role", "assistant")
        content = message.get("content", "")
        sources = message.get("sources", [])

        with st.chat_message(role):
            st.markdown(content)
            if role == "assistant" and sources:
                _render_sources(sources)

    # Handle new user question
    if prompt := st.chat_input("Ask a question about your uploaded PDF(s)..."):
        cleaned_prompt = prompt.strip()
        if not cleaned_prompt:
            return

        st.session_state.messages.append({"role": "user", "content": cleaned_prompt})
        with st.chat_message("user"):
            st.markdown(cleaned_prompt)

        with st.chat_message("assistant"):
            try:
                with st.spinner("Searching documents and generating grounded answer..."):
                    result = ask_question(
                        question=cleaned_prompt,
                        vectorstore_dir=VECTORSTORE_DIR,
                        top_k=TOP_K,
                        vectorstore=st.session_state.vectorstore,
                    )
                answer = str(result.get("answer", ""))
                sources = result.get("sources", [])

                st.markdown(answer)
                if sources:
                    _render_sources(sources)

                st.session_state.messages.append(
                    {
                        "role": "assistant",
                        "content": answer,
                        "sources": sources,
                    }
                )
            except FileNotFoundError as exc:
                st.error(str(exc))
            except (ValueError, RuntimeError) as exc:
                st.error(f"Unable to answer question: {exc}")
            except Exception as exc:
                st.error(f"An unexpected error occurred while generating the answer: {exc}")


def main() -> None:
    """Entry point for the Streamlit PDF RAG Assistant application."""
    _init_session_state()
    _render_sidebar()
    _render_chat_interface()


if __name__ == "__main__":
    main()
