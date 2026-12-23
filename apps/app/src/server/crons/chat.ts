import { CronContextSchema } from '@visor/shared/crons/crons';
import type { CronContext } from '@visor/shared/crons/crons';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { parseRequest } from '@visor/shared/responses';
import { runsInVm } from '@visor/shared/vms/vm-models';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { dailyTitle } from '~/server/chats/daily';
import type { ChatTurn } from '~/server/chats/turn';
import { pendingQuestion } from '~/server/chats/turn-end';
import type { DiscordHome } from '~/server/discord/reply-task';
import type { UnattendedAgent } from '~/server/models/unattended-model';
import { linkedSourceNote } from '~/server/planning/content';
import { requireProject } from '~/server/repositories/repositories';
import { describeFailure, fenced } from '~/server/scripts/scripts';
import type { Scripts } from '~/server/scripts/scripts';
import { localDay } from '~/server/time/local-day';
import type { VmCronRuns } from '~/server/vm-visors/cron-runs';

import { hasCronContext } from './documents';
import type { StoredCron } from './documents';
import type { CronRunChats, NextCronRun } from './run-chats';
import { AWAITING_ANSWER, OVERLAP } from './task';
import type { StartCronChat } from './task';

// Nobody watches a scheduled run live, so the chat says where it came from and how to finish.
const runNote = (name: string, follow?: boolean) =>
  `${follow ? `The "${name}" cron sent this message` : `This chat was started by the "${name}" cron`}. Nobody is watching it live, so finish with the result as your final reply.`;

type ScriptRun = Awaited<ReturnType<Scripts['run']>>;

// Like a Hermes pre-run script: its output comes first, and a failure is the model's to report.
const scriptContext = (name: string, result: ScriptRun, timeoutMinutes?: number) => {
  if (result.exitCode === 0 && !result.timedOut) {
    return `${name} ran just before this chat. Its output is current; use it before reaching for tools.\n\n${fenced(result.stdout)}`;
  }

  const output = (result.stderr.trim() || result.stdout).trim();

  return `${describeFailure(name, result, timeoutMinutes)} just before this chat. Say so in your reply.${output ? `\n\n${fenced(output)}` : ''}`;
};

const runScript = (
  scripts: Scripts,
  name: string,
  timeoutMinutes: number | undefined,
  { at, signal, manual }: Parameters<StartCronChat>[2],
) =>
  scripts
    .run(name, {
      timeoutMs: timeoutMinutes === undefined ? undefined : timeoutMinutes * 60_000,
      signal,
      // A script that gates its own runs can let Run now through.
      env: { VISOR_CRON_AT: at, ...(manual ? { VISOR_CRON_MANUAL: '1' } : {}) },
    })
    .catch((error: unknown): ScriptRun => {
      // A cron switched off, edited or deleted mid-script cancels the run, not just the script.
      if (signal?.aborted) throw error;

      return {
        exitCode: null,
        stdout: '',
        stderr: error instanceof Error ? error.message : String(error),
        timedOut: false,
      };
    });

export type ResolveCronContext = (
  context: CronContext,
  owner: OwnerPrincipal,
  options: { signal?: AbortSignal },
) => Promise<{ status: 'ready'; text: string } | { status: 'skip'; reason: string }>;

type CronChatOptions = {
  here: CronRunChats;
  inVms: () => VmCronRuns;
  defaultAgent: () => Promise<AgentSettings>;
  projects: () => Promise<string[]>;
  scripts: Scripts;
  agent: UnattendedAgent;
  resolveContext: ResolveCronContext;
  readTurn: (chat: string) => Promise<ChatTurn>;
  deliver: (chat: string, home: DiscordHome & { after?: string }) => Promise<void> | undefined;
};

const resolveLinkedContext = async (
  cron: StoredCron,
  resolve: ResolveCronContext,
  signal?: AbortSignal,
) => {
  if (!cron.context || !hasCronContext(cron.context)) return { status: 'ready' as const, text: '' };

  const resolved = await resolve(cron.context, cron.owner, { signal });

  signal?.throwIfAborted();

  if (resolved.status === 'ready') return resolved;

  return {
    status: 'skipped' as const,
    reason: resolved.reason.slice(0, 500) || 'Linked context is unavailable.',
  };
};

const chooseAgent = async (options: CronChatOptions, cron: StoredCron, continuing: boolean) => {
  if (continuing) return { agent: undefined, note: undefined };

  if (cron.inVm) {
    const agent = cron.model ?? (await options.defaultAgent());
    const itsOwn = !cron.model && !runsInVm(agent);

    return {
      agent: itsOwn ? undefined : { ...agent, fast: cron.fast === true },
      note: undefined,
    };
  }

  const { agent, note } = await options.agent(
    { source: `cron:${cron.id}`, label: cron.name, view: 'cron' },
    cron.model,
    cron.fast === true,
  );

  return { agent: cron.model || cron.fast ? agent : undefined, note };
};

const prepareCronChat = async (
  options: CronChatOptions,
  cron: StoredCron,
  { at, signal, manual, follow }: Parameters<StartCronChat>[2],
  continuing: boolean,
) => {
  signal?.throwIfAborted();

  const linked = await resolveLinkedContext(cron, options.resolveContext, signal);

  signal?.throwIfAborted();

  if (linked.status === 'skipped') return linked;

  if (cron.project) requireProject(await options.projects(), cron.project);

  const script = cron.script
    ? await runScript(options.scripts, cron.script, cron.scriptTimeoutMinutes, {
        at,
        signal,
        manual,
      })
    : undefined;

  signal?.throwIfAborted();

  // A script that prints nothing is saying there's nothing to do this time.
  if (script?.exitCode === 0 && !script.timedOut && !script.stdout.trim()) {
    return { status: 'skipped' as const };
  }

  const { agent, note } = await chooseAgent(options, cron, continuing);

  signal?.throwIfAborted();

  const parts = [
    ...(note ? [note] : []),
    ...(cron.script && script
      ? [scriptContext(cron.script, script, cron.scriptTimeoutMinutes)]
      : []),
    cron.prompt,
    ...(linked.text ? [linkedSourceNote(linked.text)] : []),
  ];

  // The run note is the model's alone; the chat shows the prompt and what it ran with.
  return {
    status: 'ready' as const,
    description: parts.join('\n\n'),
    asides: [runNote(cron.name, follow)],
    agent,
  };
};

type Prepared = Extract<Awaited<ReturnType<typeof prepareCronChat>>, { status: 'ready' }>;

type Target = { cron: StoredCron; chat: string; run: Parameters<StartCronChat>[2] };

const ownersPrompt = (cron: StoredCron) =>
  cron.unaskedPrompt ? {} : { ownersPrompt: true as const };

// The chat the cron continues takes the run as its next turn, on the model it already has. One
// that was asking the owner something stays out, so the question isn't archived away.
const continueChat = async (
  options: CronChatOptions,
  { cron, chat, run }: Target,
  { description, asides }: Prepared,
  asking: boolean,
) => {
  const next: NextCronRun = {
    chat,
    id: `cron:${cron.id}:${run.at}`,
    description,
    asides,
    archives: !cron.keepFinishedRuns && !asking,
    ...ownersPrompt(cron),
  };

  const vms = options.inVms();

  await ((await vms.holds(chat)) ? vms.send(next) : options.here.send(next));
};

const startChat = async (
  options: CronChatOptions,
  { cron, chat, run }: Target,
  { description, asides, agent }: Prepared,
) => {
  const next = {
    chat,
    title:
      cron.reuseChat === 'today'
        ? dailyTitle(cron.name, localDay(Date.parse(run.at), cron.timeZone))
        : cron.name,
    description,
    asides,
    archives: !cron.keepFinishedRuns,
    ...ownersPrompt(cron),
    ...(cron.project ? { project: cron.project } : {}),
    ...(agent ? { agent } : {}),
  };

  if (cron.inVm) {
    return options.inVms().start({ ...next, prompt: cron.prompt }, cron.owner, run.signal);
  }

  return options.here.start(
    {
      ...next,
      ...(cron.context
        ? {
            planningSources: {
              ...(cron.context.todoIds === undefined ? {} : { todoIds: cron.context.todoIds }),
              ...(cron.context.eventIds === undefined ? {} : { eventIds: cron.context.eventIds }),
            },
          }
        : {}),
    },
    cron.owner,
  );
};

const deliver = async (
  options: CronChatOptions,
  { cron, chat }: Target,
  after?: string,
): ReturnType<StartCronChat> => {
  if (!cron.discord) return { status: 'started' };

  // A run still counts when Discord can't take its reply; the chat has it either way.
  try {
    await options.deliver(chat, {
      title: cron.name,
      dm: Boolean(cron.discordDm),
      ...(after ? { after } : {}),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    return { status: 'started', error: `Discord won't post this run: ${reason}`.slice(0, 500) };
  }

  return { status: 'started' };
};

export const createCronChatStarter =
  (options: CronChatOptions): StartCronChat =>
  async (input, chat, run) => {
    const cron = {
      ...input,
      context:
        input.context === undefined ? undefined : parseRequest(CronContextSchema, input.context),
    };

    const target = { cron, chat, run };

    if (!run.follow && (await options.inVms().holds(chat))) {
      await options.inVms().started(chat, run.signal);

      return deliver(options, target);
    }

    // A scheduled run waits its turn the way overlapping scripts do; Run now queues behind it.
    const turn = run.follow ? await options.readTurn(chat) : undefined;

    const asking = Boolean(turn && (pendingQuestion(turn.messages) ?? turn.waits));

    if (turn?.status === 'running' && !run.manual) return { status: 'skipped', reason: OVERLAP };

    // Its message would read as the owner's answer; Run now is the owner's call.
    if (asking && !run.manual) return { status: 'skipped', reason: AWAITING_ANSWER };

    const prepared = await prepareCronChat(options, cron, run, Boolean(turn));

    run.signal?.throwIfAborted();

    if (prepared.status === 'skipped') return prepared;

    await (turn
      ? continueChat(options, target, prepared, asking)
      : startChat(options, target, prepared));

    return deliver(options, target, turn?.messages.at(-1)?.id);
  };
