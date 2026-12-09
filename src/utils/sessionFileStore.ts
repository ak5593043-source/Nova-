/**
 * Lightweight in-memory session store for raw uploaded PDFs & high-resolution photos.
 * Never persisted to localStorage or Firestore (keeps storage tiny and rules-compliant),
 * while allowing instant follow-up PDF compression, photo resizing, and image-to-PDF conversion.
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
}

const MAX_STORED_FILES = 16;
const fileById = new Map<string, SessionStoredFile>();
const orderedIds: string[] = [];

export function saveSessionFile(entry: SessionStoredFile): void {
  if (!entry?.id || (!entry?.dataUrl && !entry?.textContent)) return;
  fileById.set(entry.id, entry);
  const existingIdx = orderedIds.indexOf(entry.id);
  if (existingIdx !== -1) orderedIds.splice(existingIdx, 1);
  orderedIds.push(entry.id);

  while (orderedIds.length > MAX_STORED_FILES) {
    const oldest = orderedIds.shift();
    if (oldest) fileById.delete(oldest);
  }
}

export function getSessionFileById(id: string): SessionStoredFile | undefined {
  return fileById.get(id);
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
 * Finds the most recent uploaded PDF, Image(s), or Document(s) matching the current attachments
 * or earlier messages in the same conversation.
 */
export function findLatestSessionFiles(options: {
  attachedIds?: string[];
  conversationId?: string | null;
  kind: 'pdf' | 'image' | 'document' | 'any';
  maxCount?: number;
}): SessionStoredFile[] {
  const { attachedIds = [], conversationId, kind, maxCount = 1 } = options;
  const matchesKind = (f: SessionStoredFile) => {
    if (kind === 'pdf') return f.isPdf;
    if (kind === 'image') return f.isImage;
    if (kind === 'document') return !f.isPdf && !f.isImage;
    return true;
  };

  // 1. Prioritize files directly attached to the current message
  const direct: SessionStoredFile[] = [];
  for (const id of attachedIds) {
    const found = fileById.get(id);
    if (found && matchesKind(found)) {
      direct.push(found);
      if (direct.length >= maxCount) return direct;
    }
  }
  if (direct.length > 0) return direct;

  // 2. Fallback to most recently uploaded matching file(s) in this conversation
  const fromConv: SessionStoredFile[] = [];
  for (let i = orderedIds.length - 1; i >= 0; i--) {
    const item = fileById.get(orderedIds[i]);
    if (!item || !matchesKind(item)) continue;
    if (conversationId && item.conversationId && item.conversationId !== conversationId) continue;
    fromConv.push(item);
    if (fromConv.length >= maxCount) return fromConv;
  }
  if (fromConv.length > 0) return fromConv;

  // 3. Final fallback: most recently uploaded matching file in this session
  for (let i = orderedIds.length - 1; i >= 0; i--) {
    const item = fileById.get(orderedIds[i]);
    if (item && matchesKind(item)) {
      return [item];
    }
  }

  return [];
}
