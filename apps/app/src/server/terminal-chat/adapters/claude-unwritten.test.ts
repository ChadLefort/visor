import { expect, test } from 'bun:test';

import { claudeAdapter } from './claude';

const jsonl = (...entries: object[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`;

const shown = (...entries: object[]) =>
  claudeAdapter
    .parse(jsonl(...entries), 60)
    .messages.map(({ role, text, thinking, toolCallId, toolPhase }) =>
      toolCallId ? `${toolPhase} ${toolCallId}` : `${role}: ${thinking ?? text}`,
    );

const call = (id: string) => ({ type: 'tool_use', id, name: 'Bash', input: { command: 'ls' } });
const result = (id: string) => ({ type: 'tool_result', tool_use_id: id, content: 'Done' });
const summary = (thinking: string) => ({ type: 'thinking', thinking });

const midTurn = (text: string) => ({
  type: 'text',
  text: `The user sent a new message while you were working:\n${text}\n\nThis is how Claude Code surfaces messages the user sends mid-turn.`,
});

const row = (uuid: string, type: 'user' | 'assistant', content: unknown) => ({
  uuid,
  type,
  ...(type === 'assistant' ? { thinkingDisplay: 'updates' } : {}),
  message: { role: type, content },
});

const blob = (hash: string, role: 'user' | 'assistant', content: unknown) => ({
  type: 'api-request-blob',
  hash,
  message: { role, content },
});

const request = (...tail: string[]) => ({
  type: 'api-request',
  tail,
  params: { thinking: { display: 'updates' } },
});

const queue = (operation: string, content: string, fields: object = {}) => ({
  type: 'queue-operation',
  operation,
  content,
  timestamp: '2026-12-22T08:52:21.161Z',
  ...fields,
});

const takes = (content: string, commandUuid: string) =>
  queue('remove', content, { reason: 'absorbed_mid_turn', commandUuid });

const started = [
  row('u1', 'user', 'Check the build'),
  row('a1', 'assistant', [summary('Checking it.'), call('c1')]),
  row('u2', 'user', [result('c1')]),
];

const compacted = [
  { uuid: 's1', type: 'system', subtype: 'compact_boundary' },
  { ...row('u3', 'user', 'What happened so far.'), isCompactSummary: true },
];

const unwritten = [
  blob('h1', 'user', [{ type: 'text', text: 'What happened so far.' }]),
  blob('h2', 'assistant', [summary('Checking it.'), call('c1')]),
  blob('h3', 'user', [result('c1')]),
  request('h1', 'h2', 'h3'),
  takes('Also deploy', 'm1'),
  blob('h4', 'assistant', [summary(''), summary('The build passes.'), call('c2')]),
  blob('h5', 'user', [result('c2'), midTurn('Also deploy')]),
  request('h4', 'h5'),
];

const start = ['user: Check the build', 'assistant: Checking it.', 'call c1', 'result c1'];
const turn = ['assistant: The build passes.', 'call c2', 'result c2', 'user: Also deploy'];

test('shows a turn from what it sends the API while Claude Code writes none of it', () => {
  expect(shown(...started, ...compacted, ...unwritten)).toEqual([
    ...start,
    'system: Conversation compacted',
    ...turn,
  ]);
});

test("shows the turn once when Claude Code writes it after all, under the message's same id", () => {
  const written = [
    row('a2', 'assistant', [summary('The build passes.'), call('c2')]),
    row('u4', 'user', [result('c2')]),
    {
      uuid: 'x1',
      type: 'attachment',
      attachment: {
        type: 'queued_command',
        prompt: 'Also deploy',
        source_uuid: 'm1',
        origin: { kind: 'human' },
      },
    },
  ];

  const entries = [...started, ...compacted, ...unwritten];

  const sentId = (...all: object[]) =>
    claudeAdapter.parse(jsonl(...all), 60).messages.find(({ text }) => text === 'Also deploy')?.id;

  expect(shown(...entries, ...written)).toEqual([
    ...start,
    'system: Conversation compacted',
    ...turn,
  ]);
  expect(sentId(...entries)).toBeDefined();
  expect(sentId(...entries, ...written)).toBe(sentId(...entries));
});

test('shows a message as soon as Claude Code takes it, but not its own events', () => {
  expect(
    shown(
      ...started,
      queue('enqueue', 'Also deploy'),
      takes('<event kind="repl-status">Still running.</event>', 'm0'),
      takes('Also deploy', 'm1'),
    ),
  ).toEqual([...start, 'user: Also deploy']);
});

test('keeps the pictures of a message taken in a turn not written yet', () => {
  const image = {
    type: 'image',
    source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' },
  };

  const taken = [...started, ...compacted, takes('[Image #1] Like this', 'm1')];
  const early = claudeAdapter.parse(jsonl(...taken), 60).messages.at(-1);

  const { messages } = claudeAdapter.parse(
    jsonl(
      ...taken,
      blob('h4', 'assistant', [call('c2')]),
      blob('h5', 'user', [result('c2'), midTurn('[Image #1] Like this'), image]),
      request('h4', 'h5'),
    ),
    60,
  );

  expect(messages.at(-1)).toMatchObject({ id: early?.id, text: '[Image #1] Like this' });
  expect(messages.at(-1)?.images).toHaveLength(1);
});

test('says when queued messages went back to the input box, until another is queued', () => {
  const handedBack = (...entries: object[]) =>
    claudeAdapter.parse(jsonl(...started, ...entries), 60).queueHandedBackAt;

  const back = queue('popAll', 'Also deploy');

  expect(handedBack(queue('enqueue', 'Also deploy'))).toBeUndefined();
  expect(handedBack(back, queue('enqueue', '<event kind="repl-eval"></event>'))).toBe(
    '2026-12-22T08:52:21.161Z',
  );
  expect(handedBack(back, queue('enqueue', 'Also deploy, please'))).toBeUndefined();
});
