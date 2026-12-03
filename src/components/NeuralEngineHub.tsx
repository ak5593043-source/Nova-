import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  Cpu,
  Eye,
  GitBranch,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sigma,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { CharacterId } from '../types/character.ts';
import { CHARACTER_PROFILES } from '../types/character.ts';
import { getCharacterPortraitUrl } from './character/characterAssets.ts';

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
  activeCharacter?: CharacterId;
  theme?: 'light' | 'dark';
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
      return { label: 'Configured (Untested)', shortTag: 'Ready', tone: 'ready' };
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

interface SideEngineConfig {
  id: NodeId;
  shortLabel: string;
  fullName: string;
  accentHex: string;
  accentHexLight: string;
  glowHex: string;
  icon: typeof Zap;
  startY: number;
  endY: number;
  elbowX: number;
  pulseDur: string;
  isInformational?: boolean;
}

const SIDE_ENGINES: SideEngineConfig[] = [
  {
    id: 'groq',
    shortLabel: 'GROQ #1',
    fullName: 'Groq Master',
    accentHex: '#22D3EE',
    accentHexLight: '#0284C7',
    glowHex: '#67E8F9',
    icon: Zap,
    startY: 31,
    endY: 112,
    elbowX: 22,
    pulseDur: '2.1s',
  },
  {
    id: 'gemini',
    shortLabel: 'GEMINI',
    fullName: 'Google Gemini',
    accentHex: '#38BDF8',
    accentHexLight: '#2563EB',
    glowHex: '#7DD3FC',
    icon: Code2,
    startY: 93,
    endY: 134,
    elbowX: 30,
    pulseDur: '2.4s',
  },
  {
    id: 'mistral',
    shortLabel: 'MISTRAL AI',
    fullName: 'Mistral AI',
    accentHex: '#A855F7',
    accentHexLight: '#7C3AED',
    glowHex: '#D8B4FE',
    icon: Search,
    startY: 155,
    endY: 155,
    elbowX: 36,
    pulseDur: '2.2s',
  },
  {
    id: 'pollinations',
    shortLabel: 'POLLINATIONS',
    fullName: 'Pollinations AI',
    accentHex: '#2DD4BF',
    accentHexLight: '#0D9488',
    glowHex: '#99F6E4',
    icon: Sigma,
    startY: 217,
    endY: 176,
    elbowX: 30,
    pulseDur: '2.6s',
  },
  {
    id: 'aihorde',
    shortLabel: 'AI HORDE',
    fullName: 'AI Horde Image',
    accentHex: '#F59E0B',
    accentHexLight: '#D97706',
    glowHex: '#FDE68A',
    icon: ImageIcon,
    startY: 279,
    endY: 198,
    elbowX: 22,
    pulseDur: '2.9s',
    isInformational: true,
  },
];

/**
 * Borderless, Surface-Connected Stonic Neural Control Center:
 * - Zero rectangular outer boxes, zero side borders, zero corner brackets.
 * - 5 side AI engines feed live animated PCB circuit traces directly into the open
 *   floating Ethereal Companion Core, blending seamlessly in both Dark & Light modes.
 */
export const NeuralEngineHub: React.FC<NeuralEngineHubProps> = ({
  providers,
  loadingProviders,
  testingProviders,
  testingAllProviders,
  routingMode = 'auto',
  reasoningMode = 'balanced',
  activeModelLabel,
  activeCharacter = 'jarvis-female',
  theme = 'dark',
  reducedMotion = false,
  onTestProvider,
  onTestAllProviders,
  onRefresh,
}) => {
  const [selectedId, setSelectedId] = useState<NodeId>('groq');

  const isDark = theme === 'dark';
  const charProfile = CHARACTER_PROFILES[activeCharacter];
  const portraitUrl = getCharacterPortraitUrl(activeCharacter);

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

  const coreEngineIds: NodeId[] = ['groq', 'gemini', 'mistral', 'pollinations'];
  const configuredCoreCount = coreEngineIds.filter((id) => getEntry(id).configured).length;
  const verifiedCoreCount = coreEngineIds.filter((id) => getEntry(id).status === 'active').length;

  const selectedConfig = SIDE_ENGINES.find((e) => e.id === selectedId) || SIDE_ENGINES[0];
  const selectedEntry = getEntry(selectedId);
  const selectedIsInformational = Boolean(selectedConfig.isInformational);
  const selectedIsOnline = isEngineEnergized(selectedEntry, selectedIsInformational);
  const selectedStatus = getStatusDisplay(selectedEntry, selectedIsInformational);
  const selectedIsTesting = Boolean(testingProviders[selectedId]);
  const selectedAccent = isDark ? selectedConfig.accentHex : selectedConfig.accentHexLight;

  const matrixItems = SIDE_ENGINES.map((engine) => {
    const entry = getEntry(engine.id);
    const statusInfo = getStatusDisplay(entry, engine.isInformational);
    return {
      id: engine.id,
      label: engine.shortLabel,
      accent: isDark ? engine.accentHex : engine.accentHexLight,
      online: isEngineEnergized(entry, engine.isInformational),
      verified: engine.isInformational ? true : entry.status === 'active',
      shortTag: statusInfo.shortTag,
      latencyMs: entry.lastLatencyMs,
      informational: engine.isInformational,
    };
  });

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
      className="relative bg-transparent text-[#0F172A] dark:text-slate-100"
    >
      {/* Top Open Command Header (no box walls) */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-black/[0.07] dark:border-white/[0.08]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-500/15 dark:bg-cyan-500/15 text-sky-600 dark:text-cyan-300">
            <Cpu size={16} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h4 className="truncate text-[13px] font-bold tracking-wide text-[#0F172A] dark:text-cyan-50">
                {charProfile.name} Neural Control Center
              </h4>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-sky-500/12 dark:bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-sky-700 dark:text-cyan-200">
                {verifiedCoreCount > 0
                  ? `${verifiedCoreCount} Verified · ${configuredCoreCount}/4 Set`
                  : `${configuredCoreCount}/4 Configured`}
              </span>
            </div>
            <p className="truncate text-[11px] text-[#64748B] dark:text-slate-400">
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
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-sky-500/12 hover:bg-sky-500/20 dark:bg-cyan-500/15 dark:hover:bg-cyan-500/25 px-3 py-1.5 text-[11px] font-semibold text-sky-700 dark:text-cyan-100 transition disabled:opacity-50 cursor-pointer"
          >
            {testingAllProviders ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Zap size={12} className="text-sky-600 dark:text-cyan-300" />
            )}
            <span>Test All</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loadingProviders}
            title="Refresh Engine Status"
            aria-label="Refresh Engine Status"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black/[0.05] hover:bg-black/[0.09] dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-[#52525B] dark:text-slate-300 transition disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={12} className={loadingProviders ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* BORDERLESS STONIC SIDE-ENGINE CIRCUIT STAGE */}
      <div className="relative py-4">
        {/* Soft Ambient Companion Mist (zero edges) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-all duration-700"
          style={{
            background: isDark
              ? `radial-gradient(ellipse 46% 62% at 74% 50%, ${charProfile.primaryColor}20, transparent 70%), radial-gradient(ellipse 32% 54% at 18% 50%, ${selectedAccent}14, transparent 72%)`
              : `radial-gradient(ellipse 46% 62% at 74% 50%, rgba(14,165,233,0.12), transparent 70%), radial-gradient(ellipse 32% 54% at 18% 50%, ${selectedAccent}10, transparent 72%)`,
          }}
        />

        {/* Side-by-Side Stonic Circuit Topology (Open, borderless, works on Phone & Desktop) */}
        <div className="relative z-10 flex items-center justify-between gap-0">
          {/* LEFT COLUMN: 5 Borderless Side Engine Nodes */}
          <div className="flex flex-col justify-between gap-2 w-[132px] sm:w-[196px] h-[310px] shrink-0 py-1">
            {SIDE_ENGINES.map((engine) => {
              const Icon = engine.icon;
              const entry = getEntry(engine.id);
              const isOnline = isEngineEnergized(entry, engine.isInformational);
              const isTesting = Boolean(testingProviders[engine.id]);
              const isSelected = selectedId === engine.id;
              const statusInfo = getStatusDisplay(entry, engine.isInformational);
              const accent = isDark ? engine.accentHex : engine.accentHexLight;

              return (
                <button
                  key={engine.id}
                  type="button"
                  data-testid={`hub-node-${engine.id}`}
                  aria-label={`Inspect ${engine.fullName}`}
                  onClick={() => setSelectedId(engine.id)}
                  className="group relative flex h-[54px] items-center justify-between gap-1.5 sm:gap-2 rounded-xl px-2 sm:px-3 text-left transition-all duration-200 cursor-pointer"
                  style={{
                    backgroundColor: isSelected
                      ? `${accent}1A`
                      : isDark
                        ? 'rgba(255, 255, 255, 0.03)'
                        : 'rgba(15, 23, 42, 0.035)',
                  }}
                >
                  <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
                    <span
                      className="flex h-6 w-6 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-full transition-transform group-hover:scale-105"
                      style={{
                        backgroundColor: isOnline
                          ? `${accent}1C`
                          : isDark
                            ? 'rgba(255, 255, 255, 0.06)'
                            : 'rgba(15, 23, 42, 0.06)',
                        color: isOnline ? accent : '#64748B',
                      }}
                    >
                      {isTesting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Icon className="h-3.5 w-3.5" />
                      )}
                    </span>

                    <div className="min-w-0">
                      <div className="truncate text-[9.5px] sm:text-[11px] font-bold tracking-[0.1em] text-[#0F172A] dark:text-slate-100">
                        {engine.shortLabel}
                      </div>
                      <div className="truncate text-[9px] font-medium text-[#64748B] dark:text-slate-400">
                        {isTesting
                          ? 'Testing...'
                          : entry.lastLatencyMs !== null
                            ? `${entry.lastLatencyMs}ms · Live`
                            : statusInfo.shortTag}
                      </div>
                    </div>
                  </div>

                  {/* Glowing Right-Edge Circuit Connector Dot */}
                  <span
                    className="h-2 w-2 sm:h-2.5 sm:w-2.5 shrink-0 rounded-full transition-transform group-hover:scale-125"
                    style={{
                      backgroundColor: isTesting
                        ? '#F59E0B'
                        : isOnline
                          ? accent
                          : '#94A3B8',
                      boxShadow: isOnline
                        ? `0 0 ${isSelected ? '12px' : '7px'} ${accent}`
                        : 'none',
                    }}
                  />
                </button>
              );
            })}
          </div>

          {/* CENTER BRIDGE: Animated Glowing Stonic PCB Circuit Traces */}
          <div
            aria-hidden="true"
            className="flex items-center w-[42px] sm:w-[92px] h-[310px] shrink-0 -mx-0.5 pointer-events-none"
          >
            <svg
              viewBox="0 0 92 310"
              preserveAspectRatio="none"
              className="h-full w-full overflow-visible"
              fill="none"
            >
              <defs>
                <filter id="stonic-trace-glow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="2.4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {SIDE_ENGINES.map((engine) => {
                const entry = getEntry(engine.id);
                const isOnline = isEngineEnergized(entry, engine.isInformational);
                const isSelected = selectedId === engine.id;
                const accent = isDark ? engine.accentHex : engine.accentHexLight;
                const glow = isDark ? engine.glowHex : engine.accentHex;
                const d = `M 0 ${engine.startY} L ${engine.elbowX} ${engine.startY} L ${92 - 22} ${engine.endY} L 92 ${engine.endY}`;

                return (
                  <g key={`trace-${engine.id}`}>
                    <path
                      d={d}
                      stroke={isOnline ? accent : '#94A3B8'}
                      strokeWidth={isSelected ? '5' : '3'}
                      strokeOpacity={isOnline ? (isSelected ? 0.28 : 0.14) : 0.08}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={d}
                      stroke={isOnline ? accent : '#94A3B8'}
                      strokeWidth={isSelected ? '2.1' : '1.4'}
                      strokeOpacity={isOnline ? 0.85 : 0.35}
                      strokeDasharray={isOnline ? undefined : '4 5'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {isOnline && !reducedMotion && (
                      <>
                        <path
                          d={d}
                          stroke={glow}
                          strokeWidth={isSelected ? '2.3' : '1.7'}
                          strokeOpacity={isSelected ? 0.95 : 0.72}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="stonic-circuit-dash"
                        />
                        <circle
                          r={isSelected ? '3.3' : '2.4'}
                          fill={glow}
                          filter="url(#stonic-trace-glow)"
                        >
                          <animateMotion
                            dur={isSelected ? '1.35s' : engine.pulseDur}
                            repeatCount="indefinite"
                            path={d}
                          />
                        </circle>
                      </>
                    )}
                    <circle
                      cx="91"
                      cy={engine.endY}
                      r={isSelected ? '2.8' : '2'}
                      fill={isOnline ? glow : '#94A3B8'}
                      opacity={isOnline ? 0.95 : 0.45}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* RIGHT COLUMN: Open Floating Ethereal Companion Core (ZERO box, ZERO border, Light & Dark adaptive) */}
          <div className="relative flex-1 min-w-0 h-[310px] flex flex-col justify-between bg-transparent">
            {/* Top Live Routing Badge */}
            <div className="relative z-10 flex items-center justify-between gap-1.5 px-2 pt-1">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.06] px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.12em] text-[#0F172A] dark:text-cyan-200">
                <span
                  className="h-1.5 w-1.5 rounded-full animate-pulse"
                  style={{
                    backgroundColor: selectedAccent,
                    boxShadow: `0 0 8px ${selectedAccent}`,
                  }}
                />
                {charProfile.name} Core
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-black/[0.05] dark:bg-white/[0.06] px-2.5 py-0.5 text-[9.5px] font-semibold text-[#475569] dark:text-slate-300">
                <GitBranch size={9} className="text-sky-600 dark:text-cyan-300" />
                {routingModeLabel}
              </span>
            </div>

            {/* Detailed Ethereal Portrait Floating Seamlessly on Surface */}
            <div className="relative z-10 flex h-[222px] items-center justify-center px-1">
              <div
                className="relative h-[206px] w-[206px] sm:h-[222px] sm:w-[222px] flex items-center justify-center"
                style={{
                  animation: reducedMotion ? 'none' : 'novaFloatCore 5.8s ease-in-out infinite',
                }}
              >
                <img
                  src={portraitUrl}
                  alt={`${charProfile.name} Ethereal Neural Core`}
                  className="h-full w-full object-contain select-none pointer-events-none"
                  style={{
                    mixBlendMode: isDark ? 'screen' : 'multiply',
                    maskImage:
                      'radial-gradient(circle at 50% 48%, rgba(0,0,0,1) 50%, rgba(0,0,0,0.52) 72%, rgba(0,0,0,0) 94%)',
                    WebkitMaskImage:
                      'radial-gradient(circle at 50% 48%, rgba(0,0,0,1) 50%, rgba(0,0,0,0.52) 72%, rgba(0,0,0,0) 94%)',
                    filter: isDark
                      ? `drop-shadow(0 0 18px ${selectedAccent}44) brightness(1.06) contrast(1.06)`
                      : `invert(1) hue-rotate(185deg) saturate(1.38) contrast(1.06) drop-shadow(0 0 12px ${selectedAccent}30)`,
                  }}
                />
              </div>
            </div>

            {/* Bottom Live Telemetry Line (Open & Borderless) */}
            <div className="relative z-10 px-2 pb-1">
              <div className="flex items-center justify-between gap-2 rounded-full bg-black/[0.04] dark:bg-white/[0.05] px-3 py-1.5">
                <div className="min-w-0">
                  <div className="truncate text-[10px] font-semibold text-[#0F172A] dark:text-cyan-100">
                    {activeModelLabel || `${routingModeLabel} · ${reasoningLabel}`}
                  </div>
                  <div className="truncate text-[9px] text-[#64748B] dark:text-slate-400">
                    {selectedConfig.shortLabel} → {charProfile.name} Neural Link
                  </div>
                </div>
                <span
                  className="shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider"
                  style={{
                    backgroundColor: `${selectedAccent}1F`,
                    color: selectedAccent,
                  }}
                >
                  {reasoningLabel}
                </span>
              </div>
            </div>
          </div>
        </div>

        <style>{`
          @keyframes novaFloatCore {
            0%, 100% { transform: translateY(0px) scale(1); }
            50% { transform: translateY(-5px) scale(1.022); }
          }
        `}</style>
      </div>

      {/* Selected Engine Live Inspector & Connection Tester (Horizontal hairline only, zero side walls) */}
      <div className="border-t border-black/[0.07] dark:border-white/[0.08] pt-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: selectedIsOnline ? selectedAccent : '#94A3B8',
                  boxShadow: selectedIsOnline ? `0 0 10px ${selectedAccent}` : 'none',
                }}
              />
              <span className="text-[13px] font-bold text-[#0F172A] dark:text-white">
                {selectedEntry.name}
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: selectedIsOnline
                    ? `${selectedAccent}1C`
                    : isDark
                      ? 'rgba(255,255,255,0.06)'
                      : 'rgba(15,23,42,0.06)',
                  color: selectedIsOnline ? selectedAccent : isDark ? '#CBD5E1' : '#475569',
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
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:text-teal-200">
                  <Eye size={10} />
                  Vision Ready
                </span>
              )}
              {selectedEntry.lastLatencyMs !== null && (
                <span className="rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-sky-700 dark:text-cyan-200">
                  {selectedEntry.lastLatencyMs}ms
                </span>
              )}
            </div>

            <p className="text-[11.5px] text-[#475569] dark:text-slate-300">
              {selectedEntry.engineRoleLabel || selectedEntry.role}
            </p>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[#64748B] dark:text-slate-400">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-sky-700 dark:text-cyan-200/90">
                <ShieldCheck size={11} className="text-sky-600 dark:text-cyan-400 shrink-0" />
                {selectedEntry.envHint}
              </span>
              {selectedEntry.lastTestMessage && !selectedIsInformational && (
                <span className="truncate text-[#475569] dark:text-slate-300">
                  {selectedEntry.lastTestMessage}
                </span>
              )}
            </div>

            {selectedEntry.lastError && !selectedIsInformational && (
              <div className="rounded-xl bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-200">
                {selectedEntry.lastError}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {selectedIsInformational ? (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-200">
                <ImageIcon size={12} />
                Free Diffusion Active
              </span>
            ) : (
              <button
                type="button"
                data-testid={`test-provider-${selectedEntry.id}`}
                onClick={() => onTestProvider(selectedEntry.id)}
                disabled={selectedIsTesting || testingAllProviders || loadingProviders}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-sky-500/15 hover:bg-sky-500/25 dark:bg-cyan-500/20 dark:hover:bg-cyan-500/30 px-3.5 py-1.5 text-[11.5px] font-semibold text-sky-700 dark:text-cyan-50 transition disabled:opacity-50 cursor-pointer"
              >
                {selectedIsTesting ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Sparkles size={12} className="text-sky-600 dark:text-cyan-300" />
                )}
                <span>Test Connection</span>
              </button>
            )}
          </div>
        </div>

        {/* Quick-Select Engine Status Bar (Borderless soft surface pills) */}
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
                className="flex items-center justify-between gap-1.5 rounded-full px-2.5 py-1.5 text-left transition cursor-pointer"
                style={{
                  backgroundColor: isSelected
                    ? `${item.accent}22`
                    : isDark
                      ? 'rgba(255, 255, 255, 0.045)'
                      : 'rgba(15, 23, 42, 0.045)',
                }}
              >
                <span className="truncate text-[10px] font-semibold text-[#0F172A] dark:text-slate-100">
                  {item.label}
                </span>
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: item.verified
                      ? '#10B981'
                      : item.online
                        ? item.accent
                        : '#94A3B8',
                    boxShadow: item.online
                      ? `0 0 8px ${item.verified ? '#10B981' : item.accent}`
                      : 'none',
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
