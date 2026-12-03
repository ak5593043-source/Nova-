export type AddressPreference = 'name' | 'sir';

/**
 * Detects when the user asks NOVA/Jarvis to start calling them "Sir" from next time onward,
 * or asks to switch back to calling them by their real name ("Jagjit").
 */
export function detectAddressPreferenceChange(text: string): AddressPreference | null {
  const clean = (text || '').trim();
  if (!clean) return null;

  // Explicit request to stop calling "Sir" and use "Jagjit"
  if (
    /\b(sir\s+mat\s+bolo|sir\s+nahi\s+bolo|dont\s+call\s+me\s+sir|don't\s+call\s+me\s+sir|call\s+me\s+jagjit|mera\s+naam\s+jagjit\s+bolo|mujhe\s+jagjit\s+bolo|jagjit\s+bola\s+karo)\b|सर\s*मत\s*बोलो|मुझे\s*जगजीत\s*बोलो/i.test(
      clean
    )
  ) {
    return 'name';
  }

  // Explicit request to address the user as "Sir" from now / next time on
  if (
    /\b(mujhe\s+sir\s+bol|sir\s+bola\s+karo|sir\s+kaha\s+karo|sir\s+bolna|sir\s+kahkar|sir\s+kehkar|call\s+me\s+sir|address\s+me\s+as\s+sir|aage\s+se\s+sir|next\s+time\s+se\s+sir|ab\s+se\s+sir)\b|मुझे\s*सर\s*बोल|सर\s*कहकर|सर\s*बोला\s*करो|सर\s*बोलना/i.test(
      clean
    )
  ) {
    return 'sir';
  }

  return null;
}
