import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { BookOpen, Check, ChevronDown, Copy, FileText } from 'lucide-react';
import { DocMindAvatar } from './DocMindLogo';

const CITE_SCHEME = '#docmind-cite:';

// Matches inline citations like [notes.pdf, Page 4], [L4.pdf, Page 12, 22], [doc.pdf | Pages 3, 5]
const INLINE_CITATION_RE =
  /\[([^[\]\n]+?\.pdf)\s*[,|]\s*(?:Pages?|p\.?)\s*(\d+(?:\s*(?:,|&|and|-|–)\s*\d+)*)\]/gi;

function trimExcerpt(text, maxChars = 190) {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * Transform inline PDF citations outside code spans/blocks into clickable markdown links
 * using our internal #docmind-cite: scheme.
 */
function transformInlineCitations(markdown) {
  if (!markdown) return '';
  // Split around fenced code blocks and inline code so code samples stay untouched
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment; // code block or inline code
      return segment.replace(INLINE_CITATION_RE, (_match, rawFile, rawPages) => {
        const filename = rawFile.trim();
        const encodedFile = encodeURIComponent(filename);
        const pageNums = rawPages.match(/\d+/g) || ['1'];
        const uniquePages = [...new Set(pageNums)];

        return uniquePages
          .map((pageStr, pIdx) => {
            const label =
              pIdx === 0 ? `${filename} · p. ${pageStr}` : `p. ${pageStr}`;
            return `[${label}](${CITE_SCHEME}${encodedFile}:${pageStr})`;
          })
          .join(' ');
      });
    })
    .join('');
}

function parseCiteHref(href) {
  if (!href || !href.startsWith(CITE_SCHEME)) return null;
  const body = href.slice(CITE_SCHEME.length);
  const lastColon = body.lastIndexOf(':');
  if (lastColon <= 0) return null;
  const encodedFile = body.slice(0, lastColon);
  const pageNum = parseInt(body.slice(lastColon + 1), 10);
  try {
    return {
      filename: decodeURIComponent(encodedFile),
      page: Number.isFinite(pageNum) && pageNum > 0 ? pageNum : 1,
    };
  } catch {
    return null;
  }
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
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCitation?.({
                            filename: parsed.filename,
                            page: parsed.page,
                            snippet: findMatchingSnippet(
                              parsed.filename,
                              parsed.page
                            ),
                          })
                        }
                        title={`Open ${parsed.filename} at Page ${parsed.page}`}
                        className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-[#22D3EE]/25 bg-[#22D3EE]/10 px-1.5 py-0.5 align-baseline text-[11.5px] font-medium leading-tight text-[#7DD3FC] no-underline transition-colors hover:border-[#22D3EE]/55 hover:bg-[#22D3EE]/20 hover:text-white cursor-pointer"
                      >
                        <FileText className="h-3 w-3 shrink-0 opacity-85" />
                        <span>{children}</span>
                      </button>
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
                onClick={() =>
                  onOpenCitation?.({
                    filename: src.source,
                    page: src.page,
                    snippet: src.snippet,
                  })
                }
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
