import { sanitizeFirestoreId } from './cloudSync.ts';

const TOMBSTONE_KEY_BASE = 'xenosh_deletion_tombstones_v1';
const PRUNE_CONFIRM_AGE_MS = 8_000;
const MAX_TOMBSTONE_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface AccountTombstoneState {
  convs: Record<string, number>;
  memories: Record<string, number>;
  customInstructionsClearedAt: number;
  customInstructionsUpdatedAt: number;
  memoriesClearedAt: number;
}

function createEmptyState(): AccountTombstoneState {
  return {
    convs: {},
    memories: {},
    customInstructionsClearedAt: 0,
    customInstructionsUpdatedAt: 0,
    memoriesClearedAt: 0,
  };
}

function scopedTombstoneKey(accountId?: string | null): string {
  return accountId ? `nova_uid_${accountId}_${TOMBSTONE_KEY_BASE}` : TOMBSTONE_KEY_BASE;
}

function hasStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null;
  } catch {
    return false;
  }
}

function readState(accountId?: string | null): AccountTombstoneState {
  if (!hasStorage()) return createEmptyState();
  try {
    const raw = localStorage.getItem(scopedTombstoneKey(accountId));
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw);
    const now = Date.now();
    const convs: Record<string, number> = {};
    const memories: Record<string, number> = {};

    if (parsed?.convs && typeof parsed.convs === 'object') {
      for (const [k, ts] of Object.entries(parsed.convs)) {
        if (typeof ts === 'number' && Number.isFinite(ts) && now - ts < MAX_TOMBSTONE_AGE_MS) {
          convs[k] = ts;
        }
      }
    }
    if (parsed?.memories && typeof parsed.memories === 'object') {
      for (const [k, ts] of Object.entries(parsed.memories)) {
        if (typeof ts === 'number' && Number.isFinite(ts) && now - ts < MAX_TOMBSTONE_AGE_MS) {
          memories[k] = ts;
        }
      }
    }
    return {
      convs,
      memories,
      customInstructionsClearedAt:
        typeof parsed?.customInstructionsClearedAt === 'number' ? parsed.customInstructionsClearedAt : 0,
      customInstructionsUpdatedAt:
        typeof parsed?.customInstructionsUpdatedAt === 'number' ? parsed.customInstructionsUpdatedAt : 0,
      memoriesClearedAt:
        typeof parsed?.memoriesClearedAt === 'number' ? parsed.memoriesClearedAt : 0,
    };
  } catch {
    return createEmptyState();
  }
}

function writeState(state: AccountTombstoneState, accountId?: string | null): void {
  if (!hasStorage()) return;
  try {
    localStorage.setItem(scopedTombstoneKey(accountId), JSON.stringify(state));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function markConversationsDeleted(ids: string[], accountId?: string | null): void {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const state = readState(accountId);
  const now = Date.now();
  for (const rawId of ids) {
    if (!rawId) continue;
    state.convs[rawId] = now;
    state.convs[sanitizeFirestoreId(rawId, 'conv')] = now;
  }
  writeState(state, accountId);
}

export function markConversationDeleted(id: string, accountId?: string | null): void {
  if (!id) return;
  markConversationsDeleted([id], accountId);
}

export function clearConversationTombstone(id: string, accountId?: string | null): void {
  if (!id) return;
  const state = readState(accountId);
  const safeId = sanitizeFirestoreId(id, 'conv');
  if (!(id in state.convs) && !(safeId in state.convs)) return;
  delete state.convs[id];
  delete state.convs[safeId];
  writeState(state, accountId);
}

export function getDeletedConversationIds(accountId?: string | null): Set<string> {
  return new Set(Object.keys(readState(accountId).convs));
}

export function isConversationDeleted(id: string, accountId?: string | null): boolean {
  if (!id) return false;
  const convs = readState(accountId).convs;
  return Boolean(convs[id] || convs[sanitizeFirestoreId(id, 'conv')]);
}

export function pruneConfirmedConversationTombstones(
  liveServerConvIds: Set<string>,
  accountId?: string | null
): void {
  const state = readState(accountId);
  const now = Date.now();
  let changed = false;
  for (const [id, deletedAt] of Object.entries(state.convs)) {
    const safeId = sanitizeFirestoreId(id, 'conv');
    if (
      !liveServerConvIds.has(id) &&
      !liveServerConvIds.has(safeId) &&
      now - deletedAt > PRUNE_CONFIRM_AGE_MS
    ) {
      delete state.convs[id];
      changed = true;
    }
  }
  if (changed) {
    writeState(state, accountId);
  }
}

export function markMemoriesDeleted(ids: string[], accountId?: string | null): void {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const state = readState(accountId);
  const now = Date.now();
  for (const rawId of ids) {
    if (!rawId) continue;
    state.memories[rawId] = now;
    state.memories[sanitizeFirestoreId(rawId, 'mem')] = now;
  }
  writeState(state, accountId);
}

export function markMemoryDeleted(id: string, accountId?: string | null): void {
  if (!id) return;
  markMemoriesDeleted([id], accountId);
}

export function markAllMemoriesCleared(ids: string[] = [], accountId?: string | null): void {
  const state = readState(accountId);
  const now = Date.now();
  state.memoriesClearedAt = now;
  for (const rawId of ids) {
    if (!rawId) continue;
    state.memories[rawId] = now;
    state.memories[sanitizeFirestoreId(rawId, 'mem')] = now;
  }
  writeState(state, accountId);
}

export function clearMemoryTombstone(id: string, accountId?: string | null): void {
  if (!id) return;
  const state = readState(accountId);
  const safeId = sanitizeFirestoreId(id, 'mem');
  if (!(id in state.memories) && !(safeId in state.memories)) return;
  delete state.memories[id];
  delete state.memories[safeId];
  writeState(state, accountId);
}

export function getDeletedMemoryIds(accountId?: string | null): Set<string> {
  return new Set(Object.keys(readState(accountId).memories));
}

export function getMemoriesClearedAt(accountId?: string | null): number {
  return readState(accountId).memoriesClearedAt || 0;
}

export function isMemoryDeleted(
  id: string,
  accountId?: string | null,
  itemUpdatedAt?: number
): boolean {
  const state = readState(accountId);
  if (id && (state.memories[id] || state.memories[sanitizeFirestoreId(id, 'mem')])) {
    return true;
  }
  if (
    state.memoriesClearedAt > 0 &&
    typeof itemUpdatedAt === 'number' &&
    itemUpdatedAt <= state.memoriesClearedAt
  ) {
    return true;
  }
  return false;
}

export function pruneConfirmedMemoryTombstones(
  liveServerMemIds: Set<string>,
  accountId?: string | null
): void {
  const state = readState(accountId);
  const now = Date.now();
  let changed = false;
  for (const [id, deletedAt] of Object.entries(state.memories)) {
    const safeId = sanitizeFirestoreId(id, 'mem');
    if (
      !liveServerMemIds.has(id) &&
      !liveServerMemIds.has(safeId) &&
      now - deletedAt > PRUNE_CONFIRM_AGE_MS
    ) {
      delete state.memories[id];
      changed = true;
    }
  }
  if (changed) {
    writeState(state, accountId);
  }
}

export function markCustomInstructionsSavedLocally(
  value: string,
  accountId?: string | null
): void {
  const state = readState(accountId);
  const now = Date.now();
  state.customInstructionsUpdatedAt = now;
  if (value.trim().length === 0) {
    state.customInstructionsClearedAt = now;
  } else {
    state.customInstructionsClearedAt = 0;
  }
  writeState(state, accountId);
}

export function getCustomInstructionsMutationState(accountId?: string | null): {
  clearedAt: number;
  updatedAt: number;
} {
  const state = readState(accountId);
  return {
    clearedAt: state.customInstructionsClearedAt || 0,
    updatedAt: state.customInstructionsUpdatedAt || 0,
  };
}
