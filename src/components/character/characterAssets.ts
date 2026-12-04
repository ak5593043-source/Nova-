import jarvisMalePortraitUrl from '../../assets/images/jarvis_male_ethereal.webp';
import novaFemalePortraitUrl from '../../assets/images/nova_female_ethereal.webp';
import type { CharacterId } from '../../types/character.ts';

/**
 * High-detail painterly ethereal portrait assets for Jarvis Female & Jarvis Male.
 * Optimized WebP artwork preserving full detail at a fraction of the asset size.
 */
export const CHARACTER_PORTRAIT_URLS: Record<CharacterId, string> = {
  'jarvis-female': novaFemalePortraitUrl,
  'jarvis-male': jarvisMalePortraitUrl,
};

export function getCharacterPortraitUrl(characterId: CharacterId): string {
  return CHARACTER_PORTRAIT_URLS[characterId] || CHARACTER_PORTRAIT_URLS['jarvis-female'];
}
