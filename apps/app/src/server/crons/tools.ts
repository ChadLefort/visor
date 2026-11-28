import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import { obj, type Schema } from '@earendil-works/pi-schema';
import { describeSchedule } from '@visor/shared/cron-schedule';
import { type Cron, CRON_ID, CronInputSchema, SCRIPT_TIMEOUT_MINUTES } from '@visor/shared/crons';
import { toolRegistration } from '@visor/shared/tool-catalog';
import * as z from 'zod/mini';

import { isUnattended } from '~/server/automation/gate';
import { personalSection, requirePersonal } from '~/server/chats/capabilities';
import { sandboxedConversation } from '~/server/sandbox/tools';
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

// Leaving a field out keeps what an edited cron has; null clears an optional one.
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
        "A script from the owner's scripts folder that runs first. Its output goes before the prompt, and when it prints nothing the run is skipped.",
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
    .check(z.describe("A project's folder, so runs work in it instead of a general chat.")),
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

const IdSchema = z.strictObject({ id: ID });

const discordFields = (discord: Fields['discord']) => {
  if (discord === 'dm') return { discord: true, discordDm: true };

  return discord === 'channel' ? { discord: true } : {};
};

/**
 * The whole cron the actions take, from an edited cron's current fields and the changes given. An
 * agent never takes a cron out of the sandbox: only the owner does.
 */
const merged = (
  current: Partial<Cron>,
  { discord, script, scriptTimeoutMinutes, project, reuseChat, ...rest }: Fields,
  sandboxed: boolean,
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
    : discordFields(discord)),
  ...rest,
});

const listTool = (crons: CronActions) =>
  defineTool({
    ...toolRegistration('cron_list'),
    description:
      "List the owner's crons: chats Visor starts on a schedule, with their schedules, scripts, last runs and prompts.",
    parameters: obj({}),
    replay: 'safe',
    execute: async (_args, api, context) => {
      await requirePersonal(api, api.conversationId, WHAT, context);

      const found = await crons.listCrons();

      return textOutput(
        found.length ? found.map(cronLines).join('\n\n') : 'There are no crons yet.',
      );
    },
  });

const saveTool = (crons: CronActions) =>
  defineTool({
    ...toolRegistration('cron_save'),
    description:
      'Make a cron, or change one by giving its id. A new cron needs a name, prompt, schedule and time zone and starts on unless enabled is false; an edit changes only the fields given. Turn a cron off with enabled false. Say what you set up and when it next runs.',
    parameters: z.toJSONSchema(SaveSchema) as Schema<z.infer<typeof SaveSchema>>,
    execute: async ({ id, ...fields }, api, context) => {
      await requirePersonal(api, api.conversationId, WHAT, context);

      // A sandboxed chat's crons work in the sandbox too, so it can't schedule its way out.
      const sandboxed = await sandboxedConversation(api, context);

      if (!id)
        return textOutput(
          cronLines(
            await crons.createCron(parseCronInput(merged({}, fields, sandboxed)), undefined, {
              sandboxed,
            }),
          ),
        );

      const current = (await crons.listCrons()).find((cron) => cron.id === id);

      if (!current) throw new Error(`There's no cron ${id}. List them with cron_list.`);

      // Switching alone goes the way the cron's own toggle does, so a sandboxed chat can turn off
      // any cron without pulling it into the sandbox.
      if (fields.enabled !== undefined && Object.keys(fields).length === 1)
        return textOutput(
          cronLines(await crons.setCronEnabled(id, { enabled: fields.enabled }, { sandboxed })),
        );

      return textOutput(
        cronLines(
          await crons.editCron(
            id,
            parseCronEdit({ ...merged(current, fields, sandboxed), revision: current.revision }),
            { sandboxed },
          ),
        ),
      );
    },
  });

const runTool = (crons: CronActions) =>
  defineTool({
    ...toolRegistration('cron_run'),
    description:
      'Run a cron once now without changing its schedule, in a new chat unless the cron continues an earlier one. A run whose script prints nothing is skipped. From a chat the owner started it runs even while automatic runs are paused; from a cron or heartbeat chat, or one they started, it is held like a scheduled run.',
    parameters: z.toJSONSchema(IdSchema) as Schema<z.infer<typeof IdSchema>>,
    execute: async ({ id }, api, context) => {
      await requirePersonal(api, api.conversationId, WHAT, context);

      const { item } = await readOwnedItem(api, api.conversationId, context);

      const cron = await crons.runCron(id, {
        sandboxed: item?.sandboxed === true,
        // A run asked for by a chat nobody started is an automatic run like any other.
        unattended: item ? isUnattended(item) : false,
      });

      const [run] = cron.runs;

      return textOutput(
        run
          ? `${cron.name}: ${run.status}${run.chat ? ` in chat ${run.chat}` : ''}${run.error ? ` (${run.error})` : ''}`
          : `Ran ${cron.name}.`,
      );
    },
  });

const deleteTool = (crons: CronActions) =>
  defineTool({
    ...toolRegistration('cron_delete'),
    description:
      'Delete a cron for good. The chats its runs started stay. To pause one instead, use cron_save with enabled false.',
    parameters: z.toJSONSchema(IdSchema) as Schema<z.infer<typeof IdSchema>>,
    execute: async ({ id }, api, context) => {
      await requirePersonal(api, api.conversationId, WHAT, context);

      await crons.deleteCron(id, { sandboxed: await sandboxedConversation(api, context) });

      return textOutput(`Deleted ${id}.`);
    },
  });

export const createCronToolsExtension = (crons: CronActions) =>
  defineExtension({
    name: 'durable.cron-tools',
    sections: [
      personalSection(
        'crons',
        async () =>
          'You can schedule chats for the owner with the cron_ tools, loaded with tool_search: cron_list, cron_save, cron_run and cron_delete.',
      ),
    ],
    tools: [listTool(crons), saveTool(crons), runTool(crons), deleteTool(crons)],
  });
