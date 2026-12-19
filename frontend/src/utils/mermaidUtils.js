/**
 * Pure utilities for Mermaid diagram detection and pre-render syntax sanitization.
 */

export function detectMermaidDiagramType(rawCode) {
  const lines = String(rawCode || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('%%'));

  const firstLine = lines[0] || '';
  if (/^mindmap\b/i.test(firstLine)) return 'Mind Map';
  if (/^(flowchart|graph)\b/i.test(firstLine)) return 'Flowchart';
  if (/^sequenceDiagram\b/i.test(firstLine)) return 'Sequence Diagram';
  if (/^erDiagram\b/i.test(firstLine)) return 'ER Diagram';
  if (/^classDiagram\b/i.test(firstLine)) return 'Class Diagram';
  if (/^stateDiagram(?:-v2)?\b/i.test(firstLine)) return 'State Diagram';
  if (/^gantt\b/i.test(firstLine)) return 'Timeline';
  if (/^pie\b/i.test(firstLine)) return 'Chart';
  return 'Diagram';
}

function stripInlineHtmlAndMarkdown(text) {
  return String(text || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:b|strong|i|em|code|span|small|u)[^>]*>/gi, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1');
}

function sanitizeMindmapLines(lines) {
  let seenHeader = false;
  let seenRoot = false;

  return lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%')) return line;

    if (!seenHeader && /^mindmap\b/i.test(trimmed)) {
      seenHeader = true;
      return 'mindmap';
    }

    const indentMatch = line.match(/^(\s*)/);
    const rawIndent = indentMatch ? indentMatch[1].replace(/\t/g, '  ') : '';

    if (!seenRoot) {
      seenRoot = true;
      // Preserve valid root((...)) or root(...) shape while cleaning inner text
      const rootShapeMatch = trimmed.match(
        /^([A-Za-z0-9_-]*)\s*(\(\(|\(\[|\(\s*|\[|\{\{)\s*(.*?)\s*(\)\)|\]\)|\)|\]|\}\})$/
      );
      if (rootShapeMatch) {
        const [, prefix, openShape, inner, closeShape] = rootShapeMatch;
        const cleanInner = stripInlineHtmlAndMarkdown(inner)
          .replace(/[()[\]{}"`;<>]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        return `${rawIndent || '  '}${prefix || 'root'}${openShape}${cleanInner || 'Topic'}${closeShape}`;
      }
      const cleanRoot = stripInlineHtmlAndMarkdown(trimmed)
        .replace(/[()[\]{}"`;<>]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return `${rawIndent || '  '}${cleanRoot}`;
    }

    // For child branches: strip Mermaid shape delimiters and markdown that break mindmap parsing
    const cleanedBranch = stripInlineHtmlAndMarkdown(trimmed)
      .replace(/^[-•*]\s+/, '')
      .replace(/[()[\]{}"`;<>]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return `${rawIndent}${cleanedBranch}`;
  });
}

function sanitizeFlowchartLines(lines) {
  return lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%')) return line;

    // Clean inside already-quoted node labels: ["..."]
    let next = line.replace(/"([^"]*)"/g, (_match, inner) => {
      const cleaned = stripInlineHtmlAndMarkdown(inner)
        .replace(/;/g, ',')
        .replace(/\s+/g, ' ')
        .trim();
      return `"${cleaned}"`;
    });

    // Safely quote unquoted rectangular node labels containing parentheses or colons: ID[Label (info)]
    next = next.replace(
      /\b([A-Za-z][A-Za-z0-9_-]*)\[([^"\[\]\n]+)\]/g,
      (_match, nodeId, label) => {
        const cleaned = stripInlineHtmlAndMarkdown(label)
          .replace(/"/g, "'")
          .replace(/;/g, ',')
          .replace(/\s+/g, ' ')
          .trim();
        return `${nodeId}["${cleaned}"]`;
      }
    );

    return next;
  });
}

/**
 * Lightweight pre-render sanitizer for common LLM Mermaid quirks without corrupting valid syntax.
 */
export function sanitizeMermaidCode(rawCode) {
  let code = String(rawCode || '')
    .replace(/[\uFEFF\u200B-\u200D]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim();

  // Strip accidental nested markdown code fences
  code = code
    .replace(/^```(?:mermaid)?\s*\n?/i, '')
    .replace(/\n?```\s*$/, '')
    .trim();

  if (!code) return '';

  const lines = code.split('\n');
  const firstMeaningful =
    lines.find((line) => {
      const t = line.trim();
      return t && !t.startsWith('%%');
    }) || '';

  if (/^mindmap\b/i.test(firstMeaningful.trim())) {
    return sanitizeMindmapLines(lines).join('\n').trim();
  }

  if (/^(flowchart|graph)\b/i.test(firstMeaningful.trim())) {
    return sanitizeFlowchartLines(lines).join('\n').trim();
  }

  return lines.map((line) => stripInlineHtmlAndMarkdown(line)).join('\n').trim();
}
