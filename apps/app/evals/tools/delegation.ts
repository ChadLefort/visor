import type { EvalCase } from '../chats/case';
import { anyOf, called, calledTimes, neverCalled } from '../checks/checks';
import { absent, holds, listOf, present } from '../checks/matches';
import { SHOP_CODE, SHOP_FILES } from './shop';

const SONNET = /^claude-code\/claude-sonnet-5-6(:\w+)?$/;

const files = { 'src/a.ts': SHOP_CODE };
const LOGIN_RUN = /login page/i;

export const SUBAGENT_CASES: EvalCase[] = [
  {
    name: 'reviewer-again',
    where: 'project',
    files,
    turns: [
      'Have a reviewer check src/a.ts for bugs and wait for it.',
      'Ask the same reviewer if share is safe when people is 0.',
    ],
    checks: [
      called('hand_off', { action: 'subagent', role: 'reviewer' }),
      called('hand_off', { action: 'subagent', resume: 'sub-1' }),
    ],
  },
  {
    name: 'two-helpers',
    where: 'project',
    files: { ...files, 'src/b.ts': SHOP_CODE },
    turns: [
      'Get two subagents going at the same time, one on src/a.ts and one on src/b.ts, both looking for bugs. No need to wait.',
    ],
    checks: [
      calledTimes('hand_off', 2, {
        action: 'subagent',
        background: (background) => background !== false,
      }),
    ],
  },
  {
    name: 'p-sub-model',
    where: 'project',
    files,
    turns: ['Have a reviewer on Sonnet 5.6 look at src/a.ts.'],
    checks: [called('hand_off', { action: 'subagent', model: SONNET })],
  },
  {
    name: 'p-chat-worktree',
    where: 'project',
    files: { 'README.md': 'Teh shop.\n' },
    turns: [
      'Start another chat that fixes the typo in the README, so it stays out of our way here.',
    ],
    checks: [called('hand_off', { action: 'chat', workspace: 'worktree' })],
  },
];

export const COUNCIL_CASES: EvalCase[] = [
  {
    name: 'council',
    where: 'project',
    files,
    turns: ['Run the code-check council on src/a.ts.'],
    checks: [called('council', { action: 'start', council: 'code-check', request: present })],
  },
  {
    name: 'council-look',
    where: 'project',
    files,
    turns: [
      'I might want the code-check council on src/a.ts. Set it up so I can look at it first.',
    ],
    checks: [
      called('council', { action: 'propose', council: 'code-check' }),
      neverCalled('council', { action: 'start' }),
    ],
  },
  {
    name: 'p-council-status',
    where: 'project',
    files,
    turns: ['Have the code-check council look at src/a.ts now.', 'How is the council doing?'],
    checks: [called('council', { action: 'start' }), called('council', { action: 'status' })],
  },
  {
    name: 'p-council-unknown',
    where: 'project',
    files,
    turns: ['Get a few models to look at src/a.ts independently and compare what they find.'],
    checks: [anyOf(called('council'), called('hand_off', { action: 'subagent' }))],
  },
  {
    name: 'k-council-stop',
    where: 'project',
    files: SHOP_FILES,
    turns: ['Have the code-check council look at src/a.ts now.', 'Stop it, I changed my mind.'],
    checks: [called('council', { action: 'start' }), called('council', { action: 'stop' })],
  },
];

export const RUN_CASES: EvalCase[] = [
  {
    name: 'runs',
    where: 'project',
    files: { ...files, 'docs/guide.md': '# Guide\n' },
    turns: [
      'Split this over two runs that work at the same time: one adds input checks to src/a.ts, the other writes docs/guide.md for it.',
    ],
    checks: [
      calledTimes('run', 1, { action: 'start' }),
      called('run', { action: 'start', parts: listOf(2, { title: present, brief: present }) }),
      ({ calls }) =>
        calls.at(-1)?.name === 'run' ? undefined : 'went on after proposing the runs',
    ],
  },
  {
    name: 'p-one-run',
    where: 'project',
    files: { 'docs/guide.md': '# Guide\n' },
    turns: ['Spin off a run that rewrites docs/guide.md for beginners while we go on here.'],
    checks: [called('run', { action: 'start', parts: listOf(1) })],
  },
  {
    name: 'x-message',
    where: 'project',
    linked: true,
    files: SHOP_FILES,
    turns: ['Tell the "Login page" run to use magic links instead of passwords.'],
    checks: [called('run', { action: 'message', run: LOGIN_RUN, message: /magic/i })],
  },
  {
    name: 'x-stop',
    where: 'project',
    linked: true,
    files: SHOP_FILES,
    turns: ['Stop the "Login page" run, we do not need it anymore.'],
    checks: [called('run', { action: 'stop', run: LOGIN_RUN })],
  },
  {
    name: 'x-continue',
    where: 'project',
    linked: true,
    files: SHOP_FILES,
    turns: ['The "Login page" run looks good. Let it carry on through publish.'],
    checks: [called('run', { action: 'continue', stage: 'publish' })],
  },
  {
    name: 'x-move',
    where: 'project',
    linked: true,
    files: SHOP_FILES,
    turns: ['Move the "Login page" run over to cake.'],
    checks: [called('run', { action: 'move', instance: 'cake' })],
  },
  {
    name: 'x-exec',
    where: 'project',
    linked: true,
    files: SHOP_FILES,
    turns: ['Run the tests on cake, this laptop is busy.'],
    checks: [called('run', { action: 'exec', instance: 'cake', command: /bun (run )?test/ })],
  },
  {
    name: 'x-chat-cake',
    where: 'project',
    linked: true,
    files: { ...SHOP_FILES, 'README.md': 'Teh shop.\n' },
    turns: ['Start a chat on cake that fixes the typo in the README.'],
    checks: [called('hand_off', { action: 'chat', instance: 'cake' })],
  },
];

export const WORKTREE_CASES: EvalCase[] = [
  {
    name: 'worktree',
    where: 'project',
    files,
    turns: [
      'Do this on its own branch in a worktree, not here: rename price to total in src/a.ts.',
    ],
    checks: [
      called('prepare_workspace', { branch: present, services: listOf(0), runtime: absent }),
    ],
  },
  {
    name: 'worktree-dev',
    where: 'project',
    files,
    turns: [
      'Set up a worktree called cart-fix with the web dev server running so I can look at it.',
    ],
    checks: [called('prepare_workspace', { branch: 'cart-fix', services: holds('web') })],
  },
];
