import { callAction, toolInfo } from '@visor/shared/tools/tool-catalog';
import type { Message } from '@visor/shared/types';

// oxlint-disable-next-line visor/comments
// A result carries no arguments, so the action that makes it an attachment comes from its call's.
export const callArguments = (messages: readonly Message[]) =>
  new Map(
    messages.flatMap((message) =>
      message.toolPhase === 'call' && message.toolCallId
        ? [[message.toolCallId, message.toolArguments] as const]
        : [],
    ),
  );

export const finishedAttachment = (message: Message, callArguments = message.toolArguments) => {
  const info = toolInfo(message.toolName ?? '');
  const action = info?.attachmentActions && callAction(callArguments);

  return (
    Boolean(info?.attachment || (action && info?.attachmentActions?.includes(action))) &&
    message.toolPhase === 'result' &&
    !message.error
  );
};

export type SubjectParts = { lead: string; strong: string; rest: string };

export const commandParts = (command: string): SubjectParts => {
  const match = /^((?:\w+=\S*\s+)*)(\S+)(.*)$/su.exec(command);

  return match
    ? { lead: match[1] ?? '', strong: match[2] ?? '', rest: match[3] ?? '' }
    : { lead: '', strong: '', rest: command };
};

export const pathParts = (path: string): SubjectParts => {
  const name = path.lastIndexOf('/') + 1;

  return { lead: path.slice(0, name), strong: path.slice(name), rest: '' };
};

const LEADING_CD = /^\s*cd\s+("[^"]+"|'[^']+'|[^\s;&]+)\s*(?:&&|;|\n)\s*/;

/** A command without its leading `cd`, which would make every row in a run read the same. */
export const splitCommand = (command: string) => {
  const match = LEADING_CD.exec(command);
  const rest = match ? command.slice(match[0].length).trim() : '';

  if (!match?.[1] || !rest) return { text: command.trim() };

  return { folder: match[1].replaceAll(/^["']|["']$/g, ''), text: rest };
};

const DIAGNOSTICS = /\s*<harness>\n([\s\S]*?)\n<\/harness>\s*$/;

/** A tool's output without the block the harness adds for the model, like "Showing lines 1-50". */
export const splitDiagnostics = (text: string) => {
  const match = DIAGNOSTICS.exec(text);

  if (!match) return { text, notices: [] };

  return {
    text: text.slice(0, match.index),
    notices: (match[1] ?? '').split('\n').map((line) => line.replace(/^\[\w+\]\s*/, '')),
  };
};

const TRAILER = /^(?:command exited with code \d+|\[.*\])$/i;

export const failureLine = (text: string) =>
  text
    .slice(-2000)
    .split('\n')
    .map((line) => line.trim())
    .findLast((line) => line && !TRAILER.test(line)) ?? 'Failed';

type LineChange = { before: string; after: string };

const countChange = ({ before, after }: LineChange) => {
  const removed = before.split('\n');
  const added = after.split('\n');
  let start = 0;
  let end = 0;

  while (start < removed.length && start < added.length && removed[start] === added[start]) start++;

  while (
    end < removed.length - start &&
    end < added.length - start &&
    removed.at(-1 - end) === added.at(-1 - end)
  ) {
    end++;
  }

  return { added: added.length - start - end, removed: removed.length - start - end };
};

export const editStats = (changes: LineChange[]) => {
  const counts = changes.map(countChange);

  return {
    added: counts.reduce((total, count) => total + count.added, 0),
    removed: counts.reduce((total, count) => total + count.removed, 0),
  };
};

const fieldText = (value: unknown) => {
  if (typeof value === 'string') return value;

  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value.join(', ');
  }

  return typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : JSON.stringify(value);
};

export type InputField = { name: string; value: string };

export const inputFields = (fields: Record<string, unknown>, subject: string): InputField[] =>
  Object.entries(fields).flatMap(([name, value]) => {
    if (value === null || value === undefined || value === '' || value === subject) return [];

    return [{ name: name.replaceAll('_', ' '), value: fieldText(value) }];
  });
