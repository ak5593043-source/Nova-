import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSourceCodeFile,
  buildCloudProjectFields,
  buildProjectContextForChat,
  cloudDocToProject,
  computeProjectHealth,
  generateProactiveInsights,
  mergeCloudAndLocalProjects,
  summarizeOlderConversationMessages,
} from './projectIntelligence.ts';
import type { ProjectItem } from '../types/project.ts';

const SAMPLE_PROJECT: ProjectItem = {
  id: 'proj_1',
  name: 'Xenosh Mobile Launch',
  description: 'Ship Android and web universal AI assistant.',
  status: 'active',
  deadline: '2026-12-20',
  tasks: [
    { id: 't1', title: 'Finalize Firestore rules', status: 'done', priority: 'high' },
    { id: 't2', title: 'Fix voice latency', status: 'in_progress', priority: 'high', dueDate: '2026-12-10' },
    { id: 't3', title: 'Write release notes', status: 'todo', priority: 'medium', dueDate: '2026-12-16' },
  ],
  milestones: [
    { id: 'm1', title: 'Beta Ready', targetDate: '2026-12-18', completed: false },
  ],
  notes: 'Remember to test offline mode.',
  createdAt: 1000,
  updatedAt: 2000,
};

test('computeProjectHealth detects overdue and due-soon tasks accurately', () => {
  const now = new Date('2026-12-14T12:00:00Z').getTime();
  const health = computeProjectHealth(SAMPLE_PROJECT, now);

  assert.equal(health.completedTasks, 1);
  assert.equal(health.totalTasks, 3);
  assert.equal(health.completionPct, 33);
  assert.equal(health.overdueTasks.length, 1);
  assert.equal(health.overdueTasks[0].id, 't2');
  assert.equal(health.dueSoonTasks.length, 1);
  assert.equal(health.dueSoonTasks[0].id, 't3');
  assert.ok(health.score < 85);
  assert.ok(health.risks.length > 0);
});

test('analyzeSourceCodeFile detects hardcoded secrets, unsafe sinks, and unguarded JSON.parse', () => {
  const badCode = `
const apiKey = "sk-1234567890abcdefghijklmnop";
function render(html) {
  document.body.innerHTML = html;
  return JSON.parse(html);
}
// TODO: fix error handling
`;
  const report = analyzeSourceCodeFile('demo.ts', badCode);
  assert.equal(report.filename, 'demo.ts');
  assert.ok(report.score < 70);
  assert.ok(report.findings.some((f) => f.severity === 'high' && /secret|api key/i.test(f.title)));
  assert.ok(report.findings.some((f) => f.severity === 'high' && /html|execution/i.test(f.title)));
  assert.ok(report.findings.some((f) => /JSON\.parse/i.test(f.title)));
});

test('buildProjectContextForChat and generateProactiveInsights prioritize overdue active work', () => {
  const now = new Date('2026-12-14T12:00:00Z').getTime();
  const context = buildProjectContextForChat([SAMPLE_PROJECT], 'how is my launch going', 3, now);
  assert.equal(context.length, 1);
  assert.ok(context[0].includes('Xenosh Mobile Launch'));
  assert.ok(context[0].includes('Fix voice latency'));

  const insights = generateProactiveInsights([SAMPLE_PROJECT], [], now);
  assert.ok(insights.length >= 1);
  assert.equal(insights[0].kind, 'overdue');
  assert.equal(insights[0].severity, 'high');
});

test('buildCloudProjectFields and cloudDocToProject preserve strict per-user isolation and merge cleanly', () => {
  const fields = buildCloudProjectFields('user_abc', SAMPLE_PROJECT);
  assert.equal(fields.userId, 'user_abc');
  assert.equal(fields.id, 'proj_1');
  const restored = cloudDocToProject(fields);
  assert.equal(restored.name, SAMPLE_PROJECT.name);
  assert.equal(restored.tasks.length, 3);

  const merged = mergeCloudAndLocalProjects(
    [{ ...SAMPLE_PROJECT, name: 'Updated Cloud Name', updatedAt: 5000 }],
    [SAMPLE_PROJECT]
  );
  assert.equal(merged[0].name, 'Updated Cloud Name');
});

test('summarizeOlderConversationMessages compresses long chats while preserving recent window', () => {
  const msgs = Array.from({ length: 18 }, (_, i) => ({
    role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    content: i % 2 === 0 ? `User question number ${i + 1} about building Xenosh.` : `Detailed answer ${i + 1} completed with next steps.`,
  }));

  const { summary, recentMessages } = summarizeOlderConversationMessages(msgs, 10);
  assert.equal(recentMessages.length, 10);
  assert.ok(summary && summary.includes('8 earlier messages compressed'));
  assert.ok(summary.includes('User question number 1'));
});
