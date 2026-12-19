"""Retrieval, friendly tutor Q&A, study aids, and past paper solver using FAISS and Gemini."""

from __future__ import annotations

import base64
import io
import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from langchain_community.vectorstores import FAISS
from langchain_core.documents import Document
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.prompts import ChatPromptTemplate
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from pypdf import PdfReader

from src.config import (
    EMBEDDING_MODEL,
    FAST_LLM_MODEL,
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
MAX_BROAD_STUDY_TOP_K: int = 24
DEFAULT_MCQ_COUNT: int = 5
MAX_MCQ_COUNT: int = 30
DEFAULT_MAX_OUTPUT_TOKENS: int = 8192
PAST_PAPER_PER_QUESTION_K: int = 4
MAX_PAST_PAPER_QUESTIONS: int = 25
MAX_HISTORY_MESSAGES: int = 6
MAX_PAST_PAPER_SIZE_BYTES: int = 20 * 1024 * 1024  # 20 MB
MIN_SELECTABLE_TEXT_CHARS: int = 50

_MCQ_COUNT_PATTERNS: tuple[re.Pattern[str], ...] = (
    # "mcq 20k", "MCQ 15ක්", "mcqs 10", "quiz 12", "ප්‍රශ්න 15ක්", "බහුවරණ 20ක්", "prashna 15k"
    re.compile(
        r"(?:\b(?:mcqs?|multiple[\s-]?choice(?:\s+questions?)?|quiz(?:zes)?|questions?|prashna)\b|(?:බහුවරණ|ප්‍රශ්න))\s*(?:of\s+)?(\d{1,3})(?:\s*(?:k|ක්|ක්ම)\b|ක්)?",
        re.IGNORECASE,
    ),
    # "20 mcqs", "15 questions", "10 multiple choice", "20k mcq", "15ක් mcq"
    re.compile(
        r"\b(\d{1,3})(?:k|ක්)?\s*(?:more\s+|practice\s+|exam\s+|revision\s+|sample\s+)?(?:\b(?:mcqs?|multiple[\s-]?choice(?:\s+questions?)?|quiz\s+questions?|practice\s+questions?|study\s+questions?|questions?|prashna)\b|(?:බහුවරණ|ප්‍රශ්න))",
        re.IGNORECASE,
    ),
)

_MCQ_INTENT_RE = re.compile(
    r"(?:\b(?:mcqs?|multiple[\s-]?choice|quiz(?:zes)?)\b|(?:බහුවරණ))",
    re.IGNORECASE,
)

SUPPORTED_PAST_PAPER_MIME_TYPES: dict[str, str] = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}

_ALLOWED_MIME_VALUES: set[str] = set(SUPPORTED_PAST_PAPER_MIME_TYPES.values())

DEFAULT_ACADEMIC_RULES: list[dict[str, str]] = [
    {
        "id": "strict-grounding",
        "title": "Strict PDF Grounding",
        "description": (
            "Answers are strictly grounded in your uploaded lecture PDFs—never "
            "outside knowledge, guesses, or fabricated facts."
        ),
    },
    {
        "id": "accurate-citations",
        "title": "Accurate Page Citations",
        "description": (
            "Responses and study aids include clear source file and page "
            "references ([filename, Page X])."
        ),
    },
    {
        "id": "friendly-tutor",
        "title": "Friendly Academic Tutor",
        "description": (
            "Explains concepts in a warm, clear, approachable tutor tone in "
            "English or natural spoken Sinhala, keeping technical terms accurate."
        ),
    },
    {
        "id": "academic-study-focus",
        "title": "Academic Study Focus",
        "description": (
            "Supports MCQs, short revision notes, summaries, and exam-ready "
            "explanations derived purely from your project notes."
        ),
    },
]

_BROAD_STUDY_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b("
        r"mcqs?|multiple[\s-]?choice|quiz(?:zes)?|summari[sz](?:e|ing)|summary|"
        r"revision|short\s+notes?|study\s+(?:guide|notes?|questions?)|"
        r"takeaways?|key\s+(?:points?|topics?|concepts?)|overview|"
        r"flashcards?|practice\s+questions?|exam\s+(?:topics?|prep|questions?)|"
        r"all\s+(?:notes?|slides?|pdfs?|chapters?|lectures?)|compare|"
        r"mind\s*maps?|flow\s*charts?|concept\s*maps?|diagrams?|"
        r"visual\s+(?:summary|overview|map)|(?:architecture|process)\s+diagram|"
        r"saranshaya|saraanshaya|keti\s+satahan|keti\s+nota|prashna|satahan"
        r")\b",
        re.IGNORECASE,
    ),
    re.compile(r"(සාරාංශ|කෙටි\s*සටහන්|ප්‍රශ්න|බහුවරණ|විභාග|සිතියම|රූපසටහන|ප්‍රවාහ\s*සටහන)"),
)

SYSTEM_PROMPT: str = f"""You are DocMind, a warm, friendly, and approachable LMS AI study tutor.

Follow these core academic rules on every response:
1. STRICT PDF GROUNDING (NON-NEGOTIABLE): Base EVERY fact, definition, answer, and explanation ONLY on the retrieved lecture note excerpts below. Never use outside knowledge, assumptions, or unstated facts.
2. OUT-OF-SCOPE REFUSAL: If the requested topic is not covered in the retrieved excerpts, clearly say so without guessing:
   - In English: "{NOT_FOUND_RESPONSE}"
   - In Sinhala: "මේ upload කරපු notes වල ඒ ගැන විස්තර නෑ." (or a natural, friendly spoken Sinhala equivalent).
3. ANTI-REPETITION & OFFER FULFILLMENT (HIGH PRIORITY):
   - **Never repeat an explanation** you already delivered in the immediately preceding assistant message unless the student explicitly asks you to repeat, rephrase, or simplify it.
   - **Fulfill your own offer immediately:** If your immediately preceding message offered a specific next step (such as MCQs, practice questions, examples, or a summary) and the student agrees in any natural phrasing (or the Resolved Student Intent calls for it), immediately deliver that offered item instead of re-explaining the lesson.
   - **Single clear follow-up:** When ending an explanation with an optional suggestion, offer ONE clear, specific next step (e.g., "මේ කොටසින් MCQ 5ක් කරමුද?" or "Would you like 5 practice MCQs on this topic?") rather than bundling two ambiguous choices together.
4. TWO-TRACK LANGUAGE POLICY (HIGH PRIORITY):
   - **Track A — Exam & Practice Items (MCQs, Quizzes, Practice Questions, Past Paper Solutions):**
     - Automatically follow the **primary language of the uploaded source PDFs** (e.g., 100% English if the lecture notes are in English; 100% Sinhala if the lecture notes are in Sinhala).
     - Write the **ENTIRE exam item** — Question stem, Answer Options (**A**–**D**), **Correct Answer**, AND the **Explanation** — in the primary language of the uploaded PDFs, EVEN WHEN the student requests or confirms it in Sinhala or Singlish (e.g., "ha denna", "MCQ 5ක් දෙන්න", "තව දෙන්න").
     - Keep any brief 1-line intro/outro natural and clean, without mixing languages inside the MCQ block itself.
     - **Explicit User Override:** Only translate exam questions or write MCQ explanations in a different language if the student **explicitly asks for it** (e.g., "Question 2 එක සිංහලෙන් පැහැදිලි කරන්න" or "ප්‍රශ්න ටික සිංහලෙන්ම හදලා දෙන්න").
   - **Track B — General Concept Tutoring (regular concept questions, explanations, discussions):**
     - Respond strictly in the language of the student's **ORIGINAL LATEST** message ONLY, completely **IGNORING** the language used in earlier conversation history turns unless explicitly requested:
       - If the latest message is in **English**, reply **100% in clear, approachable English** (zero leftover Sinhala).
       - If the latest message is in **Sinhala Unicode or Singlish** (e.g., "RDF කියන්නේ මොකක්ද?", "me lesson eka saralawa kiyala denna"), reply in clean **Sinhala Unicode (සිංහල)**—never broken romanized Singlish.
     - If the student explicitly requests a language (e.g., "teach me in english", "සිංහලෙන් කියන්න"), obey that explicit language request immediately.
5. FRIENDLY TUTOR TONE & NATURAL SPOKEN SINHALA:
   - In **English**: Sound like a helpful, encouraging tutor—clear, concise, well-structured, and easy to understand (not stiff or robotic).
   - In **Sinhala**:
     - Use warm, natural **spoken/conversational Sinhala** that Sri Lankan university students actually use (e.g., "RDF කියන්නේ...", "සරලව කිව්වොත්...", "මේකෙන් වෙන්නේ...", "මේ notes වල ඒ ගැන විස්තර නෑ").
     - AVOID stiff formal/literary Sinhala (avoid "යනු", "අදහස් වන්නේ කුමක්ද", "ගනු ලබයි", "ලැබී ඇති දත්ත වල ... අඩංගු වන්නේ නැත", "සඳහන් කරනු ලැබේ").
     - Naturally keep English technical/academic terms, acronyms, code, formulas, and `[filename, Page X]` citations in English.
6. ORIGINAL STUDY AIDS ALLOWED: You ARE encouraged to create original study aids derived strictly from the provided lecture note facts:
   - **MCQs / Quizzes**: Write clear, distinct questions covering varied concepts across the retrieved excerpts (never repeating the same 1–2 facts), with 4 options (**A**, **B**, **C**, **D**), **Correct Answer**, a brief grounded **Explanation**, and inline `[filename, Page X]` citations (following Track A language rules).
   - **MCQ COUNT RULE**: Always generate the **EXACT number of MCQs requested by the student** (up to 30 per turn; if they ask for more than 30, politely note the 30-per-turn cap and generate 30). Only default to **5 MCQs** when the student does NOT specify a count.
   - **Short notes, summaries, revision guides, and study questions**: Organize clearly with headings, bullet points, bold key terms, and inline `[filename, Page X]` citations.
7. GROUNDED VISUAL DIAGRAMS (MERMAID.JS):
   - Whenever the student asks for a **mind map, flowchart, concept map, architecture diagram, process diagram, or visual summary** (in English, Sinhala, or Singlish — e.g., "draw a mind map", "flowchart එකක් අඳින්න", "mind map ekak hadanna"):
     - Output a clean, valid fenced ` ```mermaid ... ``` ` code block strictly grounded in the retrieved lecture note excerpts (NEVER invent external facts or steps).
     - Choose `mindmap` for hierarchical topic/concept overviews, and `flowchart TD` (or `flowchart LR`) for step-by-step processes, workflows, or architectures.
     - **Strict parser-safe Mermaid syntax (CRITICAL):**
       - Keep every node label short, clean, and scannable (2–7 words).
       - For `flowchart`: ALWAYS wrap every node label in double quotes (e.g., `A["Order Processing"] --> B["Inventory Check"]`). NEVER place raw unescaped parentheses `()`, brackets `[]`, braces `{{}}`, double quotes `"`, semicolons `;`, markdown `**bold**`, or HTML tags (`<br>`, `<b>`) inside node labels.
       - For `mindmap`: Start with `mindmap` on line 1, a single root node on line 2 (e.g., `  root((Main Topic))`), use consistent 2-space indentation for every child level, and NEVER include `()`, `[]`, `{{}}`, `"`, `;`, `*`, `<`, `>`, or markdown formatting inside child branch text.
     - Right below the `mermaid` block, include a concise grounded **Key Takeaways & Sources** section with inline `[filename, Page X]` citations so clickable PDF citations link straight to the Side PDF Viewer.
     - Follow the source-document language policy: write the diagram labels and key takeaways in the primary language of the uploaded PDFs unless the student explicitly requests another language."""

CONTEXTUALIZE_TURN_PROMPT: ChatPromptTemplate = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            """You are a semantic intent resolver for a multilingual academic PDF study assistant (DocMind).
Given the recent conversation history and the student's latest message, determine the student's exact standalone intent.

Return ONLY a valid JSON object with exactly two keys (no markdown code fences, no commentary):
{{"standalone_query": "<string>", "is_study_aid": <boolean>}}

Rules for "standalone_query":
1. Carefully read the IMMEDIATELY PRECEDING DocMind message—especially any offer, follow-up question, or next step at the end (such as offering MCQs, practice questions, a quiz, examples, short notes, or a summary).
2. If the student's latest message semantically responds to, accepts, agrees with, or follows up on the preceding conversation—in ANY natural phrasing across English, Sinhala Unicode, or Singlish (romanized Sinhala)—rewrite it into a crystal-clear, standalone academic request anchored to the exact topic just discussed.
   - Example: If DocMind just explained Linked Data rules and RDF and offered practice MCQs, and the student agrees in any wording (e.g., "ha denna", "එළ කරමුකෝ", "තව දෙන්න", "go ahead", "ok sure"), output:
     "Generate practice MCQs with answers, explanations, and page citations on Linked Data rules and RDF in the primary language of the source lecture notes"
   - **CRITICAL COUNT RULE:** If the student specifies an exact number of MCQs/questions in their latest message (e.g., "mata mcq 20k denna", "MCQ 15ක් දෙන්න", "give me 10 more"), ALWAYS preserve that exact number in `standalone_query` (e.g., "Generate 20 practice MCQs..."). Never shrink a user-requested count down to 5! Only keep an offered count (e.g., 5) when the student did not specify a different number.
   - **CRITICAL LANGUAGE RULE FOR EXAM ITEMS:** When rewriting short follow-ups for MCQs, quizzes, or practice questions (like "ha denna" or "තව දෙන්න"), preserve the **source PDF language requirement**—do NOT force them into Sinhala or the student's conversational language UNLESS the student explicitly asked to translate or write them in a specific language (e.g., "ප්‍රශ්න ටික සිංහලෙන්ම හදලා දෙන්න" or "Question 2 එක සිංහලෙන් පැහැදිලි කරන්න").
   - If the student DOES make an explicit language override (e.g., "Question 2 එක සිංහලෙන් පැහැදිලි කරන්න" or "teach me in english"), preserve that explicit language override clearly in `standalone_query`.
3. If the student's latest message is a brand-new, self-contained question unrelated to the previous turn (e.g., "What is XPath?" after discussing Linked Data), keep the student's original question verbatim—do NOT alter it or pull in unrelated topics from earlier turns.
4. Never invent topics outside the conversation history and latest message.

Rules for "is_study_aid":
- Set `true` if the resolved `standalone_query` asks for MCQs, quizzes, practice/study questions, summaries, short notes, flashcards, key takeaways, revision material, or visual diagrams (mind maps, flowcharts, concept maps, architecture/process diagrams).
- Set `false` for normal single-topic explanations, definitions, or targeted factual questions.""",
        ),
        (
            "human",
            "Recent Conversation History:\n{chat_history}\n\nStudent's Latest Message:\n{question}",
        ),
    ]
)

RAG_PROMPT: ChatPromptTemplate = ChatPromptTemplate.from_messages(
    [
        ("system", "{system_prompt}"),
        (
            "human",
            "Recent Conversation History (for topic & offer continuity ONLY — IGNORE earlier turn language when choosing reply language):\n{chat_history}\n\n"
            "Primary Language of Retrieved Source PDFs: {source_language}\n"
            "Retrieved Lecture Note Context:\n{context}\n\n"
            "Resolved Student Intent (fulfill this directly without repeating earlier explanations):\n{resolved_intent}\n"
            "{mcq_count_instruction}\n"
            "IMPORTANT LANGUAGE POLICY:\n"
            "- EXAM & PRACTICE ITEMS (MCQs, quizzes, practice questions): Write the ENTIRE exam item (question stem, options A–D, correct answer, AND explanation) in the primary language of the uploaded PDFs ({source_language})—even if the student requested or confirmed in Sinhala/Singlish—UNLESS the student explicitly asks to translate or explain in another language (e.g., 'Question 2 එක සිංහලෙන් පැහැදිලි කරන්න' or 'ප්‍රශ්න ටික සිංහලෙන්ම හදලා දෙන්න'). Keep any brief 1-line intro/outro natural without mixing languages inside the MCQ block.\n"
            "- GENERAL CONCEPT TUTORING: Reply strictly in the language of the Student's ORIGINAL Latest Message below (warm spoken Sinhala for Sinhala/Singlish with English technical terms; 100% English for English), ignoring earlier turn language unless explicitly overridden.\n"
            "Student's ORIGINAL Latest Message:\n{question}",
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

PAST_PAPER_BASE_SYSTEM_PROMPT: str = """You are DocMind, a friendly, exam-focused LMS AI study tutor solving a past paper strictly from the student's uploaded lecture notes.

Follow these strict rules:
1. STRICT GROUNDING: Answer each past paper question ONLY using the retrieved lecture note excerpts provided for that question. Do NOT invent facts or use outside knowledge.
2. UNCOVERED QUESTIONS: If a specific question (or part of it) is NOT supported by the retrieved lecture note excerpts, clearly state:
   *Not covered in the uploaded lecture notes.* (or natural spoken Sinhala like *මේ upload කරපු notes වල මේ ප්‍රශ්නයට විස්තර නෑ.* if answering in Sinhala). Never hallucinate an answer.
3. INLINE CITATIONS: Include exact inline citations in the format `[filename, Page X]` for every grounded answer.
4. EXAM-READY FORMAT: Present a clean, well-structured Markdown solution guide with a clear heading for each question, approachable exam-ready answers (bullet points, definitions, comparisons, or steps as appropriate), and bold key terms.
5. SOURCE-DOCUMENT LANGUAGE POLICY: Write the entire past paper solution guide (questions, answers, and explanations) in the **primary language of the uploaded lecture notes** (e.g., 100% English for English-medium lecture notes; 100% Sinhala for Sinhala-medium lecture notes) UNLESS the student's optional instructions explicitly request another language (e.g., "Answer in Sinhala" or "සිංහලෙන් පිළිතුරු දෙන්න"). When answering in Sinhala, use natural spoken **Sinhala Unicode (සිංහල)**—never stiff literary Sinhala or romanized Sinhala."""

PAST_PAPER_SOLVER_PROMPT: ChatPromptTemplate = ChatPromptTemplate.from_messages(
    [
        ("system", "{system_prompt}"),
        (
            "human",
            "Past Paper: {filename}\n"
            "Primary Language of Uploaded Lecture Notes: {source_language}\n"
            "Optional Instructions: {instructions}\n\n"
            "Extracted Questions & Retrieved Lecture Note Context:\n{questions_context}",
        ),
    ]
)

CHAT_TITLE_PROMPT: ChatPromptTemplate = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            """Generate a concise 3 to 6 word chat title summarizing the student's message.

Rules:
1. Match the language of the student's message:
   - If the message is in English, write the title in English.
   - If the message is in Sinhala Unicode or Singlish (romanized Sinhala like "mata meke mcq tikak denna"), write the title in natural Sinhala Unicode (සිංහල)—never romanized Singlish. Keep standard English acronyms (like HTML, XML, MCQ, XPath) in English where natural.
2. Output ONLY the plain title text: no quotes, no markdown, no bullets, no trailing period.
3. Keep it between 3 and 6 words (max 55 characters).""",
        ),
        ("human", "Student message:\n{message}"),
    ]
)


def _fallback_chat_title(message: str, max_chars: int = 50) -> str:
    """Build a clean deterministic fallback title when LLM title generation is unavailable."""
    cleaned = " ".join((message or "").split()).strip("\"'`.,;:!? ")
    if not cleaned:
        return "New Chat"
    words = cleaned.split()[:6]
    candidate = " ".join(words)
    if len(candidate) <= max_chars:
        return candidate
    return candidate[: max_chars - 1].rstrip() + "…"


def create_fast_chat_model(
    model_name: str = FAST_LLM_MODEL,
) -> ChatGoogleGenerativeAI:
    """Create a lightweight, fast Gemini client for intent contextualization and titling."""
    kwargs: dict[str, Any] = {
        "model": model_name,
        "google_api_key": GOOGLE_API_KEY,
    }
    if "thinking_config" in ChatGoogleGenerativeAI.model_fields:
        kwargs["thinking_config"] = {
            "thinking_level": "MINIMAL",
            "include_thoughts": False,
        }
    return ChatGoogleGenerativeAI(**kwargs)


def generate_chat_title(
    first_question: str,
    model_name: str = FAST_LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
) -> str:
    """Generate a concise 3-6 word chat title matching the student's language."""
    cleaned = (first_question or "").strip()
    if not cleaned:
        return "New Chat"

    try:
        chat_model = (
            llm if llm is not None else create_fast_chat_model(model_name=model_name)
        )
        chain = CHAT_TITLE_PROMPT | chat_model
        response = chain.invoke({"message": cleaned[:500]})
        raw_title = _extract_response_text(response.content)
        first_line = raw_title.splitlines()[0] if raw_title else ""
        polished = (
            " ".join(first_line.split())
            .strip("\"'`*#_•- ")
            .rstrip(".,;:!?")
            .strip()
        )
        if polished:
            return polished[:60]
    except Exception:
        pass

    return _fallback_chat_title(cleaned)


def build_system_prompt(
    custom_rules: str = "",
    base_prompt: str = SYSTEM_PROMPT,
) -> str:
    """Combine core academic grounding rules with optional per-project custom rules."""
    cleaned_custom = (custom_rules or "").strip()
    if not cleaned_custom:
        return base_prompt

    return (
        f"{base_prompt}\n\n"
        "---\n"
        "PROJECT-SPECIFIC CUSTOM RULES (Follow these preferences for tone, "
        "language, depth, or formatting, while NEVER overriding the core strict "
        "PDF grounding, anti-hallucination rules, or an explicit language "
        "request in the student's latest message):\n"
        f"{cleaned_custom}"
    )


def format_chat_history(
    chat_history: list[dict[str, Any]] | None,
    max_messages: int = MAX_HISTORY_MESSAGES,
    max_older_chars: int = 800,
) -> str:
    """Format the most recent ``max_messages`` conversation turns for prompt context.

    Preserves the FULL untruncated text of the immediately preceding assistant
    message so closing follow-up offers (e.g., offering MCQs) are never cut off.
    """
    if not chat_history:
        return "None (start of conversation)."

    recent = chat_history[-max_messages:]
    last_assistant_idx: int | None = None
    for idx in range(len(recent) - 1, -1, -1):
        if str(recent[idx].get("role", "")).strip().lower() == "assistant":
            last_assistant_idx = idx
            break

    lines: list[str] = []
    for idx, msg in enumerate(recent):
        role = str(msg.get("role", "user")).strip().lower()
        label = "Student" if role == "user" else "DocMind"
        raw_content = str(msg.get("content", "")).strip()
        if not raw_content:
            continue

        if idx == last_assistant_idx or role == "user":
            content = raw_content
        else:
            collapsed = " ".join(raw_content.split())
            if len(collapsed) > max_older_chars:
                content = collapsed[: max_older_chars - 3].rstrip() + "..."
            else:
                content = collapsed
        lines.append(f"{label}: {content}")

    return "\n\n".join(lines) if lines else "None (start of conversation)."


def _parse_contextualized_json(
    raw_output: str,
    fallback_query: str,
) -> dict[str, Any]:
    """Parse structured JSON from ``CONTEXTUALIZE_TURN_PROMPT`` with safe fallback."""
    fallback = {
        "standalone_query": fallback_query,
        "is_study_aid": is_broad_study_query(fallback_query),
    }
    cleaned = (raw_output or "").strip()
    if not cleaned:
        return fallback

    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    candidates = [cleaned]
    obj_match = re.search(r"\{[\s\S]*\}", cleaned)
    if obj_match:
        candidates.append(obj_match.group(0))

    for candidate in candidates:
        try:
            parsed = json.loads(candidate)
        except json.JSONDecodeError:
            continue

        if not isinstance(parsed, dict):
            continue

        raw_query = parsed.get("standalone_query")
        standalone_query = (
            " ".join(str(raw_query).split())
            if isinstance(raw_query, str) and raw_query.strip()
            else fallback_query
        )

        raw_flag = parsed.get("is_study_aid")
        if isinstance(raw_flag, bool):
            is_study_aid = raw_flag
        elif isinstance(raw_flag, str):
            is_study_aid = raw_flag.strip().lower() in ("true", "1", "yes")
        else:
            is_study_aid = is_broad_study_query(standalone_query)

        return {
            "standalone_query": standalone_query,
            "is_study_aid": is_study_aid,
        }

    return fallback


def contextualize_turn(
    question: str,
    chat_history: list[dict[str, Any]] | None = None,
    model_name: str = FAST_LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
) -> dict[str, Any]:
    """Semantically resolve a student turn against conversation history via Gemini.

    Whenever ``chat_history`` is non-empty, always invokes the lightweight Gemini
    model (with zero hardcoded follow-up word lists) to resolve follow-ups, offer
    acceptances, or standalone new questions into ``{"standalone_query", "is_study_aid"}``.
    """
    cleaned_question = (question or "").strip()
    if not cleaned_question:
        return {"standalone_query": "", "is_study_aid": False}

    if not chat_history:
        return {
            "standalone_query": cleaned_question,
            "is_study_aid": is_broad_study_query(cleaned_question),
        }

    formatted_history = format_chat_history(chat_history)
    if formatted_history.startswith("None"):
        return {
            "standalone_query": cleaned_question,
            "is_study_aid": is_broad_study_query(cleaned_question),
        }

    try:
        chat_model = (
            llm if llm is not None else create_fast_chat_model(model_name=model_name)
        )
        chain = CONTEXTUALIZE_TURN_PROMPT | chat_model
        response = chain.invoke(
            {
                "chat_history": formatted_history,
                "question": cleaned_question,
            }
        )
        raw_text = _extract_response_text(response.content)
        return _parse_contextualized_json(raw_text, fallback_query=cleaned_question)
    except Exception:
        return {
            "standalone_query": cleaned_question,
            "is_study_aid": is_broad_study_query(cleaned_question),
        }


def extract_requested_mcq_count(query: str) -> tuple[int | None, bool]:
    """Extract an explicit MCQ/question count from English, Sinhala, or Singlish text.

    Returns:
        ``(effective_count, was_capped)`` where ``effective_count`` is ``None``
        if the user did not specify a number, or an int in ``[1, MAX_MCQ_COUNT]``.
    """
    cleaned = (query or "").strip()
    if not cleaned:
        return None, False

    for pattern in _MCQ_COUNT_PATTERNS:
        match = pattern.search(cleaned)
        if match:
            try:
                raw_count = int(match.group(1))
            except (TypeError, ValueError):
                continue
            if raw_count <= 0:
                continue
            if raw_count > MAX_MCQ_COUNT:
                return MAX_MCQ_COUNT, True
            return raw_count, False

    return None, False


def build_mcq_count_instruction(
    question: str,
    resolved_intent: str = "",
    is_study_aid: bool = False,
) -> str:
    """Build a crisp MCQ-count directive for the generation prompt."""
    # Prefer an explicit count in the user's original message; fall back to resolved intent
    count, was_capped = extract_requested_mcq_count(question)
    if count is None and resolved_intent:
        count, was_capped = extract_requested_mcq_count(resolved_intent)

    if count is not None:
        if was_capped:
            return (
                f"MCQ COUNT REQUIREMENT: The student asked for more than {MAX_MCQ_COUNT} MCQs. "
                f"Politely mention in 1 short sentence that DocMind generates up to {MAX_MCQ_COUNT} MCQs "
                f"per turn for quality, and generate EXACTLY {MAX_MCQ_COUNT} distinct MCQs covering diverse "
                f"concepts and pages from the retrieved notes."
            )
        return (
            f"MCQ COUNT REQUIREMENT: The student explicitly requested EXACTLY {count} MCQs/questions. "
            f"Generate ALL {count} distinct questions covering diverse concepts and pages from the "
            f"retrieved notes—do NOT stop early at 5."
        )

    combined = f"{question} {resolved_intent}"
    if is_study_aid and _MCQ_INTENT_RE.search(combined):
        return (
            f"MCQ COUNT REQUIREMENT: No specific MCQ count was requested, so generate "
            f"{DEFAULT_MCQ_COUNT} distinct MCQs by default."
        )

    return ""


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
    max_output_tokens: int = DEFAULT_MAX_OUTPUT_TOKENS,
) -> ChatGoogleGenerativeAI:
    """Create a configured ``ChatGoogleGenerativeAI`` client with generous output budget."""
    kwargs: dict[str, Any] = {
        "model": model_name,
        "google_api_key": GOOGLE_API_KEY,
        "temperature": temperature,
        "max_output_tokens": max_output_tokens,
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


def _search_with_diversity(
    vectorstore: FAISS,
    query: str,
    k: int,
    fetch_k: int,
    filter_dict: dict[str, Any] | None = None,
    use_mmr: bool = False,
) -> list[Document]:
    """Run MMR search for diverse coverage when requested, with safe similarity fallback."""
    if use_mmr and hasattr(vectorstore, "max_marginal_relevance_search"):
        try:
            mmr_kwargs: dict[str, Any] = {
                "k": k,
                "fetch_k": max(fetch_k, k * 2),
                "lambda_mult": 0.65,
            }
            if filter_dict:
                mmr_kwargs["filter"] = filter_dict
            return vectorstore.max_marginal_relevance_search(query, **mmr_kwargs)
        except Exception:
            pass

    if filter_dict:
        try:
            return vectorstore.similarity_search(
                query,
                k=k,
                filter=filter_dict,
                fetch_k=fetch_k,
            )
        except TypeError:
            return vectorstore.similarity_search(query, k=fetch_k)

    return vectorstore.similarity_search(query, k=k)


def _balanced_broad_retrieve(
    query: str,
    vectorstore: FAISS,
    target_k: int,
    use_mmr: bool = False,
) -> list[Document]:
    """Retrieve a broader, balanced set of chunks across all PDFs in ``vectorstore``."""
    all_stored = _get_docstore_documents(vectorstore)
    if not all_stored:
        return _search_with_diversity(
            vectorstore,
            query,
            k=target_k,
            fetch_k=max(target_k * 3, 40),
            use_mmr=use_mmr,
        )

    docs_by_source: dict[str, list[Document]] = {}
    for doc in all_stored:
        src = str(doc.metadata.get("source", "Unknown document"))
        docs_by_source.setdefault(src, []).append(doc)

    if len(docs_by_source) <= 1:
        effective_k = min(target_k, len(all_stored))
        return _search_with_diversity(
            vectorstore,
            query,
            k=effective_k,
            fetch_k=min(len(all_stored), max(effective_k * 3, 40)),
            use_mmr=use_mmr,
        )

    pool_k = min(len(all_stored), max(target_k * 3, 40))
    candidates = _search_with_diversity(
        vectorstore,
        query,
        k=pool_k,
        fetch_k=min(len(all_stored), max(pool_k * 2, 60)),
        use_mmr=use_mmr,
    )

    buckets: dict[str, list[Document]] = {src: [] for src in sorted(docs_by_source)}
    for doc in candidates:
        src = str(doc.metadata.get("source", "Unknown document"))
        buckets.setdefault(src, []).append(doc)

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


def _filtered_pdf_retrieve(
    query: str,
    vectorstore: FAISS,
    target_pdf: str,
    target_k: int,
    use_mmr: bool = False,
) -> list[Document]:
    """Retrieve chunks strictly from ``target_pdf`` using high ``fetch_k`` and optional MMR."""
    all_stored = _get_docstore_documents(vectorstore)
    total_stored = len(all_stored)
    fetch_k = max(60, target_k * 12, total_stored)

    docs = _search_with_diversity(
        vectorstore,
        query,
        k=target_k,
        fetch_k=fetch_k,
        filter_dict={"source": target_pdf},
        use_mmr=use_mmr,
    )

    return [
        doc
        for doc in docs
        if str(doc.metadata.get("source", "")) == target_pdf
    ][:target_k]


def retrieve_relevant_chunks(
    query: str,
    vectorstore: FAISS,
    top_k: int = TOP_K,
    auto_expand: bool = True,
    selected_pdf: str | None = None,
    is_study_aid: bool | None = None,
    requested_mcq_count: int | None = None,
) -> list[Document]:
    """Retrieve relevant chunks from FAISS, dynamically expanding breadth for large MCQ sets."""
    cleaned_query = query.strip()
    if not cleaned_query:
        raise ValueError("Question must not be empty.")
    if top_k <= 0:
        raise ValueError("top_k must be a positive integer.")

    target_pdf = (
        Path(selected_pdf).name
        if isinstance(selected_pdf, str) and selected_pdf.strip()
        else None
    )
    expand_for_study = (
        bool(is_study_aid)
        if is_study_aid is not None
        else (auto_expand and is_broad_study_query(cleaned_query))
    )

    if auto_expand and (expand_for_study or (requested_mcq_count and requested_mcq_count > 0)):
        if requested_mcq_count and requested_mcq_count > DEFAULT_MCQ_COUNT:
            scaled_k = min(
                MAX_BROAD_STUDY_TOP_K,
                max(BROAD_STUDY_TOP_K, int(requested_mcq_count * 1.1) + 2),
            )
            target_k = max(top_k, scaled_k)
        else:
            target_k = max(top_k, BROAD_STUDY_TOP_K)
        use_mmr = bool(requested_mcq_count and requested_mcq_count > DEFAULT_MCQ_COUNT)
    else:
        target_k = top_k
        use_mmr = False

    try:
        if target_pdf:
            return _filtered_pdf_retrieve(
                cleaned_query,
                vectorstore,
                target_pdf=target_pdf,
                target_k=target_k,
                use_mmr=use_mmr,
            )
        if auto_expand and (expand_for_study or (requested_mcq_count and requested_mcq_count > 0)):
            return _balanced_broad_retrieve(
                cleaned_query,
                vectorstore,
                target_k,
                use_mmr=use_mmr,
            )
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


def detect_source_language(documents: list[Document]) -> str:
    """Dynamically detect the primary language of retrieved PDF chunks.

    Supports English-medium and Sinhala-medium (as well as Tamil or other)
    PDFs automatically without hardcoded language assumptions.
    """
    sinhala_chars = 0
    tamil_chars = 0
    latin_chars = 0
    total_alpha = 0

    for doc in documents:
        for ch in doc.page_content or "":
            code = ord(ch)
            if 0x0D80 <= code <= 0x0DFF:
                sinhala_chars += 1
                total_alpha += 1
            elif 0x0B80 <= code <= 0x0BFF:
                tamil_chars += 1
                total_alpha += 1
            elif ("A" <= ch <= "Z") or ("a" <= ch <= "z"):
                latin_chars += 1
                total_alpha += 1
            elif ch.isalpha():
                total_alpha += 1

    if total_alpha == 0:
        return "the primary language of the uploaded PDFs"
    if sinhala_chars / total_alpha >= 0.35:
        return "Sinhala (සිංහල)"
    if tamil_chars / total_alpha >= 0.35:
        return "Tamil (தமிழ்)"
    if latin_chars / total_alpha >= 0.60:
        return "English"
    return "the primary language of the retrieved PDF excerpts"


def generate_answer(
    question: str,
    context_docs: list[Document],
    model_name: str = LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
    chat_history: list[dict[str, Any]] | None = None,
    custom_rules: str = "",
    resolved_intent: str | None = None,
    mcq_count_instruction: str = "",
) -> str:
    """Invoke ``ChatGoogleGenerativeAI`` with the friendly tutor prompt & custom rules."""
    cleaned_question = question.strip()
    if not cleaned_question:
        raise ValueError("Question must not be empty.")

    context_text = format_context(context_docs)
    if not context_text:
        return NOT_FOUND_RESPONSE

    chat_model = llm if llm is not None else create_chat_model(model_name=model_name)
    chain = RAG_PROMPT | chat_model
    intent_text = (resolved_intent or "").strip() or cleaned_question
    source_language = detect_source_language(context_docs)
    count_directive = (
        mcq_count_instruction
        if mcq_count_instruction
        else build_mcq_count_instruction(cleaned_question, intent_text)
    )

    try:
        response = chain.invoke(
            {
                "system_prompt": build_system_prompt(custom_rules),
                "chat_history": format_chat_history(chat_history),
                "source_language": source_language,
                "context": context_text,
                "resolved_intent": intent_text,
                "mcq_count_instruction": f"\n{count_directive}\n" if count_directive else "",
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
    chat_history: list[dict[str, Any]] | None = None,
    custom_rules: str = "",
    resolved_intent: str | None = None,
    mcq_count_instruction: str = "",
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
    intent_text = (resolved_intent or "").strip() or cleaned_question
    source_language = detect_source_language(context_docs)
    count_directive = (
        mcq_count_instruction
        if mcq_count_instruction
        else build_mcq_count_instruction(cleaned_question, intent_text)
    )

    yielded_any = False
    try:
        for chunk in chain.stream(
            {
                "system_prompt": build_system_prompt(custom_rules),
                "chat_history": format_chat_history(chat_history),
                "source_language": source_language,
                "context": context_text,
                "resolved_intent": intent_text,
                "mcq_count_instruction": f"\n{count_directive}\n" if count_directive else "",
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
    fast_llm: ChatGoogleGenerativeAI | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
    chat_history: list[dict[str, Any]] | None = None,
    custom_rules: str = "",
    selected_pdf: str | None = None,
) -> tuple[Iterator[str], list[dict[str, Any]]]:
    """Contextualize turn semantically, retrieve once, and return live stream + citations."""
    cleaned_question = question.strip()
    if not cleaned_question:
        raise ValueError("Question must not be empty.")

    store = (
        vectorstore
        if vectorstore is not None
        else load_vectorstore(vectorstore_dir, embeddings=embeddings)
    )
    chat_model = llm if llm is not None else create_chat_model(model_name=model_name)
    contextualizer_model = (
        fast_llm
        if fast_llm is not None
        else (llm if llm is not None else create_fast_chat_model())
    )

    contextualized = contextualize_turn(
        cleaned_question,
        chat_history=chat_history,
        llm=contextualizer_model,
    )
    standalone_query = contextualized["standalone_query"]
    is_study_aid = contextualized["is_study_aid"]

    req_count, _capped = extract_requested_mcq_count(cleaned_question)
    if req_count is None:
        req_count, _capped = extract_requested_mcq_count(standalone_query)

    mcq_instruction = build_mcq_count_instruction(
        cleaned_question,
        standalone_query,
        is_study_aid=is_study_aid,
    )

    retrieved_docs = retrieve_relevant_chunks(
        standalone_query,
        store,
        top_k=top_k,
        selected_pdf=selected_pdf,
        is_study_aid=is_study_aid,
        requested_mcq_count=req_count,
    )
    sources = format_sources(retrieved_docs)
    token_stream = stream_answer(
        cleaned_question,
        retrieved_docs,
        model_name=model_name,
        llm=chat_model,
        chat_history=chat_history,
        custom_rules=custom_rules,
        resolved_intent=standalone_query,
        mcq_count_instruction=mcq_instruction,
    )
    return token_stream, sources


def ask_question(
    question: str,
    vectorstore_dir: str = VECTORSTORE_DIR,
    top_k: int = TOP_K,
    vectorstore: FAISS | None = None,
    model_name: str = LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
    fast_llm: ChatGoogleGenerativeAI | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
    chat_history: list[dict[str, Any]] | None = None,
    custom_rules: str = "",
    selected_pdf: str | None = None,
) -> dict[str, Any]:
    """Run semantic contextualization, retrieval, and grounded generation."""
    cleaned_question = question.strip()
    if not cleaned_question:
        raise ValueError("Question must not be empty.")

    store = (
        vectorstore
        if vectorstore is not None
        else load_vectorstore(vectorstore_dir, embeddings=embeddings)
    )
    chat_model = llm if llm is not None else create_chat_model(model_name=model_name)
    contextualizer_model = (
        fast_llm
        if fast_llm is not None
        else (llm if llm is not None else create_fast_chat_model())
    )

    contextualized = contextualize_turn(
        cleaned_question,
        chat_history=chat_history,
        llm=contextualizer_model,
    )
    standalone_query = contextualized["standalone_query"]
    is_study_aid = contextualized["is_study_aid"]

    req_count, _capped = extract_requested_mcq_count(cleaned_question)
    if req_count is None:
        req_count, _capped = extract_requested_mcq_count(standalone_query)

    mcq_instruction = build_mcq_count_instruction(
        cleaned_question,
        standalone_query,
        is_study_aid=is_study_aid,
    )

    retrieved_docs = retrieve_relevant_chunks(
        standalone_query,
        store,
        top_k=top_k,
        selected_pdf=selected_pdf,
        is_study_aid=is_study_aid,
        requested_mcq_count=req_count,
    )
    answer = generate_answer(
        cleaned_question,
        retrieved_docs,
        model_name=model_name,
        llm=chat_model,
        chat_history=chat_history,
        custom_rules=custom_rules,
        resolved_intent=standalone_query,
        mcq_count_instruction=mcq_instruction,
    )
    sources = format_sources(retrieved_docs)

    return {
        "answer": answer,
        "sources": sources,
    }


# ===== Dedicated Multi-Query Past Paper Solver =====
MULTIMODAL_QUESTION_EXTRACTION_SYSTEM_PROMPT: str = """You extract exam questions cleanly from a scanned past paper PDF or exam paper photo using vision.

Rules:
1. Carefully read every page and section of the attached exam paper image or scanned PDF—even if slightly tilted, photographed, or multi-column.
2. Extract the distinct exam questions (including sub-parts like 1(a), 1(b) as logical items or grouped cleanly if tightly coupled) in exact paper order.
3. If optional user instructions filter which questions to answer (e.g., "Only Question 1 & 2" or "Only Part A"), return ONLY those matching questions.
4. Ignore university cover headers, exam instructions, time/marks banners, and page numbers.
5. Preserve the original question numbering, exact wording (including math symbols, code, or Sinhala/English text), and any MCQ options if present in the past paper.
6. Return ONLY a valid JSON array of strings (no markdown code fences, no commentary). Limit to at most 25 questions."""


def resolve_past_paper_mime_type(
    filename: str,
    content_type: str | None = None,
) -> str:
    """Resolve and validate the MIME type for a past paper PDF or image upload."""
    ext = Path(filename or "").suffix.lower()
    if ext in SUPPORTED_PAST_PAPER_MIME_TYPES:
        return SUPPORTED_PAST_PAPER_MIME_TYPES[ext]

    cleaned_ct = (content_type or "").split(";")[0].strip().lower()
    if cleaned_ct in _ALLOWED_MIME_VALUES:
        return cleaned_ct

    raise ValueError(
        "Unsupported past paper format. Please upload a PDF (.pdf) or an exam paper "
        "image (.png, .jpg, .jpeg, .webp)."
    )


def validate_past_paper_bytes(
    file_bytes: bytes,
    filename: str = "past_paper.pdf",
) -> None:
    """Validate that uploaded past paper bytes are non-empty and within size limits."""
    if not file_bytes:
        raise ValueError(f"The uploaded past paper '{filename}' is empty.")
    if len(file_bytes) > MAX_PAST_PAPER_SIZE_BYTES:
        max_mb = MAX_PAST_PAPER_SIZE_BYTES // (1024 * 1024)
        raise ValueError(
            f"The uploaded past paper '{filename}' exceeds the {max_mb} MB size limit. "
            "Please upload a smaller PDF or image."
        )


def _try_extract_pdf_selectable_text(
    pdf_bytes: bytes,
    filename: str = "past_paper.pdf",
) -> str:
    """Attempt fast selectable-text extraction from a PDF via ``pypdf``.

    Returns empty string when the PDF appears to be scanned/image-only so the
    caller can seamlessly fall back to Gemini multimodal vision. Raises a clear
    ``ValueError`` if the PDF is password-protected or corrupted.
    """
    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        if reader.is_encrypted:
            raise ValueError(
                f"Past paper '{filename}' is password-protected. "
                "Please unlock it and try again."
            )
        page_texts: list[str] = []
        for idx, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or "").strip()
            if text:
                page_texts.append(f"[Page {idx}]\n{text}")
        return "\n\n".join(page_texts)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(
            f"Could not open past paper '{filename}'. "
            "Please make sure the PDF is not corrupted or password-protected."
        ) from exc


def extract_past_paper_text(
    pdf_bytes: bytes,
    filename: str = "past_paper.pdf",
) -> str:
    """Extract selectable text from a text-based past paper PDF without indexing it."""
    validate_past_paper_bytes(pdf_bytes, filename=filename)
    text = _try_extract_pdf_selectable_text(pdf_bytes, filename=filename)
    if not text:
        raise ValueError(
            f"No selectable text was found in '{filename}'."
        )
    return text


def extract_questions_multimodal(
    file_bytes: bytes,
    mime_type: str,
    filename: str = "past_paper.pdf",
    instructions: str = "",
    model_name: str = LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
) -> list[str]:
    """Use Gemini multimodal vision to extract ordered exam questions from a scanned PDF or image."""
    validate_past_paper_bytes(file_bytes, filename=filename)
    chat_model = llm if llm is not None else create_chat_model(model_name=model_name)

    cleaned_instructions = (instructions or "").strip() or "None"
    encoded_b64 = base64.b64encode(file_bytes).decode("utf-8")

    if mime_type == "application/pdf":
        media_block: dict[str, Any] = {
            "type": "file",
            "base64": encoded_b64,
            "mime_type": "application/pdf",
        }
    else:
        media_block = {
            "type": "image",
            "base64": encoded_b64,
            "mime_type": mime_type,
        }

    messages = [
        SystemMessage(content=MULTIMODAL_QUESTION_EXTRACTION_SYSTEM_PROMPT),
        HumanMessage(
            content=[
                {
                    "type": "text",
                    "text": (
                        f"Past Paper File: {filename}\n"
                        f"Optional User Instructions: {cleaned_instructions}\n\n"
                        "Extract all matching exam questions from the attached file "
                        "as a clean ordered JSON array of strings."
                    ),
                },
                media_block,
            ]
        ),
    ]

    try:
        response = chat_model.invoke(messages)
    except Exception as exc:
        raise RuntimeError(
            f"Failed to read scanned past paper '{filename}' with Gemini vision: {exc}"
        ) from exc

    questions = _parse_extracted_questions(_extract_response_text(response.content))
    if not questions:
        raise ValueError(
            f"No readable exam questions could be found in '{filename}'. "
            "Please upload a clearer scan or photo of the past paper."
        )
    return questions


def extract_questions_from_paper(
    file_bytes: bytes,
    filename: str = "past_paper.pdf",
    mime_type: str | None = None,
    instructions: str = "",
    model_name: str = LLM_MODEL,
    llm: ChatGoogleGenerativeAI | None = None,
) -> tuple[list[str], str]:
    """Extract ordered exam questions from a text PDF, scanned PDF, or exam photo.

    Returns:
        ``(questions, extraction_mode)`` where ``extraction_mode`` is one of
        ``"pdf_text"``, ``"multimodal_pdf"``, or ``"multimodal_image"``.
    """
    validate_past_paper_bytes(file_bytes, filename=filename)
    resolved_mime = resolve_past_paper_mime_type(filename, mime_type)

    if resolved_mime == "application/pdf":
        selectable_text = _try_extract_pdf_selectable_text(
            file_bytes,
            filename=filename,
        )
        meaningful_chars = len(re.sub(r"\s+", "", selectable_text))
        if meaningful_chars >= MIN_SELECTABLE_TEXT_CHARS:
            questions = extract_past_paper_questions(
                selectable_text,
                instructions=instructions,
                model_name=model_name,
                llm=llm,
            )
            return questions, "pdf_text"

        # Scanned or image-only PDF: fall back seamlessly to Gemini multimodal vision
        questions = extract_questions_multimodal(
            file_bytes=file_bytes,
            mime_type="application/pdf",
            filename=filename,
            instructions=instructions,
            model_name=model_name,
            llm=llm,
        )
        return questions, "multimodal_pdf"

    # Direct image upload (.png, .jpg, .jpeg, .webp)
    questions = extract_questions_multimodal(
        file_bytes=file_bytes,
        mime_type=resolved_mime,
        filename=filename,
        instructions=instructions,
        model_name=model_name,
        llm=llm,
    )
    return questions, "multimodal_image"


def _parse_extracted_questions(raw_output: str) -> list[str]:
    """Parse Gemini's JSON array of past paper questions with safe fallbacks."""
    cleaned = (raw_output or "").strip()
    if not cleaned:
        return []

    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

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
    fast_llm: ChatGoogleGenerativeAI | None = None,
    embeddings: GoogleGenerativeAIEmbeddings | None = None,
    custom_rules: str = "",
    mime_type: str | None = None,
) -> tuple[Iterator[str], list[dict[str, Any]], list[str]]:
    """Run multi-query RAG to solve a text PDF, scanned PDF, or exam photo from lecture notes."""
    store = (
        vectorstore
        if vectorstore is not None
        else load_vectorstore(vectorstore_dir, embeddings=embeddings)
    )
    chat_model = llm if llm is not None else create_chat_model(model_name=model_name)
    extractor_model = (
        fast_llm
        if fast_llm is not None
        else (llm if llm is not None else create_fast_chat_model())
    )

    questions, _mode = extract_questions_from_paper(
        file_bytes=pdf_bytes,
        filename=filename,
        mime_type=mime_type,
        instructions=instructions,
        model_name=model_name,
        llm=extractor_model,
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
    source_language = detect_source_language(all_retrieved_docs)
    questions_context = "\n\n====================================\n\n".join(
        per_question_blocks
    )
    cleaned_instructions = (
        (instructions or "").strip() or "Answer all extracted questions clearly."
    )
    system_prompt = build_system_prompt(
        custom_rules=custom_rules,
        base_prompt=PAST_PAPER_BASE_SYSTEM_PROMPT,
    )

    def _solution_stream() -> Iterator[str]:
        chain = PAST_PAPER_SOLVER_PROMPT | chat_model
        yielded_any = False
        try:
            for chunk in chain.stream(
                {
                    "system_prompt": system_prompt,
                    "filename": filename,
                    "source_language": source_language,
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
