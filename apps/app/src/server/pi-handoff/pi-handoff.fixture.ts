import { mkdir, mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Message } from '@earendil-works/pi-ai';

import { openPiForkArtifacts } from './artifacts';
import type { PiForkSource } from './context';

export const fixtureMessages = (): Message[] => [
  { role: 'user', content: 'Find the regression.', timestamp: 1000 },
  {
    role: 'assistant',
    api: 'fixture-api',
    provider: 'fixture',
    model: 'fixture-model',
    thinkingLevel: 'high',
    content: [
      { type: 'thinking', thinking: 'Check the genuine fixture.', thinkingSignature: 'opaque' },
      { type: 'toolCall', id: 'call1', name: 'read', arguments: { path: 'src/example.ts' } },
    ],
    usage: {
      input: 20,
      output: 5,
      cacheRead: 3,
      cacheWrite: 0,
      totalTokens: 28,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'toolUse',
    timestamp: 2000,
  },
  {
    role: 'toolResult',
    toolCallId: 'call1',
    toolName: 'read',
    content: [{ type: 'text', text: 'export const value = 1;' }],
    isError: false,
    timestamp: 3000,
  },
];

export const forkFixture = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-pi-fork-')));
  const cwd = join(root, "ticket 'with spaces;$(ignored)");
  const bundle = join(root, 'bundle');
  const artifactsRoot = join(root, "private 'artifacts;$(ignored)");

  for (const path of [cwd, bundle]) await mkdir(path, { mode: 0o700 });

  const artifacts = await openPiForkArtifacts({
    root: artifactsRoot,
    forbiddenRoots: [cwd, bundle],
  });

  const source: PiForkSource = {
    conversationId: 'main-conversation',
    checkpointId: 'checkpoint-1',
    cwd,
    messages: fixtureMessages(),
    model: { provider: 'fixture', modelId: 'fixture-model' },
    thinkingLevel: 'high',
    hasContextBoundary: false,
  };

  const fork = await artifacts.create(
    'owner',
    'PROJ-42',
    {
      requestId: 'fork-1',
      checkpointId: source.checkpointId,
    },
    async () => source,
  );

  return {
    root,
    cwd,
    bundle,
    artifactsRoot,
    artifacts,
    source,
    fork,
  };
};
