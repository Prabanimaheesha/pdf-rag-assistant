import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import mermaid from 'mermaid';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  GitBranch,
  Loader2,
  Maximize2,
  Network,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  detectMermaidDiagramType,
  sanitizeMermaidCode,
} from '../utils/mermaidUtils';

let mermaidInitialized = false;
let renderCounter = 0;

function ensureMermaidInitialized() {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: 'base',
    fontFamily:
      'Inter, "Noto Sans Sinhala", "Iskoola Pota", system-ui, -apple-system, sans-serif',
    flowchart: {
      useMaxWidth: false,
      htmlLabels: true,
      curve: 'basis',
      padding: 16,
      nodeSpacing: 44,
      rankSpacing: 52,
    },
    mindmap: {
      useMaxWidth: false,
      padding: 18,
    },
    themeVariables: {
      darkMode: true,
      background: '#14151a',
      primaryColor: '#1e293b',
      primaryTextColor: '#f1f5f9',
      primaryBorderColor: '#22d3ee',
      secondaryColor: '#1e1b4b',
      secondaryTextColor: '#e2e8f0',
      secondaryBorderColor: '#818cf8',
      tertiaryColor: '#172554',
      tertiaryTextColor: '#e2e8f0',
      tertiaryBorderColor: '#38bdf8',
      lineColor: '#64748b',
      textColor: '#f1f5f9',
      mainBkg: '#1e2430',
      nodeBorder: '#22d3ee',
      clusterBkg: '#181a22',
      clusterBorder: '#334155',
      edgeLabelBackground: '#14151a',
      fontSize: '14px',
      // Mindmap branch colors for clear visual hierarchy on dark canvas
      cScale0: '#164e63',
      cScaleLabel0: '#f8fafc',
      cScale1: '#312e81',
      cScaleLabel1: '#f8fafc',
      cScale2: '#1e3a5f',
      cScaleLabel2: '#f8fafc',
      cScale3: '#134e4a',
      cScaleLabel3: '#f8fafc',
      cScale4: '#3b0764',
      cScaleLabel4: '#f8fafc',
      cScale5: '#1e293b',
      cScaleLabel5: '#f8fafc',
    },
  });
  mermaidInitialized = true;
}

function cleanupMermaidTempNodes(renderId) {
  if (typeof document === 'undefined') return;
  for (const candidateId of [renderId, `d${renderId}`]) {
    const el = document.getElementById(candidateId);
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
    }
  }
}

function tagSvgForPrint(svgString) {
  if (!svgString) return '';
  return svgString.replace(/<svg\b([^>]*)>/i, (match, attrs) => {
    if (/class\s*=\s*["']/.test(attrs)) {
      return match.replace(
        /class\s*=\s*(["'])/i,
        'class=$1docmind-mermaid-svg '
      );
    }
    return `<svg class="docmind-mermaid-svg"${attrs}>`;
  });
}

export default function MermaidDiagram({ code, isStreaming = false }) {
  const [svgMarkup, setSvgMarkup] = useState('');
  const [renderError, setRenderError] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [modalZoom, setModalZoom] = useState(1);
  const [showCode, setShowCode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);

  const sanitizedCode = useMemo(() => sanitizeMermaidCode(code), [code]);
  const diagramType = useMemo(
    () => detectMermaidDiagramType(sanitizedCode || code),
    [sanitizedCode, code]
  );

  // Render diagram only once streaming completes so partial Mermaid syntax never flickers or errors
  useEffect(() => {
    if (isStreaming) {
      setSvgMarkup('');
      setRenderError(false);
      setIsRendering(false);
      return;
    }

    if (!sanitizedCode) {
      setSvgMarkup('');
      setRenderError(true);
      return;
    }

    let cancelled = false;
    renderCounter += 1;
    const renderId = `docmind-mmd-${renderCounter}-${Math.random()
      .toString(36)
      .slice(2, 7)}`;

    setIsRendering(true);
    setRenderError(false);

    (async () => {
      try {
        ensureMermaidInitialized();
        const { svg } = await mermaid.render(renderId, sanitizedCode);
        cleanupMermaidTempNodes(renderId);

        if (cancelled) return;
        if (!svg || /Syntax error in text/i.test(svg)) {
          setSvgMarkup('');
          setRenderError(true);
        } else {
          setSvgMarkup(tagSvgForPrint(svg));
          setRenderError(false);
        }
      } catch {
        cleanupMermaidTempNodes(renderId);
        if (!cancelled) {
          setSvgMarkup('');
          setRenderError(true);
        }
      } finally {
        if (!cancelled) {
          setIsRendering(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      cleanupMermaidTempNodes(renderId);
    };
  }, [sanitizedCode, isStreaming]);

  // Close fullscreen modal on Escape
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(sanitizedCode || code || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadSvg = () => {
    if (!svgMarkup) return;
    const blob = new Blob([svgMarkup], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'docmind-diagram.svg';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const clampZoom = (next) => Math.max(0.5, Math.min(2.2, Number(next.toFixed(2))));

  const TypeIcon = diagramType === 'Mind Map' ? Network : GitBranch;

  // 1. Streaming placeholder (zero partial-syntax errors or flicker)
  if (isStreaming) {
    return (
      <div
        data-no-print="true"
        className="my-4 flex items-center justify-between gap-3 rounded-2xl border border-[#22D3EE]/25 bg-[#16171D] px-4 py-4 shadow-lg"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#22D3EE]/12 text-[#22D3EE]">
            <Loader2 className="h-4.5 w-4.5 animate-spin" />
          </div>
          <div>
            <p className="text-sm font-medium text-[#ECECEC] animate-pulse">
              Drawing visual diagram…
            </p>
            <p className="text-xs text-[#9B9B9B]">
              Structuring your {diagramType.toLowerCase()} from the lecture notes
            </p>
          </div>
        </div>
        <span className="rounded-full border border-[#22D3EE]/25 bg-[#22D3EE]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#7DD3FC]">
          {diagramType}
        </span>
      </div>
    );
  }

  // 2. Clean Dark Fallback on invalid syntax (never Mermaid's red bomb SVG)
  if (renderError) {
    return (
      <div className="my-4 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#16171D]">
        <div
          data-no-print="true"
          className="flex items-center justify-between gap-2 border-b border-white/[0.08] bg-[#1C1D24] px-3.5 py-2"
        >
          <div className="flex items-center gap-2 text-xs text-[#D4D4D4]">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
            <span>Diagram preview unavailable — showing Mermaid source</span>
          </div>
          <button
            type="button"
            onClick={handleCopyCode}
            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#262730] px-2 py-1 text-[11px] font-medium text-[#ECECEC] transition-colors hover:bg-[#323440] cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3 text-[#9B9B9B]" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
        <pre className="m-0 overflow-x-auto bg-transparent p-4 text-xs leading-relaxed text-[#D4D4D4]">
          <code>{sanitizedCode || code}</code>
        </pre>
      </div>
    );
  }

  return (
    <div
      data-mermaid-diagram="true"
      className="my-4 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#14151A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]"
    >
      {/* Interactive Diagram Toolbar */}
      <div
        data-no-print="true"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#1B1C23] px-3.5 py-2"
      >
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#22D3EE]/25 bg-[#22D3EE]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#7DD3FC]">
          <TypeIcon className="h-3 w-3" />
          <span>{diagramType}</span>
        </span>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z - 0.15))}
            title="Zoom out"
            aria-label="Zoom out diagram"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#B4B4B4] transition-colors hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setZoom(1)}
            title="Reset zoom to 100%"
            aria-label="Reset diagram zoom"
            className="min-w-[46px] rounded-lg px-1.5 py-1 text-center text-[11px] font-medium text-[#C8C8C8] transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>

          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z + 0.15))}
            title="Zoom in"
            aria-label="Zoom in diagram"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#B4B4B4] transition-colors hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <span className="mx-0.5 h-4 w-px bg-white/[0.1]" aria-hidden="true" />

          <button
            type="button"
            onClick={() => {
              setModalZoom(1);
              setIsFullscreen(true);
            }}
            title="Expand fullscreen"
            aria-label="Expand diagram fullscreen"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#B4B4B4] transition-colors hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowCode((prev) => !prev)}
            title={showCode ? 'Hide Mermaid code' : 'View Mermaid code'}
            aria-label={showCode ? 'Hide Mermaid code' : 'View Mermaid code'}
            className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
              showCode
                ? 'bg-[#22D3EE]/15 text-[#7DD3FC]'
                : 'text-[#B4B4B4] hover:bg-white/10 hover:text-[#ECECEC]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDownloadSvg}
            disabled={!svgMarkup}
            title="Download SVG"
            aria-label="Download diagram SVG"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#B4B4B4] transition-colors hover:bg-white/10 hover:text-[#ECECEC] disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Rendered SVG Canvas */}
      <div className="docmind-mermaid-print-wrap overflow-auto bg-[#14151A] p-4 sm:p-5">
        {isRendering || !svgMarkup ? (
          <div className="flex min-h-[140px] items-center justify-center gap-2 text-xs text-[#9B9B9B]">
            <Loader2 className="h-4 w-4 animate-spin text-[#22D3EE]" />
            <span>Rendering {diagramType.toLowerCase()}…</span>
          </div>
        ) : (
          <div
            className="docmind-mermaid-stage flex min-w-max justify-center transition-transform duration-150 ease-out"
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: 'top center',
            }}
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        )}
      </div>

      {/* Optional Toggleable Mermaid Source Panel */}
      {showCode && (
        <div
          data-no-print="true"
          className="border-t border-white/[0.08] bg-[#111216]"
        >
          <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-1.5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#8E8E8E]">
              Mermaid Source
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#C8C8C8] transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <pre className="m-0 max-h-60 overflow-auto bg-transparent p-3.5 text-xs leading-relaxed text-[#C8C8C8]">
            <code>{sanitizedCode}</code>
          </pre>
        </div>
      )}

      {/* Fullscreen Interactive Modal (Portaled to document.body) */}
      {isFullscreen &&
        svgMarkup &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${diagramType} fullscreen viewer`}
            style={{ zIndex: 9999 }}
            onClick={() => setIsFullscreen(false)}
            className="fixed inset-0 flex flex-col bg-black/80 p-4 backdrop-blur-sm sm:p-6"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="mx-auto flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/[0.14] bg-[#14151A] shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#1B1C23] px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#22D3EE]/30 bg-[#22D3EE]/10 px-2.5 py-0.5 text-xs font-semibold text-[#7DD3FC]">
                    <TypeIcon className="h-3.5 w-3.5" />
                    <span>{diagramType}</span>
                  </span>
                  <span className="hidden text-xs text-[#8E8E8E] sm:inline">
                    Scroll to pan · Press Esc to close
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setModalZoom((z) => clampZoom(z - 0.15))}
                    title="Zoom out"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#C8C8C8] hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalZoom(1)}
                    title="Reset zoom"
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#ECECEC] hover:bg-white/10 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3 text-[#9B9B9B]" />
                    <span>{Math.round(modalZoom * 100)}%</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalZoom((z) => clampZoom(z + 0.15))}
                    title="Zoom in"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#C8C8C8] hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                  <span className="mx-1 h-4 w-px bg-white/[0.1]" />
                  <button
                    type="button"
                    onClick={handleDownloadSvg}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#252732] px-2.5 py-1.5 text-xs font-medium text-[#ECECEC] hover:bg-[#313342] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#22D3EE]" />
                    <span className="hidden sm:inline">Download SVG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsFullscreen(false)}
                    aria-label="Close fullscreen viewer"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9B9B9B] hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto bg-[#121318] p-6 sm:p-8">
                <div
                  className="flex min-h-full min-w-max items-center justify-center transition-transform duration-150 ease-out"
                  style={{
                    transform: `scale(${modalZoom})`,
                    transformOrigin: 'top center',
                  }}
                  dangerouslySetInnerHTML={{ __html: svgMarkup }}
                />
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
