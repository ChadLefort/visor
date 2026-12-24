import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Message } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { defineExtension, section } from '@earendil-works/pi-durable';
import type { PromptInput } from '@earendil-works/pi-durable';

import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { steadyRunSections } from './run-sections';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const MAC = '9b0d7c1e-6a1f-4a55-8f0e-2f6f1f3f9c10';

test('a Mac that connects and memory saved elsewhere reach the prompt with the next message, not mid-run', async () => {
  const { options, faux } = createFixtureModels();
  const app = await openFixtureApplication({ config: loadConfig(), modelOptions: options });

  cleanups.push(app.close);

  const prompts: Record<string, string | null>[] = [];
  let disconnect = () => {};

  const reply = async (messages: readonly Message[]) => {
    prompts.push(
      Object.assign(
        { systemEntries: `${messages.filter(({ role }) => role === 'system').length}` },
        ...messages.map((message) => (message.role === 'system' ? message.sections : undefined)),
      ),
    );

    if (prompts.length === 1) {
      disconnect = app.paneHosts.open({ id: MAC, session: 'mac', end: () => {}, send: () => true });
      await app.memory.changeEntry({ id: 'user', text: 'Their dog is named Fig.' });
    }

    return prompts.length < 4
      ? fauxAssistantMessage(fauxToolCall('read', { path: 'chamber.txt' }), {
          stopReason: 'toolUse',
        })
      : fauxAssistantMessage('Every chamber is open.');
  };

  faux.setResponses(
    Array.from(
      { length: 6 },
      () =>
        ({ messages }) =>
          reply(messages),
    ),
  );

  const { key } = await app.chats.createChat({ content: 'Check the chambers', mode: 'folder' });

  await settleChat(app, key);
  expect(prompts).toHaveLength(4);

  for (const prompt of prompts) expect(prompt).toEqual(prompts[0] ?? {});

  await app.conversations.message(key, 'And now?', 'followUp', crypto.randomUUID());
  await settleChat(app, key);
  disconnect();

  expect(prompts[0]?.['window-panes']).toBeUndefined();
  expect(prompts.at(-1)?.memory).toContain('Fig');
  expect(prompts.at(-1)?.['window-panes']).toContain('open on their Mac');
});

const renders = () => {
  let count = 0;

  const [extension] = steadyRunSections([
    defineExtension({
      name: 'fixture',
      sections: [section('targets', () => `${(count += 1)}`), section('agents', () => `${count}`)],
    }),
  ]);

  const render = async (turns: number, input: object = {}, key = 'targets') =>
    extension?.sections
      ?.find((item) => item.key === key)
      ?.render(
        {
          conversationId: 1,
          agent: { model: { provider: 'fixture', modelId: 'one' } },
          env: { cwd: '/chamber' },
          shown: { ask: 'Ask.' },
          read: { snapshot: async () => ({ run: { turns } }) },
          ...input,
        } as unknown as PromptInput,
        BACKGROUND_CONTEXT,
      );

  return render;
};

test('a new run, another model or folder, or a compacted prompt gets the section afresh', async () => {
  const render = renders();

  expect([await render(0), await render(1), await render(2)]).toEqual(['1', '1', '1']);
  expect(await render(3, { agent: { model: { provider: 'fixture', modelId: 'two' } } })).toBe('2');
  expect(await render(3, { env: { cwd: '/annex' } })).toBe('3');
  expect(await render(3, { conversationId: 2 })).toBe('4');
  expect(await render(4, { shown: {} })).toBe('5');
  expect([await render(5), await render(0)]).toEqual(['5', '6']);
});

test('a section the owner writes stays live', async () => {
  const render = renders();

  await render(0);
  expect(await render(1, {}, 'agents')).toBe('1');
  await render(0);
  expect(await render(2, {}, 'agents')).toBe('2');
});
