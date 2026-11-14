import type { CronRun } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';
import { hasAnswered, needsOwnerDecision, type Ticket } from '@visor/shared/types';

import {
  applyFilter,
  countFilters,
  type FilterDef,
  includesText,
} from '@/web/shared/filters/filters';

export type CronConversation = { chat: Ticket; name: string; run?: CronRun };

const needsAttention = ({ chat, run }: CronConversation) =>
  needsOwnerDecision(chat) || run?.status === 'failed';

const FILTERS: FilterDef<CronConversation>[] = [
  { id: 'attention', label: 'Needs attention', test: needsAttention },
  { id: 'working', label: 'Working', test: ({ chat }) => chat.status === 'running' },
  {
    id: 'answered',
    label: 'Answered',
    test: ({ chat }) => hasAnswered(chat),
  },
];

const conversationTime = ({ chat, run }: CronConversation) => {
  const time = Date.parse(run?.at ?? chat.createdAt);

  return Number.isFinite(time) ? time : 0;
};

/** The chats behind each cron's runs, the archived ones read by their keys, which the Bot lists. */
export const cronRunChats = (dashboard: Dashboard | undefined) =>
  (dashboard?.crons ?? []).flatMap((cron) => cron.runs.flatMap((run) => run.chat ?? []));

export const cronConversations = (
  dashboard: Dashboard | undefined,
  archived: readonly Ticket[] = [],
) => {
  const chats = new Map([...archived, ...(dashboard?.chats ?? [])].map((chat) => [chat.key, chat]));

  const recorded = (dashboard?.crons ?? []).flatMap((cron) =>
    cron.runs.flatMap((run): CronConversation[] => {
      const chat = run.chat ? chats.get(run.chat) : undefined;

      return chat ? [{ chat, name: cron.name, run }] : [];
    }),
  );

  const linked = new Set(recorded.map(({ chat }) => chat.key));

  // Active chats can precede their run record, and history only retains the last 20 runs.
  const unrecorded = [...chats.values()]
    .filter((chat) => chat.origin === 'cron' && !linked.has(chat.key))
    .map((chat): CronConversation => ({ chat, name: chat.summary }));

  const newest = [...recorded, ...unrecorded].sort(
    (a, b) => conversationTime(b) - conversationTime(a),
  );

  const seen = new Set<string>();

  return newest.filter(({ chat }) => {
    if (seen.has(chat.key)) return false;

    seen.add(chat.key);

    return true;
  });
};

export const cronSidebar = (
  dashboard: Dashboard | undefined,
  query: string,
  filter: readonly string[] = [],
  excluded: ReadonlySet<string> = new Set(),
  archived: readonly Ticket[] = [],
) => {
  const typed = cronConversations(dashboard, archived).filter(({ chat, name, run }) =>
    includesText(
      query,
      name,
      chat.summary,
      chat.key,
      chat.repository,
      run?.at ?? chat.createdAt,
      run?.error,
    ),
  );

  const matching = applyFilter(FILTERS, typed, filter);
  const visible = matching.filter(({ chat }) => !excluded.has(chat.key));

  return {
    attention: visible.filter(needsAttention),
    recent: visible.filter((item) => !needsAttention(item)),
    options: countFilters(FILTERS, typed),
    total: typed.length,
    matching: matching.length,
  };
};
