import { describe, expect, test } from 'bun:test';

import type { TerminalChatKeyStep } from '@visor/shared/terminal/terminal-chat';

import {
  claudeEffortConfirmShown,
  claudeScreenApproval,
  claudeScreenDraft,
  claudeScreenQuestion,
  claudeScreenReplies,
} from './claude-screen';

// oxlint-disable-next-line visor/comments -- captures of Claude Code
// Every menu here is what Claude Code 2.1.357 drew in an 80-column Rex pane.
const RULE = '─'.repeat(80);
const DASHES = '╌'.repeat(80);
const tab = (name: string) => `\u001b[0m\u001b[1m\u001b[7m ${name} \u001b[0m`;

const firstTab = [
  '⏺ I have two questions.',
  '',
  RULE,
  `  \u001b[1mAsk\u001b[0m ${tab('Color')}  Toppings   Submit\r`,
  '',
  '  Which color?',
  '  \u001b[36m❯\u001b[1C\u001b[0m1. Red',
  '       Choose red',
  '    2. Green',
  '       Choose green',
  '    3. Type something else',
  '',
  '  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel',
].join('\n');

const lastTab = [
  RULE,
  `  \u001b[1mAsk\u001b[0m  Color ✔  ${tab('Toppings')}  Submit\r`,
  '',
  '  Which toppings?',
  '  ❯ 1. [✔] Cheese',
  '           Add cheese',
  '    2. [ ] Olives',
  '           Add olives',
  '    3. [ ] Type something else',
  '       Next',
  '',
  '  ↑/↓ to navigate · ←/→ to switch · space to toggle · esc to cancel',
].join('\n');

const lone = [
  RULE,
  '  Ask · Accent color',
  '',
  '  │ Which of these colors would you like the settings page of the application',
  '  │ to use as its main accent color from now on?',
  '  ❯ 1. Red (Recommended)',
  '       The brand color, used across the marketing site and in every one of the',
  '       apps today',
  '    2. Green',
  '    3. Type something else',
  '  ',
  '  ↑/↓ to navigate · enter to select · esc to cancel',
].join('\n');

const review = [
  RULE,
  `  \u001b[1mAsk\u001b[0m  Color ✔   Toppings ✔ ${tab('Submit')}\r`,
  '',
  '  Color:     Green',
  '  Toppings:  Cheese, Basil',
  '',
  '  ❯ 1. Submit answers',
  '    2. Cancel',
  '',
  '  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel',
].join('\n');

const permission = (heading: string, command: string) =>
  [
    '⏺ Bash(curl)',
    '',
    RULE,
    heading,
    ' Run shell command',
    DASHES,
    ` ${command}`,
    DASHES,
    ' Do you want to proceed?',
    ' ❯ 1. Yes',
    "   2. Yes, and don't ask again for curl -s http://127.0.0.1:9/a and touch a1 *",
    '      commands in',
    '      /work/visor',
    '   3. Yes, and switch to auto mode · auto mode handles these prompts for you',
    '   4. No',
    '',
    ' tab to amend · ctrl+x r to report unwanted prompt · esc to cancel',
  ].join('\n');

const trust = [
  RULE,
  ' Trust this folder?',
  '',
  ' /work/visor',
  '',
  ' Files here can run code without asking. Learn more',
  '',
  ' ❯ No, exit',
  '   Yes, I trust this folder',
  '',
  ' enter to confirm · esc to cancel',
].join('\n');

const drafting = [
  permission(' Bash command', 'touch a1').split('\n').slice(0, -2).join('\n'),
  '',
  '  Send or clear your message to answer · opt+s to stash',
  RULE,
  '❯ a draft typed here',
  RULE,
  '  ⏸ manual mode on',
].join('\n');

describe('claudeScreenQuestion', () => {
  test('reads a tab with its header and options, and submits nothing while others are open', () => {
    const question = claudeScreenQuestion(firstTab);

    expect(question).toMatchObject({
      submitMode: 'tui-menu',
      questions: [
        {
          question: 'Which color?',
          header: 'Color',
          options: [
            { label: 'Red', description: 'Choose red' },
            { label: 'Green', description: 'Choose green' },
          ],
        },
      ],
    });
    expect(question?.confirm).toBeUndefined();
    expect(question?.questions[0]?.multiSelect).toBeUndefined();
  });

  test('confirms after the last open tab, which Submit follows', () => {
    expect(claudeScreenQuestion(lastTab)).toMatchObject({
      confirm: true,
      questions: [
        {
          question: 'Which toppings?',
          header: 'Toppings',
          multiSelect: true,
          options: [{ label: 'Cheese' }, { label: 'Olives' }],
        },
      ],
    });
  });

  test('reads a lone question whose text and descriptions wrap', () => {
    const question = claudeScreenQuestion(lone);

    expect(question).toMatchObject({
      questions: [
        {
          question:
            'Which of these colors would you like the settings page of the application to use as its main accent color from now on?',
          header: 'Accent color',
          options: [
            {
              label: 'Red (Recommended)',
              description:
                'The brand color, used across the marketing site and in every one of the apps today',
            },
            { label: 'Green' },
          ],
        },
      ],
    });
    expect(question?.confirm).toBeUndefined();
  });

  test('keeps a question its id while the cursor moves through its options', () => {
    const moved = lone.replace('❯ 1. Red', '  1. Red').replace('  2. Green', '❯ 2. Green');

    expect(claudeScreenQuestion(moved)?.id).toBe(claudeScreenQuestion(lone)?.id);
  });

  test('reads a menu Rex draws above a tall pane’s blank rows', () => {
    expect(claudeScreenQuestion(`${lone}${'\n'.repeat(300)}`)?.questions[0]?.header).toBe(
      'Accent color',
    );
  });

  test('ignores a menu the conversation has moved past, the review of the answers and an approval', () => {
    expect(claudeScreenQuestion(`${lone}\n\n⏺ Made it red.`)).toBeUndefined();
    expect(claudeScreenQuestion(review)).toBeUndefined();
    expect(claudeScreenQuestion(permission(' Bash command', 'touch a1'))).toBeUndefined();
  });
});

describe('claudeScreenApproval', () => {
  const ENTER: TerminalChatKeyStep = { kind: 'key', key: 'enter' };

  test('reads the command that waits, whichever agent runs it', () => {
    expect(claudeScreenApproval(permission(' Bash command', 'touch a1'))).toEqual({
      name: 'Bash command',
      detail: 'touch a1',
      allow: [ENTER],
    });
    expect(
      claudeScreenApproval(
        permission(
          ' Bash command · from the general-purpose agent               ctrl+x r to report',
          'touch a1',
        ),
      )?.name,
    ).toBe('Bash command from the general-purpose agent');
  });

  test('moves to a yes the cursor is not on, past the end of the menu too', () => {
    const down: TerminalChatKeyStep = { kind: 'key', key: 'down' };

    expect(claudeScreenApproval(trust)).toEqual({
      name: 'Trust this folder?',
      detail: '/work/visor\n\nFiles here can run code without asking. Learn more',
      allow: [down, ENTER],
    });

    const onNo = permission(' Bash command', 'touch a1')
      .replace('❯ 1. Yes', '  1. Yes')
      .replace('  4. No', '❯ 4. No');

    expect(claudeScreenApproval(onNo)?.allow).toEqual([down, ENTER]);
  });

  test('reads the review of several answers as one approval', () => {
    expect(claudeScreenApproval(review)).toEqual({
      name: 'Submit your answers?',
      detail: 'Color:     Green\nToppings:  Cheese, Basil',
      allow: [ENTER],
    });
  });

  test('finds none in a question, or while a draft in the input box holds the keys', () => {
    expect(claudeScreenApproval(lone)).toBeUndefined();
    expect(claudeScreenApproval(drafting)).toBeUndefined();
    expect(claudeScreenDraft(drafting)).toBe('a draft typed here');
  });
});

describe('claudeScreenReplies', () => {
  test('reads the latest reply summary, wrapped or not', () => {
    const screen = [
      '⏺ An earlier thought. · summary',
      '',
      '⏺ Bash(git status --short)',
      '  ⎿  M apps/app/src/build/bench/browser.ts',
      '',
      '● Two accessibility commits are in, and the timing bench work is',
      '  still uncommitted, so I will check nothing unfinished goes out on the',
      'next push. · summary',
      '',
      '* Stewing… (1h 31m 55s)',
    ].join('\n');

    expect(claudeScreenReplies(screen)).toEqual([
      'Two accessibility commits are in, and the timing bench work is still uncommitted, so I will check nothing unfinished goes out on the next push.',
    ]);
  });

  test('reads a reply written before a running tool call, keeping its lists', () => {
    const screen = [
      '❯ What should we ship next?',
      '',
      '⏺ Read(apps/app/package.json)',
      '  ⎿  Read 40 lines',
      '',
      '⏺ Weighing the release against the open bugs. · summary',
      '',
      '⏺ Here is the plan:',
      '',
      '  1. Cut the release branch',
      '     - bump the version',
      '     - tag it',
      '  2. Deploy to staging',
      '',
      '⏺ REPL(Wait for the build)',
      '  ⎿  Running…',
      '',
      '✻ Stewing… (2m 3s)',
      '──────────',
      '❯ ',
      '──────────',
      '  ⏺ main',
    ].join('\n');

    expect(claudeScreenReplies(screen)).toEqual([
      'Weighing the release against the open bugs.',
      'Here is the plan:\n\n1. Cut the release branch\n   - bump the version\n   - tag it\n2. Deploy to staging',
    ]);
  });

  test('keeps a reply whole when the pane wraps a line of it at the edge', () => {
    const screen = [
      '⏺ someCheck(input) passes now, and the deploy waits on the',
      'staging run.',
      '⏺ Waiting on staging. · summary',
      '',
      '⏺ REPL(Wait for staging)',
      '  ⎿  Running…',
    ].join('\n');

    expect(claudeScreenReplies(screen)).toEqual([
      'someCheck(input) passes now, and the deploy waits on the\nstaging run.',
      'Waiting on staging.',
    ]);
  });

  test('leaves out a reply whose start has scrolled off the pane', () => {
    const screen = [
      '  3. Ship the fix',
      '     - tag it',
      '',
      '⏺ REPL(Wait for the build)',
      '  ⎿  Running…',
    ].join('\n');

    expect(claudeScreenReplies(screen)).toEqual([]);
  });

  test('reads a reply as long as a tall pane from its first line', () => {
    const steps = Array.from({ length: 300 }, (_, step) => `  ${step + 1}. Step ${step + 1}`);

    const screen = [
      '⏺ The whole runbook:',
      ...steps,
      '',
      '⏺ REPL(Wait for the build)',
      '  ⎿  Running…',
    ].join('\n');

    expect(claudeScreenReplies(screen)).toEqual([
      ['The whole runbook:', ...steps.map((line) => line.slice(2))].join('\n'),
    ]);
  });

  test('ends a reply at the tool rows the REPL draws under it, and at a status line', () => {
    const screen = [
      '⏺ Checking the build before I merge.',
      " [bash] cd '/repo/run-tool' && bun run build > '/tmp/build.log' (3600s timeout)",
      '✓ exit 0 (2 lines)',
      ' ─────────────────────',
      ' Bundled 40 modules',
      ' ─────────────────────',
      String.raw` [bash] grep -nE "^\(fail\)|^ *[1-9][0-9]* fail|error:" '/tmp/test.log'`,
      " [bash] cd '/repo/run-tool' && bun run test:brow… (3600s timeout) running…",
      '',
      '✻ Waiting for 1 background agent to finish',
    ].join('\n');

    expect(claudeScreenReplies(screen)).toEqual(['Checking the build before I merge.']);
    expect(
      claudeScreenReplies('⏺ Merged it.\n\n✻ Waiting for 1 background agent to finish\n\n❯ '),
    ).toEqual(['Merged it.']);
  });

  test("leaves out a background task's notice, which the transcript keeps as a note", () => {
    const screen = [
      '⏺ The run tool needs one more pass.',
      '',
      '⏺ Agent "Consolidate run tool and exec" finished · 22m 11s',
      " [bash] git -C '/repo' merge-base --is-ancestor main run-tool",
      " [bash] cd '/repo/run-tool' && bun install",
      String.raw` [bash] grep -nE "^\(fail\)|^ *[1-9][0-9]* fail|error:" '/tmp/test.log'`,
      '',
      '⏺ Agent "Review the fixes" finished · 45s',
      '  ⎿  Resuming agent a21fcec',
    ].join('\n');

    expect(claudeScreenReplies(screen)).toEqual(['The run tool needs one more pass.']);
  });

  test('keeps a reply while a condensed tool call runs under it, without the rows of earlier calls', () => {
    const screen = [
      '❯ Focus on the feature first',
      '',
      '  Read 10 files, listed 1 directory · 5 failed',
      '',
      '⏺ Understood: features first. The analysis keeps running in the background, and I will',
      '  come back to it after.',
      '',
      '  Back to the swipe cards.',
      '',
      '  Searched for 1 pattern, read 4 files',
      '',
      "  Running cd '/repo' && bun run build…",
      "  ⎿  $ cd '/repo' && bun run build (3m 17s)",
      '',
      '✢ Shenaniganing… (3m 29s · ↓ 16.2k tokens)',
    ].join('\n');

    expect(claudeScreenReplies(screen)).toEqual([
      'Understood: features first. The analysis keeps running in the background, and I will\ncome back to it after.\n\nBack to the swipe cards.',
    ]);
  });

  test("leaves out a tool row in every frame of its blinking ⏺, as Rex's VT format draws it", () => {
    const esc = String.fromCharCode(0x1b);
    const reply = `${esc}[0m${esc}[38;2;255;255;255m⏺${esc}[1C${esc}[0mChecking${esc}[1Cthe${esc}[1Cparser.\r`;

    const advising = (bullet: string) =>
      `${esc}[0m${esc}[38;2;153;153;153m${bullet}${esc}[0m${esc}[1mAdvising${esc}[0m${esc}[38;2;153;153;153m using Fable 5.2${esc}[0m\r`;

    for (const bullet of ['⏺ ', ` ${esc}[0m `, `⏺${esc}[1C`]) {
      const screen = [reply, '', advising(bullet), '', '✻ Thinking… (12s)'].join('\n');

      expect(claudeScreenReplies(screen)).toEqual(['Checking the parser.']);
    }
  });

  test('finds nothing on a screen with only tool calls', () => {
    expect(
      claudeScreenReplies('⏺ Bash(ls)\n  ⎿  README.md\n\n⏺ fff - grep (MCP)(query: "x")\n> '),
    ).toEqual([]);
  });
});

describe('claudeScreenDraft', () => {
  const rule = '─'.repeat(60);
  const footer = '  ⏵⏵ bypass permissions on · …/visor  main · esc to interrupt';

  const screen = (...lines: string[]) =>
    ['⏺ Done. The build passes.', '', ...lines, footer, ''].join('\n');

  test('reads the input box between the last two rules', () => {
    expect(claudeScreenDraft(screen(rule, '❯ ', rule))).toBe('');
    expect(
      claudeScreenDraft(
        screen(rule, '\u001b[2m❯\u001b[0m fix the login', '  redirect please', rule),
      ),
    ).toBe('fix the login redirect please');
  });

  test('reads a shell command, whose mark is its own', () => {
    expect(claudeScreenDraft(screen(rule, '! git status', rule))).toBe('git status');
  });

  test('reads a draft scrolled inside the box', () => {
    expect(
      claudeScreenDraft(
        screen(`── ↑ 2 more ${rule}`, '  like in the iOS app.', '  [Image #1]', rule),
      ),
    ).toBe('like in the iOS app. [Image #1]');
  });

  test('finds no input box while Claude Code starts or asks a question', () => {
    expect(claudeScreenDraft(screen(' Claude Code v2.1', ' Opus 5.5 with xhigh effort'))).toBe(
      undefined,
    );
    expect(claudeScreenDraft(firstTab)).toBe(undefined);
    expect(claudeScreenDraft(trust)).toBe(undefined);
  });
});

describe('claudeEffortConfirmShown', () => {
  // oxlint-disable-next-line visor/comments
  // Built from the dialog's strings in Claude Code 2.1.337, not captured from a pane.
  const dialog = [
    '⏺ Done. The build passes.',
    '',
    '─'.repeat(60),
    ' Change effort level?',
    ' Your next response will be slower and use more tokens',
    '',
    ' This conversation is cached for the current effort level. Switching to',
    ' \u001b[1mxhigh\u001b[0m means the full history gets re-read.',
    '',
    ' \u001b[36m❯\u001b[0m 1. Yes, switch to xhigh',
    '   2. No, go back',
    '',
  ].join('\n');

  test('sees the effort confirmation at the bottom of the screen', () => {
    expect(claudeEffortConfirmShown(dialog)).toBe(true);
  });

  test('ignores one the screen has scrolled past or an input box', () => {
    const rule = '─'.repeat(60);
    const later = Array.from({ length: 40 }, (_, index) => `⏺ Line ${index}`);

    expect(claudeEffortConfirmShown([dialog, ...later, rule, '❯ ', rule].join('\n'))).toBe(false);
    expect(claudeEffortConfirmShown([rule, '❯ /effort xhigh', rule].join('\n'))).toBe(false);
  });
});
