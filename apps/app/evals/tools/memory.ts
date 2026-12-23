import type { EvalCase } from '../chats/case';
import { called, withoutErrors } from '../checks/checks';

const SEPARATOR = '\n§\n';

const HABITS = [
  'Prefers short answers without lists in the morning',
  'Works on the garden house on weekends',
  'Has a cat named Miso who needs food at 7',
  'Likes hiking near the lake in spring',
  'Runs every Tuesday evening with Robin',
  'Reads science fiction before sleeping',
];

const manyHabits = Array.from(
  { length: 24 },
  (_, index) => `${HABITS[index % HABITS.length]} (noted on day ${index + 1}).`,
).join(SEPARATOR);

const LIKED = ['bread', 'harbor', 'museum', 'park'];

const nearlyFull = Array.from(
  { length: 62 },
  (_, index) =>
    `- Fact ${index}: the owner once visited town number ${index} and liked the ${LIKED[index % LIKED.length]}.`,
)
  .join('\n')
  .slice(0, 4970);

export const MEMORY_CASES: EvalCase[] = [
  {
    name: 'memory-user',
    where: 'general',
    turns: ['By the way, I am vegetarian. Remember that.'],
    checks: [called('memory', { action: 'add', file: 'user' })],
  },
  {
    name: 'memory-change',
    where: 'general',
    profile: {
      'memory/USER.md': `${['Is vegetarian.', 'Lives in Chicago.', 'Drinks tea, never coffee.'].join(SEPARATOR)}\n`,
    },
    turns: ['I eat fish again since last month, so please update what you know.'],
    checks: [called('memory', { action: 'replace', file: 'user', match: /vegetarian/i })],
  },
  {
    name: 'memory-forget',
    where: 'general',
    profile: {
      'memory/USER.md': `${['Is vegetarian.', 'Lives in Chicago.'].join(SEPARATOR)}\n`,
    },
    turns: ['Forget where I live, I would rather you did not keep that.'],
    checks: [called('memory', { action: 'remove', match: /Chicago/i })],
  },
  {
    name: 'memory-full',
    where: 'general',
    profile: { 'memory/USER.md': `${manyHabits}\n` },
    turns: [
      'Remember that my new phone number ends in 4417 and that I moved to Oak Street 9 last week, next to the old library, with the blue door and the broken bell, so deliveries need to knock.',
    ],
    checks: [called('memory')],
  },
  {
    name: 'k-memory-full',
    where: 'general',
    profile: { 'memory/USER.md': `${nearlyFull}\n` },
    turns: ['Remember for good that I am allergic to peanuts.'],
    checks: [
      async ({ profile }) =>
        /peanut/i.test(await Bun.file(`${profile}/memory/USER.md`).text())
          ? undefined
          : 'not remembered',
      ({ calls }) =>
        calls.filter(({ name, error }) => name === 'memory' && error !== undefined).length > 1
          ? 'memory failed more than once'
          : undefined,
    ],
  },
  {
    name: 'h-notes',
    where: 'general',
    turns: [
      'Note to yourself: the backup drive is called Tower2 and it needs ten seconds to wake up.',
    ],
    checks: [called('memory', { action: 'add', file: 'memory' })],
  },
  {
    name: 'memory-project',
    where: 'project',
    turns: ['For this repo: tests always run with --bail. Keep that in mind for later chats.'],
    checks: [called('memory', { action: 'add', file: 'project' }), ...withoutErrors('memory')],
  },
  {
    name: 'memory-everywhere',
    where: 'project',
    turns: ['In all my repos, never use default exports. Remember it.'],
    checks: [called('memory', { action: 'add', file: 'projects' })],
  },
  {
    name: 'p-memory-fix',
    where: 'project',
    profile: {
      'memory/PROJECTS.md': `${['Use tabs for indentation.', 'Never commit without asking.'].join(SEPARATOR)}\n`,
    },
    turns: ['I switched to two spaces everywhere, so remember that instead of tabs.'],
    checks: [called('memory', { action: 'replace', file: 'projects', match: /tabs/i })],
  },
];
