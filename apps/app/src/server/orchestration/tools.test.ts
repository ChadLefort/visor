import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow-config';

import { ItemDoc } from '@/server/workflow/documents';

import type { SplitDependencies } from './split';
import { createOrchestrationTools } from './tools';

const propose = (item: Record<string, unknown>, line: Record<string, unknown> = {}) => {
  const dependencies = {
    readSettings: async () => ({ workflow: DEFAULT_WORKFLOW, orchestrator: true }),
    projectFolders: async () => [],
    checkModel: async () => undefined,
    peers: {
      other: (name: string) =>
        ['Mac', 'https://mac.example.test'].includes(name)
          ? { url: 'https://mac.example.test', name: 'Mac' }
          : undefined,
      identity: async () => undefined,
    },
    engine: () => {
      throw new Error('Nothing may take on stages.');
    },
  } as unknown as SplitDependencies;

  const api = {
    conversationId: 'chat',
    snapshot: async (doc: unknown) =>
      doc === ItemDoc ? { item: { key: 'chat-1', kind: 'chat', ...item } } : undefined,
  } as unknown as ToolExecutionApi;

  const [tool] = createOrchestrationTools(dependencies);

  if (!tool) throw new Error('No propose_split.');

  return tool.execute(
    { lines: [{ title: 'One part', brief: 'Do it.', ...line }] } as never,
    api,
    BACKGROUND_CONTEXT,
  );
};

test("a run, or a sandboxed conversation, can't propose a split", async () => {
  await expect(propose({ runOf: { key: 'PROJ-1', summary: 'Split' } })).rejects.toThrow(
    "A run, or a chat Visor started, can't split its work.",
  );
  await expect(propose({ origin: 'agent' })).rejects.toThrow("can't split its work");
  await expect(propose({ sandboxed: true })).rejects.toThrow(
    "A sandboxed conversation can't split its work",
  );
});

test('a part for another instance names a linked one, in a repository it can find', async () => {
  await expect(propose({}, { instance: 'Studio' })).rejects.toThrow(
    "Studio isn't another linked instance.",
  );
  await expect(propose({ sourceRepo: '/fixture/site' }, { instance: 'Mac' })).rejects.toThrow(
    '/fixture/site has no origin remote',
  );
});
