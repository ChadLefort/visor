import { expect, it } from 'bun:test';

import { MessageSchema } from '../chats/transcript';
import type { LiveTool, Message } from '../chats/transcript';
import { conversationMessages } from './conversation-messages';
import {
  batchKinds,
  batchState,
  batchSummary,
  standsAlone,
  timelineItems,
  workingSummary,
} from './tool-batches';
import fixtures from './tool-batches.fixtures.json';
import { toolPresentation } from './tool-presentation';

const pi = (id: string): Message => ({ id, role: 'assistant', text: 'Reply' });

const call = (id: string, toolName = 'bash', extra: Partial<Message> = {}): Message => ({
  id,
  role: 'tool',
  text: 'output',
  toolCallId: id,
  toolName,
  toolPhase: 'result',
  ...extra,
});

const live = (id: string): LiveTool => ({ id, name: 'bash', arguments: '{}', output: '' });

const ids = (item: ReturnType<typeof timelineItems>[number]): string | string[] => {
  if (item.type === 'run') return item.items.flatMap(ids);

  return item.type === 'batch' ? item.calls.map(({ message }) => message.id) : item.message.id;
};

const shape = (messages: Message[], tools: LiveTool[] = []) =>
  timelineItems(messages, tools).map(ids);

it('gathers each unbroken run of calls, split by anything that is not a call', () => {
  expect(shape([pi('a'), call('b'), call('c'), pi('d'), call('e')])).toEqual([
    'a',
    ['b', 'c'],
    'd',
    ['e'],
  ]);
});

it('leaves out what is meant to be seen: questions, reports, images and finished attachments', () => {
  const image = { images: [{ mimeType: 'image/png', data: 'x' }] } as Partial<Message>;

  const claudeArtifact = {
    artifacts: [
      {
        id: 'Pegyn9nkfvQ1RM5TEmgawf',
        title: 'Design canvas',
        url: 'https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf',
      },
    ],
  } as Partial<Message>;

  expect(
    shape([
      call('a'),
      call('question', 'ask'),
      call('b'),
      call('report', 'stage', { toolArguments: '{"action":"finish"}' }),
      call('c'),
      call('shot', 'screen', image),
      call('d'),
      call('note', 'voice_note'),
      call('e'),
      call('artifact', 'create_artifact'),
      call('f'),
      call('claude-art', 'bash', claudeArtifact),
    ]),
  ).toEqual([
    ['a'],
    'question',
    ['b'],
    'report',
    ['c'],
    'shot',
    ['d'],
    'note',
    ['e'],
    'artifact',
    ['f'],
    'claude-art',
  ]);

  expect(shape([call('a'), call('b', 'create_artifact', { error: true })])).toEqual([['a', 'b']]);
});

it("shows a started chat on its own, reading the action from the result's call, but batches a subagent", () => {
  const handOff = (id: string, action: string): Message[] => [
    call(`${id}-call`, 'hand_off', {
      toolCallId: id,
      toolPhase: 'call',
      toolArguments: JSON.stringify({ action, prompt: 'Look.' }),
    }),
    call(`${id}-result`, 'hand_off', { toolCallId: id }),
  ];

  expect(shape([call('a'), ...handOff('chat', 'chat'), ...handOff('agent', 'subagent')])).toEqual([
    ['a', 'chat-call'],
    'chat-result',
    ['agent-call', 'agent-result'],
  ]);
});

it('shows a stage finish and its result on their own, reading the action from the call, but batches a return', () => {
  const stage = (id: string, action: string): Message[] => [
    call(`${id}-call`, 'stage', {
      toolCallId: id,
      toolPhase: 'call',
      toolArguments: JSON.stringify({ action, stage: 'implement' }),
    }),
    call(`${id}-result`, 'stage', { toolCallId: id }),
  ];

  expect(shape([call('a'), ...stage('finish', 'finish'), ...stage('back', 'return')])).toEqual([
    ['a'],
    'finish-call',
    'finish-result',
    ['back-call', 'back-result'],
  ]);
});

it('leaves suggested replies out, since they show above the composer, but not a refused call', () => {
  const offer = { toolArguments: '{"waiting":false}' };

  expect(shape([pi('a'), call('b'), call('offer', 'ask', offer)])).toEqual(['a', ['b']]);
  expect(shape([call('b'), call('offer', 'ask', { ...offer, error: true })])).toEqual([
    ['b', 'offer'],
  ]);
});

it('adds a live tool to the running batch and keeps the key once its call arrives', () => {
  const before = timelineItems([call('a')], [live('b')]);
  const after = timelineItems([call('a'), call('b', 'bash', { toolPhase: 'call' })], [live('b')]);

  expect(before.at(-1)).toMatchObject({ type: 'batch', key: 'a' });
  expect(shape([call('a')], [live('b')])).toEqual([['a', 'b']]);
  expect(after.at(-1)).toMatchObject({ type: 'batch', key: 'a' });

  const started = timelineItems([], [live('b')]);
  const arrived = timelineItems([call('b', 'bash', { toolPhase: 'call' })], [live('b')]);

  expect(started[0]).toMatchObject({ key: 'b' });
  expect(arrived[0]).toMatchObject({ key: 'b' });
});

it('keeps only the batch Visor is working in open, until its reply starts or the turn ends', () => {
  const calls = [{ message: call('a') }];
  const turn = { last: true, running: true, streaming: false };

  expect(batchState(calls, turn).working).toBe(true);
  expect(batchState(calls, { ...turn, streaming: true }).working).toBe(false);
  expect(batchState(calls, { ...turn, running: false }).working).toBe(false);
  expect(batchState(calls, { ...turn, last: false }).working).toBe(false);
  expect(
    batchState([{ message: call('a'), liveTool: live('a') }], { ...turn, streaming: true }).working,
  ).toBe(true);
});

it('keeps a batch open only when the turn stopped on its failure', () => {
  const failed = [{ message: call('a') }, { message: call('b', 'bash', { error: true }) }];
  const recovered = [{ message: call('a', 'bash', { error: true }) }, { message: call('b') }];
  const ended = { last: true, running: false, streaming: false };

  expect(batchState(failed, ended).stoppedOnFailure).toBe(true);
  expect(batchState(recovered, ended).stoppedOnFailure).toBe(false);
  expect(batchState(failed, { ...ended, last: false }).stoppedOnFailure).toBe(false);
  expect(batchState(failed, { ...ended, running: true }).stoppedOnFailure).toBe(false);
});

it('sums a batch up in the order things happened', () => {
  const summary = (...messages: Message[]) =>
    batchSummary(messages.map((message) => ({ message })));

  expect(summary(call('a'), call('b'))).toBe('Ran 2 commands');
  expect(summary(call('a', 'web_search'), call('b', 'read'), call('c', 'read'))).toBe(
    'Searched the web · read 2 files',
  );
  expect(
    summary(call('a', 'mcp__grafana__query_loki_logs'), call('b', 'edit'), call('c', 'mystery')),
  ).toBe('Used grafana · edited a file · used a tool');
});

it('counts what a working batch has finished', () => {
  expect(
    workingSummary([
      { message: call('a') },
      { message: call('b') },
      { message: call('c', 'bash', { toolPhase: 'call' }), liveTool: live('c') },
    ]),
  ).toBe('Working · 2 done');
  expect(workingSummary([{ message: call('a', 'bash', { toolPhase: 'call' }) }])).toBe('Working');
});

it('lists the kinds of work in a batch once each, in the order they happened', () => {
  expect(
    batchKinds(
      [
        call('a', 'read'),
        call('b', 'bash'),
        call('c', 'read'),
        call('d', 'edit'),
        call('e', 'mcp__grafana__query'),
        call('f', 'screen'),
        call('g', 'mystery'),
      ].map((message) => ({ message })),
    ),
  ).toEqual(['file', 'command', 'edit', 'mcp', 'web', 'other']);
});

it('sums up the batches the phone shares the same here', () => {
  for (const { tools, summary } of fixtures.summaries) {
    expect(
      batchSummary(tools.map((name) => ({ message: call(name, name, { toolPhase: 'call' }) }))),
    ).toBe(summary);
  }
});

it('stands calls alone as the phone does', () => {
  for (const { name, toolName, toolArguments, standsAlone: alone } of fixtures.standsAlone) {
    expect([name, standsAlone(call(name, toolName, { toolPhase: 'call', toolArguments }))]).toEqual(
      [name, alone],
    );
  }
});

it('shows a finished result on its own by its call, as the phone does', () => {
  for (const { name, toolName, callArguments, error, standsAlone: alone } of fixtures.results) {
    const messages = [
      call(`${name}-call`, toolName, {
        toolCallId: name,
        toolPhase: 'call',
        toolArguments: callArguments,
      }),
      call(`${name}-result`, toolName, { toolCallId: name, error }),
    ];

    expect([name, shape(messages).includes(`${name}-result`)]).toEqual([name, alone]);
  }
});

it('labels a call by its action as the phone does', () => {
  for (const { name, toolName, toolArguments, label } of fixtures.labels) {
    expect([name, toolPresentation(toolName, toolArguments, '').label]).toEqual([name, label]);
  }
});

it("folds a run's prompt and work behind its report, as the phone does", () => {
  for (const { name, messages, folded, shown } of fixtures.runs) {
    const items = timelineItems(
      conversationMessages(messages.map((message) => MessageSchema.parse(message))),
      [],
    );

    expect([
      name,
      items.filter(({ type }) => type === 'run').flatMap(ids),
      items.filter(({ type }) => type !== 'run').flatMap(ids),
    ]).toEqual([name, folded, shown]);
  }
});

it('keeps a run going until the owner writes again', () => {
  const asked: Message = { id: 'asked', role: 'user', text: 'Go.', reportOnly: true };

  expect(timelineItems([asked], [live('b')])).toMatchObject([
    { type: 'run', ended: false, calls: [{ liveTool: { id: 'b' } }] },
  ]);
  expect(timelineItems([asked, { id: 'next', role: 'user', text: 'Hi' }], [])).toMatchObject([
    { type: 'run', ended: true },
    { type: 'message' },
  ]);
});
