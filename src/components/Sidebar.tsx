import React, { useState, useMemo, useRef } from 'react';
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
  FolderKanban,
} from 'lucide-react';
import { Conversation, ThemeMode } from '../types/chat.ts';
import {
  filterSidebarConversations,
  countSidebarBuckets,
  type SidebarViewTab,
} from '../utils/chatVault.ts';
import type { CloudSyncState } from '../hooks/useCloudSync.ts';
import { NovaLogo } from './NovaLogo.tsx';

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
  onOpenProjects?: () => void;
  projectCount?: number;
  hasProjectAlert?: boolean;
  onClearAllConversations: () => void;
  cloudUser?: {
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
  } | null;
  cloudSyncState?: CloudSyncState;
  isOnline?: boolean;
}

/**
 * ChatGPT-Style Three-Lines (≡) Slide-Over Navigation Drawer:
 * Houses New Chat, Companion Quick Switch, Chat History, Smart Memory shortcut,
 * Phone PWA Install, Cloud Sync Account, Theme toggle, and Settings cleanly
 * on both desktop and mobile without any cluttered corner website icons.
 */
const SidebarInner: React.FC<SidebarProps> = ({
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
  onOpenProjects,
  projectCount = 0,
  hasProjectAlert = false,
  onClearAllConversations,
  cloudUser,
  cloudSyncState = 'signed-out',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<SidebarViewTab>('active');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const buckets = useMemo(() => countSidebarBuckets(conversations), [conversations]);

  const activeConversations = useMemo(
    () => filterSidebarConversations(conversations, 'active', searchQuery, unlockedIds),
    [conversations, searchQuery, unlockedIds]
  );

  const archivedConversations = useMemo(
    () => filterSidebarConversations(conversations, 'archived', searchQuery, unlockedIds),
    [conversations, searchQuery, unlockedIds]
  );

  const handleChatsBoxTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) {
      touchStartRef.current = { x: t.clientX, y: t.clientY };
    }
  };

  const handleChatsBoxTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // Horizontal swipe with clear intent switches smoothly between Chats and Archived
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && activeTab === 'active') setActiveTab('archived');
      else if (dx > 0 && activeTab === 'archived') setActiveTab('active');
    }
  };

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
      <div
        aria-hidden={!isOpen}
        className={`fixed inset-0 z-40 bg-black/32 dark:bg-black/52 backdrop-blur-sm transition-opacity duration-250 ease-out ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
      />

      <aside
        data-testid="nova-sidebar"
        className={`nova-glass-drawer fixed left-2.5 top-[calc(max(env(safe-area-inset-top,0px),var(--nova-status-bar-top,0px))+8px)] bottom-[calc(max(env(safe-area-inset-bottom,0px),var(--nova-nav-bar-bottom,0px))+8px)] z-50 flex w-[304px] max-w-[calc(89vw-12px)] flex-col overflow-hidden rounded-[28px] will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          isOpen ? 'translate-x-0' : '-translate-x-[calc(100%+20px)]'
        }`}
      >
        {/* Top Row: Brand Wordmark + Glass Close Button */}
        <div className="nova-settings-header flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <NovaLogo size={26} />
            <span className="text-sm font-bold tracking-[0.14em] text-[#18181B] dark:text-[#F4F4F5] select-none">
              Xenosh 2.1 Pro
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu drawer"
            className="nova-settings-icon-btn flex h-8 w-8 items-center justify-center rounded-full text-[#52525B] dark:text-[#D4D4D8] hover:text-[#18181B] dark:hover:text-white hover:scale-[1.04] active:scale-[0.96] transition-transform cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* New Chat + Glass Search Controls */}
        <div className="px-3 pt-3 pb-2.5 space-y-2">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onClose();
            }}
            className="nova-accent-glow-btn flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold cursor-pointer"
          >
            <Plus className="h-4 w-4" strokeWidth={2.4} />
            <span>New Chat</span>
          </button>

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3.5 z-10 h-3.5 w-3.5 text-[#71717A] dark:text-[#A1A1AA]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats..."
              className="nova-settings-input w-full rounded-full py-2 pl-9 pr-3.5 text-xs text-[#18181B] dark:text-[#F4F4F5] placeholder-[#71717A] dark:placeholder-[#9CA3AF] focus:outline-none"
            />
          </div>
        </div>

        {/* Dedicated Floating Glowing Blurred-Glass Box for Chats / Archived with Smooth Slide System */}
        <div
          onTouchStart={handleChatsBoxTouchStart}
          onTouchEnd={handleChatsBoxTouchEnd}
          className="nova-glass-chat-box mx-3 mb-2.5 flex flex-1 min-h-0 flex-col overflow-hidden rounded-[26px] p-2.5"
        >
          {/* Active / Archived Sliding Pill Segmented Switch */}
          <div className="pb-2">
            <div className="nova-settings-tile relative grid grid-cols-2 rounded-full p-1">
              {/* Smooth Sliding Active Glass Indicator */}
              <div
                aria-hidden="true"
                className={`nova-settings-tile-active pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  activeTab === 'archived' ? 'translate-x-full' : 'translate-x-0'
                }`}
              />
              <button
                type="button"
                onClick={() => setActiveTab('active')}
                data-testid="sidebar-tab-active"
                className={`relative z-10 flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-medium transition-colors duration-200 cursor-pointer ${
                  activeTab === 'active'
                    ? 'text-[var(--nova-accent-text)] dark:text-white font-semibold'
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
                className={`relative z-10 flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-medium transition-colors duration-200 cursor-pointer ${
                  activeTab === 'archived'
                    ? 'text-[var(--nova-accent-text)] dark:text-white font-semibold'
                    : 'text-[#52525B] dark:text-[#9CA3AF] hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                <Archive className="h-3 w-3" />
                <span>Archived</span>
                <span className="text-[10px] opacity-75">{buckets.archivedCount}</span>
              </button>
            </div>
          </div>

          {/* Horizontal Sliding 2-Pane Conversation Carousel (Chats <-> Archived) */}
          <div className="flex-1 min-h-0 overflow-hidden">
            <div
              className={`flex h-full w-[200%] will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                activeTab === 'archived' ? '-translate-x-1/2' : 'translate-x-0'
              }`}
            >
              {(['active', 'archived'] as const).map((paneTab) => {
                const paneList = paneTab === 'active' ? activeConversations : archivedConversations;
                return (
                  <div
                    key={paneTab}
                    className="w-1/2 h-full overflow-y-auto space-y-1 px-0.5"
                  >
                    {paneList.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-10 text-center px-3">
                        {paneTab === 'archived' ? (
                          <Archive className="h-7 w-7 text-[#A1A1AA] dark:text-[#52525B] mb-2" />
                        ) : (
                          <MessageSquare className="h-7 w-7 text-[#A1A1AA] dark:text-[#52525B] mb-2" />
                        )}
                        <p className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                          {searchQuery
                            ? 'No matching conversations'
                            : paneTab === 'archived'
                            ? 'No archived conversations'
                            : 'No conversations yet'}
                        </p>
                      </div>
                    ) : (
                      paneList.map((conv) => {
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
                            className={`group flex items-center justify-between rounded-2xl px-2.5 py-2 text-sm transition-all cursor-pointer ${
                              isActive
                                ? 'nova-settings-tile-active'
                                : 'text-[#27272A] dark:text-[#E4E4E7] hover:bg-white/45 dark:hover:bg-white/[0.08] border border-transparent'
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
                                  className="nova-settings-input w-full rounded-full px-2.5 py-1 text-xs text-[#18181B] dark:text-white focus:outline-none"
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
                                    <MessageSquare className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'nova-accent-text' : 'text-[#71717A] dark:text-[#9CA3AF]'}`} />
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
                                    className="rounded-full p-1.5 text-[#71717A] dark:text-[#A1A1AA] hover:bg-white/55 dark:hover:bg-white/[0.12] hover:text-[var(--nova-accent-text)] transition-colors cursor-pointer"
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
                                    className="rounded-full p-1.5 text-[#71717A] dark:text-[#A1A1AA] hover:bg-white/55 dark:hover:bg-white/[0.12] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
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
                                    className="rounded-full p-1.5 text-[#71717A] dark:text-[#A1A1AA] hover:bg-white/55 dark:hover:bg-white/[0.12] hover:text-[#18181B] dark:hover:text-white transition-colors cursor-pointer"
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
                                    className="rounded-full p-1.5 text-[#71717A] dark:text-[#A1A1AA] hover:bg-red-500/15 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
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
                );
              })}
            </div>
          </div>
        </div>

        {/* Clean Frosted-Glass Footer: Projects + Smart Memory + Account + Theme + Settings */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.09] px-3 pt-2.5 pb-3 space-y-2">
          {onOpenProjects && (
            <button
              type="button"
              data-testid="sidebar-projects-btn"
              onClick={() => {
                onOpenProjects();
                onClose();
              }}
              className="nova-settings-tile flex w-full items-center justify-between gap-2.5 rounded-2xl px-3 py-2 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] cursor-pointer"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <FolderKanban className="h-3.5 w-3.5 nova-accent-text shrink-0" />
                <span className="truncate">Projects &amp; Tasks</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0 text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                {hasProjectAlert && (
                  <span
                    aria-label="Overdue or urgent task"
                    className="h-2 w-2 rounded-full bg-amber-500"
                  />
                )}
                {projectCount > 0 && <span>{projectCount}</span>}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onOpenSettings('privacy');
              onClose();
            }}
            className="nova-settings-tile flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] cursor-pointer"
          >
            <Brain className="h-3.5 w-3.5 nova-accent-text shrink-0" />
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
            className="nova-settings-tile flex w-full items-center justify-between gap-2.5 rounded-2xl px-3 py-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {cloudUser ? (
                cloudUser.photoURL && !avatarFailed ? (
                  <img
                    src={cloudUser.photoURL}
                    alt={cloudUser.displayName || 'Account'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-7 w-7 shrink-0 rounded-full object-cover border border-black/10 dark:border-white/20"
                  />
                ) : (
                  <span className="nova-accent-bg flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                    {userInitial}
                  </span>
                )
              ) : (
                <span className="nova-settings-icon-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#71717A] dark:text-[#D4D4D8]">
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
                <div className="flex items-center justify-between rounded-2xl bg-red-500/12 backdrop-blur-md border border-red-500/25 px-3 py-2 text-xs">
                  <span className="font-medium text-red-700 dark:text-red-300">Clear all chats?</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAllConversations();
                        setConfirmClearAll(false);
                      }}
                      className="rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="rounded-full px-2.5 py-1 text-[11px] text-[#52525B] dark:text-[#D4D4D8] cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="flex w-full items-center gap-2 rounded-2xl px-3 py-1.5 text-xs text-[#71717A] dark:text-[#A1A1AA] hover:bg-red-500/12 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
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
              className="nova-settings-tile flex flex-1 items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] cursor-pointer"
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
              className="nova-settings-tile flex flex-1 items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5 text-[#52525B] dark:text-[#A1A1AA]" />
              <span>Settings</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};

export const Sidebar = React.memo(SidebarInner);
