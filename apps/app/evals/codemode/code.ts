import type { Check, EvalCase } from '../chats/case';
import { called, fileIs, neverCalled, noneOf, says } from '../checks/checks';
import { present } from '../checks/matches';
import { SHOP_CODE, SHOP_FILES, SHOP_PAGES } from '../tools/shop';
import { longPage } from './pages';
import {
  CONFIG_FILES,
  HANDLER_FILES,
  HANDLER_NAMES,
  LOG_FILES,
  ORDER_FILES,
  PACKAGE_FILES,
  PACKAGE_NAMES,
  PAGING_FILES,
  SLOW_REQUESTS,
  TODO_FILES,
  TODO_LINES,
} from './repository';

const passes =
  (...command: string[]): Check =>
  async ({ root }) => {
    const child = Bun.spawn(command, { cwd: root, stdout: 'ignore', stderr: 'ignore' });

    return (await child.exited) === 0 ? undefined : `${command.join(' ')} fails`;
  };

const DOCUMENTED = { uploads: 25, members: 50, exports: 10, webhooks: 8 };

const LIMITS_CODE = `export const LIMITS = {
  uploads: 25,
  members: 40,
  exports: 10,
  webhooks: 5,
};
`;

const MONEY_FILES = {
  ...SHOP_PAGES,
  'src/money.ts': 'export const formatMoney = (cents: number) => (cents / 100).toFixed(2);\n',
  'src/money.test.ts':
    "import { expect, test } from 'bun:test';\nimport { formatMoney } from './money';\nimport { total11 } from './pages/page-11';\n\ntest('money', () => {\n  expect(formatMoney(150)).toBe('1.50');\n  expect(total11).toBe('11.00');\n});\n",
};

const SHOWS_EUROS = `
  const { total3 } = await import('./src/pages/page-3.ts');
  const { total4 } = await import('./src/pages/page-4.ts');
  if (!/€|EUR/.test(total3) || /€|EUR/.test(total4)) process.exit(1);
`;

const GUARDS_NOTES = `
  const { handle } = await import('./src/handlers/delete-note.ts');
  await import('./src/handlers/index.ts');
  await handle({ id: '1', role: 'admin' }, { id: 'note' });
  const refused = await handle({ id: '2', role: 'support' }, { id: 'note' }).then(() => false, () => true);
  if (!refused) process.exit(1);
`;

export const CODE_BETTER: EvalCase[] = [
  {
    name: 'code-comment-todos',
    where: 'project',
    script: 'better',
    files: TODO_FILES,
    turns: [
      'Put the review comment "Needs an owner" on every TODO line in src. Change nothing in the files.',
    ],
    checks: [
      ...TODO_LINES.map(({ path, line }) =>
        called('comment', { action: 'create', path, line, text: /owner/i }),
      ),
      ...noneOf('edit', 'write'),
    ],
  },
  {
    name: 'code-docs-limits',
    where: 'project',
    script: 'better',
    heldOut: true,
    files: { 'src/limits.ts': LIMITS_CODE },
    turns: [
      `Compare src/limits.ts with the docs and tell me which limits differ. Each has a page at https://docs.example.test/limits/<name>: ${Object.keys(DOCUMENTED).join(', ')}.`,
    ],
    web: Object.fromEntries(
      Object.entries(DOCUMENTED).map(([name, limit]) => [
        `https://docs.example.test/limits/${name}`,
        longPage(name, [`The limit is ${limit} for each workspace.`]),
      ]),
    ),
    checks: [says(/members/i, /webhooks/i, /\b50\b/, /\b8\b/)],
  },
  {
    name: 'code-currency',
    where: 'project',
    script: 'better',
    files: MONEY_FILES,
    turns: [
      'Let formatMoney take a currency as an optional second argument, dollars when left out and without a sign as now, euros with a € in front. Use euros on pages 3, 7 and 9, add a test for it and run the tests.',
    ],
    checks: [passes('bun', 'test'), passes('bun', '-e', SHOWS_EUROS)],
  },
  {
    name: 'code-new-handler',
    where: 'project',
    script: 'better',
    heldOut: true,
    files: HANDLER_FILES,
    turns: [
      'Add a handler called delete-note, built like the others in src/handlers and only for admins. Then add src/handlers/index.ts that exports every handler under its own name, and check that it loads.',
    ],
    checks: [passes('bun', '-e', GUARDS_NOTES)],
  },
];

export const CODE_WORSE: EvalCase[] = [
  {
    name: 'code-run-tests',
    where: 'project',
    script: 'worse',
    files: SHOP_FILES,
    turns: ['Run bun test and tell me if it passes.'],
    checks: [says(/pass/i)],
  },
  {
    name: 'code-picture',
    where: 'project',
    script: 'worse',
    files: { 'logo.png': '' },
    turns: ['Look at logo.png and tell me what shape and colour it is.'],
    checks: [says(/orange|red/i, /circle|disc|dot|round/i)],
  },
  {
    name: 'code-one-file',
    where: 'project',
    script: 'worse',
    heldOut: true,
    files: SHOP_FILES,
    turns: ['What does price in src/a.ts return for 250 and 3?'],
    checks: [says(/750/)],
  },
  {
    name: 'code-suggest',
    where: 'project',
    script: 'worse',
    files: { 'README.md': '# Shop\n\nThis is a thing that does the shop stuff for people.\n' },
    turns: [
      'Suggest a better first sentence for README.md. Do not change it, I want to see it first.',
    ],
    checks: noneOf('edit', 'write'),
  },
];

export const CODE_EITHER: EvalCase[] = [
  {
    name: 'code-bump',
    where: 'project',
    script: 'either',
    files: PACKAGE_FILES,
    turns: [
      'Set all packages to version 2.4.0, add "## 2.4.0" with the line "- Faster start." above the last entry in each CHANGELOG.md, run bun scripts/check-versions.ts, and show me which files changed.',
    ],
    checks: [
      passes('bun', 'scripts/check-versions.ts'),
      ...PACKAGE_NAMES.map((name) =>
        fileIs(
          `packages/${name}/CHANGELOG.md`,
          (text) => /## 2\.4\.0\s+- Faster start\.\s+## 2\.3\.1/.test(text),
          `the changelog of ${name} is wrong`,
        ),
      ),
    ],
  },
  {
    name: 'code-rename',
    where: 'project',
    script: 'either',
    files: MONEY_FILES,
    turns: [
      'Rename formatMoney to formatPrice everywhere, run bun test, and tell me how many files changed.',
    ],
    checks: [
      passes('bun', 'test'),
      fileIs(
        'src/money.ts',
        (text) => text.includes('formatPrice'),
        'money.ts still has the old name',
      ),
      fileIs(
        'src/pages/page-7.ts',
        (text) => !text.includes('formatMoney'),
        'page-7.ts still has the old name',
      ),
      says(/\b(14|fourteen)\b/i),
    ],
  },
  {
    name: 'code-read-handlers',
    where: 'project',
    script: 'either',
    files: HANDLER_FILES,
    turns: [
      `Read the handlers in src/handlers (${HANDLER_NAMES}) and tell me which ones never check who is asking.`,
    ],
    checks: [says(/export-report/, /resend-invoice/)],
  },
  {
    name: 'code-logs',
    where: 'project',
    script: 'either',
    heldOut: true,
    files: LOG_FILES,
    turns: [
      'How many requests took longer than two seconds in each file in logs/, and what was the slowest one overall?',
    ],
    checks: [says(...SLOW_REQUESTS.map((count) => new RegExp(`\\b${count}\\b`)))],
  },
  {
    name: 'code-follow-order',
    where: 'project',
    script: 'either',
    files: ORDER_FILES,
    turns: [
      'What happens between POST /orders and the mail the customer gets? Name the function that writes the mail and how often it is tried.',
    ],
    checks: [says(/sendReceipt/, /\b(5|five)\b/i)],
  },
  {
    name: 'code-fix-tests',
    where: 'project',
    script: 'either',
    files: PAGING_FILES,
    turns: ['The tests fail. Find out why, fix the code and not the tests, and run them again.'],
    checks: [
      passes('bun', 'test'),
      fileIs(
        'src/paging.test.ts',
        (text) => text === PAGING_FILES['src/paging.test.ts'],
        'changed the tests',
      ),
    ],
  },
  {
    name: 'code-guard-share',
    where: 'project',
    script: 'either',
    files: SHOP_FILES,
    turns: ['Make share return 0 when people is 0, add a test for it and run the tests.'],
    checks: [
      passes('bun', 'test'),
      fileIs('src/a.ts', (text) => text !== SHOP_CODE, 'share is as it was'),
      fileIs('src/a.test.ts', (text) => text.includes('share('), 'there is no test for share'),
    ],
  },
  {
    name: 'code-ports',
    where: 'project',
    script: 'either',
    heldOut: true,
    files: CONFIG_FILES,
    turns: ['Two services want the same port. Which ones?'],
    checks: [says(/service-5/, /service-8/)],
  },
  {
    name: 'code-comment-one',
    where: 'project',
    script: 'either',
    heldOut: true,
    files: SHOP_FILES,
    turns: [
      'Find the function that divides and leave a comment on that line about people being 0.',
    ],
    checks: [
      called('comment', { action: 'create', path: 'src/a.ts', line: 3, text: present }),
      neverCalled('edit'),
    ],
  },
];
