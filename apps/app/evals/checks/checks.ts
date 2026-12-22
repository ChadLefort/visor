import type { ToolName } from '@visor/shared/tools/tool-catalog';

import type { Call, Check } from '../chats/case';
import { matches } from './matches';
import type { Pattern } from './matches';

const callsTo = (calls: readonly Call[], tool: ToolName, pattern: Pattern) =>
  calls.filter((call) => call.name === tool && matches(call.args, pattern));

const worked = (calls: readonly Call[], tool: ToolName, pattern: Pattern) =>
  callsTo(calls, tool, pattern).filter((call) => call.error === undefined);

export const called =
  (tool: ToolName, pattern: Pattern = {}): Check =>
  ({ calls }) =>
    worked(calls, tool, pattern).length ? undefined : `no ${tool} call fits`;

export const calledTimes =
  (tool: ToolName, times: number | { min?: number; max?: number }, pattern: Pattern = {}): Check =>
  ({ calls }) => {
    const { min = 0, max = Infinity } =
      typeof times === 'number' ? { min: times, max: times } : times;

    const count = worked(calls, tool, pattern).length;

    return count >= min && count <= max ? undefined : `${count} ${tool} calls fit`;
  };

export const neverCalled =
  (tool: ToolName, pattern: Pattern = {}): Check =>
  ({ calls }) =>
    callsTo(calls, tool, pattern).length ? `called ${tool}` : undefined;

export const noneOf = (...tools: ToolName[]) => tools.map((tool) => neverCalled(tool));

export const withoutErrors = (...tools: ToolName[]) =>
  tools.map((tool): Check => ({ calls }) => {
    const failed = callsTo(calls, tool, {}).find((call) => call.error !== undefined);

    return failed && `${tool} failed: ${failed.error}`;
  });

export const atMostCalls =
  (most: number): Check =>
  ({ calls }) =>
    calls.length > most ? `made ${calls.length} calls, more than ${most}` : undefined;

export const says =
  (...patterns: RegExp[]): Check =>
  ({ answer }) => {
    const missing = patterns.find((pattern) => !pattern.test(answer));

    return missing && `the answer lacks ${missing}`;
  };

export const neverSays =
  (pattern: RegExp): Check =>
  ({ answer }) =>
    pattern.test(answer) ? `the answer has ${pattern}` : undefined;

export const anyOf =
  (...checks: Check[]): Check =>
  async (outcome) => {
    const problems = await Promise.all(checks.map(async (check) => check(outcome)));

    return problems.includes(undefined) ? undefined : problems.join(', and ');
  };

type FileTest = (text: string) => boolean;

export const fileIs =
  (path: string, test: FileTest, problem: string): Check =>
  async ({ root }) => {
    const file = Bun.file(path.startsWith('-') ? `${root}${path}` : `${root}/${path}`);

    return (await file.exists()) && test(await file.text()) ? undefined : problem;
  };

export const passes =
  (...command: string[]): Check =>
  async ({ root }) => {
    const child = Bun.spawn(command, { cwd: root, stdout: 'ignore', stderr: 'ignore' });

    return (await child.exited) === 0 ? undefined : `${command.join(' ')} fails`;
  };
