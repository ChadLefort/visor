import { afterEach, expect, test } from 'bun:test';

import { snippetLocation } from '@visor/shared/code/review';
import { quickly } from '@visor/shared/time/quickly.fixture';

import { snippetMessage } from './feedback';
import {
  addSnippet,
  dismissSent,
  markSent,
  moveComments,
  pendingSnippets,
  removeSnippets,
  sentComments,
  subscribeSnippets,
} from './snippets';

const DIRECTORY = '/repo';

afterEach(() => {
  removeSnippets(DIRECTORY, pendingSnippets(DIRECTORY));

  for (const { id } of sentComments(DIRECTORY)) dismissSent(DIRECTORY, id);
});

const add = (text: string, line = 1, path = 'src/app.ts') =>
  addSnippet(DIRECTORY, { path, line, text });

test('snippets wait per directory, without the line ending a linewise yank carries', () => {
  add('const a = 1;\n');

  expect(pendingSnippets(DIRECTORY).map(({ text }) => text)).toEqual(['const a = 1;']);
  expect(pendingSnippets('/other')).toEqual([]);
  expect(pendingSnippets(undefined)).toEqual([]);
});

test('yanking the same text again moves it to the end rather than adding another', () => {
  add('one', 1);
  add('two', 2);
  add('one', 1);

  expect(pendingSnippets(DIRECTORY).map(({ text }) => text)).toEqual(['two', 'one']);
});

test('nothing but blank lines adds nothing', () => {
  add('\n\n');
  add('   \n');

  expect(pendingSnippets(DIRECTORY)).toEqual([]);
});

test('a selection keeps the blank lines inside it, up to where it is cut off', () => {
  add('one\n\ntwo\n\n');
  quickly(() => add(`one${'\n'.repeat(50_000)}two`));

  const [short, long] = pendingSnippets(DIRECTORY).map(({ text }) => text);

  expect(short).toBe('one\n\ntwo');
  expect(long).toEndWith('\n… cut off here, src/app.ts has the rest');
});

test('past the limit the oldest makes room', () => {
  for (let line = 1; line <= 12; line += 1) add(`line ${line}`, line);

  const waiting = pendingSnippets(DIRECTORY);

  expect(waiting).toHaveLength(10);
  expect(waiting[0]?.line).toBe(3);
  expect(waiting.at(-1)?.line).toBe(12);
});

test('removing what was sent keeps one that arrived while it was sending', () => {
  add('sent');

  const sent = pendingSnippets(DIRECTORY);

  add('new', 2);
  removeSnippets(DIRECTORY, sent);

  expect(pendingSnippets(DIRECTORY).map(({ text }) => text)).toEqual(['new']);
});

test('the location names one line or the range', () => {
  expect(snippetLocation({ path: 'a.ts', line: 4, text: 'x' })).toBe('a.ts:4');
  expect(snippetLocation({ path: 'a.ts', line: 4, text: 'x\ny\nz' })).toBe('a.ts:4-6');
});

test('the message names the lines and fences the code', () => {
  add('const a = 1;\nconst b = 2;', 4);

  expect(snippetMessage(pendingSnippets(DIRECTORY)[0])).toBe(
    '`src/app.ts:4-5`\n```typescript\nconst a = 1;\nconst b = 2;\n```',
  );
});

test('the same lines with a new note replace the old one', () => {
  add('const a = 1;', 4);
  addSnippet(DIRECTORY, { path: 'src/app.ts', line: 4, text: 'const a = 1;', note: 'Why?' });

  expect(pendingSnippets(DIRECTORY).map(({ note }) => note)).toEqual(['Why?']);
});

test('code holding a fence can’t close the message’s own', () => {
  add('```\nfour ```` here', 1, 'notes');

  const message = snippetMessage(pendingSnippets(DIRECTORY)[0]);

  expect(message.split('\n')[1]).toBe('`````text');
  expect(message.endsWith('\n`````')).toBe(true);
});

test('a note on a blank line is kept, and a blank line with no note isn’t', () => {
  addSnippet(DIRECTORY, { path: 'src/app.ts', line: 3, text: '', note: 'Add something here.' });
  addSnippet(DIRECTORY, { path: 'src/app.ts', line: 4, text: '' });

  expect(pendingSnippets(DIRECTORY).map(({ line }) => line)).toEqual([3]);
});

test('a whole-file comment names just the path', () => {
  const whole = { path: 'src/app.ts', line: 0, text: '', whole: true as const };

  expect(snippetLocation(whole)).toBe('src/app.ts');
  addSnippet(DIRECTORY, { ...whole, note: 'Too big.' });
  expect(pendingSnippets(DIRECTORY)).toHaveLength(1);
});

test('sending takes everything out of waiting, and only comments stay as sent', () => {
  add('plain', 1);
  addSnippet(DIRECTORY, { path: 'src/app.ts', line: 2, text: 'noted', note: 'Why?' });
  add('later', 3);

  const carried = pendingSnippets(DIRECTORY).slice(0, 2);

  markSent(DIRECTORY, carried, { key: 'PROJ-1', summary: 'Fix the thing' });

  expect(pendingSnippets(DIRECTORY).map(({ text }) => text)).toEqual(['later']);
  expect(sentComments(DIRECTORY).map(({ note, sentTo }) => [note, sentTo])).toEqual([
    ['Why?', 'Fix the thing'],
  ]);
});

test('a sent comment remembers its conversation, so it can tell when that resolves it', () => {
  addSnippet(DIRECTORY, { path: 'src/app.ts', line: 2, text: 'noted', note: 'Why?' });
  markSent(DIRECTORY, pendingSnippets(DIRECTORY), { key: 'PROJ-1', summary: 'Fix the thing' });

  expect(sentComments(DIRECTORY)[0]).toMatchObject({ sentKey: 'PROJ-1', sentTo: 'Fix the thing' });
});

test('editing a reply keeps it a reply, and dismissing a comment takes its replies', () => {
  const replyTo = { id: 'root', text: 'Why?' };

  addSnippet(DIRECTORY, { path: 'src/app.ts', line: 2, text: '', note: 'Because', replyTo });

  const [reply] = pendingSnippets(DIRECTORY);

  addSnippet(DIRECTORY, {
    id: reply?.id,
    path: 'src/app.ts',
    line: 2,
    text: '',
    note: 'Because so',
  });
  expect(pendingSnippets(DIRECTORY)[0]).toMatchObject({ note: 'Because so', replyTo });

  addSnippet(DIRECTORY, { id: 'root', path: 'src/app.ts', line: 2, text: 'x', note: 'Why?' });
  markSent(DIRECTORY, pendingSnippets(DIRECTORY), { key: 'PROJ-1', summary: 'Fix the thing' });
  expect(sentComments(DIRECTORY)).toHaveLength(2);

  dismissSent(DIRECTORY, 'root');
  expect(sentComments(DIRECTORY)).toEqual([]);
});

test('a sent comment stays until it’s dismissed', () => {
  addSnippet(DIRECTORY, { path: 'src/app.ts', line: 2, text: 'noted', note: 'Why?' });
  markSent(DIRECTORY, pendingSnippets(DIRECTORY), { key: 'PROJ-1', summary: 'Fix the thing' });

  const [sent] = sentComments(DIRECTORY);

  dismissSent(DIRECTORY, sent?.id ?? '');
  expect(sentComments(DIRECTORY)).toEqual([]);
});

test('comments move to the lines they’re on now, waiting or sent', async () => {
  addSnippet(DIRECTORY, { path: 'src/app.ts', line: 2, text: 'sent', note: 'Why?' });
  markSent(DIRECTORY, pendingSnippets(DIRECTORY), { key: 'PROJ-1', summary: 'Fix the thing' });
  addSnippet(DIRECTORY, { path: 'src/app.ts', line: 5, text: 'waiting', note: 'And?' });

  const [waiting] = pendingSnippets(DIRECTORY);
  const [sent] = sentComments(DIRECTORY);

  moveComments(
    DIRECTORY,
    new Map([
      [waiting?.id ?? '', 7],
      [sent?.id ?? '', 4],
    ]),
  );
  await Promise.resolve();

  expect(pendingSnippets(DIRECTORY)[0]?.line).toBe(7);
  expect(sentComments(DIRECTORY)[0]?.line).toBe(4);
});

test('an editor hears of comments moving once the update moving them is done', async () => {
  add('one', 1);

  let heard = 0;

  const stop = subscribeSnippets(() => {
    heard += 1;
  });

  moveComments(DIRECTORY, new Map([[pendingSnippets(DIRECTORY)[0]?.id ?? '', 3]]));
  expect(pendingSnippets(DIRECTORY)[0]?.line).toBe(3);
  expect(heard).toBe(0);
  await Promise.resolve();
  expect(heard).toBe(1);

  add('two', 2);
  expect(heard).toBe(2);
  stop();
});

test('a comment edited while it was sending keeps waiting, with the new wording', () => {
  addSnippet(DIRECTORY, { path: 'src/app.ts', line: 2, text: 'noted', note: 'Old wording' });

  const carried = pendingSnippets(DIRECTORY);

  addSnippet(DIRECTORY, { ...carried[0], note: 'New wording' });
  markSent(DIRECTORY, carried, { key: 'PROJ-1', summary: 'Fix the thing' });

  expect(pendingSnippets(DIRECTORY).map(({ note }) => note)).toEqual(['New wording']);
  expect(sentComments(DIRECTORY).map(({ note }) => note)).toEqual(['Old wording']);
});

test('a very long yank is cut off, and says where the rest is', () => {
  add('x'.repeat(30_000));

  const [snippet] = pendingSnippets(DIRECTORY);

  expect(snippet?.text.length).toBeLessThan(6100);
  expect(snippet?.text.endsWith('src/app.ts has the rest')).toBe(true);
});

test('sent diff comments keep their explicit range and follow edits on the new side', () => {
  markSent(
    DIRECTORY,
    [
      {
        id: 'diff-range',
        path: 'a.ts',
        line: 2,
        endLine: 5,
        text: 'one\n',
        note: 'Why?',
        scope: 'branch',
      },
    ],
    { key: 'PROJ-1', summary: 'Review' },
  );
  expect(sentComments(DIRECTORY)[0]).toMatchObject({
    line: 2,
    endLine: 5,
    text: 'one',
    scope: 'branch',
  });
  moveComments(DIRECTORY, new Map([['diff-range', 4]]));
  expect(sentComments(DIRECTORY)[0]).toMatchObject({ line: 4, endLine: 7 });
});
