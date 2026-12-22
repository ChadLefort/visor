import type { Context } from '@earendil-works/chord/context';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import type { Schema } from '@earendil-works/pi-schema';
import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import {
  CRON_DISCORD_TARGETS,
  CRON_ID,
  CronInputSchema,
  SCRIPT_TIMEOUT_MINUTES,
} from '@visor/shared/crons/crons';
import type { Cron } from '@visor/shared/crons/crons';
import { objectKeys } from '@visor/shared/object-keys';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { TOOL_CATALOG, toolRegistration } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import { isUnattended } from '~/server/automation/gate';
import { personalSection, requirePersonal } from '~/server/chats/capabilities';
import { isCouncilMember } from '~/server/council/access';
import { sandboxedConversation } from '~/server/sandbox/tools';
import { refuseExtraFields, requireField } from '~/server/tools/action-fields';
import { textOutput } from '~/server/tools/text-output';
import { readOwnedItem } from '~/server/workflow/documents';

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
    `  ${describeSchedule(cron.schedule)}, ${cron.timeZone}${cron.nextRunAt ? `; next ${cron.nextRunAt}` : ''}`,
    ...(cron.script
      ? [
          `  script: ${cron.script}`,
          `  script time limit: ${scriptMinutes} ${scriptMinutes === 1 ? 'minute' : 'minutes'}`,
        ]
      : []),
    ...(cron.project ? [`  project: ${cron.project}`] : []),
    ...(cron.discord ? [`  posts to Discord${cron.discordDm ? ' DMs' : ''}`] : []),
    ...(cron.reuseChat ? [`  runs continue: ${REUSE_LINES[cron.reuseChat]}`] : []),
    ...(last
      ? [`  last run: ${last.status} at ${last.at}${last.error ? ` (${last.error})` : ''}`]
      : []),
    `  prompt: ${cron.prompt}`,
  ].join('\n');
};

const ID = z.string().check(z.regex(CRON_ID));

const { name, prompt, schedule, timeZone, script, scriptTimeoutMinutes, project, reuseChat } =
  CronInputSchema.shape;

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
      .check(z.describe("Post each run's reply to Discord's home channel or the owner's DMs.")),
  ),
  reuseChat: z
    .nullable(reuseChat)
    .check(
      z.describe(
        "Where each run goes: today continues the cron's chat for the day, unresolved continues its latest chat until that chat is archived, and null starts a new chat each run.",
      ),
    ),
  enabled: z.optional(z.boolean()),
});

type Fields = Omit<z.infer<typeof SaveSchema>, 'id'>;

type Confinement = { sandboxed: boolean; vm?: string };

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

/**
 * The whole cron the actions take, from an edited cron's current fields and the changes given. An
 * agent never takes a cron out of the sandbox: only the owner does.
 */
const merged = (
  current: Partial<Cron>,
  { discord, script, scriptTimeoutMinutes, project, reuseChat, ...rest }: Fields,
  { sandboxed, vm }: Confinement,
) => ({
  name: current.name,
  prompt: current.prompt,
  schedule: current.schedule,
  timeZone: current.timeZone,
  model: current.model,
  fast: current.fast,
  context: current.context,
  keepFinishedRuns: current.keepFinishedRuns,
  ...(current.sandboxed || sandboxed ? { sandboxed: true } : {}),
  ...((current.vm ?? vm) ? { vm: current.vm ?? vm } : {}),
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

const save: Act = async (crons, { action: _action, id, ...fields }, api, context) => {
  // A sandboxed chat's crons work in the sandbox too, so it can't schedule its way out.
  const { item } = await readOwnedItem(api, api.conversationId, context);
  const sandboxed = item?.sandboxed === true;
  const confinement = { sandboxed, ...(sandboxed && item?.vm ? { vm: item.vm } : {}) };

  if (!id) {
    return cronLines(
      await crons.createCron(parseCronInput(merged({}, fields, confinement)), undefined, {
        sandboxed,
      }),
    );
  }

  const current = (await crons.listCrons()).find((cron) => cron.id === id);

  if (!current) throw new Error(`There's no cron ${id}. List them with the list action.`);

  // Switching alone goes the way the cron's own toggle does, so a sandboxed chat can turn off
  // any cron without pulling it into the sandbox.
  if (fields.enabled !== undefined && Object.keys(fields).length === 1) {
    return cronLines(await crons.setCronEnabled(id, { enabled: fields.enabled }, { sandboxed }));
  }

  return cronLines(
    await crons.editCron(
      id,
      parseCronEdit({ ...merged(current, fields, confinement), revision: current.revision }),
      { sandboxed },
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
  "Keep the owner's crons: chats Visor starts on a schedule. Pick what to do with `action`.",
  '`list` lists them with their ids, schedules, scripts, last runs and prompts.',
  '`save` makes a cron, or changes the one with `id`. A new cron needs `name`, `prompt`, `schedule` and `timeZone` and starts on unless `enabled` is false; an edit changes only the fields given. Turn a cron off with `enabled` false. Say what you set up and when it next runs.',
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

export const createCronToolsExtension = (crons: CronActions) =>
  defineExtension({
    name: 'durable.cron-tools',
    sections: [
      personalSection(
        'crons',
        async () =>
          `You can schedule chats for the owner with the cron tool, loaded with tool_search. This machine's time zone is ${localTimeZone()}.`,
      ),
    ],
    tools: [cronTool(crons)],
  });
