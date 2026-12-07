import { describe, expect, test } from 'bun:test';

import {
  claudeEffortConfirmShown,
  claudeScreenDraft,
  claudeScreenQuestion,
  claudeScreenReplies,
} from './claude-screen';

// Shapes copied from Claude Code's menu as a narrow Rex pane draws it.
const firstTab = [
  '⏺ Bash(for i in $(seq 1 150); do rex capture)',
  '  ⎿  Running… (5s · timeout 5m 20s)',
  '──────────────────────────────────────────────────',
  '←  ☐ Agents  ☐ Threshold  ✔ Submit  →',
  '',
  '│ Chat mode can show questions from these agents.',
  '│ Which should I wire up and test in this pass?',
  '',
  '\u001b[36m❯\u001b[0m 1. [ ] Claude Code',
  '         Already read from its transcript; adds',
  '         reading the screen',
  '  2. [ ] Pi',
  '         Your ask_user_question extension already works',
  '  3. [ ] Type something',
  '     Next',
  '──────────────────────────────────────────────────',
  '  4. Chat about this',
  '',
  'Enter to select · Tab/Arrow keys to navigate · Esc',
  'to cancel',
  '',
].join('\n');

const lastTab = [
  '──────────────────────────────────────────────────',
  '←  ☒ Agents  ☐ Threshold  ✔ Submit  →',
  '',
  '│ Lower the speech threshold to 0.02?',
  '',
  '❯ 1. Lower to 0.02 (Recommended)',
  '     Catches softer speech',
  '  2. Keep 0.03',
  '  3. Type something.',
  '──────────────────────────────────────────────────',
  '  4. Chat about this',
  ' ↑ 1 more line',
  'Enter to select · Tab/Arrow keys to navigate · Esc to cancel',
].join('\n');

describe('claudeScreenQuestion', () => {
  test('reads a multi-select tab, its header and the descriptions wrapped under each option', () => {
    const question = claudeScreenQuestion(firstTab);

    expect(question).toMatchObject({
      submitMode: 'tui-menu',
      questions: [
        {
          question:
            'Chat mode can show questions from these agents. Which should I wire up and test in this pass?',
          header: 'Agents',
          multiSelect: true,
          options: [
            {
              label: 'Claude Code',
              description: 'Already read from its transcript; adds reading the screen',
            },
            { label: 'Pi', description: 'Your ask_user_question extension already works' },
          ],
        },
      ],
    });
    expect(question?.confirm).toBeUndefined();
  });

  test('confirms after the last open tab, which Submit follows', () => {
    expect(claudeScreenQuestion(lastTab)).toMatchObject({
      confirm: true,
      questions: [
        {
          question: 'Lower the speech threshold to 0.02?',
          header: 'Threshold',
          options: [{ label: 'Lower to 0.02 (Recommended)' }, { label: 'Keep 0.03' }],
        },
      ],
    });
  });

  test('keeps a question its id while the cursor moves through its options', () => {
    const moved = lastTab.replace('❯ 1. Lower', '  1. Lower').replace('  2. Keep', '❯ 2. Keep');

    expect(claudeScreenQuestion(moved)?.id).toBe(claudeScreenQuestion(lastTab)?.id);
  });

  test('ignores a menu the conversation has moved past, and one scrolled past its first option', () => {
    expect(claudeScreenQuestion(`${lastTab}\n\n⏺ Lowered it to 0.02.`)).toBeUndefined();
    expect(
      claudeScreenQuestion(
        ['↑ 2. [✔] Pi', '  3. [ ] Type something', '❯    Next', '  4. Chat about this'].join('\n'),
      ),
    ).toBeUndefined();
  });

  test('reads a lone question through the cursor moves Rex draws its gaps with', () => {
    const vt = [
      '\u001b[0m─────────────────\r',
      ' ☐ Commit \r',
      '   \r',
      '│ How should I commit this work?\r',
      '\r',
      '\u001b[38;2;153;153;153m❯\u001b[1C1.\u001b[1C\u001b[0mCommit\u001b[1Cboth\r',
      "\u001b[2C\u001b[0m\u001b[38;2;153;153;153m2.\u001b[1C\u001b[0mDon't\u001b[1Ccommit\r",
      '\u001b[2C3.\u001b[1CType\u001b[1Csomething.\r',
      '\u001b[2C4.\u001b[1CChat\u001b[1Cabout\u001b[1Cthis\r',
      'Enter to select · ↑/↓ to navigate · Esc to cancel\r',
    ].join('\n');

    expect(claudeScreenQuestion(vt)).toMatchObject({
      questions: [
        {
          question: 'How should I commit this work?',
          header: 'Commit',
          options: [{ label: 'Commit both' }, { label: "Don't commit" }],
        },
      ],
    });
    expect(claudeScreenQuestion(vt)?.confirm).toBeUndefined();
  });

  test('reads a menu Rex draws above a tall pane’s blank rows', () => {
    expect(claudeScreenQuestion(`${lastTab}${'\n'.repeat(300)}`)?.questions[0]?.question).toBe(
      'Lower the speech threshold to 0.02?',
    );
  });

  test('ignores the review that follows the last answer', () => {
    const review = [
      '←  ☒ Agents  ☒ Threshold  ✔ Submit  →',
      '',
      'Review your answers',
      '',
      '❯ 1. Submit answers',
      '  2. Cancel',
    ].join('\n');

    expect(claudeScreenQuestion(review)).toBeUndefined();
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
    expect(claudeScreenDraft(lastTab)).toBe(undefined);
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
