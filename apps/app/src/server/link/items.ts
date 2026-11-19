import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import type { LinkedItem, LinkedItems, LinkMember } from '@visor/shared/link';
import { isChatKind, needsOwner, type Ticket } from '@visor/shared/types';
import { itemPage } from '@visor/shared/web-shell';

import { frameReadable } from '@/server/frame/readable';

type Self = Pick<LinkMember, 'url' | 'name'>;

type RunRow = NonNullable<Ticket['runs']>[number];

// An orchestrator's runs as another instance folds them under its row: those here with this
// instance and their page on it, then those on other instances as it keeps them.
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

// One of this instance's conversations as another linked instance's sidebar shows it.
const linkedItem = (dashboard: Dashboard, item: Ticket, self: Self | undefined): LinkedItem => {
  const runs = runRows(dashboard, item, self);

  const {
    key,
    summary,
    status,
    kind,
    provider,
    updatedAt,
    unseenCompletion,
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
    ...(question ? { question } : {}),
    ...(remoteWaiting ? { remoteWaiting } : {}),
    ...(snoozedUntil ? { snoozedUntil } : {}),
    ...(origin ? { origin } : {}),
    ...(repliedThere ? { repliedThere } : {}),
    ...(frameReadable(item) ? { readable: true as const } : {}),
    ...(runs.length ? { runs } : {}),
    updatedAt,
  };
};

const onNow = (item: Ticket) =>
  Boolean(item.snoozedUntil || needsOwner(item) || item.status === 'running');

/**
 * What another linked instance's sidebar shows from here: what needs the owner or is working, and
 * nothing archived. A chat its wall frame may show says so. Its splits are the orchestrators that
 * aren't on now but have runs on other instances, whose runs fold under them there too.
 */
export const linkedItems = (dashboard: Dashboard, self?: Self): LinkedItems => {
  const listed = [...dashboard.tickets, ...(dashboard.chats ?? [])].filter(
    (item) => !item.archivedAt,
  );

  return {
    items: listed.filter(onNow).map((item) => linkedItem(dashboard, item, self)),
    splits: listed
      .filter((item) => !onNow(item) && item.runs?.length)
      .map((item) => linkedItem(dashboard, item, self)),
  };
};
