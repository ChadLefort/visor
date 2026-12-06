import { createHash } from 'node:crypto';

import type {
  TerminalChatQuestion,
  TerminalChatQuestionOption,
} from '@visor/shared/terminal/terminal-chat';

import type { ScreenPart } from './types';

// Claude Code's AskUserQuestion menu as Rex draws it; only one at the very bottom counts, not the scrollback.
const SCREEN_LINES = 120;
const OPTION = /^\s*(?:[❯›>]\s*)?(\d+)\.\s+(?:\[([ ✔✓xX])\]\s+)?(.+?)\s*$/;
const TYPE_SOMETHING = /^type something\.?$/i;

const TRAILER =
  /^\s*(?:(?:❯\s*)?Next|─+|(?:❯\s*)?\d+\.\s+Chat about this|↑.*more lines?|↓.*more lines?|Enter to .*|.*Esc.*|to cancel)?\s*$/;

const TAB_BAR = /^←\s+(.+?)\s+→\s*$/;
const LONE_TAB = /^☐\s+(.+?)\s*$/;
// Rex's VT format draws runs of spaces as cursor moves, which stripping the escapes would drop.
const CURSOR_FORWARD = new RegExp(`${String.fromCharCode(0x1b)}\\[(\\d*)C`, 'g');

type Option = TerminalChatQuestionOption & { checkbox: boolean };

const menuOptions = (lines: readonly string[], end: number) => {
  let start = end - 1;

  while (start >= 0 && OPTION.exec(lines[start] ?? '')?.[1] !== '1') start -= 1;

  if (start < 0) return undefined;

  const options: Option[] = [];

  for (const line of lines.slice(start, end)) {
    const option = OPTION.exec(line);

    if (option) {
      const label = option[3];

      if (Number(option[1]) !== options.length + 1 || label === undefined) return undefined;

      options.push({ label, checkbox: option[2] !== undefined });
    } else if (line.trim()) {
      const last = options.at(-1);

      if (last) last.description = [last.description, line.trim()].filter(Boolean).join(' ');
    }
  }

  return { start, options };
};

const questionText = (lines: readonly string[], before: number) => {
  let index = before - 1;

  while (index >= 0 && !(lines[index] ?? '').trim()) index -= 1;

  const text: string[] = [];

  for (; index >= 0; index -= 1) {
    const trimmed = (lines[index] ?? '').trimStart();

    if (!trimmed.startsWith('│')) break;

    text.unshift(trimmed.replace(/^│\s?/, '').trim());
  }

  return { text: text.join(' ').trim(), above: index };
};

// The tab bar names each question, ☐ until answered, then ✔ Submit, which asks to confirm them all.
const tabs = (lines: readonly string[], above: number) => {
  for (let index = above; index >= Math.max(0, above - 3); index -= 1) {
    const trimmed = (lines[index] ?? '').trim();
    const lone = LONE_TAB.exec(trimmed);

    if (lone) return { header: lone[1], last: false };

    const bar = TAB_BAR.exec(trimmed);

    if (!bar?.[1]) continue;

    const names = bar[1].split(/\s{2,}/);
    const open = names.filter((name) => name.startsWith('☐')).map((name) => name.slice(1).trim());

    return {
      header: open[0],
      last: open.length === 1 && names.some((name) => name.endsWith('Submit')),
    };
  }

  return undefined;
};

const screenLines = (screen: string) =>
  Bun.stripANSI(screen.replace(CURSOR_FORWARD, (_move, count) => ' '.repeat(Number(count || 1))))
    .split('\n')
    .map((line) => line.trimEnd());

export const claudeScreenQuestion = (screen: string): TerminalChatQuestion | undefined => {
  const all = screenLines(screen);
  const lines = all.slice(0, all.findLastIndex((line) => line.trim()) + 1).slice(-SCREEN_LINES);

  const typed = lines.findLastIndex((line) => TYPE_SOMETHING.test(OPTION.exec(line)?.[3] ?? ''));
  const typedLine = lines[typed];

  if (
    typed < 0 ||
    typedLine === undefined ||
    !lines.slice(typed + 1).every((line) => TRAILER.test(line))
  ) {
    return undefined;
  }

  const menu = menuOptions(lines, typed);

  if (!menu || Number(OPTION.exec(typedLine)?.[1]) !== menu.options.length + 1) {
    return undefined;
  }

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

// oxlint-disable-next-line visor/comments
// Claude Code draws its input between two rules, the first line after `❯`. A draft taller than the
// box scrolls inside it, and the top rule then says how many lines are above.
const RULE = /^\s?─{2,}/;
const PROMPT = /^\s?❯\s?/;

export const claudeScreenDraft = (screen: string): string | undefined => {
  if (claudeScreenQuestion(screen)) return undefined;

  const lines = screenLines(screen);
  const bottom = lines.findLastIndex((line) => RULE.test(line));
  const top = lines.slice(0, Math.max(bottom, 0)).findLastIndex((line) => RULE.test(line));
  const box = lines.slice(top + 1, bottom);
  const first = box[0];

  if (top < 0 || first === undefined || !(PROMPT.test(first) || lines[top]?.includes('↑'))) {
    return undefined;
  }

  return box
    .map((line) => line.replace(PROMPT, '').trim())
    .join(' ')
    .trim();
};

// oxlint-disable-next-line visor/comments
// Claude Code draws thinking as `⏺ … · summary` and replies as `⏺ …` as they come, but writes both
// to the transcript only once the next tool call ends.
const BLOCK_START = /^[⏺●]\s+/;
const THOUGHT_START = /^\s*[⏺●]\s+/;
const THOUGHT_END = /\s*·\s*summary$/;
const THOUGHT_LINES = 40;
const TOOL_CALL = /^[⏺●]\s+[\w.:-]+(?: - [^(]+)?\(.*(?:\)|…)$/;
// oxlint-disable-next-line visor/comments
// Its REPL tool draws calls as `[bash] …` rows with no `⏺`, and a background task's notice as
// `⏺ <summary> · 22m 11s`, which the transcript keeps as a note.
const TASK_NOTICE = /^[⏺●]\s+.+\s·\s\d+[hms](?:\s\d+[hms])*$/;
const BLOCK_STOP = /^(?:[⏺●❯>─]|[✢✳✶✻✽]\s| ?\[[^\]\s]+\] |[·*]\s+\S.*…)/;
const TOOL_OUTPUT = /^\s*⎿/;

const screenThought = (lines: readonly string[]) => {
  const end = lines.findLastIndex((line) => THOUGHT_END.test(line));
  const start = lines.slice(0, end + 1).findLastIndex((line) => THOUGHT_START.test(line));

  if (end < 0 || start < 0 || end - start > THOUGHT_LINES) return undefined;

  const thinking = lines
    .slice(start, end + 1)
    .join(' ')
    .replace(THOUGHT_START, '')
    .replace(THOUGHT_END, '')
    .replaceAll(/\s+/g, ' ')
    .trim();

  return thinking ? { at: start, part: { thinking } } : undefined;
};

const blockEnd = (lines: readonly string[], start: number) => {
  let end = start + 1;

  while (end < lines.length && !BLOCK_STOP.test(lines[end] ?? '')) end += 1;

  return end;
};

const screenReply = (lines: readonly string[]) => {
  for (let start = lines.length - 1; start >= 0; start -= 1) {
    const first = lines[start] ?? '';

    if (!BLOCK_START.test(first) || TOOL_CALL.test(first) || TASK_NOTICE.test(first)) continue;

    const end = blockEnd(lines, start);
    const block = lines.slice(start, end);

    if (block.some((line) => TOOL_OUTPUT.test(line) || THOUGHT_END.test(line))) continue;

    const text = [
      first.replace(BLOCK_START, ''),
      ...block.slice(1).map((line) => line.replace(/^ {2}/, '')),
    ]
      .join('\n')
      .trim();

    return text ? { at: start, part: { text } } : undefined;
  }

  return undefined;
};

export const claudeScreenParts = (screen: string): ScreenPart[] => {
  const lines = screenLines(screen);

  return [screenThought(lines), screenReply(lines)]
    .filter((found) => found !== undefined)
    .toSorted((a, b) => a.at - b.at)
    .map(({ part }) => part);
};
