// What needs the owner besides the agents: events about to start and due todos, then Jira
// handoffs, their own PRs and review requests, one row per ticket.
import * as z from 'zod/mini';

import { type GithubPull, type GithubPulls, pullId, pullTicket } from './github';
import { boardStage, boardStatuses, type JiraBoard, type JiraIssue } from './jira-panel';
import { LinkMemberSchema } from './link';
import { ModelFallbackSchema } from './models/model-availability';
import {
  calendarNeeds,
  type CalendarNeedsInput,
  CalendarNeedTargetSchema,
} from './needs-you-calendar';

type PullStanding = 'changes' | 'failing' | 'ready' | 'waiting' | 'draft' | 'closed';

/** Needs you rows shown before "Show more", the same in the app and in `visor`. */
export const NEEDS_YOU_SHOWN = 7;

// Ready only once GitHub says so; checks that haven't reported or an unknown merge state wait.
export const pullStanding = (pull: GithubPull): PullStanding => {
  if (pull.state !== 'open') return 'closed';

  if (pull.draft) return 'draft';

  if (pull.review === 'changes') return 'changes';

  if (pull.checks === 'failed' || pull.mergeable === 'conflicting') return 'failing';

  return pull.review === 'approved' && pull.checks === 'passed' && pull.mergeable === 'mergeable'
    ? 'ready'
    : 'waiting';
};

// What can't wait comes first, then ready to merge, what's blocked or failing, then feedback, with
// reviews last.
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

const MODEL_PAGES: Record<Extract<NeedsYouTarget, { kind: 'model' }>['view'], string> = {
  cron: '/bot',
  heartbeat: '/bot/heartbeat',
  voice: '/bot/connectors',
  memory: '/settings/memory',
  models: '/settings/models',
};

/**
 * The page of the app a Needs you row opens, without the search the web adds to pick out its event
 * or todo: for opening it on another instance, and for clients like the iPhone app.
 */
export const needPage = (target: NeedsYouTarget) => {
  switch (target.kind) {
    case 'jira':
      return `/jira/${target.key}`;
    case 'pull':
      return `/github/${target.repository}/pull/${target.number}`;
    case 'todo':
      return '/todos';
    case 'model':
      return MODEL_PAGES[target.view];
    case 'server':
      return `/servers/${encodeURIComponent(target.id)}`;
    case 'event':
      return '/calendar';
  }
};

export const NeedsYouItemSchema = z.object({
  /** Names the need, like a notice's id, so a new need for the same ticket is a new item. */
  id: z.string(),
  kind: z.enum(['jira', 'pull', 'review', 'event', 'todo', 'model', 'server']),
  state: z.enum(STATES),
  /** The Jira ticket, when one is known. */
  key: z.optional(z.string()),
  /** What the row leads with: the ticket, or else the pull request. */
  label: z.string(),
  title: z.string(),
  /** What to do, like Merge PRs. */
  action: z.string(),
  /** Why, like QA passed with the PRs approved and passing. */
  reason: z.string(),
  /** A calendar row's time, calendar and reminder in one line, for its tooltip. */
  detail: z.optional(z.string()),
  /** A todo due on an earlier day. */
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
  /** The linked instance that listed it, for a row this instance has from another. */
  instance: z.optional(LinkMemberSchema),
});

export type NeedsYouItem = z.infer<typeof NeedsYouItemSchema>;

export type NeedsYouInput = {
  pulls?: GithubPulls;
  /** The Jira board; empty without Jira, and missing until it's read. */
  issues?: JiraIssue[];
  /** The board that names tickets and says what each lane means. */
  board: JiraBoard;
  /** Tickets the agents' rows already show, which keep that one row. */
  shown: ReadonlySet<string>;
  /** Calendar events and todos, where the dashboard has them. */
  calendar?: CalendarNeedsInput;
};

/** Needs in the order Needs you lists them, by what can wait least. */
export const byUrgency = (a: Pick<NeedsYouItem, 'state'>, b: Pick<NeedsYouItem, 'state'>) =>
  STATES.indexOf(a.state) - STATES.indexOf(b.state);

type Handoff = { state: NeedsYouState; action: string; reason: string };

const names = new Intl.ListFormat('en', { type: 'conjunction' });

const pullName = (pull: GithubPull) =>
  `${pull.repository.slice(pull.repository.indexOf('/') + 1)}#${pull.number}`;

// A couple of pull requests by name and more by count, so a stack's reason stays short.
const which = (pulls: GithubPull[]) =>
  pulls.length > 2 ? `${pulls.length} PRs` : names.format(pulls.map(pullName));

const sentence = (parts: string[]) => {
  const text = parts.join(', ');

  return text.charAt(0).toUpperCase() + text.slice(1);
};

const stackOf = (pull: GithubPull) => (pull.stack ? `${pull.repository}#${pull.stack.number}` : '');

// A ticket's open pull requests: those named after it, and the rest of their stacks unless a part
// names another ticket.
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

// What GitHub hasn't settled, which doesn't block a merge but doesn't make it ready either.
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

// QA passed and assigned back is the big handoff, so it always shows, claiming ready only on
// evidence: unread or missing pull requests and unsettled checks say so instead.
const qaHandoff = (pulls: GithubPull[] | undefined): Handoff => {
  const check = (reason: string): Handoff => ({
    state: 'qa-passed',
    action: 'Check PRs',
    reason: `QA passed · ${reason}`,
  });

  if (!pulls) return check('checking PRs');

  if (!pulls.length) return check('no open PR found');

  const blockers = findings(BLOCKERS, pulls);

  if (blockers.length)
    return {
      state: 'merge-blocked',
      action: 'Unblock merge',
      reason: `QA passed · merge blocked: ${blockers.join(', ')}`,
    };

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

  if (changes.length)
    return {
      state: 'feedback',
      action: 'Address review feedback',
      reason: `Changes requested on ${which(changes)}`,
    };

  // A PR that conflicts or fails checks isn't ready for QA, so its own row asks for the fix.
  if (
    stage === 'review' &&
    pulls.every(
      (pull) =>
        !pull.draft && pull.review === 'approved' && !FAILING.some(({ test }) => test(pull)),
    )
  )
    return {
      state: 'ready-for-qa',
      action: `Move to ${boardStatuses(board, 'testing')[0] ?? 'QA'}`,
      reason: `${issue.status} · ${which(pulls)} approved`,
    };

  return undefined;
};

// The owner's own pull requests: what fails, then feedback, then a merge once every one is ready,
// unless a ticket on the board decides when that is. Drafts and waiting work need nothing.
const pullHandoff = (
  pulls: GithubPull[],
  governed: boolean,
): (Handoff & { pull: GithubPull }) | undefined => {
  const open = pulls.filter((pull) => !pull.draft);
  const broken = open.filter((pull) => FAILING.some(({ test }) => test(pull)));
  const changes = open.filter((pull) => pull.review === 'changes');
  const [pull] = [...broken, ...changes, ...pulls];

  if (broken.length)
    return {
      state: 'failing',
      action: broken.some((item) => item.checks === 'failed') ? 'Fix checks' : 'Resolve conflicts',
      reason: sentence([
        ...findings(FAILING, broken),
        ...(changes.length ? [`changes requested on ${which(changes)}`] : []),
      ]),
      pull,
    };

  if (changes.length)
    return {
      state: 'feedback',
      action: 'Address review feedback',
      reason: `Changes requested on ${which(changes)}`,
      pull,
    };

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

/** Pull requests under one row: a ticket's, or a single one that names no ticket. */
type Group = { id: string; key?: string; pulls: GithubPull[] };

// The owner's open pull requests by ticket, with a stack's unnamed parts in its ticket's group.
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

// Review requests by ticket, or by pull request when it names none, oldest first. One approval
// is enough, so a request on a PR that's already approved no longer needs the owner.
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

// Another need joins a ticket's row, which says it too.
const extend = ({ item, since }: Entry, need: string, reason: string): Entry => ({
  since,
  item: { ...item, id: `${item.id}:${need}`, reason: `${item.reason} · ${reason}` },
});

// Pull requests that join a ticket's row are its to show, whether or not it says more.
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

// What a PR says that a row might: its problems, with the commit checks fail on.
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

/**
 * What the owner needs to do outside the agents' rows: what's starting or due, then one row per
 * ticket, the closest to done first, each the longest waiting first. A ticket's own PRs and review
 * requests join its handoff.
 */
export const needsYouItems = ({ pulls, issues, board, shown, calendar }: NeedsYouInput) => {
  const rows = new Map(jiraEntries(issues ?? [], pulls?.authored, shown, board));

  for (const { at, notify: _notify, ...need } of calendar ? calendarNeeds(calendar) : [])
    rows.set(need.id, { item: { ...need, pulls: [] }, since: at });

  // Until Jira is read, nothing says a ticket's PRs may merge; once it is, the board decides.
  const governs = (key: string) => !issues || issues.some((issue) => issue.key === key);

  for (const group of authoredGroups(pulls?.authored ?? [], board))
    if (!group.key || !shown.has(group.key)) addPullRow(rows, group, governs);

  for (const group of reviewGroups(pulls?.reviewing ?? [], board))
    if (!group.key || !shown.has(group.key)) addReviewRow(rows, group);

  const byId = new Map(
    [...(pulls?.authored ?? []), ...(pulls?.reviewing ?? [])].map((pull) => [pullId(pull), pull]),
  );

  return [...rows.values()]
    .sort((a, b) => byUrgency(a.item, b.item) || a.since.localeCompare(b.since))
    .map(({ item }) => versioned(item, byId));
};
