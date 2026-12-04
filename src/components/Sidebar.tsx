import React, { useState, useMemo } from 'react';
import {
  Plus,
  Search,
  MessageSquare,
  Trash2,
  Edit2,
  Check,
  X,
  Settings,
  Lock,
  Unlock,
  Archive,
  ArchiveRestore,
  Sun,
  Moon,
  Cloud,
  CloudOff,
  Loader2,
  LogIn,
  Brain,
  WifiOff,
  Wifi,
} from 'lucide-react';
import { Conversation, ThemeMode } from '../types/chat.ts';
import {
  filterSidebarConversations,
  countSidebarBuckets,
  type SidebarViewTab,
} from '../utils/chatVault.ts';
import type { CloudSyncState } from '../hooks/useCloudSync.ts';
import type { CharacterId } from '../types/character.ts';
import type { OfflineModelState } from '../utils/offlineAiEngine.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics.ts';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  conversations: Conversation[];
  activeId: string | null;
  unlockedIds: ReadonlySet<string>;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onRenameConversation: (id: string, newTitle: string) => void;
  onToggleLockConversation: (id: string) => void;
  onToggleArchiveConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onOpenSettings: (initialTab?: 'general' | 'account' | 'privacy') => void;
  onClearAllConversations: () => void;
  cloudUser?: {
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
  } | null;
  cloudSyncState?: CloudSyncState;
  activeCharacter?: CharacterId;
  onSwitchCharacter?: (next: CharacterId) => void;
  offlineMode?: boolean;
  isOnline?: boolean;
  offlineModelState?: OfflineModelState;
  onToggleOfflineMode?: () => void;
}

/**
 * ChatGPT-Style Three-Lines (≡) Slide-Over Navigation Drawer:
 * Houses New Chat, Companion Quick Switch, Chat History, Smart Memory shortcut,
 * Phone PWA Install, Cloud Sync Account, Theme toggle, and Settings cleanly
 * on both desktop and mobile without any cluttered corner website icons.
 */
export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  conversations,
  activeId,
  unlockedIds,
  theme,
  onToggleTheme,
  onSelectConversation,
  onNewChat,
  onRenameConversation,
  onToggleLockConversation,
  onToggleArchiveConversation,
  onDeleteConversation,
  onOpenSettings,
  onClearAllConversations,
  cloudUser,
  cloudSyncState = 'signed-out',
  activeCharacter = 'jarvis-male',
  onSwitchCharacter,
  offlineMode = false,
  isOnline = true,
  offlineModelState,
  onToggleOfflineMode,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<SidebarViewTab>('active');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const buckets = useMemo(() => countSidebarBuckets(conversations), [conversations]);

  const filteredConversations = useMemo(
    () => filterSidebarConversations(conversations, activeTab, searchQuery, unlockedIds),
    [conversations, activeTab, searchQuery, unlockedIds]
  );

  const startEditing = (conv: Conversation, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(conv.id);
    setEditTitle(conv.title);
  };

  const saveEdit = (id: string) => {
    if (editTitle.trim()) {
      onRenameConversation(id, editTitle.trim());
    }
    setEditingId(null);
  };

  const userInitial = (cloudUser?.displayName || cloudUser?.email || 'N')[0]?.toUpperCase() || 'N';

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 dark:bg-black/75 backdrop-blur-xs"
          onClick={onClose}
        />
      )}

      <aside
        data-testid="nova-sidebar"
        className={`fixed inset-y-0 left-0 z-50 flex w-[296px] max-w-[86vw] flex-col border-r border-[#E7E5E4] dark:border-cyan-500/15 bg-[#F5F5F4] dark:bg-[#050A11] shadow-2xl transition-transform duration-200 ease-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Top Row: Brand Wordmark + Close Button */}
        <div className="flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.85)]" />
            <span className="text-sm font-bold tracking-[0.22em] text-[#18181B] dark:text-[#F4F4F5] select-none">
              {activeCharacter === 'jarvis-male' ? 'JARVIS' : 'NOVA'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu drawer"
            className="rounded-full p-1.5 text-[#71717A] hover:bg-[#E7E5E4] dark:hover:bg-[#131E2C] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* New Chat + Quick Companion Switch */}
        <div className="px-3 pb-2.5 space-y-2">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onClose();
            }}
            className="nova-accent-bg flex w-full items-center justify-center gap-2 rounded-2xl px-3.5 py-2.5 text-sm font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>New Chat</span>
          </button>

          {onSwitchCharacter && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#E7E5E4]/80 dark:bg-[#0B1420] p-1 border border-transparent dark:border-cyan-500/12">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                  onSwitchCharacter('jarvis-male');
                }}
                className={`rounded-lg py-1.5 text-[11.5px] font-semibold transition-all cursor-pointer ${
                  activeCharacter === 'jarvis-male'
                    ? 'bg-white dark:bg-[#18B6E8] text-[#0F172A] dark:text-[#020617] shadow-xs'
                    : 'text-[#52525B] dark:text-slate-400 hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                Jarvis · Male
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                  onSwitchCharacter('jarvis-female');
                }}
                className={`rounded-lg py-1.5 text-[11.5px] font-semibold transition-all cursor-pointer ${
                  activeCharacter === 'jarvis-female'
                    ? 'bg-white dark:bg-[#5CE1E6] text-[#0F172A] dark:text-[#020617] shadow-xs'
                    : 'text-[#52525B] dark:text-slate-400 hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                NOVA · Female
              </button>
            </div>
          )}

          {onToggleOfflineMode && (
            <button
              type="button"
              data-testid="sidebar-offline-toggle"
              onClick={() => {
                triggerHaptic(HAPTIC_PATTERNS.sendOrb);
                onToggleOfflineMode();
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
                offlineMode || !isOnline
                  ? 'border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                  : 'border-[#E7E5E4] dark:border-cyan-500/15 bg-white dark:bg-[#0B1420] text-[#18181B] dark:text-[#F4F4F5] hover:border-cyan-500/40'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                {offlineMode || !isOnline ? (
                  <WifiOff className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Wifi className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                )}
                <span className="truncate">
                  {offlineMode || !isOnline ? 'Offline AI Mode · ON' : 'Offline AI Mode'}
                </span>
              </span>
              <span className="text-[10.5px] opacity-80 shrink-0">
                {offlineModelState?.status === 'ready' || offlineModelState?.status === 'cached'
                  ? offlineModelState.activeModelShortName || 'Offline Ready'
                  : offlineModelState?.status === 'downloading'
                  ? `${offlineModelState.progress}%`
                  : 'Off'}
              </span>
            </button>
          )}
        </div>

        {/* Search Input */}
        <div className="px-3 pb-2.5">
          <div className="relative flex items-center">
            <Search className="absolute left-3 h-3.5 w-3.5 text-[#71717A]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats..."
              className="w-full rounded-xl border border-[#E7E5E4] dark:border-cyan-500/15 bg-white dark:bg-[#0B1420] py-2 pl-9 pr-3 text-xs text-[#18181B] dark:text-[#F4F4F5] placeholder-[#71717A] focus:border-[var(--nova-accent)] focus:outline-none"
            />
          </div>
        </div>

        {/* Active / Archived Segmented Switch */}
        <div className="px-3 pb-2.5">
          <div className="grid grid-cols-2 rounded-xl bg-[#E7E5E4]/80 dark:bg-[#0B1420] p-1">
            <button
              type="button"
              onClick={() => setActiveTab('active')}
              data-testid="sidebar-tab-active"
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === 'active'
                  ? 'bg-white dark:bg-[#132234] text-[#18181B] dark:text-white shadow-xs'
                  : 'text-[#52525B] dark:text-[#9CA3AF] hover:text-[#18181B] dark:hover:text-white'
              }`}
            >
              <span>Chats</span>
              <span className="text-[10px] opacity-75">{buckets.activeCount}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('archived')}
              data-testid="sidebar-tab-archived"
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === 'archived'
                  ? 'bg-white dark:bg-[#132234] text-[#18181B] dark:text-white shadow-xs'
                  : 'text-[#52525B] dark:text-[#9CA3AF] hover:text-[#18181B] dark:hover:text-white'
              }`}
            >
              <Archive className="h-3 w-3" />
              <span>Archived</span>
              <span className="text-[10px] opacity-75">{buckets.archivedCount}</span>
            </button>
          </div>
        </div>

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto px-2.5 py-1 space-y-1">
          {filteredConversations.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center px-4">
              {activeTab === 'archived' ? (
                <Archive className="h-7 w-7 text-[#A1A1AA] dark:text-[#3F3F46] mb-2" />
              ) : (
                <MessageSquare className="h-7 w-7 text-[#A1A1AA] dark:text-[#3F3F46] mb-2" />
              )}
              <p className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                {searchQuery
                  ? 'No matching conversations'
                  : activeTab === 'archived'
                  ? 'No archived conversations'
                  : 'No conversations yet'}
              </p>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const isActive = conv.id === activeId;
              const isEditing = editingId === conv.id;
              const isLocked = Boolean(conv.locked);
              const isUnlockedInSession = isLocked && unlockedIds.has(conv.id);

              return (
                <div
                  key={conv.id}
                  data-testid={`chat-item-${conv.id}`}
                  onClick={() => {
                    if (!isEditing) {
                      onSelectConversation(conv.id);
                      onClose();
                    }
                  }}
                  className={`group flex items-center justify-between rounded-xl px-2.5 py-2 text-sm transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-white dark:bg-[#112031] text-[#18181B] dark:text-white shadow-xs border border-[var(--nova-accent-border)]'
                      : 'text-[#3F3F46] dark:text-[#D4D4D8] hover:bg-white/70 dark:hover:bg-[#0D1826]'
                  }`}
                >
                  {isEditing ? (
                    <div
                      className="flex flex-1 items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveEdit(conv.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        autoFocus
                        className="w-full rounded-lg bg-[#FAFAF9] dark:bg-[#050A11] border border-[var(--nova-accent)] px-2 py-1 text-xs text-[#18181B] dark:text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => saveEdit(conv.id)}
                        className="p-1 text-emerald-600 dark:text-emerald-400 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1 text-[#71717A] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 min-w-0 flex-1 pr-1">
                        {isLocked ? (
                          <Lock
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isUnlockedInSession
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'nova-accent-text'
                            }`}
                          />
                        ) : (
                          <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                        )}
                        <span className="truncate text-[13px] font-medium">
                          {conv.title || 'New Conversation'}
                        </span>
                      </div>

                      <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleLockConversation(conv.id);
                          }}
                          title={isLocked ? 'Unlock / remove lock' : 'Lock chat with PIN'}
                          aria-label={isLocked ? 'Remove chat lock' : 'Lock chat'}
                          data-testid={`lock-chat-${conv.id}`}
                          className="rounded-lg p-1 text-[#71717A] hover:bg-[#F5F5F4] dark:hover:bg-[#19283B] hover:text-[var(--nova-accent-text)] cursor-pointer"
                        >
                          {isLocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleArchiveConversation(conv.id);
                          }}
                          title={conv.archived ? 'Restore from archive' : 'Archive chat'}
                          aria-label={conv.archived ? 'Unarchive chat' : 'Archive chat'}
                          data-testid={`archive-chat-${conv.id}`}
                          className="rounded-lg p-1 text-[#71717A] hover:bg-[#F5F5F4] dark:hover:bg-[#19283B] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
                        >
                          {conv.archived ? (
                            <ArchiveRestore className="h-3.5 w-3.5" />
                          ) : (
                            <Archive className="h-3.5 w-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={(e) => startEditing(conv, e)}
                          title="Rename"
                          aria-label="Rename chat"
                          className="rounded-lg p-1 text-[#71717A] hover:bg-[#F5F5F4] dark:hover:bg-[#19283B] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteConversation(conv.id);
                          }}
                          title="Delete"
                          aria-label="Delete chat"
                          className="rounded-lg p-1 text-[#71717A] hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Clean Footer: Phone Install + Smart Memory + Account + Theme + Settings */}
        <div className="border-t border-[#E7E5E4] dark:border-cyan-500/15 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
          <PWAInstallButton compact />

          <button
            type="button"
            onClick={() => {
              onOpenSettings('privacy');
              onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl border border-[#E7E5E4] dark:border-cyan-500/15 bg-white dark:bg-[#0B1420] hover:border-cyan-500/40 px-2.5 py-2 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] transition-colors cursor-pointer"
          >
            <Brain className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
            <span>Smart Memory &amp; Privacy</span>
          </button>

          {/* Cloud Account Quick Row */}
          <button
            type="button"
            onClick={() => {
              onOpenSettings('account');
              onClose();
            }}
            data-testid="sidebar-account-btn"
            className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-[#E7E5E4] dark:border-cyan-500/15 bg-white dark:bg-[#0B1420] hover:border-[var(--nova-accent-border)] px-2.5 py-2 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {cloudUser ? (
                cloudUser.photoURL && !avatarFailed ? (
                  <img
                    src={cloudUser.photoURL}
                    alt={cloudUser.displayName || 'Account'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-7 w-7 shrink-0 rounded-full object-cover border border-[#E7E5E4] dark:border-[#2A303A]"
                  />
                ) : (
                  <span className="nova-accent-bg flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                    {userInitial}
                  </span>
                )
              ) : (
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F5F5F4] dark:bg-[#132234] text-[#71717A]">
                  <LogIn className="h-3.5 w-3.5" />
                </span>
              )}

              <div className="min-w-0">
                <div className="text-xs font-semibold truncate text-[#18181B] dark:text-[#F4F4F5]">
                  {cloudUser ? cloudUser.displayName || 'Signed In' : 'Cloud Sync Off'}
                </div>
                <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF] truncate">
                  {cloudUser
                    ? cloudSyncState === 'offline'
                      ? 'Offline · Cached locally'
                      : cloudSyncState === 'syncing'
                      ? 'Syncing chats...'
                      : cloudSyncState === 'error'
                      ? 'Sync attention needed'
                      : 'Multi-device cloud sync on'
                    : 'Sign in to sync across devices'}
                </div>
              </div>
            </div>

            <span className="shrink-0 text-[#71717A]">
              {cloudSyncState === 'syncing' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin nova-accent-text" />
              ) : cloudSyncState === 'offline' ? (
                <CloudOff className="h-3.5 w-3.5 text-amber-500" />
              ) : cloudUser ? (
                <Cloud className="h-3.5 w-3.5 nova-accent-text" />
              ) : (
                <CloudOff className="h-3.5 w-3.5" />
              )}
            </span>
          </button>

          {conversations.length > 0 && (
            <div>
              {confirmClearAll ? (
                <div className="flex items-center justify-between rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-2.5 py-2 text-xs">
                  <span className="font-medium text-red-700 dark:text-red-300">Clear all chats?</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAllConversations();
                        setConfirmClearAll(false);
                      }}
                      className="rounded-lg bg-red-600 px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="rounded-lg px-2 py-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA] cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs text-[#71717A] dark:text-[#9CA3AF] hover:bg-red-50 dark:hover:bg-red-950/30 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear All History</span>
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              data-testid="sidebar-theme-toggle"
              aria-label={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[#E7E5E4] dark:border-cyan-500/15 bg-white dark:bg-[#0B1420] px-3 py-2 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[var(--nova-accent-border)] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 nova-accent-text" />
                  <span>Dark</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="sidebar-settings-btn"
              onClick={() => {
                onOpenSettings('general');
                onClose();
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[#E7E5E4] dark:border-cyan-500/15 bg-white dark:bg-[#0B1420] px-3 py-2 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[var(--nova-accent-border)] transition-colors cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5 text-[#71717A] dark:text-[#9CA3AF]" />
              <span>Settings</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
