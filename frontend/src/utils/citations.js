/**
 * DocMind inline citation parser & normalizer.
 *
 * Supports:
 * - Single page: [filename.pdf, Page 12], [filename.pdf, p. 12], [filename.pdf | Page 12]
 * - Multi-page: [L4_XPath and XQuery.pdf, Page 36, 40], [file.pdf, Pages 36, 39, 41], [file.pdf, Page 5 & 8]
 * - Page ranges: [Semantic Web Technologies.pdf, Pages 12-14] or 12–14 (opens starting page 12)
 * - Backtick-wrapped inline citations: `[L4_XPath and XQuery.pdf, Page 36, 40]`
 *
 * Preserves all fenced code blocks and genuine inline code snippets untouched.
 */

export const CITE_SCHEME = '#docmind-cite:';

// Matches a citation inside brackets: [filename.pdf, Page 36, 40] / [file.pdf, Pages 12-14] / [file.pdf, Page 5 & 8]
export const CITATION_REGEX =
  /\[([^[\]\n`]+?\.pdf)\s*[,|]\s*(?:Pages?|pp?\.?)\s*(\d+(?:\s*[-–—]\s*\d+)?(?:\s*(?:,|&|\band\b)\s*(?:Pages?|pp?\.?)?\s*\d+(?:\s*[-–—]\s*\d+)?)*)\]/gi;

/**
 * Parse a page specification string like "36, 40", "12-14", "5 & 8", or "12-14, 20"
 * into normalized clickable page items: [{ label: "p. 36", page: 36, spec: "36" }, ...]
 */
export function parsePageSpecs(rawPages) {
  if (!rawPages) return [];
  const parts = String(rawPages)
    .split(/\s*(?:,|&|\band\b)\s*/i)
    .map((p) => p.replace(/^(?:Pages?|pp?\.?)\s*/i, '').trim())
    .filter(Boolean);

  const items = [];
  const seen = new Set();

  for (const part of parts) {
    const rangeMatch = part.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      if (Number.isFinite(start) && start > 0) {
        const spec = Number.isFinite(end) && end >= start ? `${start}-${end}` : `${start}`;
        const label =
          Number.isFinite(end) && end >= start ? `p. ${start}–${end}` : `p. ${start}`;
        if (!seen.has(spec)) {
          seen.add(spec);
          items.push({ label, page: start, spec });
        }
      }
      continue;
    }

    const singleMatch = part.match(/^(\d+)$/);
    if (singleMatch) {
      const num = parseInt(singleMatch[1], 10);
      if (Number.isFinite(num) && num > 0) {
        const spec = `${num}`;
        if (!seen.has(spec)) {
          seen.add(spec);
          items.push({ label: `p. ${num}`, page: num, spec });
        }
      }
    }
  }

  return items.length > 0 ? items : [{ label: 'p. 1', page: 1, spec: '1' }];
}

/**
 * Check if an entire trimmed string is a single bracketed citation.
 * Returns { filename, pages: [{ label, page, spec }] } or null.
 */
export function parseSingleCitation(text) {
  const trimmed = (text || '').trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null;

  const exactRegex = new RegExp(`^${CITATION_REGEX.source}$`, 'i');
  const match = trimmed.match(exactRegex);
  if (!match) return null;

  const filename = match[1].trim();
  const pages = parsePageSpecs(match[2]);
  return { filename, pages };
}

function buildCitationMarkdownLink(filename, pages) {
  const encodedFile = encodeURIComponent(filename)
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29');
  const specStr = pages.map((p) => p.spec).join(',');
  return `[${filename}](${CITE_SCHEME}${encodedFile}:${specStr})`;
}

/**
 * Decode an internal #docmind-cite:<encodedFilename>:<specList> href back into
 * { filename, pages: [{ label, page, spec }] }.
 */
export function parseCiteHref(href) {
  if (!href || !href.startsWith(CITE_SCHEME)) return null;
  const body = href.slice(CITE_SCHEME.length);
  const lastColon = body.lastIndexOf(':');
  if (lastColon <= 0) return null;

  const encodedFile = body.slice(0, lastColon);
  const specPart = body.slice(lastColon + 1);

  try {
    const filename = decodeURIComponent(encodedFile);
    if (!filename) return null;
    const pages = parsePageSpecs(specPart);
    return { filename, pages };
  } catch {
    return null;
  }
}

/**
 * Transform plain-text AND backtick-wrapped inline citations into clickable
 * internal citation links while leaving fenced code blocks and real inline code intact.
 */
export function transformInlineCitations(markdown) {
  if (!markdown) return '';

  // Step 1: Protect fenced code blocks completely (```...```)
  const fencedSegments = markdown.split(/(```[\s\S]*?```)/g);

  return fencedSegments
    .map((fencedSeg, fencedIdx) => {
      if (fencedIdx % 2 === 1) return fencedSeg; // Fenced code block: NEVER touch

      // Step 2: Inspect inline code spans (`...`) separately from plain prose
      const inlineSegments = fencedSeg.split(/(`[^`\n]+`)/g);
      return inlineSegments
        .map((seg, segIdx) => {
          if (segIdx % 2 === 1) {
            // Inline code span: ONLY convert if the entire inner text is a citation
            const inner = seg.slice(1, -1).trim();
            const single = parseSingleCitation(inner);
            if (single) {
              return buildCitationMarkdownLink(single.filename, single.pages);
            }
            return seg; // Genuine inline code (e.g., `for $i in doc(...)`): keep untouched
          }

          // Plain prose: convert every bracketed citation
          return seg.replace(CITATION_REGEX, (_match, rawFile, rawPages) => {
            const filename = rawFile.trim();
            const pages = parsePageSpecs(rawPages);
            return buildCitationMarkdownLink(filename, pages);
          });
        })
        .join('');
    })
    .join('');
}
