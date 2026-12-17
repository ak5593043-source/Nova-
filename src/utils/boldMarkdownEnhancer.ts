/**
 * Safely enhances assistant Markdown so main headlines and key conversation points
 * render visibly bold even when an AI model forgets to wrap bullet lead-ins or
 * important callout labels in `**...**`.
 *
 * Strictly skips fenced code blocks, inline code, LaTeX math, URLs, and already-bold spans.
 */

const CALLOUT_PREFIX_RE =
  /^(\s*)(Important|Key Point|Key Takeaway|Takeaway|Note|Pro Tip|Tip|Warning|Caution|Example|Summary|Conclusion|Formula|Definition|Remember|Highlight|Result|Action Step|Step\s+\d+|महत्वपूर्ण|खास बात|मुख्य बात|मुख्य बिंदु|ध्यान दें|उदाहरण|निष्कर्ष|सारांश|परिभाषा|सूत्र|सावधानी)(\s*:)(?!\*)/i;

// Matches bullet or numbered list items with an unbolded concise lead-in before ":" or " — " / " – "
const LIST_COLON_LEADIN_RE =
  /^(\s*(?:[-*+]|\d+\.)\s+)(?!\*\*|__|`|\[|https?:\/\/)([^\n:*_`[\]]{2,56}?)(:)(\s+\S)/;

const LIST_DASH_LEADIN_RE =
  /^(\s*(?:[-*+]|\d+\.)\s+)(?!\*\*|__|`|\[|https?:\/\/)([^\n:*_`[\]—–]{2,48}?)(\s+[—–]\s+)(\S)/;

function looksLikeTimeOrUrlLeadIn(leadIn: string): boolean {
  const trimmed = leadIn.trim();
  if (!trimmed) return true;
  if (/^(https?|ftp|mailto|tel)$/i.test(trimmed)) return true;
  if (/^\d{1,2}$/.test(trimmed)) return true; // e.g., "10:30 AM"
  if (/^\d{1,2}\s*(?:am|pm)$/i.test(trimmed)) return true;
  return false;
}

export function enhanceConversationBoldMarkdown(markdown: string): string {
  if (!markdown || typeof markdown !== 'string') return markdown || '';

  const lines = markdown.split('\n');
  const out: string[] = [];
  let inFence = false;
  let inDisplayMath = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Track fenced code blocks (``` or ~~~)
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }

    // Track multi-line display math blocks ($$ ... $$)
    if (trimmed === '$$') {
      inDisplayMath = !inDisplayMath;
      out.push(line);
      continue;
    }
    if (inDisplayMath) {
      out.push(line);
      continue;
    }

    // Skip markdown table rows, blockquotes with math, or horizontal rules
    if (/^\s*\|/.test(line) || /^\s*[-*_]{3,}\s*$/.test(line)) {
      out.push(line);
      continue;
    }

    // Clean malformed nested bold inside headings like `## **Heading**` -> `## Heading`
    // (Headings themselves render with font-extrabold, and stripping stray unbalanced ** avoids visible asterisks)
    const headingMatch = /^(\s*#{1,3}\s+)(.+)$/.exec(line);
    if (headingMatch) {
      const prefix = headingMatch[1];
      let title = headingMatch[2].trim();
      if (/^\*\*[^*]+\*\*$/.test(title)) {
        title = title.slice(2, -2).trim();
      }
      out.push(`${prefix}${title}`);
      continue;
    }

    // 1. Bold bullet / numbered list lead-ins with colon: "- Smart Memory: Remembers..."
    const colonMatch = LIST_COLON_LEADIN_RE.exec(line);
    if (colonMatch) {
      const [, listPrefix, leadIn, colon, rest] = colonMatch;
      if (!looksLikeTimeOrUrlLeadIn(leadIn) && !leadIn.includes('$')) {
        const after = line.slice(colonMatch[0].length);
        out.push(`${listPrefix}**${leadIn.trim()}${colon}**${rest}${after}`);
        continue;
      }
    }

    // 2. Bold bullet / numbered list lead-ins with em/en dash: "- Smart Memory — Remembers..."
    const dashMatch = LIST_DASH_LEADIN_RE.exec(line);
    if (dashMatch) {
      const [, listPrefix, leadIn, sep, firstRestChar] = dashMatch;
      if (!looksLikeTimeOrUrlLeadIn(leadIn) && !leadIn.includes('$') && leadIn.trim().split(/\s+/).length <= 7) {
        const after = line.slice(dashMatch[0].length);
        out.push(`${listPrefix}**${leadIn.trim()}**${sep}${firstRestChar}${after}`);
        continue;
      }
    }

    // 3. Bold standalone callout labels at paragraph start: "Important: ..." / "Note: ..."
    const calloutMatch = CALLOUT_PREFIX_RE.exec(line);
    if (calloutMatch) {
      const [, indent, label, colon] = calloutMatch;
      const after = line.slice(calloutMatch[0].length);
      out.push(`${indent}**${label}${colon}**${after}`);
      continue;
    }

    out.push(line);
  }

  return out.join('\n');
}
