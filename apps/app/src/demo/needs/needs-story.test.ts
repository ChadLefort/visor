import { expect, it } from 'bun:test';

import { needsYouItems } from '@visor/shared/needs-you/needs-you';

import { createGithubPanel } from '~/server/github/panel';
import { createJiraPanel } from '~/server/jira/panel';

import { DEMO_JIRA_BOARD } from '../jira-boards';
import { createDemoJira } from '../jira/jira';
import { createDemoGh } from '../pulls/gh';
import { NEEDS_STORY } from './needs-story';

const answer = (owner: string[], results: number) =>
  NEEDS_STORY.reply({ owner, results, messages: [] });

const text = (reply: ReturnType<typeof answer>) => JSON.stringify(reply?.content);

it('leaves the failing checks and the ticket QA passed, and each goes once it is handled', async () => {
  const github = createGithubPanel(createDemoGh(0, { needsStory: true }));

  const jira = createJiraPanel(
    createDemoJira(0, NEEDS_STORY.cards).rest,
    async () => DEMO_JIRA_BOARD,
  );

  const left = async () =>
    needsYouItems({
      pulls: await github.readPulls(),
      issues: await jira.board(),
      board: DEMO_JIRA_BOARD,
      shown: new Set(),
    }).map(({ key, state }) => [key, state]);

  expect(await left()).toEqual([
    ['TEST-469', 'ready-to-merge'],
    ['TEST-415', 'failing'],
  ]);

  await github.rerunRun('aperture/test-chambers', 9001, { mode: 'failed' });

  expect(await left()).toEqual([['TEST-469', 'ready-to-merge']]);

  const release = (await jira.transitions('TEST-469')).find(
    ({ status }) => status === 'Ready to Release',
  );

  await jira.transition('TEST-469', release?.id ?? '');

  expect(await left()).toEqual([]);
});

it('fixes the failing check in the code the demo has', () => {
  const fix = answer(['About #121 Companion cube'], 0)?.content.find(
    (block) => typeof block !== 'string' && block.type === 'toolCall',
  );

  expect(fix).toMatchObject({
    arguments: { path: 'checkout/pay.ts', edits: [{ oldText: 'disabled: false' }] },
  });
  expect(NEEDS_STORY.files['checkout/pay.ts']).toContain('disabled: false');
});

it('works on once the cake question is answered, and leaves other chats alone', () => {
  const cake = 'Watch the cake for chamber 09.';

  expect(answer([cake], 0)).toBeUndefined();
  expect(text(answer([cake, '10 minutes'], 2))).toContain('--late-cake');
  expect(answer(['Draft release notes'], 0)).toBeUndefined();
});
