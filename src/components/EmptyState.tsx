import React, { useState } from 'react';
import {
  Brain,
  BookOpen,
  Users,
  Heart,
  Mic,
  Globe,
  Image as ImageIcon,
  Sparkles,
  Check,
  X,
} from 'lucide-react';
import type {
  CharacterAnimationState,
  CharacterEmotion,
  CharacterId,
  LipSyncFrame,
} from '../types/character.ts';
import { CHARACTER_PROFILES, getCharacterEmotionConfig } from '../types/character.ts';
import { ANIMATION_STATE_LABELS } from '../utils/characterAnimationStateMachine.ts';
import { LivingCharacterCanvas } from './character/LivingCharacterCanvas.tsx';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';
import type { AppMode } from '../types/chat.ts';

interface EmptyStateProps {
  appMode?: AppMode;
  emotionalMode?: boolean;
  userFirstName?: string | null;
  characterId?: CharacterId;
  animationState?: CharacterAnimationState;
  emotion?: CharacterEmotion;
  selectedEmotion?: CharacterEmotion;
  getAudioLevel?: () => number;
  getLipSyncFrame?: () => LipSyncFrame;
  theme?: 'light' | 'dark';
  isWebSearchActive?: boolean;
  isThinkingMode?: boolean;
  isImageGenActive?: boolean;
  onToggleWebSearch?: () => void;
  onToggleThinkingMode?: () => void;
  onToggleImageGen?: () => void;
  onSwitchCharacter?: (next: CharacterId) => void;
  onSelectEmotion?: (nextEmotion: CharacterEmotion) => void;
  onStartVoiceTalk?: () => void;
  onOpenMemory?: () => void;
  onQuickPrompt?: (prompt: string) => void;
}

const EMOTION_MOOD_OPTIONS: Array<{
  id: CharacterEmotion;
  titleHi: string;
  femaleHint: string;
  maleHint: string;
}> = [
  {
    id: 'empathetic',
    titleHi: 'Caring & Dil Se',
    femaleHint: 'Deeply affectionate, soft & comforting',
    maleHint: 'Loyal, reassuring & understanding',
  },
  {
    id: 'happy',
    titleHi: 'Happy & Playful',
    femaleHint: 'Cheerful, sweet & warm smiles',
    maleHint: 'Upbeat, friendly banter & joy',
  },
  {
    id: 'calm',
    titleHi: 'Calm & Soulful',
    femaleHint: 'Serene, peaceful & gentle sukoon',
    maleHint: 'Grounded, steady & relaxed',
  },
  {
    id: 'curious',
    titleHi: 'Curious & Warm',
    femaleHint: 'Thoughtful wonder & deep listening',
    maleHint: 'Attentive, sharp & engaging',
  },
  {
    id: 'focused',
    titleHi: 'Wise & Protective',
    femaleHint: 'Perceptive, supportive & strong',
    maleHint: 'Protective mentor & clear focus',
  },
  {
    id: 'excited',
    titleHi: 'Excited & Josh',
    femaleHint: 'Sparkling enthusiasm & celebration',
    maleHint: 'High energy, proud & motivating',
  },
];

/**
 * Borderless, Surface-Connected Ethereal Companion Stage:
 * - Zero rectangular boxes, zero card walls, zero side lines.
 * - The 2.5D living ethereal portrait floats directly on the page surface and adapts
 *   seamlessly to both Dark Mode (#030912) and Light Mode (#FAFAF9).
 * - Stonic glowing circuit traces flow straight from the borderless HUD nodes into the open portrait.
 */
export const EmptyState: React.FC<EmptyStateProps> = ({
  appMode = 'chat',
  emotionalMode = true,
  userFirstName,
  characterId = 'jarvis-female',
  animationState = 'IDLE',
  emotion = 'empathetic',
  selectedEmotion,
  getAudioLevel,
  getLipSyncFrame,
  theme = 'dark',
  isWebSearchActive = false,
  isThinkingMode = false,
  isImageGenActive = false,
  onToggleWebSearch,
  onToggleThinkingMode,
  onToggleImageGen,
  onSwitchCharacter,
  onSelectEmotion,
  onStartVoiceTalk,
  onOpenMemory,
}) => {
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [emotionOpen, setEmotionOpen] = useState(false);

  const isDark = theme === 'dark';
  const profile = CHARACTER_PROFILES[characterId];
  const activeMoodId = selectedEmotion || emotion;
  const emoCfg = getCharacterEmotionConfig(characterId, emotion);
  const nextCharId: CharacterId = characterId === 'jarvis-male' ? 'jarvis-female' : 'jarvis-male';
  const liveStateLabel =
    animationState === 'IDLE' || animationState === 'IDLE_RETURN'
      ? emoCfg.label
      : ANIMATION_STATE_LABELS[animationState].label;

  const activeSkillsCount =
    (isWebSearchActive ? 1 : 0) + (isThinkingMode ? 1 : 0) + (isImageGenActive ? 1 : 0);

  const circuitNodes = [
    {
      id: 'memory',
      label: 'MEMORY',
      shortLabel: 'Memory',
      color: isDark ? '#22D3EE' : '#0284C7',
      icon: Brain,
      badge: undefined as string | undefined,
      isOpen: false,
      onClick: () => {
        triggerHaptic(HAPTIC_PATTERNS.sendOrb);
        onOpenMemory?.();
      },
    },
    {
      id: 'skills',
      label: 'SKILLS',
      shortLabel: 'Skills',
      color: isDark ? '#34D399' : '#059669',
      icon: BookOpen,
      badge: activeSkillsCount > 0 ? String(activeSkillsCount) : undefined,
      isOpen: skillsOpen,
      onClick: () => {
        triggerHaptic(HAPTIC_PATTERNS.sendOrb);
        setEmotionOpen(false);
        setSkillsOpen((prev) => !prev);
      },
    },
    {
      id: 'character',
      label: 'CHARACTER',
      shortLabel: characterId === 'jarvis-male' ? 'NOVA' : 'Jarvis',
      color: isDark ? '#FB7185' : '#E11D48',
      icon: Users,
      badge: undefined as string | undefined,
      isOpen: false,
      onClick: () => {
        triggerHaptic(HAPTIC_PATTERNS.sendOrb);
        onSwitchCharacter?.(nextCharId);
      },
    },
    {
      id: 'emotion',
      label: 'EMOTION',
      shortLabel: emoCfg.label.split(' ')[0],
      color: isDark ? '#E879F9' : '#A21CAF',
      icon: Heart,
      badge: emotionalMode ? 'ON' : undefined,
      isOpen: emotionOpen,
      onClick: () => {
        triggerHaptic(HAPTIC_PATTERNS.sendOrb);
        setSkillsOpen(false);
        setEmotionOpen((prev) => !prev);
      },
    },
  ];

  // CHAT MODE: Ultra-clean canvas — ONLY the ethereal fog character (Female NOVA / Male Jarvis) seamlessly melted into the top of the main interface
  if (appMode === 'chat') {
    return (
      <div
        data-testid="nova-empty-state-chat"
        className="relative flex flex-1 flex-col items-center justify-start px-4 pt-0 sm:pt-2 pb-4 select-none overflow-hidden"
      >
        {/* Subtle seamless atmospheric glow connecting the figure to the entire main canvas */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 -z-10 transition-all duration-700"
          style={{
            background: isDark
              ? `radial-gradient(ellipse 62% 38% at 50% 22%, ${emoCfg.primaryHex}1e 0%, ${emoCfg.secondaryHex}0a 44%, transparent 76%)`
              : `radial-gradient(ellipse 62% 38% at 50% 22%, ${emoCfg.primaryHex}14 0%, rgba(14,165,233,0.05) 45%, transparent 76%)`,
          }}
        />
        <div
          className="relative flex items-center justify-center w-[260px] h-[260px] sm:w-[320px] sm:h-[320px] -mt-2 cursor-pointer"
          onClick={() => {
            triggerHaptic(HAPTIC_PATTERNS.sendOrb);
            onSwitchCharacter?.(nextCharId);
          }}
          title="Tap to switch between NOVA (Female) and Jarvis (Male)"
        >
          <LivingCharacterCanvas
            characterId={characterId}
            animationState={animationState}
            emotion={emotion}
            theme={theme}
            getAudioLevel={getAudioLevel}
            getLipSyncFrame={getLipSyncFrame}
            className="w-full h-full"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="nova-empty-state"
      className="relative flex flex-1 flex-col items-center justify-center px-3.5 sm:px-6 pt-1 pb-4 select-none"
    >
      <div className="w-full max-w-[820px] space-y-4">
        {/* TOP OPEN HUD ROW: Borderless Circuit Nodes + Glowing Traces + Floating Ethereal Character */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-center gap-2 md:gap-0">
          {/* Desktop Left Circuit Node Stack (Zero boxes, zero side lines) */}
          <div className="hidden md:flex flex-col justify-between gap-2 w-[176px] shrink-0 py-2">
            {circuitNodes.map((node) => {
              const Icon = node.icon;
              return (
                <button
                  key={node.id}
                  type="button"
                  data-testid={`stonic-node-${node.id}`}
                  onClick={node.onClick}
                  className="stonic-node-card group flex items-center justify-between gap-2 rounded-full px-3 py-2.5 text-left cursor-pointer"
                  style={{
                    backgroundColor: node.isOpen ? `${node.color}16` : undefined,
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                      style={{
                        backgroundColor: `${node.color}18`,
                        color: node.color,
                      }}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-[11px] font-bold tracking-[0.16em] text-[#0F172A] dark:text-slate-100 truncate">
                      {node.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {node.badge && (
                      <span
                        className="rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                        style={{
                          backgroundColor: `${node.color}22`,
                          color: node.color,
                        }}
                      >
                        {node.badge}
                      </span>
                    )}
                    <span
                      className="h-2 w-2 rounded-full transition-transform group-hover:scale-125"
                      style={{
                        backgroundColor: node.color,
                        boxShadow: `0 0 8px ${node.color}`,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Desktop Glowing Animated SVG Circuit Traces flowing straight into the open portrait */}
          <div
            aria-hidden="true"
            className="hidden md:flex items-center w-[74px] h-[286px] shrink-0 -mx-0.5 pointer-events-none"
          >
            <svg viewBox="0 0 80 286" className="w-full h-full overflow-visible" fill="none">
              <path
                d="M 0 34 L 26 34 L 54 114 L 80 114"
                stroke={isDark ? '#22D3EE' : '#0284C7'}
                strokeWidth="1.5"
                strokeOpacity={isDark ? '0.45' : '0.35'}
              />
              <path
                d="M 0 34 L 26 34 L 54 114 L 80 114"
                stroke={isDark ? '#67E8F9' : '#0EA5E9'}
                strokeWidth="2"
                className="stonic-circuit-dash"
              />
              <path
                d="M 0 105 L 32 105 L 52 134 L 80 134"
                stroke={isDark ? '#34D399' : '#059669'}
                strokeWidth="1.5"
                strokeOpacity={isDark ? '0.45' : '0.35'}
              />
              <path
                d="M 0 105 L 32 105 L 52 134 L 80 134"
                stroke={isDark ? '#6EE7B7' : '#10B981'}
                strokeWidth="2"
                className="stonic-circuit-dash"
              />
              <path
                d="M 0 179 L 32 179 L 52 152 L 80 152"
                stroke={isDark ? '#FB7185' : '#E11D48'}
                strokeWidth="1.5"
                strokeOpacity={isDark ? '0.45' : '0.35'}
              />
              <path
                d="M 0 179 L 32 179 L 52 152 L 80 152"
                stroke={isDark ? '#FDA4AF' : '#F43F5E'}
                strokeWidth="2"
                className="stonic-circuit-dash"
              />
              <path
                d="M 0 250 L 26 250 L 54 172 L 80 172"
                stroke={isDark ? '#E879F9' : '#A21CAF'}
                strokeWidth="1.5"
                strokeOpacity={isDark ? '0.52' : '0.38'}
              />
              <path
                d="M 0 250 L 26 250 L 54 172 L 80 172"
                stroke={isDark ? '#F5D0FE' : '#C026D3'}
                strokeWidth="2"
                className="stonic-circuit-dash"
              />
            </svg>
          </div>

          {/* CENTER OPEN ETHEREAL CHARACTER STAGE (Completely borderless, blends into main surface) */}
          <div className="relative flex-1 min-h-[326px] sm:min-h-[364px] flex flex-col justify-between bg-transparent">
            {/* Soft Emotion-Synced Radial Mist (zero hard edges, adapts to Dark & Light mode) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 transition-all duration-700"
              style={{
                background: isDark
                  ? `radial-gradient(circle at 50% 48%, ${emoCfg.primaryHex}22 0%, ${emoCfg.secondaryHex}0c 42%, transparent 74%)`
                  : `radial-gradient(circle at 50% 48%, ${emoCfg.primaryHex}18 0%, rgba(14,165,233,0.08) 44%, transparent 74%)`,
              }}
            />

            {/* Top Floating Row: Emotion Status + Jarvis / NOVA Switch (no heavy boxes) */}
            <div className="relative z-10 flex items-center justify-between gap-2 px-1 pt-1">
              <button
                type="button"
                data-testid="character-emotion-badge"
                onClick={() => {
                  triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                  setSkillsOpen(false);
                  setEmotionOpen((prev) => !prev);
                }}
                title="Change emotional mood"
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition hover:opacity-90 cursor-pointer bg-black/[0.05] dark:bg-white/[0.06]"
                style={{
                  color: isDark ? emoCfg.sparkHex : '#0F172A',
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full animate-pulse"
                  style={{
                    backgroundColor: emoCfg.primaryHex,
                    boxShadow: `0 0 8px ${emoCfg.primaryHex}`,
                  }}
                />
                <span>{profile.name}</span>
                <span className="opacity-70">· {liveStateLabel}</span>
              </button>

              {onSwitchCharacter && (
                <div
                  data-testid="home-character-switcher"
                  className="inline-flex items-center rounded-full bg-black/[0.05] dark:bg-white/[0.06] p-0.5"
                >
                  <button
                    type="button"
                    data-testid="switch-character-male"
                    onClick={() => {
                      triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                      onSwitchCharacter('jarvis-male');
                    }}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
                      characterId === 'jarvis-male'
                        ? 'bg-[#0284C7] dark:bg-[#18B6E8] text-white dark:text-[#020617] shadow-[0_0_12px_rgba(24,182,232,0.4)]'
                        : 'text-[#52525B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    Jarvis
                  </button>
                  <button
                    type="button"
                    data-testid="switch-character-female"
                    onClick={() => {
                      triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                      onSwitchCharacter('jarvis-female');
                    }}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
                      characterId === 'jarvis-female'
                        ? 'bg-[#0E7490] dark:bg-[#5CE1E6] text-white dark:text-[#020617] shadow-[0_0_12px_rgba(92,225,230,0.4)]'
                        : 'text-[#52525B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    NOVA
                  </button>
                </div>
              )}
            </div>

            {/* Interactive 2.5D Living Ethereal Portrait Stage (True Transparent Dark & Light Adaptive) */}
            <div
              onClick={() => {
                if (onStartVoiceTalk) {
                  triggerHaptic(HAPTIC_PATTERNS.micStart);
                  onStartVoiceTalk();
                }
              }}
              role={onStartVoiceTalk ? 'button' : undefined}
              tabIndex={onStartVoiceTalk ? 0 : undefined}
              onKeyDown={(e) => {
                if (onStartVoiceTalk && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onStartVoiceTalk();
                }
              }}
              aria-label={`Open live voice channel with ${profile.name}`}
              className="relative z-10 h-[252px] sm:h-[284px] w-full cursor-pointer focus:outline-none -my-1"
            >
              <LivingCharacterCanvas
                characterId={characterId}
                animationState={animationState}
                emotion={emotion}
                theme={theme}
                getAudioLevel={getAudioLevel}
                getLipSyncFrame={getLipSyncFrame}
                className="h-full w-full"
              />
            </div>

            {/* Open Floating Voice Channel Trigger */}
            <div className="relative z-10 pt-1 pb-1 flex items-center justify-center">
              <button
                type="button"
                data-testid="home-start-voice-btn"
                onClick={() => {
                  triggerHaptic(HAPTIC_PATTERNS.micStart);
                  onStartVoiceTalk?.();
                }}
                className="flex w-full max-w-[310px] items-center justify-between gap-2 rounded-full bg-black/[0.045] hover:bg-black/[0.075] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] px-3.5 py-2 text-xs font-medium text-[#0F172A] dark:text-cyan-100 active:scale-[0.98] transition-all cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                    style={{
                      backgroundColor: `${emoCfg.primaryHex}22`,
                      color: isDark ? emoCfg.primaryHex : '#0284C7',
                    }}
                  >
                    <Mic className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate">
                    {userFirstName
                      ? `Talk to ${profile.name}, Sir...`
                      : `Talk to ${profile.name} live, Sir...`}
                  </span>
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-sky-600 dark:text-cyan-300 shrink-0">
                  Live
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* MOBILE CIRCUIT NODE BAR (Completely borderless open rail — horizontal hairlines only, zero boxes) */}
        <div className="grid grid-cols-4 gap-1 md:hidden border-t border-b border-black/[0.07] dark:border-white/[0.08] py-1.5">
          {circuitNodes.map((node) => {
            const Icon = node.icon;
            return (
              <button
                key={node.id}
                type="button"
                data-testid={`stonic-mobile-node-${node.id}`}
                onClick={node.onClick}
                className="stonic-node-card flex flex-col items-center justify-center gap-1 rounded-xl py-2 px-1 cursor-pointer"
                style={{
                  backgroundColor: node.isOpen ? `${node.color}18` : undefined,
                }}
              >
                <Icon className="h-4 w-4" style={{ color: node.color }} />
                <span className="text-[10px] font-semibold tracking-wider text-[#0F172A] dark:text-slate-200 truncate">
                  {node.shortLabel}
                </span>
              </button>
            );
          })}
        </div>

        {/* INLINE EMOTION MOOD TRAY (Surface-connected, zero side lines or outer box) */}
        {emotionOpen && (
          <div
            data-testid="stonic-emotion-tray"
            className="border-t border-black/[0.07] dark:border-white/[0.08] pt-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Heart className="h-3.5 w-3.5 text-fuchsia-500 dark:text-fuchsia-400 shrink-0" />
                <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#0F172A] dark:text-fuchsia-200 truncate">
                  {profile.name} Emotional Mood · Dil Se Baat
                </span>
              </div>
              <button
                type="button"
                onClick={() => setEmotionOpen(false)}
                aria-label="Close emotion tray"
                className="rounded-full p-1 text-[#71717A] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {EMOTION_MOOD_OPTIONS.map((item) => {
                const visual = getCharacterEmotionConfig(characterId, item.id);
                const isSelected = activeMoodId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`emotion-option-${item.id}`}
                    onClick={() => {
                      triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                      onSelectEmotion?.(item.id);
                    }}
                    className="flex flex-col items-start rounded-xl px-3 py-2 text-left transition-all cursor-pointer"
                    style={{
                      backgroundColor: isSelected
                        ? `${visual.primaryHex}22`
                        : isDark
                          ? 'rgba(255, 255, 255, 0.035)'
                          : 'rgba(15, 23, 42, 0.04)',
                    }}
                  >
                    <div className="flex w-full items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-white truncate">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{
                            backgroundColor: visual.primaryHex,
                            boxShadow: `0 0 8px ${visual.primaryHex}`,
                          }}
                        />
                        <span className="truncate">{item.titleHi}</span>
                      </span>
                      {isSelected && (
                        <Check
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: visual.primaryHex }}
                        />
                      )}
                    </div>
                    <span className="mt-0.5 text-[10.5px] text-[#64748B] dark:text-slate-300/80 line-clamp-1">
                      {characterId === 'jarvis-male' ? item.maleHint : item.femaleHint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* INLINE SKILLS QUICK TRAY (Surface-connected, zero outer box or side lines) */}
        {skillsOpen && (
          <div
            data-testid="stonic-skills-tray"
            className="border-t border-black/[0.07] dark:border-white/[0.08] pt-3 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleWebSearch?.()}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  isWebSearchActive
                    ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-200'
                    : 'bg-black/[0.04] dark:bg-white/[0.05] text-[#52525B] dark:text-slate-300 hover:bg-black/[0.07] dark:hover:bg-white/[0.08]'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Live Web Search</span>
                {isWebSearchActive && <Check className="h-3 w-3" />}
              </button>

              <button
                type="button"
                onClick={() => onToggleThinkingMode?.()}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  isThinkingMode
                    ? 'bg-cyan-500/18 text-cyan-700 dark:text-cyan-200'
                    : 'bg-black/[0.04] dark:bg-white/[0.05] text-[#52525B] dark:text-slate-300 hover:bg-black/[0.07] dark:hover:bg-white/[0.08]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Deep Thinking</span>
                {isThinkingMode && <Check className="h-3 w-3" />}
              </button>

              <button
                type="button"
                onClick={() => onToggleImageGen?.()}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  isImageGenActive
                    ? 'bg-fuchsia-500/18 text-fuchsia-700 dark:text-fuchsia-200'
                    : 'bg-black/[0.04] dark:bg-white/[0.05] text-[#52525B] dark:text-slate-300 hover:bg-black/[0.07] dark:hover:bg-white/[0.08]'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>Image Studio</span>
                {isImageGenActive && <Check className="h-3 w-3" />}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSkillsOpen(false)}
              aria-label="Close skills tray"
              className="rounded-full p-1 text-[#71717A] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
