import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeScreenState,
  assessActionRisk,
  tryDeterministicStep,
  AGENT_TOOLS,
} from './agentPlanner.ts';

test('sanitizeScreenState redacts password and OTP fields and drops empty nodes', () => {
  const sanitized = sanitizeScreenState({
    packageName: 'com.example.app;rm -rf',
    nodes: [
      { id: 1, cls: 'View', text: '' },
      { id: 2, cls: 'EditText', resId: 'password_input', text: 'super-secret-123', edit: true, pw: true },
      { id: 3, cls: 'EditText', desc: 'Enter OTP code', text: '849201', edit: true },
      { id: 4, cls: 'Button', text: 'Search\nnow\t', click: true, bounds: [-5, 10, 200, 99999] },
    ],
  });

  assert.equal(sanitized.packageName, 'com.example.apprm-rf');
  assert.equal(sanitized.nodes.length, 3);
  assert.equal(sanitized.nodes[0].text, '[REDACTED]');
  assert.equal(sanitized.nodes[0].pw, true);
  assert.equal(sanitized.nodes[1].text, '[REDACTED]');
  assert.equal(sanitized.nodes[2].text, 'Search now');
  assert.deepEqual(sanitized.nodes[2].bounds, [0, 10, 200, 10000]);
});

test('assessActionRisk enforces confirmation on externally visible actions and blocks passwords', () => {
  const screen = sanitizeScreenState({
    packageName: 'com.instagram.android',
    nodes: [
      { id: 10, cls: 'Button', text: 'Send message', click: true },
      { id: 11, cls: 'Button', text: 'Share post', click: true },
      { id: 12, cls: 'EditText', resId: 'otp_box', text: '', edit: true, pw: true },
      { id: 13, cls: 'Button', text: 'Search', click: true },
    ],
  });

  const sendRisk = assessActionRisk('tap_node', { node_id: 10 }, screen);
  assert.equal(sendRisk.requiresConfirmation, true);
  assert.equal(sendRisk.riskLevel, 'confirm');

  const shareRisk = assessActionRisk('tap_node', { node_id: 11 }, screen);
  assert.equal(shareRisk.requiresConfirmation, true);

  const pwRisk = assessActionRisk('type_text', { node_id: 12, text: '1234' }, screen);
  assert.equal(pwRisk.riskLevel, 'blocked');
  assert.equal(pwRisk.requiresConfirmation, true);

  const searchRisk = assessActionRisk('tap_node', { node_id: 13 }, screen);
  assert.equal(searchRisk.requiresConfirmation, false);
  assert.equal(searchRisk.riskLevel, 'safe');
});

test('tryDeterministicStep handles simple navigation and app launches without model call', () => {
  const homeScreen = sanitizeScreenState({ packageName: 'com.transsion.hilauncher', nodes: [] });

  const backStep = tryDeterministicStep('go back', homeScreen, []);
  assert.equal(backStep?.source, 'deterministic');
  assert.equal(backStep?.tool, 'navigate');
  assert.equal(backStep?.args.action, 'back');

  const openStep = tryDeterministicStep('Instagram kholo', homeScreen, []);
  assert.equal(openStep?.source, 'deterministic');
  assert.equal(openStep?.tool, 'launch_app');
  assert.equal(openStep?.args.package_name, 'com.instagram.android');

  const chainStep = tryDeterministicStep('Instagram kholo aur Rahul search karo', homeScreen, []);
  assert.equal(chainStep?.source, 'deterministic');
  assert.equal(chainStep?.tool, 'launch_app');

  const alreadyInside = sanitizeScreenState({ packageName: 'com.instagram.android', nodes: [] });
  assert.equal(tryDeterministicStep('Instagram kholo aur Rahul search karo', alreadyInside, []), null);
});

test('AGENT_TOOLS exposes required OpenRing-adapted tools including confirmation gate', () => {
  const names = AGENT_TOOLS.map((t) => t.name);
  for (const required of [
    'launch_app',
    'read_screen',
    'tap_node',
    'long_press',
    'type_text',
    'scroll',
    'navigate',
    'ask_user_confirmation',
    'finish_task',
    'cannot_complete',
  ]) {
    assert.ok(names.includes(required), `Missing tool: ${required}`);
  }
});

test('assessActionRisk blocks automation inside banking, UPI, authenticator, and lock-screen apps', () => {
  const bankScreen = sanitizeScreenState({
    packageName: 'com.phonepe.app',
    nodes: [{ id: 1, cls: 'Button', text: 'Continue', click: true }],
  });
  const res1 = assessActionRisk('tap_node', { node_id: 1 }, bankScreen);
  assert.equal(res1.riskLevel, 'blocked');
  assert.equal(res1.requiresConfirmation, true);

  const authScreen = sanitizeScreenState({
    packageName: 'com.google.android.apps.authenticator2',
    nodes: [{ id: 2, cls: 'TextView', text: '123 456' }],
  });
  assert.equal(assessActionRisk('tap_node', { node_id: 2 }, authScreen).riskLevel, 'blocked');

  const launcher = sanitizeScreenState({ packageName: 'com.transsion.hilauncher', nodes: [] });
  assert.equal(assessActionRisk('launch_app', { package_name: 'net.one97.paytm' }, launcher).riskLevel, 'blocked');
});

test('tryDeterministicStep executes WhatsApp search multi-step flow (launch -> tap Search -> type query)', () => {
  const goal = 'WhatsApp kholo aur Suman Kumar search karo';

  // Step 1: launcher screen -> launch WhatsApp
  const launcher = sanitizeScreenState({ packageName: 'com.transsion.hilauncher', nodes: [] });
  const s1 = tryDeterministicStep(goal, launcher, []);
  assert.equal(s1?.tool, 'launch_app');
  assert.equal(s1?.args.package_name, 'com.whatsapp');

  // Step 2: inside WhatsApp home screen -> tap "Ask Meta AI or Search" bar
  const waHome = sanitizeScreenState({
    packageName: 'com.whatsapp',
    nodes: [
      { id: 1, cls: 'TextView', text: 'Ask Meta AI or Search', resId: 'my_search_bar', click: true },
      { id: 2, cls: 'TextView', text: 'Chats', click: true },
    ],
  });
  const s2 = tryDeterministicStep(goal, waHome, [
    { step: 1, tool: 'launch_app', args: { package_name: 'com.whatsapp' }, result: 'Opened WhatsApp', verified: true },
  ]);
  assert.equal(s2?.tool, 'tap_node');
  assert.equal(s2?.args.node_id, 1);

  // Step 3: editable search input visible -> type "Suman Kumar" and submit
  const waSearch = sanitizeScreenState({
    packageName: 'com.whatsapp',
    nodes: [
      { id: 5, cls: 'EditText', text: 'Search…', resId: 'search_src_text', edit: true, click: true },
    ],
  });
  const s3 = tryDeterministicStep(goal, waSearch, [
    { step: 1, tool: 'launch_app', args: { package_name: 'com.whatsapp' }, result: 'Opened WhatsApp', verified: true },
    { step: 2, tool: 'tap_node', args: { node_id: 1, text: 'Ask Meta AI or Search' }, result: 'Tapped Search', verified: true },
  ]);
  assert.equal(s3?.tool, 'type_text');
  assert.equal(s3?.args.node_id, 5);
  assert.equal(s3?.args.text, 'Suman Kumar');
  assert.equal(s3?.args.press_enter, true);

  // Also verify exact English phrasing "Open WhatsApp and search for Suman Kumar"
  const englishGoal = 'Open WhatsApp and search for Suman Kumar';
  const e1 = tryDeterministicStep(englishGoal, launcher, []);
  assert.equal(e1?.tool, 'launch_app');
  const e2 = tryDeterministicStep(englishGoal, waHome, [
    { step: 1, tool: 'launch_app', args: { package_name: 'com.whatsapp' }, result: 'Opened WhatsApp', verified: true },
  ]);
  assert.equal(e2?.tool, 'tap_node');
  const e3 = tryDeterministicStep(englishGoal, waSearch, [
    { step: 1, tool: 'launch_app', args: { package_name: 'com.whatsapp' }, result: 'Opened WhatsApp', verified: true },
    { step: 2, tool: 'tap_node', args: { node_id: 1, text: 'Ask Meta AI or Search' }, result: 'Tapped Search', verified: true },
  ]);
  assert.equal(e3?.tool, 'type_text');
  assert.equal(e3?.args.text, 'Suman Kumar');
});

