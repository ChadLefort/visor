import { createHash } from 'node:crypto';

import type {
  TerminalChatKeyStep,
  TerminalChatQuestion,
  TerminalChatQuestionOption,
} from '@visor/shared/terminal/terminal-chat';

import { ESC, screenText } from '../screen-text';
import type { ScreenApproval } from './types';

const screenLines = (screen: string) =>
  screenText(screen)
    .split('\n')
    .map((line) => line.trimEnd());

// oxlint-disable-next-line visor/comments -- how Claude Code draws its menus
// Claude Code draws what it asks under a rule across the pane, at the very bottom, in place of its
// input box. The box has such rules of its own, so nothing under the last one reads as a menu then.
const DIALOG_TOP = /^(?:─|▔){10,}$/;
const DIALOG_LINES = 120;
const DIALOG_HINT = /\besc to [\w ]+…?$/;
const HINT_LINES = 6;

const dialogOf = (screen: string) => {
  const lines = screenLines(screen);
  const end = lines.findLastIndex((line) => line.trim()) + 1;
  const top = lines.slice(0, end).findLastIndex((line) => DIALOG_TOP.test(line)) + 1;

  if (top === 0 || end - top > DIALOG_LINES) return undefined;

  return { lines: lines.slice(top, end), drawn: screen.split('\n').slice(top, end) };
};

const hinted = (after: readonly string[]) => {
  const shown = after.filter((line) => line.trim());

  return shown.length <= HINT_LINES && DIALOG_HINT.test(shown.join(' '));
};

const OPTION = /^\s*(?:❯\s*)?(\d+)\.\s+(?:\[([ ✔])\]\s+)?(.+?)$/;
const TYPE_SOMETHING = /^type something else$/i;

type Option = TerminalChatQuestionOption & { checkbox: boolean };

const menuOptions = (lines: readonly string[]) => {
  const options: Option[] = [];

  for (const line of lines) {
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

  return options;
};

const LONE_QUESTION = /^\s*Ask · (.+)$/;
const TAB_BAR = /^\s*Ask\s{2,}(.+)$/;
const SHOWN_TAB = new RegExp(`${ESC}\\[7m([^${ESC}]+)`);

// oxlint-disable-next-line visor/comments -- how Claude Code draws several questions
// Several questions share a bar of tabs, ✔ once answered and the one shown in reverse, and end on a review.
const tabOf = (line: string, drawn: string) => {
  const lone = LONE_QUESTION.exec(line);

  if (lone) return { header: lone[1], last: false };

  const bar = TAB_BAR.exec(line);

  if (!bar?.[1]) return undefined;

  const names = bar[1].trim().split(/\s{2,}/);
  const shown = SHOWN_TAB.exec(drawn)?.[1]?.trim();
  const index = shown === undefined ? -1 : names.indexOf(shown);
  const answered = names.slice(0, Math.max(index, 0)).every((name) => name.endsWith('✔'));

  return {
    header: shown?.replace(/\s*✔$/, ''),
    last: index >= 0 && index === names.length - 2 && answered,
  };
};

export const claudeScreenQuestion = (screen: string): TerminalChatQuestion | undefined => {
  const dialog = dialogOf(screen);

  if (!dialog) return undefined;

  const { lines, drawn } = dialog;
  const own = lines.findLastIndex((line) => TYPE_SOMETHING.test(OPTION.exec(line)?.[3] ?? ''));
  const first = lines.findIndex((line) => OPTION.exec(line)?.[1] === '1');

  if (own < 0 || first < 0 || !hinted(lines.slice(own + 1))) return undefined;

  const menu = menuOptions(lines.slice(first, own));
  const tab = tabOf(lines[0] ?? '', drawn[0] ?? '');

  if (!menu?.length || !tab) return undefined;

  const text = lines
    .slice(1, first)
    .map((line) => line.replace(/^\s*│/, '').trim())
    .filter(Boolean)
    .join(' ');

  if (!text) return undefined;

  const options = menu.map(({ label, description }) => ({
    label,
    ...(description ? { description } : {}),
  }));

  return {
    id: `screen-${createHash('sha256')
      .update(JSON.stringify([text, options]))
      .digest('hex')
      .slice(0, 16)}`,
    submitMode: 'tui-menu',
    ...(tab.last ? { confirm: true } : {}),
    questions: [
      {
        question: text,
        ...(tab.header ? { header: tab.header } : {}),
        ...(menu.some(({ checkbox }) => checkbox) ? { multiSelect: true } : {}),
        options,
      },
    ],
  };
};

const CURSOR = /^\s*❯\s+/;
const FIRST_CHOICE = /^\s*(?:❯\s+)?1\.\s/;
const NUMBER = /^\d+\.\s+/;
const YES = /^(?:Yes|Submit answers)\b/;
const DIVIDER = /^\s*(?:╌|─){10,}$/;
const SCROLL_ARROW = /^\s*[↑↓]$/;

// oxlint-disable-next-line visor/comments -- how Claude Code draws its approvals
// Approvals number their choices and wrap long ones, while the folder trust prompt has one a line.
const choicesOf = (lines: readonly string[]) => {
  const cursor = lines.findLastIndex((line) => CURSOR.test(line));

  if (cursor < 0) return undefined;

  const numbered = NUMBER.test((lines[cursor] ?? '').replace(CURSOR, ''));
  const above = lines.slice(0, cursor + 1);

  const start = numbered
    ? above.findLastIndex((line) => FIRST_CHOICE.test(line))
    : above.findLastIndex((line) => !line.trim()) + 1;

  const length = lines.slice(start).findIndex((line) => !line.trim());

  if (start < 0 || length < 0 || !hinted(lines.slice(start + length))) return undefined;

  const choices = lines
    .slice(start, start + length)
    .map((line) => ({ label: line.replace(CURSOR, '').trim(), focused: CURSOR.test(line) }))
    .filter(({ label }) => !numbered || NUMBER.test(label));

  return {
    start,
    labels: choices.map(({ label }) => label.replace(NUMBER, '')),
    focused: choices.findIndex(({ focused }) => focused),
  };
};

const allowSteps = (labels: readonly string[], focused: number) => {
  const yes = labels.findIndex((label) => YES.test(label));

  if (yes < 0) return undefined;

  // oxlint-disable-next-line visor/comments -- how Claude Code moves in a menu
  // The menu goes round, so Down reaches a choice above the cursor too.
  const moves = (yes - focused + labels.length) % labels.length;

  return [
    ...Array.from({ length: moves }, (): TerminalChatKeyStep => ({ kind: 'key', key: 'down' })),
    { kind: 'key', key: 'enter' } satisfies TerminalChatKeyStep,
  ];
};

const block = (lines: readonly string[]) => {
  const indent = Math.min(...lines.filter(Boolean).map((line) => line.search(/\S/)));

  return lines
    .map((line) => line.slice(indent))
    .join('\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();
};

export const claudeScreenApproval = (screen: string): ScreenApproval | undefined => {
  const lines = dialogOf(screen)?.lines;
  const choices = lines && choicesOf(lines);

  if (!choices || claudeScreenQuestion(screen)) return undefined;

  const [heading = '', ...body] = lines.slice(0, choices.start);
  // oxlint-disable-next-line visor/comments -- how Claude Code draws a heading
  // Its own hint sits at the end of the heading's line.
  const name = heading.trim().split(/\s{3,}/)[0] ?? '';
  const review = TAB_BAR.test(heading);
  const dividers = body.flatMap((line, index) => (DIVIDER.test(line) ? [index] : []));
  const [from, to] = [dividers[0], dividers.at(-1)];
  const framed = from !== undefined && to !== undefined && to > from;

  const detail = block(
    (framed ? body.slice(from + 1, to) : body).filter((line) => !SCROLL_ARROW.test(line)),
  );

  const allow = allowSteps(choices.labels, choices.focused);

  return {
    name: review ? 'Submit your answers?' : name.replace(' · ', ' '),
    ...(detail ? { detail } : {}),
    ...(allow ? { allow } : {}),
  };
};

// oxlint-disable-next-line visor/comments
// Mid-conversation, `/effort <level>` asks "Change effort level?" since the new level re-reads the
// cached history. Its "Yes, switch to <level>" has focus.
const EFFORT_CONFIRM_TITLE = 'Change effort level?';
const EFFORT_CONFIRM_YES = /Yes, switch to \S+/;
const EFFORT_CONFIRM_LINES = 30;

export const claudeEffortConfirmShown = (screen: string) => {
  const all = screenLines(screen);

  const lines = all
    .slice(0, all.findLastIndex((line) => line.trim()) + 1)
    .slice(-EFFORT_CONFIRM_LINES);

  const title = lines.findLastIndex((line) => line.includes(EFFORT_CONFIRM_TITLE));

  return title >= 0 && lines.slice(title + 1).some((line) => EFFORT_CONFIRM_YES.test(line));
};

// oxlint-disable-next-line visor/comments -- how Claude Code draws its input box
// Claude Code draws its input between two rules, the first line after `❯`, or `!` for a shell
// command. A draft taller than the box scrolls inside it, and the top rule then says how many lines
// are above.
const RULE = /^\s?─{2,}/;
const PROMPT = /^\s?[❯!]\s?/;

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
