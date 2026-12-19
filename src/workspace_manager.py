"""Local project workspace manager for isolated PDF collections and chats.

Projects are persisted inside ``<VECTORSTORE_DIR>/projects/<project_id>/`` so
all local project files remain automatically ignored by ``.gitignore``.

Directory layout per project::

    vectorstore/projects/<project_id>/
    ├── metadata.json      # id, name, created_at, index_version, pdfs[]
    ├── pdfs/              # saved copies of the project's uploaded PDFs
    ├── faiss_index/       # isolated FAISS vectorstore for this project only
    └── chat_history.json  # persistent chat messages & citations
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
CHAT_HISTORY_FILENAME: str = "chat_history.json"
PDFS_SUBDIR: str = "pdfs"
FAISS_SUBDIR: str = "faiss_index"

_VALID_PROJECT_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,80}$")


def get_projects_root(base_dir: str | Path | None = None) -> Path:
    """Return the root directory where local projects are stored."""
    if base_dir is not None:
        return Path(base_dir)
    return Path(VECTORSTORE_DIR) / "projects"


def _validate_project_id(project_id: str) -> str:
    """Ensure ``project_id`` is a safe directory name without path traversal."""
    cleaned = (project_id or "").strip()
    if not _VALID_PROJECT_ID_RE.match(cleaned):
        raise ValueError(f"Invalid project identifier: '{project_id}'.")
    return cleaned


def get_project_dir(
    project_id: str,
    base_dir: str | Path | None = None,
) -> Path:
    """Return the directory path for ``project_id``."""
    safe_id = _validate_project_id(project_id)
    return get_projects_root(base_dir) / safe_id


def get_project_faiss_dir(
    project_id: str,
    base_dir: str | Path | None = None,
) -> Path:
    """Return the isolated FAISS index directory for ``project_id``."""
    return get_project_dir(project_id, base_dir=base_dir) / FAISS_SUBDIR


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
    """Create a new isolated local project workspace and return its metadata.

    Args:
        name: Human-friendly project name (e.g., ``"Multimedia"``, ``"XML"``).
        base_dir: Optional custom projects root directory (useful for tests).

    Returns:
        Created project metadata dictionary.

    Raises:
        ValueError: If ``name`` is empty or duplicates an existing project name.
    """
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

    metadata: dict[str, Any] = {
        "id": project_id,
        "name": cleaned_name,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "index_version": 0,
        "pdfs": [],
        "custom_rules": "",
    }
    _save_metadata(project_dir, metadata)
    _write_json(project_dir / CHAT_HISTORY_FILENAME, [])
    return metadata


def delete_project(
    project_id: str,
    base_dir: str | Path | None = None,
) -> None:
    """Delete a project and all of its PDFs, FAISS index, and chat history."""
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


def add_pdfs_to_project(
    project_id: str,
    uploaded_files: list[Any],
    base_dir: str | Path | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
) -> dict[str, Any]:
    """Save new PDFs into a project without duplicates and update its FAISS index.

    Validates and indexes newly added PDFs before mutating ``pdfs/`` and
    ``metadata.json``, so corrupted or scanned image-only PDFs never leave a
    project in a half-updated state.

    Args:
        project_id: Target project identifier.
        uploaded_files: Sequence of Streamlit ``UploadedFile`` objects, file paths,
            or ``(filename, bytes)`` tuples.
        base_dir: Optional custom projects root directory.
        embeddings: Optional pre-initialized ``GoogleGenerativeAIEmbeddings`` client.

    Returns:
        Dictionary with keys ``"project"``, ``"added_files"``, and ``"skipped_files"``.
    """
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

        # Validate extractable text and split chunks before persisting anything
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

        # Incrementally append to existing project FAISS index, or build a fresh one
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

        # Persist validated PDF copies into the project's pdfs/ folder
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


def load_chat_history(
    project_id: str,
    base_dir: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Load persisted chat messages for ``project_id``."""
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Project '{project_id}' does not exist.")

    history_path = project_dir / CHAT_HISTORY_FILENAME
    if not history_path.is_file():
        return []

    try:
        data = json.loads(history_path.read_text(encoding="utf-8"))
    except Exception:
        return []

    return data if isinstance(data, list) else []


def save_chat_history(
    project_id: str,
    messages: list[dict[str, Any]],
    base_dir: str | Path | None = None,
) -> None:
    """Persist chat messages (including saved citations) for ``project_id``."""
    project_dir = get_project_dir(project_id, base_dir=base_dir)
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Project '{project_id}' does not exist.")
    _write_json(project_dir / CHAT_HISTORY_FILENAME, messages)


def clear_chat_history(
    project_id: str,
    base_dir: str | Path | None = None,
) -> None:
    """Clear only ``project_id``'s saved chat history."""
    save_chat_history(project_id, [], base_dir=base_dir)
