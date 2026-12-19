import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { BookOpen, Check, ChevronDown, Copy, FileText } from 'lucide-react';
import {
  parseCiteHref,
  parseSingleCitation,
  transformInlineCitations,
} from '../utils/citations';
import { DocMindAvatar } from './DocMindLogo';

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
  onOpenCitation,
}) {
  const [copied, setCopied] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);

  const isUser = message.role === 'user';
  const sources = Array.isArray(message.sources) ? message.sources : [];

  const processedContent = useMemo(
    () => (isUser ? message.content : transformInlineCitations(message.content)),
    [isUser, message.content]
  );

  const findMatchingSnippet = (filename, page) => {
    const exact = sources.find(
      (s) => s.source === filename && Number(s.page) === Number(page)
    );
    if (exact?.snippet) return exact.snippet;
    const sameFile = sources.find((s) => s.source === filename);
    return sameFile?.snippet || '';
  };

  const handleOpenPage = (filename, page) => {
    onOpenCitation?.({
      filename,
      page,
      snippet: findMatchingSnippet(filename, page),
    });
  };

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
        {/* Assistant answer or streaming indicator */}
        {message.content ? (
          <div className="docmind-prose">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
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
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      {...props}
                    >
                      {children}
                    </a>
                  );
                },
                code: ({ className, children, ...props }) => {
                  // Defense-in-depth: intercept inline <code> whose full text is a citation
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
              }}
            >
              {processedContent}
            </ReactMarkdown>
            {isStreaming && (
              <span
                className="ml-1 inline-block h-4 w-1.5 translate-y-0.5 rounded-full bg-[#ECECEC]/80 animate-pulse"
                aria-hidden="true"
              />
            )}
          </div>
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

        {/* Action bar: Copy + Collapsible Sources */}
        {!isStreaming && (message.content || sources.length > 0) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {message.content && (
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
