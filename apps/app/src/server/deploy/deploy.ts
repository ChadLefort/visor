import {
  type DeployEvent,
  type DeployJsonEvent,
  DeployJsonEventSchema,
  type DeployJsonRequest,
  type DeployOptions,
  type DeployPlan,
  type DeployRun,
  type DeploySelection,
} from '@visor/shared/deploy';

import { killWithGrace } from '~/lib/process-termination.server';
import { cliExecutable } from '~/server/cli/executable';

export class DeployError extends Error {}

/** Sends one request to `visor deploy-json` and hands over each JSON line it answers with. */
export type DeployJson = (
  request: DeployJsonRequest,
  onLine: (line: unknown) => void,
  signal?: AbortSignal,
) => Promise<void>;

// Each answer is a line of JSON; more than this is never a deploy.
const LINE_LIMIT = 256 * 1024;

// A machine interface must answer with JSON.
const parseLine = (line: string, command: string) => {
  try {
    return JSON.parse(line) as unknown;
  } catch (error) {
    throw new DeployError(
      `${command} did not answer in JSON. In a checkout, run bun run cli:build.`,
      { cause: error },
    );
  }
};

// How long visor has to stop after SIGTERM before it's killed.
const KILL_GRACE = 5000;

const readLines = async (
  reader: ReadableStreamDefaultReader<string>,
  command: string,
  onLine: (line: unknown) => void,
) => {
  let buffered = '';

  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    buffered += read.value;

    if (buffered.length > LINE_LIMIT)
      throw new DeployError('visor answered with more than a deploy needs.');

    const lines = buffered.split('\n');

    buffered = lines.pop() ?? '';

    for (const line of lines) if (line.trim()) onLine(parseLine(line, command));
  }

  if (buffered.trim()) onLine(parseLine(buffered, command));
};

/** Tests pass a stand-in; Visor always runs its own build. */
export const deployJson =
  (find: () => string | null = () => cliExecutable()): DeployJson =>
  async (request, onLine, signal) => {
    const command = find();

    if (!command) throw new DeployError('visor isn’t installed.');

    // Bun.spawn would otherwise use the environment Visor started with, before the owner's loaded.
    const child = Bun.spawn([command, 'deploy-json'], {
      env: process.env,
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'ignore',
      signal,
    });

    void child.stdin.write(JSON.stringify(request));
    void child.stdin.end();

    const reader = child.stdout.pipeThrough(new TextDecoderStream()).getReader();

    try {
      await readLines(reader, command, onLine);
    } catch (error) {
      // visor is stopped before anyone hears of the failure, so a deploy it was still sending
      // can't overlap the next one.
      await reader
        .cancel()
        .catch(
          () =>
            /* The reader may already be closed; the child still needs to be stopped. */ undefined,
        );

      const killed = killWithGrace((signal) => child.kill(signal), KILL_GRACE);

      await child.exited.finally(() => clearTimeout(killed));
      throw error;
    }

    await child.exited;
  };

type Answer<T extends DeployJsonEvent['type']> = Extract<DeployJsonEvent, { type: T }>;

const answers = <T extends DeployJsonEvent['type']>(
  line: DeployJsonEvent,
  type: T,
): line is Answer<T> => line.type === type;

// A request answered with one line of the type asked for, or visor's reason it couldn't.
const single = async <T extends 'options' | 'plan' | 'runs'>(
  run: DeployJson,
  request: DeployJsonRequest & { action: T },
  signal?: AbortSignal,
) => {
  const lines: unknown[] = [];

  await run(request, (line) => lines.push(line), signal);

  const parsed = DeployJsonEventSchema.safeParse(lines[0]);

  if (parsed.success && parsed.data.type === 'error') throw new DeployError(parsed.data.message);

  if (!parsed.success || !answers(parsed.data, request.action))
    throw new DeployError('visor didn’t answer.');

  return parsed.data;
};

const SELECTION = (selection: DeploySelection) => ({
  version: 1 as const,
  groups: selection.groups.map(({ tag, apps }) => ({ tag, apps })),
  envs: selection.envs,
});

// Lines Visor can't read, like a status newer than this build knows, are left out rather than guessed.
const eventOf = (value: unknown): DeployEvent | undefined => {
  const parsed = DeployJsonEventSchema.safeParse(value);

  if (!parsed.success) return undefined;

  const line = parsed.data;

  if (line.type === 'error') return { type: 'error', message: line.message };

  return line.type === 'result' || line.type === 'done' ? line : undefined;
};

export const DEPLOY_BUSY =
  'A deploy is already going out, from this page or another. Recent deploys shows it once it’s done.';

/**
 * Deploys through visor, which owns the targets, plans them and starts their workflows as the owner.
 * `available` is whether the CLI offers them.
 */
export const createDeploy = (run: DeployJson, available: () => Promise<boolean>) => {
  // One deploy at a time for the whole backend, so a reload or a second device can't send the
  // same plan again while visor is still starting its workflows.
  let dispatching = false;

  return {
    status: async () => ({ available: await available() }),
    busy: () => dispatching,
    options: async (signal?: AbortSignal): Promise<DeployOptions> => {
      const { type: _type, ...options } = await single(
        run,
        { version: 1, action: 'options' },
        signal,
      );

      return options;
    },
    runs: async (signal?: AbortSignal): Promise<DeployRun[]> =>
      (await single(run, { version: 1, action: 'runs' }, signal)).runs,
    plan: async (selection: DeploySelection, signal?: AbortSignal): Promise<DeployPlan> => {
      const { type: _type, ...plan } = await single(
        run,
        { ...SELECTION(selection), action: 'plan' },
        signal,
      );

      return plan;
    },
    /**
     * Starts every workflow in the plan, in visor's order, telling `onEvent` about each. It isn't tied
     * to the request, so a page that closes midway doesn't leave half a deploy.
     */
    dispatch: async (selection: DeploySelection, onEvent: (event: DeployEvent) => void) => {
      if (dispatching) throw new DeployError(DEPLOY_BUSY);

      dispatching = true;

      let finished = false;

      try {
        await run({ ...SELECTION(selection), action: 'dispatch', confirm: true }, (line) => {
          const event = eventOf(line);

          if (!event) return;

          finished ||= event.type !== 'result';
          onEvent(event);
        });
      } finally {
        dispatching = false;
      }

      if (!finished) onEvent({ type: 'error', message: 'visor stopped before it finished.' });
    },
  };
};
