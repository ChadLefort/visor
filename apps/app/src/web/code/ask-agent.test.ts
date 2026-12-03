import { expect, spyOn, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { addSnippet, pendingSnippets, sentComments } from '@visor/editor/comments/snippets';

import { reviewDraftOf } from '~/web/shared/review/draft';
import { review } from '~/web/shared/review/store';

import { conversationsIn, sendToConversation, startChatWith } from './ask-agent';

const item = (key: string, workspace = '', repository = '', status = 'waiting' as const) => ({
  key,
  summary: key,
  status,
  workspace,
  repository,
});

const keys = (...args: Parameters<typeof conversationsIn>) =>
  conversationsIn(...args).map(({ key }) => key);

const ITEMS = [
  item('elsewhere', '/worktree/other', '/repo/other'),
  item('ticket', '/worktree/a', '/repo'),
  item('chat', '', '/repo'),
  item('other-chat', '', '/repo'),
];

test('a worktree belongs to its ticket alone', () => {
  expect(keys(ITEMS, '/worktree/a')).toEqual(['ticket']);
});

test('a repository has its chats, but not a ticket working in its own worktree', () => {
  expect(keys(ITEMS, '/repo')).toEqual(['chat', 'other-chat']);
});

test('the one last open comes first, while it still exists', () => {
  expect(keys(ITEMS, '/repo', 'other-chat')).toEqual(['other-chat', 'chat']);
  expect(keys(ITEMS, '/repo', 'deleted')).toEqual(['chat', 'other-chat']);
  expect(keys(ITEMS, '/repo', 'ticket')).toEqual(['chat', 'other-chat']);
});

test('finished conversations go last, unless it was the one last open', () => {
  const items = [
    { ...item('done', '', '/repo'), status: 'completed' as const },
    item('live', '', '/repo'),
  ];

  expect(keys(items, '/repo')).toEqual(['live', 'done']);
  expect(keys(items, '/repo', 'done')).toEqual(['done', 'live']);
});

test('a directory nothing is in has nowhere to ask', () => {
  expect(keys(ITEMS, '/nowhere')).toEqual([]);
});

const comment = {
  id: 'diff',
  scope: 'working' as const,
  path: 'src/app.ts',
  oldSide: 'working' as const,
  line: 4,
  endLine: 4,
  text: 'const a = 1;\n',
  note: 'Why one?',
};

test('sending snapshots waiting feedback and only clears what succeeded', async () => {
  const directory = '/feedback-snapshot';
  const to = { key: 'PROJ-9', summary: 'Check this' };
  const client = new QueryClient();

  addSnippet(directory, { id: 'file', path: 'a.ts', line: 1, text: 'one', note: 'Original' });
  review.setState({ drafts: { [to.key]: { note: 'Overall', comments: [comment] } } });

  const fetch = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '');

        expect(body.content).toContain('Overall');
        expect(body.content).toContain('Original');
        expect(body.content).toContain('Question');
        addSnippet(directory, { id: 'file', path: 'a.ts', line: 1, text: 'one', note: 'Edited' });
        addSnippet(directory, { id: 'later', path: 'b.ts', line: 2, text: 'two' });
        review.setState({
          drafts: {
            [to.key]: { note: 'New note', comments: [{ ...comment, note: 'Edited diff' }] },
          },
        });

        return Response.json({ ok: true });
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );

  try {
    await sendToConversation(client, directory, to, 'Question');
    expect(pendingSnippets(directory).map(({ id }) => id)).toEqual(['file', 'later']);
    expect(
      sentComments(directory).map(({ id, note, oldSide, sentKey }) => ({
        id,
        note,
        oldSide,
        sentKey,
      })),
    ).toEqual([
      { id: 'file', note: 'Original', oldSide: undefined, sentKey: to.key },
      { id: 'diff', note: 'Why one?', oldSide: 'working', sentKey: to.key },
    ]);
    expect(reviewDraftOf(to.key)).toMatchObject({
      note: 'New note',
      comments: [{ note: 'Edited diff' }],
    });
  } finally {
    fetch.mockRestore();
    client.clear();
  }
});

test('a failed send leaves the review and file feedback waiting', async () => {
  const directory = '/feedback-failed';
  const to = { key: 'PROJ-10', summary: 'Later' };
  const client = new QueryClient();

  addSnippet(directory, { id: 'file', path: 'a.ts', line: 1, text: 'one', note: 'Waiting' });
  review.setState({ drafts: { [to.key]: { note: 'Keep', comments: [comment] } } });

  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ error: 'Try later' }, { status: 503 }),
  );

  try {
    await expect(sendToConversation(client, directory, to, '')).rejects.toThrow('Try later');
    expect(pendingSnippets(directory)).toHaveLength(1);
    expect(sentComments(directory)).toEqual([]);
    expect(reviewDraftOf(to.key)).toMatchObject({ note: 'Keep', comments: [comment] });
  } finally {
    fetch.mockRestore();
    client.clear();
  }
});

test('starting a chat carries file feedback and leaves other reviews waiting', async () => {
  const directory = '/feedback-new-chat';
  const client = new QueryClient();

  addSnippet(directory, { id: 'file', path: 'a.ts', line: 1, text: 'one', note: 'Send this' });
  review.setState({ drafts: { 'PROJ-11': { note: 'Other review', comments: [comment] } } });

  const fetch = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '');

        expect(body.content).toContain('Send this');
        expect(body.content).not.toContain('Other review');

        return Response.json({ key: 'chat-new', summary: 'New chat' });
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );

  try {
    expect(await startChatWith(client, directory, 'Question')).toBe('New chat');
    expect(pendingSnippets(directory)).toEqual([]);
    expect(sentComments(directory)[0]?.sentKey).toBe('chat-new');
    expect(reviewDraftOf('PROJ-11').comments).toEqual([comment]);
  } finally {
    fetch.mockRestore();
    client.clear();
  }
});

test('sending the same question again after a failure keeps its request', async () => {
  const to = { key: 'PROJ-retry', summary: 'Retry' };
  const client = new QueryClient();
  const requestIds: unknown[] = [];

  const fetch = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        requestIds.push(JSON.parse(typeof init?.body === 'string' ? init.body : '').requestId);

        return requestIds.length === 1
          ? Response.json({ error: 'Lost reply' }, { status: 503 })
          : Response.json({ ok: true });
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );

  try {
    await expect(sendToConversation(client, '/retry', to, 'Question')).rejects.toThrow();
    await sendToConversation(client, '/retry', to, 'Question');
    await sendToConversation(client, '/retry', to, 'Question');

    expect(requestIds[1]).toBe(requestIds[0]);
    expect(requestIds[2]).not.toBe(requestIds[0]);
  } finally {
    fetch.mockRestore();
    client.clear();
  }
});
