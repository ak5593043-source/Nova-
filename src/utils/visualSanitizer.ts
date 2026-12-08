/**
 * Strict XSS-hardened sanitizers & validators for AI-generated rich visuals:
 * - Educational SVG diagrams (allowlist tag/attribute stripping, zero scripts/handlers/external links)
 * - Chart.js JSON specs (pure JSON validation, bounded series/points, safe chart types only)
 * - Mermaid.js diagram source cleanup
 */

const FORBIDDEN_SVG_TAGS_RE =
  /<\s*(script|foreignObject|iframe|object|embed|applet|link|meta|base|audio|video|form|input|button|textarea|select|html|head|body|set|animate|handler)\b[\s\S]*?(?:<\s*\/\s*\1\s*>|\/\s*>)/gi;

const FORBIDDEN_SVG_SELF_CLOSING_RE =
  /<\s*(?:script|foreignObject|iframe|object|embed|applet|link|meta|base|audio|video|form|input|button|textarea|select|set|animate|handler)\b[^>]*>/gi;

// Remove <style> blocks containing @import, external url(...), or legacy expression(...)
const UNSAFE_STYLE_BLOCK_RE =
  /<style\b[^>]*>([\s\S]*?)<\/style>/gi;

// Remove inline event handlers (onload=..., onclick=..., onerror=..., etc.)
const EVENT_HANDLER_ATTR_RE =
  /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

// Remove javascript:, vbscript:, data: or external http(s): in href / xlink:href / src
const UNSAFE_LINK_ATTR_RE =
  /\s+(?:xlink:)?(?:href|src)\s*=\s*(?:"\s*(?!#[a-zA-Z0-9_-]+\s*")[^"]*"|'\s*(?!#[a-zA-Z0-9_-]+\s*')[^']*'|[^\s>]+)/gi;

// Strip dangerous CSS inside inline style attributes
const UNSAFE_INLINE_STYLE_RE =
  /\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

// Strip external <image> tags (educational vector diagrams should use pure vector shapes)
const SVG_IMAGE_TAG_RE = /<\s*image\b[^>]*?(?:\/>|>[\s\S]*?<\s*\/\s*image\s*>)/gi;

/**
 * Sanitizes an SVG string so it can be safely displayed as an educational diagram.
 * Returns null if the input does not contain a complete <svg>...</svg> root element.
 */
export function sanitizeEducationalSvg(rawInput: string): string | null {
  const raw = String(rawInput || '').trim();
  const svgStart = raw.search(/<svg\b/i);
  const svgEnd = raw.toLowerCase().lastIndexOf('</svg>');
  if (svgStart === -1 || svgEnd === -1 || svgEnd <= svgStart) {
    return null;
  }

  let svg = raw.slice(svgStart, svgEnd + 6);

  // 1. Strip dangerous tags & comments/CDATA scripts
  svg = svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(FORBIDDEN_SVG_TAGS_RE, '')
    .replace(FORBIDDEN_SVG_SELF_CLOSING_RE, '')
    .replace(SVG_IMAGE_TAG_RE, '')
    .replace(UNSAFE_STYLE_BLOCK_RE, (full, cssContent: string) => {
      if (/@import|expression\s*\(|javascript:|behavior\s*:|url\s*\(\s*['"]?\s*(?!#)/i.test(cssContent)) {
        return '';
      }
      return full;
    });

  // 2. Strip all event handlers and non-local href/src attributes
  svg = svg
    .replace(EVENT_HANDLER_ATTR_RE, '')
    .replace(UNSAFE_LINK_ATTR_RE, '')
    .replace(UNSAFE_INLINE_STYLE_RE, (full, dq?: string, sq?: string) => {
      const css = dq ?? sq ?? '';
      if (/url\s*\(\s*['"]?\s*(?!#)|expression\s*\(|javascript:|@import|behavior\s*:/i.test(css)) {
        return '';
      }
      return full;
    });

  // 3. Ensure xmlns and responsive viewBox exist on the root <svg> tag
  svg = svg.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => {
    let cleanAttrs = attrs;
    if (!/\bxmlns\s*=/i.test(cleanAttrs)) {
      cleanAttrs += ' xmlns="http://www.w3.org/2000/svg"';
    }
    if (!/\bviewBox\s*=/i.test(cleanAttrs)) {
      const wMatch = /\bwidth\s*=\s*["']?(\d+(?:\.\d+)?)/i.exec(cleanAttrs);
      const hMatch = /\bheight\s*=\s*["']?(\d+(?:\.\d+)?)/i.exec(cleanAttrs);
      const w = wMatch ? Number(wMatch[1]) : 640;
      const h = hMatch ? Number(hMatch[1]) : 360;
      cleanAttrs += ` viewBox="0 0 ${Math.max(120, Math.min(2000, w))} ${Math.max(100, Math.min(2000, h))}"`;
    }
    // Prevent fixed oversized dimensions from breaking mobile layouts
    cleanAttrs = cleanAttrs
      .replace(/\s+width\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\s+height\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `<svg${cleanAttrs}>`;
  });

  // Final defense check: never return anything still containing script or javascript:
  if (/<script\b|javascript:/i.test(svg)) {
    return null;
  }

  return svg;
}

export type SafeChartType = 'line' | 'bar' | 'pie' | 'doughnut' | 'radar' | 'polarArea' | 'scatter';

const ALLOWED_CHART_TYPES = new Set<SafeChartType>([
  'line',
  'bar',
  'pie',
  'doughnut',
  'radar',
  'polarArea',
  'scatter',
]);

export interface SafeChartDataset {
  label: string;
  data: Array<number | { x: number; y: number }>;
  backgroundColor?: string | string[];
  borderColor?: string;
  borderWidth?: number;
  fill?: boolean;
  tension?: number;
}

export interface SafeChartSpec {
  type: SafeChartType;
  title?: string;
  xLabel?: string;
  yLabel?: string;
  labels: string[];
  datasets: SafeChartDataset[];
}

function isSafeCssColor(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const s = val.trim();
  return /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/]+\)|[a-zA-Z]{3,20})$/.test(s);
}

/**
 * Strictly parses and validates a JSON Chart.js specification emitted inside ```chart blocks.
 * Pure JSON only — rejects malformed payloads, invalid types, or oversized arrays.
 */
export function parseChartJsSpec(rawJson: string): SafeChartSpec | null {
  const trimmed = String(rawJson || '').trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;

  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;

  const rawType = String(parsed.type || 'bar').trim() as SafeChartType;
  if (!ALLOWED_CHART_TYPES.has(rawType)) return null;

  const rawData = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
  const rawLabels = Array.isArray(rawData.labels) ? rawData.labels : [];
  const rawDatasets = Array.isArray(rawData.datasets) ? rawData.datasets : [];
  if (rawDatasets.length === 0 || rawDatasets.length > 8) return null;

  const labels = rawLabels.slice(0, 60).map((l: unknown) => String(l ?? '').slice(0, 60));
  const datasets: SafeChartDataset[] = [];

  for (const ds of rawDatasets.slice(0, 8)) {
    if (!ds || typeof ds !== 'object' || !Array.isArray(ds.data)) continue;
    const points: Array<number | { x: number; y: number }> = [];
    for (const pt of ds.data.slice(0, 60)) {
      if (typeof pt === 'number' && Number.isFinite(pt)) {
        points.push(pt);
      } else if (typeof pt === 'string' && pt.trim() !== '' && Number.isFinite(Number(pt))) {
        points.push(Number(pt));
      } else if (
        pt &&
        typeof pt === 'object' &&
        Number.isFinite(Number((pt as any).x)) &&
        Number.isFinite(Number((pt as any).y))
      ) {
        points.push({ x: Number((pt as any).x), y: Number((pt as any).y) });
      }
    }
    if (points.length === 0) continue;

    let backgroundColor: string | string[] | undefined;
    if (isSafeCssColor(ds.backgroundColor)) {
      backgroundColor = ds.backgroundColor;
    } else if (Array.isArray(ds.backgroundColor)) {
      const validColors = ds.backgroundColor.filter(isSafeCssColor).slice(0, 60);
      if (validColors.length > 0) backgroundColor = validColors;
    }

    const borderColor = isSafeCssColor(ds.borderColor) ? ds.borderColor : undefined;

    datasets.push({
      label: String(ds.label || 'Series').slice(0, 80),
      data: points,
      ...(backgroundColor ? { backgroundColor } : {}),
      ...(borderColor ? { borderColor } : {}),
      borderWidth: typeof ds.borderWidth === 'number' && ds.borderWidth >= 0 && ds.borderWidth <= 6 ? ds.borderWidth : undefined,
      fill: typeof ds.fill === 'boolean' ? ds.fill : undefined,
      tension: typeof ds.tension === 'number' && ds.tension >= 0 && ds.tension <= 0.6 ? ds.tension : undefined,
    });
  }

  if (datasets.length === 0) return null;

  const titleCandidate =
    parsed.title ||
    parsed.options?.plugins?.title?.text ||
    undefined;
  const xLabelCandidate =
    parsed.xLabel ||
    parsed.options?.scales?.x?.title?.text ||
    undefined;
  const yLabelCandidate =
    parsed.yLabel ||
    parsed.options?.scales?.y?.title?.text ||
    undefined;

  return {
    type: rawType,
    title: typeof titleCandidate === 'string' && titleCandidate.trim() ? titleCandidate.trim().slice(0, 120) : undefined,
    xLabel: typeof xLabelCandidate === 'string' && xLabelCandidate.trim() ? xLabelCandidate.trim().slice(0, 80) : undefined,
    yLabel: typeof yLabelCandidate === 'string' && yLabelCandidate.trim() ? yLabelCandidate.trim().slice(0, 80) : undefined,
    labels:
      labels.length > 0
        ? labels
        : datasets[0].data.map((_, idx) => String(idx + 1)),
    datasets,
  };
}

/**
 * Cleans Mermaid source before rendering (strips accidental markdown fence echoes and HTML script tags).
 */
export function cleanMermaidSource(raw: string): string {
  return String(raw || '')
    .replace(/^\s*```(?:mermaid)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .trim();
}
