import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  GitBranch,
  BarChart3,
  Shapes,
  Loader2,
} from 'lucide-react';
import {
  sanitizeEducationalSvg,
  parseChartJsSpec,
  cleanMermaidSource,
} from '../utils/visualSanitizer.ts';

interface VisualBlockProps {
  code: string;
  theme?: 'light' | 'dark';
  isStreaming?: boolean;
}

const CHART_PALETTE_DARK = [
  '#60A5FA',
  '#34D399',
  '#A78BFA',
  '#FBBF24',
  '#F472B6',
  '#38BDF8',
  '#FB923C',
  '#4ADE80',
];

const CHART_PALETTE_LIGHT = [
  '#2563EB',
  '#059669',
  '#7C3AED',
  '#D97706',
  '#DB2777',
  '#0284C7',
  '#EA580C',
  '#16A34A',
];

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Interactive Mermaid.js Flowchart & Architecture Renderer (lazy-loaded, strict XSS securityLevel).
 */
export const MermaidDiagramBlock: React.FC<VisualBlockProps> = ({
  code,
  theme = 'dark',
  isStreaming = false,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [svgHtml, setSvgHtml] = useState<string | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  const cleanedSource = useMemo(() => cleanMermaidSource(code), [code]);

  useEffect(() => {
    if (isStreaming || !cleanedSource) return;
    let cancelled = false;

    const renderMermaid = async () => {
      try {
        const mermaidMod = await import('mermaid');
        const mermaid = mermaidMod.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          suppressErrorRendering: true,
          theme: theme === 'dark' ? 'dark' : 'default',
          fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
          flowchart: { useMaxWidth: true, htmlLabels: false, curve: 'basis' },
        });
        const uniqueId = `xenosh-mmd-${reactId}-${Date.now().toString(36)}`;
        const { svg } = await mermaid.render(uniqueId, cleanedSource);
        const safeSvg = sanitizeEducationalSvg(svg);
        if (!cancelled) {
          if (safeSvg) {
            setSvgHtml(safeSvg);
            setRenderFailed(false);
          } else {
            setRenderFailed(true);
          }
        }
      } catch {
        if (!cancelled) {
          setRenderFailed(true);
        }
      }
    };

    void renderMermaid();
    return () => {
      cancelled = true;
    };
  }, [cleanedSource, theme, isStreaming, reactId]);

  const handleCopy = () => {
    navigator.clipboard.writeText(cleanedSource);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!svgHtml) return;
    triggerBlobDownload(new Blob([svgHtml], { type: 'image/svg+xml;charset=utf-8' }), 'xenosh-flowchart.svg');
  };

  if (isStreaming) {
    return (
      <div className="my-3.5 flex items-center gap-2.5 rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#F5F5F4]/80 dark:bg-[#11151B] px-4 py-3 text-xs text-[#52525B] dark:text-[#A1A1AA]">
        <Loader2 className="h-3.5 w-3.5 animate-spin nova-accent-text shrink-0" />
        <span>Building interactive flowchart...</span>
      </div>
    );
  }

  return (
    <div
      data-testid="rich-mermaid-block"
      className="my-4 overflow-hidden rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-white dark:bg-[#0E1218] shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#E7E5E4] dark:border-[#1E242E] bg-[#F5F5F4]/80 dark:bg-[#141922] px-3.5 py-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#18181B] dark:text-[#E4E4E7]">
          <GitBranch className="h-3.5 w-3.5 nova-accent-text" />
          <span>Flowchart Diagram</span>
        </span>
        <div className="flex items-center gap-1">
          {svgHtml && (
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              title="Download SVG"
            >
              <Download className="h-3 w-3" />
              <span className="hidden sm:inline">SVG</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSource((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Code2 className="h-3 w-3" />
            <span>{showSource ? 'Diagram' : 'Code'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {showSource || renderFailed || !svgHtml ? (
        <pre className="m-0 overflow-x-auto p-3.5 text-[12.5px] leading-relaxed font-mono text-[#18181B] dark:text-[#D4D4D8] bg-[#FAFAF9] dark:bg-[#0B0F15]">
          <code>{cleanedSource}</code>
        </pre>
      ) : (
        <div
          className="overflow-x-auto p-4 flex justify-center items-center [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />
      )}
    </div>
  );
};

/**
 * Interactive Chart.js Graph Renderer (line, bar, pie, doughnut, radar, polarArea, scatter).
 */
export const ChartJsBlock: React.FC<VisualBlockProps> = ({
  code,
  theme = 'dark',
  isStreaming = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartInstanceRef = useRef<any>(null);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  const spec = useMemo(() => parseChartJsSpec(code), [code]);

  useEffect(() => {
    if (isStreaming || showSource || !spec || !canvasRef.current) return;
    let cancelled = false;

    const mountChart = async () => {
      const { Chart, registerables } = await import('chart.js');
      if (cancelled || !canvasRef.current) return;
      Chart.register(...registerables);

      if (chartInstanceRef.current) {
        chartInstanceRef.current.destroy();
        chartInstanceRef.current = null;
      }

      const isDark = theme === 'dark';
      const palette = isDark ? CHART_PALETTE_DARK : CHART_PALETTE_LIGHT;
      const textColor = isDark ? '#D4D4D8' : '#27272A';
      const mutedColor = isDark ? '#9CA3AF' : '#52525B';
      const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';
      const isRadial = spec.type === 'pie' || spec.type === 'doughnut' || spec.type === 'polarArea';

      const styledDatasets = spec.datasets.map((ds, idx) => {
        const fallbackColor = palette[idx % palette.length];
        const multiColors = spec.labels.map((_, i) => palette[i % palette.length]);
        return {
          ...ds,
          borderColor: ds.borderColor || (isRadial ? (isDark ? '#0E1218' : '#FFFFFF') : fallbackColor),
          backgroundColor:
            ds.backgroundColor ||
            (isRadial
              ? multiColors
              : spec.type === 'line'
              ? `${fallbackColor}2E`
              : `${fallbackColor}CC`),
          borderWidth: ds.borderWidth ?? (spec.type === 'line' ? 2.5 : isRadial ? 2 : 1.5),
          tension: ds.tension ?? (spec.type === 'line' ? 0.32 : undefined),
          fill: ds.fill ?? (spec.type === 'line' ? true : undefined),
          borderRadius: spec.type === 'bar' ? 6 : undefined,
        };
      });

      chartInstanceRef.current = new Chart(canvasRef.current, {
        type: spec.type,
        data: {
          labels: spec.labels,
          datasets: styledDatasets as any,
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 420 },
          plugins: {
            legend: {
              display: spec.datasets.length > 1 || isRadial,
              labels: { color: textColor, boxWidth: 12, padding: 14, font: { size: 12 } },
            },
            title: spec.title
              ? {
                  display: true,
                  text: spec.title,
                  color: textColor,
                  font: { size: 14, weight: 600 },
                  padding: { bottom: 12 },
                }
              : { display: false },
            tooltip: {
              backgroundColor: isDark ? 'rgba(15, 19, 27, 0.94)' : 'rgba(24, 24, 27, 0.92)',
              titleColor: '#FFFFFF',
              bodyColor: '#E4E4E7',
              padding: 10,
              cornerRadius: 10,
            },
          },
          ...(isRadial || spec.type === 'radar'
            ? spec.type === 'radar'
              ? {
                  scales: {
                    r: {
                      angleLines: { color: gridColor },
                      grid: { color: gridColor },
                      pointLabels: { color: textColor, font: { size: 11 } },
                      ticks: { color: mutedColor, backdropColor: 'transparent' },
                    },
                  },
                }
              : {}
            : {
                scales: {
                  x: {
                    grid: { color: gridColor },
                    ticks: { color: mutedColor, font: { size: 11 } },
                    title: spec.xLabel
                      ? { display: true, text: spec.xLabel, color: textColor, font: { size: 12, weight: 500 } }
                      : undefined,
                  },
                  y: {
                    grid: { color: gridColor },
                    ticks: { color: mutedColor, font: { size: 11 } },
                    title: spec.yLabel
                      ? { display: true, text: spec.yLabel, color: textColor, font: { size: 12, weight: 500 } }
                      : undefined,
                  },
                },
              }),
        },
      });
    };

    void mountChart();
    return () => {
      cancelled = true;
      if (chartInstanceRef.current) {
        chartInstanceRef.current.destroy();
        chartInstanceRef.current = null;
      }
    };
  }, [spec, theme, isStreaming, showSource]);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (blob) triggerBlobDownload(blob, 'xenosh-chart.png');
    }, 'image/png');
  };

  if (isStreaming) {
    return (
      <div className="my-3.5 flex items-center gap-2.5 rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#F5F5F4]/80 dark:bg-[#11151B] px-4 py-3 text-xs text-[#52525B] dark:text-[#A1A1AA]">
        <Loader2 className="h-3.5 w-3.5 animate-spin nova-accent-text shrink-0" />
        <span>Rendering interactive graph...</span>
      </div>
    );
  }

  return (
    <div
      data-testid="rich-chartjs-block"
      className="my-4 overflow-hidden rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-white dark:bg-[#0E1218] shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#E7E5E4] dark:border-[#1E242E] bg-[#F5F5F4]/80 dark:bg-[#141922] px-3.5 py-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#18181B] dark:text-[#E4E4E7]">
          <BarChart3 className="h-3.5 w-3.5 nova-accent-text" />
          <span>{spec?.title || 'Interactive Graph'}</span>
        </span>
        <div className="flex items-center gap-1">
          {spec && !showSource && (
            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              title="Download PNG"
            >
              <Download className="h-3 w-3" />
              <span className="hidden sm:inline">PNG</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSource((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Code2 className="h-3 w-3" />
            <span>{showSource ? 'Chart' : 'Data'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {showSource || !spec ? (
        <pre className="m-0 overflow-x-auto p-3.5 text-[12.5px] leading-relaxed font-mono text-[#18181B] dark:text-[#D4D4D8] bg-[#FAFAF9] dark:bg-[#0B0F15]">
          <code>{code}</code>
        </pre>
      ) : (
        <div className="relative h-[280px] sm:h-[310px] w-full p-4">
          <canvas ref={canvasRef} aria-label={spec.title || 'Data chart'} />
        </div>
      )}
    </div>
  );
};

/**
 * Sanitized Educational SVG Diagram Renderer (vector anatomy, circuits, physics, geometry).
 */
export const EducationalSvgBlock: React.FC<VisualBlockProps> = ({
  code,
  isStreaming = false,
}) => {
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  const sanitizedSvg = useMemo(
    () => (isStreaming ? null : sanitizeEducationalSvg(code)),
    [code, isStreaming]
  );

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!sanitizedSvg) return;
    triggerBlobDownload(
      new Blob([sanitizedSvg], { type: 'image/svg+xml;charset=utf-8' }),
      'xenosh-diagram.svg'
    );
  };

  if (isStreaming) {
    return (
      <div className="my-3.5 flex items-center gap-2.5 rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-[#F5F5F4]/80 dark:bg-[#11151B] px-4 py-3 text-xs text-[#52525B] dark:text-[#A1A1AA]">
        <Loader2 className="h-3.5 w-3.5 animate-spin nova-accent-text shrink-0" />
        <span>Drawing educational vector diagram...</span>
      </div>
    );
  }

  return (
    <div
      data-testid="rich-svg-block"
      className="my-4 overflow-hidden rounded-2xl border border-[#E7E5E4] dark:border-[#252A32] bg-white dark:bg-[#0E1218] shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#E7E5E4] dark:border-[#1E242E] bg-[#F5F5F4]/80 dark:bg-[#141922] px-3.5 py-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#18181B] dark:text-[#E4E4E7]">
          <Shapes className="h-3.5 w-3.5 nova-accent-text" />
          <span>Educational Diagram</span>
        </span>
        <div className="flex items-center gap-1">
          {sanitizedSvg && (
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              title="Download SVG"
            >
              <Download className="h-3 w-3" />
              <span className="hidden sm:inline">SVG</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSource((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Code2 className="h-3 w-3" />
            <span>{showSource ? 'Diagram' : 'SVG'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {showSource || !sanitizedSvg ? (
        <pre className="m-0 overflow-x-auto p-3.5 text-[12.5px] leading-relaxed font-mono text-[#18181B] dark:text-[#D4D4D8] bg-[#FAFAF9] dark:bg-[#0B0F15]">
          <code>{code}</code>
        </pre>
      ) : (
        <div
          className="overflow-x-auto p-4 flex justify-center items-center [&_svg]:w-full [&_svg]:max-w-[620px] [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: sanitizedSvg }}
        />
      )}
    </div>
  );
};
