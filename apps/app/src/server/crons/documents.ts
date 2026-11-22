import { defineDoc, type TaskId } from '@earendil-works/pi-durable';
import { describeSchedule } from '@visor/shared/cron-schedule';
import {
  type Cron,
  type CronContext,
  type CronEdit,
  CronEditSchema,
  CronEnabledSchema,
  type CronInput,
  CronInputSchema,
} from '@visor/shared/crons';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { localDay } from '@/server/chats/day-chats';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';

/** Runs kept per cron; each one links to its chat. */
const MAX_RUNS = 20;

export type StoredCron = Omit<Cron, 'summary'> & {
  owner: OwnerPrincipal;
  /** The background task that waits for the next run, while enabled. */
  task?: TaskId;
  /** The latest run's chat and the day it started, for a cron whose runs continue an earlier chat. */
  last?: { day: string; chat: string };
};

export const CronsDoc = defineDoc<{ crons: Record<string, StoredCron> }>({
  kind: 'durable.crons',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ crons: {} }),
});

// A plain copy: nested values read inside a commit stop working once it settles.
export const publicCron = ({
  owner: _owner,
  task: _task,
  last: _last,
  ...cron
}: StoredCron): Cron => ({
  // oxlint-disable-next-line react-doctor/no-json-parse-stringify-clone -- The JSON round trip also drops undefined fields, so the result is plain JSON.
  ...JSON.parse(JSON.stringify(cron)),
  summary: describeSchedule(cron.schedule),
});

const CRON_ERROR =
  'Provide a name (1–100 characters), a prompt (up to 20000 characters), a schedule, a time zone, an optional project, script and model, and whether the cron is on.';

// Unset fields and switches that are off are left out, and a DM only goes with Discord.
const normalized = ({ discordDm, ...input }: CronInput) =>
  Object.fromEntries(
    Object.entries({ ...input, ...(input.discord ? { discordDm } : {}) }).filter(
      ([key, value]) => key === 'enabled' || (value !== undefined && value !== false),
    ),
  ) as CronInput;

export const parseCronInput = (input: unknown) =>
  normalized(parseRequest(CronInputSchema, input, CRON_ERROR));

export const parseCronEdit = (input: unknown): CronEdit => {
  const { revision, ...cron } = parseRequest(CronEditSchema, input, CRON_ERROR);

  return { ...normalized(cron), revision };
};

export const parseEnabled = (input: unknown) => parseRequest(CronEnabledSchema, input);

export const requireCron = (cron: StoredCron | undefined, revision?: number) => {
  if (!cron) throw new WorkflowControlError('stale', 'This cron no longer exists.');

  if (revision !== undefined && cron.revision !== revision)
    throw new WorkflowControlError(
      'stale',
      'This cron changed since you opened it. Reopen it and try again.',
    );

  return cron;
};

export const hasCronContext = (context: CronContext | undefined) =>
  Object.values(context ?? {}).some((ids) => Boolean(ids?.length));

export type ChatState = (chat: string) => Promise<'open' | 'archived' | undefined>;

/**
 * Where a run goes: `fresh`, a new chat, unless the cron continues its latest chat and that's
 * today's and still there or, for `unresolved`, still open. `day` is set for a cron that reuses
 * its chats.
 */
export const runChat = async (
  cron: StoredCron,
  at: string,
  fresh: string,
  chatState: ChatState,
) => {
  if (!cron.reuseChat) return { chat: fresh };

  const day = localDay(Date.parse(at), cron.timeZone);
  const { last } = cron;
  const today = cron.reuseChat === 'today';

  if (!last || (today && last.day !== day)) return { chat: fresh, day };

  // Today's chat goes on after a clean run archived it, but not once the owner deleted it.
  const state = await chatState(last.chat);
  const follow = today ? state !== undefined : state === 'open';

  return follow ? { chat: last.chat, day, follow: true } : { chat: fresh, day };
};

export const recordRun = (cron: StoredCron, run: Cron['runs'][number], day?: string) => {
  cron.runs = [run, ...cron.runs].slice(0, MAX_RUNS);

  // The next run can continue the chat this one started, which keeps the day it started on.
  if (day && run.status === 'started' && run.chat && cron.last?.chat !== run.chat)
    cron.last = { day, chat: run.chat };
};
