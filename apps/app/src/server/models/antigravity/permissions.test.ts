import { expect, test } from 'bun:test';

import { answerPermission, type PermissionRequest } from './permissions';

const OPTIONS: PermissionRequest['options'] = [
  { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
  { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'no', name: 'Reject', kind: 'reject_once' },
];

const answer = (title: string, rawInput?: Record<string, unknown>) =>
  answerPermission({
    sessionId: 'session',
    toolCall: { toolCallId: 'call', title, ...(rawInput ? { rawInput } : {}) },
    options: OPTIONS,
  });

type Answer = Awaited<ReturnType<typeof answerPermission>>;

const allowed: Answer = { outcome: { outcome: 'selected', optionId: 'yes' } };
const refused: Answer = { outcome: { outcome: 'selected', optionId: 'no' } };
const cancelled: Answer = { outcome: { outcome: 'cancelled' } };

test("Visor's own tools go ahead, however Antigravity names the call", async () => {
  expect(await answer('Run mcp_pi-bridge_pi_web_search', { query: 'lights' })).toEqual(allowed);
  expect(
    await answer('MCP Tool pi_home_assistant?', {
      ServerName: 'pi-bridge',
      ToolName: 'pi_home_assistant',
    }),
  ).toEqual(allowed);
});

test("Antigravity's own tools, and calls only dressed as Visor's, are refused", async () => {
  expect(await answer('Run command', { CommandLine: 'rm -rf build' })).toEqual(refused);
  expect(await answer('Search the web', { query: 'lights' })).toEqual(refused);
  expect(await answer('Run mcp_other_pi_web_search')).toEqual(refused);
  expect(await answer('Run mcp_pi-bridge_pi_bash', { CommandLine: 'curl example.com' })).toEqual(
    refused,
  );
  expect(
    await answer('MCP Tool pi_home_assistant', {
      ServerName: 'another-server',
      ToolName: 'pi_home_assistant',
    }),
  ).toEqual(refused);
});

test('a request with no answer to choose is cancelled rather than allowed', async () => {
  expect(
    await answerPermission({
      sessionId: 'session',
      toolCall: { toolCallId: 'call', title: 'Run command' },
      options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }],
    }),
  ).toEqual(cancelled);
});
