/**
 * Custom Rehype (HAST) plugin for NOVA's Typewriter Chromatic Ink Trail & Live Cursor.
 *
 * - Walks rendered text nodes inside Markdown AST without touching KaTeX math internals.
 * - Stamps each visible character index with its first-seen timestamp (idempotent).
 * - Wraps recently typed characters (< trailDurationMs old) in 8 smooth accent-to-normal
 *   fade buckets (.nova-trail-8 down to .nova-trail-1), leaving older text as plain nodes.
 * - Appends an inline glowing typing cursor (.nova-typewriter-cursor) right after the
 *   last rendered character while typing is active.
 */

export interface TypewriterTrailOptions {
  enabled: boolean;
  showCursor: boolean;
  now: number;
  trailDurationMs: number;
  revealTimes: number[];
}

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const SKIP_SUBTREE_TAGS = new Set(['math', 'svg', 'style', 'script']);

// Only attach inline cursor inside elements that legally accept phrasing/inline children
const INLINE_CURSOR_HOSTS = new Set([
  'p',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'td',
  'th',
  'blockquote',
  'code',
  'span',
  'strong',
  'em',
  'del',
  'a',
]);

function hasClass(node: HastNode, target: string): boolean {
  const cls = node.properties?.className;
  if (Array.isArray(cls)) {
    return cls.some((c) => typeof c === 'string' && c.includes(target));
  }
  if (typeof cls === 'string') {
    return cls.includes(target);
  }
  return false;
}

function createCursorNode(): HastNode {
  return {
    type: 'element',
    tagName: 'span',
    properties: {
      className: ['nova-typewriter-cursor'],
      ariaHidden: 'true',
      'data-testid': 'nova-typewriter-cursor',
    },
    children: [],
  };
}

export function rehypeTypewriterTrail(options: TypewriterTrailOptions) {
  return (tree: HastNode) => {
    if (!options || !options.enabled) return;

    const { showCursor, now, trailDurationMs, revealTimes } = options;
    let charIndex = 0;

    const cursorTarget: { parent: HastNode | null; index: number } = {
      parent: null,
      index: -1,
    };

    const walk = (node: HastNode) => {
      if (!node.children || node.children.length === 0) return;

      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i];

        if (child.type === 'element') {
          const tag = (child.tagName || '').toLowerCase();
          if (SKIP_SUBTREE_TAGS.has(tag) || hasClass(child, 'katex')) {
            // Preserve KaTeX / SVG internals untouched, but allow cursor after a trailing math span
            if (
              hasClass(child, 'katex') &&
              node.tagName &&
              INLINE_CURSOR_HOSTS.has(node.tagName.toLowerCase())
            ) {
              cursorTarget.parent = node;
              cursorTarget.index = i + 1;
            }
            continue;
          }
          walk(child);
          continue;
        }

        if (child.type === 'text' && typeof child.value === 'string' && child.value.length > 0) {
          const text = child.value;
          const parentTag = (node.tagName || '').toLowerCase();
          const canHostCursor = INLINE_CURSOR_HOSTS.has(parentTag);

          // Ignore pure structural whitespace outside phrasing containers
          if (!canHostCursor && /^\s+$/.test(text)) {
            continue;
          }

          const segments: Array<{ bucket: number; text: string }> = [];
          let currentBucket = -1;
          let segmentStart = 0;

          for (let k = 0; k < text.length; k++) {
            const idx = charIndex++;
            let bornAt = revealTimes[idx];
            if (bornAt === undefined) {
              bornAt = now;
              revealTimes[idx] = bornAt;
            }

            const age = Math.max(0, now - bornAt);
            let bucket = 0;
            if (age < trailDurationMs) {
              const ratio = 1 - age / trailDurationMs;
              // Smooth power curve: vivid right behind cursor, gentle decay back to normal ink
              bucket = Math.min(8, Math.max(1, Math.ceil(Math.pow(ratio, 0.85) * 8)));
            }

            if (bucket !== currentBucket) {
              if (currentBucket !== -1 && k > segmentStart) {
                segments.push({ bucket: currentBucket, text: text.slice(segmentStart, k) });
              }
              currentBucket = bucket;
              segmentStart = k;
            }
          }

          if (currentBucket !== -1 && segmentStart < text.length) {
            segments.push({ bucket: currentBucket, text: text.slice(segmentStart) });
          }

          const hasColoredSegment = segments.some((s) => s.bucket > 0);
          let replacementCount = 1;

          if (hasColoredSegment) {
            const replacementNodes: HastNode[] = segments.map((seg) => {
              if (seg.bucket === 0) {
                return { type: 'text', value: seg.text };
              }
              return {
                type: 'element',
                tagName: 'span',
                properties: {
                  className: ['nova-trail-ink', `nova-trail-${seg.bucket}`],
                },
                children: [{ type: 'text', value: seg.text }],
              };
            });

            node.children.splice(i, 1, ...replacementNodes);
            replacementCount = replacementNodes.length;
            i += replacementCount - 1;
          }

          if (canHostCursor && (/\S/.test(text) || parentTag === 'code')) {
            cursorTarget.parent = node;
            cursorTarget.index = i + 1;
          }
        }
      }
    };

    walk(tree);

    if (showCursor && cursorTarget.parent?.children && cursorTarget.index >= 0) {
      cursorTarget.parent.children.splice(cursorTarget.index, 0, createCursorNode());
    }
  };
}
