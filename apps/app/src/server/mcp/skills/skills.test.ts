import { afterEach, expect, it } from 'bun:test';

import type { ConversationId } from '@earendil-works/pi-durable';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import type { McpSession } from '../agent-mcp';
import { answers, closeAgentMcp, connect, openAgentMcp, serve, tool } from '../agent-mcp.fixture';

afterEach(closeAgentMcp);

const acts = { readOnlyHint: false };

const tools: McpSession['tools'] = async ({ tier }) => [
  tool(TOOL_NAMES.screen, answers('ok'), tier === 'read' ? {} : acts),
  tool(TOOL_NAMES.todos, answers('ok'), tier === 'read' ? {} : acts),
  ...(tier === 'automation' ? [tool(TOOL_NAMES.cron, answers('ok'), acts)] : []),
];

const open = () => {
  const app = openAgentMcp(tools);
  const url = serve(app);

  return { app, connected: (token: string) => connect(url, token) };
};

const SCREENS = 'skill://screens/SKILL.md';
const AUTOMATION = 'skill://automation/SKILL.md';

it('gives a client the guides to the tools it may act with, as skills and as resources', async () => {
  const { app, connected } = open();

  for (const [tier, uris] of [
    ['act', [SCREENS]],
    ['automation', [SCREENS, AUTOMATION]],
  ] as const) {
    const { token } = await app.tokens.clients.create({ name: tier, tier });
    const client = await connected(token);
    const skills = new SkillsClient(client);
    const { skills: listed } = await skills.list();

    expect(listed.map(({ uri }) => uri)).toEqual([...uris]);
    expect((await client.listResources()).resources.map(({ uri }) => uri)).toEqual([...uris]);
    expect(client.getInstructions()).toContain(uris.join(', '));

    for (const skill of listed) {
      expect(await skills.read(skill)).toMatchObject({ verified: true, mimeType: 'text/markdown' });
    }
  }
});

it('gives no guide to a client that may only read, nor to a turn in a chat of its own', async () => {
  const { app, connected } = open();
  const { token } = await app.tokens.clients.create({ name: 'Reader', tier: 'read' });

  for (const caller of [token, app.tokens.openChat(7 as ConversationId)]) {
    const client = await connected(caller);

    expect(new SkillsClient(client).supported).toBe(false);
    expect(client.getServerCapabilities()?.resources).toBeUndefined();
    expect(client.getInstructions()).not.toContain('skill://');
  }
});

it('keeps an unlisted guide out of reach by its address', async () => {
  const { app, connected } = open();
  const { token } = await app.tokens.clients.create({ name: 'Claude Code', tier: 'act' });
  const client = await connected(token);

  await expect(new SkillsClient(client).get(AUTOMATION)).rejects.toThrow('No skill is served');
  await expect(client.readResource({ uri: AUTOMATION })).rejects.toThrow();
});

it('answers with no guides, not an error, once the last tool they are about is off', async () => {
  const app = openAgentMcp(async () => [tool(TOOL_NAMES.todos, answers('ok'), acts)]);
  const { token } = await app.tokens.clients.create({ name: 'Claude Code', tier: 'act' });
  const client = await connect(serve(app), token);

  expect((await client.listResources()).resources).toEqual([]);
  expect((await new SkillsClient(client).list()).skills).toEqual([]);
  expect(client.getInstructions()).not.toContain('skill://');
});
