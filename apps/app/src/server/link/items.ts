import { isChatKind, isGeneralChat, needsOwner } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { LinkedItem, LinkedItems, LinkMember } from '@visor/shared/link/link';
import { machineOf, seenFrom } from '@visor/shared/link/vm-address';
import { itemPage } from '@visor/shared/navigation/web-shell';
import type { LinkedActivity } from '@visor/shared/notifications/push';
import type { Run } from '@visor/shared/workflow/orchestration';

import { standingOf, WORKING } from '~/server/orchestration/run-news';

type Self = Pick<LinkMember, 'url' | 'name'>;

type RunRow = NonNullable<Ticket['runs']>[number];

type Stored = Pick<Run, 'state' | 'waiting'>;

type RunsInVms = ReadonlyMap<string, Stored>;

export const runsInVms = async (
  dashboard: Pick<Dashboard, 'tickets' | 'chats'>,
  readSplit: (key: string) => Promise<{ runs: readonly Run[] } | undefined>,
): Promise<RunsInVms> => {
  const origins = new Set(
    conversationsOf(dashboard).flatMap(({ vm, runOf }) =>
      vm && runOf && !runOf.instance ? [runOf.key] : [],
    ),
  );

  const splits = await Promise.all(
    [...origins].map((key) => readSplit(key).catch(() => undefined)),
  );

  return new Map(
    splits.flatMap((split) =>
      (split?.runs ?? []).flatMap(({ instance, state, waiting }) =>
        instance?.key && !machineOf(instance.url)
          ? [[instance.key, { state, ...(waiting ? { waiting } : {}) }] as const]
          : [],
      ),
    ),
  );
};

const runRows = (
  dashboard: Dashboard,
  orchestrator: Ticket,
  self: Self | undefined,
  inVms: RunsInVms,
): RunRow[] => {
  const here = conversationsOf(dashboard).filter(
    (run) => run.runOf?.key === orchestrator.key && !run.runOf.instance && !run.archivedAt,
  );

  const local = self
    ? here.map((run): RunRow => {
        const stored = inVms.get(run.key);

        const waiting =
          stored?.waiting ??
          orchestrator.runsWaiting?.find((item) => item.key === run.key && !item.instance)?.kind;

        return {
          key: run.key,
          title: run.summary,
          state: stored?.state ?? run.runOf?.state ?? 'working',
          ...(waiting ? { waiting } : {}),
          ...(run.provider ? { provider: run.provider } : {}),
          instance: { ...self, key: run.key, path: itemPage(run) },
        };
      })
    : [];

  return [...local, ...(orchestrator.runs ?? [])];
};

type Activities = ReadonlyMap<string, LinkedActivity>;

const linkedItem = (
  dashboard: Dashboard,
  item: Ticket,
  self: Self | undefined,
  activities: Activities,
  inVms: RunsInVms,
): LinkedItem => {
  const runs = runRows(dashboard, item, self, inVms);
  const activity = activities.get(item.key);

  const {
    key,
    summary,
    status,
    kind,
    provider,
    updatedAt,
    unseenCompletion,
    completion,
    question,
    remoteWaiting,
    snoozedUntil,
    origin,
    repliedThere,
  } = item;

  return {
    key,
    summary,
    status,
    ...(isChatKind(kind) ? { kind } : {}),
    ...(provider ? { provider } : {}),
    ...(unseenCompletion ? { unseenCompletion } : {}),
    ...(unseenCompletion && completion ? { completion: completion.id } : {}),
    ...(question ? { question } : {}),
    ...(remoteWaiting
      ? {
          remoteWaiting: self
            ? { ...remoteWaiting, instance: seenFrom(remoteWaiting.instance, self) }
            : remoteWaiting,
        }
      : {}),
    ...(snoozedUntil ? { snoozedUntil } : {}),
    ...(origin ? { origin } : {}),
    ...(repliedThere ? { repliedThere } : {}),
    ...(isGeneralChat(item) ? { readable: true as const } : {}),
    ...(runs.length ? { runs } : {}),
    ...(activity ? { activity } : {}),
    updatedAt,
  };
};

export const standingsIn = (
  dashboard: Pick<Dashboard, 'tickets' | 'chats'>,
  commands: readonly string[],
) =>
  Object.fromEntries([
    ...conversationsOf(dashboard).flatMap((item) =>
      item.runOf?.instance && !item.archivedAt ? [[item.key, standingOf(item)] as const] : [],
    ),
    ...commands.map((id) => [id, WORKING] as const),
  ]);

const onNow = (item: Ticket) =>
  Boolean(item.snoozedUntil || needsOwner(item) || item.status === 'running');

/**
 * What another linked instance's sidebar shows from here: what needs the owner or is working, and
 * nothing archived. A chat its wall frame may show says so. Splits are idle orchestrators with runs
 * on other instances, so those instances can fold the runs under them.
 */
export const linkedItems = (
  dashboard: Dashboard,
  self?: Self,
  activities: Activities = new Map(),
  inVms: RunsInVms = new Map(),
): LinkedItems => {
  const listed = conversationsOf(dashboard).filter((item) => !item.archivedAt);

  return {
    items: listed.filter(onNow).map((item) => linkedItem(dashboard, item, self, activities, inVms)),
    splits: listed
      .filter((item) => !onNow(item) && item.runs?.length)
      .map((item) => linkedItem(dashboard, item, self, activities, inVms)),
  };
};
