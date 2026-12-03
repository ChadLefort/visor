import { expect, it } from 'bun:test';

import type { AgentStatus } from '@visor/shared/chats/conversation';
import { findModel } from '@visor/shared/models/model-search';
import type { Ticket } from '@visor/shared/types';

import { choose, preferences } from '~/web/preferences/store';

import { composerCommands, newChatCommands } from './commands';

const skills = [
  {
    name: 'pr-description',
    description: 'Write PR descriptions.',
    path: '/s',
    manualOnly: false,
    bundled: true,
    tokens: 30,
  },
];

const model = { thinkingLevels: ['off', 'low', 'high'] as const };

it('offers a new chat its skills, thinking and Vim, and where a project chat edits', () => {
  const ran: string[] = [];

  const actions = {
    setThinking: (level: string) => ran.push(`thinking ${level}`),
    thinkingShown: { on: false, set: (on: boolean) => ran.push(`shown ${on}`) },
    toggleVim: () => ran.push('vim'),
    runSkill: (name: string, request: string) => ran.push(`skill ${name} ${request}`),
  };

  const general = newChatCommands(
    { thinkingLevels: [...model.thinkingLevels] },
    'low',
    actions,
    skills,
  );

  expect(general.map((command) => command.name)).toEqual([
    'thinking',
    'vim',
    'skill:pr-description',
  ]);

  const project = newChatCommands(undefined, undefined, {
    ...actions,
    setMode: (mode) => ran.push(`mode ${mode}`),
  });

  expect(project.map((command) => command.name)).toEqual(['worktree', 'folder', 'thinking', 'vim']);

  // Narrow screens leave Vim out, so toggling there can't change the saved desktop choice.
  const { toggleVim: _toggleVim, ...narrow } = actions;

  expect(newChatCommands(undefined, undefined, narrow).map((command) => command.name)).toEqual([
    'thinking',
  ]);

  general.find((command) => command.name === 'thinking')?.run('high');
  general.find((command) => command.name === 'skill:pr-description')?.run('for #42');
  project.find((command) => command.name === 'worktree')?.run('');

  expect(ran).toEqual(['thinking high', 'skill pr-description for #42', 'mode worktree']);
});

it('/thinking flips whether chats show thinking, sets it, or sets a level the model offers', () => {
  const ran: string[] = [];
  const ignore = () => {};

  const thinking = composerCommands(
    { kind: 'chat', status: 'waiting' } as Ticket,
    { model: { thinkingLevels: [...model.thinkingLevels] }, thinkingLevel: 'low' } as AgentStatus,
    {
      approve: ignore,
      setMode: ignore,
      stop: ignore,
      compact: ignore,
      addTodo: ignore,
      btw: ignore,
      send: ignore,
      setThinking: (level) => ran.push(`level ${level}`),
      thinkingShown: { on: true, set: (on) => ran.push(`shown ${on}`) },
      runSkill: ignore,
      models: [],
      setModel: ignore,
      copyReply: ignore,
      resume: ignore,
    },
  ).find((command) => command.name === 'thinking');

  expect(thinking?.argument).toBe('[on|off|level]');
  expect(thinking?.description).toEndWith('(now low)');

  for (const argument of ['', 'on', 'OFF', 'high', 'galaxy']) thinking?.run(argument);

  expect(ran).toEqual(['shown false', 'shown true', 'shown false', 'level high']);
});

it('compacts a conversation with an optional focus', () => {
  const compacted: string[] = [];
  const ignore = () => {};

  const commands = composerCommands(
    { kind: 'chat', status: 'waiting' } as Ticket,
    { model: { thinkingLevels: [...model.thinkingLevels] }, thinkingLevel: 'low' } as AgentStatus,
    {
      approve: ignore,
      setMode: ignore,
      stop: ignore,
      compact: (instructions) => compacted.push(instructions),
      addTodo: ignore,
      btw: ignore,
      send: ignore,
      setThinking: ignore,
      thinkingShown: { on: false, set: ignore },
      toggleVim: ignore,
      runSkill: ignore,
      models: [],
      setModel: ignore,
      copyReply: ignore,
      resume: ignore,
    },
  );

  const compact = commands.find((command) => command.name === 'compact');

  expect(compact?.argument).toBe('[focus]');
  compact?.run('the open review threads');
  compact?.run('');
  expect(compacted).toEqual(['the open review threads', '']);
});

it('asks a side question with /btw, and only with a question', () => {
  const asked: string[] = [];
  const ignore = () => {};

  const commands = composerCommands(
    { kind: 'chat', status: 'running' } as Ticket,
    { model: { thinkingLevels: [...model.thinkingLevels] }, thinkingLevel: 'low' } as AgentStatus,
    {
      approve: ignore,
      setMode: ignore,
      stop: ignore,
      compact: ignore,
      addTodo: ignore,
      btw: (question) => asked.push(question),
      send: ignore,
      setThinking: ignore,
      thinkingShown: { on: false, set: ignore },
      runSkill: ignore,
      models: [],
      setModel: ignore,
      copyReply: ignore,
      resume: ignore,
    },
  );

  const btw = commands.find((command) => command.name === 'btw');

  expect(btw?.argument).toBe('<question>');
  btw?.run('why is the build slow?');
  btw?.run('');
  expect(asked).toEqual(['why is the build slow?']);
});

it('offers /voice only once this machine can speak, and says what it will do', () => {
  const ignore = () => {};
  const toggled: string[] = [];

  const commandsWith = (voice?: { on: boolean; toggle: () => void }) =>
    composerCommands(
      { kind: 'chat', status: 'waiting' } as Ticket,
      { model: { thinkingLevels: [...model.thinkingLevels] }, thinkingLevel: 'low' } as AgentStatus,
      {
        approve: ignore,
        setMode: ignore,
        stop: ignore,
        compact: ignore,
        addTodo: ignore,
        btw: ignore,
        send: ignore,
        setThinking: ignore,
        thinkingShown: { on: false, set: ignore },
        toggleVim: ignore,
        runSkill: ignore,
        models: [],
        setModel: ignore,
        copyReply: ignore,
        resume: ignore,
        voice,
      },
    ).find((command) => command.name === 'voice');

  expect(commandsWith()).toBeUndefined();
  expect(commandsWith({ on: true, toggle: ignore })?.description).toStartWith('Hide Listen');

  const off = commandsWith({ on: false, toggle: () => toggled.push('voice') });

  expect(off?.description).toStartWith('Show Listen');
  off?.run('');
  expect(toggled).toEqual(['voice']);
});

it('/progress brings back a section its X closed, or every one, or hides them all', () => {
  const ignore = () => {};

  const progress = composerCommands(
    { kind: 'chat', status: 'waiting' } as Ticket,
    { model: { thinkingLevels: [...model.thinkingLevels] }, thinkingLevel: 'low' } as AgentStatus,
    {
      approve: ignore,
      setMode: ignore,
      stop: ignore,
      compact: ignore,
      addTodo: ignore,
      btw: ignore,
      send: ignore,
      setThinking: ignore,
      thinkingShown: { on: false, set: ignore },
      toggleVim: ignore,
      runSkill: ignore,
      models: [],
      setModel: ignore,
      copyReply: ignore,
      resume: ignore,
    },
  ).find((command) => command.name === 'progress');

  const closed = () => preferences.getState().closed;

  preferences.setState({ closed: {} });
  choose('closed', 'review', true);
  progress?.run('review');
  expect(closed()).toEqual({ review: false });
  progress?.run('Agents');
  expect(closed().agents).toBe(true);
  // One's closed, so none named brings them all back.
  progress?.run('');
  expect(closed()).toEqual({ todos: false, agents: false, review: false });
  progress?.run('');
  expect(closed()).toEqual({ todos: true, agents: true, review: true });
  preferences.setState({ closed: {} });
});

const MODELS = [
  {
    provider: 'anthropic',
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    contextWindow: 1,
    thinkingLevels: [],
  },
  {
    provider: 'openai',
    id: 'gpt-6-astra',
    name: 'GPT-6 Astra',
    contextWindow: 1,
    thinkingLevels: [],
  },
];

it('/model finds a model by its id or name, or part of either', () => {
  expect(findModel(MODELS, 'GPT-6-astra')?.id).toBe('gpt-6-astra');
  expect(findModel(MODELS, 'claude opus 5.5')?.id).toBe('claude-opus-5-5');
  expect(findModel(MODELS, 'opus')?.id).toBe('claude-opus-5-5');
  expect(findModel(MODELS, 'gemini')).toBeUndefined();
  expect(findModel(MODELS, ' ')).toBeUndefined();
});

it('offers model, fast and the open commands only where they have something to act on', () => {
  const ran: string[] = [];
  const ignore = () => {};

  const commandsFor = (ticket: Partial<Ticket>, extra: object = {}) =>
    composerCommands(
      { kind: 'chat', status: 'waiting', ...ticket } as Ticket,
      {
        model: { name: 'Claude Opus 5.5', thinkingLevels: [...model.thinkingLevels] },
        thinkingLevel: 'low',
        fast: false,
      } as unknown as AgentStatus,
      {
        approve: ignore,
        setMode: ignore,
        stop: ignore,
        compact: ignore,
        addTodo: ignore,
        btw: ignore,
        send: ignore,
        setThinking: ignore,
        thinkingShown: { on: false, set: ignore },
        toggleVim: ignore,
        runSkill: ignore,
        models: MODELS,
        setModel: (picked) => ran.push(`model ${picked.id}`),
        copyReply: () => ran.push('copy'),
        resume: () => ran.push('resume'),
        ...extra,
      },
    );

  const names = (commands: ReturnType<typeof commandsFor>) => commands.map(({ name }) => name);
  const plain = commandsFor({});

  expect(names(plain)).toEqual(
    expect.arrayContaining(['model', 'copy', 'context', 'resume', 'keys']),
  );
  expect(names(plain)).not.toEqual(expect.arrayContaining(['fast']));
  expect(
    names(plain).filter((name) => ['fast', 'code', 'diff', 'fork', 'pr', 'jira'].includes(name)),
  ).toEqual([]);

  const ticket = commandsFor(
    { kind: 'coding' },
    {
      toggleFast: () => ran.push('fast'),
      openCode: () => ran.push('code'),
      openPullRequest: () => ran.push('pr'),
      openJira: () => ran.push('jira'),
    },
  );

  expect(names(ticket)).toEqual(
    expect.arrayContaining(['fast', 'code', 'diff', 'fork', 'pr', 'jira']),
  );
  expect(ticket.find(({ name }) => name === 'fast')?.description).toBe('Turn fast mode on');

  for (const [name, argument] of [
    ['model', 'astra'],
    ['fast', ''],
    ['copy', ''],
    ['code', ''],
    ['pr', ''],
    ['jira', ''],
    ['resume', ''],
  ] as const) {
    ticket.find((command) => command.name === name)?.run(argument);
  }

  expect(ran).toEqual(['model gpt-6-astra', 'fast', 'copy', 'code', 'pr', 'jira', 'resume']);
});
