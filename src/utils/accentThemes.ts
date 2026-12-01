import { AccentColor } from '../types/chat.ts';

export interface AccentThemeMeta {
  id: AccentColor;
  name: string;
  swatchLight: string;
  swatchDark: string;
  secondaryHex: string;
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
    secondaryHex: '#FCD34D',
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
    secondaryHex: '#F97316',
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
    orbPrimaryRgb: [234, 179, 8],
    orbSecondaryRgb: [251, 191, 36],
    orbHighlightHex: '#FEF9C3',
    orbDeepHex: '#5C3B07',
  },
];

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
