import type { ToolExecutionResult } from '@earendil-works/pi-durable';
import { parse } from 'unbash';
import type { AndOr, SyntaxNode } from 'unbash';
import * as z from 'zod/mini';

const ANSWERS: Record<string, string> = {
  grep: 'found nothing',
  egrep: 'found nothing',
  fgrep: 'found nothing',
  rg: 'found nothing',
  diff: 'found differences',
  cmp: 'found differences',
  test: 'was false',
  '[': 'was false',
};

const QUIET = new Set(['cd', 'echo', 'printf']);

const nameOf = (node: SyntaxNode | undefined) =>
  node?.type === 'Command' ? node.name?.value.split('/').at(-1) : undefined;

// oxlint-disable-next-line visor/comments -- in `a && grep b` the shell's exit code 1 could be a's
const decidesAlone = ({ commands, operators }: AndOr) =>
  operators.every((operator) => operator === '&&') &&
  commands.slice(0, -1).every((step) => QUIET.has(nameOf(step) ?? ''));

// oxlint-disable-next-line visor/comments -- the shell's own ways to stop or change what a failure does
// After these the exit code 1 could be an earlier command's.
const ENDS_EARLY = /\b(?:exec|exit|return|set|trap)\b/;

const decider = (script: string) => {
  const statement = parse(script).commands.at(-1);

  if (!statement || statement.background || ENDS_EARLY.test(script.slice(0, statement.pos))) {
    return undefined;
  }

  let last: SyntaxNode | undefined = statement.command;

  if (last?.type === 'AndOr') last = decidesAlone(last) ? last.commands.at(-1) : undefined;

  if (last?.type === 'Pipeline') last = last.prefixes.length ? undefined : last.commands.at(-1);

  return nameOf(last);
};

const ExitSchema = z.object({ exitCode: z.number(), output: z.string() });

export const asAnswer = (command: string, result: ToolExecutionResult): ToolExecutionResult => {
  const exit = ExitSchema.safeParse(result.structuredOutput).data;

  if (!result.isError || exit?.exitCode !== 1 || /\bcd: /.test(exit.output)) {
    return result;
  }

  const name = decider(command) ?? '';
  const answer = ANSWERS[name];

  return answer
    ? {
        ...result,
        isError: false,
        diagnostics: [
          { severity: 'info', code: 'exit_code', message: `Exit code 1: ${name} ${answer}.` },
        ],
      }
    : result;
};
