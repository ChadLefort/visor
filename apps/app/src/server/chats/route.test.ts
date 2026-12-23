import { expect, it } from 'bun:test';

import type { NewChatInput } from '@visor/shared/chats/chats';
import type { Message } from '@visor/shared/chats/transcript';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { mountRoutes } from '~/lib/http/routes.fixture';
import { ticket } from '~/server/frame/today.fixture';

import { createChatRoutes } from './route';

const PARENT = 'chat-6e74fa44-688e-4f9d-b9aa-4b313f38bcd3';

const parent = ticket({
  key: PARENT,
  kind: 'chat',
  summary: 'Fix the flaky deploy',
  repository: '/project-a',
});

const opus = {
  provider: 'anthropic',
  modelId: 'claude-opus-5-5',
  thinkingLevel: 'high' as const,
};

const long = `It retries the upload ${'three times. '.repeat(200)}`;

const messages: Message[] = [
  { id: 'ask', role: 'user', text: 'The deploy keeps failing on Tower.' },
  { id: 'stage', role: 'user', source: 'workflow', text: 'Stage instructions.' },
  {
    id: 'run',
    role: 'user',
    text: 'ls',
    shell: {
      command: 'ls',
      shared: false,
      requestId: 'run-1',
      output: '',
      truncated: false,
      status: 'done',
      exitCode: 0,
      startedAt: 0,
      durationMs: 0,
    },
  },
  { id: 'long', role: 'assistant', text: long },
];

const VM_PROJECT = '/project-vm';

const started = async (body: object, inVm = false) => {
  const chats: NewChatInput[] = [];
  const asked: string[] = [];

  const routes = new Hono<ApiEnv>()
    .use(async (c, next) => {
      c.set('session', { owner: { id: 'owner' } } as never);
      await next();
    })
    .route(
      '/',
      createChatRoutes({
        createChat: async (input) => {
          chats.push(input);

          return ticket({ key: 'chat-side', kind: 'chat', summary: input.content });
        },
        runsIn: async () => ({ vm: null, choices: [] }),
        inVm: async () => inVm,
        snapshot: async (key) => {
          asked.push(key);

          return { ticket: parent, messages };
        },
        vmOf: async () => (inVm ? VM_PROJECT : undefined),
        vmFor: async ({ folder }) => (folder === VM_PROJECT ? VM_PROJECT : undefined),
        instances: (reachesNone) =>
          reachesNone ? [] : [{ name: 'Tower', url: 'https://tower.local' }],
        models: async () => ({
          models: [
            {
              provider: 'anthropic',
              id: 'claude-sonnet-5-5',
              name: 'Claude Sonnet 5.5',
              contextWindow: 1_000_000,
              thinkingLevels: ['off', 'low', 'high'],
            },
            {
              provider: 'openai',
              id: 'gpt-6',
              name: 'GPT-6',
              contextWindow: 400_000,
              thinkingLevels: ['low', 'medium'],
            },
          ],
        }),
        projects: async () => ['/project-a'],
        definitions: async (project) =>
          project ? [{ name: 'reviewer', description: 'Reviews changes', source: 'project' }] : [],
      }),
    );

  const response = await mountRoutes('/api', routes).request('/api/chats', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'why three retries?', mode: 'folder', ...body }),
  });

  return { status: response.status, chats, asked };
};

it('starts a side chat with the conversation it was asked from as its background', async () => {
  const { status, chats, asked } = await started({ sideOf: PARENT });
  const context = chats[0]?.context ?? '';

  expect(status).toBe(201);
  expect(asked).toEqual([PARENT]);
  expect(chats[0]).not.toHaveProperty('sideOf');
  expect(chats[0]).toMatchObject({ said: 'owner', vm: null });
  expect(context).toStartWith(
    `The owner asked this in passing from the conversation "Fix the flaky deploy" (${PARENT}, /work/${PARENT}).`,
  );
  expect(context).toContain('It works in /project-a.');
  expect(context).toContain('Owner: The deploy keeps failing on Tower.\n\nVisor: It retries');
  expect(context).not.toContain('Stage instructions');
  expect(context).not.toContain('Owner: ls');
  expect(context).toEndWith(`Visor: ${long.slice(0, 2000)}…`);
});

it('leaves the background of a side chat of a VM’s chat to that VM', async () => {
  const { status, chats, asked } = await started({ sideOf: PARENT }, true);

  expect(status).toBe(201);
  expect(asked).toEqual([]);
  expect(chats[0]).toMatchObject({ sideOf: PARENT, content: 'why three retries?' });
  expect(chats[0]).not.toHaveProperty('context');
});

it('keeps a chat without a parent as it was asked', async () => {
  const { chats, asked } = await started({ context: 'Background.' });

  expect(asked).toEqual([]);
  expect(chats[0]?.context).toBe('Background.');
});

it('hands off to an instance the text mentions when the client asks', async () => {
  const { chats } = await started({ content: '@tower check the deploy', readMentions: true });

  expect(chats[0]?.handOff).toEqual({
    instances: ['https://tower.local'],
    prompt: 'check the deploy',
  });
});

it('hands nothing off from a chat that starts in a VM, which reaches no instance', async () => {
  const body = { content: '@tower check the deploy', readMentions: true };
  const project = await started({ ...body, folder: VM_PROJECT });
  const beside = await started({ ...body, sideOf: PARENT }, true);
  const besideHere = await started({ ...body, sideOf: PARENT });

  expect(project.chats[0]).toMatchObject({ content: '@tower check the deploy' });
  expect(project.chats[0]).not.toHaveProperty('handOff');
  expect(beside.chats[0]).not.toHaveProperty('handOff');
  expect(besideHere.chats[0]).toHaveProperty('handOff');
});

it('starts on the model a typed message leads with, naming the others it mentions', async () => {
  const content = '@anthropic/claude-sonnet-5-5 review the deploy, then ask @openai/gpt-6 about it';
  const typed = await started({ content, agent: opus, readMentions: true });
  const pasted = await started({ content, agent: opus });

  expect(typed.chats[0]?.agent).toEqual({
    provider: 'anthropic',
    modelId: 'claude-sonnet-5-5',
    thinkingLevel: 'high',
  });
  expect(typed.chats[0]?.mentions).toEqual({
    models: [{ provider: 'openai', modelId: 'gpt-6', name: 'GPT-6' }],
    agents: [],
  });
  expect(pasted.chats[0]?.agent).toEqual(opus);
  expect(pasted.chats[0]).not.toHaveProperty('mentions');
});

it("runs a project's subagent on the model typed beside it, keeping the chat's own", async () => {
  const content = '@anthropic/claude-sonnet-5-5 @reviewer audit the auth flow';
  const body = { content, agent: opus, readMentions: true };
  const project = await started({ ...body, folder: '/project-a' });
  const elsewhere = await started({ ...body, folder: '/home/owner/lab' });

  expect(project.chats[0]?.agent).toEqual(opus);
  expect(project.chats[0]?.mentions).toEqual({
    models: [{ provider: 'anthropic', modelId: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' }],
    agents: [],
  });
  expect(elsewhere.chats[0]?.agent).toEqual({ ...opus, modelId: 'claude-sonnet-5-5' });
});

it("leaves a mention in text the owner didn't type as a prompt alone", async () => {
  const { chats } = await started({ content: 'Shared: @tower shipped the fix' });

  expect(chats[0]).not.toHaveProperty('handOff');
});
