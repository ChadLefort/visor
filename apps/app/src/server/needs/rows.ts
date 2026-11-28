import type { Dashboard } from '@visor/shared/dashboard';
import type { GithubPulls } from '@visor/shared/github';
import { withInstanceColor } from '@visor/shared/instances';
import { serverNeeds } from '@visor/shared/integrations/beszel';
import type { JiraBoard, JiraIssue } from '@visor/shared/jira-panel';
import type { LinkedNow } from '@visor/shared/link';
import { modelNeeds } from '@visor/shared/models/model-availability';
import { byUrgency, needPage, type NeedsYouItem, needsYouItems } from '@visor/shared/needs-you';
import { calendarInput, isTimely } from '@visor/shared/needs-you-calendar';
import {
  activeDismissals,
  dismissKey,
  muteKey,
  needDismissal,
  needSubject,
  staleDismissals,
  undismissedNeeds,
} from '@visor/shared/needs-you-dismissals';
import { NEED_ACTIONS, type NeedAction, type NeedRow } from '@visor/shared/needs-you-rows';
import { waitingWords } from '@visor/shared/needs-you-words';
import { linkedPlace, priorityItems, type RemoteItem, remoteItems } from '@visor/shared/priority';
import type { Todo } from '@visor/shared/todo-list';
import { isChat, stageNameOf, type Ticket } from '@visor/shared/types';

import { clip } from '@/server/chats/text';

export type Clock = { now: number; timeZone: string };

/** What a Needs you row is about, before it's worded. */
export type NeedEntry =
  | { kind: 'need'; need: NeedsYouItem }
  | { kind: 'item'; item: Ticket }
  | { kind: 'linked'; item: RemoteItem };

export type NeedsInput = {
  dashboard: Dashboard;
  clock: Clock;
  linked: LinkedNow;
  /** The owner's pull requests, when the rail offers GitHub and they're read. */
  pulls?: GithubPulls;
  /** Whether the rail offers Jira. */
  jira: boolean;
  /** The board's issues, when the rail offers Jira and they're read. */
  issues?: JiraIssue[];
  /** The default board, which names tickets and says what each lane means. */
  board: JiraBoard;
  /** Other linked instances' own rows, each with the instance that listed it. */
  shared?: NeedsYouItem[];
  /** The keys of linked instances' dismissals that hide one of their own rows now. */
  hiding?: string[];
};

type OwnInput = Omit<NeedsInput, 'linked' | 'shared' | 'hiding'>;

// Without Jira there's no board to wait for; with it, an unread board isn't an empty one.
const needSources = ({ dashboard, clock, pulls, jira, issues, board }: OwnInput) => ({
  pulls,
  issues: jira ? issues : [],
  board,
  calendar: calendarInput(dashboard, clock),
});

const ownNeeds = (input: OwnInput, shown: ReadonlySet<string>) => [
  ...modelNeeds(input.dashboard.modelAvailability?.fallbacks),
  ...serverNeeds(input.dashboard.servers),
  ...needsYouItems({ ...needSources(input), shown }),
];

/**
 * This instance's own rows for its linked instances, after its dismissals, with the keys of those
 * dismissals that hide one of them, so no instance takes a row they hide for one that's gone.
 */
export const sharedNeeds = (input: OwnInput) => {
  const { dashboard, clock } = input;
  const shown = new Set(priorityItems(dashboard, clock.now).waiting.map(({ key }) => key));
  const own = ownNeeds(input, shown).toSorted(byUrgency);

  // An agent's row covering one for now doesn't make it gone.
  const listed = new Set(
    ownNeeds(input, new Set()).flatMap((need) => [dismissKey(need), muteKey(need)]),
  );

  return {
    needs: undismissedNeeds(own, dashboard.needDismissals, clock.now),
    hiding: activeDismissals(dashboard.needDismissals, clock.now)
      .map(({ key }) => key)
      .filter((key) => listed.has(key)),
  };
};

const fromNeed = (need: NeedsYouItem): NeedEntry => ({ kind: 'need', need });

// The same Jira issue or pull request, however each instance words its row.
const sameNeed = (a: NeedsYouItem, b: NeedsYouItem) =>
  a.id === b.id ||
  needSubject(a) === needSubject(b) ||
  (a.key !== undefined && a.key === b.key) ||
  a.pulls.some((id) => b.pulls.includes(id));

/**
 * Linked instances' rows, each once: one this instance lists too, or that an agent's row here or
 * there already stands for, is left to that one.
 */
const fromPeers = (shared: NeedsYouItem[], own: NeedsYouItem[], shown: ReadonlySet<string>) => {
  const kept = [...own];

  for (const need of shared) {
    const covered = need.key !== undefined && shown.has(need.key);

    if (!covered && !kept.some((other) => sameNeed(other, need))) kept.push(need);
  }

  return kept.slice(own.length);
};

/**
 * Needs you in the sidebar's order: what's starting or due, this instance's agents longest waiting
 * first, the linked instances' agents, then models that fell back, servers that are down or full,
 * Jira handoffs and pull requests, linked instances' among this one's. Rows the owner dismissed
 * here are left out.
 */
export const needRows = (input: NeedsInput): NeedEntry[] => {
  const { dashboard, clock } = input;
  const here = priorityItems(dashboard, clock.now).waiting;
  const there = priorityItems({ tickets: remoteItems(input.linked) }, clock.now).waiting;
  const shown = new Set([...here, ...there].map(({ key }) => key));

  const own = ownNeeds(input, shown);

  const handoffs = undismissedNeeds(
    [...own, ...fromPeers(input.shared ?? [], own, shown)].toSorted(byUrgency),
    dashboard.needDismissals,
    clock.now,
  );

  return [
    ...handoffs.filter(isTimely).map(fromNeed),
    ...here.map((item): NeedEntry => ({ kind: 'item', item })),
    ...there.map((item): NeedEntry => ({ kind: 'linked', item })),
    ...handoffs.filter((need) => !isTimely(need)).map(fromNeed),
  ];
};

/** The todos the owner's dismissals name that the dashboard doesn't carry, as one done long ago. */
export const unlistedDismissedTodos = (dashboard: Dashboard) => {
  const carried = new Set((dashboard.todos ?? []).map(({ id }) => id));

  return [
    ...new Set(
      (dashboard.needDismissals ?? []).flatMap(({ subject }) =>
        subject.startsWith('todo:') ? [subject.slice('todo:'.length)] : [],
      ),
    ),
  ].filter((id) => !carried.has(id));
};

type DismissalsInput = NeedsInput & {
  /** Whether every source the rail offers, and every linked instance's, has answered. */
  loaded: boolean;
  /** This instance's address while it's linked. */
  self?: string;
  /** The dismissed todos `unlistedDismissedTodos` named, or undefined until they're looked up. */
  todos?: Pick<Todo, 'id'>[];
};

/**
 * The dismissals still hiding something, and those that no longer do, once every source has
 * answered here and on every linked instance; until then none count as stale, as a source still
 * loading hasn't changed its rows. One isn't stale while a linked instance lists or hides its row.
 */
export const needDismissals = (input: DismissalsInput) => {
  const { dashboard, clock, loaded, todos } = input;

  const listedThere = new Set([
    ...(input.shared ?? []).flatMap((need) => [dismissKey(need), muteKey(need)]),
    ...(input.hiding ?? []),
  ]);

  const stale =
    loaded && todos
      ? staleDismissals(
          dashboard.needDismissals,
          {
            needs: needSources(input),
            pulls: input.pulls,
            issues: input.jira ? input.issues : undefined,
            todos: [...(dashboard.todos ?? []), ...todos],
            ...(input.self ? { self: input.self } : {}),
          },
          clock.now,
        ).filter((key) => !listedThere.has(key))
      : [];

  return {
    dismissed: activeDismissals(dashboard.needDismissals, clock.now).filter(
      ({ key }) => !stale.includes(key),
    ),
    stale,
  };
};

type Action = Pick<NeedAction, 'id' | 'label' | 'primary'>;

const SNOOZE: Action = { id: NEED_ACTIONS.snooze, label: 'Snooze 1 hr' };
const DISMISS: Action = { id: NEED_ACTIONS.dismiss, label: 'Dismiss' };
// Room for a snooze beside the answers, within the four actions a need may offer.
const MAX_ANSWERS = 3;

type Kind = NeedRow['kind'];

type NeedView = Pick<NeedRow, 'title' | 'ref' | 'detail' | 'at'> & {
  kind: Kind;
  actions: Action[];
};

const agentKind = (item: Ticket | RemoteItem): Kind => {
  if (item.status === 'approval') return 'approval';

  if (item.status === 'blocked') return 'blocked';

  if (item.status === 'completed') return 'completed';

  return item.question ? 'question' : 'other';
};

const agentActions = (ticket: Ticket, answers: string[], max: number): Action[] => {
  const kind = agentKind(ticket);

  if (kind === 'approval')
    return [
      {
        id: NEED_ACTIONS.approve,
        label: `Start ${stageNameOf(ticket, ticket.stage)}`,
        primary: true,
      },
      SNOOZE,
    ];

  if (kind === 'question')
    return [
      ...answers.slice(0, MAX_ANSWERS).map((answer, index) => ({
        id: `${NEED_ACTIONS.reply}${index}`,
        label: clip(answer, max),
      })),
      SNOOZE,
    ];

  return [SNOOZE];
};

// One waiting on another instance already names it.
const linkedDetail = (item: RemoteItem) =>
  item.remoteWaiting ? waitingWords(item) : `${linkedPlace(item).name} · ${waitingWords(item)}`;

const offeredBy = (ticket: Ticket, answers: string[]) => (ticket.question ? answers : []);

/**
 * A row in words, each clipped to `max`: an agent's by what it waits on, with what a tap may do
 * here; a linked instance's, answered there, by where it waits; anything else by what to do and why.
 */
const needView = (source: NeedEntry, answers: string[], max: number): NeedView => {
  if (source.kind === 'item') {
    const ticket = source.item;

    return {
      kind: agentKind(ticket),
      title: clip(ticket.summary, max),
      ...(isChat(ticket) ? {} : { ref: clip(ticket.key, max) }),
      detail: clip(waitingWords(ticket), max),
      at: ticket.updatedAt,
      actions: agentActions(ticket, offeredBy(ticket, answers), max),
    };
  }

  if (source.kind === 'linked') {
    const { item } = source;

    return {
      kind: agentKind(item),
      title: clip(item.summary, max),
      ...(item.kind === 'chat' ? {} : { ref: clip(item.key, max) }),
      detail: clip(linkedDetail(item), max),
      at: item.updatedAt,
      actions: [],
    };
  }

  const { need } = source;

  return {
    kind:
      need.kind === 'event' || need.kind === 'todo' || need.kind === 'review' ? need.kind : 'other',
    title: clip(need.title, max),
    ref: clip(need.label, max),
    detail: clip([need.instance?.name, need.action, need.reason].filter(Boolean).join(' · '), max),
    // A todo on another instance is done there; dismissing hides it here.
    actions:
      need.target.kind === 'todo' && !need.instance
        ? [{ id: NEED_ACTIONS.done, label: 'Done', primary: true }, DISMISS]
        : [DISMISS],
  };
};

export const needViews = (input: NeedsInput, answers: (ticket: Ticket) => string[], max: number) =>
  needRows(input).map((entry) => {
    const offered = entry.kind === 'item' ? offeredBy(entry.item, answers(entry.item)) : [];

    return { entry, offered, view: needView(entry, offered, max) };
  });

// Long enough for a sentence, short enough for a row on a phone.
const TEXT_MAX = 200;

const rowId = (source: NeedEntry) => {
  if (source.kind === 'need') return source.need.id;

  return source.kind === 'linked'
    ? `${source.item.instance.url}:${source.item.key}`
    : source.item.key;
};

/**
 * A row for clients that don't word Needs you themselves: what it's about, in words, with what
 * each action sends. A reply carries its whole answer and a dismiss what to store, in the client's
 * time zone.
 */
export const needRow = (source: NeedEntry, answers: string[], clock: Clock): NeedRow => {
  const { actions, ...view } = needView(source, answers, TEXT_MAX);
  const offered = source.kind === 'item' ? offeredBy(source.item, answers) : [];

  return {
    id: rowId(source),
    ...view,
    ...(source.kind === 'item' ? { conversation: source.item.key } : {}),
    ...(source.kind === 'linked'
      ? { instance: withInstanceColor(source.item.instance), linkedKey: source.item.key }
      : {}),
    ...(source.kind === 'need' ? { page: needPage(source.need.target) } : {}),
    ...(source.kind === 'need' && source.need.overdue ? { overdue: true as const } : {}),
    ...(source.kind === 'need' && source.need.instance
      ? { instance: withInstanceColor(source.need.instance) }
      : {}),
    actions: actions.map((action): NeedAction => {
      if (action.id.startsWith(NEED_ACTIONS.reply))
        return { ...action, answer: offered[Number(action.id.slice(NEED_ACTIONS.reply.length))] };

      if (action.id === NEED_ACTIONS.dismiss && source.kind === 'need')
        return { ...action, dismissal: needDismissal(source.need, 'dismiss', clock) };

      if (action.id === NEED_ACTIONS.approve && source.kind === 'item')
        return { ...action, stage: source.item.stage };

      return action;
    }),
    source,
  };
};
