"""DocMind FastAPI backend exposing isolated multi-project PDF RAG endpoints."""

from __future__ import annotations

import json
import logging
import os
import threading
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from src.config import (
    EMBEDDING_MODEL,
    FAST_LLM_MODEL,
    GOOGLE_API_KEY,
    LLM_MODEL,
    LLM_THINKING_LEVEL,
    TOP_K,
)
from src.rag_chain import (
    DEFAULT_ACADEMIC_RULES,
    MAX_HISTORY_MESSAGES,
    MAX_PAST_PAPER_SIZE_BYTES,
    PAST_PAPER_PER_QUESTION_K,
    create_chat_model,
    create_embeddings,
    create_fast_chat_model,
    generate_chat_title,
    load_vectorstore,
    prepare_past_paper_stream,
    prepare_rag_stream,
    resolve_past_paper_mime_type,
    validate_past_paper_bytes,
    vectorstore_exists,
)
from src.workspace_manager import (
    DEFAULT_CHAT_TITLE,
    add_pdfs_to_project,
    append_chat_messages,
    clear_chat_history,
    create_chat,
    create_project,
    delete_chat,
    delete_project,
    get_chat,
    get_project,
    get_project_faiss_dir,
    get_project_pdf_path,
    list_chats,
    list_projects,
    load_chat_history,
    remove_pdf_from_project,
    rename_chat,
    rename_project,
    save_chat_history,
    update_project_rules,
)

logger = logging.getLogger(__name__)

DEMO_PROJECT_NAME: str = "Demo: AI & RAG Notes"
SAMPLE_DEMO_PDF_PATH: Path = (
    Path(__file__).resolve().parent / "sample_data" / "DocMind_Sample_Notes.pdf"
)


def _parse_cors_origins() -> list[str]:
    """Parse optional CORS_ORIGINS env var; defaults to ['*'] for Vercel & preview deployments."""
    raw = os.getenv("CORS_ORIGINS", "").strip()
    if not raw or raw == "*":
        return ["*"]
    origins = [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]
    return origins or ["*"]


def _seed_demo_project_if_empty() -> None:
    """Seed a ready-to-use demo project on cold startup when zero projects exist.

    Runs in a daemon background thread and catches all errors so missing API keys
    or Gemini quota limits never block or crash server startup.
    """
    created_project_id: str | None = None
    try:
        if list_projects():
            return

        if not SAMPLE_DEMO_PDF_PATH.is_file():
            logger.info(
                "Sample demo PDF not found at %s; skipping auto-seed.",
                SAMPLE_DEMO_PDF_PATH,
            )
            return

        if not (GOOGLE_API_KEY or os.getenv("GOOGLE_API_KEY", "").strip()):
            logger.warning(
                "GOOGLE_API_KEY is not configured; skipping demo project auto-seed."
            )
            return

        logger.info("No local projects found. Seeding '%s'...", DEMO_PROJECT_NAME)
        demo_project = create_project(DEMO_PROJECT_NAME)
        created_project_id = str(demo_project["id"])

        add_pdfs_to_project(
            created_project_id,
            [SAMPLE_DEMO_PDF_PATH],
            embeddings=get_embeddings_client(),
        )
        evict_project_cache(created_project_id)
        logger.info("Seeded demo project '%s' (%s) successfully.", DEMO_PROJECT_NAME, created_project_id)
    except Exception as exc:
        logger.warning(
            "Demo project auto-seed skipped due to error: %s",
            _friendly_error_message(exc),
        )
        # Avoid leaving behind an empty broken demo project if embedding failed
        if created_project_id:
            try:
                proj = get_project(created_project_id)
                if not proj.get("pdfs"):
                    delete_project(created_project_id)
            except Exception:
                pass


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Kick off non-blocking demo seeding on startup without delaying readiness."""
    seed_thread = threading.Thread(
        target=_seed_demo_project_if_empty,
        name="docmind-demo-seed",
        daemon=True,
    )
    seed_thread.start()
    yield


app = FastAPI(
    title="DocMind API",
    version="1.0.0",
    description="FastAPI backend for DocMind multi-project PDF RAG assistant.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_parse_cors_origins(),
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

# ===== Thread-safe In-Memory Resource Caching =====
_cache_lock = threading.RLock()
_embeddings_client: Any | None = None
_chat_client: Any | None = None
_fast_chat_client: Any | None = None
_vectorstore_cache: dict[tuple[str, int], Any] = {}


def get_embeddings_client() -> Any:
    """Return a cached Gemini embeddings client."""
    global _embeddings_client
    with _cache_lock:
        if _embeddings_client is None:
            _embeddings_client = create_embeddings(model_name=EMBEDDING_MODEL)
        return _embeddings_client


def get_chat_client() -> Any:
    """Return a cached Gemini chat client."""
    global _chat_client
    with _cache_lock:
        if _chat_client is None:
            _chat_client = create_chat_model(
                model_name=LLM_MODEL,
                thinking_level=LLM_THINKING_LEVEL,
            )
        return _chat_client


def get_fast_chat_client() -> Any:
    """Return a cached fast Gemini client for sub-second contextualization and titling."""
    global _fast_chat_client
    with _cache_lock:
        if _fast_chat_client is None:
            _fast_chat_client = create_fast_chat_model(model_name=FAST_LLM_MODEL)
        return _fast_chat_client


def get_cached_vectorstore(project_id: str, index_version: int) -> Any | None:
    """Return an isolated project's loaded FAISS vectorstore keyed by ``(project_id, index_version)``."""
    cache_key = (project_id, index_version)
    with _cache_lock:
        if cache_key in _vectorstore_cache:
            return _vectorstore_cache[cache_key]

    faiss_dir = get_project_faiss_dir(project_id)
    if not vectorstore_exists(str(faiss_dir)):
        return None

    store = load_vectorstore(
        vectorstore_dir=str(faiss_dir),
        embeddings=get_embeddings_client(),
    )

    with _cache_lock:
        stale_keys = [
            key
            for key in _vectorstore_cache
            if key[0] == project_id and key != cache_key
        ]
        for stale_key in stale_keys:
            _vectorstore_cache.pop(stale_key, None)
        _vectorstore_cache[cache_key] = store
    return store


def evict_project_cache(project_id: str) -> None:
    """Remove all cached FAISS vectorstore entries belonging to ``project_id``."""
    with _cache_lock:
        keys_to_remove = [key for key in _vectorstore_cache if key[0] == project_id]
        for key in keys_to_remove:
            _vectorstore_cache.pop(key, None)


def clear_all_caches() -> None:
    """Clear all in-memory clients and cached vectorstores (primarily for testing)."""
    global _embeddings_client, _chat_client, _fast_chat_client
    with _cache_lock:
        _embeddings_client = None
        _chat_client = None
        _fast_chat_client = None
        _vectorstore_cache.clear()


# ===== Request Schemas =====
class CreateProjectRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)


class RenameProjectRequest(BaseModel):
    name: str = Field(default="", max_length=120)


class UpdateRulesRequest(BaseModel):
    custom_rules: str = Field(default="", max_length=2000)


class CreateChatRequest(BaseModel):
    title: str = Field(default=DEFAULT_CHAT_TITLE, max_length=120)


class RenameChatRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)


class ChatStreamRequest(BaseModel):
    question: str = Field(..., min_length=1)
    selected_pdf: str | None = None


# ===== Helpers =====
def _sse_event(payload: dict[str, Any]) -> str:
    """Format a JSON payload as a Server-Sent Event frame."""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _is_quota_or_rate_limit_error(message: str) -> bool:
    """Return True if an exception message indicates a Gemini 429 / quota / rate-limit error."""
    lower = (message or "").lower()
    return any(
        marker in lower
        for marker in (
            "resource_exhausted",
            "429",
            "quota exceeded",
            "rate limit",
            "rate-limit",
            "too many requests",
            "generate_content_free_tier_requests",
            "exceeded your current quota",
        )
    )


def _friendly_error_message(exc: Exception) -> str:
    """Translate backend errors into clean, user-friendly messages."""
    raw = str(exc)
    lower = raw.lower()
    if _is_quota_or_rate_limit_error(raw):
        return (
            "Gemini API daily quota reached (429). "
            "Please wait for the quota to reset or update your API key in .env."
        )
    if (
        "api_key_invalid" in lower
        or "api key not valid" in lower
        or "invalid api key" in lower
        or "permission_denied" in lower
        or "did not find google_api_key" in lower
        or "google_api_key is missing" in lower
    ):
        return (
            "Gemini API authentication failed. "
            "Please check your GOOGLE_API_KEY in .env or Space secrets."
        )
    if "503" in lower and ("unavailable" in lower or "overloaded" in lower):
        return (
            "Gemini is temporarily busy (503). "
            "Please try again in a few moments."
        )
    if "exceeds the" in lower and "limit" in lower:
        return raw
    if "no readable text" in lower or "no extractable text" in lower:
        return (
            "We couldn't find readable text in that PDF. "
            "It appears to be blank or illegible."
        )
    if "corrupted" in lower or "encrypted" in lower or "failed to parse" in lower:
        return (
            "We couldn't open that PDF. Please verify that it isn't "
            "damaged or password-protected."
        )
    return raw or "An unexpected error occurred."


# ===== Health & Default Rules Endpoints =====
@app.get("/")
def root_health_check() -> dict[str, str]:
    """Root health check for Hugging Face Spaces & load balancers."""
    return {"status": "ok", "app": "DocMind"}


@app.get("/api/health")
def health_check() -> dict[str, str]:
    """Return service health metadata."""
    return {"status": "ok", "app": "DocMind"}


@app.get("/api/rules/default")
def api_get_default_rules() -> list[dict[str, str]]:
    """Return the read-only list of core DocMind academic rules."""
    return DEFAULT_ACADEMIC_RULES


# ===== Project Endpoints =====
@app.get("/api/projects")
def api_list_projects() -> list[dict[str, Any]]:
    """List all local projects with their metadata."""
    return list_projects()


@app.post("/api/projects", status_code=status.HTTP_201_CREATED)
def api_create_project(payload: CreateProjectRequest) -> dict[str, Any]:
    """Create a new isolated project workspace."""
    try:
        return create_project(payload.name)
    except ValueError as exc:
        code = (
            status.HTTP_409_CONFLICT
            if "already exists" in str(exc).lower()
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=code, detail=str(exc)) from exc


@app.patch("/api/projects/{project_id}")
def api_rename_project(
    project_id: str,
    payload: RenameProjectRequest,
) -> dict[str, Any]:
    """Rename a project's display name while keeping its ID, PDFs, index, and chats intact."""
    try:
        return rename_project(project_id, payload.name)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        code = (
            status.HTTP_409_CONFLICT
            if "already exists" in str(exc).lower()
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=code, detail=str(exc)) from exc


@app.delete("/api/projects/{project_id}")
def api_delete_project(project_id: str) -> dict[str, str]:
    """Delete a project and evict its cached index."""
    try:
        delete_project(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    evict_project_cache(project_id)
    return {"status": "deleted", "id": project_id}


@app.put("/api/projects/{project_id}/rules")
def api_update_project_rules(
    project_id: str,
    payload: UpdateRulesRequest,
) -> dict[str, Any]:
    """Update per-project custom tutor rules and return updated project metadata."""
    try:
        return update_project_rules(project_id, payload.custom_rules)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


# ===== Project PDF Endpoints =====
@app.post("/api/projects/{project_id}/pdfs")
async def api_upload_pdfs(
    project_id: str,
    files: list[UploadFile] = File(...),
) -> dict[str, Any]:
    """Upload and index one or more PDF files into a project's isolated store."""
    if not files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload at least one PDF file.",
        )

    staged_uploads: list[tuple[str, bytes]] = []
    for upload in files:
        filename = Path(upload.filename or "").name
        if not filename:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded file is missing a filename.",
            )
        raw_bytes = await upload.read()
        staged_uploads.append((filename, raw_bytes))

    try:
        outcome = await run_in_threadpool(
            add_pdfs_to_project,
            project_id,
            staged_uploads,
            embeddings=get_embeddings_client(),
        )
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=_friendly_error_message(exc),
        ) from exc
    except RuntimeError as exc:
        code = (
            status.HTTP_429_TOO_MANY_REQUESTS
            if _is_quota_or_rate_limit_error(str(exc))
            else status.HTTP_500_INTERNAL_SERVER_ERROR
        )
        raise HTTPException(
            status_code=code,
            detail=_friendly_error_message(exc),
        ) from exc
    except Exception as exc:
        code = (
            status.HTTP_429_TOO_MANY_REQUESTS
            if _is_quota_or_rate_limit_error(str(exc))
            else status.HTTP_500_INTERNAL_SERVER_ERROR
        )
        raise HTTPException(
            status_code=code,
            detail=_friendly_error_message(exc),
        ) from exc

    evict_project_cache(project_id)
    project_meta = dict(outcome["project"])
    project_meta["added_files"] = outcome.get("added_files", [])
    project_meta["skipped_files"] = outcome.get("skipped_files", [])
    return project_meta


@app.delete("/api/projects/{project_id}/pdfs/{filename}")
async def api_remove_pdf(project_id: str, filename: str) -> dict[str, Any]:
    """Remove a PDF from a project, rebuild or clear its index, and return updated metadata."""
    try:
        updated_project = await run_in_threadpool(
            remove_pdf_from_project,
            project_id,
            filename,
            embeddings=get_embeddings_client(),
        )
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        code = (
            status.HTTP_429_TOO_MANY_REQUESTS
            if _is_quota_or_rate_limit_error(str(exc))
            else status.HTTP_500_INTERNAL_SERVER_ERROR
        )
        raise HTTPException(
            status_code=code,
            detail=_friendly_error_message(exc),
        ) from exc
    except Exception as exc:
        code = (
            status.HTTP_429_TOO_MANY_REQUESTS
            if _is_quota_or_rate_limit_error(str(exc))
            else status.HTTP_500_INTERNAL_SERVER_ERROR
        )
        raise HTTPException(
            status_code=code,
            detail=_friendly_error_message(exc),
        ) from exc

    evict_project_cache(project_id)
    return updated_project


@app.api_route(
    "/api/projects/{project_id}/files/{filename:path}",
    methods=["GET", "HEAD"],
)
def api_serve_project_pdf(project_id: str, filename: str) -> FileResponse:
    """Serve a stored project PDF inline for the Side PDF Viewer with path-traversal protection."""
    try:
        pdf_path = get_project_pdf_path(project_id, filename)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc

    safe_disp_name = pdf_path.name.replace('"', "").replace("\r", "").replace("\n", "")
    return FileResponse(
        path=str(pdf_path),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{safe_disp_name}"',
            "Cache-Control": "private, max-age=300",
        },
    )


# ===== Multi-Chat Thread REST Endpoints =====
@app.get("/api/projects/{project_id}/chats")
def api_list_chats(project_id: str) -> list[dict[str, Any]]:
    """List all chat threads inside ``project_id`` ordered by ``updated_at`` desc."""
    try:
        return list_chats(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@app.post("/api/projects/{project_id}/chats", status_code=status.HTTP_201_CREATED)
def api_create_chat(
    project_id: str,
    payload: CreateChatRequest | None = None,
) -> dict[str, Any]:
    """Create a new empty chat thread inside ``project_id``."""
    title = payload.title if payload is not None else DEFAULT_CHAT_TITLE
    try:
        return create_chat(project_id, title=title)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@app.get("/api/projects/{project_id}/chats/{chat_id}")
def api_get_chat(project_id: str, chat_id: str) -> dict[str, Any]:
    """Return metadata and messages for a specific chat thread."""
    try:
        return get_chat(project_id, chat_id)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@app.patch("/api/projects/{project_id}/chats/{chat_id}")
def api_rename_chat(
    project_id: str,
    chat_id: str,
    payload: RenameChatRequest,
) -> dict[str, Any]:
    """Rename a specific chat thread."""
    try:
        return rename_chat(project_id, chat_id, payload.title)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@app.delete("/api/projects/{project_id}/chats/{chat_id}")
def api_delete_chat(project_id: str, chat_id: str) -> dict[str, str]:
    """Delete a specific chat thread from ``project_id``."""
    try:
        delete_chat(project_id, chat_id)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return {"status": "deleted", "id": chat_id}


# ===== Chat-Scoped Live SSE Streaming Endpoints =====
@app.post("/api/projects/{project_id}/chats/{chat_id}/stream")
def api_chat_thread_stream(
    project_id: str,
    chat_id: str,
    payload: ChatStreamRequest,
) -> StreamingResponse:
    """Stream grounded Gemini replies strictly inside ``chat_id`` with auto-titling."""
    cleaned_question = payload.question.strip()
    if not cleaned_question:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Question must not be empty.",
        )

    try:
        project = get_project(project_id)
        chat = get_chat(project_id, chat_id)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    if not project.get("pdfs"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload at least one PDF to this project before asking questions.",
        )

    cleaned_selected_pdf: str | None = None
    if payload.selected_pdf and payload.selected_pdf.strip():
        candidate_pdf = Path(payload.selected_pdf.strip()).name
        project_pdf_names = {
            str(entry.get("filename", "")) for entry in project.get("pdfs", [])
        }
        if candidate_pdf not in project_pdf_names:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Selected PDF '{candidate_pdf}' is not in this project.",
            )
        cleaned_selected_pdf = candidate_pdf

    index_version = int(project.get("index_version", 0))
    custom_rules = str(project.get("custom_rules", ""))
    faiss_dir = get_project_faiss_dir(project_id)
    prior_messages = list(chat.get("messages", []))
    is_first_user_msg = not any(
        str(m.get("role", "")).lower() == "user" for m in prior_messages
    )
    should_auto_title = (
        is_first_user_msg and str(chat.get("title", "")).strip() == DEFAULT_CHAT_TITLE
    )

    def event_generator() -> Iterator[str]:
        answer_parts: list[str] = []
        try:
            store = get_cached_vectorstore(project_id, index_version)
            if store is None:
                yield _sse_event(
                    {
                        "type": "error",
                        "message": "No indexed PDFs were found for this project.",
                    }
                )
                return

            recent_history = prior_messages[-MAX_HISTORY_MESSAGES:]
            chat_client = get_chat_client()
            fast_client = get_fast_chat_client()

            token_stream, sources = prepare_rag_stream(
                question=cleaned_question,
                vectorstore_dir=str(faiss_dir),
                top_k=TOP_K,
                vectorstore=store,
                llm=chat_client,
                fast_llm=fast_client,
                embeddings=get_embeddings_client(),
                chat_history=recent_history,
                custom_rules=custom_rules,
                selected_pdf=cleaned_selected_pdf,
            )

            for chunk in token_stream:
                answer_parts.append(chunk)
                yield _sse_event({"type": "token", "content": chunk})

            yield _sse_event({"type": "sources", "sources": sources})

            final_answer = "".join(answer_parts).strip()
            append_chat_messages(
                project_id,
                chat_id,
                user_msg={"role": "user", "content": cleaned_question},
                assistant_msg={
                    "role": "assistant",
                    "content": final_answer,
                    "sources": sources,
                },
            )

            if should_auto_title:
                new_title = generate_chat_title(cleaned_question, llm=fast_client)
                rename_chat(project_id, chat_id, new_title)
                yield _sse_event({"type": "title", "title": new_title})

            yield _sse_event({"type": "done"})
        except GeneratorExit:
            return
        except Exception as exc:
            yield _sse_event(
                {
                    "type": "error",
                    "message": _friendly_error_message(exc),
                }
            )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/projects/{project_id}/chats/{chat_id}/solve-paper/stream")
async def api_chat_solve_past_paper_stream(
    project_id: str,
    chat_id: str,
    file: UploadFile = File(...),
    instructions: str = Form(""),
) -> StreamingResponse:
    """Solve an uploaded past paper inside ``chat_id`` strictly from project lecture notes."""
    try:
        project = get_project(project_id)
        chat = get_chat(project_id, chat_id)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    if not project.get("pdfs"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload at least one lecture note PDF to this project before solving a past paper.",
        )

    filename = Path(file.filename or "").name
    if not filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded past paper file is missing a filename.",
        )

    try:
        resolved_mime = resolve_past_paper_mime_type(filename, file.content_type)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    pdf_bytes = await file.read()
    try:
        validate_past_paper_bytes(pdf_bytes, filename=filename)
    except ValueError as exc:
        code = (
            status.HTTP_413_CONTENT_TOO_LARGE
            if len(pdf_bytes) > MAX_PAST_PAPER_SIZE_BYTES
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=code, detail=str(exc)) from exc

    cleaned_instructions = (instructions or "").strip()
    index_version = int(project.get("index_version", 0))
    custom_rules = str(project.get("custom_rules", ""))
    faiss_dir = get_project_faiss_dir(project_id)

    prior_messages = list(chat.get("messages", []))
    is_new_chat = not prior_messages and str(chat.get("title", "")).strip() == DEFAULT_CHAT_TITLE

    user_message_text = (
        f"📝 Past Paper: {filename}\n{cleaned_instructions}"
        if cleaned_instructions
        else f"📝 Past Paper: {filename}"
    )

    def event_generator() -> Iterator[str]:
        answer_parts: list[str] = []
        try:
            store = get_cached_vectorstore(project_id, index_version)
            if store is None:
                yield _sse_event(
                    {
                        "type": "error",
                        "message": "No indexed lecture notes were found for this project.",
                    }
                )
                return

            yield _sse_event(
                {
                    "type": "status",
                    "message": "Reading past paper & searching your lecture notes...",
                }
            )

            token_stream, sources, _questions = prepare_past_paper_stream(
                pdf_bytes=pdf_bytes,
                filename=filename,
                instructions=cleaned_instructions,
                vectorstore_dir=str(faiss_dir),
                vectorstore=store,
                per_question_k=PAST_PAPER_PER_QUESTION_K,
                llm=get_chat_client(),
                fast_llm=get_fast_chat_client(),
                embeddings=get_embeddings_client(),
                custom_rules=custom_rules,
                mime_type=resolved_mime,
            )

            for chunk in token_stream:
                answer_parts.append(chunk)
                yield _sse_event({"type": "token", "content": chunk})

            yield _sse_event({"type": "sources", "sources": sources})

            final_answer = "".join(answer_parts).strip()
            append_chat_messages(
                project_id,
                chat_id,
                user_msg={"role": "user", "content": user_message_text},
                assistant_msg={
                    "role": "assistant",
                    "content": final_answer,
                    "sources": sources,
                },
            )

            if is_new_chat:
                auto_title = f"Past Paper: {filename}"[:120]
                rename_chat(project_id, chat_id, auto_title)
                yield _sse_event({"type": "title", "title": auto_title})

            yield _sse_event({"type": "done"})
        except GeneratorExit:
            return
        except ValueError as exc:
            yield _sse_event({"type": "error", "message": str(exc)})
        except Exception as exc:
            yield _sse_event(
                {
                    "type": "error",
                    "message": _friendly_error_message(exc),
                }
            )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ===== Project Chat History Endpoints =====
@app.get("/api/projects/{project_id}/chat")
def api_get_chat_history(project_id: str) -> list[dict[str, Any]]:
    """Return saved chat history messages for ``project_id``."""
    try:
        return load_chat_history(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@app.delete("/api/projects/{project_id}/chat")
def api_clear_chat_history(project_id: str) -> dict[str, str]:
    """Clear saved chat history for ``project_id``."""
    try:
        clear_chat_history(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return {"status": "cleared", "project_id": project_id}


# ===== Live SSE Streaming Chat Endpoint =====
@app.post("/api/projects/{project_id}/chat/stream")
def api_chat_stream(
    project_id: str,
    payload: ChatStreamRequest,
) -> StreamingResponse:
    """Stream grounded Gemini answer tokens and citations via Server-Sent Events."""
    cleaned_question = payload.question.strip()
    if not cleaned_question:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Question must not be empty.",
        )

    try:
        project = get_project(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    if not project.get("pdfs"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload at least one PDF to this project before asking questions.",
        )

    cleaned_selected_pdf: str | None = None
    if payload.selected_pdf and payload.selected_pdf.strip():
        candidate_pdf = Path(payload.selected_pdf.strip()).name
        project_pdf_names = {
            str(entry.get("filename", "")) for entry in project.get("pdfs", [])
        }
        if candidate_pdf not in project_pdf_names:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Selected PDF '{candidate_pdf}' is not in this project.",
            )
        cleaned_selected_pdf = candidate_pdf

    index_version = int(project.get("index_version", 0))
    custom_rules = str(project.get("custom_rules", ""))
    faiss_dir = get_project_faiss_dir(project_id)

    def event_generator() -> Iterator[str]:
        answer_parts: list[str] = []
        try:
            store = get_cached_vectorstore(project_id, index_version)
            if store is None:
                yield _sse_event(
                    {
                        "type": "error",
                        "message": "No indexed PDFs were found for this project.",
                    }
                )
                return

            prior_history = load_chat_history(project_id)
            recent_history = prior_history[-MAX_HISTORY_MESSAGES:]

            token_stream, sources = prepare_rag_stream(
                question=cleaned_question,
                vectorstore_dir=str(faiss_dir),
                top_k=TOP_K,
                vectorstore=store,
                llm=get_chat_client(),
                fast_llm=get_fast_chat_client(),
                embeddings=get_embeddings_client(),
                chat_history=recent_history,
                custom_rules=custom_rules,
                selected_pdf=cleaned_selected_pdf,
            )

            for chunk in token_stream:
                answer_parts.append(chunk)
                yield _sse_event({"type": "token", "content": chunk})

            yield _sse_event({"type": "sources", "sources": sources})

            final_answer = "".join(answer_parts).strip()
            prior_history.append({"role": "user", "content": cleaned_question})
            prior_history.append(
                {
                    "role": "assistant",
                    "content": final_answer,
                    "sources": sources,
                }
            )
            save_chat_history(project_id, prior_history)

            yield _sse_event({"type": "done"})
        except GeneratorExit:
            return
        except Exception as exc:
            yield _sse_event(
                {
                    "type": "error",
                    "message": _friendly_error_message(exc),
                }
            )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ===== Dedicated Multi-Query Past Paper Solver SSE Endpoint =====
@app.post("/api/projects/{project_id}/solve-paper/stream")
async def api_solve_past_paper_stream(
    project_id: str,
    file: UploadFile = File(...),
    instructions: str = Form(""),
) -> StreamingResponse:
    """Solve an uploaded past paper strictly from the project's lecture notes via SSE.

    The past paper PDF is processed in memory and is NEVER added to the
    project's lecture-note FAISS index.
    """
    try:
        project = get_project(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    if not project.get("pdfs"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload at least one lecture note PDF to this project before solving a past paper.",
        )

    filename = Path(file.filename or "").name
    if not filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded past paper file is missing a filename.",
        )

    try:
        resolved_mime = resolve_past_paper_mime_type(filename, file.content_type)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    pdf_bytes = await file.read()
    try:
        validate_past_paper_bytes(pdf_bytes, filename=filename)
    except ValueError as exc:
        code = (
            status.HTTP_413_CONTENT_TOO_LARGE
            if len(pdf_bytes) > MAX_PAST_PAPER_SIZE_BYTES
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=code, detail=str(exc)) from exc

    cleaned_instructions = (instructions or "").strip()
    index_version = int(project.get("index_version", 0))
    custom_rules = str(project.get("custom_rules", ""))
    faiss_dir = get_project_faiss_dir(project_id)

    user_message_text = (
        f"📝 Past Paper: {filename}\n{cleaned_instructions}"
        if cleaned_instructions
        else f"📝 Past Paper: {filename}"
    )

    def event_generator() -> Iterator[str]:
        answer_parts: list[str] = []
        try:
            store = get_cached_vectorstore(project_id, index_version)
            if store is None:
                yield _sse_event(
                    {
                        "type": "error",
                        "message": "No indexed lecture notes were found for this project.",
                    }
                )
                return

            yield _sse_event(
                {
                    "type": "status",
                    "message": "Reading past paper & searching your lecture notes...",
                }
            )

            token_stream, sources, _questions = prepare_past_paper_stream(
                pdf_bytes=pdf_bytes,
                filename=filename,
                instructions=cleaned_instructions,
                vectorstore_dir=str(faiss_dir),
                vectorstore=store,
                per_question_k=PAST_PAPER_PER_QUESTION_K,
                llm=get_chat_client(),
                fast_llm=get_fast_chat_client(),
                embeddings=get_embeddings_client(),
                custom_rules=custom_rules,
                mime_type=resolved_mime,
            )

            for chunk in token_stream:
                answer_parts.append(chunk)
                yield _sse_event({"type": "token", "content": chunk})

            yield _sse_event({"type": "sources", "sources": sources})

            final_answer = "".join(answer_parts).strip()
            history = load_chat_history(project_id)
            history.append({"role": "user", "content": user_message_text})
            history.append(
                {
                    "role": "assistant",
                    "content": final_answer,
                    "sources": sources,
                }
            )
            save_chat_history(project_id, history)

            yield _sse_event({"type": "done"})
        except ValueError as exc:
            yield _sse_event(
                {
                    "type": "error",
                    "message": str(exc),
                }
            )
        except Exception as exc:
            yield _sse_event(
                {
                    "type": "error",
                    "message": _friendly_error_message(exc),
                }
            )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
