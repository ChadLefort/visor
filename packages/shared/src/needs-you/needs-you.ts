import * as z from 'zod/mini';

import { pullId, pullTicket } from '../github/github';
import type { GithubPull, GithubPulls } from '../github/github';
import { pullStanding } from '../github/github-stage';
import { boardStage, boardStatuses } from '../jira/jira-panel';
import type { JiraBoard, JiraIssue } from '../jira/jira-panel';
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

export const byUrgency = (a: Pick<NeedsYouItem, 'state'>, b: Pick<NeedsYouItem, 'state'>) =>
  STATES.indexOf(a.state) - STATES.indexOf(b.state);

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

const linkedPulls = (key: string, pulls: GithubPull[], board: JiraBoard) => {
  const open = pulls.filter((pull) => pull.state === 'open');

  const stacks = new Set(
    open.filter((pull) => pull.stack && pullTicket(pull, board.projectKeys) === key).map(stackOf),
  );

  return open.filter((pull) => {
    const ticket = pullTicket(pull, board.projectKeys);

    return ticket === key || (!ticket && stacks.has(stackOf(pull)));
  });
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
  board: JiraBoard,
): Handoff | undefined => {
  const stage = boardStage(board, issue);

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
      action: `Move to ${boardStatuses(board, 'testing')[0] ?? 'QA'}`,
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
  authored: GithubPull[] | undefined,
  shown: ReadonlySet<string>,
  board: JiraBoard,
) =>
  issues.flatMap((issue): [string, Entry][] => {
    if (!issue.mine || issue.statusCategory === 'done' || shown.has(issue.key)) return [];

    const linked = authored && linkedPulls(issue.key, authored, board);
    const handoff = jiraHandoff(issue, linked, board);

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

const authoredGroups = (authored: GithubPull[], board: JiraBoard): Group[] => {
  const open = authored.filter((pull) => pull.state === 'open');
  const keys = [...new Set(open.flatMap((pull) => pullTicket(pull, board.projectKeys) ?? []))];
  const tickets = keys.map((key) => ({ id: key, key, pulls: linkedPulls(key, open, board) }));
  const grouped = new Set(tickets.flatMap((group) => group.pulls.map(pullId)));

  return [
    ...tickets,
    ...open
      .filter((pull) => !grouped.has(pullId(pull)))
      .map((pull) => ({ id: pullId(pull), pulls: [pull] })),
  ];
};

// One approval is enough, so a request on a PR that's already approved no longer needs the owner.
const reviewGroups = (reviewing: GithubPull[], board: JiraBoard) => {
  const groups = new Map<string, Group>();

  for (const pull of reviewing.toSorted((a, b) => a.updatedAt.localeCompare(b.updatedAt))) {
    if (pull.state !== 'open' || pull.draft || pull.review === 'approved') continue;

    const key = pullTicket(pull, board.projectKeys);
    const id = key ?? pullId(pull);

    groups.set(id, { id, key, pulls: [...(groups.get(id)?.pulls ?? []), pull] });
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
  const rows = new Map(jiraEntries(issues ?? [], pulls?.authored, shown, board));

  for (const { at, notify: _notify, ...need } of calendar ? calendarNeeds(calendar) : []) {
    rows.set(need.id, { item: { ...need, pulls: [] }, since: at });
  }

  // Until Jira is read, nothing says a ticket's PRs may merge; once it is, the board decides.
  const governs = (key: string) => !issues || issues.some((issue) => issue.key === key);

  for (const group of authoredGroups(pulls?.authored ?? [], board)) {
    if (!group.key || !shown.has(group.key)) addPullRow(rows, group, governs);
  }

  for (const group of reviewGroups(pulls?.reviewing ?? [], board)) {
    if (!group.key || !shown.has(group.key)) addReviewRow(rows, group);
  }

  const byId = new Map(
    [...(pulls?.authored ?? []), ...(pulls?.reviewing ?? [])].map((pull) => [pullId(pull), pull]),
  );

  return [...rows.values()]
    .sort((a, b) => byUrgency(a.item, b.item) || a.since.localeCompare(b.since))
    .map(({ item }) => versioned(item, byId));
};
