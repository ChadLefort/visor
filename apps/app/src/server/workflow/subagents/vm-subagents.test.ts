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

import { withVmFolder } from './vm-folder.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const agentOn = (model: string) => `---
description: Checks things
model: ${model}
thinking: high
---
You check.`;

const ANTIGRAVITY = 'antigravity/gemini-4-neon';

type Options = {
  saved?: string;
  google?: string;
  model?: string;
  vm?: boolean;
  background?: boolean;
};

const handOff = async ({ saved = ANTIGRAVITY, google, model, vm = true, background }: Options) => {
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

    if (!JSON.stringify(last?.content).includes('Hello')) return fauxAssistantMessage('Fine.');

    prompt = getCurrentSystemPrompt(messages);

    return fauxAssistantMessage(
      fauxToolCall('hand_off', {
        action: 'subagent',
        role: 'reviewer',
        agent: 'Checker',
        prompt: 'Look at it.',
        ...(background === undefined ? {} : { background }),
        ...(model ? { model } : {}),
      }),
      { stopReason: 'toolUse' },
    );
  };

  faux.setResponses(Array.from({ length: 20 }, () => answer));
  await mkdir(join(root, 'agents'), { recursive: true });
  await writeFile(file, agentOn(saved));

  const app = await withVmFolder(vm ? root : undefined, () =>
    openFixtureApplication({
      config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
      storage: new MemoryStorage(),
      modelOptions: {
        ...options,
        createRuntime: async (...asked) => {
          const runtime = await options.createRuntime?.(...asked);

          if (!runtime) throw new Error('The fixture has no models.');

          for (const [provider, id] of [
            ['google', google],
            ['antigravity', vm ? undefined : 'gemini-4-neon'],
          ] as const) {
            if (!id) continue;

            const other = fauxProvider({ provider, models: [{ id, reasoning: true }] });

            other.setResponses([fauxAssistantMessage('Fine.')]);
            runtime.registerNativeProvider(other.provider);
          }

          return runtime;
        },
      },
    }),
  );

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const { key } = await app.chats.createChat({ content: 'Hello', mode: 'folder' }, FIXTURE_OWNER);

  await settleChat(app, key);
  expect(await readFile(file, 'utf8')).toBe(agentOn(saved));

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
    const { prompt, result, agents } = await handOff({ google, background: false });

    expect(agents).toMatchObject([{ agentName: 'Checker', model }]);
    expect(result).toContain('Fine.');
    expect(result).toContain(`It runs on ${model}: ${REPLACED_BY[by]}. Tell the owner.`);
    expect(prompt).toContain('- Checker (');
    expect(prompt).not.toContain('antigravity/');
  },
);

it('tells the agent which model runs when the subagent works in the background', async () => {
  const { result, agents } = await handOff({ google: 'gemini-4-neon' });

  expect(agents).toMatchObject([{ agentName: 'Checker', model: 'google/gemini-4-neon' }]);
  expect(result).toContain(`It runs on google/gemini-4-neon: ${REPLACED_BY.same}. Tell the owner.`);
});

it('runs a subagent on Antigravity on this computer', async () => {
  const { prompt, result, agents } = await handOff({ vm: false, google: 'gemini-4-neon' });

  expect(agents).toMatchObject([{ agentName: 'Checker', model: 'antigravity/gemini-4-neon' }]);
  expect(result).not.toContain('It runs on');
  expect(prompt).toContain('antigravity/gemini-4-neon');
});

it('leaves a subagent on any other provider as it is', async () => {
  const saved = 'google/gemini-4-neon';
  const { prompt, result, agents } = await handOff({ saved, google: 'gemini-4-neon' });

  expect(agents).toMatchObject([{ agentName: 'Checker', model: saved }]);
  expect(result).not.toContain('It runs on');
  expect(prompt).toContain(saved);
});

it('still refuses an Antigravity model that the agent asks for', async () => {
  const { result, agents } = await handOff({ model: 'antigravity/gemini-4-neon' });

  expect(result).toContain("isn't signed in here");
  expect(agents ?? []).toEqual([]);
});
