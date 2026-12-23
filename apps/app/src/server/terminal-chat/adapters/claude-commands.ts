import type { Message } from '@visor/shared/chats/transcript';

import { cleanUserText, COMMAND_ARGS_TAG, COMMAND_NAME_TAG, LOCAL_STDOUT_TAG } from '../normalize';
import { recordModel, recordThinkingLevel } from './shared';
import type { TranscriptParseState } from './shared';

const SET_MODEL_PATTERN = /Set model to\s+([^\n]+)/i;
const BASH_INPUT = /^<bash-input>([\s\S]*)<\/bash-input>$/;
const BASH_OUTPUT = /^<bash-stdout>([\s\S]*)<\/bash-stdout><bash-stderr>([\s\S]*)<\/bash-stderr>$/;

export const recordClaudeModel = (
  model: string,
  timestamp: unknown,
  state: TranscriptParseState,
) => {
  const trimmed = model.trim();

  if (!trimmed || trimmed === '<synthetic>') return;

  recordModel(state, trimmed, timestamp);
};

const stdoutOf = (rawText: string) =>
  Bun.stripANSI(LOCAL_STDOUT_TAG.exec(rawText)?.[1] ?? '').trim();

// oxlint-disable-next-line visor/comments -- how Claude Code answers /effort
// `/effort` answers in the transcript like `Set effort level to xhigh (saved as your default…)`,
// `Effort 'max' exceeds the cap for … set to 'xhigh' instead…` or, turned down at its confirmation,
// `Kept effort level as high`.
const SET_EFFORT_PATTERN =
  /^(?:Set effort level to (\w+)|Kept effort level as (\w+)|Effort '\w+' exceeds the cap .*? set to '(\w+)' instead)/;

const switchedEffort = (rawText: string) => {
  const set = SET_EFFORT_PATTERN.exec(stdoutOf(rawText));

  return set ? (set[1] ?? set[2] ?? set[3]) : undefined;
};

const switchedModel = (rawText: string): string | undefined => {
  const set = SET_MODEL_PATTERN.exec(stdoutOf(rawText));

  if (set?.[1]) {
    const target = set[1].replaceAll('`', '').trim().replace(/\.$/, '');
    const paren = /\(([^()]+)\)\s*$/.exec(target);

    return (paren?.[1] ?? target).trim() || undefined;
  }

  if (COMMAND_NAME_TAG.exec(rawText)?.[1]?.trim().toLowerCase() === '/model') {
    return COMMAND_ARGS_TAG.exec(rawText)?.[1]?.trim() || undefined;
  }

  return undefined;
};

export const recordClaudeSettings = (
  rawText: string,
  timestamp: unknown,
  state: TranscriptParseState,
) => {
  const model = switchedModel(rawText);

  if (model) recordClaudeModel(model, timestamp, state);

  recordThinkingLevel(state, switchedEffort(rawText), timestamp);
};

const timeOf = (timestamp: unknown) => Date.parse(String(timestamp)) || 0;

type Ran = { id: string; command: string; startedAt: number; output: string; durationMs: number };

const ranCommand = ({ id, command, ...ran }: Ran): Message => ({
  id,
  role: 'user',
  text: command,
  shell: {
    ...ran,
    command,
    requestId: id,
    shared: true,
    truncated: false,
    status: 'done',
    exitCode: null,
  },
});

// oxlint-disable-next-line visor/comments -- how Claude Code records shell commands
/** A `!` command the owner ran in Claude Code, which records it and its output as two of their messages. */
export const recordClaudeBash = (
  rawText: string,
  id: string,
  timestamp: unknown,
  state: TranscriptParseState,
) => {
  const command = BASH_INPUT.exec(rawText)?.[1]?.trim();
  const printed = BASH_OUTPUT.exec(rawText);
  const at = timeOf(timestamp);

  if (command) {
    state.messages.push(ranCommand({ id, command, startedAt: at, output: '', durationMs: 0 }));
  }

  const ran = state.messages.at(-1);

  if (printed && ran?.shell) {
    const { startedAt } = ran.shell;
    const output = printed.slice(1).map((part) => Bun.stripANSI(part).trim());

    state.messages.splice(
      -1,
      1,
      ranCommand({
        id: ran.id,
        command: ran.text,
        startedAt,
        output: output.filter(Boolean).join('\n'),
        durationMs: Math.max(0, at - startedAt),
      }),
    );
  }

  return Boolean(command ?? printed);
};

export const recordClaudeLocalCommand = (
  rawText: string,
  id: string,
  timestamp: unknown,
  state: TranscriptParseState,
) => {
  recordClaudeSettings(rawText, timestamp, state);

  const command = cleanUserText(rawText);
  const answer = stdoutOf(rawText);

  if (command) state.messages.push({ id, role: 'user', text: command });

  if (!answer) return;

  const asked = state.messages.at(-1);

  if (asked?.role === 'user' && asked.text.startsWith('/') && answer.includes('\n')) {
    const ran = { command: asked.text, startedAt: timeOf(timestamp), durationMs: 0 };

    state.messages.splice(-1, 1, ranCommand({ id: asked.id, output: answer, ...ran }));
  } else {
    state.messages.push({ id: `${id}:answer`, role: 'system', text: answer });
  }
};
