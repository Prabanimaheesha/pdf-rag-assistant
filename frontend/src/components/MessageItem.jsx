import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileDown,
  FileText,
  Printer,
} from 'lucide-react';
import {
  parseCiteHref,
  parseSingleCitation,
  transformInlineCitations,
} from '../utils/citations';
import { downloadMarkdown, exportMessageAsPdf } from '../utils/exportGuide';
import { parseMcqSet } from '../utils/mcqParser';
import { DocMindAvatar } from './DocMindLogo';
import InteractiveMcqQuiz from './InteractiveMcqQuiz';
import MermaidDiagram from './MermaidDiagram';

function trimExcerpt(text, maxChars = 190) {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * Unified clickable cyan citation badge supporting single-page, multi-page, and range citations:
 * e.g. `📄 L4_XPath and XQuery.pdf · p. 36 · p. 40`
 */
function CitationBadge({ filename, pages, onOpenPage }) {
  const firstPage = pages[0]?.page || 1;

  return (
    <span className="mx-0.5 inline-flex max-w-full flex-wrap items-center rounded-md border border-[#22D3EE]/25 bg-[#22D3EE]/10 align-baseline text-[11.5px] font-medium leading-tight text-[#7DD3FC] transition-colors hover:border-[#22D3EE]/45">
      <button
        type="button"
        onClick={() => onOpenPage(filename, firstPage)}
        title={`Open ${filename} at Page ${firstPage}`}
        className="inline-flex max-w-[260px] items-center gap-1 rounded-l-md px-1.5 py-0.5 text-left transition-colors hover:bg-[#22D3EE]/20 hover:text-white cursor-pointer"
      >
        <FileText className="h-3 w-3 shrink-0 opacity-90" />
        <span className="truncate">{filename}</span>
      </button>

      {pages.map((item, idx) => (
        <React.Fragment key={`${item.spec}-${idx}`}>
          <span className="select-none text-[#22D3EE]/45" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => onOpenPage(filename, item.page)}
            title={`Jump to ${filename} — Page ${item.page}`}
            className={`px-1.5 py-0.5 transition-colors hover:bg-[#22D3EE]/25 hover:text-white cursor-pointer ${
              idx === pages.length - 1 ? 'rounded-r-md' : ''
            }`}
          >
            {item.label}
          </button>
        </React.Fragment>
      ))}
    </span>
  );
}

export default function MessageItem({
  message,
  isStreaming = false,
  isAnyStreaming = false,
  onOpenCitation,
  onSendFollowUp,
  chatTitle = '',
  projectName = '',
}) {
  const [copied, setCopied] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const exportMenuRef = useRef(null);
  const proseExportRef = useRef(null);

  const isUser = message.role === 'user';
  const sources = Array.isArray(message.sources) ? message.sources : [];

  // Close export dropdown on outside click or Escape
  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (e) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [exportMenuOpen]);

  // Only upgrade to Interactive MCQ cards once streaming completes (zero flicker!)
  const parsedMcqData = useMemo(() => {
    if (isUser || isStreaming || !message.content) return null;
    return parseMcqSet(message.content);
  }, [isUser, isStreaming, message.content]);

  const findMatchingSnippet = useCallback(
    (filename, page) => {
      const exact = sources.find(
        (s) => s.source === filename && Number(s.page) === Number(page)
      );
      if (exact?.snippet) return exact.snippet;
      const sameFile = sources.find((s) => s.source === filename);
      return sameFile?.snippet || '';
    },
    [sources]
  );

  const handleOpenPage = useCallback(
    (filename, page) => {
      onOpenCitation?.({
        filename,
        page,
        snippet: findMatchingSnippet(filename, page),
      });
    },
    [onOpenCitation, findMatchingSnippet]
  );

  const markdownComponents = useMemo(
    () => ({
      a: ({ href, children, ...props }) => {
        const parsed = parseCiteHref(href);
        if (parsed) {
          return (
            <CitationBadge
              filename={parsed.filename}
              pages={parsed.pages}
              onOpenPage={handleOpenPage}
            />
          );
        }
        return (
          <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
            {children}
          </a>
        );
      },
      pre: ({ children, ...props }) => {
        const child = Array.isArray(children) ? children[0] : children;
        const childClass = child?.props?.className || '';
        if (/\blanguage-mermaid\b/i.test(childClass)) {
          const childContent = child?.props?.children;
          const mermaidText = Array.isArray(childContent)
            ? childContent.map((c) => (typeof c === 'string' ? c : '')).join('')
            : typeof childContent === 'string'
              ? childContent
              : '';
          return (
            <MermaidDiagram
              code={mermaidText}
              isStreaming={isStreaming}
            />
          );
        }
        return <pre {...props}>{children}</pre>;
      },
      code: ({ className, children, ...props }) => {
        const isInlineCode = !className;
        const rawText = Array.isArray(children)
          ? children.map((c) => (typeof c === 'string' ? c : '')).join('')
          : typeof children === 'string'
            ? children
            : '';
        if (isInlineCode && rawText && !rawText.includes('\n')) {
          const citation = parseSingleCitation(rawText);
          if (citation) {
            return (
              <CitationBadge
                filename={citation.filename}
                pages={citation.pages}
                onOpenPage={handleOpenPage}
              />
            );
          }
        }
        return (
          <code className={className} {...props}>
            {children}
          </code>
        );
      },
    }),
    [handleOpenPage, isStreaming]
  );

  const renderMarkdownBlock = useCallback(
    (rawText) => (
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={markdownComponents}
      >
        {transformInlineCitations(rawText)}
      </ReactMarkdown>
    ),
    [markdownComponents]
  );

  const handleCopy = async () => {
    if (!message.content) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleExportPdf = () => {
    setExportMenuOpen(false);
    exportMessageAsPdf({
      contentElement: proseExportRef.current,
      chatTitle: chatTitle || 'Study Guide',
      projectName,
      sources,
    });
  };

  const handleDownloadMarkdown = () => {
    setExportMenuOpen(false);
    downloadMarkdown(message.content, {
      chatTitle: chatTitle || 'study-guide',
      projectName,
    });
  };

  if (isUser) {
    return (
      <div className="flex justify-end py-2.5">
        <div className="max-w-[82%] rounded-3xl bg-[#2F2F2F] px-5 py-3 text-[15px] leading-relaxed text-[#ECECEC] whitespace-pre-wrap break-words">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <div className="group flex items-start gap-3.5 py-3.5">
      <DocMindAvatar className="mt-0.5" />

      <div className="min-w-0 flex-1">
        {/* Assistant answer: Interactive MCQ Mode (completed MCQ sets) OR Standard Markdown */}
        {message.content ? (
          parsedMcqData ? (
            <div>
              {parsedMcqData.intro && (
                <div className="docmind-prose mb-2">
                  {renderMarkdownBlock(parsedMcqData.intro)}
                </div>
              )}

              <InteractiveMcqQuiz
                mcqs={parsedMcqData.mcqs}
                renderMarkdown={renderMarkdownBlock}
                onReviewMistakes={onSendFollowUp}
                isChatStreaming={isAnyStreaming}
              />

              {parsedMcqData.outro && (
                <div className="docmind-prose mt-3">
                  {renderMarkdownBlock(parsedMcqData.outro)}
                </div>
              )}

              {/* Hidden full-Markdown print mirror so PDF export always includes all answers & explanations */}
              <div ref={proseExportRef} className="hidden" aria-hidden="true">
                {renderMarkdownBlock(message.content)}
              </div>
            </div>
          ) : (
            <div ref={proseExportRef} className="docmind-prose">
              {renderMarkdownBlock(message.content)}
              {isStreaming && (
                <span
                  className="ml-1 inline-block h-4 w-1.5 translate-y-0.5 rounded-full bg-[#ECECEC]/80 animate-pulse"
                  aria-hidden="true"
                />
              )}
            </div>
          )
        ) : isStreaming ? (
          <div className="flex items-center gap-2.5 py-2" aria-label="Generating answer">
            <div className="flex items-center gap-1.5">
              <span className="docmind-dot h-2 w-2 rounded-full bg-[#22D3EE]/80" />
              <span className="docmind-dot h-2 w-2 rounded-full bg-[#22D3EE]/80" />
              <span className="docmind-dot h-2 w-2 rounded-full bg-[#22D3EE]/80" />
            </div>
            {message.statusText && (
              <span className="text-xs text-[#9B9B9B] animate-pulse">
                {message.statusText}
              </span>
            )}
          </div>
        ) : null}

        {/* Subtle muted indicator when user manually stopped streaming */}
        {!isStreaming && message.stopped && (
          <p className="mt-1.5 text-xs italic text-[#8E8E8E]">
            (Stopped)
          </p>
        )}

        {/* Action bar: Copy + Export (PDF / Markdown) + Collapsible Sources */}
        {!isStreaming && (message.content || sources.length > 0) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {message.content && (
              <>
                <button
                  type="button"
                  onClick={handleCopy}
                  title="Copy response"
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-[#9B9B9B] transition-colors hover:bg-[#2F2F2F] hover:text-[#ECECEC] cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>

                {/* Export Dropdown (PDF / Markdown) */}
                <div ref={exportMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setExportMenuOpen((prev) => !prev)}
                    title="Export study guide"
                    aria-haspopup="menu"
                    aria-expanded={exportMenuOpen}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#9B9B9B] transition-colors hover:bg-[#2F2F2F] hover:text-[#ECECEC] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export</span>
                    <ChevronDown
                      className={`h-3 w-3 transition-transform duration-150 ${
                        exportMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {exportMenuOpen && (
                    <div
                      role="menu"
                      className="absolute left-0 z-30 mt-1.5 w-48 overflow-hidden rounded-xl border border-white/[0.1] bg-[#252525] py-1 shadow-2xl"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleExportPdf}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[#ECECEC] transition-colors hover:bg-[#323232] cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5 text-[#22D3EE]" />
                        <span>Export as PDF</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleDownloadMarkdown}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[#ECECEC] transition-colors hover:bg-[#323232] cursor-pointer"
                      >
                        <FileDown className="h-3.5 w-3.5 text-[#9B9B9B]" />
                        <span>Download Markdown (.md)</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {sources.length > 0 && (
              <button
                type="button"
                onClick={() => setSourcesOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#1B1B1B] px-3 py-1 text-xs font-medium text-[#B8B8B8] transition-colors hover:border-white/[0.16] hover:bg-[#2A2A2A] hover:text-[#ECECEC] cursor-pointer"
              >
                <BookOpen className="h-3.5 w-3.5 text-[#7DD3FC]" />
                <span>
                  Sources · {sources.length}{' '}
                  {sources.length === 1 ? 'reference' : 'references'}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    sourcesOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}
          </div>
        )}

        {/* Expanded Clickable Citations Panel */}
        {sourcesOpen && sources.length > 0 && (
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
            {sources.map((src, idx) => (
              <button
                key={`${src.source}-${src.page}-${idx}`}
                type="button"
                onClick={() => handleOpenPage(src.source, src.page)}
                title={`Open ${src.source} at Page ${src.page}`}
                className="group/cite flex flex-col rounded-xl border border-white/[0.08] bg-[#191919] p-3 text-left transition-all hover:border-[#22D3EE]/40 hover:bg-[#222222] cursor-pointer"
              >
                <div className="mb-1.5 flex w-full items-center justify-between gap-2">
                  <span className="inline-flex max-w-[82%] items-center truncate rounded-md bg-[#2A2A2A] px-2 py-0.5 text-[11px] font-medium text-[#7DD3FC] group-hover/cite:bg-[#22D3EE]/15">
                    <span className="truncate" title={src.source}>
                      {src.source}
                    </span>
                    <span className="ml-1 shrink-0 text-[#9B9B9B]">
                      · Page {src.page}
                    </span>
                  </span>
                  <span className="shrink-0 text-[10px] font-medium text-[#7A7A7A] transition-colors group-hover/cite:text-[#22D3EE]">
                    View →
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[#9B9B9B]">
                  “{trimExcerpt(src.snippet)}”
                </p>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
