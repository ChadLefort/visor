import { expect, test } from 'bun:test';

import { LinkViewSchema } from '../link/link';
import type { RemoteChat } from '../link/link';
import { parseModelReference } from '../models/model-options';
import type { ModelOption } from '../models/model-options';
import { quickly } from '../time/quickly.fixture';
import handles from './mention-handles.fixtures.json';
import offered from './mention-instances.fixtures.json';
import { mentionDetail } from './mention-rows';
import {
  conversationToken,
  councilToken,
  findMentions,
  instanceHandle,
  mentionConversations,
  mentionInstances,
  messageIntent,
  modelToken,
  sentWith,
  workflowToken,
} from './mentions';
import type { MentionConversation, MentionSources } from './mentions';

const opus: ModelOption = {
  provider: 'anthropic',
  id: 'claude-opus-5-5',
  name: 'Claude Opus 5.5',
  contextWindow: 200_000,
  thinkingLevels: ['off', 'low', 'medium', 'high'],
};

const flash: ModelOption = {
  provider: 'openrouter',
  id: 'deepseek/deepseek-v4.1-flash[1m]',
  name: 'DeepSeek-V4.1-Flash[1m]',
  contextWindow: 1_000_000,
  thinkingLevels: [],
};

const sources: MentionSources = {
  instances: [
    { name: 'Tower', url: 'https://tower.example.test', color: '#4ec9b0', icon: 'server' },
    { name: 'iMac', url: 'https://mac.example.test' },
  ],
  models: [opus, flash],
};

const named = (text: string) =>
  findMentions(text, sources).map(({ from, to, mention }) => ({
    text: text.slice(from, to),
    name: {
      instance: () => (mention.kind === 'instance' ? mention.instance.name : ''),
      conversation: () => (mention.kind === 'conversation' ? mention.conversation.key : ''),
      model: () => (mention.kind === 'model' ? mention.model.name : ''),
      agent: () => (mention.kind === 'agent' ? mention.agent.id : ''),
      definition: () => (mention.kind === 'definition' ? mention.definition.name : ''),
      'new-agent': () => 'New subagent',
      file: () => (mention.kind === 'file' ? mention.path : ''),
      workflow: () => (mention.kind === 'workflow' ? mention.workflow.name : ''),
      council: () => (mention.kind === 'council' ? mention.council.name : ''),
    }[mention.kind](),
    ...(mention.kind === 'model' && mention.thinkingLevel ? { level: mention.thinkingLevel } : {}),
  }));

test.each(handles)('shared fixture: "$name" goes by @$handle', ({ name, handle }) => {
  expect(instanceHandle(name)).toBe(handle);
});

test('a name full of dashes keeps the ones inside', () => {
  const dashes = '-'.repeat(50_000);

  expect(quickly(() => instanceHandle(`--Tower${dashes}2--`))).toBe(`tower${dashes}2`);
});

test('instances go by their name as a handle, and models by provider, id and level', () => {
  expect(instanceHandle(' iMac ')).toBe('imac');
  expect(modelToken(opus, 'high')).toBe('@anthropic/claude-opus-5-5:high');
  expect(parseModelReference('@anthropic/claude-opus-5-5:high')).toEqual({
    provider: 'anthropic',
    modelId: 'claude-opus-5-5',
    thinkingLevel: 'high',
  });
  // A colon that isn't a thinking level belongs to the id, as in Bedrock's.
  expect(parseModelReference('bedrock/claude-v1:0')).toEqual({
    provider: 'bedrock',
    modelId: 'claude-v1:0',
  });
  expect(parseModelReference('tower')).toBeUndefined();
  expect(parseModelReference('anthropic/')).toBeUndefined();
});

test('finds mentions in prose, leaving out punctuation, code, emails and unknown names', () => {
  expect(named('@tower use @anthropic/claude-opus-5-5:high to run the audit.')).toEqual([
    { text: '@tower', name: 'Tower' },
    { text: '@anthropic/claude-opus-5-5:high', name: 'Claude Opus 5.5', level: 'high' },
  ]);
  expect(named('Ask (@imac), then @openrouter/deepseek/deepseek-v4.1-flash[1m].')).toEqual([
    { text: '@imac', name: 'iMac' },
    { text: '@openrouter/deepseek/deepseek-v4.1-flash[1m]', name: 'DeepSeek-V4.1-Flash[1m]' },
  ]);
  expect(
    named('me@tower, `@tower`, @someone, @anthropic/claude-opus-5-5:max\n```\n@tower\n```'),
  ).toEqual([]);
});

const reviewer = {
  id: '7',
  stage: 'implement' as const,
  role: 'reviewer' as const,
  assignment: 'Review the change.',
  agentName: 'Reviewer',
  status: 'reported' as const,
  statusLabel: 'Result ready',
};

const withAgents: MentionSources = { ...sources, agents: [reviewer] };

test('a model the message starts with switches the conversation, at a level it supports', () => {
  expect(messageIntent('@anthropic/claude-opus-5-5 review it', sources, 'high')).toMatchObject({
    switchTo: { provider: 'anthropic', modelId: 'claude-opus-5-5', thinkingLevel: 'high' },
    models: [],
  });
  expect(
    messageIntent('  @anthropic/claude-opus-5-5:low go', sources, 'high').switchTo,
  ).toMatchObject({
    thinkingLevel: 'low',
  });
  expect(messageIntent('@anthropic/claude-opus-5-5 go', sources, 'xhigh').switchTo).toMatchObject({
    thinkingLevel: 'off',
  });
});

test('a model anywhere else is named for the agent, as for subagents, and switches nothing', () => {
  const intent = messageIntent('Use @anthropic/claude-opus-5-5:high subagents for this', sources);

  expect(intent.switchTo).toBeUndefined();
  expect(intent.models).toEqual([
    {
      provider: 'anthropic',
      modelId: 'claude-opus-5-5',
      thinkingLevel: 'high',
      name: 'Claude Opus 5.5',
    },
  ]);
});

test('beside an instance, the one model mentioned goes with the hand-off and nothing switches', () => {
  expect(messageIntent('@anthropic/claude-opus-5-5 @tower run the audit', sources)).toEqual({
    handOff: {
      instances: ['https://tower.example.test'],
      model: { provider: 'anthropic', modelId: 'claude-opus-5-5' },
      prompt: 'Claude Opus 5.5 run the audit',
    },
    models: [],
    agents: [],
  });
  expect(
    messageIntent(
      '@tower @imac compare @anthropic/claude-opus-5-5 and @openrouter/deepseek/deepseek-v4.1-flash[1m]',
      sources,
    ).handOff,
  ).toEqual({
    instances: ['https://tower.example.test', 'https://mac.example.test'],
    prompt: 'compare Claude Opus 5.5 and DeepSeek-V4.1-Flash[1m]',
  });
});

test('the instances get the words without the mentions their agents would act on again', () => {
  const prompt = (text: string) =>
    messageIntent(text, { ...withAgents, files: ['src/app.ts'] }).handOff?.prompt;

  expect(prompt('@tower use @anthropic/claude-opus-5-5:medium to tell me a joke')).toBe(
    'use Claude Opus 5.5 (medium thinking) to tell me a joke',
  );
  expect(prompt(' @tower, @imac, compare @anthropic/claude-opus-5-5 runs')).toBe(
    'compare Claude Opus 5.5 runs',
  );
  expect(prompt('Ask @tower whether @agent:7 was right about @src/app.ts and `@tower`')).toBe(
    'Ask Tower whether Reviewer was right about src/app.ts and `@tower`',
  );

  const text = prompt('@tower @imac hand @anthropic/claude-opus-5-5:high @agent:7 @src/app.ts');

  expect(findMentions(text ?? '', { ...withAgents, files: ['src/app.ts'] })).toEqual([]);
  expect(messageIntent('@tower, @imac', sources).handOff).toBeUndefined();
});

test('a subagent the message starts with gets it; one anywhere else is named for the agent', () => {
  expect(messageIntent('@agent:7 look again at the tests', withAgents).steer).toBe(reviewer);
  expect(messageIntent('What did @agent:7 find?', withAgents)).toEqual({
    models: [],
    agents: [{ id: '7', role: 'reviewer', status: 'reported', name: 'Reviewer' }],
  });
  expect(messageIntent('What did @agent:8 find?', withAgents).agents).toEqual([]);
});

test('attached files count by their whole path, brackets and all; others stay text', () => {
  const files = ['app/(shop)/[id]/page.tsx', 'src/app.ts'];
  const text = 'See @app/(shop)/[id]/page.tsx and @src/app.ts. Not @src/app.tsx or @README.md';
  const found = findMentions(text, { ...sources, files });

  expect(found.map(({ from, to }) => text.slice(from, to))).toEqual([
    '@app/(shop)/[id]/page.tsx',
    '@src/app.ts',
  ]);
  expect(found.map(({ mention }) => mention.kind)).toEqual(['file', 'file']);
  expect(
    messageIntent('@anthropic/claude-opus-5-5 on @src/app.ts', { ...sources, files }).switchTo,
  ).toMatchObject({ modelId: 'claude-opus-5-5' });
});

test('definition mentions start a fresh subagent only at the beginning, with model references intact', () => {
  const definition = { name: 'Reviewer', description: 'Review changes', source: 'global' as const };
  const catalog = { ...withAgents, definitions: [definition] };
  const intent = messageIntent('  @Reviewer review with @anthropic/claude-opus-5-5:high', catalog);

  expect(intent.delegate).toEqual({
    agent: 'Reviewer',
    assignment: 'review with @anthropic/claude-opus-5-5:high',
    model: 'anthropic/claude-opus-5-5:high',
  });
  expect(intent.switchTo).toBeUndefined();
  expect(intent.models).toMatchObject([{ modelId: opus.id, thinkingLevel: 'high' }]);
  expect(messageIntent('Ask @Reviewer about it', catalog).delegate).toBeUndefined();
  expect(messageIntent('Ask @Reviewer about it', catalog).definitions).toEqual([definition]);
  expect(messageIntent('@agent:7 review again', catalog).steer).toBe(reviewer);
  expect(messageIntent('`@Reviewer` review it', catalog).delegate).toBeUndefined();
  expect(messageIntent('@unknown review it', catalog).delegate).toBeUndefined();
  expect(messageIntent('@Reviewer', catalog).delegate).toBeUndefined();
  expect(messageIntent('@subagent check it', sources).delegate).toEqual({ assignment: 'check it' });
  expect(messageIntent('Ask @subagent to check it', sources).delegate).toBeUndefined();
});

test('agent definitions and a new subagent read as words in a hand-off', () => {
  const definition = { name: 'Reviewer', description: 'Review changes', source: 'global' as const };
  const sources = { ...withAgents, definitions: [definition] };

  expect(messageIntent('@tower have @reviewer check the auth', sources).handOff?.prompt).toBe(
    'have Reviewer check the auth',
  );
  expect(messageIntent('@tower start @subagent on the docs', sources).handOff?.prompt).toBe(
    'start a subagent on the docs',
  );
});

const tower = { name: 'Tower', url: 'https://tower.example.test' };
const mac = { name: 'iMac', url: 'https://mac.example.test' };

const started = (number: number, key: string, instance = tower): MentionConversation => ({
  instance,
  key,
  summary: `Audit ${number}`,
  number,
});

const withChats: MentionSources = {
  ...sources,
  conversations: [started(1, 'chat-one'), started(2, 'chat-two'), started(1, 'chat-mac', mac)],
};

test("a chat started on an instance goes by the instance's handle and its number there", () => {
  expect(conversationToken(started(2, 'chat-two'))).toBe('@tower:2');
  expect(
    findMentions('Ask @tower:2, then @imac:1. Not @tower:3 or @tower:', withChats).map(
      ({ from, to, mention }) => ({
        text: 'Ask @tower:2, then @imac:1. Not @tower:3 or @tower:'.slice(from, to),
        kind: mention.kind,
      }),
    ),
  ).toEqual([
    { text: '@tower:2', kind: 'conversation' },
    { text: '@imac:1', kind: 'conversation' },
    { text: '@tower', kind: 'instance' },
  ]);
});

test('a chat started on an instance carries on with the message, beside new chats elsewhere', () => {
  expect(messageIntent('@tower:2 how is it going?', withChats)).toEqual({
    handOff: {
      instances: [],
      chats: [{ url: 'https://tower.example.test', key: 'chat-two' }],
      prompt: 'how is it going?',
    },
    models: [],
    agents: [],
  });
  expect(
    messageIntent('@tower:1 @imac switch to @anthropic/claude-opus-5-5 and ask @tower:2', withChats)
      .handOff,
  ).toEqual({
    instances: ['https://mac.example.test'],
    chats: [
      { url: 'https://tower.example.test', key: 'chat-one' },
      { url: 'https://tower.example.test', key: 'chat-two' },
    ],
    model: { provider: 'anthropic', modelId: 'claude-opus-5-5' },
    prompt: 'switch to Claude Opus 5.5 and ask Tower\'s chat "Audit 2"',
  });
});

test('a model left out of the pickers still switches when a mention names it exactly', () => {
  const left = { ...sources, models: [flash], hidden: [opus] };
  const [found] = findMentions('@anthropic/claude-opus-5-5:high do it', left);

  expect(found?.mention).toEqual({ kind: 'model', model: opus, thinkingLevel: 'high' });
  expect(messageIntent('@anthropic/claude-opus-5-5:high do it', left).switchTo).toEqual({
    provider: 'anthropic',
    modelId: 'claude-opus-5-5',
    thinkingLevel: 'high',
  });
});

test('a workflow goes by its id, and one that is not a workflow stays plain text', () => {
  const workflows = [
    { id: 'default', name: 'Default' },
    { id: 'research-only', name: 'Research only' },
  ];

  const text = `Look into it ${workflowToken({ id: 'research-only' })}. Not @workflow:gone.`;

  expect(workflowToken({ id: 'research-only' })).toBe('@workflow:research-only');
  expect(
    findMentions(text, { ...sources, workflows }).map(({ from, to, mention }) => [
      text.slice(from, to),
      mention.kind,
    ]),
  ).toEqual([['@workflow:research-only', 'workflow']]);
  expect(messageIntent(text, { ...sources, workflows }).workflow).toEqual({
    id: 'research-only',
    name: 'Research only',
  });
  expect(
    messageIntent('Look into it @workflow:gone', { ...sources, workflows }),
  ).not.toHaveProperty('workflow');
});

test('a council goes by its name, and its request is the message without the mention', () => {
  const councils = [
    { name: 'co-review' },
    { name: 'broken', problem: 'Its lineup is unreadable.' },
  ];

  const withCouncils = { ...sources, councils };

  expect(councilToken({ name: 'co-review' })).toBe('@council:co-review');
  expect(messageIntent('Run @council:co-review on the staged diff.', withCouncils)).toMatchObject({
    council: { name: 'co-review', request: 'Run on the staged diff.' },
  });
  expect(messageIntent('@council:Co-Review  uncommitted ', withCouncils).council).toEqual({
    name: 'co-review',
    request: 'uncommitted',
  });
  expect(messageIntent('@council:broken all', withCouncils).council?.name).toBe('broken');
  expect(messageIntent('@council:co-review', withCouncils).council?.request).toBe('');
  expect(messageIntent('@council:gone all', withCouncils)).not.toHaveProperty('council');
  expect(messageIntent('@tower ask @council:co-review', withCouncils).handOff?.prompt).toBe(
    'ask the co-review council',
  );
});

test('a model just before a new subagent runs that subagent on it, without switching', () => {
  const definition = { name: 'Reviewer', description: 'Review changes', source: 'global' as const };
  const catalog = { ...sources, definitions: [definition] };

  const intent = messageIntent(
    '@anthropic/claude-opus-5-5:high  @Reviewer check the auth',
    catalog,
  );

  expect(intent.delegate).toEqual({
    agent: 'Reviewer',
    assignment: 'check the auth',
    model: 'anthropic/claude-opus-5-5:high',
  });
  expect(intent.switchTo).toBeUndefined();
  expect(messageIntent('@anthropic/claude-opus-5-5 @subagent look', catalog).delegate).toEqual({
    assignment: 'look',
    model: 'anthropic/claude-opus-5-5',
  });

  const apart = messageIntent('@anthropic/claude-opus-5-5 ask @Reviewer to look', catalog);

  expect(apart.delegate).toBeUndefined();
  expect(apart.switchTo).toMatchObject({ modelId: opus.id });
  expect(messageIntent('@anthropic/claude-opus-5-5 @Reviewer', catalog).switchTo).toMatchObject({
    modelId: opus.id,
  });
});

test('a model right beside a subagent is the one it runs on, before or after it, anywhere', () => {
  const reviewer = { name: 'Reviewer', description: 'Review changes', source: 'global' as const };
  const tester = { name: 'Tester', description: 'Test it', source: 'global' as const };
  const catalog = { ...sources, definitions: [reviewer, tester] };

  expect(
    messageIntent('@Reviewer @anthropic/claude-opus-5-5:high check the auth', catalog),
  ).toMatchObject({
    delegate: {
      agent: 'Reviewer',
      assignment: 'check the auth',
      model: 'anthropic/claude-opus-5-5:high',
    },
    models: [{ modelId: opus.id, thinkingLevel: 'high' }],
  });
  expect(messageIntent('@Reviewer @anthropic/claude-opus-5-5 look', catalog)).not.toHaveProperty(
    'pairs',
  );

  const mid = messageIntent(
    'Fix it, then ask @Reviewer @anthropic/claude-opus-5-5:high and @openrouter/deepseek/deepseek-v4.1-flash[1m] @Tester to check',
    catalog,
  );

  expect(mid.delegate).toBeUndefined();
  expect(mid.switchTo).toBeUndefined();
  expect(mid.pairs).toEqual([
    { agent: 'Reviewer', model: 'anthropic/claude-opus-5-5:high' },
    { agent: 'Tester', model: 'openrouter/deepseek/deepseek-v4.1-flash[1m]' },
  ]);
  expect(mid.models).toHaveLength(2);
  expect(
    messageIntent('Then @subagent @anthropic/claude-opus-5-5 checks it', catalog).pairs,
  ).toEqual([{ model: 'anthropic/claude-opus-5-5' }]);

  expect(messageIntent('Ask @Reviewer @anthropic/claude-opus-5-5 @Tester', catalog).pairs).toEqual([
    { agent: 'Reviewer', model: 'anthropic/claude-opus-5-5' },
  ]);

  expect(
    messageIntent(
      '@Reviewer check auth with @anthropic/claude-opus-5-5, then ask @Tester @anthropic/claude-opus-5-5',
      catalog,
    ).delegate?.model,
  ).toBe('anthropic/claude-opus-5-5');
  expect(
    messageIntent('@Reviewer check auth, then ask @Tester @anthropic/claude-opus-5-5', catalog)
      .delegate,
  ).not.toHaveProperty('model');

  const apart = messageIntent('Ask @Reviewer with @anthropic/claude-opus-5-5', catalog);

  expect(apart).not.toHaveProperty('pairs');
  expect(apart.models).toMatchObject([{ modelId: opus.id }]);
  expect(
    messageIntent('@anthropic/claude-opus-5-5 and ask @Reviewer', catalog).switchTo,
  ).toMatchObject({ modelId: opus.id });
});

test('a message sends a switch only to a model or level the conversation is not on', () => {
  const current = { model: opus, thinkingLevel: 'high' as const };
  const intent = (text: string) => messageIntent(text, sources, 'high');

  expect(sentWith(intent('@anthropic/claude-opus-5-5:high review it'), current)).toEqual({});
  expect(sentWith(intent('@anthropic/claude-opus-5-5:low review it'), current)).toEqual({
    agent: { provider: 'anthropic', modelId: opus.id, thinkingLevel: 'low' },
  });
  expect(sentWith(intent('@anthropic/claude-opus-5-5 review it'))).toEqual({
    agent: { provider: 'anthropic', modelId: opus.id, thinkingLevel: 'high' },
  });
  expect(sentWith(intent('Ask @anthropic/claude-opus-5-5:low'), current)).toEqual({
    mentions: {
      models: [{ provider: 'anthropic', modelId: opus.id, thinkingLevel: 'low', name: opus.name }],
      agents: [],
    },
  });
  expect(sentWith(intent('@tower check the deploy'), current)).toEqual({
    handOff: { instances: ['https://tower.example.test'], prompt: 'check the deploy' },
  });
});

test("a linked instance's chats take its link's look and the name of the model they're on", () => {
  const [tower] = sources.instances;
  const remote = { url: 'https://tower.example.test', name: 'Tower (old name)' };

  const gone = { url: 'https://gone.example.test', name: 'Gone' };

  const chats: RemoteChat[] = [
    {
      instance: remote,
      key: 'chat-1',
      summary: 'Fix the deploy',
      number: 1,
      state: {
        model: 'anthropic/claude-opus-5-5',
        status: 'running',
        archived: true,
        updatedAt: '2026-12-09T09:00:00.000Z',
      },
    },
    { instance: gone, key: 'chat-2', summary: 'Old', number: 2 },
  ];

  expect(mentionConversations(chats, sources.instances, sources.models)).toEqual([
    {
      instance: tower,
      key: 'chat-1',
      summary: 'Fix the deploy',
      number: 1,
      model: opus.name,
      status: 'running',
      archived: true,
    },
    { instance: gone, key: 'chat-2', summary: 'Old', number: 2 },
  ]);
});

test.each(offered)('the mentions offered for $name', ({ view, vm, offered }) => {
  const instances = mentionInstances(LinkViewSchema.parse(view), vm);

  expect(
    instances.map((instance) => ({
      name: instance.name,
      place: mentionDetail({ kind: 'instance', instance, insert: '' }),
    })),
  ).toEqual(offered);
});
