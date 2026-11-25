import { expect, test } from 'bun:test';

import { answerPermission, type PermissionRequest } from './permissions';

// As Antigravity's server asks (agy 1.5.2).
const OPTIONS: PermissionRequest['options'] = [
  { optionId: 'allow_always', name: 'Allow Always', kind: 'allow_always' },
  { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
  { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
];

const answer = (title: string, meta?: Record<string, unknown>) =>
  answerPermission({
    sessionId: 'session',
    toolCall: { toolCallId: 'call', kind: 'other', title, ...(meta ? { _meta: meta } : {}) },
    options: OPTIONS,
  });

const mcpCall = (server: string, tool: string) => ({
  mcp: { server, tool },
  is_mcp_tool_call: true,
});

type Answer = Awaited<ReturnType<typeof answerPermission>>;

const allowed: Answer = { outcome: { outcome: 'selected', optionId: 'allow' } };
const refused: Answer = { outcome: { outcome: 'selected', optionId: 'deny' } };
const cancelled: Answer = { outcome: { outcome: 'cancelled' } };

test("Visor's own tools go ahead, once each", async () => {
  expect(await answer('pi-bridge_pi_ping', mcpCall('pi-bridge', 'pi_ping'))).toEqual(allowed);
  expect(
    await answer('pi-bridge_pi_home_assistant', mcpCall('pi-bridge', 'pi_home_assistant')),
  ).toEqual(allowed);
});

test("Antigravity's own tools, and other servers' tools, are refused", async () => {
  expect(await answer('Run command')).toEqual(refused);
  expect(await answer('pi-bridge_pi_ping')).toEqual(refused);
  expect(await answer('other_pi_ping', mcpCall('other', 'pi_ping'))).toEqual(refused);
  expect(
    await answer('pi-bridge_pi_ping', { mcp: { server: 'pi-bridge', tool: 'pi_ping' } }),
  ).toEqual(refused);
});

test('a request with no answer to choose is cancelled rather than allowed', async () => {
  expect(
    await answerPermission({
      sessionId: 'session',
      toolCall: { toolCallId: 'call', title: 'Run command' },
      options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
    }),
  ).toEqual(cancelled);
});
