import * as z from 'zod/mini';

import { pullId, pullTicket } from '../github/github';
import type { GithubPull, GithubPulls } from '../github/github';
import { pullStanding } from '../github/github-stage';
import { boardLanes } from '../jira/jira-panel';
import type { JiraBoard, JiraIssue, JiraStage } from '../jira/jira-panel';
import { LinkMemberSchema } from '../link/link';
import { fallbackPath, ModelFallbackSchema } from '../models/model-availability';
import { calendarNeedPath, calendarNeeds, CalendarNeedTargetSchema } from './needs-you-calendar';
import type { CalendarNeedsInput } from './needs-you-calendar';

/** Needs you rows shown before "Show more", the same in the app and in `visor`. */
export const NEEDS_YOU_SHOWN = 7;

const STATES = [
  'upcoming',
  'due',
  'model',
  'server',
  'ready-to-merge',
  'merge-blocked',
  'failing',
  'qa-passed',
  'feedback',
  'ready-for-qa',
  'review',
] as const;

export type NeedsYouState = (typeof STATES)[number];

export type NeedsYouTone = 'attention' | 'accent' | 'danger' | 'info';

export const NEEDS_YOU_TONES: Record<NeedsYouState, NeedsYouTone> = {
  upcoming: 'info',
  due: 'attention',
  model: 'attention',
  server: 'attention',
  'ready-to-merge': 'accent',
  'merge-blocked': 'danger',
  failing: 'danger',
  'qa-passed': 'attention',
  feedback: 'attention',
  'ready-for-qa': 'accent',
  review: 'attention',
};

const NeedsYouTargetSchema = z.union([
  z.object({ kind: z.literal('jira'), key: z.string() }),
  z.object({ kind: z.literal('pull'), repository: z.string(), number: z.number() }),
  z.object({
    kind: z.literal('model'),
    view: ModelFallbackSchema.shape.view,
    label: z.string(),
  }),
  z.object({ kind: z.literal('server'), id: z.string() }),
  CalendarNeedTargetSchema,
]);

export type NeedsYouTarget = z.infer<typeof NeedsYouTargetSchema>;

export const needHref = (target: NeedsYouTarget) => {
  switch (target.kind) {
    case 'jira':
      return `/jira/${target.key}`;
    case 'pull':
      return `/github/${target.repository}/pull/${target.number}`;
    case 'model':
      return fallbackPath(target);
    case 'server':
      return `/servers/${encodeURIComponent(target.id)}`;
    case 'todo':
    case 'event':
      return calendarNeedPath(target);
  }
};

/**
 * The page of the app a Needs you row opens, without the search the web adds to pick out its event
 * or todo: for opening it on another instance, and for clients like the iPhone app.
 */
export const needPage = (target: NeedsYouTarget) => needHref(target).split('?')[0];

export const NeedsYouItemSchema = z.object({
  /** Names the need, like a notice's id, so a new need for the same ticket is a new item. */
  id: z.string(),
  kind: z.enum(['jira', 'pull', 'review', 'event', 'todo', 'model', 'server']),
  state: z.enum(STATES),
  key: z.optional(z.string()),
  label: z.string(),
  title: z.string(),
  action: z.string(),
  reason: z.string(),
  detail: z.optional(z.string()),
  overdue: z.optional(z.literal(true)),
  target: NeedsYouTargetSchema,
  /** The pull requests the row speaks for, by `pullId`, so other lists can leave them to it. */
  pulls: z.array(z.string()),
  /**
   * What a dismissal of a ticket or PR row waits on to change: its state, action, PRs and their
   * problems, with the commit checks fail on, so a push that fails again shows again. Calendar rows
   * have none.
   */
  version: z.optional(z.string()),
  instance: z.optional(LinkMemberSchema),
});

export type NeedsYouItem = z.infer<typeof NeedsYouItemSchema>;

export const NEED_MARKS = [
  'github',
  'jira',
  'google',
  'home',
  'calendar',
  'todo',
  'model',
  'server',
] as const;

export type NeedMark = (typeof NEED_MARKS)[number];

const EVENT_MARKS: Partial<Record<string, NeedMark>> = {
  google: 'google',
  'home-assistant': 'home',
};

export const kindMark = (kind: string, source?: string): NeedMark => {
  if (kind === 'event') return (source && EVENT_MARKS[source]) || 'calendar';

  if (kind === 'jira' || kind === 'todo' || kind === 'model' || kind === 'server') return kind;

  return 'github';
};

export const needMark = ({ kind, target }: Pick<NeedsYouItem, 'kind' | 'target'>) => {
  if (target.kind !== 'event') return kindMark(kind);

  return target.calendar ? 'calendar' : kindMark(kind, target.source);
};

export type NeedsYouInput = {
  pulls?: GithubPulls;
  issues?: JiraIssue[];
  board: JiraBoard;
  /** Tickets the agents' rows already show, which keep that one row. */
  shown: ReadonlySet<string>;
  calendar?: CalendarNeedsInput;
};

const STATE_RANK = new Map<NeedsYouState, number>(STATES.map((state, index) => [state, index]));

const compareAscii = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const byUrgency = (a: Pick<NeedsYouItem, 'state'>, b: Pick<NeedsYouItem, 'state'>) =>
  (STATE_RANK.get(a.state) ?? STATES.length) - (STATE_RANK.get(b.state) ?? STATES.length);

type Handoff = { state: NeedsYouState; action: string; reason: string };

const names = new Intl.ListFormat('en', { type: 'conjunction' });

const pullName = (pull: GithubPull) =>
  `${pull.repository.slice(pull.repository.indexOf('/') + 1)}#${pull.number}`;

const which = (pulls: GithubPull[]) =>
  pulls.length > 2 ? `${pulls.length} PRs` : names.format(pulls.map(pullName));

const sentence = (parts: string[]) => {
  const text = parts.join(', ');

  return text.charAt(0).toUpperCase() + text.slice(1);
};

const stackOf = (pull: GithubPull) => (pull.stack ? `${pull.repository}#${pull.stack.number}` : '');

type IndexedPull = { index: number; pull: GithubPull; ticket?: string; stack: string };

type AuthoredIndex = {
  open: IndexedPull[];
  byTicket: Map<string, IndexedPull[]>;
  stacksByTicket: Map<string, Set<string>>;
  untaggedByStack: Map<string, IndexedPull[]>;
};

const indexAuthored = (pulls: GithubPull[], projectKeys: readonly string[]): AuthoredIndex => {
  const open: IndexedPull[] = [];
  const byTicket = new Map<string, IndexedPull[]>();
  const stacksByTicket = new Map<string, Set<string>>();
  const untaggedByStack = new Map<string, IndexedPull[]>();

  for (const pull of pulls) {
    if (pull.state !== 'open') continue;

    const ticket = pullTicket(pull, projectKeys);
    const stack = stackOf(pull);
    const entry: IndexedPull = { index: open.length, pull, ticket, stack };

    open.push(entry);

    if (ticket) {
      const list = byTicket.get(ticket);

      if (list) list.push(entry);
      else byTicket.set(ticket, [entry]);

      if (stack) {
        const stacks = stacksByTicket.get(ticket);

        if (stacks) stacks.add(stack);
        else stacksByTicket.set(ticket, new Set([stack]));
      }
    } else if (stack) {
      const list = untaggedByStack.get(stack);

      if (list) list.push(entry);
      else untaggedByStack.set(stack, [entry]);
    }
  }

  return { open, byTicket, stacksByTicket, untaggedByStack };
};

const linkedFromIndex = (key: string, index: AuthoredIndex): GithubPull[] => {
  const direct = index.byTicket.get(key) ?? [];
  const stacks = index.stacksByTicket.get(key);

  if (!stacks) return direct.map(({ pull }) => pull);

  const extras: IndexedPull[] = [];

  for (const stack of stacks) {
    const stacked = index.untaggedByStack.get(stack);

    if (stacked) extras.push(...stacked);
  }

  if (!extras.length) return direct.map(({ pull }) => pull);

  return [...direct, ...extras].sort((a, b) => a.index - b.index).map(({ pull }) => pull);
};

type BoardLookup = {
  stageOf: (issue: Pick<JiraIssue, 'status' | 'statusId'>) => JiraStage | undefined;
  testingStatus: string;
};

const boardLookup = (board: JiraBoard): BoardLookup => {
  const lanes = boardLanes(board);
  const byId = new Map<string, JiraStage | undefined>();
  const byName = new Map<string, JiraStage | undefined>();
  let testingStatus = 'QA';

  for (const lane of lanes) {
    if (!byId.has(lane.id)) byId.set(lane.id, lane.stage);

    if (!byName.has(lane.name)) byName.set(lane.name, lane.stage);

    if (testingStatus === 'QA' && lane.stage === 'testing') testingStatus = lane.name;
  }

  const useId = board.id !== undefined;

  return {
    stageOf: ({ status, statusId }) =>
      useId && statusId ? byId.get(statusId) : byName.get(status),
    testingStatus,
  };
};

type Rule = { test: (pull: GithubPull) => boolean; says: (prs: string) => string };

const FAILING: Rule[] = [
  { test: (pull) => pull.checks === 'failed', says: (prs) => `checks failing on ${prs}` },
  { test: (pull) => pull.mergeable === 'conflicting', says: (prs) => `conflicts on ${prs}` },
];

const BLOCKERS: Rule[] = [
  { test: (pull) => pull.draft, says: (prs) => `${prs} still in draft` },
  ...FAILING,
  { test: (pull) => pull.review === 'changes', says: (prs) => `changes requested on ${prs}` },
  {
    test: (pull) => pull.review === 'required' || pull.review === 'none',
    says: (prs) => `no approval on ${prs}`,
  },
];

const PENDING: Rule[] = [
  {
    test: (pull) => pull.checks !== 'passed' && pull.checks !== 'failed',
    says: (prs) => `waiting for checks on ${prs}`,
  },
  {
    test: (pull) => pull.mergeable === 'unknown',
    says: (prs) => `checking ${prs} for conflicts`,
  },
];

const findings = (rules: Rule[], pulls: GithubPull[]) =>
  rules.flatMap(({ test, says }) => {
    const found = pulls.filter(test);

    return found.length ? [says(which(found))] : [];
  });

const qaHandoff = (pulls: GithubPull[] | undefined): Handoff => {
  const check = (reason: string): Handoff => ({
    state: 'qa-passed',
    action: 'Check PRs',
    reason: `QA passed · ${reason}`,
  });

  if (!pulls) return check('checking PRs');

  if (!pulls.length) return check('no open PR found');

  const blockers = findings(BLOCKERS, pulls);

  if (blockers.length) {
    return {
      state: 'merge-blocked',
      action: 'Unblock merge',
      reason: `QA passed · merge blocked: ${blockers.join(', ')}`,
    };
  }

  const pending = findings(PENDING, pulls);

  if (pending.length) return check(pending.join(', '));

  return {
    state: 'ready-to-merge',
    action: pulls.length > 1 ? 'Merge PRs' : 'Merge PR',
    reason: `QA passed · ${which(pulls)} approved and passing`,
  };
};

const jiraHandoff = (
  issue: JiraIssue,
  pulls: GithubPull[] | undefined,
  lookup: BoardLookup,
): Handoff | undefined => {
  const stage = lookup.stageOf(issue);

  if (stage === 'approved') return qaHandoff(pulls);

  if (!pulls?.length) return undefined;

  const changes = pulls.filter((pull) => pull.review === 'changes');

  if (changes.length) {
    return {
      state: 'feedback',
      action: 'Address review feedback',
      reason: `Changes requested on ${which(changes)}`,
    };
  }

  if (
    stage === 'review' &&
    pulls.every(
      (pull) =>
        !pull.draft && pull.review === 'approved' && !FAILING.some(({ test }) => test(pull)),
    )
  ) {
    return {
      state: 'ready-for-qa',
      action: `Move to ${lookup.testingStatus}`,
      reason: `${issue.status} · ${which(pulls)} approved`,
    };
  }

  return undefined;
};

const pullHandoff = (
  pulls: GithubPull[],
  governed: boolean,
): (Handoff & { pull: GithubPull }) | undefined => {
  const open = pulls.filter((pull) => !pull.draft);
  const broken = open.filter((pull) => FAILING.some(({ test }) => test(pull)));
  const changes = open.filter((pull) => pull.review === 'changes');
  const [pull] = [...broken, ...changes, ...pulls];

  if (broken.length) {
    return {
      state: 'failing',
      action: broken.some((item) => item.checks === 'failed') ? 'Fix checks' : 'Resolve conflicts',
      reason: sentence([
        ...findings(FAILING, broken),
        ...(changes.length ? [`changes requested on ${which(changes)}`] : []),
      ]),
      pull,
    };
  }

  if (changes.length) {
    return {
      state: 'feedback',
      action: 'Address review feedback',
      reason: `Changes requested on ${which(changes)}`,
      pull,
    };
  }

  if (governed || !pulls.every((item) => pullStanding(item) === 'ready')) return undefined;

  return {
    state: 'ready-to-merge',
    action: pulls.length > 1 ? 'Merge PRs' : 'Merge PR',
    reason: `${which(pulls)} approved and passing`,
    pull,
  };
};

type Entry = { item: NeedsYouItem; since: string };

const jiraEntries = (
  issues: JiraIssue[],
  authored: AuthoredIndex | undefined,
  shown: ReadonlySet<string>,
  lookup: BoardLookup,
) =>
  issues.flatMap((issue): [string, Entry][] => {
    if (!issue.mine || issue.statusCategory === 'done' || shown.has(issue.key)) return [];

    const linked = authored && linkedFromIndex(issue.key, authored);
    const handoff = jiraHandoff(issue, linked, lookup);

    if (!handoff) return [];

    const item: NeedsYouItem = {
      id: `jira:${issue.key}:${handoff.state}`,
      kind: 'jira',
      state: handoff.state,
      key: issue.key,
      label: issue.key,
      title: issue.summary,
      action: handoff.action,
      reason: handoff.reason,
      target: { kind: 'jira', key: issue.key },
      pulls: (linked ?? []).map(pullId),
    };

    return [[issue.key, { item, since: issue.updated }]];
  });

type Group = { id: string; key?: string; pulls: GithubPull[] };

const authoredGroups = (authored: AuthoredIndex): Group[] => {
  const tickets: Group[] = [];
  const grouped = new Set<string>();

  for (const key of authored.byTicket.keys()) {
    const pulls = linkedFromIndex(key, authored);

    tickets.push({ id: key, key, pulls });

    for (const pull of pulls) grouped.add(pullId(pull));
  }

  for (const { pull } of authored.open) {
    const id = pullId(pull);

    if (!grouped.has(id)) tickets.push({ id, pulls: [pull] });
  }

  return tickets;
};

// One approval is enough, so a request on a PR that's already approved no longer needs the owner.
const reviewGroups = (reviewing: GithubPull[], board: JiraBoard) => {
  const groups = new Map<string, Group>();

  for (const pull of reviewing.toSorted((a, b) => compareAscii(a.updatedAt, b.updatedAt))) {
    if (pull.state !== 'open' || pull.draft || pull.review === 'approved') continue;

    const key = pullTicket(pull, board.projectKeys);
    const id = key ?? pullId(pull);
    const existing = groups.get(id);

    if (existing) existing.pulls.push(pull);
    else groups.set(id, { id, key, pulls: [pull] });
  }

  return groups.values();
};

const extend = ({ item, since }: Entry, need: string, reason: string): Entry => ({
  since,
  item: { ...item, id: `${item.id}:${need}`, reason: `${item.reason} · ${reason}` },
});

const cover = ({ item, since }: Entry, pulls: GithubPull[]): Entry => ({
  since,
  item: { ...item, pulls: [...new Set([...item.pulls, ...pulls.map(pullId)])] },
});

const addPullRow = (
  rows: Map<string, Entry>,
  { id, key, pulls }: Group,
  governs: (key: string) => boolean,
) => {
  const found = rows.get(id);

  // A handoff that speaks of the PRs already says what's failing; feedback doesn't.
  if (found) {
    const row = cover(found, pulls);

    const failing = findings(
      FAILING,
      pulls.filter((pull) => !pull.draft),
    );

    rows.set(
      id,
      failing.length && row.item.state === 'feedback'
        ? extend(row, 'failing', failing.join(', '))
        : row,
    );

    return;
  }

  const handoff = pullHandoff(pulls, Boolean(key && governs(key)));

  if (!handoff) return;

  const { pull, state, action, reason } = handoff;

  rows.set(id, {
    item: {
      id: `pull:${id}:${state}`,
      kind: 'pull',
      state,
      key,
      label: key ?? pullName(pull),
      title: pull.title,
      action,
      reason,
      target: { kind: 'pull', repository: pull.repository, number: pull.number },
      pulls: pulls.map(pullId),
    },
    since: pull.updatedAt,
  });
};

const askedBy = (pulls: GithubPull[]) =>
  `by ${names.format([...new Set(pulls.map((pull) => pull.author))])} on ${which(pulls)}`;

const addReviewRow = (rows: Map<string, Entry>, { id, key, pulls }: Group) => {
  const row = rows.get(id);

  if (row) {
    rows.set(id, extend(cover(row, pulls), 'review', `review requested ${askedBy(pulls)}`));

    return;
  }

  const [first] = pulls;

  rows.set(id, {
    item: {
      id: `review:${id}`,
      kind: 'review',
      state: 'review',
      key,
      label: key ?? pullName(first),
      title: first.title,
      action: pulls.length > 1 ? `Review ${pulls.length} PRs` : 'Review PR',
      reason: `Requested ${askedBy(pulls)}`,
      target: { kind: 'pull', repository: first.repository, number: first.number },
      pulls: pulls.map(pullId),
    },
    since: first.updatedAt,
  });
};

const pullFacts = (id: string, pull: GithubPull | undefined) =>
  [
    id,
    pull?.checks === 'failed' && `failed@${pull.head ?? ''}`,
    pull?.mergeable === 'conflicting' && 'conflicting',
    pull?.review === 'changes' && 'changes',
  ]
    .filter(Boolean)
    .join(':');

// PRs in sorted order, since the reason names them as they were last updated.
const versioned = (item: NeedsYouItem, pulls: ReadonlyMap<string, GithubPull>): NeedsYouItem => {
  if (item.target.kind !== 'jira' && item.target.kind !== 'pull') return item;

  const facts = item.pulls.toSorted().map((id) => pullFacts(id, pulls.get(id)));

  return { ...item, version: [item.state, item.action, ...facts].join(' ') };
};

export const needsYouItems = ({ pulls, issues, board, shown, calendar }: NeedsYouInput) => {
  const authored = pulls?.authored ? indexAuthored(pulls.authored, board.projectKeys) : undefined;
  const lookup = issues?.length ? boardLookup(board) : undefined;

  const rows = new Map(
    issues?.length && lookup ? jiraEntries(issues, authored, shown, lookup) : [],
  );

  for (const { at, notify: _notify, ...need } of calendar ? calendarNeeds(calendar) : []) {
    rows.set(need.id, { item: { ...need, pulls: [] }, since: at });
  }

  // Until Jira is read, nothing says a ticket's PRs may merge; once it is, the board decides.
  const issueKeys = issues ? new Set(issues.map((issue) => issue.key)) : undefined;
  const governs = (key: string) => !issueKeys || issueKeys.has(key);

  if (authored) {
    for (const group of authoredGroups(authored)) {
      if (!group.key || !shown.has(group.key)) addPullRow(rows, group, governs);
    }
  }

  for (const group of reviewGroups(pulls?.reviewing ?? [], board)) {
    if (!group.key || !shown.has(group.key)) addReviewRow(rows, group);
  }

  const byId = new Map<string, GithubPull>();

  for (const pull of pulls?.authored ?? []) byId.set(pullId(pull), pull);

  for (const pull of pulls?.reviewing ?? []) byId.set(pullId(pull), pull);

  return [...rows.values()]
    .sort((a, b) => byUrgency(a.item, b.item) || compareAscii(a.since, b.since))
    .map(({ item }) => versioned(item, byId));
};
