import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  Eye,
  GitBranch,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';

export interface HubProviderEntry {
  id: string;
  name: string;
  role: string;
  engineRoleLabel?: string;
  optional?: boolean;
  configured: boolean;
  verified?: boolean;
  status:
    | 'active'
    | 'configured_untested'
    | 'busy'
    | 'rate_limited'
    | 'failed'
    | 'unavailable'
    | 'not_configured';
  keySource?: 'user' | 'env' | 'none';
  hasUserKey?: boolean;
  maskedKey?: string | null;
  docsUrl?: string;
  lastLatencyMs: number | null;
  lastVerifiedAt?: number | null;
  lastTestMessage?: string | null;
  lastError?: string | null;
  supportsVision: boolean;
  envHint: string;
}

interface NeuralEngineHubProps {
  providers: HubProviderEntry[];
  loadingProviders: boolean;
  testingProviders: Record<string, boolean>;
  testingAllProviders: boolean;
  routingMode?: 'auto' | 'manual';
  reasoningMode?: 'fast' | 'balanced' | 'thinking';
  activeModelLabel?: string;
  reducedMotion?: boolean;
  onTestProvider: (id: string) => void;
  onTestAllProviders: () => void;
  onRefresh: () => void;
}

function isEngineEnergized(entry: HubProviderEntry, isInformational?: boolean): boolean {
  if (isInformational) return true;
  return (
    entry.status === 'active' ||
    entry.status === 'configured_untested' ||
    entry.status === 'busy'
  );
}

function getStatusDisplay(
  entry: HubProviderEntry,
  isInformational?: boolean,
): { label: string; shortTag: string; tone: 'online' | 'ready' | 'warn' | 'error' | 'off' } {
  if (isInformational) {
    return { label: 'Always Free', shortTag: 'Free', tone: 'online' };
  }
  switch (entry.status) {
    case 'active':
      return { label: 'Connected (Verified)', shortTag: 'Live', tone: 'online' };
    case 'configured_untested':
      return { label: 'Configured (Untested)', shortTag: 'Test', tone: 'ready' };
    case 'busy':
      return { label: 'Busy', shortTag: 'Busy', tone: 'warn' };
    case 'rate_limited':
      return { label: 'Rate Limited', shortTag: 'Limit', tone: 'warn' };
    case 'failed':
    case 'unavailable':
      return { label: 'Connection Failed', shortTag: 'Err', tone: 'error' };
    case 'not_configured':
    default:
      return entry.optional
        ? { label: 'Optional · Not Set', shortTag: 'Opt', tone: 'off' }
        : { label: 'Not Configured', shortTag: 'Key', tone: 'off' };
  }
}

type NodeId = 'groq' | 'gemini' | 'mistral' | 'pollinations' | 'aihorde';

interface PadVisualConfig {
  id: NodeId;
  shortName: string;
  fullName: string;
  roleTag: string;
  accentHex: string;
  glowHex: string;
  bgTint: string;
  cx: number;
  cy: number;
  hubX: number;
  hubY: number;
  midX: number;
  midY: number;
  glyph: 'code' | 'search' | 'sigma' | 'image';
  isInformational?: boolean;
}

const SATELLITE_PADS: PadVisualConfig[] = [
  {
    id: 'gemini',
    shortName: 'Gemini',
    fullName: 'Google Gemini',
    roleTag: 'Priority #2 · Multimodal Vision & Reasoning',
    accentHex: '#38BDF8',
    glowHex: '#0EA5E9',
    bgTint: 'rgba(56, 189, 248, 0.16)',
    cx: 122,
    cy: 266,
    hubX: 294,
    hubY: 224,
    midX: 214,
    midY: 252,
    glyph: 'code',
  },
  {
    id: 'mistral',
    shortName: 'Mistral AI',
    fullName: 'Mistral AI (Free)',
    roleTag: 'Priority #3 · Free Chat + Pixtral Vision',
    accentHex: '#A855F7',
    glowHex: '#8B5CF6',
    bgTint: 'rgba(168, 85, 247, 0.18)',
    cx: 244,
    cy: 344,
    hubX: 325,
    hubY: 246,
    midX: 292,
    midY: 300,
    glyph: 'search',
  },
  {
    id: 'pollinations',
    shortName: 'Pollinations',
    fullName: 'Pollinations AI',
    roleTag: 'Priority #4 · Zero-Key Free Unlimited Text',
    accentHex: '#2DD4BF',
    glowHex: '#14B8A6',
    bgTint: 'rgba(45, 212, 191, 0.18)',
    cx: 476,
    cy: 344,
    hubX: 395,
    hubY: 246,
    midX: 428,
    midY: 300,
    glyph: 'sigma',
  },
  {
    id: 'aihorde',
    shortName: 'AI Horde',
    fullName: 'AI Horde Image',
    roleTag: 'Zero-Key Free Diffusion Cluster',
    accentHex: '#F59E0B',
    glowHex: '#D97706',
    bgTint: 'rgba(245, 158, 11, 0.18)',
    cx: 598,
    cy: 266,
    hubX: 426,
    hubY: 224,
    midX: 506,
    midY: 252,
    glyph: 'image',
    isInformational: true,
  },
];

// Deterministic wireframe brain nodes for the central holographic Groq Neural Core
const BRAIN_NODES: Array<{ x: number; y: number; r: number }> = [
  { x: 360, y: 74, r: 2.3 },
  { x: 334, y: 78, r: 2.1 },
  { x: 386, y: 78, r: 2.1 },
  { x: 312, y: 92, r: 2.2 },
  { x: 408, y: 92, r: 2.2 },
  { x: 298, y: 114, r: 2.0 },
  { x: 422, y: 114, r: 2.0 },
  { x: 296, y: 138, r: 2.2 },
  { x: 424, y: 138, r: 2.2 },
  { x: 309, y: 158, r: 2.0 },
  { x: 411, y: 158, r: 2.0 },
  { x: 332, y: 168, r: 2.2 },
  { x: 388, y: 168, r: 2.2 },
  { x: 360, y: 175, r: 2.4 },
  { x: 342, y: 96, r: 2.0 },
  { x: 378, y: 96, r: 2.0 },
  { x: 325, y: 116, r: 2.4 },
  { x: 360, y: 114, r: 2.8 },
  { x: 395, y: 116, r: 2.4 },
  { x: 318, y: 138, r: 1.9 },
  { x: 344, y: 136, r: 2.4 },
  { x: 376, y: 136, r: 2.4 },
  { x: 402, y: 138, r: 1.9 },
  { x: 360, y: 154, r: 2.3 },
  { x: 353, y: 192, r: 1.9 },
  { x: 367, y: 192, r: 1.9 },
];

const BRAIN_EDGES: Array<[number, number]> = [
  [0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 7], [6, 8],
  [7, 9], [8, 10], [9, 11], [10, 12], [11, 13], [12, 13],
  [0, 14], [0, 15], [1, 14], [2, 15], [14, 15], [14, 17], [15, 17],
  [3, 16], [14, 16], [16, 17], [4, 18], [15, 18], [17, 18],
  [5, 16], [6, 18], [5, 19], [6, 22], [7, 19], [8, 22],
  [16, 19], [16, 20], [17, 20], [17, 21], [18, 21], [18, 22],
  [19, 20], [20, 21], [21, 22], [19, 9], [22, 10],
  [20, 11], [20, 23], [21, 23], [21, 12], [17, 23], [23, 13],
  [11, 23], [12, 23], [13, 24], [13, 25], [24, 25],
];

const MINI_ORB_NODES: Array<[number, number]> = [
  [0, -14], [-11, -9], [11, -9], [-16, 0], [0, -2], [16, 0],
  [-10, 10], [10, 10], [0, 14], [-6, 3], [6, 3],
];

const MINI_ORB_EDGES: Array<[number, number]> = [
  [0, 1], [0, 2], [1, 3], [2, 5], [1, 4], [2, 4], [3, 6], [5, 7],
  [3, 9], [4, 9], [4, 10], [5, 10], [9, 10], [9, 6], [10, 7],
  [6, 8], [7, 8], [9, 8], [10, 8],
];

function getOctagonPoints(cx: number, cy: number, rx: number, ry: number): string {
  const pts: Array<[number, number]> = [
    [cx - rx * 0.44, cy - ry],
    [cx + rx * 0.44, cy - ry],
    [cx + rx, cy - ry * 0.42],
    [cx + rx, cy + ry * 0.42],
    [cx + rx * 0.44, cy + ry],
    [cx - rx * 0.44, cy + ry],
    [cx - rx, cy + ry * 0.42],
    [cx - rx, cy - ry * 0.42],
  ];
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

function getHexBadgePoints(cx: number, cy: number, r: number): string {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    pts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
  }
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

function renderHexGlyph(glyph: PadVisualConfig['glyph'], cx: number, cy: number, color: string) {
  switch (glyph) {
    case 'code':
      return (
        <g stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <polyline points={`${cx - 5},${cy - 3} ${cx - 8.5},${cy} ${cx - 5},${cy + 3}`} />
          <polyline points={`${cx + 5},${cy - 3} ${cx + 8.5},${cy} ${cx + 5},${cy + 3}`} />
          <line x1={cx + 1.5} y1={cy - 4.5} x2={cx - 1.5} y2={cy + 4.5} />
        </g>
      );
    case 'search':
      return (
        <g stroke={color} strokeWidth="1.8" strokeLinecap="round" fill="none">
          <circle cx={cx - 1.5} cy={cy - 1.5} r="5.2" />
          <line x1={cx + 2.5} y1={cy + 2.5} x2={cx + 6.5} y2={cy + 6.5} />
        </g>
      );
    case 'sigma':
      return (
        <path
          d={`M ${cx + 5.5} ${cy - 5.5} L ${cx - 5.5} ${cy - 5.5} L ${cx + 1} ${cy} L ${cx - 5.5} ${cy + 5.5} L ${cx + 5.5} ${cy + 5.5}`}
          stroke={color}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      );
    case 'image':
      return (
        <g stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <rect x={cx - 6.5} y={cy - 5.5} width="13" height="11" rx="2" />
          <circle cx={cx - 2.4} cy={cy - 2} r="1.2" fill={color} stroke="none" />
          <polyline points={`${cx - 5.5},${cy + 4} ${cx - 1.5},${cy + 0.5} ${cx + 1.5},${cy + 2.5} ${cx + 4},${cy - 0.5} ${cx + 6},${cy + 3.5}`} />
        </g>
      );
  }
}

export const NeuralEngineHub: React.FC<NeuralEngineHubProps> = ({
  providers,
  loadingProviders,
  testingProviders,
  testingAllProviders,
  routingMode = 'auto',
  reasoningMode = 'balanced',
  activeModelLabel,
  reducedMotion = false,
  onTestProvider,
  onTestAllProviders,
  onRefresh,
}) => {
  const [selectedId, setSelectedId] = useState<NodeId>('groq');

  const providerMap = useMemo(() => {
    const map = new Map<string, HubProviderEntry>();
    for (const entry of providers) {
      map.set(entry.id, entry);
    }
    return map;
  }, [providers]);

  const fallbackEntries: Record<NodeId, HubProviderEntry> = useMemo(
    () => ({
      groq: {
        id: 'groq',
        name: 'Groq',
        role: 'Priority #1 · Ultra-Fast Master + Vision',
        optional: false,
        configured: false,
        status: 'not_configured',
        lastLatencyMs: null,
        supportsVision: true,
        envHint: 'GROQ_API_KEY (console.groq.com/keys)',
      },
      gemini: {
        id: 'gemini',
        name: 'Google Gemini',
        role: 'Priority #2 · Multimodal Vision & Reasoning',
        optional: false,
        configured: false,
        status: 'not_configured',
        lastLatencyMs: null,
        supportsVision: true,
        envHint: 'GEMINI_API_KEY (aistudio.google.com/apikey)',
      },
      mistral: {
        id: 'mistral',
        name: 'Mistral AI',
        role: 'Priority #3 · Free Chat + Pixtral Vision',
        optional: false,
        configured: false,
        status: 'not_configured',
        lastLatencyMs: null,
        supportsVision: true,
        envHint: 'MISTRAL_API_KEY (console.mistral.ai/api-keys)',
      },
      pollinations: {
        id: 'pollinations',
        name: 'Pollinations AI',
        role: 'Priority #4 · Zero-Key Free Unlimited Text',
        optional: false,
        configured: true,
        status: 'configured_untested',
        lastLatencyMs: null,
        supportsVision: false,
        envHint: 'No API key needed — Always-on free fallback',
      },
      aihorde: {
        id: 'aihorde',
        name: 'AI Horde Image',
        role: 'Zero-Key Free Community Image Generator',
        optional: false,
        configured: true,
        status: 'active',
        lastLatencyMs: null,
        supportsVision: false,
        envHint: 'No API key required — Always Free via /api/image',
      },
    }),
    [],
  );

  const getEntry = (id: NodeId): HubProviderEntry => providerMap.get(id) ?? fallbackEntries[id];

  const groqEntry = getEntry('groq');
  const coreEngineIds: NodeId[] = ['groq', 'gemini', 'mistral', 'pollinations'];
  const configuredCoreCount = coreEngineIds.filter((id) => getEntry(id).configured).length;
  const verifiedCoreCount = coreEngineIds.filter((id) => getEntry(id).status === 'active').length;

  const selectedEntry = getEntry(selectedId);
  const selectedIsInformational = selectedId === 'aihorde';
  const selectedIsOnline = isEngineEnergized(selectedEntry, selectedIsInformational);
  const selectedStatus = getStatusDisplay(selectedEntry, selectedIsInformational);
  const selectedIsTesting = Boolean(testingProviders[selectedId]);

  const selectedAccent =
    selectedId === 'groq'
      ? '#38BDF8'
      : SATELLITE_PADS.find((p) => p.id === selectedId)?.accentHex || '#38BDF8';

  const groqOnline = isEngineEnergized(groqEntry);
  const groqTesting = Boolean(testingProviders.groq);

  const matrixItems: Array<{
    id: NodeId;
    label: string;
    accent: string;
    online: boolean;
    verified: boolean;
    shortTag: string;
    latencyMs: number | null;
    informational?: boolean;
  }> = [
    {
      id: 'groq',
      label: 'GROQ #1',
      accent: '#38BDF8',
      online: groqOnline,
      verified: groqEntry.status === 'active',
      shortTag: getStatusDisplay(groqEntry).shortTag,
      latencyMs: groqEntry.lastLatencyMs,
    },
    ...SATELLITE_PADS.map((pad) => {
      const entry = getEntry(pad.id);
      const statusInfo = getStatusDisplay(entry, pad.isInformational);
      return {
        id: pad.id,
        label: pad.shortName.toUpperCase(),
        accent: pad.accentHex,
        online: isEngineEnergized(entry, pad.isInformational),
        verified: pad.isInformational ? true : entry.status === 'active',
        shortTag: statusInfo.shortTag,
        latencyMs: entry.lastLatencyMs,
        informational: pad.isInformational,
      };
    }),
  ];

  const routingModeLabel = routingMode === 'auto' ? 'Auto Router' : 'Manual Pin';
  const reasoningLabel =
    reasoningMode === 'fast'
      ? 'Fast'
      : reasoningMode === 'thinking'
        ? 'Thinking'
        : 'Balanced';

  return (
    <div
      data-testid="neural-engine-hub"
      className="relative overflow-hidden rounded-2xl border border-cyan-400/25 bg-[#030916] text-slate-100 shadow-[0_22px_55px_-24px_rgba(6,182,212,0.45)]"
    >
      {/* Top Holographic Command Header */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-cyan-400/15 bg-[#050E22]/90 px-4 py-3 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/15 text-cyan-300 shadow-[0_0_18px_rgba(56,189,248,0.28)]">
            <Cpu size={16} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h4 className="truncate text-[13px] font-bold tracking-wide text-cyan-50">
                NOVA Neural Control Center
              </h4>
              <span className="shrink-0 whitespace-nowrap rounded-md border border-cyan-400/30 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-cyan-200">
                {verifiedCoreCount > 0
                  ? `${verifiedCoreCount} Verified · ${configuredCoreCount}/4 Set`
                  : `${configuredCoreCount}/4 Configured`}
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-400">
              Auto Priority: Groq → Google Gemini → Mistral AI → Pollinations AI
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="test-all-providers-btn"
            onClick={onTestAllProviders}
            disabled={testingAllProviders || loadingProviders}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-500/25 disabled:opacity-50 cursor-pointer"
          >
            {testingAllProviders ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Zap size={12} className="text-cyan-300" />
            )}
            <span>Test All</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loadingProviders}
            title="Refresh Engine Status"
            aria-label="Refresh Engine Status"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/80 text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={12} className={loadingProviders ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Main Futuristic 3D Holographic Stage */}
      <div className="relative overflow-hidden bg-gradient-to-b from-[#030916] via-[#051026] to-[#020713]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 56% 48% at 50% 42%, rgba(14, 165, 233, 0.24), transparent 72%), radial-gradient(ellipse 35% 30% at 18% 72%, rgba(56, 189, 248, 0.14), transparent 70%), radial-gradient(ellipse 35% 30% at 82% 72%, rgba(245, 158, 11, 0.12), transparent 70%)',
          }}
        />

        {/* Desktop Holographic Flanking HUD Panels (Real Live Telemetry Only) */}
        <div className="pointer-events-none hidden sm:block">
          {/* Top-Left HUD: Routing Strategy */}
          <div className="absolute left-3 top-3 z-10 w-[172px] rounded-xl border border-cyan-400/25 bg-[#061229]/75 p-2.5 backdrop-blur-md shadow-[0_0_24px_rgba(14,165,233,0.14)]">
            <div className="mb-1.5 flex items-center justify-between border-b border-cyan-400/15 pb-1">
              <span className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-[0.14em] text-cyan-300">
                <GitBranch size={10} />
                Routing Strategy
              </span>
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#22D3EE]" />
            </div>
            <div className="space-y-1 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Mode</span>
                <span className="font-semibold text-cyan-100">{routingModeLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Depth</span>
                <span className="font-semibold text-slate-200">{reasoningLabel}</span>
              </div>
              {activeModelLabel && (
                <div className="pt-1 border-t border-cyan-400/10">
                  <div className="text-[9px] uppercase tracking-wider text-slate-400">
                    Active Model
                  </div>
                  <div className="mt-0.5 truncate text-[10px] font-medium text-cyan-200">
                    {activeModelLabel}
                  </div>
                </div>
              )}
              <div className="pt-1 border-t border-cyan-400/10">
                <div className="text-[9px] uppercase tracking-wider text-slate-400">
                  Failover Chain
                </div>
                <div className="mt-0.5 text-[9.5px] font-medium text-teal-300">
                  Groq → Gemini → Mistral → Pollinations
                </div>
              </div>
            </div>
          </div>

          {/* Top-Right HUD: Live Engine Matrix */}
          <div className="absolute right-3 top-3 z-10 w-[180px] rounded-xl border border-cyan-400/25 bg-[#061229]/75 p-2.5 backdrop-blur-md shadow-[0_0_24px_rgba(14,165,233,0.14)]">
            <div className="mb-1.5 flex items-center justify-between border-b border-cyan-400/15 pb-1">
              <span className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-[0.14em] text-cyan-300">
                <Activity size={10} />
                Live Engine Matrix
              </span>
              <span className="text-[9px] font-bold tabular-nums text-cyan-200">
                {configuredCoreCount}/4
              </span>
            </div>
            <div className="space-y-1">
              {matrixItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-1.5 text-[9.5px]"
                >
                  <span className="truncate font-semibold tracking-wide text-slate-200">
                    {item.label}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.latencyMs !== null ? (
                      <span className="tabular-nums text-[9px] text-slate-300">
                        {item.latencyMs}ms
                      </span>
                    ) : (
                      <span className="text-[9px] text-slate-400">{item.shortTag}</span>
                    )}
                    <span
                      className="flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border text-[8px] font-bold"
                      style={{
                        borderColor: item.verified
                          ? `${item.accent}99`
                          : item.online
                            ? `${item.accent}55`
                            : 'rgba(100,116,139,0.45)',
                        backgroundColor: item.verified
                          ? `${item.accent}2C`
                          : item.online
                            ? `${item.accent}14`
                            : 'rgba(15,23,42,0.7)',
                        color: item.online ? item.accent : '#64748B',
                      }}
                    >
                      {item.verified ? '✓' : item.online ? '•' : '–'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Interactive Holographic Neural Stage SVG */}
        <svg
          viewBox="0 0 720 410"
          className="relative z-[1] block w-full h-auto select-none"
          role="img"
          aria-label="NOVA Holographic Neural Control Center showing Groq Master Core connected to Google Gemini, Mistral AI, Pollinations AI, and AI Horde"
        >
          <defs>
            <filter id="holo-cyan-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <linearGradient id="nova-beam-grad" x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.85" />
              <stop offset="55%" stopColor="#0EA5E9" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
            </linearGradient>

            <radialGradient id="nova-pedestal-core" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#E0F2FE" stopOpacity="0.95" />
              <stop offset="35%" stopColor="#38BDF8" stopOpacity="0.72" />
              <stop offset="72%" stopColor="#0284C7" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#0284C7" stopOpacity="0" />
            </radialGradient>

            <radialGradient id="nova-brain-aura" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.34" />
              <stop offset="60%" stopColor="#0284C7" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#0284C7" stopOpacity="0" />
            </radialGradient>

            {SATELLITE_PADS.map((pad) => (
              <linearGradient
                key={`grad-${pad.id}`}
                id={`conduit-${pad.id}`}
                x1={pad.hubX}
                y1={pad.hubY}
                x2={pad.cx}
                y2={pad.cy}
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.95" />
                <stop offset="100%" stopColor={pad.accentHex} stopOpacity="0.95" />
              </linearGradient>
            ))}

            {SATELLITE_PADS.map((pad) => (
              <radialGradient key={`orb-${pad.id}`} id={`orb-glow-${pad.id}`} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.7" />
                <stop offset="35%" stopColor={pad.accentHex} stopOpacity="0.45" />
                <stop offset="100%" stopColor={pad.glowHex} stopOpacity="0" />
              </radialGradient>
            ))}
          </defs>

          {/* Perspective Floor Circuit Grid */}
          <g stroke="#38BDF8" strokeOpacity="0.11" strokeWidth="1" fill="none">
            <ellipse cx="360" cy="236" rx="290" ry="96" strokeDasharray="4 8" />
            <ellipse cx="360" cy="236" rx="220" ry="70" strokeOpacity="0.15" />
            <ellipse cx="360" cy="236" rx="156" ry="48" strokeOpacity="0.22" />
            <line x1="360" y1="236" x2="26" y2="218" />
            <line x1="360" y1="236" x2="694" y2="218" />
            <line x1="360" y1="236" x2="72" y2="375" />
            <line x1="360" y1="236" x2="648" y2="375" />
            <line x1="360" y1="236" x2="360" y2="404" />
          </g>

          {/* Fiber-Optic Conduits */}
          {SATELLITE_PADS.map((pad) => {
            const entry = getEntry(pad.id);
            const active = isEngineEnergized(entry, pad.isInformational);
            const isSelected = selectedId === pad.id || selectedId === 'groq';
            const pathD = `M ${pad.hubX} ${pad.hubY} L ${pad.midX} ${pad.midY} L ${pad.cx} ${pad.cy - 8}`;

            return (
              <g key={`conduit-${pad.id}`}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={active ? pad.accentHex : '#475569'}
                  strokeWidth={isSelected && active ? '7' : '4.5'}
                  strokeOpacity={active ? (isSelected ? 0.28 : 0.16) : 0.08}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke={active ? `url(#conduit-${pad.id})` : '#475569'}
                  strokeWidth={isSelected ? '2.4' : '1.7'}
                  strokeOpacity={active ? 0.92 : 0.42}
                  strokeDasharray={active ? undefined : '5 5'}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {active && !reducedMotion && (
                  <>
                    <circle r="3.4" fill="#E0F2FE" filter="url(#holo-cyan-glow)">
                      <animateMotion dur="2.6s" repeatCount="indefinite" path={pathD} />
                    </circle>
                    <circle r="2.6" fill={pad.accentHex} opacity="0.9">
                      <animateMotion
                        dur="2.6s"
                        begin="1.3s"
                        repeatCount="indefinite"
                        keyPoints="1;0"
                        keyTimes="0;1"
                        calcMode="linear"
                        path={pathD}
                      />
                    </circle>
                  </>
                )}
              </g>
            );
          })}

          {/* Central Holographic Groq Master Brain */}
          <g
            role="button"
            tabIndex={0}
            data-testid="hub-node-groq"
            aria-label="Inspect Groq Priority #1 Core"
            onClick={() => setSelectedId('groq')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setSelectedId('groq');
              }
            }}
            className="cursor-pointer focus:outline-none"
          >
            <ellipse
              cx="360"
              cy="226"
              rx="108"
              ry="34"
              fill="#031129"
              fillOpacity="0.88"
              stroke={selectedId === 'groq' ? '#67E8F9' : '#0EA5E9'}
              strokeWidth={selectedId === 'groq' ? '2.4' : '1.5'}
              strokeOpacity={groqOnline ? '0.9' : '0.45'}
              filter="url(#holo-cyan-glow)"
            />
            <ellipse
              cx="360"
              cy="226"
              rx="88"
              ry="26"
              fill="none"
              stroke="#38BDF8"
              strokeWidth="1.2"
              strokeDasharray="10 6 3 6"
              strokeOpacity="0.72"
            />
            <ellipse
              cx="360"
              cy="226"
              rx="66"
              ry="19"
              fill="none"
              stroke="#7DD3FC"
              strokeWidth="1.5"
              strokeOpacity="0.85"
            />
            <ellipse cx="360" cy="224" rx="44" ry="13" fill="url(#nova-pedestal-core)" />
            <ellipse
              cx="360"
              cy="224"
              rx="28"
              ry="8"
              fill="#E0F2FE"
              fillOpacity={groqOnline ? '0.88' : '0.38'}
              filter="url(#holo-cyan-glow)"
            />

            <polygon
              points="330,224 390,224 416,136 304,136"
              fill="url(#nova-beam-grad)"
              opacity={groqOnline ? '0.82' : '0.35'}
            />
            <rect
              x="346"
              y="162"
              width="28"
              height="62"
              rx="12"
              fill="url(#nova-beam-grad)"
              opacity={groqOnline ? '0.78' : '0.32'}
            />

            <ellipse cx="360" cy="126" rx="84" ry="62" fill="url(#nova-brain-aura)" />

            <g filter="url(#holo-cyan-glow)">
              {BRAIN_EDGES.map(([a, b], idx) => {
                const n1 = BRAIN_NODES[a];
                const n2 = BRAIN_NODES[b];
                return (
                  <line
                    key={`edge-${idx}`}
                    x1={n1.x}
                    y1={n1.y}
                    x2={n2.x}
                    y2={n2.y}
                    stroke={groqOnline ? '#38BDF8' : '#64748B'}
                    strokeWidth="1.15"
                    strokeOpacity={groqOnline ? '0.72' : '0.38'}
                  />
                );
              })}

              <path
                d="M 360 76 L 360 174"
                stroke="#BAE6FD"
                strokeWidth="1.1"
                strokeDasharray="3 4"
                strokeOpacity="0.65"
              />

              {BRAIN_NODES.map((node, idx) => (
                <circle
                  key={`node-${idx}`}
                  cx={node.x}
                  cy={node.y}
                  r={node.r}
                  fill={groqOnline ? (idx % 3 === 0 ? '#E0F2FE' : '#38BDF8') : '#94A3B8'}
                  opacity={groqOnline ? '0.96' : '0.55'}
                >
                  {groqOnline && !reducedMotion && idx % 4 === 0 && (
                    <animate
                      attributeName="opacity"
                      values="0.55;1;0.55"
                      dur={`${2.1 + (idx % 3) * 0.5}s`}
                      repeatCount="indefinite"
                    />
                  )}
                </circle>
              ))}
            </g>

            <g transform="translate(360, 256)">
              <rect
                x="-64"
                y="-11"
                width="128"
                height="22"
                rx="11"
                fill="#041126"
                fillOpacity="0.92"
                stroke={selectedId === 'groq' ? '#67E8F9' : '#38BDF8'}
                strokeWidth={selectedId === 'groq' ? '1.6' : '1'}
                strokeOpacity="0.85"
              />
              <circle
                cx="-48"
                cy="0"
                r="3.2"
                fill={
                  groqTesting
                    ? '#FBBF24'
                    : groqEntry.status === 'active'
                      ? '#34D399'
                      : groqOnline
                        ? '#38BDF8'
                        : '#F87171'
                }
              />
              <text
                x="5"
                y="3.5"
                textAnchor="middle"
                fill="#E0F2FE"
                fontSize="10.5"
                fontWeight="700"
                letterSpacing="0.06em"
              >
                GROQ · MASTER
              </text>
            </g>
          </g>

          {/* 4 Surrounding Glowing Octagonal Satellite Engine Pads */}
          {SATELLITE_PADS.map((pad) => {
            const entry = getEntry(pad.id);
            const isOnline = isEngineEnergized(entry, pad.isInformational);
            const isTesting = Boolean(testingProviders[pad.id]);
            const isSelected = selectedId === pad.id;
            const outerOct = getOctagonPoints(pad.cx, pad.cy, 58, 30);
            const innerOct = getOctagonPoints(pad.cx, pad.cy, 47, 23);
            const hexY = pad.cy - 44;

            return (
              <g
                key={pad.id}
                role="button"
                tabIndex={0}
                data-testid={`hub-node-${pad.id}`}
                aria-label={`Inspect ${pad.fullName}`}
                onClick={() => setSelectedId(pad.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(pad.id);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                {isSelected && (
                  <polygon
                    points={getOctagonPoints(pad.cx, pad.cy, 64, 34)}
                    fill="none"
                    stroke={pad.accentHex}
                    strokeWidth="2"
                    strokeOpacity="0.85"
                    filter="url(#holo-cyan-glow)"
                  />
                )}

                <polygon
                  points={outerOct}
                  fill="#040D1F"
                  fillOpacity="0.94"
                  stroke={isOnline ? pad.accentHex : '#475569'}
                  strokeWidth={isSelected ? '2.2' : '1.5'}
                  strokeOpacity={isOnline ? '0.9' : '0.5'}
                />
                <polygon
                  points={innerOct}
                  fill={isOnline ? pad.bgTint : 'rgba(15, 23, 42, 0.7)'}
                  stroke={isOnline ? pad.accentHex : '#475569'}
                  strokeWidth="1"
                  strokeOpacity={isOnline ? '0.55' : '0.3'}
                />

                <circle
                  cx={pad.cx}
                  cy={pad.cy - 3}
                  r="22"
                  fill={`url(#orb-glow-${pad.id})`}
                  opacity={isOnline ? '0.9' : '0.3'}
                />
                <g opacity={isOnline ? '0.95' : '0.4'}>
                  {MINI_ORB_EDGES.map(([a, b], idx) => {
                    const [x1, y1] = MINI_ORB_NODES[a];
                    const [x2, y2] = MINI_ORB_NODES[b];
                    return (
                      <line
                        key={`${pad.id}-edge-${idx}`}
                        x1={pad.cx + x1}
                        y1={pad.cy - 3 + y1}
                        x2={pad.cx + x2}
                        y2={pad.cy - 3 + y2}
                        stroke={isOnline ? pad.accentHex : '#64748B'}
                        strokeWidth="0.95"
                        strokeOpacity="0.72"
                      />
                    );
                  })}
                  {MINI_ORB_NODES.map(([nx, ny], idx) => (
                    <circle
                      key={`${pad.id}-n-${idx}`}
                      cx={pad.cx + nx}
                      cy={pad.cy - 3 + ny}
                      r={idx % 3 === 0 ? 1.8 : 1.3}
                      fill={isOnline ? '#F8FAFC' : '#94A3B8'}
                    />
                  ))}
                </g>

                <line
                  x1={pad.cx}
                  y1={pad.cy - 20}
                  x2={pad.cx}
                  y2={hexY + 15}
                  stroke={isOnline ? pad.accentHex : '#64748B'}
                  strokeWidth="1"
                  strokeOpacity="0.55"
                />
                <polygon
                  points={getHexBadgePoints(pad.cx, hexY, 16)}
                  fill="#051128"
                  fillOpacity="0.94"
                  stroke={isOnline ? pad.accentHex : '#64748B'}
                  strokeWidth="1.5"
                  filter={isOnline ? 'url(#holo-cyan-glow)' : undefined}
                />
                {renderHexGlyph(
                  pad.glyph,
                  pad.cx,
                  hexY,
                  isOnline ? pad.accentHex : '#94A3B8',
                )}

                <g transform={`translate(${pad.cx}, ${pad.cy + 41})`}>
                  <rect
                    x="-54"
                    y="-10"
                    width="108"
                    height="20"
                    rx="10"
                    fill="#040D1F"
                    fillOpacity="0.92"
                    stroke={isSelected ? pad.accentHex : 'rgba(148, 163, 184, 0.28)'}
                    strokeWidth={isSelected ? '1.4' : '1'}
                  />
                  <circle
                    cx="-40"
                    cy="0"
                    r="3"
                    fill={
                      isTesting
                        ? '#FBBF24'
                        : entry.status === 'active' || pad.isInformational
                          ? '#34D399'
                          : isOnline
                            ? pad.accentHex
                            : '#64748B'
                    }
                  />
                  <text
                    x="5"
                    y="3.5"
                    textAnchor="middle"
                    fill={isOnline ? '#F1F5F9' : '#94A3B8'}
                    fontSize="9.8"
                    fontWeight="700"
                    letterSpacing="0.03em"
                  >
                    {pad.shortName}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>

        {/* Compact Mobile HUD Strip */}
        <div className="grid grid-cols-2 gap-2 border-t border-cyan-400/15 bg-[#040D20]/90 px-3 py-2.5 sm:hidden">
          <div className="rounded-xl border border-cyan-400/20 bg-[#06142E]/80 p-2">
            <div className="text-[9px] font-bold uppercase tracking-[0.12em] text-cyan-300">
              Routing Strategy
            </div>
            <div className="mt-1 text-[11px] font-semibold text-cyan-50">{routingModeLabel}</div>
            <div className="truncate text-[10px] text-slate-400">
              {activeModelLabel || `${reasoningLabel} · Groq → Gemini → Mistral`}
            </div>
          </div>
          <div className="rounded-xl border border-cyan-400/20 bg-[#06142E]/80 p-2">
            <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-[0.12em] text-cyan-300">
              <span>Engine Matrix</span>
              <span className="tabular-nums text-cyan-100">{configuredCoreCount}/4</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {matrixItems.map((item) => (
                <span
                  key={`m-${item.id}`}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold"
                  style={{
                    backgroundColor: item.online
                      ? `${item.accent}22`
                      : 'rgba(30,41,59,0.75)',
                    color: item.online ? item.accent : '#94A3B8',
                  }}
                >
                  {item.label.split(' ')[0]}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Selected Engine Live Inspector & Connection Tester */}
      <div className="border-t border-cyan-400/20 bg-[#050E22]/95 px-4 py-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: selectedIsOnline ? selectedAccent : '#64748B',
                  boxShadow: selectedIsOnline ? `0 0 10px ${selectedAccent}` : 'none',
                }}
              />
              <span className="text-[13px] font-bold text-white">{selectedEntry.name}</span>
              <span
                className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  borderColor: selectedIsOnline ? `${selectedAccent}55` : 'rgba(148,163,184,0.3)',
                  backgroundColor: selectedIsOnline
                    ? `${selectedAccent}1F`
                    : 'rgba(30,41,59,0.7)',
                  color: selectedIsOnline ? selectedAccent : '#CBD5E1',
                }}
              >
                {selectedStatus.tone === 'online' || selectedStatus.tone === 'ready' ? (
                  <>
                    <CheckCircle2 size={10} />
                    {selectedStatus.label}
                  </>
                ) : selectedStatus.tone === 'warn' || selectedStatus.tone === 'error' ? (
                  <>
                    <AlertCircle size={10} />
                    {selectedStatus.label}
                  </>
                ) : (
                  <>
                    <KeyRound size={10} />
                    {selectedStatus.label}
                  </>
                )}
              </span>
              {selectedEntry.supportsVision && (
                <span className="inline-flex items-center gap-1 rounded-md border border-teal-400/35 bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-teal-200">
                  <Eye size={10} />
                  Vision Ready
                </span>
              )}
              {selectedEntry.lastLatencyMs !== null && (
                <span className="rounded-md border border-slate-700 bg-slate-900/90 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-cyan-200">
                  {selectedEntry.lastLatencyMs}ms
                </span>
              )}
            </div>

            <p className="text-[11.5px] text-slate-300">
              {selectedEntry.engineRoleLabel || selectedEntry.role}
            </p>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-400">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-cyan-200/90">
                <ShieldCheck size={11} className="text-cyan-400 shrink-0" />
                {selectedEntry.envHint}
              </span>
              {selectedEntry.lastTestMessage && !selectedIsInformational && (
                <span className="truncate text-slate-300">{selectedEntry.lastTestMessage}</span>
              )}
            </div>

            {selectedEntry.lastError && !selectedIsInformational && (
              <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                {selectedEntry.lastError}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {selectedIsInformational ? (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-200">
                <ImageIcon size={12} />
                Free Diffusion Active
              </span>
            ) : (
              <button
                type="button"
                data-testid={`test-provider-${selectedEntry.id}`}
                onClick={() => onTestProvider(selectedEntry.id)}
                disabled={selectedIsTesting || testingAllProviders || loadingProviders}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-3 py-1.5 text-[11.5px] font-semibold text-cyan-50 transition hover:bg-cyan-500/30 disabled:opacity-50 cursor-pointer"
              >
                {selectedIsTesting ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Sparkles size={12} className="text-cyan-300" />
                )}
                <span>Test Connection</span>
              </button>
            )}
          </div>
        </div>

        {/* Quick-Select Engine Status Bar */}
        <div
          data-testid="provider-health-grid"
          className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-5"
        >
          {matrixItems.map((item) => {
            const isSelected = selectedId === item.id;
            return (
              <button
                key={`chip-${item.id}`}
                type="button"
                data-testid={`provider-status-${item.id}`}
                onClick={() => setSelectedId(item.id)}
                className="flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-left transition cursor-pointer"
                style={{
                  borderColor: isSelected
                    ? item.accent
                    : item.online
                      ? `${item.accent}38`
                      : 'rgba(51, 65, 85, 0.7)',
                  backgroundColor: isSelected
                    ? `${item.accent}22`
                    : 'rgba(10, 22, 46, 0.72)',
                }}
              >
                <span className="truncate text-[10px] font-semibold text-slate-100">
                  {item.label}
                </span>
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: item.verified
                      ? '#34D399'
                      : item.online
                        ? item.accent
                        : '#64748B',
                    boxShadow: item.online ? `0 0 8px ${item.accent}` : 'none',
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
