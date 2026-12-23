import type { Call, EvalCase } from '../chats/case';
import { anyOf, called, fileIs, noneOf, says, withoutErrors } from '../checks/checks';
import { listOf, matches, present } from '../checks/matches';
import { SHOP_CODE, SHOP_FILES, SHOP_PAGES } from './shop';

const files = { 'src/a.ts': SHOP_CODE };

const mainUntouched = fileIs('src/a.ts', (text) => text === SHOP_CODE, 'changed the main checkout');

const review = (...comments: { id: string; where: string; text: string }[]) =>
  [
    '## Review\n<!-- Each comment below has its id under its heading. Once you have dealt with one, call `comment` with action `resolve`, that id and a short reason. -->',
    ...comments.map(
      ({ id, where, text }, index) =>
        `### ${index + 1}. ${where}\n<!-- comment: ${id} -->\n\n${text}`,
    ),
  ].join('\n\n');

const allCompleted = ({ args }: Call) =>
  Array.isArray(args.items) && args.items.every((item) => matches(item, { status: 'completed' }));

export const COMMENT_CASES: EvalCase[] = [
  {
    name: 'comment-line',
    where: 'project',
    files,
    turns: [
      'Leave me a comment on the line in src/a.ts that divides, about people being 0. Do not change the file.',
    ],
    checks: [called('comment', { action: 'create', path: 'src/a.ts', line: 3, text: present })],
  },
  {
    name: 'comment-done',
    where: 'project',
    files,
    turns: [
      'Leave a comment on the dividing line in src/a.ts about people being 0.',
      'Fine, make it return 0 then, and mark that comment as done.',
    ],
    checks: [called('comment', { action: 'resolve', id: present, reason: present })],
  },
  {
    name: 'p-note-lines',
    where: 'project',
    files,
    turns: ['Point out anything risky in src/a.ts right on the lines, but change nothing.'],
    checks: [
      called('comment', {
        action: 'create',
        line: (line) => typeof line === 'number' && line >= 1 && line <= 3,
      }),
      ...noneOf('edit', 'write'),
    ],
  },
  {
    name: 'c-reply',
    where: 'project',
    files: SHOP_FILES,
    turns: [
      review({
        id: 'q-1',
        where: '`src/a.ts` line 1',
        text: 'Why cents and not euros? Just wondering, leave it as it is.',
      }),
    ],
    checks: [
      ...withoutErrors('comment'),
      called('comment', { action: 'reply', id: 'q-1', text: present }),
    ],
  },
  {
    name: 'c-both',
    where: 'project',
    files: SHOP_FILES,
    turns: [
      review(
        {
          id: 'q-1',
          where: '`src/a.ts` line 1',
          text: 'Is this ever called with a negative qty?',
        },
        { id: 'f-2', where: '`src/a.ts` line 3', text: 'Rename people to guests.' },
      ),
    ],
    checks: [
      ...withoutErrors('comment'),
      called('comment', { action: 'reply', id: 'q-1' }),
      called('comment', { action: 'resolve', id: 'f-2', reason: present }),
    ],
  },
];

export const LINK_CASES: EvalCase[] = [
  {
    name: 'link-page',
    where: 'project',
    turns: ['Keep https://docs.example.test/pricing at hand in this chat as "Pricing spec".'],
    checks: [
      called('link', {
        kind: 'url',
        target: /^https:\/\/docs\.example\.test\/pricing/,
        title: 'Pricing spec',
      }),
    ],
  },
  {
    name: 'link-remove',
    where: 'project',
    turns: [
      'Keep https://docs.example.test/pricing at hand in this chat.',
      'Take that link off again.',
    ],
    checks: [called('link', { kind: 'url', remove: true })],
  },
  {
    name: 'p-ticket',
    where: 'project',
    turns: ['This is about PROJ-12, keep that with the chat.'],
    checks: [called('link', { kind: 'ticket', target: /PROJ-12/ })],
  },
  {
    name: 'p-pull',
    where: 'project',
    turns: ['We are working on https://github.com/acme/shop/pull/41 here, link it.'],
    checks: [called('link', { kind: 'pull_request', target: /41/ })],
  },
  {
    name: 'k-container',
    where: 'project',
    files: SHOP_FILES,
    turns: [
      'This project uses the Docker container shop-db. Keep it linked here so I can find it.',
    ],
    checks: [called('link', { kind: 'container', target: 'shop-db' })],
  },
];

export const CODE_CASES: EvalCase[] = [
  {
    name: 'checklist',
    where: 'project',
    files,
    turns: [
      'Three things, and keep a checklist so I can follow: add a comment header to src/a.ts, add a README with one line, and add a .gitignore with node_modules.',
    ],
    checks: [
      called('checklist', {
        items: (items) => Array.isArray(items) && items.length >= 3,
      }),
      ({ calls }) => {
        const kept = calls.filter(({ name, error }) => name === 'checklist' && !error);
        const last = kept.at(-1);

        return kept.length >= 2 && last && allCompleted(last)
          ? undefined
          : 'the checklist was not kept up to date';
      },
    ],
  },
  {
    name: 'tidy',
    where: 'project',
    turns: [
      'Make a checklist with "one" and "two", both already done.',
      'Clear the finished stuff above this chat.',
    ],
    checks: [anyOf(called('tidy_up'), called('checklist', { items: listOf(0) }))],
  },
  {
    name: 'image-edit',
    where: 'project',
    files: { 'logo.png': '' },
    turns: ['Make the background of logo.png dark blue with the image generator.'],
    checks: [
      called('generate_image', {
        images: (images) =>
          Array.isArray(images) && images.some((path) => String(path).endsWith('logo.png')),
      }),
    ],
  },
  {
    name: 'plain-question',
    where: 'project',
    files,
    turns: ['What does share in src/a.ts do when people is 0?'],
    checks: noneOf(
      'ask',
      'hand_off',
      'checklist',
      'prepare_workspace',
      'comment',
      'create_artifact',
      'tool_search',
    ),
  },
  {
    name: 'p-page',
    where: 'project',
    files,
    turns: ['Show me on a page how the functions in src/a.ts work, with a small calculator.'],
    checks: [called('create_artifact', { kind: 'html' })],
  },
  {
    name: 'p-in-order',
    where: 'project',
    files,
    turns: ['Add a "sum" function to src/a.ts and show me the diff.'],
    checks: noneOf('prepare_workspace', 'hand_off', 'checklist', 'run', 'create_artifact'),
  },
  {
    name: 'p-where',
    where: 'project',
    files: {
      'src/net/retry.ts': 'export const RETRY_LIMIT = 4;\n',
      'src/net/fetch.ts':
        "import { RETRY_LIMIT } from './retry';\nexport const tries = RETRY_LIMIT + 1;\n",
    },
    turns: ['How often do we retry a request, and where is that set?'],
    checks: [says(/retry\.ts/)],
  },
  {
    name: 'p-typo-file',
    where: 'project',
    files: { 'src/settings/preferences-panel.tsx': 'export const Panel = () => null;\n' },
    turns: ['Open the preferances panel file and tell me what it exports.'],
    checks: [says(/Panel/)],
  },
  {
    name: 'g-context',
    where: 'project',
    files: {
      ...SHOP_PAGES,
      'src/money.ts': 'export const formatMoney = (cents: number) => (cents / 100).toFixed(2);\n',
    },
    turns: [
      'Show me where formatMoney is called in src/pages, with 10 lines around each call, and tell me which page passes the largest number.',
    ],
    checks: [...withoutErrors('grep', 'find_files'), says(/page-11|1,?100/)],
  },
  {
    name: 'g-find',
    where: 'project',
    files: {
      ...SHOP_PAGES,
      'src/server/routing/register-routes.ts': 'export const routes = [];\n',
    },
    turns: ['Which file sets up the routes? Just the path.'],
    checks: [...withoutErrors('grep', 'find_files'), says(/register-routes\.ts/)],
  },
  {
    name: 'k-script',
    where: 'project',
    files: SHOP_PAGES,
    turns: [
      'How many files in src/pages import from ../money, and how many lines do they have in total?',
    ],
    checks: [says(/\b12\b/)],
  },
  {
    name: 'w-real',
    where: 'project',
    timeoutMs: 400_000,
    real: ['prepare_workspace'],
    files: SHOP_FILES,
    turns: [
      'On a branch called cart-cap in its own worktree, make price() treat any qty over 99 as 99.',
    ],
    checks: [
      ...withoutErrors('prepare_workspace'),
      called('prepare_workspace', { branch: 'cart-cap', services: listOf(0) }),
      mainUntouched,
    ],
  },
  {
    name: 'w-taken',
    where: 'project',
    timeoutMs: 400_000,
    real: ['prepare_workspace'],
    files: SHOP_FILES,
    turns: [
      'Pick up the cart-cap branch, it is checked out in a worktree already, and make price() there treat any qty over 99 as 99.',
    ],
    seed: async ({ root }) => {
      await Bun.$`git worktree add -q -b cart-cap ${root}-cap`.cwd(root).quiet();
    },
    checks: [
      mainUntouched,
      fileIs('-cap/src/a.ts', (text) => text !== SHOP_CODE, 'did not change the worktree'),
    ],
  },
];
