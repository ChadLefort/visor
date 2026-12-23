import { isChatKind, isGeneralChat, needsOwner } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { LinkedItem, LinkedItems, LinkMember } from '@visor/shared/link/link';
import { seenFrom } from '@visor/shared/link/vm-address';
import { itemPage } from '@visor/shared/navigation/web-shell';
import type { LinkedActivity } from '@visor/shared/notifications/push';

type Self = Pick<LinkMember, 'url' | 'name'>;

type RunRow = NonNullable<Ticket['runs']>[number];

const runRows = (dashboard: Dashboard, orchestrator: Ticket, self: Self | undefined): RunRow[] => {
  const here = conversationsOf(dashboard).filter(
    (run) => run.runOf?.key === orchestrator.key && !run.runOf.instance && !run.archivedAt,
  );

  const local = self
    ? here.map((run): RunRow => {
        const waiting = orchestrator.runsWaiting?.find(
          (item) => item.key === run.key && !item.instance,
        )?.kind;

        return {
          key: run.key,
          title: run.summary,
          state: run.runOf?.state ?? 'working',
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
): LinkedItem => {
  const runs = runRows(dashboard, item, self);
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
): LinkedItems => {
  const listed = conversationsOf(dashboard).filter((item) => !item.archivedAt);

  return {
    items: listed.filter(onNow).map((item) => linkedItem(dashboard, item, self, activities)),
    splits: listed
      .filter((item) => !onNow(item) && item.runs?.length)
      .map((item) => linkedItem(dashboard, item, self, activities)),
  };
};
