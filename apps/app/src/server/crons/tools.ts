import type { Context } from '@earendil-works/chord/context';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import type { Schema } from '@earendil-works/pi-schema';
import { describeSchedule, describeTime } from '@visor/shared/crons/cron-schedule';
import {
  CRON_DISCORD_TARGETS,
  CRON_ID,
  CRON_SCHEDULE_PROBLEMS,
  CronInputSchema,
  cronScheduleProblem,
  SCRIPT_TIMEOUT_MINUTES,
  TimeZoneSchema,
} from '@visor/shared/crons/crons';
import type { Cron } from '@visor/shared/crons/crons';
import { objectKeys } from '@visor/shared/object-keys';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { TOOL_CATALOG, toolRegistration } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import { isUnattended } from '~/server/automation/gate';
import { personalSection, requirePersonal } from '~/server/chats/capabilities';
import { isCouncilMember } from '~/server/council/access';
import { howToReach } from '~/server/runtime/codemode-guidance';
import { sandboxedConversation } from '~/server/sandbox/tools';
import { refuseExtraFields, requireField } from '~/server/tools/action-fields';
import { textOutput } from '~/server/tools/text-output';
import { readOwnedItem } from '~/server/workflow/documents';
import { wordsFor } from '~/server/workflow/owners-word';

import type { CronActions } from './actions';
import { parseCronEdit, parseCronInput } from './documents';

const WHAT = 'Cron tools';

const REUSE_LINES = {
  today: "today's chat",
  unresolved: 'the latest chat until it is archived',
} as const;

const cronLines = (cron: Cron) => {
  const [last] = cron.runs;
  const scriptMinutes = cron.scriptTimeoutMinutes ?? SCRIPT_TIMEOUT_MINUTES;

  return [
    `${cron.id}: ${cron.name} (${cron.enabled ? 'on' : 'off'})`,
    `  ${describeSchedule(cron.schedule)}, ${cron.timeZone}${cron.nextRunAt && cron.schedule.kind !== 'once' ? `; next ${describeTime(cron.nextRunAt, cron.timeZone)}` : ''}`,
    ...(cron.script
      ? [
          `  script: ${cron.script}`,
          `  script time limit: ${scriptMinutes} ${scriptMinutes === 1 ? 'minute' : 'minutes'}`,
        ]
      : []),
    ...(cron.project ? [`  project: ${cron.project}`] : []),
    ...(cron.inVm ? ['  runs in a VM'] : []),
    ...(cron.discord ? [`  posts to Discord${cron.discordDm ? ' DMs' : ''}`] : []),
    ...(cron.reuseChat ? [`  runs continue: ${REUSE_LINES[cron.reuseChat]}`] : []),
    ...(last
      ? [
          `  last run: ${last.status} on ${describeTime(last.at, cron.timeZone)}${last.error ? ` (${last.error})` : ''}`,
        ]
      : []),
    `  clean runs: ${cron.keepFinishedRuns ? 'stay in the list and notify the owner' : 'archived, no notification'}`,
    `  prompt: ${cron.prompt}`,
  ].join('\n');
};

const ID = z.string().check(z.regex(CRON_ID));

const {
  name,
  prompt,
  schedule,
  timeZone,
  script,
  scriptTimeoutMinutes,
  project,
  reuseChat,
  keepFinishedRuns,
} = CronInputSchema.shape;

const SaveSchema = z.strictObject({
  id: z.optional(ID),
  name: z.optional(name),
  prompt: z.optional(prompt.check(z.describe('What each run asks you to do.'))),
  schedule: z.optional(schedule.check(z.describe('Times are wall-clock times in timeZone.'))),
  timeZone: z.optional(timeZone.check(z.describe('An IANA zone, like America/Chicago.'))),
  script: z
    .nullable(script)
    .check(
      z.describe(
        "A script from the owner's scripts directory that runs first. Its output goes before the prompt, and when it prints nothing the run is skipped.",
      ),
    ),
  scriptTimeoutMinutes: z
    .nullable(scriptTimeoutMinutes)
    .check(
      z.describe(
        `Whole minutes for the cron script. Defaults to ${SCRIPT_TIMEOUT_MINUTES}; null resets it.`,
      ),
    ),
  project: z
    .nullable(project)
    .check(z.describe("A project's directory, so runs work in it instead of a general chat.")),
  discord: z.optional(
    z
      .nullable(z.enum(['channel', 'dm']))
      .check(
        z.describe(
          "Post each run's reply to Discord's home channel or the owner's DMs. It works only when your instructions have a discord section, so don't offer it otherwise.",
        ),
      ),
  ),
  reuseChat: z
    .nullable(reuseChat)
    .check(
      z.describe(
        "Where each run goes: today continues the cron's chat for the day, null starts a new chat, and unresolved continues the latest chat until it's archived. A clean run archives it, so for one lasting chat also set keepFinishedRuns.",
      ),
    ),
  keepFinishedRuns: keepFinishedRuns.check(
    z.describe(
      "true keeps each run's chat in the owner's list and notifies them, as reminders and briefings need. Otherwise a clean run is archived and nobody is notified. A watch shouldn't notify on every check: give it a script that prints nothing until there's news, or leave this off and have the prompt add a todo due now when there is some.",
    ),
  ),
  enabled: z.optional(z.boolean()),
});

type Fields = Omit<z.infer<typeof SaveSchema>, 'id'>;

const CronSchema = z.strictObject({
  action: z.enum(objectKeys(TOOL_CATALOG.cron.actions)),
  ...SaveSchema.shape,
});

type CronArgs = z.infer<typeof CronSchema>;

const FIELDS: Record<CronArgs['action'], ReadonlySet<string>> = {
  list: new Set(),
  save: new Set(objectKeys(SaveSchema.shape)),
  run: new Set(['id']),
  delete: new Set(['id']),
};

const schema = <T extends z.ZodMiniType>(type: T) => z.toJSONSchema(type) as Schema<z.infer<T>>;

const merged = (
  current: Partial<Cron>,
  { discord, script, scriptTimeoutMinutes, project, reuseChat, ...rest }: Fields,
) => ({
  name: current.name,
  prompt: current.prompt,
  schedule: current.schedule,
  timeZone: current.timeZone,
  model: current.model,
  fast: current.fast,
  context: current.context,
  keepFinishedRuns: current.keepFinishedRuns,
  hideScriptOutput: current.hideScriptOutput,
  inVm: current.inVm,
  enabled: current.enabled ?? true,
  script: script === undefined ? current.script : (script ?? undefined),
  scriptTimeoutMinutes:
    scriptTimeoutMinutes === undefined
      ? current.scriptTimeoutMinutes
      : (scriptTimeoutMinutes ?? undefined),
  project: project === undefined ? current.project : (project ?? undefined),
  reuseChat: reuseChat === undefined ? current.reuseChat : (reuseChat ?? undefined),
  ...(discord === undefined
    ? { discord: current.discord, discordDm: current.discordDm }
    : CRON_DISCORD_TARGETS[discord ?? 'off']),
  ...rest,
});

type Act = (
  crons: CronActions,
  args: CronArgs,
  api: ToolExecutionApi,
  context: Context,
) => Promise<string>;

const refuseWrongTimes = ({ schedule: wanted, timeZone: zone }: Fields) => {
  const problem = wanted && cronScheduleProblem(wanted);

  if (problem) throw new Error(CRON_SCHEDULE_PROBLEMS[problem]);

  if (zone && !TimeZoneSchema.safeParse(zone).success) {
    throw new Error('`timeZone` needs an IANA zone, like America/Chicago.');
  }
};

const save: Act = async (crons, { action: _action, id, ...fields }, api, context) => {
  refuseWrongTimes(fields);

  const { owner, item } = await readOwnedItem(api, api.conversationId, context);
  const words = await wordsFor(api, context, owner);
  const caller = { sandboxed: item?.sandboxed === true, ownerReplied: Boolean(words.owner) };

  if (!id) {
    for (const field of ['name', 'prompt', 'schedule', 'timeZone'] as const) {
      requireField(fields[field], 'save', field);
    }

    return cronLines(await crons.createCron(parseCronInput(merged({}, fields)), undefined, caller));
  }

  const current = (await crons.listCrons()).find((cron) => cron.id === id);

  if (!current) throw new Error(`There's no cron ${id}. List them with the list action.`);

  if (fields.enabled !== undefined && Object.keys(fields).length === 1) {
    return cronLines(await crons.setCronEnabled(id, { enabled: fields.enabled }, caller));
  }

  return cronLines(
    await crons.editCron(
      id,
      parseCronEdit({ ...merged(current, fields), revision: current.revision }),
      caller,
    ),
  );
};

const ACTIONS: Record<CronArgs['action'], Act> = {
  list: async (crons) => {
    const found = await crons.listCrons();

    return found.length ? found.map(cronLines).join('\n\n') : 'There are no crons yet.';
  },
  save,
  run: async (crons, args, api, context) => {
    const { item } = await readOwnedItem(api, api.conversationId, context);

    const cron = await crons.runCron(requireField(args.id, 'run', 'id'), {
      sandboxed: item?.sandboxed === true,
      unattended: item ? isUnattended(item) : false,
    });

    const [run] = cron.runs;

    return run
      ? `${cron.name}: ${run.status}${run.chat ? ` in chat ${run.chat}` : ''}${run.error ? ` (${run.error})` : ''}`
      : `Ran ${cron.name}.`;
  },
  delete: async (crons, args, api, context) => {
    const id = requireField(args.id, 'delete', 'id');

    await crons.deleteCron(id, { sandboxed: await sandboxedConversation(api, context) });

    return `Deleted ${id}.`;
  },
};

const DESCRIPTION = [
  "Keep the owner's crons: chats Visor starts on a schedule, like a repeating reminder. Pick what to do with `action`.",
  '`list` lists them with their ids, schedules, scripts, last runs and prompts.',
  '`save` makes a cron, or changes the one with `id`. A new cron needs `name`, `prompt`, `schedule` and `timeZone` and starts on unless `enabled` is false; an edit changes only the fields given. Turn a cron off with `enabled` false. To only remind the owner once, add a todo with `dueAt` instead: it notifies them without running a model. Say what you set up and when it next runs.',
  '`run` runs the cron with `id` once now without changing its schedule, in a new chat unless the cron continues an earlier one. A run whose script prints nothing is skipped. From a chat the owner started it runs even while automatic runs are paused; from a cron or heartbeat chat, or one they started, it is held like a scheduled run.',
  '`delete` deletes the cron with `id` for good. The chats its runs started stay. To pause one instead, save it with `enabled` false.',
].join(' ');

const cronTool = (crons: CronActions) =>
  defineTool({
    ...toolRegistration('cron'),
    description: DESCRIPTION,
    parameters: schema(CronSchema),
    execute: async (args, api, context) => {
      await requirePersonal(api, api.conversationId, WHAT, context);

      if (await isCouncilMember(api, api.conversationId, context)) {
        throw new Error(
          "A council's members don't keep crons. Say in your answer what should be scheduled.",
        );
      }

      refuseExtraFields(args.action, args, FIELDS);

      return textOutput(await ACTIONS[args.action](crons, args, api, context));
    },
  });

const CRONS_NAMED = 30;

export const createCronToolsExtension = (crons: CronActions) =>
  defineExtension({
    name: 'durable.cron-tools',
    sections: [
      personalSection('crons', async (input) => {
        const names = (await crons.listCrons())
          .slice(0, CRONS_NAMED)
          .map(({ name }) => `"${name}"`);

        return [
          `You can schedule chats for the owner with the cron tool, ${howToReach(input)}. This machine's time zone is ${localTimeZone()}.`,
          ...(names.length ? [`They have these: ${names.join(', ')}.`] : []),
        ].join(' ');
      }),
    ],
    tools: [cronTool(crons)],
  });
