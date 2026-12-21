import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';

import type { Application } from '~/server/runtime/application';

import { demoTurns, result, seedChatHistory } from './long-chat';
import type { DemoMessage } from './long-chat';

const TERMINAL_COLORS_TITLE = 'Run the checks and show me what changed';

const ESC = String.fromCharCode(0x1b);

const sgr = (codes: string) => `${ESC}[${codes}m`;

const paint = (codes: string, text: string) => `${sgr(codes)}${text}${sgr('0')}`;

const TEST_RUN = [
  paint('1', 'bun test') + ' ' + paint('2', 'v1.5.0 (9749a871)'),
  '',
  'src/chambers.test.ts:',
  `${paint('32', '✓')} chamber 09 keeps its cube after a reset ${paint('2', '[0.41ms]')}`,
  `${paint('32', '✓')} portals open on panel surfaces ${paint('2', '[0.12ms]')}`,
  `${paint('31', '✗')} turrets face the wall ${paint('2', '[1.08ms]')}`,
  '',
  `${paint('31', 'error')}: ${paint('1', 'expect(received).toBe(expected)')}`,
  '',
  `Expected: ${paint('32', '"wall"')}`,
  `Received: ${paint('31', '"exit"')}`,
  '',
  `      ${paint('2', 'at')} ${paint('36', 'src/chambers.test.ts')}:${paint('33', '18')}:${paint('33', '5')}`,
  '',
  ` ${paint('32', '2 pass')}`,
  ` ${paint('31', '1 fail')}`,
  ` 7 expect() calls`,
  `Ran 3 tests across 1 file. ${paint('2', '[38.00ms]')}`,
].join('\n');

const DIFF = [
  paint('1', 'diff --git a/src/chambers.ts b/src/chambers.ts'),
  paint('1', 'index 3f2a91c..8b0d4e7 100644'),
  paint('1', '--- a/src/chambers.ts'),
  paint('1', '+++ b/src/chambers.ts'),
  `${paint('36', '@@ -12,7 +12,7 @@')} export const resetChamber = (chamber: Chamber) => ({`,
  '   ...chamber,',
  '   portals: [],',
  paint('31', "-  turrets: chamber.turrets.map((turret) => ({ ...turret, facing: 'exit' })),"),
  `${paint('32', "+  turrets: chamber.turrets.map((turret) => ({ ...turret, facing: 'wall' })),")}${paint('41', '  ')}`,
  paint('32', '+  cube: chamber.cube,'),
  '   cake: false,',
  ' });',
].join('\n');

const LISTING = [
  'total 48',
  `drwxr-xr-x  6 chell  staff   192 Dec 19 09:12 ${paint('1;34', 'chambers')}`,
  `-rwxr-xr-x  1 chell  staff  1204 Dec 19 09:12 ${paint('1;32', 'reset.sh')}`,
  `lrwxr-xr-x  1 chell  staff    14 Dec 19 09:12 ${paint('1;36', 'latest')} -> chambers/09`,
  `-rw-r--r--  1 chell  staff  2311 Dec 19 09:12 ${paint('38;5;208', 'turrets.lock')}`,
  `-rw-r--r--  1 chell  staff   812 Dec 19 09:12 ${paint('38;2;198;120;221', 'cake.svg')}`,
  `-rw-r--r--  1 chell  staff   406 Dec 19 09:12 ${paint('9', 'old-notes.md')}`,
].join('\n');

const RUNS = [
  { name: 'test', command: 'bun test src/chambers.test.ts', output: TEST_RUN },
  { name: 'diff', command: 'git diff --color', output: DIFF },
  { name: 'list', command: 'ls -l --color=always', output: LISTING },
];

const messages = (at: number): DemoMessage[] => [
  { role: 'user', content: 'Show me the test run, the diff and the folder.', timestamp: at },
  ...RUNS.flatMap(({ name, command, output }, index): DemoMessage[] => [
    fauxAssistantMessage(
      [
        fauxText(index === 0 ? 'Running the chamber tests first.' : 'Next one.'),
        fauxToolCall('bash', { command }, { id: name }),
      ],
      { stopReason: 'toolUse', timestamp: at + 1000 + index * 2000 },
    ),
    result(name, 'bash', [{ type: 'text', text: output }], at + 2000 + index * 2000),
  ]),
  fauxAssistantMessage(
    'One test fails: the turrets still face the exit. The diff turns them to the wall and keeps the cube.',
    { timestamp: at + 9000 },
  ),
];

export const seedTerminalColorsChat = async (app: Application) => {
  await seedChatHistory(
    app,
    { content: TERMINAL_COLORS_TITLE },
    demoTurns(messages(Date.now() - 60_000)),
  );
};
