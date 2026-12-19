"""Local project workspace manager for isolated PDF collections and multi-chat threads.

Projects are persisted inside ``<VECTORSTORE_DIR>/projects/<project_id>/`` so
all local project files remain automatically ignored by ``.gitignore``.

Directory layout per project::

    vectorstore/projects/<project_id>/
    ├── metadata.json          # id, name, created_at, index_version, pdfs[], custom_rules
    ├── pdfs/                  # saved copies of the project's uploaded PDFs
    ├── faiss_index/           # isolated FAISS vectorstore for this project only
    └── chats/
        ├── chats_index.json   # [{id, title, created_at, updated_at, message_count}]
        └── <chat_id>.json     # {id, title, created_at, updated_at, messages: [...]}
"""

from __future__ import annotations

import json
import re
import shutil
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from langchain_google_genai import GoogleGenerativeAIEmbeddings
from pypdf import PdfReader

from src.config import VECTORSTORE_DIR
from src.ingest import create_vectorstore, ingest_pdfs, load_pdfs, split_documents
from src.rag_chain import load_vectorstore, vectorstore_exists

METADATA_FILENAME: str = "metadata.json"
LEGACY_CHAT_HISTORY_FILENAME: str = "chat_history.json"
CHATS_SUBDIR: str = "chats"
CHATS_INDEX_FILENAME: str = "chats_index.json"
PDFS_SUBDIR: str = "pdfs"
FAISS_SUBDIR: str = "faiss_index"
DEFAULT_CHAT_TITLE: str = "New Chat"

_VALID_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,80}$")


def _utc_now_iso() -> str:
    """Return the current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat()


def get_projects_root(base_dir: str | Path | None = None) -> Path:
    """Return the root directory where local projects are stored."""
    if base_dir is not None:
        return Path(base_dir)
    return Path(VECTORSTORE_DIR) / "projects"


def _validate_safe_id(identifier: str, label: str = "identifier") -> str:
    """Ensure an ID is a safe filesystem name without path traversal."""
    cleaned = (identifier or "").strip()
    if not _VALID_ID_RE.match(cleaned):
        raise ValueError(f"Invalid {label}: '{identifier}'.")
    return cleaned


def get_project_dir(
    project_id: str,
    base_dir: str | Path | None = None,
) -> Path:
    """Return the directory path for ``project_id``."""
    safe_id = _validate_safe_id(project_id, "project identifier")
    return get_projects_root(base_dir) / safe_id


def get_project_faiss_dir(
    project_id: str,
    base_dir: str | Path | None = None,
) -> Path:
    """Return the isolated FAISS index directory for ``project_id``."""
    return get_project_dir(project_id, base_dir=base_dir) / FAISS_SUBDIR


def get_project_pdf_path(
    project_id: str,
    filename: str,
    base_dir: str | Path | None = None,
) -> Path:
    """Resolve and strictly validate the path to a stored PDF inside ``pdfs/``.

    Enforces strict path-traversal protection so the resolved path always stays
    directly inside ``projects/<project_id>/pdfs/``.

    Raises:
        ValueError: If ``project_id`` or ``filename`` is invalid or attempts path traversal.
        FileNotFoundError: If the project or PDF file does not exist on disk.
    """
    raw_name = (filename or "").strip()
    if (
        not raw_name
        or "/" in raw_name
        or "\\" in raw_name
        or "\x00" in raw_name
        or raw_name in (".", "..")
        or ".." in Path(raw_name).parts
    ):
        raise ValueError("Invalid PDF filename.")

    project_dir = get_project_dir(project_id, base_dir=base_dir)
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Project '{project_id}' does not exist.")

    pdfs_dir = (project_dir / PDFS_SUBDIR).resolve()
    candidate = (pdfs_dir / raw_name).resolve()

    if not candidate.is_relative_to(pdfs_dir) or candidate.parent != pdfs_dir:
        raise ValueError("Invalid PDF filename.")

    if not candidate.is_file():
        raise FileNotFoundError(
            f"PDF '{raw_name}' is not stored on disk for project '{project_id}'."
        )

    return candidate


def _slugify_name(name: str) -> str:
    """Create a filesystem-safe lowercase slug from a project name."""
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug[:36] or "project"


def _write_json(path: Path, payload: Any) -> None:
    """Write JSON atomically with UTF-8 encoding."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    tmp_path.replace(path)


def _derive_short_title(text: str, max_chars: int = 48) -> str:
    """Derive a clean short title from an initial user message."""
    cleaned = " ".join((text or "").split())
    if not cleaned:
        return "Previous Chat"
    if len(cleaned) <= max_chars:
        return cleaned
    truncated = cleaned[: max_chars - 1].rsplit(" ", 1)[0].strip()
    return (truncated or cleaned[: max_chars - 1]).rstrip(".,;:!?") + "…"


def _read_metadata(project_dir: Path) -> dict[str, Any]:
    """Load and normalize ``metadata.json`` from ``project_dir``."""
    meta_path = project_dir / METADATA_FILENAME
    if not meta_path.is_file():
        raise FileNotFoundError(f"Project metadata not found in '{project_dir}'.")

    data = json.loads(meta_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"Corrupted project metadata in '{meta_path}'.")

    data.setdefault("id", project_dir.name)
    data.setdefault("name", project_dir.name)
    data.setdefault("created_at", "")
    data.setdefault("index_version", 0)
    data.setdefault("pdfs", [])
    data.setdefault("custom_rules", "")
    return data


def _save_metadata(project_dir: Path, metadata: dict[str, Any]) -> None:
    """Persist ``metadata.json`` inside ``project_dir``."""
    _write_json(project_dir / METADATA_FILENAME, metadata)


def _clear_faiss_files(faiss_dir: Path) -> None:
    """Remove saved FAISS index files from ``faiss_dir`` while keeping the directory."""
    if not faiss_dir.exists():
        return
    for name in ("index.faiss", "index.pkl"):
        candidate = faiss_dir / name
        if candidate.is_file():
            candidate.unlink()


def _extract_upload_name_and_bytes(item: Any) -> tuple[str, bytes]:
    """Normalize a Streamlit ``UploadedFile``, path, or ``(name, bytes)`` pair."""
    if isinstance(item, (str, Path)):
        path = Path(item)
        if not path.is_file():
            raise FileNotFoundError(f"PDF file not found: '{path}'")
        return path.name, path.read_bytes()

    if isinstance(item, tuple) and len(item) == 2:
        raw_name, raw_bytes = item
        return Path(str(raw_name)).name, bytes(raw_bytes)

    if hasattr(item, "name") and hasattr(item, "getvalue"):
        return Path(str(item.name)).name, bytes(item.getvalue())

    raise TypeError(f"Unsupported uploaded file object: {type(item).__name__}")


def _count_pdf_pages(pdf_path: Path) -> int:
    """Return total page count of a PDF file via ``pypdf.PdfReader``."""
    reader = PdfReader(str(pdf_path))
    return len(reader.pages)


# ===== Multi-Chat Storage & Safe Backward Migration =====
def _sort_chat_index(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Return chat summaries sorted by ``updated_at`` descending."""
    return sorted(
        entries,
        key=lambda item: str(item.get("updated_at", item.get("created_at", ""))),
        reverse=True,
    )


def _read_chats_index(chats_dir: Path) -> list[dict[str, Any]]:
    """Read ``chats_index.json`` cleanly (rebuilding from chat files if missing)."""
    index_path = chats_dir / CHATS_INDEX_FILENAME
    if index_path.is_file():
        try:
            data = json.loads(index_path.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return _sort_chat_index(data)
        except Exception:
            pass

    # Fallback: rebuild index by scanning per-chat JSON files
    rebuilt: list[dict[str, Any]] = []
    for path in chats_dir.glob("*.json"):
        if path.name == CHATS_INDEX_FILENAME:
            continue
        try:
            chat_data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(chat_data, dict):
                msgs = chat_data.get("messages", [])
                rebuilt.append(
                    {
                        "id": str(chat_data.get("id", path.stem)),
                        "title": str(chat_data.get("title", DEFAULT_CHAT_TITLE)),
                        "created_at": str(chat_data.get("created_at", "")),
                        "updated_at": str(
                            chat_data.get("updated_at", chat_data.get("created_at", ""))
                        ),
                        "message_count": len(msgs) if isinstance(msgs, list) else 0,
                    }
                )
        except Exception:
            continue

    rebuilt = _sort_chat_index(rebuilt)
    _write_json(index_path, rebuilt)
    return rebuilt


def _save_chats_index(chats_dir: Path, entries: list[dict[str, Any]]) -> None:
    """Persist ``chats_index.json`` sorted by ``updated_at`` descending."""
    _write_json(chats_dir / CHATS_INDEX_FILENAME, _sort_chat_index(entries))


def _ensure_chats_dir(project_dir: Path) -> Path:
    """Ensure ``chats/`` exists, safely migrating any legacy ``chat_history.json`` once."""
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Project directory '{project_dir}' does not exist.")

    chats_dir = project_dir / CHATS_SUBDIR
    if chats_dir.is_dir():
        return chats_dir

    chats_dir.mkdir(parents=True, exist_ok=True)
    legacy_path = project_dir / LEGACY_CHAT_HISTORY_FILENAME
    initial_index: list[dict[str, Any]] = []

    if legacy_path.is_file():
        try:
            legacy_messages = json.loads(legacy_path.read_text(encoding="utf-8"))
        except Exception:
            legacy_messages = []

        if isinstance(legacy_messages, list) and legacy_messages:
            first_user_text = next(
                (
                    str(m.get("content", "")).strip()
                    for m in legacy_messages
                    if isinstance(m, dict)
                    and str(m.get("role", "")).lower() == "user"
                    and str(m.get("content", "")).strip()
                ),
                "",
            )
            migrated_title = _derive_short_title(first_user_text)
            now = _utc_now_iso()
            chat_id = f"chat-{uuid.uuid4().hex[:12]}"
            chat_record = {
                "id": chat_id,
                "title": migrated_title,
                "created_at": now,
                "updated_at": now,
                "messages": legacy_messages,
            }
            _write_json(chats_dir / f"{chat_id}.json", chat_record)
            initial_index.append(
                {
                    "id": chat_id,
                    "title": migrated_title,
                    "created_at": now,
                    "updated_at": now,
                    "message_count": len(legacy_messages),
                }
            )

        # Preserve a backup or remove legacy flat file cleanly after migration
        try:
            legacy_path.unlink()
        except OSError:
            pass

    _save_chats_index(chats_dir, initial_index)
    return chats_dir


# ===== Project CRUD =====
def list_projects(base_dir: str | Path | None = None) -> list[dict[str, Any]]:
    """List all valid local projects ordered newest-first by ``created_at``."""
    root = get_projects_root(base_dir)
    if not root.is_dir():
        return []

    projects: list[dict[str, Any]] = []
    for entry in root.iterdir():
        if not entry.is_dir():
            continue
        meta_path = entry / METADATA_FILENAME
        if not meta_path.is_file():
            continue
        try:
            projects.append(_read_metadata(entry))
        except Exception:
            continue

    projects.sort(key=lambda item: str(item.get("created_at", "")), reverse=True)
    return projects


def get_project(
    project_id: str,
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Return metadata for a single project."""
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Project '{project_id}' does not exist.")
    return _read_metadata(project_dir)


def create_project(
    name: str,
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Create a new isolated local project workspace and return its metadata."""
    cleaned_name = " ".join((name or "").strip().split())
    if not cleaned_name:
        raise ValueError("Please enter a project name.")

    existing = list_projects(base_dir=base_dir)
    if any(str(p.get("name", "")).lower() == cleaned_name.lower() for p in existing):
        raise ValueError(f"A project named '{cleaned_name}' already exists.")

    project_id = f"{_slugify_name(cleaned_name)}-{uuid.uuid4().hex[:8]}"
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    (project_dir / PDFS_SUBDIR).mkdir(parents=True, exist_ok=True)
    (project_dir / FAISS_SUBDIR).mkdir(parents=True, exist_ok=True)
    chats_dir = project_dir / CHATS_SUBDIR
    chats_dir.mkdir(parents=True, exist_ok=True)

    metadata: dict[str, Any] = {
        "id": project_id,
        "name": cleaned_name,
        "created_at": _utc_now_iso(),
        "index_version": 0,
        "pdfs": [],
        "custom_rules": "",
    }
    _save_metadata(project_dir, metadata)
    _save_chats_index(chats_dir, [])
    return metadata


def rename_project(
    project_id: str,
    new_name: str,
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Rename a project's display name without touching its ID, PDFs, FAISS store, or chats."""
    cleaned_name = " ".join((new_name or "").strip().split())
    if not cleaned_name:
        raise ValueError("Project name must not be empty.")
    if len(cleaned_name) > 120:
        raise ValueError("Project name must be 120 characters or fewer.")

    project_dir = get_project_dir(project_id, base_dir=base_dir)
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Project '{project_id}' does not exist.")

    existing = list_projects(base_dir=base_dir)
    for other in existing:
        if (
            str(other.get("id", "")) != project_id
            and str(other.get("name", "")).lower() == cleaned_name.lower()
        ):
            raise ValueError(f"A project named '{cleaned_name}' already exists.")

    metadata = _read_metadata(project_dir)
    metadata["name"] = cleaned_name
    _save_metadata(project_dir, metadata)
    return metadata


def delete_project(
    project_id: str,
    base_dir: str | Path | None = None,
) -> None:
    """Delete a project and all of its PDFs, FAISS index, and chats."""
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Project '{project_id}' does not exist.")
    shutil.rmtree(project_dir)


def update_project_rules(
    project_id: str,
    custom_rules: str,
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Update and persist per-project custom tutor rules in ``metadata.json``."""
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Project '{project_id}' does not exist.")

    metadata = _read_metadata(project_dir)
    cleaned_rules = (custom_rules or "").strip()
    if len(cleaned_rules) > 2000:
        raise ValueError("Custom rules must be 2,000 characters or fewer.")

    metadata["custom_rules"] = cleaned_rules
    _save_metadata(project_dir, metadata)
    return metadata


# ===== PDF Management =====
def add_pdfs_to_project(
    project_id: str,
    uploaded_files: list[Any],
    base_dir: str | Path | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
) -> dict[str, Any]:
    """Save new PDFs into a project without duplicates and update its FAISS index."""
    if not uploaded_files:
        raise ValueError("No PDF files were provided.")

    project_dir = get_project_dir(project_id, base_dir=base_dir)
    metadata = _read_metadata(project_dir)
    pdfs_dir = project_dir / PDFS_SUBDIR
    faiss_dir = project_dir / FAISS_SUBDIR
    pdfs_dir.mkdir(parents=True, exist_ok=True)
    faiss_dir.mkdir(parents=True, exist_ok=True)

    existing_names_lower = {
        str(entry.get("filename", "")).lower() for entry in metadata.get("pdfs", [])
    }

    staged_inputs: list[tuple[str, bytes]] = []
    seen_batch_lower: set[str] = set()
    skipped_files: list[str] = []

    for item in uploaded_files:
        safe_name, raw_bytes = _extract_upload_name_and_bytes(item)
        key = safe_name.lower()
        if key in existing_names_lower or key in seen_batch_lower:
            skipped_files.append(safe_name)
            continue
        seen_batch_lower.add(key)
        staged_inputs.append((safe_name, raw_bytes))

    if not staged_inputs:
        return {
            "project": metadata,
            "added_files": [],
            "skipped_files": skipped_files,
        }

    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp_root = Path(tmp_dir)
        staged_paths: list[str] = []
        new_pdf_records: list[dict[str, Any]] = []

        for safe_name, raw_bytes in staged_inputs:
            staged_path = tmp_root / safe_name
            staged_path.write_bytes(raw_bytes)
            staged_paths.append(str(staged_path))

        new_documents = load_pdfs(staged_paths)
        new_chunks = split_documents(new_documents)

        for safe_name, raw_bytes in staged_inputs:
            staged_path = tmp_root / safe_name
            page_count = _count_pdf_pages(staged_path)
            new_pdf_records.append(
                {
                    "filename": safe_name,
                    "pages": page_count,
                    "size_bytes": len(raw_bytes),
                }
            )

        if vectorstore_exists(str(faiss_dir)):
            existing_store = load_vectorstore(
                vectorstore_dir=str(faiss_dir),
                embeddings=embeddings,
            )
            existing_store.add_documents(new_chunks)
            existing_store.save_local(str(faiss_dir))
        else:
            create_vectorstore(
                new_chunks,
                vectorstore_dir=str(faiss_dir),
                embeddings=embeddings,
            )

        for safe_name, raw_bytes in staged_inputs:
            (pdfs_dir / safe_name).write_bytes(raw_bytes)

    metadata["pdfs"] = list(metadata.get("pdfs", [])) + new_pdf_records
    metadata["index_version"] = int(metadata.get("index_version", 0)) + 1
    _save_metadata(project_dir, metadata)

    return {
        "project": metadata,
        "added_files": [rec["filename"] for rec in new_pdf_records],
        "skipped_files": skipped_files,
    }


def remove_pdf_from_project(
    project_id: str,
    filename: str,
    base_dir: str | Path | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
) -> dict[str, Any]:
    """Delete a PDF from a project, rebuild or clear its FAISS index, and update metadata."""
    safe_name = Path(filename).name
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    metadata = _read_metadata(project_dir)
    pdfs_dir = project_dir / PDFS_SUBDIR
    faiss_dir = project_dir / FAISS_SUBDIR

    current_pdfs = list(metadata.get("pdfs", []))
    remaining_pdfs = [
        entry
        for entry in current_pdfs
        if str(entry.get("filename", "")).lower() != safe_name.lower()
    ]
    if len(remaining_pdfs) == len(current_pdfs):
        raise FileNotFoundError(
            f"PDF '{safe_name}' was not found in project '{metadata.get('name', project_id)}'."
        )

    target_pdf = pdfs_dir / safe_name
    if target_pdf.is_file():
        target_pdf.unlink()

    remaining_paths = [
        str(pdfs_dir / str(entry["filename"]))
        for entry in remaining_pdfs
        if (pdfs_dir / str(entry["filename"])).is_file()
    ]

    _clear_faiss_files(faiss_dir)
    if remaining_paths:
        ingest_pdfs(
            remaining_paths,
            vectorstore_dir=str(faiss_dir),
            embeddings=embeddings,
        )

    metadata["pdfs"] = remaining_pdfs
    metadata["index_version"] = int(metadata.get("index_version", 0)) + 1
    _save_metadata(project_dir, metadata)
    return metadata


# ===== Multi-Chat Thread Operations =====
def list_chats(
    project_id: str,
    base_dir: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Return all chat thread summaries for ``project_id`` sorted by ``updated_at`` desc."""
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    chats_dir = _ensure_chats_dir(project_dir)
    return _read_chats_index(chats_dir)


def create_chat(
    project_id: str,
    title: str = DEFAULT_CHAT_TITLE,
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Create a new empty chat thread inside ``project_id`` and return its full record."""
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    chats_dir = _ensure_chats_dir(project_dir)

    cleaned_title = " ".join((title or "").strip().split()) or DEFAULT_CHAT_TITLE
    cleaned_title = cleaned_title[:120]

    now = _utc_now_iso()
    chat_id = f"chat-{uuid.uuid4().hex[:12]}"
    chat_record: dict[str, Any] = {
        "id": chat_id,
        "title": cleaned_title,
        "created_at": now,
        "updated_at": now,
        "messages": [],
    }
    _write_json(chats_dir / f"{chat_id}.json", chat_record)

    summary = {
        "id": chat_id,
        "title": cleaned_title,
        "created_at": now,
        "updated_at": now,
        "message_count": 0,
    }
    index = _read_chats_index(chats_dir)
    index.insert(0, summary)
    _save_chats_index(chats_dir, index)

    return {**summary, "messages": []}


def get_chat(
    project_id: str,
    chat_id: str,
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Return full metadata and messages for ``chat_id`` inside ``project_id``."""
    safe_chat_id = _validate_safe_id(chat_id, "chat identifier")
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    chats_dir = _ensure_chats_dir(project_dir)

    chat_path = chats_dir / f"{safe_chat_id}.json"
    if not chat_path.is_file():
        raise FileNotFoundError(
            f"Chat '{safe_chat_id}' does not exist in project '{project_id}'."
        )

    data = json.loads(chat_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"Corrupted chat file '{chat_path}'.")

    messages = data.get("messages", [])
    if not isinstance(messages, list):
        messages = []

    return {
        "id": str(data.get("id", safe_chat_id)),
        "title": str(data.get("title", DEFAULT_CHAT_TITLE)),
        "created_at": str(data.get("created_at", "")),
        "updated_at": str(data.get("updated_at", data.get("created_at", ""))),
        "message_count": len(messages),
        "messages": messages,
    }


def rename_chat(
    project_id: str,
    chat_id: str,
    title: str,
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Rename an existing chat thread and return its updated summary metadata."""
    cleaned_title = " ".join((title or "").strip().split())
    if not cleaned_title:
        raise ValueError("Chat title must not be empty.")
    cleaned_title = cleaned_title[:120]

    safe_chat_id = _validate_safe_id(chat_id, "chat identifier")
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    chats_dir = _ensure_chats_dir(project_dir)

    chat = get_chat(project_id, safe_chat_id, base_dir=base_dir)
    chat["title"] = cleaned_title
    _write_json(
        chats_dir / f"{safe_chat_id}.json",
        {
            "id": chat["id"],
            "title": chat["title"],
            "created_at": chat["created_at"],
            "updated_at": chat["updated_at"],
            "messages": chat["messages"],
        },
    )

    index = _read_chats_index(chats_dir)
    updated_summary: dict[str, Any] = {
        "id": chat["id"],
        "title": cleaned_title,
        "created_at": chat["created_at"],
        "updated_at": chat["updated_at"],
        "message_count": len(chat["messages"]),
    }
    found = False
    for i, entry in enumerate(index):
        if entry.get("id") == safe_chat_id:
            index[i] = updated_summary
            found = True
            break
    if not found:
        index.append(updated_summary)
    _save_chats_index(chats_dir, index)
    return updated_summary


def delete_chat(
    project_id: str,
    chat_id: str,
    base_dir: str | Path | None = None,
) -> None:
    """Delete a single chat thread from ``project_id``."""
    safe_chat_id = _validate_safe_id(chat_id, "chat identifier")
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    chats_dir = _ensure_chats_dir(project_dir)

    chat_path = chats_dir / f"{safe_chat_id}.json"
    if not chat_path.is_file():
        raise FileNotFoundError(
            f"Chat '{safe_chat_id}' does not exist in project '{project_id}'."
        )

    chat_path.unlink()
    index = [entry for entry in _read_chats_index(chats_dir) if entry.get("id") != safe_chat_id]
    _save_chats_index(chats_dir, index)


def append_chat_messages(
    project_id: str,
    chat_id: str,
    user_msg: dict[str, Any],
    assistant_msg: dict[str, Any],
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Append a user + assistant message pair to ``chat_id`` and update timestamps."""
    safe_chat_id = _validate_safe_id(chat_id, "chat identifier")
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    chats_dir = _ensure_chats_dir(project_dir)

    chat = get_chat(project_id, safe_chat_id, base_dir=base_dir)
    messages = list(chat["messages"])
    messages.append(user_msg)
    messages.append(assistant_msg)
    now = _utc_now_iso()

    _write_json(
        chats_dir / f"{safe_chat_id}.json",
        {
            "id": chat["id"],
            "title": chat["title"],
            "created_at": chat["created_at"],
            "updated_at": now,
            "messages": messages,
        },
    )

    summary = {
        "id": chat["id"],
        "title": chat["title"],
        "created_at": chat["created_at"],
        "updated_at": now,
        "message_count": len(messages),
    }
    index = _read_chats_index(chats_dir)
    updated_index = [entry for entry in index if entry.get("id") != safe_chat_id]
    updated_index.insert(0, summary)
    _save_chats_index(chats_dir, updated_index)

    return {**summary, "messages": messages}


# ===== Legacy Single-Chat Wrappers (Backward Compatibility) =====
def load_chat_history(
    project_id: str,
    base_dir: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Return messages from the most recently updated chat in ``project_id``."""
    chats = list_chats(project_id, base_dir=base_dir)
    if not chats:
        return []
    latest = get_chat(project_id, str(chats[0]["id"]), base_dir=base_dir)
    return list(latest.get("messages", []))


def save_chat_history(
    project_id: str,
    messages: list[dict[str, Any]],
    base_dir: str | Path | None = None,
) -> None:
    """Persist ``messages`` into the most recent chat (creating one if needed)."""
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    chats_dir = _ensure_chats_dir(project_dir)
    chats = _read_chats_index(chats_dir)

    if not chats:
        created = create_chat(project_id, DEFAULT_CHAT_TITLE, base_dir=base_dir)
        chat_id = str(created["id"])
        title = str(created["title"])
        created_at = str(created["created_at"])
    else:
        chat_id = str(chats[0]["id"])
        title = str(chats[0]["title"])
        created_at = str(chats[0]["created_at"])

    now = _utc_now_iso()
    _write_json(
        chats_dir / f"{chat_id}.json",
        {
            "id": chat_id,
            "title": title,
            "created_at": created_at,
            "updated_at": now,
            "messages": messages,
        },
    )
    summary = {
        "id": chat_id,
        "title": title,
        "created_at": created_at,
        "updated_at": now,
        "message_count": len(messages),
    }
    updated_index = [entry for entry in _read_chats_index(chats_dir) if entry.get("id") != chat_id]
    updated_index.insert(0, summary)
    _save_chats_index(chats_dir, updated_index)


def clear_chat_history(
    project_id: str,
    base_dir: str | Path | None = None,
) -> None:
    """Clear messages in the most recently updated chat of ``project_id``."""
    chats = list_chats(project_id, base_dir=base_dir)
    if not chats:
        return
    save_chat_history(project_id, [], base_dir=base_dir)
