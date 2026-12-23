import { defineDoc } from '@earendil-works/pi-durable';
import type { TaskId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import {
  CronEditSchema,
  CronEnabledSchema,
  CronInputSchema,
  CronSchema,
  MAX_CRON_NAME,
} from '@visor/shared/crons/crons';
import type { Cron, CronContext, CronEdit, CronInput } from '@visor/shared/crons/crons';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { runsInVm } from '@visor/shared/vms/vm-models';
import { keepValid, reportOnce } from '@visor/shared/wire';
import * as z from 'zod/mini';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { localDay } from '~/server/time/local-day';

const MAX_RUNS = 20;

const logger = getLogger(['visor', 'crons', 'documents']);

const PublicCronSchema = z.pipe(
  z.omit(CronSchema, { summary: true }),
  z.transform((cron): Cron => ({ ...cron, summary: describeSchedule(cron.schedule) })),
);

export type StoredCron = Omit<Cron, 'summary'> & {
  owner: OwnerPrincipal;
  task?: TaskId;
  last?: { day: string; chat: string };
  unaskedPrompt?: true;
};

type OldCron = StoredCron & { sandboxed?: boolean; vm?: string };

export const CronsDoc = defineDoc<{ crons: Record<string, StoredCron> }>({
  kind: 'durable.crons',
  version: 2,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ crons: {} }),
  migrate: (value) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- pi-durable hands migrate the stored JSON and wants the doc's type back, and StoredCron has no schema to parse it with.
    const crons = value.crons as Record<string, OldCron>;

    for (const cron of Object.values(crons)) {
      if (cron.sandboxed) {
        cron.inVm = true;
        delete cron.last;

        if (cron.model && !runsInVm(cron.model)) delete cron.model;
      }

      delete cron.sandboxed;
      delete cron.vm;
    }

    return { crons };
  },
});

// A plain copy: nested values read inside a commit stop working once it settles.
// oxlint-disable-next-line react-doctor/no-json-parse-stringify-clone, unicorn/prefer-structured-clone -- The JSON round trip also drops undefined fields, so the result is plain JSON.
const plainCron = (cron: StoredCron): unknown => JSON.parse(JSON.stringify(cron));

export const publicCron = (cron: StoredCron) => {
  const parsed = z.safeParse(PublicCronSchema, plainCron(cron));

  if (!parsed.success) {
    throw new RequestError(
      'unavailable',
      "This cron's saved settings no longer fit, so Visor can't show or run it. Delete it and add it again.",
    );
  }

  return parsed.data;
};

const reportLeftOut = reportOnce();

export const publicCrons = (crons: StoredCron[]) =>
  keepValid(crons.map(plainCron), PublicCronSchema, ({ index, problem }) => {
    const id = crons[index]?.id;

    reportLeftOut([id, problem], () => {
      logger.warning('Cron {id} was left out of the list: {problem}', { id, problem });
    });
  });

const CRON_ERROR = `Provide a name (1 to ${MAX_CRON_NAME} characters), a prompt (up to 20000 characters), a schedule, a time zone, an optional project, script and model, and whether the cron is on.`;

const normalized = ({ discordDm, ...input }: CronInput) =>
  z.parse(
    CronInputSchema,
    Object.fromEntries(
      Object.entries({ ...input, ...(input.discord ? { discordDm } : {}) }).filter(
        ([key, value]) =>
          value !== undefined && (value !== false || key === 'enabled' || key === 'inVm'),
      ),
    ),
  );

export const parseCronInput = (input: unknown) =>
  normalized(parseRequest(CronInputSchema, input, CRON_ERROR));

export const parseCronEdit = (input: unknown): CronEdit => {
  const { revision, ...cron } = parseRequest(CronEditSchema, input, CRON_ERROR);

  return { ...normalized(cron), revision };
};

export const parseEnabled = (input: unknown) => parseRequest(CronEnabledSchema, input);

export const requireCron = (cron: StoredCron | undefined, revision?: number) => {
  if (!cron) {
    throw new RequestError('stale', 'This cron no longer exists.');
  }

  if (revision !== undefined && cron.revision !== revision) {
    throw new RequestError(
      'stale',
      'This cron changed since you opened it. Reopen it and try again.',
    );
  }

  return cron;
};

export const hasCronContext = (context: CronContext | undefined) =>
  Object.values(context ?? {}).some((ids) => Boolean(ids?.length));

export type ChatState = (chat: string) => Promise<'open' | 'archived' | undefined>;

export const runChat = async (
  cron: StoredCron,
  at: string,
  fresh: string,
  chatState: ChatState,
) => {
  if (!cron.reuseChat) {
    return { chat: fresh };
  }

  const day = localDay(Date.parse(at), cron.timeZone);
  const { last } = cron;
  const today = cron.reuseChat === 'today';

  if (!last || (today && last.day !== day)) {
    return { chat: fresh, day };
  }

  // Today's chat goes on after a clean run archived it, but not once the owner deleted it.
  const state = await chatState(last.chat);
  const follow = today ? state !== undefined : state === 'open';

  return follow ? { chat: last.chat, day, follow: true } : { chat: fresh, day };
};

export const recordRun = (cron: StoredCron, run: Cron['runs'][number], day?: string) => {
  cron.runs = [run, ...cron.runs].slice(0, MAX_RUNS);

  // The next run can continue the chat this one started, which keeps the day it started on.
  if (day && run.status === 'started' && run.chat && cron.last?.chat !== run.chat) {
    cron.last = { day, chat: run.chat };
  }
};
