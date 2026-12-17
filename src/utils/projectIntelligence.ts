import type { Conversation, Message } from '../types/chat.ts';
import type {
  CodeAuditFinding,
  CodeAuditReport,
  ProactiveInsight,
  ProjectHealthReport,
  ProjectItem,
  ProjectMilestone,
  ProjectStatus,
  ProjectTask,
  TaskPriority,
  TaskStatus,
} from '../types/project.ts';
import { sanitizeFirestoreId } from './cloudSync.ts';
import { tokenizeForRelevance } from './smartMemory.ts';

export const MAX_PROJECTS_PER_USER = 50;
export const MAX_TASKS_PER_PROJECT = 50;
export const MAX_MILESTONES_PER_PROJECT = 25;

const GUEST_PROJECTS_KEY = 'nova_guest_projects_v1';

function getUserProjectsStorageKey(uid: string | null): string {
  const safeUid = uid ? sanitizeFirestoreId(uid, '') : '';
  return safeUid ? `nova_uid_${safeUid}_projects_v1` : GUEST_PROJECTS_KEY;
}

export function createProjectId(prefix = 'proj'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function isValidIsoDate(val?: string): boolean {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

export function sanitizeProjectItem(raw: Partial<ProjectItem> & { id?: string }): ProjectItem {
  const now = Date.now();
  const validStatuses: ProjectStatus[] = ['planning', 'active', 'paused', 'completed'];
  const status: ProjectStatus = validStatuses.includes(raw.status as ProjectStatus)
    ? (raw.status as ProjectStatus)
    : 'active';

  const validTaskStatuses: TaskStatus[] = ['todo', 'in_progress', 'done'];
  const validPriorities: TaskPriority[] = ['low', 'medium', 'high'];

  const tasks: ProjectTask[] = Array.isArray(raw.tasks)
    ? raw.tasks
        .filter((t) => t && typeof t.title === 'string' && t.title.trim().length > 0)
        .slice(0, MAX_TASKS_PER_PROJECT)
        .map((t, idx) => ({
          id: sanitizeFirestoreId(t.id || `task_${idx + 1}`, `task_${idx + 1}`),
          title: t.title.trim().slice(0, 200),
          status: validTaskStatuses.includes(t.status) ? t.status : 'todo',
          priority: validPriorities.includes(t.priority) ? t.priority : 'medium',
          ...(isValidIsoDate(t.dueDate) ? { dueDate: t.dueDate!.trim() } : {}),
        }))
    : [];

  const milestones: ProjectMilestone[] = Array.isArray(raw.milestones)
    ? raw.milestones
        .filter((m) => m && typeof m.title === 'string' && m.title.trim().length > 0)
        .slice(0, MAX_MILESTONES_PER_PROJECT)
        .map((m, idx) => ({
          id: sanitizeFirestoreId(m.id || `ms_${idx + 1}`, `ms_${idx + 1}`),
          title: m.title.trim().slice(0, 160),
          completed: Boolean(m.completed),
          ...(isValidIsoDate(m.targetDate) ? { targetDate: m.targetDate!.trim() } : {}),
        }))
    : [];

  return {
    id: sanitizeFirestoreId(raw.id || createProjectId(), createProjectId()),
    name: String(raw.name || 'Untitled Project').trim().slice(0, 120) || 'Untitled Project',
    description: String(raw.description || '').trim().slice(0, 2000),
    status,
    ...(isValidIsoDate(raw.deadline) ? { deadline: raw.deadline!.trim() } : {}),
    tasks,
    milestones,
    notes: String(raw.notes || '').trim().slice(0, 12000),
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  };
}

export function loadUserProjects(uid: string | null): ProjectItem[] {
  try {
    const raw = localStorage.getItem(getUserProjectsStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, MAX_PROJECTS_PER_USER)
      .map((item) => sanitizeProjectItem(item))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function saveUserProjects(uid: string | null, projects: ProjectItem[]): void {
  try {
    const clean = projects.slice(0, MAX_PROJECTS_PER_USER).map((p) => sanitizeProjectItem(p));
    localStorage.setItem(getUserProjectsStorageKey(uid), JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildCloudProjectFields(uid: string, project: ProjectItem): Record<string, any> {
  const safe = sanitizeProjectItem(project);
  return {
    id: safe.id,
    userId: uid,
    name: safe.name,
    description: safe.description,
    status: safe.status,
    deadline: safe.deadline || '',
    tasks: safe.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      dueDate: t.dueDate || '',
    })),
    milestones: safe.milestones.map((m) => ({
      id: m.id,
      title: m.title,
      targetDate: m.targetDate || '',
      completed: Boolean(m.completed),
    })),
    notes: safe.notes,
    clientCreatedAt: Number(safe.createdAt) || Date.now(),
    clientUpdatedAt: Number(safe.updatedAt) || Date.now(),
  };
}

export function cloudDocToProject(docData: Record<string, any>): ProjectItem {
  return sanitizeProjectItem({
    id: String(docData.id || ''),
    name: String(docData.name || 'Untitled Project'),
    description: String(docData.description || ''),
    status: docData.status as ProjectStatus,
    deadline: typeof docData.deadline === 'string' && docData.deadline ? docData.deadline : undefined,
    tasks: Array.isArray(docData.tasks) ? docData.tasks : [],
    milestones: Array.isArray(docData.milestones) ? docData.milestones : [],
    notes: String(docData.notes || ''),
    createdAt: Number(docData.clientCreatedAt) || Date.now(),
    updatedAt: Number(docData.clientUpdatedAt) || Date.now(),
  });
}

export function mergeCloudAndLocalProjects(
  cloudProjects: ProjectItem[],
  localProjects: ProjectItem[]
): ProjectItem[] {
  const map = new Map<string, ProjectItem>();
  for (const p of localProjects) {
    map.set(p.id, sanitizeProjectItem(p));
  }
  for (const cp of cloudProjects) {
    const existing = map.get(cp.id);
    if (!existing || cp.updatedAt >= existing.updatedAt) {
      map.set(cp.id, sanitizeProjectItem(cp));
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_PROJECTS_PER_USER);
}

function daysUntilDate(isoDate: string, nowMs: number): number | null {
  if (!isValidIsoDate(isoDate)) return null;
  const target = new Date(`${isoDate}T23:59:59`).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - nowMs) / (1000 * 60 * 60 * 24));
}

/**
 * Deterministic Project Health Report (0–100 score + overdue/risk detection).
 */
export function computeProjectHealth(
  project: ProjectItem,
  nowMs = Date.now()
): ProjectHealthReport {
  const totalTasks = project.tasks.length;
  const completedTasks = project.tasks.filter((t) => t.status === 'done').length;
  const totalMilestones = project.milestones.length;
  const completedMilestones = project.milestones.filter((m) => m.completed).length;

  const completionPct =
    totalTasks > 0
      ? Math.round((completedTasks / totalTasks) * 100)
      : project.status === 'completed'
      ? 100
      : 0;

  const overdueTasks: ProjectTask[] = [];
  const dueSoonTasks: ProjectTask[] = [];

  for (const task of project.tasks) {
    if (task.status === 'done' || !task.dueDate) continue;
    const days = daysUntilDate(task.dueDate, nowMs);
    if (days === null) continue;
    if (days < 0) overdueTasks.push(task);
    else if (days <= 3) dueSoonTasks.push(task);
  }

  let score = 92;
  const risks: string[] = [];
  const recommendations: string[] = [];

  if (project.status === 'completed') {
    return {
      score: 100,
      label: 'Healthy',
      completionPct: 100,
      completedTasks,
      totalTasks,
      overdueTasks: [],
      dueSoonTasks: [],
      completedMilestones,
      totalMilestones,
      risks: [],
      recommendations: ['Project completed — archive lessons learned or start a follow-up milestone.'],
    };
  }

  if (totalTasks === 0) {
    score -= 18;
    risks.push('No actionable tasks defined yet.');
    recommendations.push('Break this project into 3–5 clear tasks with priorities and target dates.');
  }

  if (overdueTasks.length > 0) {
    score -= Math.min(42, overdueTasks.length * 16);
    risks.push(
      `${overdueTasks.length} overdue task${overdueTasks.length > 1 ? 's' : ''}: ${overdueTasks
        .slice(0, 2)
        .map((t) => t.title)
        .join(', ')}.`
    );
    recommendations.push(`Finish or reschedule overdue task "${overdueTasks[0].title}" first.`);
  }

  if (dueSoonTasks.length > 0) {
    score -= Math.min(12, dueSoonTasks.length * 4);
    recommendations.push(
      `Prioritize "${dueSoonTasks[0].title}" (due ${dueSoonTasks[0].dueDate}).`
    );
  }

  const openTasks = project.tasks.filter((t) => t.status !== 'done');
  const inProgressTasks = openTasks.filter((t) => t.status === 'in_progress');
  const highPriorityPending = openTasks.filter((t) => t.priority === 'high');

  if (project.deadline) {
    const projectDays = daysUntilDate(project.deadline, nowMs);
    if (projectDays !== null && projectDays < 0 && completionPct < 100) {
      score -= 22;
      risks.push(`Project deadline (${project.deadline}) has passed with ${100 - completionPct}% work remaining.`);
      recommendations.push(
        `Set a realistic recovery deadline and complete "${(highPriorityPending[0] || openTasks[0])?.title || 'the core deliverable'}" today.`
      );
    } else if (projectDays !== null && projectDays <= 5 && completionPct < 60) {
      score -= 14;
      risks.push(`Deadline is in ${projectDays} day${projectDays === 1 ? '' : 's'} with only ${completionPct}% complete.`);
      recommendations.push('Trim low-priority tasks and lock the core deliverable before the deadline.');
    } else if (projectDays !== null && projectDays > 0 && projectDays <= 10 && openTasks.length / projectDays > 1.5) {
      score -= 10;
      risks.push(
        `Workload velocity risk: ${openTasks.length} open tasks remain with ${projectDays} day${projectDays === 1 ? '' : 's'} until ${project.deadline}.`
      );
      recommendations.push(
        `Defer lower-priority items and focus on the top ${Math.min(2, highPriorityPending.length || openTasks.length)} deliverables first.`
      );
    }
  }

  // Detect stale/inactive active projects (untouched for >= 14 days while open work remains)
  const daysSinceUpdate = Math.floor(Math.max(0, nowMs - (project.updatedAt || nowMs)) / (1000 * 60 * 60 * 24));
  if (project.status === 'active' && openTasks.length > 0 && daysSinceUpdate >= 14) {
    score -= 12;
    risks.push(`Stale project: no updates for ${daysSinceUpdate} days with ${openTasks.length} open task${openTasks.length > 1 ? 's' : ''}.`);
    recommendations.push(`Spend 15 minutes unblocking "${(inProgressTasks[0] || highPriorityPending[0] || openTasks[0]).title}" or pause the project.`);
  }

  // Detect unscheduled high-priority tasks
  const unscheduledHigh = highPriorityPending.filter((t) => !t.dueDate);
  if (unscheduledHigh.length >= 2 || (unscheduledHigh.length >= 1 && Boolean(project.deadline))) {
    score -= 6;
    risks.push(`${unscheduledHigh.length} high-priority task${unscheduledHigh.length > 1 ? 's lack' : ' lacks'} a due date.`);
    recommendations.push(`Assign a target due date to high-priority task "${unscheduledHigh[0].title}".`);
  }

  if (highPriorityPending.length >= 3) {
    score -= 8;
    recommendations.push(`Focus on 1 high-priority item at a time (${highPriorityPending.length} currently queued).`);
  }

  if (project.status === 'paused') {
    score -= 10;
    risks.push('Project is currently paused.');
    if (openTasks.length > 0) {
      recommendations.push(`Decide whether to resume "${project.name}" with "${openTasks[0].title}" or archive it.`);
    }
  }

  score = Math.max(15, Math.min(100, Math.round(score)));
  const label: ProjectHealthReport['label'] =
    score >= 75 ? 'Healthy' : score >= 50 ? 'Needs Attention' : 'At Risk';

  if (recommendations.length === 0) {
    const nextOpen = inProgressTasks[0] || highPriorityPending[0] || openTasks[0];
    recommendations.push(
      nextOpen
        ? `Next concrete step: complete "${nextOpen.title}" (${nextOpen.priority} priority${nextOpen.dueDate ? `, due ${nextOpen.dueDate}` : ''}).`
        : 'All tracked tasks are complete — review milestones or mark the project completed.'
    );
  }

  return {
    score,
    label,
    completionPct,
    completedTasks,
    totalTasks,
    overdueTasks,
    dueSoonTasks,
    completedMilestones,
    totalMilestones,
    risks,
    recommendations,
  };
}

/**
 * Local static source-code analyzer for uploaded/pasted project files.
 * Detects common security issues, bugs, and maintainability risks without claiming automated edits.
 */
export function analyzeSourceCodeFile(filename: string, rawCode: string): CodeAuditReport {
  const code = String(rawCode || '');
  const lines = code.split(/\r?\n/);
  const findings: CodeAuditFinding[] = [];

  const findLine = (re: RegExp): number | undefined => {
    for (let i = 0; i < lines.length; i++) {
      if (re.test(lines[i])) return i + 1;
    }
    return undefined;
  };

  // 1. Hardcoded secret / API key check
  const secretRe =
    /(?:api[_-]?key|secret|token|password)\s*[:=]\s*['"`](?:sk-|gsk_|AIza|ghp_|[A-Za-z0-9_\-]{18,})['"`]/i;
  const secretLine = findLine(secretRe);
  if (secretLine) {
    findings.push({
      severity: 'high',
      line: secretLine,
      title: 'Possible hardcoded secret or API key',
      detail: 'A credential-like literal appears inside source code.',
      suggestion: 'Move secrets into server-side environment variables (process.env) and rotate exposed keys.',
    });
  }

  // 2. Dangerous DOM / code execution sinks
  const evalLine = findLine(/\b(eval\s*\(|new\s+Function\s*\(|dangerouslySetInnerHTML|innerHTML\s*=)/);
  if (evalLine) {
    findings.push({
      severity: 'high',
      line: evalLine,
      title: 'Unsafe dynamic HTML or code execution sink',
      detail: 'Direct eval/Function or raw HTML injection can allow XSS or code execution.',
      suggestion: 'Use safe framework text bindings or structured parsers instead of raw HTML/eval.',
    });
  }

  // 3. Unguarded JSON.parse
  const parseLine = findLine(/\bJSON\.parse\s*\(/);
  if (parseLine && !/\btry\s*\{/.test(code)) {
    findings.push({
      severity: 'medium',
      line: parseLine,
      title: 'JSON.parse without try/catch guard',
      detail: 'Malformed JSON from storage or network will throw an uncaught runtime exception.',
      suggestion: 'Wrap JSON.parse in try/catch with a safe fallback value.',
    });
  }

  // 4. Excessive console.log debugging statements
  const consoleMatches = code.match(/\bconsole\.log\s*\(/g) || [];
  if (consoleMatches.length >= 4) {
    findings.push({
      severity: 'low',
      line: findLine(/\bconsole\.log\s*\(/),
      title: `${consoleMatches.length} console.log statements detected`,
      detail: 'Leftover debug logs add noise and can accidentally print sensitive runtime payloads.',
      suggestion: 'Remove debug logs or route errors through a sanitized logger.',
    });
  }

  // 5. TODO / FIXME / HACK technical debt markers
  const todoMatches = code.match(/\b(TODO|FIXME|HACK|XXX)\b/g) || [];
  if (todoMatches.length > 0) {
    findings.push({
      severity: 'low',
      line: findLine(/\b(TODO|FIXME|HACK|XXX)\b/),
      title: `${todoMatches.length} unresolved TODO/FIXME marker${todoMatches.length > 1 ? 's' : ''}`,
      detail: 'Unfinished markers indicate pending fixes or edge cases.',
      suggestion: 'Convert remaining TODO/FIXME items into tracked project tasks.',
    });
  }

  // 6. Very large single file warning
  if (lines.length > 600) {
    findings.push({
      severity: 'medium',
      title: `Large module (${lines.length} lines)`,
      detail: 'Monolithic files are harder to debug, test, and maintain safely.',
      suggestion: 'Split cohesive helpers or UI sections into smaller focused modules.',
    });
  }

  let score = 100;
  for (const f of findings) {
    score -= f.severity === 'high' ? 28 : f.severity === 'medium' ? 14 : 6;
  }
  score = Math.max(20, score);

  const summary =
    findings.length === 0
      ? `Static scan passed cleanly on ${filename} (${lines.length} lines) with no high-risk patterns found.`
      : `Found ${findings.length} item${findings.length > 1 ? 's' : ''} in ${filename} (${lines.length} lines) — review recommendations before applying changes.`;

  return {
    filename: filename.slice(0, 120),
    lineCount: lines.length,
    score,
    findings,
    summary,
  };
}

/**
 * Context Bridge: ranks and serializes relevant user projects, open tasks, and deadlines
 * for /api/chat so Xenosh always has accurate up-to-date project awareness.
 */
export function buildProjectContextForChat(
  projects: ProjectItem[],
  query: string,
  maxProjects = 4,
  nowMs = Date.now()
): string[] {
  if (!Array.isArray(projects) || projects.length === 0) return [];
  const queryTokens = new Set(tokenizeForRelevance(query || ''));

  const scored = projects
    .filter((p) => p.status !== 'completed' || queryTokens.size > 0)
    .map((p) => {
      const health = computeProjectHealth(p, nowMs);
      let score = p.status === 'active' ? 30 : p.status === 'planning' ? 18 : 6;
      if (health.overdueTasks.length > 0) score += 20;
      if (health.dueSoonTasks.length > 0) score += 12;

      const haystack = `${p.name} ${p.description} ${p.tasks.map((t) => t.title).join(' ')}`;
      for (const tok of tokenizeForRelevance(haystack)) {
        if (queryTokens.has(tok)) score += 18;
      }
      return { project: p, health, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, maxProjects);

  return scored.map(({ project, health }) => {
    const openTasks = project.tasks
      .filter((t) => t.status !== 'done')
      .slice(0, 5)
      .map((t) => `${t.title}${t.dueDate ? ` (due ${t.dueDate})` : ''} [${t.priority}]`)
      .join('; ');
    const deadlinePart = project.deadline ? ` | Deadline: ${project.deadline}` : '';
    const riskPart = health.risks.length > 0 ? ` | Risks: ${health.risks[0]}` : '';
    const notesPart = project.notes ? ` | Notes: ${project.notes.slice(0, 180)}` : '';
    return `Project "${project.name}" (${project.status}, ${health.completionPct}% done, Health ${health.score}/100${deadlinePart}): ${
      project.description ? project.description.slice(0, 160) : 'No description'
    }${openTasks ? ` | Open Tasks: ${openTasks}` : ''}${riskPart}${notesPart}`;
  });
}

/**
 * Proactive Intelligence Engine:
 * Computes genuine, permission-based insights strictly from authorized local/synced user projects
 * and non-locked conversations. Never claims continuous background monitoring.
 */
export function generateProactiveInsights(
  projects: ProjectItem[],
  conversations: Conversation[] = [],
  nowMs = Date.now()
): ProactiveInsight[] {
  const insights: ProactiveInsight[] = [];

  for (const project of projects) {
    if (project.status === 'completed') continue;
    const health = computeProjectHealth(project, nowMs);

    if (health.overdueTasks.length > 0) {
      const first = health.overdueTasks[0];
      insights.push({
        id: `overdue_${project.id}_${first.id}`,
        kind: 'overdue',
        severity: 'high',
        title: `Overdue in ${project.name}: ${first.title}`,
        detail: `Due date (${first.dueDate}) passed. ${health.overdueTasks.length} overdue task${health.overdueTasks.length > 1 ? 's' : ''} need attention.`,
        projectId: project.id,
        dueDate: first.dueDate,
        suggestedPrompt: `Help me catch up on my overdue task "${first.title}" in project "${project.name}" and break it into quick steps.`,
      });
    } else if (health.dueSoonTasks.length > 0) {
      const soon = health.dueSoonTasks[0];
      insights.push({
        id: `due_${project.id}_${soon.id}`,
        kind: 'deadline',
        severity: 'medium',
        title: `Upcoming deadline: ${soon.title}`,
        detail: `Due ${soon.dueDate} in project "${project.name}" (${health.completionPct}% complete).`,
        projectId: project.id,
        dueDate: soon.dueDate,
        suggestedPrompt: `Create an action plan and calendar reminder for "${soon.title}" (due ${soon.dueDate}) in my "${project.name}" project.`,
      });
    } else if (health.score < 78 && health.risks.length > 0) {
      insights.push({
        id: `health_${project.id}`,
        kind: 'project_health',
        severity: health.score < 55 ? 'high' : 'medium',
        title: `${project.name} health is ${health.score}/100`,
        detail: `${health.risks[0]}${health.recommendations[0] ? ` Next step: ${health.recommendations[0]}` : ''}`,
        projectId: project.id,
        dueDate: project.deadline,
        suggestedPrompt: `Review my "${project.name}" project health (${health.score}/100), address "${health.risks[0]}", and give me a prioritized step-by-step action plan.`,
      });
    }
  }

  // If no urgent project alerts exist, suggest continuing the latest active non-locked project or chat
  if (insights.length < 3) {
    const activeProj = projects.find(
      (p) => p.status === 'active' && p.tasks.some((t) => t.status !== 'done')
    );
    if (activeProj && !insights.some((i) => i.projectId === activeProj.id)) {
      const nextTask =
        activeProj.tasks.find((t) => t.status === 'in_progress') ||
        activeProj.tasks.find((t) => t.status !== 'done' && t.priority === 'high') ||
        activeProj.tasks.find((t) => t.status !== 'done');
      if (nextTask) {
        insights.push({
          id: `next_${activeProj.id}_${nextTask.id}`,
          kind: 'next_step',
          severity: 'info',
          title: `Next step for ${activeProj.name}`,
          detail: `Pending ${nextTask.priority}-priority task: "${nextTask.title}"${nextTask.dueDate ? ` (due ${nextTask.dueDate})` : ''}.`,
          projectId: activeProj.id,
          dueDate: nextTask.dueDate,
          suggestedPrompt: `Let's work on "${nextTask.title}" for my project "${activeProj.name}" with concrete next steps.`,
        });
      }
    }
  }

  // Optional non-locked recent conversation continuity cue
  if (insights.length === 0) {
    const recent = conversations.find(
      (c) => !c.locked && !c.archived && c.messages && c.messages.length >= 2
    );
    if (recent) {
      insights.push({
        id: `chat_${recent.id}`,
        kind: 'next_step',
        severity: 'info',
        title: `Continue "${recent.title.slice(0, 48)}"`,
        detail: 'Pick up right where you left off with full conversation context.',
        suggestedPrompt: `Summarize our key conclusions from "${recent.title}" and suggest the best next step.`,
      });
    }
  }

  const severityRank: Record<ProactiveInsight['severity'], number> = {
    high: 3,
    medium: 2,
    info: 1,
  };
  insights.sort((a, b) => severityRank[b.severity] - severityRank[a.severity]);

  return insights.slice(0, 4);
}

const PURE_GREETING_RE = /^(?:hi|hello|hey|hii+|namaste|good\s+(?:morning|afternoon|evening|night)|ok|okay|thanks|thank\s+you|thx|hmm+|acha|accha|theek\s+hai)[!.\s]*$/i;
const CONSTRAINT_OR_PREF_RE = /\b(always|never|must|only|prefer|budget|deadline|don't|do not|avoid|hindi|hinglish|english|short|brief|detailed|sir|without)\b/i;
const FILE_OR_SYMBOL_RE = /\b([a-zA-Z0-9_-]+\.(?:ts|tsx|js|jsx|kt|java|py|json|rules|pdf|csv|xlsx|docx|md))\b/g;

/**
 * Smart Memory 2.0 — Long Conversation Context Summarizer (zero extra API calls).
 * Compresses older turns beyond `keepRecentCount` into a concise structured summary
 * capturing user goals, constraints, referenced files, and key assistant decisions
 * so long conversations stay fast, accurate, and within token budgets.
 */
export function summarizeOlderConversationMessages(
  messages: Array<Pick<Message, 'role' | 'content'>>,
  keepRecentCount = 12
): { summary: string | null; recentMessages: Array<Pick<Message, 'role' | 'content'>> } {
  if (!Array.isArray(messages) || messages.length <= keepRecentCount) {
    return { summary: null, recentMessages: messages || [] };
  }

  const older = messages.slice(0, messages.length - keepRecentCount);
  const recentMessages = messages.slice(messages.length - keepRecentCount);

  const userGoals: string[] = [];
  const constraints: string[] = [];
  const keyDecisions: string[] = [];
  const referencedFiles = new Set<string>();

  for (const m of older) {
    const raw = String(m.content || '');
    for (const fileMatch of raw.matchAll(FILE_OR_SYMBOL_RE)) {
      if (referencedFiles.size < 8) referencedFiles.add(fileMatch[1]);
    }

    const text = raw
      .replace(/\[(?:FOLLOWUPS|DAILY_ACTION|ACTION|PDF|PROMPT_BOX):[\s\S]*$/gi, '')
      .replace(/```[\s\S]*?```/g, '[code block]')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text || PURE_GREETING_RE.test(text)) continue;

    if (m.role === 'user') {
      if (CONSTRAINT_OR_PREF_RE.test(text) && constraints.length < 4) {
        constraints.push(text.slice(0, 120));
      }
      if (userGoals.length < 6) {
        userGoals.push(text.slice(0, 140));
      }
    } else if (m.role === 'assistant') {
      // Prefer explicit bold/heading takeaway or first crisp sentence
      const cleanedForSentence = text.replace(/^#+\s*/g, '').trim();
      const firstLine = cleanedForSentence.split(/(?<=[.!?।])\s+/)[0] || cleanedForSentence.slice(0, 140);
      if (keyDecisions.length < 5 && firstLine.length >= 16) {
        keyDecisions.push(firstLine.slice(0, 150));
      }
    }
  }

  if (userGoals.length === 0 && keyDecisions.length === 0 && constraints.length === 0) {
    return { summary: null, recentMessages };
  }

  const lines: string[] = [
    `Earlier conversation summary (${older.length} earlier messages compressed for context continuity):`,
  ];
  if (userGoals.length > 0) {
    lines.push(`- User topics & goals: ${userGoals.join(' | ')}`);
  }
  if (constraints.length > 0) {
    lines.push(`- User preferences & constraints: ${constraints.join(' | ')}`);
  }
  if (referencedFiles.size > 0) {
    lines.push(`- Files/artifacts discussed: ${Array.from(referencedFiles).join(', ')}`);
  }
  if (keyDecisions.length > 0) {
    lines.push(`- Key assistant answers/decisions: ${keyDecisions.join(' | ')}`);
  }

  return {
    summary: lines.join('\n').slice(0, 2000),
    recentMessages,
  };
}
