import jarvisMalePortraitUrl from '../../assets/images/jarvis_male_ethereal_1796264310839.jpg';
import type { CharacterId } from '../../types/character.ts';

/**
 * High-detail painterly ethereal portrait assets for Jarvis Female & Jarvis Male.
 * Female uses the user's exact detailed glowing mist girl artwork; Male uses
 * the matching bioluminescent ethereal male counterpart.
 */
export const CHARACTER_PORTRAIT_URLS: Record<CharacterId, string> = {
  'jarvis-female': '/assets/aistudio/file_00000000917082119da2edb802c85d48_27d1f76e.png',
  'jarvis-male': jarvisMalePortraitUrl,
};

export function getCharacterPortraitUrl(characterId: CharacterId): string {
  return CHARACTER_PORTRAIT_URLS[characterId] || CHARACTER_PORTRAIT_URLS['jarvis-female'];
}
