import { expect, it } from 'bun:test';

import { openQuestion } from '../agents/ask-question';
import { savedArtifactSentence } from '../chats/artifacts';
import type { Message } from '../chats/transcript';
import { suggestedReplies } from '../composer/suggested-replies';
import { quickly } from '../time/quickly.fixture';
import { conversationMessages, withEmptyTurnNotice, withLiveShells } from './conversation-messages';
import fixtures from './conversation-messages.fixtures.json';
import shownImages from './shown-images.fixtures.json';

it('shows a running shell command with the output streamed beside it', () => {
  const started = {
    command: 'make',
    shared: false,
    requestId: 'r',
    output: '',
    truncated: false,
    status: 'running' as const,
    exitCode: null,
    startedAt: 0,
    durationMs: 0,
  };

  const live = { ...started, output: 'building', durationMs: 40 };
  const messages: Message[] = [{ id: 's', role: 'user', text: 'make', shell: started }];

  expect(withLiveShells(messages, { s: live })[0]?.shell).toEqual(live);
  expect(withLiveShells(messages)).toEqual(messages);
});

it("carries an edit result's patch onto its call", () => {
  const toolEdit = { patch: '--- a\n+++ a\n', line: 2 };

  const output = conversationMessages([
    { id: 'c', role: 'tool', text: '', toolCallId: 'x', toolName: 'edit', toolPhase: 'call' },
    {
      id: 'r',
      role: 'tool',
      text: 'Ok.',
      toolCallId: 'x',
      toolName: 'edit',
      toolPhase: 'result',
      toolEdit,
    },
  ]);

  expect(output).toHaveLength(1);
  expect(output[0]?.toolEdit).toEqual(toolEdit);
});

it('keeps mixed prose and actual tool call identity in order without duplicate results', () => {
  const messages: Message[] = [
    { id: 'before', role: 'assistant', text: 'Before' },
    {
      id: 'call',
      role: 'tool',
      text: '',
      toolCallId: 'sdk-id',
      toolName: 'read',
      toolPhase: 'call',
      toolArguments: '{"path":"a.ts"}',
    },
    { id: 'after', role: 'assistant', text: 'After' },
    {
      id: 'result',
      role: 'tool',
      text: 'file output',
      toolCallId: 'sdk-id',
      toolName: 'read',
      toolPhase: 'result',
    },
    {
      id: 'unmatched',
      role: 'tool',
      text: 'Earlier call outside history window',
      toolCallId: 'other',
      toolPhase: 'result',
    },
    { id: 'pending', role: 'tool', text: '', toolCallId: 'pending', toolPhase: 'call' },
  ];

  const output = conversationMessages(messages);

  expect(output.map((message) => message.id)).toEqual([
    'before',
    'call',
    'after',
    'unmatched',
    'pending',
  ]);
  expect(output[1]).toMatchObject({
    text: 'file output',
    toolArguments: '{"path":"a.ts"}',
    toolPhase: 'result',
  });
  expect(messages[1]?.text).toBe('');
});

// oxlint-disable-next-line visor/comments -- the iPhone app reads this file
// The iPhone app reads the same transcripts, as the stream sends them, in its own port.
it.each(fixtures.map((fixture) => [fixture.name, fixture] as const))(
  'reads the open question and suggested replies when %s',
  (_name, fixture) => {
    const activity = conversationMessages(fixture.messages as Message[]);

    expect(openQuestion(activity) ?? null).toEqual(fixture.question);
    expect(openQuestion(fixture.messages as Message[]) ?? null).toEqual(fixture.question);
    expect(suggestedReplies(activity) ?? null).toEqual(fixture.replies);
    expect(suggestedReplies(fixture.messages as Message[]) ?? null).toEqual(fixture.replies);
  },
);

const beside = (text: string) =>
  conversationMessages([
    {
      id: 'image',
      role: 'tool',
      text: 'Saved the image to /tmp/cat.png.',
      toolCallId: 'g',
      toolName: 'generate_image',
      toolPhase: 'result',
      images: [{ mimeType: 'image/png', data: '' }],
    },
    { id: 'reply', role: 'assistant', text },
  ]).at(-1)?.text;

it.each(shownImages)('beside a generated image, $name', ({ text, shown }) => {
  expect(beside(text)).toBe(shown);
});

it.each(['![', '![](!'])('leaves a reply full of %s as it is', (open) => {
  const text = `Here. ${open.repeat(120_000 / open.length)}`;

  expect(quickly(() => beside(text))).toBe(text);
});

it("says so under the owner's message when a finished or stopped turn wrote nothing back", () => {
  const asked: Message = { id: 'ask', role: 'user', text: 'Which way?' };
  const shell: Message = { id: 'bash', role: 'tool', text: 'ok', toolName: 'bash' };
  const answer: Message = { id: 'answer', role: 'assistant', text: 'Keep it small.' };

  const offer: Message = {
    id: 'offer',
    role: 'tool',
    text: 'Shown under your answer.',
    toolName: 'ask',
    toolArguments: '{"waiting":false}',
  };

  const notices = (activity: Message[], settled = true) =>
    withEmptyTurnNotice(activity, settled)
      .filter((message) => message.role === 'system')
      .map((message) => message.text);

  const unanswered = ['The model ended without writing a reply. Ask again.'];

  expect(notices([asked])).toEqual(unanswered);
  expect(notices([answer, asked, shell, offer])).toEqual(unanswered);
  expect(notices([asked, { ...shell, toolName: 'ask', error: true }])).toEqual(unanswered);
  expect(
    notices([asked, { id: 'thought', role: 'assistant', text: '', thinking: 'Maybe.' }]),
  ).toEqual(unanswered);

  expect(notices([asked, shell, answer, offer])).toEqual([]);
  expect(notices([asked, { ...shell, toolName: 'ask' }])).toEqual([]);

  const run = (action: string) => ({
    ...shell,
    toolName: 'run',
    toolArguments: JSON.stringify({ action }),
  });

  const looked = {
    ...shell,
    toolName: 'read',
    images: [{ mimeType: 'image/png' as const, data: 'eA==' }],
  };

  expect(notices([asked, looked])).toEqual([]);
  expect(notices([{ ...asked, reportOnly: true }, looked])).toEqual(unanswered);

  expect(notices([asked, run('start')])).toEqual([]);
  expect(notices([asked, { ...run('start'), error: true }])).toEqual(unanswered);
  expect(notices([asked, run('message')])).toEqual(unanswered);
  expect(notices([asked, shell], false)).toEqual([]);
  expect(notices([{ ...asked, source: 'workflow' }, shell])).toEqual([]);
});

it("moves an artifact made before Visor's reply under that reply, but not past the turn", () => {
  const artifact = (id: string): Message => ({
    id,
    role: 'tool',
    text: 'Saved artifact',
    toolCallId: id,
    toolName: 'create_artifact',
    toolPhase: 'result',
  });

  const order = (messages: Message[]) => conversationMessages(messages).map((item) => item.id);

  expect(
    order([
      { id: 'ask', role: 'user', text: 'Make a dashboard' },
      artifact('made'),
      { id: 'reply', role: 'assistant', text: 'Created the dashboard.' },
    ]),
  ).toEqual(['ask', 'reply', 'made']);
  expect(
    order([
      { id: 'intro', role: 'assistant', text: 'Here it is.' },
      artifact('made'),
      { id: 'done', role: 'assistant', text: 'All done.' },
    ]),
  ).toEqual(['intro', 'made', 'done']);
  expect(order([artifact('made'), { id: 'next', role: 'user', text: 'Thanks' }])).toEqual([
    'made',
    'next',
  ]);
});

it("leaves an inline page where it was made, before Visor's reply", () => {
  const order = conversationMessages([
    { id: 'ask', role: 'user', text: 'Chart the usage' },
    {
      id: 'chart',
      role: 'tool',
      text: savedArtifactSentence({ title: 'Usage', id: 'usage', versions: [1] }, true),
      toolCallId: 'chart',
      toolName: 'create_artifact',
      toolPhase: 'result',
    },
    { id: 'reply', role: 'assistant', text: 'It doubled in March.' },
  ]).map((item) => item.id);

  expect(order).toEqual(['ask', 'chart', 'reply']);
});

it("moves a voice note made before Visor's reply under that reply too", () => {
  const order = conversationMessages([
    { id: 'ask', role: 'user', text: 'Morning' },
    {
      id: 'note',
      role: 'tool',
      text: '[]',
      toolCallId: 'note',
      toolName: 'voice_note',
      toolPhase: 'result',
    },
    { id: 'reply', role: 'assistant', text: 'Good morning.' },
  ]).map((item) => item.id);

  expect(order).toEqual(['ask', 'reply', 'note']);
});
