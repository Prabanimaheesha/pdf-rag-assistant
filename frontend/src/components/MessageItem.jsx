import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { BookOpen, Check, ChevronDown, Copy } from 'lucide-react';
import { DocMindAvatar } from './DocMindLogo';

function trimExcerpt(text, maxChars = 190) {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
}

export default function MessageItem({ message, isStreaming = false }) {
  const [copied, setCopied] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);

  const isUser = message.role === 'user';
  const sources = Array.isArray(message.sources) ? message.sources : [];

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
            <ReactMarkdown remarkPlugins={[remarkGfm]}>
              {message.content}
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

        {/* Expanded Citations Panel */}
        {sourcesOpen && sources.length > 0 && (
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
            {sources.map((src, idx) => (
              <div
                key={`${src.source}-${src.page}-${idx}`}
                className="rounded-xl border border-white/[0.08] bg-[#191919] p-3 transition-colors hover:border-white/[0.14]"
              >
                <div className="mb-1.5 flex items-center gap-1.5">
                  <span className="inline-flex max-w-full items-center truncate rounded-md bg-[#2A2A2A] px-2 py-0.5 text-[11px] font-medium text-[#7DD3FC]">
                    <span className="truncate" title={src.source}>
                      {src.source}
                    </span>
                    <span className="ml-1 shrink-0 text-[#9B9B9B]">
                      · Page {src.page}
                    </span>
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[#9B9B9B]">
                  “{trimExcerpt(src.snippet)}”
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
