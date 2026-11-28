import { createHash } from 'node:crypto';

import type { TerminalChatQuestion, TerminalChatQuestionOption } from '@visor/shared/terminal-chat';

// Claude Code's AskUserQuestion menu as Rex draws it; only one at the very bottom counts, not the scrollback.
const SCREEN_LINES = 120;
const OPTION = /^\s*(?:[❯›>]\s*)?(\d+)\.\s+(?:\[([ ✔✓xX])\]\s+)?(.+?)\s*$/;
const TYPE_SOMETHING = /^type something\.?$/i;

// After the options come Next, a rule, "Chat about this", scroll hints and the key hints, which wrap.
const TRAILER =
  /^\s*(?:(?:❯\s*)?Next|─+|(?:❯\s*)?\d+\.\s+Chat about this|↑.*more lines?|↓.*more lines?|Enter to .*|.*Esc.*|to cancel)?\s*$/;

const TAB_BAR = /^←\s+(.+?)\s+→\s*$/;
const LONE_TAB = /^☐\s+(.+?)\s*$/;
// Rex's VT format draws runs of spaces as cursor moves, which stripping the escapes would drop.
const CURSOR_FORWARD = new RegExp(`${String.fromCharCode(0x1b)}\\[(\\d*)C`, 'g');

type Option = TerminalChatQuestionOption & { checkbox: boolean };

const menuOptions = (lines: readonly string[], end: number) => {
  let start = end - 1;

  while (start >= 0 && OPTION.exec(lines[start]!)?.[1] !== '1') start -= 1;

  if (start < 0) return undefined;

  const options: Option[] = [];

  for (const line of lines.slice(start, end)) {
    const option = OPTION.exec(line);

    if (option) {
      if (Number(option[1]) !== options.length + 1) return undefined;

      options.push({ label: option[3]!, checkbox: option[2] !== undefined });
    } else if (line.trim()) {
      const last = options.at(-1);

      if (last) last.description = [last.description, line.trim()].filter(Boolean).join(' ');
    }
  }

  return { start, options };
};

const questionText = (lines: readonly string[], before: number) => {
  let index = before - 1;

  while (index >= 0 && !lines[index]!.trim()) index -= 1;

  const text: string[] = [];

  for (; index >= 0 && lines[index]!.trimStart().startsWith('│'); index -= 1) {
    text.unshift(lines[index]!.trimStart().replace(/^│\s?/, '').trim());
  }

  return { text: text.join(' ').trim(), above: index };
};

// The tab bar names each question, ☐ until answered, then ✔ Submit, which asks to confirm them all.
const tabs = (lines: readonly string[], above: number) => {
  for (let index = above; index >= Math.max(0, above - 3); index -= 1) {
    const lone = LONE_TAB.exec(lines[index]!.trim());

    if (lone) return { header: lone[1], last: false };

    const bar = TAB_BAR.exec(lines[index]!.trim());

    if (!bar) continue;

    const names = bar[1]!.split(/\s{2,}/);
    const open = names.filter((name) => name.startsWith('☐')).map((name) => name.slice(1).trim());

    return {
      header: open[0],
      last: open.length === 1 && names.some((name) => /Submit$/.test(name)),
    };
  }

  return undefined;
};

export const claudeScreenQuestion = (screen: string): TerminalChatQuestion | undefined => {
  const lines = Bun.stripANSI(
    screen.replace(CURSOR_FORWARD, (_move, count) => ' '.repeat(Number(count || 1))),
  )
    .split('\n')
    .slice(-SCREEN_LINES)
    .map((line) => line.trimEnd());

  const typed = lines.findLastIndex((line) => TYPE_SOMETHING.test(OPTION.exec(line)?.[3] ?? ''));

  if (typed < 0 || !lines.slice(typed + 1).every((line) => TRAILER.test(line))) return undefined;

  const menu = menuOptions(lines, typed);

  if (!menu || Number(OPTION.exec(lines[typed]!)?.[1]) !== menu.options.length + 1)
    return undefined;

  const { text, above } = questionText(lines, menu.start);

  if (!text) return undefined;

  const tab = tabs(lines, above);

  const options = menu.options.map(({ label, description }) => ({
    label,
    ...(description ? { description } : {}),
  }));

  return {
    id: `screen-${createHash('sha256')
      .update(JSON.stringify([text, options]))
      .digest('hex')
      .slice(0, 16)}`,
    submitMode: 'tui-menu',
    ...(tab?.last ? { confirm: true } : {}),
    questions: [
      {
        question: text,
        ...(tab?.header ? { header: tab.header } : {}),
        ...(menu.options.some(({ checkbox }) => checkbox) ? { multiSelect: true } : {}),
        options,
      },
    ],
  };
};
