/**
 * DocMind Export Utilities:
 * - Download clean Markdown (.md)
 * - Print-ready white academic PDF via hidden iframe (preserves full English + Sinhala Unicode glyph shaping)
 */

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeFilename(rawTitle, fallback = 'docmind-notes') {
  const cleaned = String(rawTitle || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72);
  return cleaned || fallback;
}

export function downloadMarkdown(markdownContent, { chatTitle, projectName } = {}) {
  const baseName = sanitizeFilename(chatTitle || projectName, 'docmind-study-guide');
  const blob = new Blob([markdownContent || ''], {
    type: 'text/markdown;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${baseName}.md`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Clean cloned live DOM HTML from the dark UI so print output is crisp academic black-on-white.
 */
function preparePrintBodyHtml(sourceElement) {
  if (!sourceElement) return '';
  const clone = sourceElement.cloneNode(true);

  // Strip interactive-only controls marked data-no-print="true"
  clone.querySelectorAll('[data-no-print="true"]').forEach((el) => el.remove());

  // Reset any interactive zoom scale on Mermaid diagrams so they print at clean 100% scale
  clone.querySelectorAll('.docmind-mermaid-stage').forEach((stage) => {
    stage.style.transform = 'none';
    stage.style.minWidth = '0';
  });

  // Normalize clickable citation buttons into tidy inline print badges
  clone.querySelectorAll('button').forEach((btn) => {
    const span = document.createElement('span');
    span.className = 'print-cite-part';
    span.textContent = btn.textContent || '';
    btn.replaceWith(span);
  });

  return clone.innerHTML;
}

/**
 * Export an assistant response as a clean white-paper academic PDF via browser Print / Save as PDF.
 * Uses a hidden iframe so full Sinhala + English Unicode font shaping works natively.
 */
export function exportMessageAsPdf({
  contentElement,
  chatTitle = 'Study Guide',
  projectName = '',
  sources = [],
} = {}) {
  const bodyHtml = preparePrintBodyHtml(contentElement);
  const dateStr = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date());

  const titleLabel = escapeHtml(chatTitle || 'Study Guide');
  const projectLabel = escapeHtml(projectName || '');

  const uniqueSources = Array.isArray(sources) ? sources : [];
  const sourcesHtml =
    uniqueSources.length > 0
      ? `
      <section class="print-sources">
        <h3>Referenced Lecture Notes</h3>
        <ul>
          ${uniqueSources
            .map(
              (s) =>
                `<li><strong>${escapeHtml(s.source)} — Page ${escapeHtml(s.page)}</strong>${
                  s.snippet ? `: “${escapeHtml(String(s.snippet).slice(0, 220))}”` : ''
                }</li>`
            )
            .join('')}
        </ul>
      </section>
    `
      : '';

  const htmlDoc = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${titleLabel} — DocMind</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Noto+Sans+Sinhala:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    @page {
      size: A4;
      margin: 16mm 16mm;
    }
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #111827;
      font-family: "Inter", "Noto Sans Sinhala", "Iskoola Pota", "Nirmala UI", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 10.5pt;
      line-height: 1.65;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .doc-header {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 18px;
    }
    .brand {
      font-size: 16pt;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #0f172a;
    }
    .brand-accent {
      color: #0891b2;
    }
    .brand-sub {
      font-size: 7.5pt;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #64748b;
      margin-top: 2px;
    }
    .meta {
      text-align: right;
      font-size: 8.5pt;
      color: #475569;
    }
    .meta-title {
      font-weight: 600;
      color: #0f172a;
      font-size: 10pt;
      margin-bottom: 2px;
    }
    .content h1, .content h2, .content h3, .content h4 {
      color: #0f172a;
      font-weight: 700;
      margin: 14px 0 6px 0;
      break-after: avoid;
    }
    .content h1 { font-size: 14pt; }
    .content h2 { font-size: 12.5pt; }
    .content h3 { font-size: 11pt; }
    .content p {
      margin: 6px 0;
      color: #1f2937;
    }
    .content ul, .content ol {
      margin: 6px 0;
      padding-left: 20px;
    }
    .content li {
      margin: 3px 0;
    }
    .content strong {
      color: #0f172a;
      font-weight: 600;
    }
    .content blockquote {
      border-left: 3px solid #0891b2;
      margin: 10px 0;
      padding: 4px 12px;
      color: #334155;
      background: #f8fafc;
    }
    .content code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 9pt;
      background: #f1f5f9;
      color: #0f172a;
      padding: 1px 4px;
      border-radius: 4px;
    }
    .content pre {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 12px;
      white-space: pre-wrap;
      word-break: break-word;
      overflow-wrap: anywhere;
      margin: 10px 0;
      break-inside: avoid;
    }
    .content pre code {
      background: transparent;
      padding: 0;
    }
    .content table {
      width: 100%;
      border-collapse: collapse;
      margin: 10px 0;
      font-size: 9.5pt;
      break-inside: avoid;
    }
    .content th, .content td {
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
      text-align: left;
      vertical-align: top;
    }
    .content th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 600;
    }
    .content hr {
      border: none;
      border-top: 1px solid #e2e8f0;
      margin: 12px 0;
    }
    .content svg:not(.docmind-mermaid-svg) {
      display: none !important;
    }
    .docmind-mermaid-print-wrap {
      background: #f8fafc !important;
      border: 1px solid #cbd5e1 !important;
      border-radius: 10px !important;
      padding: 14px !important;
      margin: 12px 0 !important;
      overflow: visible !important;
      break-inside: avoid;
    }
    .docmind-mermaid-stage {
      display: flex !important;
      justify-content: center !important;
      transform: none !important;
    }
    .content svg.docmind-mermaid-svg {
      display: block !important;
      max-width: 100% !important;
      height: auto !important;
      margin: 0 auto !important;
      background: transparent !important;
    }
    /* Ensure dark-themed Mermaid SVGs remain crisp and readable on white PDF paper */
    .content svg.docmind-mermaid-svg text,
    .content svg.docmind-mermaid-svg tspan,
    .content svg.docmind-mermaid-svg .nodeLabel,
    .content svg.docmind-mermaid-svg .edgeLabel,
    .content svg.docmind-mermaid-svg foreignObject,
    .content svg.docmind-mermaid-svg foreignObject * {
      color: #0f172a !important;
      fill: #0f172a !important;
    }
    .content svg.docmind-mermaid-svg .node rect,
    .content svg.docmind-mermaid-svg .node polygon,
    .content svg.docmind-mermaid-svg .node circle,
    .content svg.docmind-mermaid-svg .node path,
    .content svg.docmind-mermaid-svg .mindmap-node rect,
    .content svg.docmind-mermaid-svg .mindmap-node circle,
    .content svg.docmind-mermaid-svg .mindmap-node path {
      fill: #e0f2fe !important;
      stroke: #0284c7 !important;
      stroke-width: 1.5px !important;
    }
    .content svg.docmind-mermaid-svg .edgePath path,
    .content svg.docmind-mermaid-svg .flowchart-link,
    .content svg.docmind-mermaid-svg line.edge {
      stroke: #334155 !important;
    }
    .content svg.docmind-mermaid-svg .marker,
    .content svg.docmind-mermaid-svg marker path {
      fill: #334155 !important;
      stroke: #334155 !important;
    }
    .content svg.docmind-mermaid-svg .edgeLabel rect,
    .content svg.docmind-mermaid-svg .labelBkg {
      fill: #f8fafc !important;
      background-color: #f8fafc !important;
    }
    .print-cite-part {
      font-size: 8.5pt;
      color: #0e7490;
      font-weight: 500;
    }
    .print-sources {
      margin-top: 22px;
      padding-top: 12px;
      border-top: 1px solid #cbd5e1;
      font-size: 8.5pt;
      color: #475569;
    }
    .print-sources h3 {
      font-size: 9.5pt;
      color: #0f172a;
      margin: 0 0 6px 0;
    }
    .print-sources ul {
      margin: 0;
      padding-left: 16px;
    }
    .print-sources li {
      margin: 4px 0;
    }
  </style>
</head>
<body>
  <header class="doc-header">
    <div>
      <div class="brand">Doc<span class="brand-accent">Mind</span></div>
      <div class="brand-sub">LMS AI Study Guide</div>
    </div>
    <div class="meta">
      <div class="meta-title">${titleLabel}</div>
      <div>${projectLabel ? `${projectLabel} · ` : ''}${escapeHtml(dateStr)}</div>
    </div>
  </header>
  <main class="content">${bodyHtml}</main>
  ${sourcesHtml}
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';

  document.body.appendChild(iframe);

  const cleanup = () => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }

    const triggerPrint = () => {
      win.onafterprint = cleanup;
      win.focus();
      win.print();
      // Fallback cleanup in case browser doesn't fire onafterprint
      setTimeout(cleanup, 60000);
    };

    if (win.document.fonts && win.document.fonts.ready) {
      win.document.fonts.ready.then(triggerPrint).catch(triggerPrint);
    } else {
      setTimeout(triggerPrint, 250);
    }
  };

  iframe.srcdoc = htmlDoc;
}
