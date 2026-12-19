import React, { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  FileText,
  FileWarning,
  Loader2,
  X,
} from 'lucide-react';
import { checkProjectPdfAvailable, getProjectPdfUrl } from '../api/docmindApi';

export default function PdfViewerPanel({
  projectId,
  citation, // { filename, page, snippet, clickCounter }
  onClose,
}) {
  const [status, setStatus] = useState('loading'); // 'loading' | 'available' | 'missing'
  const [panelWidth, setPanelWidth] = useState(520);
  const draggingRef = useRef(false);

  const filename = citation?.filename || '';
  const page = Math.max(1, Number(citation?.page) || 1);
  const snippet = citation?.snippet || '';
  const clickCounter = citation?.clickCounter || 0;

  useEffect(() => {
    if (!projectId || !filename) return;
    let cancelled = false;
    setStatus('loading');
    checkProjectPdfAvailable(projectId, filename).then((ok) => {
      if (!cancelled) {
        setStatus(ok ? 'available' : 'missing');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, filename]);

  // Smooth horizontal drag-resize on desktop
  useEffect(() => {
    const onMouseMove = (e) => {
      if (!draggingRef.current) return;
      const nextWidth = Math.min(
        Math.max(window.innerWidth - e.clientX, 340),
        Math.floor(window.innerWidth * 0.62)
      );
      setPanelWidth(nextWidth);
    };
    const onMouseUp = () => {
      if (draggingRef.current) {
        draggingRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  if (!citation || !projectId) return null;

  const pdfUrl = getProjectPdfUrl(projectId, filename, page);

  const startResize = (e) => {
    e.preventDefault();
    draggingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  return (
    <aside
      style={{ width: `${panelWidth}px` }}
      className="relative flex h-full shrink-0 flex-col border-l border-white/[0.08] bg-[#171717] max-md:fixed max-md:inset-0 max-md:z-40 max-md:!w-full"
      aria-label="PDF source viewer"
    >
      {/* Desktop resize handle */}
      <div
        onMouseDown={startResize}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize PDF viewer"
        title="Drag to resize"
        className="hidden md:block absolute -left-1 top-0 bottom-0 z-10 w-2 cursor-col-resize transition-colors hover:bg-[#22D3EE]/30"
      />

      {/* Viewer Header */}
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#1A1A1A] px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-[#22D3EE]" />
          <span
            className="truncate text-sm font-medium text-[#ECECEC]"
            title={filename}
          >
            {filename}
          </span>
          <span className="shrink-0 rounded-full border border-[#22D3EE]/30 bg-[#22D3EE]/12 px-2 py-0.5 text-[11px] font-medium text-[#7DD3FC]">
            Page {page}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {status === 'available' && (
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Open PDF in new tab"
              aria-label="Open PDF in new tab"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9B9B9B] transition-colors hover:bg-[#2F2F2F] hover:text-[#ECECEC]"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            title="Close PDF viewer"
            aria-label="Close PDF viewer"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9B9B9B] transition-colors hover:bg-[#2F2F2F] hover:text-[#ECECEC] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Viewer Body */}
      <div className="flex flex-1 flex-col overflow-hidden bg-[#131314]">
        {status === 'loading' ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-[#9B9B9B]">
            <Loader2 className="h-5 w-5 animate-spin text-[#22D3EE]" />
            <span className="text-xs">Opening {filename}…</span>
          </div>
        ) : status === 'available' ? (
          <iframe
            key={`${projectId}-${filename}-${page}-${clickCounter}`}
            src={pdfUrl}
            title={`${filename} — Page ${page}`}
            className="h-full w-full flex-1 border-0 bg-[#131314]"
          />
        ) : (
          /* Legacy PDF 404 Fallback Card */
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#1E1E1E] p-6 shadow-xl">
              <div className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-full bg-[#2A2A2A] text-[#22D3EE]">
                <FileWarning className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-semibold text-[#ECECEC]">
                Full PDF preview not available
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[#9B9B9B]">
                This PDF was uploaded before the built-in viewer was added. Re-upload it
                to view full pages.
              </p>

              {snippet && (
                <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#141414] p-3.5 text-left">
                  <div className="mb-1.5 text-[11px] font-medium text-[#7DD3FC]">
                    Cited Excerpt · {filename} · Page {page}
                  </div>
                  <p className="text-xs leading-relaxed text-[#C8C8C8]">
                    “{snippet}”
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
