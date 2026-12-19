import React, { useMemo, useState } from 'react';
import {
  BookOpenCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';

function buildReviewMistakesPrompt(wrongAnswers) {
  const count = wrongAnswers.length;
  const header =
    count === 1
      ? 'Please help me review the 1 MCQ I answered incorrectly from the quiz above, strictly grounded in my uploaded lecture notes with [filename.pdf, Page X] citations.'
      : `Please help me review the ${count} MCQs I answered incorrectly from the quiz above, strictly grounded in my uploaded lecture notes with [filename.pdf, Page X] citations.`;

  const instructions = [
    'For each missed question:',
    '1. Gently explain why my chosen option was incorrect.',
    '2. Clearly explain the correct concept with a simple, relatable example based strictly on the lecture notes (including exact [filename.pdf, Page X] citations).',
  ].join('\n');

  const items = wrongAnswers
    .map((item) => {
      const cleanStem = (item.question || '').replace(/\s+/g, ' ').trim();
      const pickedLabel = item.pickedText
        ? `${item.picked}) ${item.pickedText.replace(/\s+/g, ' ').trim()}`
        : item.picked;
      const correctLabel = item.correctText
        ? `${item.correct}) ${item.correctText.replace(/\s+/g, ' ').trim()}`
        : item.correct;
      return [
        `- Question ${item.number}: ${cleanStem}`,
        `  - My chosen option: ${pickedLabel}`,
        `  - Correct option: ${correctLabel}`,
      ].join('\n');
    })
    .join('\n\n');

  return `${header}\n\n${instructions}\n\nQuestions I missed:\n${items}`;
}

/**
 * Interactive Active Recall MCQ Card Set.
 * Renders options A-D as clickable buttons, hides answers/explanations until chosen
 * or revealed, tracks live score, supports reviewing missed questions, and uses
 * DocMind's Markdown + clickable citation renderer for stems, options, and explanations.
 */
export default function InteractiveMcqQuiz({
  mcqs,
  renderMarkdown,
  onReviewMistakes,
  isChatStreaming = false,
}) {
  // { [mcqId]: 'A' | 'B' | 'C' | 'D' }
  const [selectedByCard, setSelectedByCard] = useState({});
  // { [mcqId]: boolean }
  const [revealedByCard, setRevealedByCard] = useState({});

  const totalCount = mcqs.length;

  const { answeredCount, correctCount, allRevealed, wrongAnswers } = useMemo(() => {
    let answered = 0;
    let correct = 0;
    let revealed = 0;
    const missed = [];

    mcqs.forEach((mcq, idx) => {
      const picked = selectedByCard[mcq.id];
      if (picked) {
        answered += 1;
        if (picked === mcq.correctOption) {
          correct += 1;
        } else {
          const pickedOpt = mcq.options.find((o) => o.letter === picked);
          const correctOpt = mcq.options.find(
            (o) => o.letter === mcq.correctOption
          );
          missed.push({
            id: mcq.id,
            number: idx + 1,
            question: mcq.question,
            picked,
            pickedText: pickedOpt?.text || '',
            correct: mcq.correctOption,
            correctText: correctOpt?.text || '',
          });
        }
      }
      if (picked || revealedByCard[mcq.id]) {
        revealed += 1;
      }
    });

    return {
      answeredCount: answered,
      correctCount: correct,
      allRevealed: revealed === totalCount && totalCount > 0,
      wrongAnswers: missed,
    };
  }, [mcqs, selectedByCard, revealedByCard, totalCount]);

  const wrongCount = wrongAnswers.length;

  const handleReviewMistakes = () => {
    if (wrongCount === 0 || isChatStreaming || !onReviewMistakes) return;
    onReviewMistakes(buildReviewMistakesPrompt(wrongAnswers));
  };

  const handleSelectOption = (mcqId, letter) => {
    if (selectedByCard[mcqId]) return; // Already locked
    setSelectedByCard((prev) => ({ ...prev, [mcqId]: letter }));
    setRevealedByCard((prev) => ({ ...prev, [mcqId]: true }));
  };

  const handleToggleRevealCard = (mcqId) => {
    setRevealedByCard((prev) => ({ ...prev, [mcqId]: !prev[mcqId] }));
  };

  const handleToggleRevealAll = () => {
    if (allRevealed) {
      const next = {};
      for (const mcq of mcqs) {
        next[mcq.id] = false;
      }
      setRevealedByCard(next);
    } else {
      const next = {};
      for (const mcq of mcqs) {
        next[mcq.id] = true;
      }
      setRevealedByCard(next);
    }
  };

  const handleResetQuiz = () => {
    setSelectedByCard({});
    setRevealedByCard({});
  };

  const isPerfectScore = answeredCount === totalCount && correctCount === totalCount;

  return (
    <div className="my-3 space-y-3">
      {/* Sleek Top Quiz Bar (excluded from PDF print) */}
      <div
        data-no-print="true"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#191919] px-3.5 py-2.5"
      >
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#ECECEC]">
            <Sparkles className="h-3.5 w-3.5 text-[#22D3EE]" />
            <span>Practice Quiz</span>
          </span>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              isPerfectScore
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-[#22D3EE]/30 bg-[#22D3EE]/12 text-[#7DD3FC]'
            }`}
          >
            Score: {correctCount} / {totalCount}
          </span>
          {answeredCount > 0 && answeredCount < totalCount && (
            <span className="text-[11px] text-[#8E8E8E]">
              ({answeredCount} answered)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {wrongCount > 0 && onReviewMistakes && (
            <button
              type="button"
              disabled={isChatStreaming}
              onClick={handleReviewMistakes}
              title="Ask DocMind to explain only the questions you got wrong"
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-200 transition-all hover:border-amber-300/65 hover:bg-amber-400/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <BookOpenCheck className="h-3.5 w-3.5 text-amber-300" />
              <span>Review Mistakes ({wrongCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleRevealAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#242424] px-2.5 py-1 text-xs font-medium text-[#C8C8C8] transition-colors hover:border-white/[0.16] hover:bg-[#2F2F2F] hover:text-[#ECECEC] cursor-pointer"
          >
            {allRevealed ? (
              <>
                <EyeOff className="h-3.5 w-3.5" />
                <span>Hide All</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" />
                <span>Reveal All</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleResetQuiz}
            disabled={answeredCount === 0 && !allRevealed}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#242424] px-2.5 py-1 text-xs font-medium text-[#C8C8C8] transition-colors hover:border-white/[0.16] hover:bg-[#2F2F2F] hover:text-[#ECECEC] disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Quiz</span>
          </button>
        </div>
      </div>

      {/* Interactive MCQ Cards */}
      {mcqs.map((mcq, idx) => {
        const picked = selectedByCard[mcq.id] || null;
        const isLocked = Boolean(picked);
        const isRevealed = Boolean(revealedByCard[mcq.id]) || isLocked;

        return (
          <div
            key={mcq.id}
            className="rounded-2xl border border-white/[0.08] bg-[#1A1A1A] p-4 transition-colors"
          >
            {/* Card Header */}
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="rounded-md bg-[#2A2A2A] px-2 py-0.5 text-[11px] font-semibold text-[#7DD3FC]">
                Question {idx + 1}
              </span>

              {!isLocked && (
                <button
                  type="button"
                  data-no-print="true"
                  onClick={() => handleToggleRevealCard(mcq.id)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#9B9B9B] transition-colors hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
                >
                  {isRevealed ? (
                    <>
                      <EyeOff className="h-3 w-3" />
                      <span>Hide Answer</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3 w-3" />
                      <span>Show Answer</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Question Stem */}
            <div className="docmind-prose mb-3.5 text-[15px] font-medium text-[#F2F2F2]">
              {renderMarkdown(mcq.question)}
            </div>

            {/* Option Buttons A-D */}
            <div className="space-y-2">
              {mcq.options.map((opt) => {
                const isThisSelected = picked === opt.letter;
                const isThisCorrect = opt.letter === mcq.correctOption;

                let stateClasses =
                  'border-white/[0.08] bg-[#242424] text-[#E0E0E0] hover:border-[#22D3EE]/45 hover:bg-[#2C2C2C]';
                let badgeClasses = 'bg-[#171717] text-[#B4B4B4] border-white/[0.1]';

                if (isRevealed) {
                  if (isThisCorrect) {
                    stateClasses =
                      'border-emerald-500/55 bg-emerald-500/12 text-emerald-100';
                    badgeClasses =
                      'bg-emerald-500/25 text-emerald-300 border-emerald-400/40';
                  } else if (isThisSelected && !isThisCorrect) {
                    stateClasses = 'border-rose-500/55 bg-rose-500/12 text-rose-100';
                    badgeClasses = 'bg-rose-500/25 text-rose-300 border-rose-400/40';
                  } else {
                    stateClasses =
                      'border-white/[0.05] bg-[#1F1F1F] text-[#8E8E8E] opacity-70';
                    badgeClasses = 'bg-[#171717] text-[#7A7A7A] border-white/[0.06]';
                  }
                }

                return (
                  <button
                    key={opt.letter}
                    type="button"
                    disabled={isLocked}
                    onClick={() => handleSelectOption(mcq.id, opt.letter)}
                    className={`flex w-full items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm transition-all ${stateClasses} ${
                      isLocked ? 'cursor-default' : 'cursor-pointer'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${badgeClasses}`}
                    >
                      {opt.letter}
                    </span>
                    <div className="docmind-prose min-w-0 flex-1 text-[14px] leading-snug">
                      {renderMarkdown(opt.text)}
                    </div>
                    {isRevealed && isThisCorrect && (
                      <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0 text-emerald-400" />
                    )}
                    {isRevealed && isThisSelected && !isThisCorrect && (
                      <XCircle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-rose-400" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Revealed Answer & Explanation Box (with Clickable Citations!) */}
            {isRevealed && (
              <div className="mt-3.5 rounded-xl border border-white/[0.08] bg-[#141414] px-3.5 py-3">
                <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold">
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                    Correct Answer: {mcq.correctOption}
                  </span>
                  {picked && (
                    <span
                      className={
                        picked === mcq.correctOption
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }
                    >
                      {picked === mcq.correctOption
                        ? 'Correct!'
                        : `You selected ${picked}`}
                    </span>
                  )}
                </div>
                {mcq.explanation && (
                  <div className="docmind-prose text-[13.5px] leading-relaxed text-[#C8C8C8]">
                    {renderMarkdown(mcq.explanation)}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Convenient bottom Review Mistakes callout when user has missed questions */}
      {wrongCount > 0 && onReviewMistakes && (
        <div
          data-no-print="true"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/[0.07] px-3.5 py-2.5"
        >
          <p className="text-xs text-[#D4D4D4]">
            Got <span className="font-semibold text-amber-200">{wrongCount}</span>{' '}
            {wrongCount === 1 ? 'question' : 'questions'} wrong? Let DocMind break{' '}
            {wrongCount === 1 ? 'it' : 'them'} down with simple examples from your notes.
          </p>
          <button
            type="button"
            disabled={isChatStreaming}
            onClick={handleReviewMistakes}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/45 bg-amber-400/15 px-3.5 py-1.5 text-xs font-semibold text-amber-200 transition-all hover:border-amber-300/70 hover:bg-amber-400/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <BookOpenCheck className="h-3.5 w-3.5 text-amber-300" />
            <span>Review Mistakes ({wrongCount})</span>
          </button>
        </div>
      )}
    </div>
  );
}
