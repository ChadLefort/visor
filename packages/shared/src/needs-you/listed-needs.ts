import type { Ticket } from '../chats/ticket';
import type { Dashboard } from '../home/dashboard';
import type { Todo } from '../todos/todo-list';
import type { NeedsYouItem } from './needs-you';
import { undismissedNeeds } from './needs-you-dismissals';
import type { NeedDismissal } from './needs-you-dismissals';
import type { NeedRow } from './needs-you-rows';
import { priorityItems } from './priority';
import type { RemoteItem } from './priority';

export type AttentionItem = Ticket | RemoteItem;

export type Need =
  | { kind: 'need'; id: string; need: NeedsYouItem }
  | { kind: 'item'; id: string; item: AttentionItem };

export const isRemote = (item: AttentionItem): item is RemoteItem => 'instance' in item;

export const linkedRowKey = (item: RemoteItem) => `${item.instance.url}:${item.key}`;

export const isEvent = (row: Need) => row.kind === 'need' && row.need.kind === 'event';

export const itemNeed = (item: AttentionItem): Need => ({
  kind: 'item',
  id: isRemote(item) ? linkedRowKey(item) : item.key,
  item,
});

export const handoffsOf = (all: readonly Need[]) =>
  all.flatMap((need) => (need.kind === 'need' ? [need.need] : []));

type NeedsNow = { waiting: Ticket[]; dismissals?: NeedDismissal[]; todos?: Todo[] };

export const needsNow = (dashboard: Dashboard, now: number): NeedsNow => {
  const { waiting } = priorityItems(dashboard, now);

  return { waiting, dismissals: dashboard.needDismissals, todos: dashboard.todos };
};

const openTodo = (todos: Todo[] | undefined) => (need: NeedsYouItem) => {
  if (!todos || need.target.kind !== 'todo' || need.instance) return true;

  const { id } = need.target;

  return todos.some((todo) => todo.id === id && !todo.completedAt);
};

type ListedOptions = { here: NeedsNow; linked: readonly RemoteItem[]; now: number };

const listedNeed = (
  { source, id }: NeedRow,
  { here, linked, now }: ListedOptions,
): Need | undefined => {
  if (source.kind === 'item') {
    const item = here.waiting.find(({ key }) => key === source.item.key);

    return item && { kind: 'item', id, item };
  }

  if (source.kind === 'linked') {
    const item = linked.find((each) => linkedRowKey(each) === id);

    return item && { kind: 'item', id, item };
  }

  const [need] = undismissedNeeds([source.need], here.dismissals, now).filter(openTodo(here.todos));

  return need && { kind: 'need', id, need };
};

export const listedNeeds = (rows: readonly NeedRow[], options: ListedOptions): Need[] =>
  rows.flatMap((row) => listedNeed(row, options) ?? []);
