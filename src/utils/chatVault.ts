import type { Conversation } from '../types/chat.ts';

/**
 * Validates that a Chat Lock PIN consists of 4 to 6 numeric digits.
 */
export function isValidChatPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin.trim());
}

/**
 * Deterministic lightweight hash for local browser-only Chat Lock PIN verification.
 * Keeps the raw PIN out of plain localStorage inspection.
 */
export function hashChatPin(pin: string): string {
  const clean = pin.trim();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  const salted = `nova_vault_v1::${clean}::lock`;
  for (let i = 0; i < salted.length; i++) {
    const c = salted.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `nv1_${partA}${partB}`;
}

export function verifyChatPin(pin: string, storedHash?: string): boolean {
  if (!storedHash || !pin) return false;
  return hashChatPin(pin) === storedHash;
}

export const PRESET_SECURITY_QUESTIONS: readonly string[] = [
  'What was the name of your first pet?',
  'What is your childhood nickname?',
  'Which city were you born in?',
  'What is the name of your first school?',
  "What is your favorite teacher's name?",
  "What is your mother's maiden name?",
];

export function isValidSecurityQuestion(question: string): boolean {
  const len = question.trim().length;
  return len >= 5 && len <= 180;
}

export function isValidSecurityAnswer(answer: string): boolean {
  const len = answer.trim().length;
  return len >= 2 && len <= 120;
}

export function normalizeSecurityAnswer(answer: string): string {
  return String(answer || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Deterministic salted hash for Chat Lock Security Question answers.
 * Normalizes case & repeated whitespace so recovery stays reliable while
 * keeping raw answers out of localStorage and Firestore.
 */
export function hashSecurityAnswer(answer: string): string {
  const normalized = normalizeSecurityAnswer(answer);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  const salted = `nova_vault_secq_v1::${normalized}::answer`;
  for (let i = 0; i < salted.length; i++) {
    const c = salted.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i * 7;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `nvq1_${partA}${partB}`;
}

export function verifySecurityAnswer(answer: string, storedHash?: string): boolean {
  if (!storedHash || !answer || !answer.trim()) return false;
  return hashSecurityAnswer(answer) === storedHash;
}

export interface VaultVerificationResult {
  ok: boolean;
  error?: string;
}

/**
 * Verifies user identity before granting read/edit access to protected Smart Memory
 * or Vault content, supporting either 4-6 digit Vault PIN or Recovery Security Question.
 */
export function verifyVaultAccess(params: {
  method: 'pin' | 'security-question';
  pin?: string;
  answer?: string;
  pinHash?: string;
  answerHash?: string;
}): VaultVerificationResult {
  if (!params.pinHash) {
    return { ok: true };
  }

  if (params.method === 'security-question') {
    if (!params.answerHash) {
      return {
        ok: false,
        error: 'No Security Question is configured yet. Please verify with your PIN.',
      };
    }
    if (!params.answer || !params.answer.trim()) {
      return { ok: false, error: 'Please enter your Security Question answer.' };
    }
    if (!verifySecurityAnswer(params.answer, params.answerHash)) {
      return { ok: false, error: 'Incorrect Security Question answer. Memories remain locked.' };
    }
    return { ok: true };
  }

  if (!params.pin || !params.pin.trim()) {
    return { ok: false, error: 'Please enter your 4–6 digit Vault PIN.' };
  }
  if (!verifyChatPin(params.pin, params.pinHash)) {
    return { ok: false, error: 'Incorrect PIN. Please try again or verify with your Security Question.' };
  }
  return { ok: true };
}

export type SidebarViewTab = 'active' | 'archived';

/**
 * Filters conversations by Active vs Archived view and optional search query.
 * Privacy rule: locked conversations only match by title unless unlocked in the current session,
 * preventing locked message bodies from leaking through search.
 */
export function filterSidebarConversations(
  conversations: Conversation[],
  tab: SidebarViewTab,
  query: string,
  unlockedIds: ReadonlySet<string> = new Set()
): Conversation[] {
  const byTab = conversations.filter((c) => (tab === 'archived' ? Boolean(c.archived) : !c.archived));
  const q = query.trim().toLowerCase();
  if (!q) {
    return byTab.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  return byTab
    .filter((c) => {
      if (c.title.toLowerCase().includes(q)) return true;
      if (c.locked && !unlockedIds.has(c.id)) {
        return false;
      }
      return c.messages.some((m) => m.content.toLowerCase().includes(q));
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function countSidebarBuckets(conversations: Conversation[]): {
  activeCount: number;
  archivedCount: number;
  lockedCount: number;
} {
  let activeCount = 0;
  let archivedCount = 0;
  let lockedCount = 0;

  for (const c of conversations) {
    if (c.archived) archivedCount++;
    else activeCount++;
    if (c.locked) lockedCount++;
  }

  return { activeCount, archivedCount, lockedCount };
}
