export type ProjectStatus = 'planning' | 'active' | 'paused' | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'todo' | 'in_progress' | 'done';

export interface ProjectTask {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate?: string; // YYYY-MM-DD
}

export interface ProjectMilestone {
  id: string;
  title: string;
  targetDate?: string; // YYYY-MM-DD
  completed: boolean;
}

export interface ProjectItem {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  deadline?: string; // YYYY-MM-DD
  tasks: ProjectTask[];
  milestones: ProjectMilestone[];
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectHealthReport {
  score: number; // 0 - 100
  label: 'Healthy' | 'Needs Attention' | 'At Risk';
  completionPct: number;
  completedTasks: number;
  totalTasks: number;
  overdueTasks: ProjectTask[];
  dueSoonTasks: ProjectTask[];
  completedMilestones: number;
  totalMilestones: number;
  risks: string[];
  recommendations: string[];
}

export interface CodeAuditFinding {
  severity: 'high' | 'medium' | 'low';
  line?: number;
  title: string;
  detail: string;
  suggestion: string;
}

export interface CodeAuditReport {
  filename: string;
  lineCount: number;
  score: number;
  findings: CodeAuditFinding[];
  summary: string;
}

export interface ProactiveInsight {
  id: string;
  kind: 'overdue' | 'deadline' | 'next_step' | 'project_health';
  severity: 'high' | 'medium' | 'info';
  title: string;
  detail: string;
  projectId?: string;
  dueDate?: string;
  suggestedPrompt: string;
}
