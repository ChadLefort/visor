import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow-config';

import { ItemDoc } from '@/server/workflow/documents';

import type { MoveDependencies } from './move';
import { git } from './peer-runs.fixture';
import { createOrchestrationTools } from './tools';

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

const propose = (item: Record<string, unknown>, line: Record<string, unknown> = {}) => {
  const dependencies = {
    readSettings: async () => ({ workflow: DEFAULT_WORKFLOW, orchestrator: true }),
    projectFolders: async () => [],
    peers: {
      other: (name: string) =>
        ['Mac', 'https://mac.example.test'].includes(name)
          ? { url: 'https://mac.example.test', name: 'Mac' }
          : undefined,
    },
    engine: () => {
      throw new Error('Nothing may take on stages.');
    },
  } as unknown as MoveDependencies;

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

test("a run, a sandboxed conversation or a read-only review can't propose a split", async () => {
  await expect(propose({ runOf: { key: 'PROJ-1', summary: 'Split' } })).rejects.toThrow(
    "A run, or a chat Visor started, can't split its work.",
  );
  await expect(propose({ origin: 'agent' })).rejects.toThrow("can't split its work");
  await expect(propose({ sandboxed: true })).rejects.toThrow(
    "A sandboxed conversation can't split its work",
  );

  // A read-only chat outside the sandbox still only reads: its runs would change the project.
  await expect(propose({ origin: 'memory', readOnly: ['/fixture/site'] })).rejects.toThrow(
    "A memory review only reads, so it can't split its work.",
  );
});

test('a part for another instance names a linked one, in a repository it can find', async () => {
  await expect(propose({}, { instance: 'Studio' })).rejects.toThrow(
    "Studio isn't another linked instance.",
  );

  const site = await mkdtemp(join(tmpdir(), 'visor-no-origin-'));

  folders.push(site);
  git(site, 'init', '-q');
  await expect(propose({ sourceRepo: site }, { instance: 'Mac' })).rejects.toThrow(
    `${site} has no origin remote`,
  );
});

test('a run moves only once the owner has written since the split started', async () => {
  const api = () =>
    ({
      conversationId: 'ticket',
      snapshot: async (doc: unknown) =>
        doc === ItemDoc ? { item: { key: 'PROJ-1', kind: 'coding' } } : undefined,
    }) as unknown as ToolExecutionApi;

  const tool = createOrchestrationTools({} as MoveDependencies).find(
    (each) => each.name === 'move_run',
  );

  if (!tool) throw new Error('No move_run.');

  await expect(
    tool.execute({ run: 'API part', instance: 'Mac' } as never, api(), BACKGROUND_CONTEXT),
  ).rejects.toThrow(
    "Only the owner moves a run, and they haven't written since the split started.",
  );
});
