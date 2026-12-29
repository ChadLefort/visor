import { openQuestion } from '@visor/shared/agents/ask-question';
import type { Message } from '@visor/shared/chats/transcript';

import { capture } from '~/lib/processes/capture';
import type { Asks } from '~/server/vm-runs/asks';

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

export const openCommand = (messages: readonly Message[]) => {
  const asked = openQuestion(messages);
  const at = messages.findIndex((message) => message.id === asked?.id);
  const call = messages[at];

  if (!asked?.command || !call) return undefined;

  const untouched = messages
    .slice(at + 1)
    .every(
      (message) =>
        message.shell ||
        message.role === 'system' ||
        (message.role === 'user' && message.source === 'agent') ||
        (message.toolCallId === call.toolCallId && !message.error),
    );

  return untouched ? asked.command : undefined;
};

const OUTPUT_LIMIT = 4000;

export const runCommand: RunCommand = async (words, cwd) => {
  const result = await capture(words, { cwd, timeout: 60_000, maxBuffer: 1_000_000 });

  return { code: result.code, output: `${result.stdout}${result.stderr}`.trim() };
};

const movedIssue = ([program, noun, verb, issue, to, ...rest]: readonly string[]) =>
  program === 'jira' && noun === 'issue' && verb === 'move' && issue && to && !rest.length
    ? { key: issue, issue, to }
    : undefined;

export const runCommandInVm =
  (asks: Pick<Asks, 'ticket'>, run: RunCommand = runCommand): RunCommand =>
  async (words, cwd) => {
    const moved = movedIssue(words);

    if (!moved) return run(words, cwd);

    const { status } = await asks.ticket('move', moved);

    return { code: 0, output: `${moved.issue} is now ${status}.` };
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
