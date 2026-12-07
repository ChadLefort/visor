import { createHash } from 'node:crypto';

import type {
  TerminalChatQuestion,
  TerminalChatQuestionOption,
} from '@visor/shared/terminal/terminal-chat';

// Claude Code's AskUserQuestion menu as Rex draws it; only one at the very bottom counts, not the scrollback.
const SCREEN_LINES = 120;
const OPTION = /^\s*(?:[❯›>]\s*)?(\d+)\.\s+(?:\[([ ✔✓xX])\]\s+)?(.+?)\s*$/;
const TYPE_SOMETHING = /^type something\.?$/i;

const TRAILER =
  /^\s*(?:(?:❯\s*)?Next|─+|(?:❯\s*)?\d+\.\s+Chat about this|↑.*more lines?|↓.*more lines?|Enter to .*|.*Esc.*|to cancel)?\s*$/;

const TAB_BAR = /^←\s+(.+?)\s+→\s*$/;
const LONE_TAB = /^☐\s+(.+?)\s*$/;
const ESC = String.fromCharCode(0x1b);
// Rex's VT format draws runs of spaces as cursor moves, which stripping the escapes would drop.
const CURSOR_FORWARD = new RegExp(`${ESC}\\[(\\d*)C`, 'g');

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
// Mid-conversation, `/effort <level>` asks "Change effort level?" since the new level re-reads the
// cached history. Its "Yes, switch to <level>" has focus.
const EFFORT_CONFIRM_TITLE = 'Change effort level?';
const EFFORT_CONFIRM_YES = /Yes, switch to \S+/;
const DIALOG_LINES = 30;

export const claudeEffortConfirmShown = (screen: string) => {
  const all = screenLines(screen);
  const lines = all.slice(0, all.findLastIndex((line) => line.trim()) + 1).slice(-DIALOG_LINES);
  const title = lines.findLastIndex((line) => line.includes(EFFORT_CONFIRM_TITLE));

  return title >= 0 && lines.slice(title + 1).some((line) => EFFORT_CONFIRM_YES.test(line));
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
// Claude Code draws replies as `⏺ …` and the API's summaries of them as `⏺ … · summary` as they come,
// but writes both to the transcript only once the next tool call ends.
const BLOCK_START = /^[⏺●]\s+/;
const SUMMARY_START = /^\s*[⏺●]\s+/;
const SUMMARY_END = /\s*·\s*summary$/;
const SUMMARY_LINES = 40;
const TOOL_CALL = /^[⏺●]\s+[\w.:-]+(?: - [^(]+)?\(.*(?:\)|…)$/;
// oxlint-disable-next-line visor/comments
// Its REPL tool draws calls as `[bash] …` rows with no `⏺`, and a background task's notice as
// `⏺ <summary> · 22m 11s`, which the transcript keeps as a note.
const TASK_NOTICE = /^[⏺●]\s+.+\s·\s\d+[hms](?:\s\d+[hms])*$/;
const BLOCK_STOP = /^(?:[⏺●❯>─]|[✢✳✶✻✽]\s| ?\[[^\]\s]+\] |[·*]\s+\S.*…)/;
const TOOL_OUTPUT = /^\s*⎿/;

// oxlint-disable-next-line visor/comments
// It draws a tool's name in bold just after its `⏺`, and blinks that `⏺` while the tool runs, leaving a
// colored blank in its place, so a row such as `⏺ Advising using Fable 5.2` is a tool in every frame.
const TOOL_ROW = new RegExp(
  `^(?:${ESC}\\[[\\d;]*m)*${ESC}\\[38;[\\d;]*m[⏺● ](?:${ESC}\\[1C| |${ESC}\\[0m)*${ESC}\\[1m`,
);

const toolRows = (screen: string) =>
  new Set(screen.split('\n').flatMap((line, index) => (TOOL_ROW.test(line) ? [index] : [])));

// oxlint-disable-next-line visor/comments
// Its condensed tool calls draw no `⏺` either: a call that runs shows `Running …` over its `⎿` output, and
// finished ones fold into a row such as `Read 2 files, ran 1 shell command · 1 failed`, a paragraph under the reply.
const TOOL_GROUP =
  /^\s*[A-Z][a-z]+(?: for)? \d+ [a-z ]+(?:, [a-z]+(?: for)? \d+ [a-z ]+)*(?: · \d+ failed)?$/;

const screenSummary = (lines: readonly string[]) => {
  const end = lines.findLastIndex((line) => SUMMARY_END.test(line));
  const start = lines.slice(0, end + 1).findLastIndex((line) => SUMMARY_START.test(line));

  if (end < 0 || start < 0 || end - start > SUMMARY_LINES) return undefined;

  const text = lines
    .slice(start, end + 1)
    .join(' ')
    .replace(SUMMARY_START, '')
    .replace(SUMMARY_END, '')
    .replaceAll(/\s+/g, ' ')
    .trim();

  return text ? { at: start, text } : undefined;
};

const blockEnd = (lines: readonly string[], tools: ReadonlySet<number>, start: number) => {
  let end = start + 1;

  while (end < lines.length && !BLOCK_STOP.test(lines[end] ?? '') && !tools.has(end)) end += 1;

  return end;
};

const replyLines = (block: readonly string[]) => {
  const tool = block.findIndex((line) => TOOL_OUTPUT.test(line) || TOOL_GROUP.test(line));

  if (tool < 0) return block;

  const gap = block.slice(0, tool).findLastIndex((line) => !line.trim());

  return gap < 0 ? undefined : block.slice(0, gap);
};

const screenReply = (lines: readonly string[], tools: ReadonlySet<number>) => {
  for (let start = lines.length - 1; start >= 0; start -= 1) {
    const first = lines[start] ?? '';

    if (
      !BLOCK_START.test(first) ||
      tools.has(start) ||
      TOOL_CALL.test(first) ||
      TASK_NOTICE.test(first)
    ) {
      continue;
    }

    const block = replyLines(lines.slice(start, blockEnd(lines, tools, start)));

    if (!block || block.some((line) => SUMMARY_END.test(line))) continue;

    const text = [
      first.replace(BLOCK_START, ''),
      ...block.slice(1).map((line) => line.replace(/^ {2}/, '')),
    ]
      .join('\n')
      .trim();

    return text ? { at: start, text } : undefined;
  }

  return undefined;
};

export const claudeScreenReplies = (screen: string): string[] => {
  const lines = screenLines(screen);

  return [screenSummary(lines), screenReply(lines, toolRows(screen))]
    .filter((found) => found !== undefined)
    .toSorted((a, b) => a.at - b.at)
    .map(({ text }) => text);
};
