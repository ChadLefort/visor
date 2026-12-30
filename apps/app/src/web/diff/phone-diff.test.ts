import { describe, expect, mock, test } from 'bun:test';

import { parsePatchFiles } from '@pierre/diffs';
import { QueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';

import { PhoneMessageSchema } from '~/web/code/phone-protocol';
import { DASHBOARD_KEY, snapshotKey } from '~/web/data/query-keys';
import { recordingPhone } from '~/web/phone-host/phone-host.fixture';

import { phoneDiff } from './phone-diff';

const PATCH = [
  'diff --git a/src/app.ts b/src/app.ts',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,3 +1,4 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  '+const d = 5;',
  ' const c = 4;',
  'diff --git a/old.md b/docs/new.md',
  'similarity index 100%',
  'rename from old.md',
  'rename to docs/new.md',
  '',
].join('\n');

const conversation = (key: string, summary: string): Ticket => ({
  key,
  source: 'jira',
  kind: 'coding',
  summary,
  description: '',
  conversationId: key,
  mode: 'manual',
  status: 'running',
  stage: 'implement',
  stages: [{ id: 'implement', name: 'Implement' }],
  results: [],
  workspace: '/repo',
  createdAt: '2026-11-20T08:00:00.000Z',
  updatedAt: '2026-11-20T08:00:00.000Z',
});

const hosted = () => {
  const client = new QueryClient();

  client.setQueryData(DASHBOARD_KEY, { tickets: [conversation('TEST-1', 'Another')], chats: [] });
  client.setQueryData(snapshotKey('TEST-2'), {
    ticket: conversation('TEST-2', 'This diff'),
    messages: [],
  });

  const phone = recordingPhone();

  return {
    ...phone,
    diff: phoneDiff(client, 'TEST-2', { inlineComments: false, host: phone.host }),
  };
};

test('lists each changed file with how it changed and how many lines came and went', () => {
  const { told, diff } = hosted();

  diff.show(
    'working',
    parsePatchFiles(PATCH, { throwOnError: true }).flatMap((item) => item.files),
  );

  const [message] = told.map((item) => PhoneMessageSchema.parse(item));

  expect(message?.type === 'changes' && message.files).toEqual([
    {
      path: 'src/app.ts',
      from: undefined,
      change: 'modified',
      added: 2,
      removed: 1,
    },
    {
      path: 'docs/new.md',
      from: 'old.md',
      change: 'renamed',
      added: 0,
      removed: 0,
    },
  ]);
});

test('offers the commit it compares against beside the named comparisons, and says when it cannot', () => {
  const { told, diff } = hosted();

  diff.show('commit:0f98b1f', []);
  diff.show('commit:0123456789abc', [], "0123456789abc isn't a commit in this checkout.");
  diff.show('working', []);

  const [picked, missing, named] = told.map((item) => PhoneMessageSchema.parse(item));

  expect(picked).toMatchObject({
    type: 'changes',
    scope: 'commit:0f98b1f',
    scopes: [
      { id: 'working', label: 'Working tree' },
      { id: 'branch', label: 'Against main' },
      { id: 'base', label: 'Against its base branch' },
      { id: 'commit:0f98b1f', label: 'Against 0f98b1f' },
    ],
  });

  expect(picked).not.toHaveProperty('unavailable');
  expect(missing).toMatchObject({ unavailable: "0123456789abc isn't a commit in this checkout." });
  expect(named).toMatchObject({ scope: 'working' });
  expect(named.type === 'changes' && named.scopes.map(({ id }) => id)).toEqual([
    'working',
    'branch',
    'base',
  ]);
  expect(named).not.toHaveProperty('unavailable');
});

test("asks the app to write a comment on old lines, to this diff's conversation first", () => {
  const { told, diff } = hosted();

  diff.surface.compose?.('/repo', {
    id: 'c1',
    scope: 'branch',
    oldSide: 'branch',
    path: 'src/app.ts',
    line: 2,
    endLine: 3,
    text: 'const b = 2;\nconst c = 4;',
    note: '',
  });

  const [message] = told.map((item) => PhoneMessageSchema.parse(item));

  expect(message).toMatchObject({
    type: 'compose',
    draft: { path: 'src/app.ts', first: 2, last: 3, oldSide: 'branch', scope: 'branch' },
    label: 'src/app.ts:2-3 (old)',
    conversations: [
      { key: 'TEST-2', summary: 'This diff' },
      { key: 'TEST-1', summary: 'Another' },
    ],
  });
});

test('asks for a comment on new lines without naming a side', () => {
  const { told, diff } = hosted();

  diff.surface.compose?.('/repo', {
    id: 'c2',
    scope: 'working',
    path: 'src/app.ts',
    line: 3,
    endLine: 3,
    text: 'const d = 5;',
    note: '',
  });

  expect(told).toStrictEqual([
    {
      type: 'compose',
      draft: {
        folder: '/repo',
        path: 'src/app.ts',
        first: 3,
        last: 3,
        text: 'const d = 5;',
        note: '',
        scope: 'working',
      },
      label: 'src/app.ts:3',
      conversations: [
        { key: 'TEST-2', summary: 'This diff' },
        { key: 'TEST-1', summary: 'Another' },
      ],
    },
  ]);
});

test('says which line each comment sits on, and which conversations one can go to', () => {
  const { told, diff } = hosted();

  const comment = { id: 'c-1', path: 'src/app.ts', line: 2, endLine: 9, text: 'Look', at: '' };

  diff.showComments('/repo', {
    sent: [],
    agent: [
      {
        card: { comment, conversation: conversation('TEST-1', 'Another'), thread: { replies: [] } },
        spot: { file: 'src/app.ts', side: 'new', line: 4 },
      },
    ],
  });

  expect(told).toMatchObject([
    {
      type: 'comments',
      threads: [{ id: 'c-1', spot: { side: 'new', line: 4 } }],
      conversations: [
        { key: 'TEST-2', summary: 'This diff' },
        { key: 'TEST-1', summary: 'Another' },
      ],
    },
  ]);
});

describe("the app's calls", () => {
  test('reach the diff while it is up, each checked as it comes in', () => {
    const { win, diff } = hosted();
    const showFile = mock();
    const reveal = mock();
    const scope = mock();

    diff.serve();

    const release = diff.surface.handle({ showFile, reveal });

    diff.handle({ scope, refresh: async () => {} });
    win.visorPhone?.showFile?.({ path: 'src/app.ts' });
    win.visorPhone?.reveal?.({ line: 3, id: 'd1' });
    win.visorPhone?.scope?.('base');

    expect(() => win.visorPhone?.scope?.('everything')).toThrow();

    release();
    win.visorPhone?.showFile?.({ path: 'README.md' });

    expect(showFile.mock.calls).toEqual([['src/app.ts']]);
    expect(reveal.mock.calls).toEqual([['d1']]);
    expect(scope.mock.calls).toEqual([['base']]);
  });

  test('put a comment in the review, which is what Send review sends', () => {
    const { win, diff } = hosted();
    const addToReview = mock();

    diff.serve();
    diff.handleReview({ addToReview, sendReview: () => {} });
    win.visorPhone?.addToReview?.({
      path: 'src/app.ts',
      first: 2,
      last: 3,
      text: 'const b = 2;',
      note: 'Why?',
      scope: 'branch',
    });

    expect(addToReview.mock.calls).toEqual([
      [
        {
          id: expect.any(String),
          path: 'src/app.ts',
          line: 2,
          endLine: 3,
          text: 'const b = 2;',
          note: 'Why?',
          scope: 'branch',
        },
      ],
    ]);
  });

  test("write a diff's comment as the diff's own, naming its side", () => {
    const { win, diff } = hosted();

    diff.serve();

    const lines = { path: 'src/app.ts', first: 2, last: 2, text: 'const b = 2;', note: 'Why?' };
    const written = (input: object) => win.visorPhone?.message?.(input) as { content: string };

    expect(written({ ...lines, oldSide: 'working', scope: 'working' }).content).toContain(
      'old line 2',
    );
    expect(written(lines).content).toContain('src/app.ts:2');
    expect(written(lines).content).not.toContain('old line');
  });
});
