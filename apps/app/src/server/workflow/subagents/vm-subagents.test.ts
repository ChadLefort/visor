import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TranscriptContext } from '@earendil-works/pi-ai';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import { getCurrentSystemPrompt } from '@earendil-works/pi-ai/utils/transcript';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { REPLACED_BY } from '@visor/shared/vms/vm-models';

import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const AGENT = `---
description: Checks things
model: antigravity/gemini-4-neon
thinking: high
---
You check.`;

const handOff = async ({ google, model }: { google?: string; model?: string } = {}) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-vm-subagent-'));
  const file = join(root, 'agents', 'Checker.md');
  const { options, faux } = createFixtureModels();
  let prompt = '';
  let result = '';

  const answer = ({ messages }: TranscriptContext) => {
    const last = messages.findLast(({ role }) => role !== 'system');

    if (last?.role === 'toolResult') {
      result = JSON.stringify(last.content);

      return fauxAssistantMessage('Done.');
    }

    if (JSON.stringify(last?.content).includes('Look at it')) return fauxAssistantMessage('Fine.');

    prompt = getCurrentSystemPrompt(messages);

    return fauxAssistantMessage(
      fauxToolCall('hand_off', {
        action: 'subagent',
        role: 'reviewer',
        agent: 'Checker',
        prompt: 'Look at it.',
        background: false,
        ...(model ? { model } : {}),
      }),
      { stopReason: 'toolUse' },
    );
  };

  faux.setResponses(Array.from({ length: 20 }, () => answer));
  await mkdir(join(root, 'agents'), { recursive: true });
  await writeFile(file, AGENT);
  process.env.VISOR_VM_FOLDER = root;

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: {
      ...options,
      createRuntime: async (...asked) => {
        const runtime = await options.createRuntime?.(...asked);

        if (!runtime) throw new Error('The fixture has no models.');

        if (google) {
          const gemini = fauxProvider({
            provider: 'google',
            models: [{ id: google, reasoning: true }],
          });

          gemini.setResponses([fauxAssistantMessage('Fine.')]);
          runtime.registerNativeProvider(gemini.provider);
        }

        return runtime;
      },
    },
  }).finally(() => {
    delete process.env.VISOR_VM_FOLDER;
  });

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const { key } = await app.chats.createChat({ content: 'Hello', mode: 'folder' }, FIXTURE_OWNER);

  await settleChat(app, key);
  expect(await readFile(file, 'utf8')).toBe(AGENT);

  return { prompt, result, agents: (await app.conversations.snapshot(key)).agents };
};

it.each([
  [
    'the same Gemini model through a Google API key',
    'gemini-4-neon',
    'google/gemini-4-neon',
    'same',
  ],
  ['the chat’s own model without a match', 'gemini-4', 'fixture/fixture', 'chat'],
] as const)(
  'runs a subagent set to Antigravity on %s, and tells the agent',
  async (_, google, model, by) => {
    const { prompt, result, agents } = await handOff({ google });

    expect(agents).toMatchObject([{ agentName: 'Checker', model }]);
    expect(result).toContain('Fine.');
    expect(result).toContain(`It runs on ${model}: ${REPLACED_BY[by]}. Tell the owner.`);
    expect(prompt).toContain('- Checker (');
    expect(prompt).not.toContain('antigravity/');
  },
);

it('still refuses an Antigravity model that the agent asks for', async () => {
  const { result, agents } = await handOff({ model: 'antigravity/gemini-4-neon' });

  expect(result).toContain("isn't signed in here");
  expect(agents ?? []).toEqual([]);
});
