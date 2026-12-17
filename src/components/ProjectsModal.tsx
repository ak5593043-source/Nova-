import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  X,
  Plus,
  FolderKanban,
  CheckCircle2,
  Circle,
  Clock,
  Trash2,
  Activity,
  Code2,
  Sparkles,
  CalendarPlus,
  AlertTriangle,
  Upload,
  ShieldAlert,
  Flag,
  ChevronLeft,
  Check,
  MessageSquare,
} from 'lucide-react';
import type { Conversation } from '../types/chat.ts';
import type {
  CodeAuditReport,
  ProjectItem,
  ProjectStatus,
  TaskPriority,
  TaskStatus,
} from '../types/project.ts';
import {
  analyzeSourceCodeFile,
  computeProjectHealth,
  createProjectId,
  generateProactiveInsights,
  MAX_MILESTONES_PER_PROJECT,
  MAX_PROJECTS_PER_USER,
  MAX_TASKS_PER_PROJECT,
} from '../utils/projectIntelligence.ts';

interface ProjectsModalProps {
  isOpen: boolean;
  onClose: () => void;
  projects: ProjectItem[];
  conversations: Conversation[];
  isSignedIn: boolean;
  onSaveProject: (project: ProjectItem) => void;
  onDeleteProject: (projectId: string) => void;
  onLaunchChatPrompt: (prompt: string) => void;
}

type DetailTab = 'plan' | 'health' | 'code';

function downloadProjectReminderIcs(title: string, isoDate?: string, details?: string) {
  const safeTitle = title.replace(/[\r\n;,]+/g, ' ').trim().slice(0, 120) || 'Xenosh Project Reminder';
  const safeDetails = (details || 'Created from Xenosh Project Manager')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 300);

  const baseDate =
    isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)
      ? new Date(`${isoDate}T09:00:00`)
      : new Date(Date.now() + 24 * 60 * 60 * 1000);
  const start = Number.isNaN(baseDate.getTime()) ? new Date(Date.now() + 3600_000) : baseDate;
  const end = new Date(start.getTime() + 60 * 60 * 1000);

  const fmt = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Xenosh//Project Manager//EN',
    'BEGIN:VEVENT',
    `UID:xenosh-proj-${Date.now()}@xenosh.app`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${safeTitle}`,
    `DESCRIPTION:${safeDetails}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36) || 'reminder'}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const STATUS_LABELS: Record<ProjectStatus, string> = {
  planning: 'Planning',
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
};

const NEXT_TASK_STATUS: Record<TaskStatus, TaskStatus> = {
  todo: 'in_progress',
  in_progress: 'done',
  done: 'todo',
};

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  isOpen,
  onClose,
  projects,
  conversations,
  isSignedIn,
  onSaveProject,
  onDeleteProject,
  onLaunchChatPrompt,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('plan');
  const [creating, setCreating] = useState(false);

  // Create form state
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newDeadline, setNewDeadline] = useState('');
  const [newStatus, setNewStatus] = useState<ProjectStatus>('active');

  // Task & milestone form state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('medium');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [newMilestoneDate, setNewMilestoneDate] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [notesSavedToast, setNotesSavedToast] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [savedIcsId, setSavedIcsId] = useState<string | null>(null);

  // Code audit state
  const [auditFilename, setAuditFilename] = useState('snippet.ts');
  const [auditCode, setAuditCode] = useState('');
  const [auditReport, setAuditReport] = useState<CodeAuditReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedId) || null,
    [projects, selectedId]
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (creating) setCreating(false);
        else if (selectedId) setSelectedId(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, creating, selectedId, onClose]);

  useEffect(() => {
    if (selectedProject) {
      setNotesDraft(selectedProject.notes || '');
      setConfirmDeleteId(null);
    }
  }, [selectedProject?.id]);

  const proactiveInsights = useMemo(
    () => generateProactiveInsights(projects, conversations),
    [projects, conversations]
  );

  const selectedHealth = useMemo(
    () => (selectedProject ? computeProjectHealth(selectedProject) : null),
    [selectedProject]
  );

  if (!isOpen) return null;

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName || projects.length >= MAX_PROJECTS_PER_USER) return;
    const now = Date.now();
    const created: ProjectItem = {
      id: createProjectId('proj'),
      name: cleanName.slice(0, 120),
      description: newDescription.trim().slice(0, 2000),
      status: newStatus,
      ...(newDeadline ? { deadline: newDeadline } : {}),
      tasks: [],
      milestones: [],
      notes: '',
      createdAt: now,
      updatedAt: now,
    };
    onSaveProject(created);
    setNewName('');
    setNewDescription('');
    setNewDeadline('');
    setNewStatus('active');
    setCreating(false);
    setSelectedId(created.id);
    setDetailTab('plan');
  };

  const updateSelected = (updater: (p: ProjectItem) => ProjectItem) => {
    if (!selectedProject) return;
    const next = updater(selectedProject);
    onSaveProject({ ...next, updatedAt: Date.now() });
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    const title = newTaskTitle.trim();
    if (!title || selectedProject.tasks.length >= MAX_TASKS_PER_PROJECT) return;
    updateSelected((p) => ({
      ...p,
      tasks: [
        ...p.tasks,
        {
          id: createProjectId('task'),
          title: title.slice(0, 200),
          status: 'todo',
          priority: newTaskPriority,
          ...(newTaskDue ? { dueDate: newTaskDue } : {}),
        },
      ],
    }));
    setNewTaskTitle('');
    setNewTaskDue('');
    setNewTaskPriority('medium');
  };

  const handleCycleTaskStatus = (taskId: string) => {
    updateSelected((p) => ({
      ...p,
      tasks: p.tasks.map((t) =>
        t.id === taskId ? { ...t, status: NEXT_TASK_STATUS[t.status] } : t
      ),
    }));
  };

  const handleDeleteTask = (taskId: string) => {
    updateSelected((p) => ({
      ...p,
      tasks: p.tasks.filter((t) => t.id !== taskId),
    }));
  };

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    const title = newMilestoneTitle.trim();
    if (!title || selectedProject.milestones.length >= MAX_MILESTONES_PER_PROJECT) return;
    updateSelected((p) => ({
      ...p,
      milestones: [
        ...p.milestones,
        {
          id: createProjectId('ms'),
          title: title.slice(0, 160),
          completed: false,
          ...(newMilestoneDate ? { targetDate: newMilestoneDate } : {}),
        },
      ],
    }));
    setNewMilestoneTitle('');
    setNewMilestoneDate('');
  };

  const handleToggleMilestone = (msId: string) => {
    updateSelected((p) => ({
      ...p,
      milestones: p.milestones.map((m) =>
        m.id === msId ? { ...m, completed: !m.completed } : m
      ),
    }));
  };

  const handleDeleteMilestone = (msId: string) => {
    updateSelected((p) => ({
      ...p,
      milestones: p.milestones.filter((m) => m.id !== msId),
    }));
  };

  const handleSaveNotes = () => {
    if (!selectedProject) return;
    updateSelected((p) => ({ ...p, notes: notesDraft.slice(0, 12000) }));
    setNotesSavedToast(true);
    setTimeout(() => setNotesSavedToast(false), 1800);
  };

  const handleCodeFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const bounded = text.slice(0, 60000);
    setAuditFilename(file.name);
    setAuditCode(bounded);
    setAuditReport(analyzeSourceCodeFile(file.name, bounded));
    e.target.value = '';
  };

  const handleRunLocalAudit = () => {
    if (!auditCode.trim()) return;
    setAuditReport(analyzeSourceCodeFile(auditFilename.trim() || 'snippet.ts', auditCode));
  };

  const handleAskXenoshCodeReview = () => {
    if (!auditCode.trim()) return;
    const snippet = auditCode.slice(0, 4500);
    const findingsText = auditReport?.findings.length
      ? `\nLocal static scan flagged:\n${auditReport.findings
          .map((f) => `- [${f.severity.toUpperCase()}]${f.line ? ` Line ${f.line}:` : ''} ${f.title}`)
          .join('\n')}`
      : '';
    onLaunchChatPrompt(
      `Review my project file "${auditFilename}"${selectedProject ? ` (Project: ${selectedProject.name})` : ''} for bugs, security risks, and performance optimizations. Provide clear proposed patches only — do not assume any changes are applied without my approval.${findingsText}\n\n\`\`\`\n${snippet}\n\`\`\``
    );
  };

  const handleTriggerIcs = (id: string, title: string, isoDate?: string, details?: string) => {
    downloadProjectReminderIcs(title, isoDate, details);
    setSavedIcsId(id);
    setTimeout(() => setSavedIcsId(null), 2000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Xenosh Project Manager"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="nova-settings-modal flex h-[90dvh] sm:h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] sm:rounded-[30px] shadow-2xl">
        {/* Header */}
        <div className="nova-settings-header flex items-center justify-between gap-2 px-4 py-3.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {(selectedProject || creating) && (
              <button
                type="button"
                onClick={() => {
                  setCreating(false);
                  setSelectedId(null);
                  setAuditReport(null);
                }}
                aria-label="Back to projects"
                className="nova-settings-icon-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#3F3F46] dark:text-[#E4E4E7] cursor-pointer"
              >
                <ChevronLeft className="h-4.5 w-4.5" />
              </button>
            )}
            <FolderKanban className="h-5 w-5 nova-accent-text shrink-0" />
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold tracking-tight text-[#18181B] dark:text-white truncate">
                {creating
                  ? 'New Project'
                  : selectedProject
                  ? selectedProject.name
                  : 'Projects & Intelligence'}
              </h2>
              <p className="text-[11px] text-[#71717A] dark:text-[#9CA3AF] truncate">
                {selectedProject
                  ? `${STATUS_LABELS[selectedProject.status]}${selectedProject.deadline ? ` · Due ${selectedProject.deadline}` : ''}`
                  : isSignedIn
                  ? 'Synced privately to your account · Connected to chat Context Bridge'
                  : 'Stored privately on this device · Sign in for multi-device sync'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!selectedProject && !creating && (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="nova-accent-bg flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Project Manager"
              className="nova-settings-icon-btn flex h-9 w-9 items-center justify-center rounded-full text-[#52525B] dark:text-[#D4D4D8] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {creating ? (
            <form onSubmit={handleCreateProject} className="nova-settings-card rounded-[26px] p-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#27272A] dark:text-[#E4E4E7] mb-1">
                  Project Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Xenosh Android Release, JEE Physics Prep, Home Renovation"
                  className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#27272A] dark:text-[#E4E4E7] mb-1">
                  Goal / Summary
                </label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="What are you building, studying, or planning?"
                  className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#27272A] dark:text-[#E4E4E7] mb-1">
                    Status
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as ProjectStatus)}
                    className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  >
                    <option value="planning">Planning</option>
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#27272A] dark:text-[#E4E4E7] mb-1">
                    Target Deadline (optional)
                  </label>
                  <input
                    type="date"
                    value={newDeadline}
                    onChange={(e) => setNewDeadline(e.target.value)}
                    className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="rounded-full px-4 py-2 text-xs font-medium text-[#71717A] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="nova-accent-bg flex min-h-[40px] items-center gap-1.5 rounded-full px-5 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create Project</span>
                </button>
              </div>
            </form>
          ) : selectedProject && selectedHealth ? (
            <>
              {/* Project Detail Tabs */}
              <div className="nova-settings-tile grid grid-cols-3 rounded-full p-1">
                {(
                  [
                    { id: 'plan', label: 'Tasks & Plan', icon: CheckCircle2 },
                    { id: 'health', label: `Health (${selectedHealth.score})`, icon: Activity },
                    { id: 'code', label: 'Code Audit', icon: Code2 },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = detailTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDetailTab(tab.id)}
                      className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-2 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'nova-accent-bg'
                          : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {detailTab === 'plan' && (
                <div className="space-y-4">
                  {/* Project Meta & Quick Chat Bridge */}
                  <div className="nova-settings-card rounded-[24px] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Project status"
                          value={selectedProject.status}
                          onChange={(e) =>
                            updateSelected((p) => ({
                              ...p,
                              status: e.target.value as ProjectStatus,
                            }))
                          }
                          className="nova-settings-input rounded-full px-3 py-1.5 text-xs font-semibold text-[#18181B] dark:text-white focus:outline-none"
                        >
                          <option value="planning">Planning</option>
                          <option value="active">Active</option>
                          <option value="paused">Paused</option>
                          <option value="completed">Completed</option>
                        </select>
                        <input
                          type="date"
                          aria-label="Project deadline"
                          value={selectedProject.deadline || ''}
                          onChange={(e) =>
                            updateSelected((p) => ({
                              ...p,
                              deadline: e.target.value || undefined,
                            }))
                          }
                          className="nova-settings-input rounded-full px-3 py-1.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onLaunchChatPrompt(
                              `Help me plan and execute my next steps for project "${selectedProject.name}". Review my current open tasks and suggest priorities.`
                            )
                          }
                          className="nova-accent-bg flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>Work in Chat</span>
                        </button>
                        {confirmDeleteId === selectedProject.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteProject(selectedProject.id);
                              setSelectedId(null);
                              setConfirmDeleteId(null);
                            }}
                            className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            Confirm Delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(selectedProject.id)}
                            aria-label="Delete project"
                            className="nova-settings-icon-btn flex h-8 w-8 items-center justify-center rounded-full text-[#71717A] hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {selectedProject.description && (
                      <p className="text-xs leading-relaxed text-[#52525B] dark:text-[#D4D4D8]">
                        {selectedProject.description}
                      </p>
                    )}

                    {/* Progress bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                        <span>
                          {selectedHealth.completedTasks}/{selectedHealth.totalTasks} tasks done
                        </span>
                        <span className="font-semibold text-[#18181B] dark:text-white">
                          {selectedHealth.completionPct}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.1]">
                        <div
                          className="nova-accent-bg h-full rounded-full transition-all duration-300"
                          style={{ width: `${selectedHealth.completionPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Tasks */}
                  <div className="nova-settings-card rounded-[24px] p-4 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#52525B] dark:text-[#A1A1AA]">
                      Tasks
                    </h3>
                    <form onSubmit={handleAddTask} className="space-y-2">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newTaskTitle}
                          onChange={(e) => setNewTaskTitle(e.target.value)}
                          placeholder="Add a concrete task..."
                          className="nova-settings-input flex-1 rounded-full px-3.5 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!newTaskTitle.trim()}
                          className="nova-accent-bg flex items-center gap-1 rounded-full px-3.5 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add</span>
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Task priority"
                          value={newTaskPriority}
                          onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
                          className="nova-settings-input rounded-full px-3 py-1 text-[11px] text-[#18181B] dark:text-white focus:outline-none"
                        >
                          <option value="high">High priority</option>
                          <option value="medium">Medium priority</option>
                          <option value="low">Low priority</option>
                        </select>
                        <input
                          type="date"
                          aria-label="Task due date"
                          value={newTaskDue}
                          onChange={(e) => setNewTaskDue(e.target.value)}
                          className="nova-settings-input rounded-full px-3 py-1 text-[11px] text-[#18181B] dark:text-white focus:outline-none"
                        />
                      </div>
                    </form>

                    {selectedProject.tasks.length === 0 ? (
                      <p className="text-xs text-[#71717A] dark:text-[#9CA3AF] py-2">
                        No tasks yet. Add your first task or tap &ldquo;Work in Chat&rdquo; to generate a plan.
                      </p>
                    ) : (
                      <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                        {selectedProject.tasks.map((task) => (
                          <div
                            key={task.id}
                            className="flex items-center justify-between gap-2.5 py-2.5"
                          >
                            <button
                              type="button"
                              onClick={() => handleCycleTaskStatus(task.id)}
                              className="flex flex-1 items-start gap-2.5 text-left min-w-0 cursor-pointer"
                            >
                              {task.status === 'done' ? (
                                <CheckCircle2 className="h-4.5 w-4.5 text-emerald-500 shrink-0 mt-0.5" />
                              ) : task.status === 'in_progress' ? (
                                <Clock className="h-4.5 w-4.5 text-amber-500 shrink-0 mt-0.5" />
                              ) : (
                                <Circle className="h-4.5 w-4.5 text-[#A1A1AA] shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0">
                                <div
                                  className={`text-xs font-medium break-words ${
                                    task.status === 'done'
                                      ? 'line-through text-[#71717A]'
                                      : 'text-[#18181B] dark:text-[#F4F4F5]'
                                  }`}
                                >
                                  {task.title}
                                </div>
                                <div className="text-[10.5px] text-[#71717A] dark:text-[#9CA3AF]">
                                  {task.status === 'in_progress'
                                    ? 'In progress'
                                    : task.status === 'done'
                                    ? 'Done'
                                    : 'To do'}{' '}
                                  · {task.priority} priority
                                  {task.dueDate ? ` · Due ${task.dueDate}` : ''}
                                </div>
                              </div>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              {task.dueDate && task.status !== 'done' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleTriggerIcs(
                                      task.id,
                                      `${selectedProject.name}: ${task.title}`,
                                      task.dueDate,
                                      `Priority: ${task.priority}`
                                    )
                                  }
                                  title="Download .ics calendar reminder"
                                  className="rounded-full p-1.5 text-[#71717A] hover:text-[#18181B] dark:hover:text-white cursor-pointer"
                                >
                                  {savedIcsId === task.id ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  ) : (
                                    <CalendarPlus className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteTask(task.id)}
                                aria-label="Delete task"
                                className="rounded-full p-1.5 text-[#A1A1AA] hover:text-red-500 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Milestones */}
                  <div className="nova-settings-card rounded-[24px] p-4 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#52525B] dark:text-[#A1A1AA]">
                      Milestones
                    </h3>
                    <form onSubmit={handleAddMilestone} className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={newMilestoneTitle}
                        onChange={(e) => setNewMilestoneTitle(e.target.value)}
                        placeholder="Add milestone (e.g., Beta launch)"
                        className="nova-settings-input flex-1 min-w-[160px] rounded-full px-3.5 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
                      />
                      <input
                        type="date"
                        value={newMilestoneDate}
                        onChange={(e) => setNewMilestoneDate(e.target.value)}
                        className="nova-settings-input rounded-full px-3 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!newMilestoneTitle.trim()}
                        className="nova-accent-bg rounded-full px-3.5 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        Add
                      </button>
                    </form>

                    {selectedProject.milestones.length > 0 && (
                      <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                        {selectedProject.milestones.map((ms) => (
                          <div key={ms.id} className="flex items-center justify-between gap-2 py-2">
                            <button
                              type="button"
                              onClick={() => handleToggleMilestone(ms.id)}
                              className="flex flex-1 items-center gap-2 text-left cursor-pointer"
                            >
                              <Flag
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  ms.completed ? 'text-emerald-500' : 'nova-accent-text'
                                }`}
                              />
                              <span
                                className={`text-xs ${
                                  ms.completed
                                    ? 'line-through text-[#71717A]'
                                    : 'text-[#18181B] dark:text-white'
                                }`}
                              >
                                {ms.title}
                                {ms.targetDate ? ` · ${ms.targetDate}` : ''}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteMilestone(ms.id)}
                              aria-label="Delete milestone"
                              className="rounded-full p-1 text-[#A1A1AA] hover:text-red-500 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Project Notes (Connected to Chat Context Bridge) */}
                  <div className="nova-settings-card rounded-[24px] p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#52525B] dark:text-[#A1A1AA]">
                        Project Notes & Decisions
                      </h3>
                      <button
                        type="button"
                        onClick={handleSaveNotes}
                        className="nova-accent-bg rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer"
                      >
                        {notesSavedToast ? 'Saved' : 'Save Notes'}
                      </button>
                    </div>
                    <textarea
                      rows={4}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      placeholder="Architecture notes, key links, research takeaways, or constraints..."
                      className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 text-xs text-[#18181B] dark:text-white focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {detailTab === 'health' && (
                <div className="space-y-4">
                  <div className="nova-settings-card rounded-[26px] p-5 space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wider text-[#71717A] dark:text-[#9CA3AF]">
                          Project Health Score
                        </div>
                        <div className="mt-1 flex items-baseline gap-2">
                          <span className="text-3xl font-extrabold text-[#18181B] dark:text-white">
                            {selectedHealth.score}
                          </span>
                          <span className="text-xs text-[#71717A]">/ 100</span>
                          <span
                            className={`ml-1 text-xs font-bold ${
                              selectedHealth.label === 'Healthy'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : selectedHealth.label === 'Needs Attention'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {selectedHealth.label}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onLaunchChatPrompt(
                            `Analyze my "${selectedProject.name}" project health report (Score ${selectedHealth.score}/100, ${selectedHealth.completionPct}% complete, ${selectedHealth.overdueTasks.length} overdue tasks). Give me a crisp recovery and optimization plan.`
                          )
                        }
                        className="nova-accent-bg flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Optimize in Chat</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <div className="nova-settings-tile rounded-2xl p-3">
                        <div className="text-base font-bold text-[#18181B] dark:text-white">
                          {selectedHealth.completionPct}%
                        </div>
                        <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">Completion</div>
                      </div>
                      <div className="nova-settings-tile rounded-2xl p-3">
                        <div className="text-base font-bold text-[#18181B] dark:text-white">
                          {selectedHealth.overdueTasks.length}
                        </div>
                        <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">Overdue</div>
                      </div>
                      <div className="nova-settings-tile rounded-2xl p-3">
                        <div className="text-base font-bold text-[#18181B] dark:text-white">
                          {selectedHealth.completedMilestones}/{selectedHealth.totalMilestones}
                        </div>
                        <div className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">Milestones</div>
                      </div>
                    </div>

                    {selectedHealth.risks.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Detected Risks</span>
                        </div>
                        <ul className="space-y-1 text-xs text-[#27272A] dark:text-[#E4E4E7] list-disc pl-5">
                          {selectedHealth.risks.map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="text-xs font-bold text-[#18181B] dark:text-white">
                        Recommended Next Steps
                      </div>
                      <ul className="space-y-1 text-xs text-[#27272A] dark:text-[#E4E4E7] list-disc pl-5">
                        {selectedHealth.recommendations.map((rec, i) => (
                          <li key={i}>{rec}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {detailTab === 'code' && (
                <div className="space-y-4">
                  <div className="nova-settings-card rounded-[26px] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-[#18181B] dark:text-white">
                          Read-Only Code & Security Analyzer
                        </h3>
                        <p className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                          Scan a file locally for secrets, unsafe DOM sinks, and bugs. Xenosh never modifies or deploys code without your permission.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="nova-settings-tile flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-[#18181B] dark:text-white cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Upload File</span>
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".ts,.tsx,.js,.jsx,.py,.json,.html,.css,.java,.kt,.sql,.md,.txt"
                        className="hidden"
                        onChange={handleCodeFileUpload}
                      />
                    </div>

                    <input
                      type="text"
                      value={auditFilename}
                      onChange={(e) => setAuditFilename(e.target.value)}
                      placeholder="Filename (e.g., auth.ts)"
                      className="nova-settings-input w-full rounded-2xl px-3.5 py-2 text-xs text-[#18181B] dark:text-white focus:outline-none"
                    />

                    <textarea
                      rows={6}
                      value={auditCode}
                      onChange={(e) => setAuditCode(e.target.value)}
                      placeholder="Paste source code here or upload a file above..."
                      className="nova-settings-input w-full rounded-2xl px-3.5 py-2.5 font-mono text-[11.5px] text-[#18181B] dark:text-white focus:outline-none"
                    />

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleRunLocalAudit}
                        disabled={!auditCode.trim()}
                        className="nova-settings-tile flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-[#18181B] dark:text-white disabled:opacity-40 cursor-pointer"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        <span>Run Local Scan</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleAskXenoshCodeReview}
                        disabled={!auditCode.trim()}
                        className="nova-accent-bg flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Deep Review in Chat</span>
                      </button>
                    </div>
                  </div>

                  {auditReport && (
                    <div className="nova-settings-card rounded-[26px] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-bold text-[#18181B] dark:text-white">
                          Scan Result: {auditReport.filename} ({auditReport.lineCount} lines)
                        </div>
                        <span className="text-xs font-bold nova-accent-text">
                          Score {auditReport.score}/100
                        </span>
                      </div>
                      <p className="text-xs text-[#52525B] dark:text-[#D4D4D8]">{auditReport.summary}</p>
                      {auditReport.findings.length > 0 && (
                        <div className="space-y-2">
                          {auditReport.findings.map((f, idx) => (
                            <div
                              key={idx}
                              className="nova-settings-tile rounded-2xl p-3 space-y-1 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#18181B] dark:text-white">
                                  {f.title}
                                </span>
                                <span
                                  className={`text-[10px] font-bold uppercase ${
                                    f.severity === 'high'
                                      ? 'text-red-500'
                                      : f.severity === 'medium'
                                      ? 'text-amber-500'
                                      : 'text-sky-500'
                                  }`}
                                >
                                  {f.severity}
                                  {f.line ? ` · L${f.line}` : ''}
                                </span>
                              </div>
                              <p className="text-[11.5px] text-[#52525B] dark:text-[#D4D4D8]">
                                {f.detail}
                              </p>
                              <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                                Fix: {f.suggestion}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Proactive Intelligence Strip */}
              {proactiveInsights.length > 0 && (
                <div className="nova-settings-card rounded-[26px] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 nova-accent-text" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#27272A] dark:text-[#E4E4E7]">
                        Proactive Next Steps
                      </h3>
                    </div>
                    <span className="text-[10.5px] text-[#71717A] dark:text-[#9CA3AF]">
                      On-demand · No background tracking
                    </span>
                  </div>

                  <div className="space-y-2">
                    {proactiveInsights.map((insight) => (
                      <div
                        key={insight.id}
                        className="nova-settings-tile flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl p-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#18181B] dark:text-white">
                            {insight.title}
                          </div>
                          <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                            {insight.detail}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {insight.dueDate && (
                            <button
                              type="button"
                              onClick={() =>
                                handleTriggerIcs(
                                  insight.id,
                                  insight.title,
                                  insight.dueDate,
                                  insight.detail
                                )
                              }
                              className="nova-settings-icon-btn flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-[#27272A] dark:text-[#E4E4E7] cursor-pointer"
                            >
                              {savedIcsId === insight.id ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-500" />
                                  <span>Saved</span>
                                </>
                              ) : (
                                <>
                                  <CalendarPlus className="h-3 w-3" />
                                  <span>.ics</span>
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onLaunchChatPrompt(insight.suggestedPrompt)}
                            className="nova-accent-bg flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-semibold cursor-pointer"
                          >
                            <span>Ask Xenosh</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Projects Grid / Empty State */}
              {projects.length === 0 ? (
                <div className="nova-settings-card rounded-[26px] p-8 text-center space-y-3">
                  <FolderKanban className="h-10 w-10 mx-auto nova-accent-text opacity-85" />
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-[#18181B] dark:text-white">
                      Start Your First Project
                    </h3>
                    <p className="text-xs text-[#71717A] dark:text-[#9CA3AF] max-w-sm mx-auto leading-relaxed">
                      Track goals, tasks, deadlines, health scores, and code reviews in one place. Xenosh automatically bridges your active projects into chat.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCreating(true)}
                    className="nova-accent-bg inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-5 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Create Project</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {projects.map((project) => {
                    const health = computeProjectHealth(project);
                    return (
                      <button
                        key={project.id}
                        type="button"
                        onClick={() => {
                          setSelectedId(project.id);
                          setDetailTab('plan');
                        }}
                        className="nova-settings-card w-full rounded-[24px] p-4 text-left transition-transform active:scale-[0.99] cursor-pointer space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#18181B] dark:text-white truncate">
                              {project.name}
                            </div>
                            {project.description && (
                              <p className="text-xs text-[#71717A] dark:text-[#9CA3AF] line-clamp-1 mt-0.5">
                                {project.description}
                              </p>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className={`text-xs font-bold ${
                                health.score >= 75
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : health.score >= 50
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              Health {health.score}
                            </div>
                            <div className="text-[10.5px] text-[#71717A] dark:text-[#9CA3AF]">
                              {STATUS_LABELS[project.status]}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
                          <span>
                            {health.completedTasks}/{health.totalTasks} tasks
                            {health.overdueTasks.length > 0 && (
                              <span className="text-red-500 font-semibold">
                                {' '}
                                · {health.overdueTasks.length} overdue
                              </span>
                            )}
                          </span>
                          <span>
                            {project.deadline ? `Due ${project.deadline}` : `${health.completionPct}% done`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
