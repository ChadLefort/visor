import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { ProjectColor } from '@visor/shared/projects/projects';

import { parseNewChat } from '~/server/chats/actions';
import type { Application } from '~/server/runtime/application';

import { demoIdle, demoUntil } from '../idle';
import type { DemoCard } from '../jira/issues';
import { callTool, reply } from '../replies/replies';
import type { ChatReply } from '../replies/replies';
import type { PlayCommand } from '../sealed';
import type { Story } from '../stories/story';

const WORKING_MS = 60 * 60_000;

const BAKERY = 'cake-bakery';
const TURRETS = 'turret-calibration';

const COLORS: [project: string, color: ProjectColor][] = [
  ['test-chambers', 'blue'],
  [TURRETS, 'red'],
  [BAKERY, 'yellow'],
];

const QUIETER = { key: 'TEST-471', title: 'Quieter turrets' };

const SIDEBAR_CARDS: DemoCard[] = [
  ['TEST-429', 'Ready count', 'In Review', 'chell'],
  [QUIETER.key, QUIETER.title, 'In Progress', 'doug'],
];

const NOTES = {
  asked: 'Draft release notes',
  title: 'Release notes for 4.12',
  answer: [
    'Four changes went in this week:',
    '',
    '- **Chamber board:** it fits a phone now, without scrolling sideways.',
    '- **Sign in:** you come back to the page you were on.',
    '- **Saved carts:** they show on the account page.',
    '- **Ready count:** the header says how many chambers are ready.',
    '',
    'Shall I add the turret fix, or keep it for 4.13?',
  ].join('\n'),
};

const TITLES: [first: string, title: string][] = [
  [NOTES.asked, NOTES.title],
  ['Look over the chamber board', 'Chamber board check'],
  ['People land back on /login', 'Why login loops'],
  ['List the turret voice lines', 'Voice lines to record'],
];

type SidebarChat = { project: string; title: string; asked: string; answer: string };

const CHATS: SidebarChat[] = [
  {
    project: TURRETS,
    title: 'Turret 12 aims left',
    asked: 'Turret 12 aims a little to the left. What changed?',
    answer: 'Its last calibration was in October. Two degrees to the right puts it back on target.',
  },
  {
    project: TURRETS,
    title: QUIETER.title,
    asked: `Can the turrets speak more quietly at night? It is ${QUIETER.key}.`,
    answer: 'They can. After ten in the evening they now speak at half the volume.',
  },
  {
    project: BAKERY,
    title: 'Cake box labels',
    asked: 'What has to be on the label of a cake box?',
    answer: 'The chamber, the day it was baked and what is in it. All three fit on one line.',
  },
  {
    project: BAKERY,
    title: 'Oven timer runs late',
    asked: 'The oven timer rings a minute late. Can you look at it?',
    answer: 'It counted from the end of the warm-up. It counts from the start now.',
  },
];

const SORTING = {
  project: BAKERY,
  title: 'Sort recipe photos',
  asked: 'Sort the recipe photos by cake, and take your time.',
  command: 'bun run photos --by cake',
};

const sidebarReply: ChatReply = ({ owner, results }) => {
  const [first = ''] = owner;

  if (first === SORTING.asked) {
    return callTool('Going through them one by one.', 'bash', { command: SORTING.command });
  }

  if (owner.length === 1 && first.includes(NOTES.asked)) return reply(NOTES.answer);

  const chat = CHATS.find(({ asked }) => asked === first);

  if (!chat || owner.length > 1) return undefined;

  return first.includes(QUIETER.key) && !results
    ? callTool(`This is ${QUIETER.key}, so I am linking it.`, 'link', {
        kind: 'ticket',
        target: QUIETER.key,
        title: QUIETER.title,
      })
    : reply(chat.answer);
};

const playSorting: PlayCommand = (command) =>
  command === SORTING.command
    ? { output: 'Reading 212 photos\n', done: Bun.sleep(WORKING_MS) }
    : undefined;

const favicon = (project: string) => ({
  'favicon.png': readFileSync(join(import.meta.dir, 'icons', `${project}.png`)),
});

const startChat = async (
  app: Application,
  repository: string,
  { project, title, asked }: Omit<SidebarChat, 'answer'>,
) => {
  const { key } = await app.chats.createChat(
    parseNewChat({
      content: asked,
      folder: join(dirname(repository), project),
      mode: 'folder',
    }),
  );

  await app.conversations.rename(key, title);

  return key;
};

const seedSidebar = async (app: Application, repository: string) => {
  for (const [project, color] of COLORS) {
    const path = join(dirname(repository), project);

    await app.projects.editProject({ path, name: basename(path), color, icon: 'auto' });
  }

  await app.projects.moveProject({
    path: join(dirname(repository), BAKERY),
    target: join(dirname(repository), TURRETS),
    place: 'after',
  });

  for (const chat of CHATS) {
    await startChat(app, repository, chat);
    await demoIdle(app);
  }
};

const settleSidebar = async (app: Application, repository: string) => {
  for (const { key, summary } of (await app.dashboard()).chats ?? []) {
    const title = TITLES.find(([first]) => summary.startsWith(first))?.[1];

    if (title) await app.conversations.rename(key, title);
  }

  const sorting = await startChat(app, repository, SORTING);

  await demoUntil(app, async () =>
    (await app.conversations.snapshot(sorting)).messages.some(({ toolArguments }) =>
      toolArguments?.includes(SORTING.command),
    ),
  );
};

export const SIDEBAR_STORY = {
  files: favicon('test-chambers'),
  projects: {
    [TURRETS]: favicon(TURRETS),
    [BAKERY]: {
      'README.md': '# Cake bakery\n\nRecipes, labels and oven times for the chamber cakes.\n',
      ...favicon(BAKERY),
    },
  },
  cards: SIDEBAR_CARDS,
  reply: sidebarReply,
  play: () => playSorting,
  seed: seedSidebar,
  settle: settleSidebar,
} satisfies Story;
