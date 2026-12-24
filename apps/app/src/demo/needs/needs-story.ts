import { watchesCake } from '../cake/cake-chat';
import type { DemoCard } from '../integrations';
import { DEMO_JIRA_BOARD } from '../jira-boards';
import { callTool } from '../replies/replies';
import type { ChatReply } from '../replies/replies';
import type { PlayCommand } from '../sealed';
import type { Story } from '../stories/story';
import { PASSED_TICKET } from './needs-pulls';
import { pushToFailingPull, readFinishedAnswers } from './needs-seed';

const WATCHING_MS = 20 * 60_000;

const NEEDS_CARDS: DemoCard[] = [
  [PASSED_TICKET, 'Remember the last chamber a tester opened', 'QA Passed', 'chell'],
  ['TEST-412', 'Show saved carts on the account page', 'In QA', 'chell'],
];

const NEEDS_RUNS = new Set(['TEST-428', 'TEST-429']);

const NEEDS_FILES = {
  'checkout/pay.ts': `export const payButton = (paying: boolean) => ({
  label: paying ? 'Paying…' : 'Pay',
  disabled: false,
});
`,
};

const ABOUT_FAILING = 'About #121 ';

const WATCH_CHECKOUT = 'gh pr checks 121 --watch';
const PUSH = 'git commit -qam "Pay once" && git push';
const TRY_LATE_CAKE = 'bun run board --late-cake';

const needsReply: ChatReply = ({ owner, results }) => {
  const [first = ''] = owner;

  if (watchesCake(owner) && owner.length > 1 && results === 2) {
    return callTool('Trying it with a late cake.', 'bash', { command: TRY_LATE_CAKE });
  }

  if (!first.startsWith(ABOUT_FAILING)) return undefined;

  return [
    callTool('`verify` fails: pressing Pay twice charges twice. Fixing that.', 'edit', {
      path: 'checkout/pay.ts',
      edits: [{ oldText: 'disabled: false', newText: 'disabled: paying' }],
    }),
    callTool('Pushing the fix.', 'bash', { command: PUSH }),
    callTool('The checks run again. Watching them.', 'bash', { command: WATCH_CHECKOUT }),
  ][results];
};

const PUSHED = [
  'To github.com:aperture/test-chambers.git',
  '   7c4e1f0..a41d9be  TEST-415-companion-cube-shows-the -> TEST-415-companion-cube-shows-the',
  '',
].join('\n');

const playCommands =
  (pushed: () => Promise<unknown>): PlayCommand =>
  (command) => {
    if (command.includes(PUSH)) return { output: PUSHED, done: pushed() };

    if (command.includes('gh pr checks')) {
      return { output: 'verify\tpending\t0\ne2e\tpending\t0\n', done: Bun.sleep(WATCHING_MS) };
    }

    return command.includes(TRY_LATE_CAKE)
      ? { output: 'Chamber board on http://localhost:4173\n', done: Bun.sleep(WATCHING_MS) }
      : undefined;
  };

export const NEEDS_STORY = {
  files: NEEDS_FILES,
  cards: NEEDS_CARDS,
  settings: { jiraBoard: DEMO_JIRA_BOARD, eventReminder: 'none' },
  reply: needsReply,
  play: (app) => playCommands(() => pushToFailingPull(app())),
  runs: (key) => NEEDS_RUNS.has(key),
  settle: readFinishedAnswers,
} satisfies Story;
