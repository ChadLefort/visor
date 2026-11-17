import { expect, test } from 'bun:test';

import type { MentionSources } from '@visor/shared/mentions';
import type { ModelOption } from '@visor/shared/types';

import { agentBefore, mentionOptions, rankFiles } from './mention-options';
import { mentionQuery, replaceMentionQuery } from './mention-query';

const model = (provider: string, id: string, name: string, levels: string[]): ModelOption => ({
  provider,
  id,
  name,
  contextWindow: 200_000,
  thinkingLevels: levels as ModelOption['thinkingLevels'],
});

const sources: MentionSources = {
  instances: [
    { name: 'Tower', url: 'https://tower.example.test' },
    { name: 'iMac', url: 'https://mac.example.test' },
  ],
  models: [
    model('anthropic', 'claude-opus-5-5', 'Claude Opus 5.5', ['off', 'low', 'high']),
    model('anthropic', 'claude-sonnet-5', 'Claude Sonnet 5', ['off', 'high']),
    model('openrouter', 'deepseek/deepseek-v4.1-flash', 'DeepSeek-V4.1-Flash', []),
  ],
};

const inserts = (query: string) =>
  mentionOptions(query, sources).options.map(({ insert }) => insert);

test('a query finds instances and models by name or id, however it is punctuated', () => {
  expect(inserts('')).toEqual([
    '@tower ',
    '@imac ',
    '@subagent ',
    '@anthropic/claude-opus-5-5',
    '@anthropic/claude-sonnet-5',
    '@openrouter/deepseek/deepseek-v4.1-flash ',
  ]);
  expect(inserts('mac')).toEqual(['@imac ']);
  expect(inserts('opus-5.5')).toEqual(['@anthropic/claude-opus-5-5']);
  expect(inserts('deepseek')).toEqual(['@openrouter/deepseek/deepseek-v4.1-flash ']);
  expect(inserts('src/app')).toEqual([]);
});

test('a picked model offers its thinking levels, and a typed level narrows them', () => {
  const picked = mentionOptions('anthropic/claude-opus-5-5', sources);

  expect(picked.levelsOf?.name).toBe('Claude Opus 5.5');
  expect(picked.options.map(({ insert }) => insert)).toEqual([
    '@anthropic/claude-opus-5-5 ',
    '@anthropic/claude-opus-5-5:off ',
    '@anthropic/claude-opus-5-5:low ',
    '@anthropic/claude-opus-5-5:high ',
  ]);
  expect(inserts('anthropic/claude-opus-5-5:h')).toEqual(['@anthropic/claude-opus-5-5:high ']);
  expect(inserts('claude:hi')).toEqual([
    '@anthropic/claude-opus-5-5:high ',
    '@anthropic/claude-sonnet-5:high ',
  ]);
});

test('subagents come up by name or role, those still working first', () => {
  const agent = (id: string, agentName: string, status: 'running' | 'reported') => ({
    id,
    stage: 'implement' as const,
    role: 'reviewer' as const,
    assignment: 'Review it.',
    agentName,
    status,
  });

  const withAgents = {
    ...sources,
    agents: [agent('3', 'Explorer', 'reported'), agent('7', 'Checker', 'running')],
  };

  const agentInserts = (query: string) =>
    mentionOptions(query, withAgents).options.flatMap((option) =>
      option.kind === 'agent' ? [option.insert] : [],
    );

  expect(agentInserts('')).toEqual(['@agent:7 ', '@agent:3 ']);
  expect(agentInserts('explo')).toEqual(['@agent:3 ']);
  expect(agentInserts('review')).toEqual(['@agent:7 ', '@agent:3 ']);
});

test('files answer the query by name first, then path, then letters in order, and others go', () => {
  const files = [
    'AGENTS.md',
    'README.md',
    'styles/site.css',
    'src/cards/list.ts',
    'src/pricing-cart.ts',
    'src/cart.ts',
    'pricing.html',
  ].map((path) => ({ path }));

  const paths = (query: string) => rankFiles(query, files).map(({ path }) => path);

  expect(paths('ca')).toEqual(['src/cart.ts', 'src/cards/list.ts', 'src/pricing-cart.ts']);
  expect(paths('cart.ts')).toEqual(['src/cart.ts', 'src/pricing-cart.ts', 'src/cards/list.ts']);
  expect(paths('prct')).toEqual(['src/pricing-cart.ts', 'pricing.html']);
  expect(paths('zz')).toEqual([]);
  expect(paths('')).toHaveLength(files.length);
});

test('offers agent definitions by name or description beside a general new subagent', () => {
  const definitions = [
    { name: 'Coder', description: 'Implement changes', source: 'global' as const },
    { name: 'Reviewer', description: 'Review changes', source: 'project' as const },
  ];

  const options = mentionOptions('implement', { ...sources, definitions }).options;

  expect(options).toEqual([{ kind: 'definition', definition: definitions[0], insert: '@coder ' }]);
  expect(inserts('subagent')).toEqual(['@subagent ']);
});

test('right after a subagent come its own model, then the models it can run on, then their levels', () => {
  const reviewer = {
    name: 'Reviewer',
    description: 'Review changes',
    source: 'global' as const,
    model: 'anthropic/claude-sonnet-5:high',
  };

  const coder = { name: 'Coder', description: 'Implement changes', source: 'global' as const };
  const catalog = { ...sources, definitions: [reviewer, coder] };
  // Picking Reviewer puts in just its chip; the menu then stays on its models, right after it.
  const text = `${mentionOptions('rev', catalog).options[0]?.insert}`;

  expect(text).toBe('@reviewer ');

  const agent = agentBefore(text, text.length, catalog);
  const offered = mentionOptions('', catalog, agent);

  expect(offered.modelsFor).toBe('Reviewer');
  expect(offered.options[0]).toEqual({
    kind: 'own-model',
    model: 'Claude Sonnet 5 · high',
    insert: '',
  });
  expect(offered.options.slice(1).map(({ insert }) => insert)).toEqual([
    '@anthropic/claude-opus-5-5',
    '@anthropic/claude-sonnet-5',
    '@openrouter/deepseek/deepseek-v4.1-flash ',
  ]);

  // Its own model, which Esc picks too, leaves just the subagent, and an `@` typed by hand goes.
  const step = { from: text.length, to: text.length, query: '' };
  const typed = mentionQuery(`${text}@`, text.length + 1);

  expect(replaceMentionQuery(text, step, '').content).toBe('@reviewer ');
  expect(typed && agentBefore(`${text}@`, typed.from, catalog)).toEqual(agent);
  expect(typed && replaceMentionQuery(`${text}@`, typed, '').content).toBe('@reviewer ');

  // A model goes in right after the chip.
  expect(replaceMentionQuery(text, step, '@anthropic/claude-opus-5-5').content).toBe(
    '@reviewer @anthropic/claude-opus-5-5',
  );

  // A model goes on to its levels, as anywhere else, and ends as a second chip.
  const levels = mentionOptions('anthropic/claude-opus-5-5', catalog, agent);

  expect(levels.levelsOf?.name).toBe('Claude Opus 5.5');
  expect(levels.options.at(-1)?.insert).toBe('@anthropic/claude-opus-5-5:high ');

  // Typing past the `@` finds anything, as the menu does, its models still going on to levels.
  expect(mentionOptions('opus', catalog, agent).options).toMatchObject([
    { kind: 'model', insert: '@anthropic/claude-opus-5-5', levelsNext: true },
  ]);
  expect(mentionOptions('tower', catalog, agent).options.map(({ insert }) => insert)).toEqual([
    '@tower ',
  ]);

  const own = (text: string) =>
    mentionOptions('', catalog, agentBefore(text, text.length - 1, catalog)).options[0];

  expect(own('@coder @')).toMatchObject({ model: "This conversation's model" });
  expect(own('@subagent @')).toMatchObject({ model: "This conversation's model" });
  expect(mentionOptions('', catalog, agentBefore('@subagent @', 10, catalog)).modelsFor).toBe(
    'New subagent',
  );
  expect(agentBefore('@reviewer then @', 15, catalog)).toBeUndefined();
  expect(agentBefore('@tower @', 7, catalog)).toBeUndefined();
});

test('under each instance come the chats this one started there, and `@tower:` lists only those', () => {
  const tower = { name: 'Tower', url: 'https://tower.example.test' };
  const mac = { name: 'iMac', url: 'https://mac.example.test' };

  const chat = (number: number, summary: string, instance = tower) => ({
    instance,
    key: `chat-${summary}`,
    summary,
    number,
  });

  // Most recent first, as the server lists them.
  const withChats: MentionSources = {
    ...sources,
    conversations: [chat(2, 'Fix the login bug'), chat(1, 'Run the audit'), chat(1, 'Views', mac)],
  };

  const rows = (query: string) =>
    mentionOptions(query, withChats).options.map(({ insert }) => insert);

  expect(rows('tower')).toEqual(['@tower ', '@tower:2 ', '@tower:1 ']);
  // A title finds its chat under its instance, though the instance doesn't match.
  expect(rows('login')).toEqual(['@tower ', '@tower:2 ']);
  expect(rows('tower:')).toEqual(['@tower:2 ', '@tower:1 ']);
  expect(rows('imac:1')).toEqual(['@imac:1 ']);
  // An instance without chats still reads a colon as a model's thinking level.
  expect(rows('claude:hi')).toEqual([
    '@anthropic/claude-opus-5-5:high ',
    '@anthropic/claude-sonnet-5:high ',
  ]);
});

test('workflows show beside models, and @workflow: narrows to them', () => {
  const withWorkflows: MentionSources = {
    ...sources,
    workflows: [
      { id: 'default', name: 'Default' },
      { id: 'research-only', name: 'Research only' },
    ],
  };

  const inserts = (query: string) =>
    mentionOptions(query, withWorkflows).options.map(({ insert }) => insert);

  expect(inserts('research')).toEqual(['@workflow:research-only ']);
  expect(inserts('workflow:')).toEqual(['@workflow:default ', '@workflow:research-only ']);
  expect(inserts('workflow:res')).toEqual(['@workflow:research-only ']);
  expect(inserts('opus')).toEqual(['@anthropic/claude-opus-5-5']);
});

test('councils show by name or description, and @council: narrows to them', () => {
  const withCouncils: MentionSources = {
    ...sources,
    councils: [
      { name: 'co-review', description: 'Best-of-N code review' },
      { name: 'co-plan', problem: 'Run up to 8 workers.' },
    ],
  };

  const inserts = (query: string) =>
    mentionOptions(query, withCouncils).options.map(({ insert }) => insert);

  expect(inserts('review')).toEqual(['@council:co-review ']);
  expect(inserts('council:')).toEqual(['@council:co-review ', '@council:co-plan ']);
  expect(inserts('council:pl')).toEqual(['@council:co-plan ']);
});
