/**
 * Lightweight in-memory session store for raw uploaded PDFs & high-resolution photos.
 * Never persisted to localStorage or Firestore (keeps storage tiny and rules-compliant),
 * strictly scoped by `accountId` and cleared immediately on account switch/logout so one
 * user can never access another user's uploaded files.
 */
export interface SessionStoredFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  textContent?: string;
  isPdf: boolean;
  isImage: boolean;
  uploadedAt: number;
  conversationId?: string | null;
  accountId?: string | null;
}

const MAX_STORED_FILES = 16;
const fileById = new Map<string, SessionStoredFile>();
const orderedIds: string[] = [];

function normalizeAccountScope(accountId?: string | null): string {
  return accountId && accountId.trim() ? accountId.trim() : '__guest__';
}

export function clearSessionFiles(): void {
  fileById.clear();
  orderedIds.length = 0;
}

export function saveSessionFile(entry: SessionStoredFile): void {
  if (!entry?.id || (!entry?.dataUrl && !entry?.textContent)) return;
  const scopedEntry: SessionStoredFile = {
    ...entry,
    accountId: normalizeAccountScope(entry.accountId),
  };
  fileById.set(scopedEntry.id, scopedEntry);
  const existingIdx = orderedIds.indexOf(scopedEntry.id);
  if (existingIdx !== -1) orderedIds.splice(existingIdx, 1);
  orderedIds.push(scopedEntry.id);

  while (orderedIds.length > MAX_STORED_FILES) {
    const oldest = orderedIds.shift();
    if (oldest) fileById.delete(oldest);
  }
}

export function getSessionFileById(id: string, accountId?: string | null): SessionStoredFile | undefined {
  const item = fileById.get(id);
  if (!item) return undefined;
  if (accountId !== undefined && item.accountId !== normalizeAccountScope(accountId)) {
    return undefined;
  }
  return item;
}

export function bindSessionFilesToConversation(fileIds: string[], conversationId: string): void {
  for (const id of fileIds) {
    const existing = fileById.get(id);
    if (existing) {
      existing.conversationId = conversationId;
    }
  }
}

/**
 * Finds the most recent uploaded PDF, Image(s), or Document(s) strictly belonging to
 * the active account (and matching the current attachments or conversation).
 */
export function findLatestSessionFiles(options: {
  attachedIds?: string[];
  conversationId?: string | null;
  accountId?: string | null;
  kind: 'pdf' | 'image' | 'document' | 'any';
  maxCount?: number;
}): SessionStoredFile[] {
  const { attachedIds = [], conversationId, accountId, kind, maxCount = 1 } = options;
  const targetScope = accountId !== undefined ? normalizeAccountScope(accountId) : null;

  const matchesScopeAndKind = (f: SessionStoredFile) => {
    if (targetScope && f.accountId !== targetScope) return false;
    if (kind === 'pdf') return f.isPdf;
    if (kind === 'image') return f.isImage;
    if (kind === 'document') return !f.isPdf && !f.isImage;
    return true;
  };

  // 1. Prioritize files directly attached to the current message
  const direct: SessionStoredFile[] = [];
  for (const id of attachedIds) {
    const found = fileById.get(id);
    if (found && matchesScopeAndKind(found)) {
      direct.push(found);
      if (direct.length >= maxCount) return direct;
    }
  }
  if (direct.length > 0) return direct;

  // 2. Fallback to most recently uploaded matching file(s) in this exact conversation
  const fromConv: SessionStoredFile[] = [];
  for (let i = orderedIds.length - 1; i >= 0; i--) {
    const item = fileById.get(orderedIds[i]);
    if (!item || !matchesScopeAndKind(item)) continue;
    if (conversationId && item.conversationId && item.conversationId !== conversationId) continue;
    fromConv.push(item);
    if (fromConv.length >= maxCount) return fromConv;
  }
  if (fromConv.length > 0) return fromConv;

  // 3. Only allow unscoped fallback within the SAME account when no conversationId filter is active
  if (!conversationId) {
    for (let i = orderedIds.length - 1; i >= 0; i--) {
      const item = fileById.get(orderedIds[i]);
      if (item && matchesScopeAndKind(item)) {
        return [item];
      }
    }
  }

  return [];
}
