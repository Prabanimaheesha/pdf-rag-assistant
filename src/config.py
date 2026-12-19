"""Central configuration for the PDF RAG Assistant.

Loads environment variables from the project's `.env` file, validates that the
required Google Gemini API key is present, and exposes shared model, chunking,
retrieval, and storage settings.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

# Resolve project root and load environment variables from `.env`
PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
load_dotenv(dotenv_path=PROJECT_ROOT / ".env")
load_dotenv()


def _load_google_api_key() -> str:
    """Return the configured Google API key or raise a clear configuration error."""
    api_key = os.getenv("GOOGLE_API_KEY", "").strip()
    if not api_key:
        raise ValueError(
            "GOOGLE_API_KEY is missing or empty. "
            "Please set GOOGLE_API_KEY in your .env file before running the application."
        )
    return api_key


GOOGLE_API_KEY: str = _load_google_api_key()

# Text splitting parameters
CHUNK_SIZE: int = 1000
CHUNK_OVERLAP: int = 200

# Retrieval & vector store settings
TOP_K: int = 4
VECTORSTORE_DIR: str = "vectorstore"

# Google Gemini models
EMBEDDING_MODEL: str = "models/gemini-embedding-001"
LLM_MODEL: str = "gemini-3.5-flash"
# Lightweight model for fast sub-second turn contextualization and chat auto-titling
FAST_LLM_MODEL: str = "gemini-3.5-flash-lite"
# Lower thinking level reduces time-to-first-token for Q&A (set to None to use model default)
LLM_THINKING_LEVEL: str | None = "MINIMAL"
