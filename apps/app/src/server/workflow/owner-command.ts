import { readAskedQuestion } from '@visor/shared/agents/ask-question';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import type { Message } from '@visor/shared/types';

import { capture } from '~/server/processes/capture';

import { jiraWrites, unreadable } from './command-analysis';
import { parsed } from './shell-execution';

export type RunCommand = (
  words: readonly string[],
  cwd: string,
) => Promise<{ code: number | null; output: string }>;

// oxlint-disable-next-line visor/comments -- jira-cli behavior the owner never sees in the command.
// jira-cli's --template reads a comment or description from a file, which would post whatever the
// file holds rather than what the owner read.
const FILE_OPTION = /^(?:-T|--template)(?:=|$)|^-T./;

const NOT_ASKABLE =
  'Only one plain `jira` command that changes Jira can be asked for: no pipes, redirects, variables, substitutions or --template. Put text that holds backticks or $ in single quotes.';

export const askableCommand = (command: string) => {
  const commands = parsed(command);
  const [only] = commands;

  if (
    !only ||
    commands.length > 1 ||
    unreadable(command) ||
    only.runtime ||
    only.nested.length ||
    only.targets.length ||
    only.words[0] !== 'jira' ||
    jiraWrites(command).length !== 1 ||
    only.words.some((word) => FILE_OPTION.test(word))
  ) {
    throw new Error(NOT_ASKABLE);
  }

  return only.words;
};

const argumentsOf = (call: Message) => {
  try {
    const input: unknown = JSON.parse(call.toolArguments ?? '');

    return input;
  } catch {
    return undefined;
  }
};

export const openCommand = (messages: readonly Message[]) => {
  const at = messages.findLastIndex(
    (message) => message.toolName === TOOL_NAMES.ask_question && message.toolPhase === 'call',
  );

  const call = messages[at];

  if (!call) return undefined;

  const answeredOnlyByReports = messages
    .slice(at + 1)
    .every(
      (message) =>
        message.shell ||
        (message.role === 'user' && message.source === 'agent') ||
        (message.toolCallId === call.toolCallId && !message.error),
    );

  return answeredOnlyByReports ? readAskedQuestion(argumentsOf(call))?.command : undefined;
};

const OUTPUT_LIMIT = 4000;

export const runCommand: RunCommand = async (words, cwd) => {
  const result = await capture(words, { cwd, timeout: 60_000, maxBuffer: 1_000_000 });

  return { code: result.code, output: `${result.stdout}${result.stderr}`.trim() };
};

export const answerAside = async (
  command: string,
  allowed: boolean,
  run: () => Promise<{ code: number | null; output: string }>,
) => {
  if (!allowed) return `(Visor didn't run \`${command}\`: the owner didn't allow it.)`;

  try {
    const { code, output } = await run();
    const shown = output.length > OUTPUT_LIMIT ? `…${output.slice(-OUTPUT_LIMIT)}` : output;

    return `(The owner allowed \`${command}\`, and Visor ran it once. It exited ${code ?? 'without a code'}${shown ? `:\n${shown}` : '.'})`;
  } catch (error) {
    return `(The owner allowed \`${command}\`, but Visor couldn't run it: ${error instanceof Error ? error.message : String(error)})`;
  }
};
