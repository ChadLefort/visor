import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import gitFixtures from '@visor/shared/git/git.fixtures.json';

import { openDiffChat } from './diff-chat.fixture';

let chat: Awaited<ReturnType<typeof openDiffChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const { commit, graph } = gitFixtures;

const open = async (committed?: string) => {
  chat = await openDiffChat({ committed });

  return chat;
};

const openDiff = async () => {
  const opened = await open();

  await opened.press('g', { ctrl: true });
  await opened.click('login.ts');
  await opened.sees('const more = 3;');

  return opened;
};

const EDITOR = 'What should change here?';

test('comments on picked lines, lists them, and sends them the way the web app does', async () => {
  const { click, enter, gone, press, sees, sent, type } = await openDiff();

  await press('j');
  await press('j');
  await press('v');
  await press('j');
  await press('r');
  await sees('Comment on src/login.ts:2-3');
  await sees(EDITOR);
  await type('One const is enough.');
  await enter();
  await sees('Goes with your next message');
  await sees('login.ts:2-3');

  await click('Edit');
  await sees('Comment on src/login.ts:2-3');
  await type(' Drop the second.');
  await enter();
  await sees('One const is enough. Drop');

  await press('q');
  await gone('const more = 3;');
  await press('i');
  await sees('enter Send');
  await type('Please fix');
  await sees('Please fix');
  await enter();

  const { content } = Object(await sent('messages'));

  expect(content).toContain('## Code review');
  expect(content).toContain('Please fix');
  expect(content).toContain('`src/login.ts` new lines 2–3');
  expect(content).toContain('```typescript\nconst come = 2;\nconst more = 3;\n```');
  expect(content).toContain('One const is enough. Drop the second.');
  await gone('Goes with your next message');
});

test('says why it cannot comment across both sides, and q lets the lines go first', async () => {
  const { press, sees } = await openDiff();

  await press('j');
  await press('v');
  await press('j');
  await press('r');
  await sees('changed lines on one side of the diff');
  await press('q');
  await press('r');
  await sees('Comment on src/login.ts:2');
});

test('removes a comment by its button, and a click picks the line to comment on', async () => {
  const { click, enter, gone, sees, type } = await openDiff();

  await click('const gone = 2;');
  await click('r Comment');
  await sees('Comment on src/login.ts:2 (old)');
  await type('Why drop this?');
  await enter();
  await sees('Why drop this?');
  await click('Remove');
  await gone('Goes with your next message');
});

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const commentAndQuote = async () => {
  const opened = await openDiff();

  await opened.press('r');
  await opened.sees(EDITOR);
  await opened.type('Keep this one.');
  await opened.enter();
  await opened.sees('login.ts:1');
  await opened.press('q');
  await opened.gone('const more = 3;');
  await opened.press('k', { ctrl: true });
  await opened.sees('i Write');
  await opened.press('h', { ctrl: true });
  await opened.press('k', { ctrl: true });
  await opened.sees('r Quote');
  await opened.press('r');
  await opened.sees('❝  The redirect drops the path.');

  return opened;
};

test('x removes what goes with the message one after the other', async () => {
  const { gone, press, sees } = await commentAndQuote();

  await press('k', { ctrl: true });
  await sees('r Quote');
  await press('j');
  await sees('x Remove');
  await press('x');
  await gone('❝  The redirect drops the path.');
  await sees('enter Edit');
  await press('x');
  await gone('Goes with your next message');
});

test('comments on a commit, and names it in the message', async () => {
  const tweak = graph.rows.find(({ subject }) => subject.includes('Tweak t'));
  const { click, enter, press, sees, sent, type } = await open();

  await press('g', { ctrl: true });
  await sees('m More');
  await click('History');
  await click('Tweak t');
  await sees('const more = 3;');
  await click('const more = 3;');
  await press('r');
  await sees('Comment on src/login.ts:3');
  await type('Why three?');
  await enter();
  await sees('Goes with your next message');
  await press('q');
  await press('i');
  await sees('enter Send');
  await enter();

  const { content } = Object(await sent('messages'));

  expect(content).toContain(`\`src/login.ts\` new line 3 in commit ${tweak?.short}`);
  expect(content).toContain('Why three?');

  await click('src/login.ts:3');
  await sees('Sent to Fix the login redirect');
  await sees(commit.author.email);
});

test('moves through a long file under what the commit says, and back up to it', async () => {
  const long = [
    '--- a/src/login.ts',
    '+++ b/src/login.ts',
    '@@ -0,0 +1,60 @@',
    ...Array.from({ length: 60 }, (_, index) => `+const step${index + 1} = 1;`),
    '',
  ].join('\n');

  const { click, gone, press, sees } = await open(long);

  await press('g', { ctrl: true });
  await sees('m More');
  await click('History');
  await click('Tweak t');
  await sees('const step1 =');
  await sees(commit.author.email);
  await press('G');
  await sees('const step60 =');
  await gone(commit.author.email);
  await press('r');
  await sees('Comment on src/login.ts:60');
  await press('c', { ctrl: true });
  await gone(EDITOR);
  await press('k');
  await sees('const step59 =');
  await press('g');
  await sees('const step1 =');
  await sees(commit.author.email);
});

test('a refused message gives back its comment, quote and image, and all go along next time', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-comments-'));
  const image = join(folder, 'login.png');

  await writeFile(image, Uint8Array.fromBase64(PNG));

  const { allow, click, enter, gone, paste, refuse, sees, sentAll, type } = await commentAndQuote();

  refuse('messages', 'Visor is busy.');
  await paste(image);
  await sees('Image #1');
  await type('Both of these');
  await enter();
  await sentAll('messages', 1);
  await sees('Visor is busy.');
  await sees('Both of these');
  await sees('Image #1');
  await sees('❝  The redirect drops the path.');
  await sees('Keep this one.');

  await enter();
  await sentAll('messages', 2);
  await sees('❝  The redirect drops the path.');
  await click('Edit');
  await sees('Comment on src/login.ts:1');
  await type(' For now.');
  await enter();
  await sees('Keep this one. For now.');
  await click('Both of these');
  await sees('enter Send');
  allow('messages');
  await enter();

  const [first, same, edited] = await sentAll('messages', 3);
  const { content, images, requestId } = Object(edited);

  expect(same).toEqual(first);
  expect(requestId).not.toBe(Object(first).requestId);
  expect(content).toStartWith('> The redirect drops the path. I can fix it.\n\n');
  expect(content).toContain('Keep this one. For now.');
  expect(images).toHaveLength(1);
  await gone('Goes with your next message');
});

test('comments and quotes wait for you when you leave the terminal', async () => {
  const { leave } = await commentAndQuote();

  await leave();

  const { click, enter, gone, sees, sent, type } = await open();

  await sees('Keep this one.');
  await sees('❝  The redirect drops the path.');
  await click('Reply to Visor...');
  await type('Go');
  await enter();
  expect(Object(await sent('messages')).content).toContain('Keep this one.');
  await gone('Goes with your next message');
});
