import { defineDoc } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { SettingsValues } from '@visor/shared/settings/settings';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { readSessionUsage } from '~/server/runtime/snapshot/session-usage';
import { BoardDoc, ItemDoc, ticketId } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

const logger = getLogger(['visor', 'automation']);

export type AutomaticRunGate = (what: string) => Promise<string | undefined>;

type GateOptions = FeatureContext & {
  readSettings: () => Promise<Pick<SettingsValues, 'automaticRunsPaused' | 'automaticSpendCap'>>;
  now: () => number;
};

const SpendDoc = defineDoc<{ chats: Record<string, { since: number; cost: number }> }>({
  kind: 'durable.automation-spend',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ chats: {} }),
});

const AUTOMATIC = new Set(['cron', 'heartbeat', 'memory']);

export const isUnattended = (item: Pick<StoredItem, 'origin' | 'unattended'>) =>
  item.unattended === true || AUTOMATIC.has(item.origin ?? '');

const dollars = (amount: number) => `$${amount.toFixed(2)}`;
const localMidnight = (now: number) => new Date(now).setHours(0, 0, 0, 0);

export const noteContinuedRun = async (
  { harness, root, context, now }: FeatureContext & { now: () => number },
  key: string,
) => {
  const since = localMidnight(now());

  await harness().commit(async (tx) => {
    const id = ticketId(await tx.doc(BoardDoc, root().id), key);
    const { chats } = await tx.doc(SpendDoc, root().id);

    if (!id || chats[key]?.since === since) return;

    for (const [chat, baseline] of Object.entries(chats)) {
      if (baseline.since !== since) Reflect.deleteProperty(chats, chat);
    }

    chats[key] = { since, cost: (await readSessionUsage(tx, id)).cost };
  }, context);
};

// What unattended chats have cost since local midnight, subagents included. A chat from an earlier
// day counts what it spent after a cron continued it today.
const spentToday = async ({ harness, root, context, now }: GateOptions) => {
  const midnight = localMidnight(now());

  return harness().commit(async (tx) => {
    const board = await tx.doc(BoardDoc, root().id);
    const { chats } = await tx.doc(SpendDoc, root().id);
    let spent = 0;

    for (const [key, id] of Object.entries(board.tickets)) {
      const { item } = await tx.doc(ItemDoc, id);

      if (!item || !isUnattended(item)) continue;

      const noted = chats[key];
      const today = noted?.since === midnight ? noted.cost : undefined;
      const baseline = Date.parse(item.createdAt) < midnight ? today : 0;

      if (baseline === undefined) continue;

      spent += (await readSessionUsage(tx, id)).cost - baseline;
    }

    return spent;
  }, context);
};

export const createAutomaticRunGate =
  (options: GateOptions): AutomaticRunGate =>
  async (what) => {
    const { automaticRunsPaused, automaticSpendCap } = await options.readSettings();
    let reason: string | undefined;

    if (automaticRunsPaused) reason = 'Automatic runs are paused.';
    else if (automaticSpendCap !== undefined) {
      const spent = await spentToday(options);

      if (spent >= automaticSpendCap) {
        reason = `Automatic runs spent ${dollars(spent)} today, over the ${dollars(automaticSpendCap)} cap.`;
      }
    }

    if (reason) logger.info('Skipped {what}: {reason}', { what, reason });

    return reason;
  };
