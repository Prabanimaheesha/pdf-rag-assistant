/**
 * Resilient English & Sinhala MCQ parser for DocMind Interactive Active Recall Mode.
 *
 * Strictly validates every parsed MCQ (question stem, >=3 distinct lettered options A-D,
 * and a matching Correct Answer letter) and guarantees zero swallowed content:
 * if parsing is uncertain or non-MCQ essay content is interleaved, returns null so the
 * original Markdown renders 100% untouched.
 */

// Matches question headers like:
// "### Question 1", "**Question 1:** ...", "Question 1: ...", "Q1. ...", "**1.** ...", "1. ...", "**ප්‍රශ්නය 1:** ..."
const QUESTION_HEADER_RE =
  /^\s*(?:#{1,4}\s+)?(?:\*\*)?(?:(?:Question|Q|ප්‍රශ්නය)\s*\.?\s*(\d+)(?:\s*[:.)\-–])?|(\d+)[.)])(?:\*\*)?(?:\s*[:.)\-–])?\s*(.*)$/i;

// Matches lettered options A-D with explicit delimiter: "A) ...", "A. ...", "**A)** ...", "- **A.** ...", "(A) ..."
const OPTION_LINE_RE =
  /^\s*(?:[-*•]\s*)?(?:\*\*)?(?:\(([A-Da-d])\)|([A-Da-d])[.):])(?:\*\*)?\s+(.+)$/;

// Matches Correct Answer lines in English or Sinhala (colon inside or outside bold):
// "**Correct Answer:** B", "**Correct Answer**: B", "Correct Answer: B) HTTP", "**නිවැරදි පිළිතුර:** A"
const CORRECT_ANSWER_RE =
  /^\s*(?:[-*•>]\s*)?(?:\*\*)?(?:Correct\s+Answer|Answer|Ans|නිවැරදි\s+පිළිතුර|පිළිතුර)\s*(?:[:\-–]\s*(?:\*\*)?|(?:\*\*)?\s*[:\-–])\s*(?:\*\*)?\(?([A-Da-d])\)?(?:\*\*)?(?:[.):]|\s|$)(.*)$/i;

// Matches Explanation lines in English or Sinhala (colon inside or outside bold):
// "**Explanation:** ...", "**Explanation**: ...", "Explanation: ...", "- **පැහැදිලි කිරීම:** ..."
const EXPLANATION_RE =
  /^\s*(?:[-*•>]\s*)?(?:\*\*)?(?:Explanation|Rationale|Reason|පැහැදිලි\s+කිරීම|විස්තරය)\s*(?:[:\-–]\s*(?:\*\*)?|(?:\*\*)?\s*[:\-–])\s*(?:\*\*)?\s*(.*)$/i;

const DIVIDER_RE = /^\s*(?:---+|\*\*\*+|___+)\s*$/;

function stripOuterBold(text) {
  const t = (text || '').trim();
  if (t.startsWith('**') && t.endsWith('**') && t.length > 4) {
    const inner = t.slice(2, -2);
    if (!inner.includes('**')) return inner.trim();
  }
  return t;
}

/**
 * Parse a Markdown message into { intro, mcqs, outro } if it is a clean MCQ set.
 * Returns null if the message is not a valid MCQ set (safe fallback to regular Markdown).
 */
export function parseMcqSet(markdown) {
  if (!markdown || typeof markdown !== 'string') return null;

  // Quick pre-check: must contain at least one Correct Answer marker
  const lines = markdown.split(/\r?\n/);
  const hasAnyAnswerLine = lines.some((line) => CORRECT_ANSWER_RE.test(line));
  if (!hasAnyAnswerLine) return null;

  // Find candidate question start line indices (outside fenced code blocks)
  const starts = [];
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    // Skip option lines or answer/explanation lines that might look numbered
    if (OPTION_LINE_RE.test(line) || CORRECT_ANSWER_RE.test(line) || EXPLANATION_RE.test(line)) {
      continue;
    }

    const qMatch = line.match(QUESTION_HEADER_RE);
    if (qMatch) {
      const qNum = parseInt(qMatch[1] || qMatch[2], 10);
      if (Number.isFinite(qNum) && qNum >= 1 && qNum <= 50) {
        starts.push({ lineIndex: i, number: qNum, inlineStem: (qMatch[3] || '').trim() });
      }
    }
  }

  if (starts.length === 0) return null;

  const parsedBlocks = [];

  for (let s = 0; s < starts.length; s += 1) {
    const startIdx = starts[s].lineIndex;
    const endIdx = s + 1 < starts.length ? starts[s + 1].lineIndex : lines.length;
    const blockLines = lines.slice(startIdx, endIdx);

    const parsed = parseSingleMcqBlock(blockLines, starts[s]);
    if (parsed) {
      parsedBlocks.push({
        ...parsed,
        startIdx,
        consumedEndIdx: startIdx + parsed.consumedLineCount,
        blockEndIdx: endIdx,
      });
    }
  }

  if (parsedBlocks.length === 0) return null;

  // Ensure parsed MCQs form a contiguous block (no dropped essay sections between MCQs!)
  for (let i = 0; i < parsedBlocks.length - 1; i += 1) {
    const gapLines = lines.slice(
      parsedBlocks[i].consumedEndIdx,
      parsedBlocks[i + 1].startIdx
    );
    const nonTrivialGap = gapLines.some(
      (l) => l.trim() !== '' && !DIVIDER_RE.test(l)
    );
    if (nonTrivialGap) {
      return null; // Interleaved non-MCQ content: safe fallback to full Markdown
    }
  }

  // Intro prose before first MCQ (strip trailing dividers)
  const introLines = lines.slice(0, parsedBlocks[0].startIdx);
  while (
    introLines.length > 0 &&
    (introLines[introLines.length - 1].trim() === '' ||
      DIVIDER_RE.test(introLines[introLines.length - 1]))
  ) {
    introLines.pop();
  }

  // Outro prose after last MCQ (strip leading dividers)
  const lastBlock = parsedBlocks[parsedBlocks.length - 1];
  const outroLines = lines.slice(lastBlock.consumedEndIdx);
  while (
    outroLines.length > 0 &&
    (outroLines[0].trim() === '' || DIVIDER_RE.test(outroLines[0]))
  ) {
    outroLines.shift();
  }

  return {
    intro: introLines.join('\n').trim(),
    mcqs: parsedBlocks.map((b, idx) => ({
      id: `mcq-${idx + 1}`,
      number: b.number || idx + 1,
      question: b.question,
      options: b.options,
      correctOption: b.correctOption,
      explanation: b.explanation,
    })),
    outro: outroLines.join('\n').trim(),
  };
}

function parseSingleMcqBlock(blockLines, headerInfo) {
  let state = 'stem'; // 'stem' | 'options' | 'after_answer' | 'explanation' | 'done'
  const stemLines = [];
  if (headerInfo.inlineStem) {
    stemLines.push(stripOuterBold(headerInfo.inlineStem));
  }

  const options = [];
  const optionLetters = new Set();
  let correctOption = null;
  const explanationLines = [];
  let consumedLineCount = 1;

  for (let i = 1; i < blockLines.length; i += 1) {
    const line = blockLines[i];
    const trimmed = line.trim();

    if (DIVIDER_RE.test(line)) {
      if (state === 'explanation' || state === 'after_answer') {
        consumedLineCount = i + 1;
        state = 'done';
        break;
      }
      if (state === 'stem' || state === 'options') {
        continue;
      }
    }

    // Detect Correct Answer line
    const ansMatch = line.match(CORRECT_ANSWER_RE);
    if (ansMatch && options.length >= 3) {
      correctOption = ansMatch[1].toUpperCase();
      state = 'after_answer';
      consumedLineCount = i + 1;
      continue;
    }

    // Detect Explanation line
    const expMatch = line.match(EXPLANATION_RE);
    if (expMatch && correctOption) {
      if (expMatch[1] && expMatch[1].trim()) {
        explanationLines.push(expMatch[1].trim());
      }
      state = 'explanation';
      consumedLineCount = i + 1;
      continue;
    }

    // Detect Option A-D line
    const optMatch = line.match(OPTION_LINE_RE);
    if (optMatch && (state === 'stem' || state === 'options')) {
      const letter = (optMatch[1] || optMatch[2]).toUpperCase();
      const optText = optMatch[3].trim();
      if (!optionLetters.has(letter)) {
        optionLetters.add(letter);
        options.push({ letter, text: optText });
        state = 'options';
        consumedLineCount = i + 1;
        continue;
      }
    }

    if (state === 'stem') {
      if (trimmed) {
        stemLines.push(stripOuterBold(trimmed));
      }
      consumedLineCount = i + 1;
    } else if (state === 'options') {
      if (trimmed && options.length > 0) {
        // Multi-line continuation of the current option
        options[options.length - 1].text += ` ${trimmed}`;
        consumedLineCount = i + 1;
      }
    } else if (state === 'explanation') {
      if (!trimmed) {
        // Blank line after explanation: end this MCQ block so any trailing outro prose is preserved!
        break;
      }
      explanationLines.push(trimmed);
      consumedLineCount = i + 1;
    } else if (state === 'after_answer') {
      if (!trimmed) {
        continue;
      }
      // Unexpected non-explanation text after Correct Answer -> treat as outro prose!
      break;
    }
  }

  const questionText = stemLines.join('\n').trim();
  if (!questionText) return null;
  if (options.length < 3) return null;
  if (!correctOption || !optionLetters.has(correctOption)) return null;

  return {
    number: headerInfo.number,
    question: questionText,
    options,
    correctOption,
    explanation: explanationLines.join(' ').trim(),
    consumedLineCount,
  };
}
