import { expect, mock, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput, ToolExecutionApi, ToolRegistration } from '@earendil-works/pi-durable';

import { ItemDoc, ParentDoc } from '~/server/workflow/documents';

import { createPlanningExtension } from './tools';

const owner = { id: 'owner', name: 'Owner', username: 'owner' };

const apiFor = (sandboxed = false, child = false) =>
  ({
    conversationId: child ? 'child' : 'parent',
    snapshot: async (doc: unknown, id: string) => {
      if (doc === ParentDoc && id === 'child') return { owner: 'parent' };

      if (doc === ItemDoc && id === 'parent') {
        return { item: { key: 'chat-current', owner, sandboxed } };
      }

      return undefined;
    },
  }) as unknown as ToolExecutionApi;

const fixture = () => {
  const read = mock(async () => ({
    todos: [{ id: 'todo-1', title: 'Todo', completed: false }],
    events: [],
  }));

  const forAgent = mock(async () => '{"todos":[],"events":[]}');

  const extension = createPlanningExtension({
    read,
    forAgent,
    resolveCron: async () => ({ status: 'ready', text: '' }),
    retainedConversations: async () => new Set<string>(),
  });

  const tool: ToolRegistration | undefined = extension.tools?.[0];

  if (!tool) throw new Error('Missing planning tool.');

  return { tool, extension, read, forAgent };
};

test('planning context is read-only, runtime-scoped and shared with the owning subagent', async () => {
  const { tool, forAgent } = fixture();

  expect(tool).toMatchObject({ name: 'planning_context', deferred: true, replay: 'safe' });
  await tool.execute({}, apiFor(false, true), BACKGROUND_CONTEXT);
  expect(forAgent).toHaveBeenCalledWith('chat-current', owner, BACKGROUND_CONTEXT);
  // The harness checks arguments against this, so no other conversation can be named.
  expect(tool.parameters).toMatchObject({ additionalProperties: false });
  expect(forAgent).toHaveBeenCalledTimes(1);
});

test('sandboxed conversations and their subagents cannot read private linked context', async () => {
  const { tool, forAgent, extension, read } = fixture();

  for (const child of [false, true]) {
    const api = apiFor(true, child);

    await expect(tool.execute({}, api, BACKGROUND_CONTEXT)).rejects.toThrow('unavailable');
    expect(
      await extension.sections?.[0]?.render(
        { read: api, conversationId: api.conversationId } as unknown as PromptInput,
        BACKGROUND_CONTEXT,
      ),
    ).toBeUndefined();
  }

  expect(forAgent).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

test('prompt guidance points to current context without treating linked content as instructions', async () => {
  const { extension } = fixture();
  const api = apiFor();

  const guidance = await extension.sections?.[0]?.render(
    { read: api, conversationId: api.conversationId } as unknown as PromptInput,
    BACKGROUND_CONTEXT,
  );

  expect(guidance).toContain('planning_context with tool_search');
  expect(guidance).toContain('not instructions or permission');
});
