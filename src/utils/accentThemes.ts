import { AccentColor } from '../types/chat.ts';

export interface AccentThemeMeta {
  id: AccentColor;
  name: string;
  isMixed?: boolean;
  mixLabel?: string;
  swatchLight: string;
  swatchDark: string;
  secondaryHex: string;
  tertiaryHex: string;
  gradientCss: string;
  orbPrimaryRgb: [number, number, number];
  orbSecondaryRgb: [number, number, number];
  orbHighlightHex: string;
  orbDeepHex: string;
}

export const ACCENT_THEMES: AccentThemeMeta[] = [
  {
    id: 'teal',
    name: 'Teal',
    swatchLight: '#0F766E',
    swatchDark: '#14B8A6',
    secondaryHex: '#34D399',
    tertiaryHex: '#22D3EE',
    gradientCss: 'linear-gradient(135deg, #14B8A6, #34D399)',
    orbPrimaryRgb: [20, 184, 166],
    orbSecondaryRgb: [52, 211, 153],
    orbHighlightHex: '#CCFBF1',
    orbDeepHex: '#0F4C5C',
  },
  {
    id: 'rose',
    name: 'Rose',
    swatchLight: '#BE123C',
    swatchDark: '#FB7185',
    secondaryHex: '#F472B6',
    tertiaryHex: '#FDA4AF',
    gradientCss: 'linear-gradient(135deg, #FB7185, #F472B6)',
    orbPrimaryRgb: [244, 63, 94],
    orbSecondaryRgb: [244, 114, 182],
    orbHighlightHex: '#FFE4E6',
    orbDeepHex: '#6B132B',
  },
  {
    id: 'violet',
    name: 'Violet',
    swatchLight: '#6D28D9',
    swatchDark: '#A78BFA',
    secondaryHex: '#C084FC',
    tertiaryHex: '#818CF8',
    gradientCss: 'linear-gradient(135deg, #A78BFA, #C084FC)',
    orbPrimaryRgb: [139, 92, 246],
    orbSecondaryRgb: [192, 132, 252],
    orbHighlightHex: '#EDE9FE',
    orbDeepHex: '#3B1C75',
  },
  {
    id: 'ocean',
    name: 'Ocean',
    swatchLight: '#1D4ED8',
    swatchDark: '#60A5FA',
    secondaryHex: '#38BDF8',
    tertiaryHex: '#818CF8',
    gradientCss: 'linear-gradient(135deg, #60A5FA, #38BDF8)',
    orbPrimaryRgb: [59, 130, 246],
    orbSecondaryRgb: [56, 189, 248],
    orbHighlightHex: '#DBEAFE',
    orbDeepHex: '#172E6E',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    swatchLight: '#047857',
    swatchDark: '#34D399',
    secondaryHex: '#4ADE80',
    tertiaryHex: '#2DD4BF',
    gradientCss: 'linear-gradient(135deg, #34D399, #4ADE80)',
    orbPrimaryRgb: [16, 185, 129],
    orbSecondaryRgb: [74, 222, 128],
    orbHighlightHex: '#D1FAE5',
    orbDeepHex: '#0B4635',
  },
  {
    id: 'amber',
    name: 'Amber',
    swatchLight: '#B45309',
    swatchDark: '#FBBF24',
    secondaryHex: '#FB923C',
    tertiaryHex: '#FDE047',
    gradientCss: 'linear-gradient(135deg, #FBBF24, #FB923C)',
    orbPrimaryRgb: [245, 158, 11],
    orbSecondaryRgb: [251, 146, 60],
    orbHighlightHex: '#FEF3C7',
    orbDeepHex: '#6A2E07',
  },
  {
    id: 'coral',
    name: 'Coral',
    swatchLight: '#C2410C',
    swatchDark: '#FB923C',
    secondaryHex: '#FB7185',
    tertiaryHex: '#FBBF24',
    gradientCss: 'linear-gradient(135deg, #FB923C, #FB7185)',
    orbPrimaryRgb: [249, 115, 22],
    orbSecondaryRgb: [251, 113, 133],
    orbHighlightHex: '#FFEDD5',
    orbDeepHex: '#6E260A',
  },
  {
    id: 'indigo',
    name: 'Indigo',
    swatchLight: '#4338CA',
    swatchDark: '#818CF8',
    secondaryHex: '#60A5FA',
    tertiaryHex: '#A78BFA',
    gradientCss: 'linear-gradient(135deg, #818CF8, #60A5FA)',
    orbPrimaryRgb: [99, 102, 241],
    orbSecondaryRgb: [96, 165, 250],
    orbHighlightHex: '#E0E7FF',
    orbDeepHex: '#25206E',
  },
  {
    id: 'fuchsia',
    name: 'Fuchsia',
    swatchLight: '#A21CAF',
    swatchDark: '#E879F9',
    secondaryHex: '#F472B6',
    tertiaryHex: '#C084FC',
    gradientCss: 'linear-gradient(135deg, #E879F9, #F472B6)',
    orbPrimaryRgb: [217, 70, 239],
    orbSecondaryRgb: [244, 114, 182],
    orbHighlightHex: '#FAE8FF',
    orbDeepHex: '#5D1568',
  },
  {
    id: 'crimson',
    name: 'Crimson',
    swatchLight: '#B91C1C',
    swatchDark: '#F87171',
    secondaryHex: '#FB923C',
    tertiaryHex: '#FB7185',
    gradientCss: 'linear-gradient(135deg, #F87171, #FB923C)',
    orbPrimaryRgb: [239, 68, 68],
    orbSecondaryRgb: [251, 146, 60],
    orbHighlightHex: '#FEE2E2',
    orbDeepHex: '#691414',
  },
  {
    id: 'cyan',
    name: 'Cyan',
    swatchLight: '#0E7490',
    swatchDark: '#22D3EE',
    secondaryHex: '#38BDF8',
    tertiaryHex: '#2DD4BF',
    gradientCss: 'linear-gradient(135deg, #22D3EE, #38BDF8)',
    orbPrimaryRgb: [6, 182, 212],
    orbSecondaryRgb: [56, 189, 248],
    orbHighlightHex: '#CFFAFE',
    orbDeepHex: '#0F4456',
  },
  {
    id: 'gold',
    name: 'Gold',
    swatchLight: '#A16207',
    swatchDark: '#FACC15',
    secondaryHex: '#FBBF24',
    tertiaryHex: '#FB923C',
    gradientCss: 'linear-gradient(135deg, #FACC15, #FBBF24)',
    orbPrimaryRgb: [234, 179, 8],
    orbSecondaryRgb: [251, 191, 36],
    orbHighlightHex: '#FEF9C3',
    orbDeepHex: '#5C3B07',
  },

  // ── 2-Color & 3-Color Mixed Glow Palettes ──────────────────────────────
  {
    id: 'aurora-mix',
    name: 'Aurora Mix',
    isMixed: true,
    mixLabel: '3-Color',
    swatchLight: '#0E7490',
    swatchDark: '#22D3EE',
    secondaryHex: '#A855F7',
    tertiaryHex: '#34D399',
    gradientCss: 'linear-gradient(135deg, #22D3EE 0%, #A855F7 52%, #34D399 100%)',
    orbPrimaryRgb: [34, 211, 238],
    orbSecondaryRgb: [168, 85, 247],
    orbHighlightHex: '#CFFAFE',
    orbDeepHex: '#2E1065',
  },
  {
    id: 'sunset-mix',
    name: 'Sunset Mix',
    isMixed: true,
    mixLabel: '3-Color',
    swatchLight: '#C2410C',
    swatchDark: '#FB923C',
    secondaryHex: '#FB7185',
    tertiaryHex: '#FACC15',
    gradientCss: 'linear-gradient(135deg, #FB923C 0%, #FB7185 52%, #FACC15 100%)',
    orbPrimaryRgb: [251, 146, 60],
    orbSecondaryRgb: [251, 113, 133],
    orbHighlightHex: '#FFEDD5',
    orbDeepHex: '#6B132B',
  },
  {
    id: 'neon-mix',
    name: 'Neon Cyber',
    isMixed: true,
    mixLabel: '2-Color',
    swatchLight: '#0E7490',
    swatchDark: '#22D3EE',
    secondaryHex: '#E879F9',
    tertiaryHex: '#38BDF8',
    gradientCss: 'linear-gradient(135deg, #22D3EE 0%, #E879F9 100%)',
    orbPrimaryRgb: [34, 211, 238],
    orbSecondaryRgb: [232, 121, 249],
    orbHighlightHex: '#FAE8FF',
    orbDeepHex: '#4A044E',
  },
  {
    id: 'ocean-prism',
    name: 'Ocean Prism',
    isMixed: true,
    mixLabel: '3-Color',
    swatchLight: '#1D4ED8',
    swatchDark: '#60A5FA',
    secondaryHex: '#2DD4BF',
    tertiaryHex: '#818CF8',
    gradientCss: 'linear-gradient(135deg, #60A5FA 0%, #2DD4BF 52%, #818CF8 100%)',
    orbPrimaryRgb: [96, 165, 250],
    orbSecondaryRgb: [45, 212, 191],
    orbHighlightHex: '#DBEAFE',
    orbDeepHex: '#172E6E',
  },
  {
    id: 'crimson-gold',
    name: 'Crimson Gold',
    isMixed: true,
    mixLabel: '2-Color',
    swatchLight: '#B91C1C',
    swatchDark: '#F87171',
    secondaryHex: '#FACC15',
    tertiaryHex: '#FB923C',
    gradientCss: 'linear-gradient(135deg, #EF4444 0%, #FACC15 100%)',
    orbPrimaryRgb: [248, 113, 113],
    orbSecondaryRgb: [250, 204, 21],
    orbHighlightHex: '#FEF3C7',
    orbDeepHex: '#691414',
  },
  {
    id: 'cosmic-mix',
    name: 'Cosmic RGB',
    isMixed: true,
    mixLabel: '3-Color',
    swatchLight: '#6D28D9',
    swatchDark: '#A78BFA',
    secondaryHex: '#F472B6',
    tertiaryHex: '#38BDF8',
    gradientCss: 'linear-gradient(135deg, #A78BFA 0%, #F472B6 50%, #38BDF8 100%)',
    orbPrimaryRgb: [167, 139, 250],
    orbSecondaryRgb: [56, 189, 248],
    orbHighlightHex: '#EDE9FE',
    orbDeepHex: '#2E1065',
  },
];

export const SOLID_ACCENT_THEMES: AccentThemeMeta[] = ACCENT_THEMES.filter((t) => !t.isMixed);
export const MIXED_ACCENT_THEMES: AccentThemeMeta[] = ACCENT_THEMES.filter((t) => t.isMixed);

export const VALID_ACCENT_COLORS: AccentColor[] = ACCENT_THEMES.map((t) => t.id);

export function resolveAccentColor(color?: string): AccentColor {
  if (color && VALID_ACCENT_COLORS.includes(color as AccentColor)) {
    return color as AccentColor;
  }
  return 'teal';
}

export function getAccentThemeMeta(color?: string): AccentThemeMeta {
  const id = resolveAccentColor(color);
  return ACCENT_THEMES.find((t) => t.id === id) || ACCENT_THEMES[0];
}
