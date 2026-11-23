// The Git panel's wire answers. The server owns every rule behind them: the graph's lanes, what an
// action loses, whether it conflicts and what undo restores. Clients only draw what these carry.
import * as z from 'zod/mini';

import type { PaletteKey } from './appearance/themes';

export const GIT_API_ROOT = '/api/git';

/**
 * Which checkout a request means: a conversation's, by its key, or a folder the Code view lists, by
 * its path. Every route takes one of the two in its query.
 */
export const GitTargetSchema = z.union([
  z.object({ key: z.string().check(z.minLength(1), z.maxLength(200)) }),
  z.object({ folder: z.string().check(z.minLength(1), z.maxLength(4096)) }),
]);

export type GitTarget = z.infer<typeof GitTargetSchema>;

const path = z.string().check(z.minLength(1), z.maxLength(4096));
const ref = z.string().check(z.minLength(1), z.maxLength(255));
const commitId = z.string().check(z.regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/));

export const GIT_CHANGES = [
  'added',
  'modified',
  'deleted',
  'renamed',
  'copied',
  'typechange',
  'untracked',
  'conflicted',
] as const;

/** One file's change. Line counts are missing for binary and untracked files. */
export const GitFileChangeSchema = z.object({
  path: z.string(),
  /** Where a renamed or copied file came from. */
  oldPath: z.optional(z.string()),
  change: z.enum(GIT_CHANGES),
  added: z.optional(z.number()),
  removed: z.optional(z.number()),
});

export type GitFileChange = z.infer<typeof GitFileChangeSchema>;

/** How far a branch is from another: commits only it has, and commits only the other has. */
export const GitDistanceSchema = z.object({
  name: z.string(),
  ahead: z.number(),
  behind: z.number(),
});

export type GitDistance = z.infer<typeof GitDistanceSchema>;

export const GIT_OPERATIONS = ['rebase', 'merge', 'cherry-pick', 'revert'] as const;

/** A rebase, merge or cherry-pick that stopped, waiting on conflicts or Continue. */
export const GitOperationSchema = z.object({
  kind: z.enum(GIT_OPERATIONS),
  /** What it applies onto or merges in, by name when Git recorded one. */
  onto: z.optional(z.string()),
  conflicts: z.array(z.string()),
  /** A rebase's step, counting from one, of `total`. */
  step: z.optional(z.number()),
  total: z.optional(z.number()),
});

export type GitOperation = z.infer<typeof GitOperationSchema>;

export const GitStatusSchema = z.object({
  /** The checked-out branch, or null when HEAD is detached. */
  branch: z.nullable(z.string()),
  /** HEAD's commit, or null before the first commit. */
  head: z.nullable(z.string()),
  /** The repository's default branch: origin's, else a local main or master. */
  defaultBranch: z.nullable(z.string()),
  upstream: z.nullable(GitDistanceSchema),
  /** Against the default branch; null on it or without one. */
  main: z.nullable(GitDistanceSchema),
  /** Where the branch left the default branch, the base of a rewrite of its own commits. */
  forkPoint: z.nullable(z.string()),
  /** The remotes a branch can be pushed to. */
  remotes: z.array(z.string()),
  operation: z.nullable(GitOperationSchema),
  staged: z.array(GitFileChangeSchema),
  unstaged: z.array(GitFileChangeSchema),
  /** Conversations whose agent is working in this checkout right now. Writes wait for them. */
  agents: z.array(z.string()),
});

export type GitStatus = z.infer<typeof GitStatusSchema>;

export const GIT_SIDES = ['staged', 'unstaged'] as const;

export const GitFileQuerySchema = z.object({ path, side: z.enum(GIT_SIDES) });

/** A hunk of a file's diff, by the id an action names it with. Lines count from one. */
export const GitHunkSchema = z.object({
  id: z.string(),
  header: z.string(),
  oldStart: z.number(),
  oldLines: z.number(),
  newStart: z.number(),
  newLines: z.number(),
});

export type GitHunk = z.infer<typeof GitHunkSchema>;

/** A file's diff as unified patch text, with its hunks in the patch's order. */
export const GitFileDiffSchema = z.object({
  path: z.string(),
  patch: z.string(),
  hunks: z.array(GitHunkSchema),
  binary: z.boolean(),
});

export type GitFileDiff = z.infer<typeof GitFileDiffSchema>;

export const GitPersonSchema = z.object({ name: z.string(), email: z.string() });

export const GIT_PILLS = ['head', 'branch', 'remote', 'tag'] as const;

/** A label on a commit. `current` marks the checked-out branch. */
export const GitPillSchema = z.object({
  kind: z.enum(GIT_PILLS),
  name: z.string(),
  current: z.optional(z.boolean()),
});

export type GitPill = z.infer<typeof GitPillSchema>;

export const GitCommitSummarySchema = z.object({
  id: z.string(),
  /** The id as short as Git abbreviates it in this repository. */
  short: z.string(),
  parents: z.array(z.string()),
  subject: z.string(),
  author: GitPersonSchema,
  /** When it was authored, as an ISO date. */
  date: z.string(),
  pills: z.array(GitPillSchema),
});

export type GitCommitSummary = z.infer<typeof GitCommitSummarySchema>;

/** The graph's lane palette, in the order lines take it; each is a theme palette colour. */
export const GIT_LANE_COLORS = [
  'blue',
  'green',
  'orange',
  'purple',
  'teal',
  'yellow',
  'red',
  'cyan',
] as const satisfies readonly PaletteKey[];

export type GitLaneColor = (typeof GIT_LANE_COLORS)[number];

/** The most lanes a graph page draws, and how many it draws when a client doesn't say. */
export const GIT_MAX_LANES = 50;
export const GIT_DEFAULT_LANES = 12;

/**
 * A line in a graph row between two lanes: the top half runs from the row's top edge to its middle,
 * the bottom half from its middle to its bottom edge. `color` stays with a line of history from row
 * to row and page to page.
 */
export const GitSegmentSchema = z.object({
  from: z.number(),
  to: z.number(),
  half: z.enum(['top', 'bottom']),
  color: z.enum(GIT_LANE_COLORS),
});

export type GitSegment = z.infer<typeof GitSegmentSchema>;

/**
 * A commit as the graph draws it. `lane` is its node's column. Past the page's lane cap, nodes and
 * lines share the overflow column, and `hidden` counts the lines folded into it at this row.
 */
export const GitGraphRowSchema = z.object({
  ...GitCommitSummarySchema.shape,
  lane: z.number(),
  color: z.enum(GIT_LANE_COLORS),
  segments: z.array(GitSegmentSchema),
  hidden: z.number(),
  /**
   * One of the checked-out branch's own commits, past where it left the default branch: the ones an
   * interactive rewrite may reorder, squash or fix up, onto status's `forkPoint`.
   */
  own: z.boolean(),
  /** Outside the focused branches' history or by another author, drawn faded. */
  dim: z.boolean(),
});

export type GitGraphRow = z.infer<typeof GitGraphRowSchema>;

/** This branch with its upstream and the default branch, or every branch, remote and tag. */
export const GIT_GRAPH_SCOPES = ['branch', 'all'] as const;

const refName = z.string().check(z.minLength(1), z.maxLength(255));
const email = z.string().check(z.minLength(1), z.maxLength(320));

/** What a focus or author filter does to the rest: fades it, or leaves it out. */
export const GIT_GRAPH_OTHERS = ['dim', 'hide'] as const;

/**
 * `lanes` caps the columns, the overflow column included. `remotes` false leaves remote branches
 * out of `all`. `focus` names branches whose history takes the leftmost lanes, with the rest
 * faded, or with `others: 'hide'` left out (tags and remotes too, unless named). `author`, by
 * email, given once or more, fades other authors' commits, or hides them, which leaves a list
 * newest first with no lines. `query` changes no rows: it finds commits by an id prefix of 4 or
 * more hex digits, their message, or their author's name or email, for the first page's
 * `search`. A page asked for by cursor keeps its first page's settings.
 */
export const GitGraphQuerySchema = z.object({
  scope: z._default(z.enum(GIT_GRAPH_SCOPES), 'branch'),
  lanes: z._default(
    z.coerce.number().check(z.int(), z.minimum(2), z.maximum(GIT_MAX_LANES)),
    GIT_DEFAULT_LANES,
  ),
  focus: z.optional(z.union([refName, z.array(refName).check(z.maxLength(100))])),
  others: z._default(z.enum(GIT_GRAPH_OTHERS), 'dim'),
  author: z.optional(z.union([email, z.array(email).check(z.maxLength(50))])),
  // Not z.stringbool(): its parsing would come with this schema into the web app's entry chunk.
  remotes: z._default(
    z.pipe(
      z.enum(['true', 'false']),
      z.transform((value) => value === 'true'),
    ),
    true,
  ),
  query: z.optional(z.string().check(z.minLength(1), z.maxLength(200))),
  cursor: z.optional(z.string().check(z.maxLength(200))),
});

export type GitGraphQuery = z.output<typeof GitGraphQuerySchema>;

/** The most matches a search lists; `total` counts them all. */
export const GIT_SEARCH_MATCHES = 1000;

/**
 * The commits a query found, in graph order, each with its row counting from the first page's
 * first, so a client loads pages until that row has come.
 */
export const GitGraphSearchSchema = z.object({
  total: z.number(),
  matches: z.array(z.object({ id: z.string(), row: z.number() })),
});

export type GitGraphSearch = z.infer<typeof GitGraphSearchSchema>;

/**
 * One page of the graph, newest first. `lanes` is how many columns the page draws, the overflow
 * column included; `overflow` is that column, when lines were folded into it, and `hidden` the most
 * lines it held on one row, for "+N branches". `search` answers the query on the first page, and
 * is null on the others and without one. `cursor` asks for the next page; a server that no longer
 * knows it, or whose refs have moved, answers 409 and the graph starts again.
 */
export const GitGraphPageSchema = z.object({
  rows: z.array(GitGraphRowSchema),
  search: z.nullable(GitGraphSearchSchema),
  lanes: z.number(),
  overflow: z.nullable(z.number()),
  hidden: z.number(),
  cursor: z.nullable(z.string()),
});

export type GitGraphPage = z.infer<typeof GitGraphPageSchema>;

export const GIT_REF_KINDS = ['branch', 'remote', 'tag'] as const;

/** A searched list the server pages: what to look for, and where the last page ended. */
export const GitAuthorsQuerySchema = z.object({
  query: z._default(z.string().check(z.maxLength(200)), ''),
  cursor: z.optional(z.string().check(z.maxLength(200))),
});

export const GitRefsQuerySchema = z.object({
  kind: z._default(z.enum(GIT_REF_KINDS), 'branch'),
  ...GitAuthorsQuerySchema.shape,
});

/** A branch, remote branch or tag, newest commit first. */
export const GitRefSchema = z.object({
  kind: z.enum(GIT_REF_KINDS),
  name: z.string(),
  target: z.string(),
  /** When its commit was made, as an ISO date. */
  date: z.string(),
  current: z.optional(z.boolean()),
  upstream: z.optional(GitDistanceSchema),
  /** The worktree it's checked out in, other than this one. */
  worktree: z.optional(z.string()),
});

export type GitRef = z.infer<typeof GitRefSchema>;

export const GitRefsPageSchema = z.object({
  refs: z.array(GitRefSchema),
  cursor: z.nullable(z.string()),
});

export type GitRefsPage = z.infer<typeof GitRefsPageSchema>;

/** Someone who authored commits on any branch, remote branch or tag, most commits first. */
export const GitAuthorSchema = z.object({ ...GitPersonSchema.shape, commits: z.number() });

export type GitAuthor = z.infer<typeof GitAuthorSchema>;

export const GitAuthorsPageSchema = z.object({
  authors: z.array(GitAuthorSchema),
  cursor: z.nullable(z.string()),
});

export type GitAuthorsPage = z.infer<typeof GitAuthorsPageSchema>;

export const GitCommitQuerySchema = z.object({ id: commitId });

export const GitCommitFileQuerySchema = z.object({ id: commitId, path });

export const GitCommitSchema = z.object({
  ...GitCommitSummarySchema.shape,
  /** The message past its subject. */
  body: z.string(),
  committer: GitPersonSchema,
  /** Against the first parent; a root commit against nothing. */
  files: z.array(GitFileChangeSchema),
});

export type GitCommit = z.infer<typeof GitCommitSchema>;

/** Files and folders by path, or one hunk of one file's diff. */
export const GitSelectionSchema = z.union([
  z.object({ paths: z.array(path).check(z.minLength(1), z.maxLength(1000)) }),
  z.object({ path, hunk: z.string().check(z.minLength(1), z.maxLength(100)) }),
]);

export type GitSelection = z.infer<typeof GitSelectionSchema>;

export const REWRITE_STEPS = ['pick', 'squash', 'fixup'] as const;

export const GIT_RESET_MODES = ['soft', 'mixed', 'hard'] as const;

/**
 * Everything the panel can ask of a checkout. Rebase, rewrite, pull and commit work on the checked-out
 * branch; merge, fast-forward and cherry-pick can land on a branch no worktree has checked out.
 */
export const GitActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stage'), selection: GitSelectionSchema }),
  z.object({ kind: z.literal('unstage'), selection: GitSelectionSchema }),
  /** Unstaged changes go back to the index, untracked files are removed; staged ones stay. */
  z.object({ kind: z.literal('discard'), selection: GitSelectionSchema }),
  z.object({
    kind: z.literal('commit'),
    message: z.string().check(z.minLength(1), z.maxLength(20_000)),
  }),
  z.object({ kind: z.literal('pull') }),
  z.object({
    kind: z.literal('push'),
    branch: ref,
    remote: z._default(ref, 'origin'),
    /** --force-with-lease, for a branch whose pushed commits were rewritten. */
    force: z._default(z.boolean(), false),
  }),
  /** `autostash` stashes changed tracked files first and puts them back after. */
  z.object({ kind: z.literal('rebase'), onto: ref, autostash: z.optional(z.boolean()) }),
  z.object({ kind: z.literal('merge'), branch: ref, into: ref }),
  z.object({ kind: z.literal('fast-forward'), branch: ref, to: ref }),
  z.object({
    kind: z.literal('cherry-pick'),
    commits: z.array(commitId).check(z.minLength(1), z.maxLength(100)),
    onto: ref,
  }),
  /**
   * The checked-out branch's commits after `base`, oldest first, in their new order. A squash or
   * fixup joins the commit before it.
   */
  z.object({
    kind: z.literal('rewrite'),
    base: commitId,
    autostash: z.optional(z.boolean()),
    steps: z
      .array(z.object({ commit: commitId, step: z.enum(REWRITE_STEPS) }))
      .check(z.minLength(1), z.maxLength(1000)),
  }),
  z.object({ kind: z.literal('branch-create'), name: ref, at: ref }),
  /** A local branch, a remote branch (through a local one of its name), or a tag or commit detached. */
  z.object({ kind: z.literal('checkout'), ref }),
  /** A new commit on the checked-out branch that undoes this one. */
  z.object({ kind: z.literal('revert'), commit: commitId }),
  /** Moves the checked-out branch to `to`: `soft` keeps changes staged, `mixed` unstaged, `hard` drops them. */
  z.object({ kind: z.literal('reset'), to: commitId, mode: z.enum(GIT_RESET_MODES) }),
  z.object({ kind: z.literal('branch-delete'), name: ref }),
  z.object({ kind: z.literal('continue') }),
  z.object({ kind: z.literal('abort') }),
]);

export type GitAction = z.infer<typeof GitActionSchema>;

export type GitActionKind = GitAction['kind'];

/**
 * What an action would do, said for the owner: "Rebase TEST-431 (3 commits) onto main". `refused`
 * says why it can't run now, `lost` what it would throw away, and `conflicts` the files it would
 * stop on, when Git can tell without touching the checkout. An action that loses anything runs only
 * with this preview's `confirm`, which stops working once the checkout moves. `alternatives` are
 * the actions to offer instead, like rebase or merge for a pull whose branches have diverged.
 */
export const GitPreviewSchema = z.object({
  summary: z.string(),
  refused: z.optional(z.string()),
  lost: z.array(z.string()),
  /** What it carries, one line each, like the commits a push sends up. */
  details: z.array(z.string()),
  conflicts: z.optional(z.array(z.string())),
  undoable: z.boolean(),
  confirm: z.optional(z.string()),
  /** Each with a short label for a menu, like "Rebase onto upstream". */
  alternatives: z.array(z.object({ label: z.string(), action: GitActionSchema })),
});

export type GitPreview = z.infer<typeof GitPreviewSchema>;

/** `override` runs it while an agent works in the checkout. */
export const GitActionRequestSchema = z.object({
  action: GitActionSchema,
  confirm: z.optional(z.string().check(z.maxLength(1000))),
  override: z._default(z.boolean(), false),
});

export type GitActionRequest = z.infer<typeof GitActionRequestSchema>;

export const GIT_REFUSALS = ['agent-running', 'confirm', 'changed', 'not-allowed'] as const;

/**
 * How an action went. `refused` changed nothing: an agent is working (send `override`), it needs a
 * preview's `confirm`, the checkout moved since the preview, or it isn't allowed here. `stopped`
 * left an operation waiting on conflicts. `failed` carries Git's own words, like a hook's.
 */
export const GitActionResultSchema = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('done'),
    message: z.string(),
    /** The undo entry it made, when it moved history. */
    undo: z.optional(z.string()),
  }),
  z.object({
    outcome: z.literal('refused'),
    reason: z.enum(GIT_REFUSALS),
    message: z.string(),
  }),
  z.object({ outcome: z.literal('stopped'), message: z.string(), operation: GitOperationSchema }),
  z.object({ outcome: z.literal('failed'), message: z.string(), output: z.string() }),
]);

export type GitActionResult = z.infer<typeof GitActionResultSchema>;

/** A ref an action moved, made or deleted; a missing side means it didn't exist then. */
export const GitRefMoveSchema = z.object({
  ref: z.string(),
  before: z.optional(z.string()),
  after: z.optional(z.string()),
});

/** One history change Visor made here, newest first, read back from the reflog. */
export const GitUndoEntrySchema = z.object({
  id: z.string(),
  summary: z.string(),
  at: z.string(),
  moves: z.array(GitRefMoveSchema),
  /** Why it can't be undone now, like a ref that moved again since. */
  blocked: z.optional(z.string()),
});

export type GitUndoEntry = z.infer<typeof GitUndoEntrySchema>;

export const GitUndoListSchema = z.object({ entries: z.array(GitUndoEntrySchema) });

export const GitUndoRequestSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(100)),
  override: z._default(z.boolean(), false),
});

export const GIT_ASK_INTENTS = ['commit', 'resolve', 'explain'] as const;

/**
 * Asks Visor to commit the changes, resolve the conflicts, or explain a commit, in the target's
 * checkout.
 */
export const GitAskSchema = z.discriminatedUnion('intent', [
  z.object({ intent: z.enum(['commit', 'resolve']) }),
  z.object({ intent: z.literal('explain'), commit: commitId }),
]);

export type GitAsk = z.infer<typeof GitAskSchema>;

/** A commit id as written in a message: 7 to 64 hex digits, a short one or a whole one. */
export const COMMIT_MENTION = /^[a-f0-9]{7,64}$/;

/**
 * Where a message may name a commit: a whole word of 7 to 40 lowercase hex digits with a letter and
 * a digit in it, so years, counts and words like "defaced" aren't asked about.
 */
export const COMMIT_IN_TEXT =
  /(?<![\w-])(?=[a-f0-9]*[a-f])(?=[a-f0-9]*[0-9])[a-f0-9]{7,40}(?![\w-])/g;

/** The ids a text may name, each once, in the order it names them. */
export const commitCandidates = (text: string) => [...new Set(text.match(COMMIT_IN_TEXT) ?? [])];

/** Commit ids a message names, to find which name a commit in the target's checkout. */
export const GitResolveSchema = z.object({
  hashes: z.array(z.string().check(z.regex(COMMIT_MENTION))).check(z.minLength(1), z.maxLength(50)),
});

/** What a written id names: one commit, none, or more than one it can't tell apart. */
export const GitResolvedCommitSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('found'), id: z.string(), short: z.string(), subject: z.string() }),
  z.object({ state: z.literal('missing') }),
  z.object({ state: z.literal('ambiguous') }),
]);

export type GitResolvedCommit = z.infer<typeof GitResolvedCommitSchema>;

/** Each id asked about, as it was asked, with what it names. */
export const GitResolvedSchema = z.object({
  commits: z.record(z.string(), GitResolvedCommitSchema),
});

export type GitResolved = z.infer<typeof GitResolvedSchema>;

/** The conversation asked: a chat's own, or for a Code folder, a chat started in it. */
export const GitAskResultSchema = z.object({ key: z.string() });

const route = <Method extends 'GET' | 'POST'>(method: Method, path: string) =>
  ({ method, path: `${GIT_API_ROOT}${path}` }) as const;

/**
 * Every route, its method, and what it reads and answers. Each also takes a GitTarget in its query.
 * `409` from graph means its cursor is gone or its refs moved, so the graph starts again.
 */
export const GIT_ROUTES = {
  status: { ...route('GET', '/status'), answer: GitStatusSchema },
  file: { ...route('GET', '/file'), query: GitFileQuerySchema, answer: GitFileDiffSchema },
  graph: { ...route('GET', '/graph'), query: GitGraphQuerySchema, answer: GitGraphPageSchema },
  refs: { ...route('GET', '/refs'), query: GitRefsQuerySchema, answer: GitRefsPageSchema },
  authors: {
    ...route('GET', '/authors'),
    query: GitAuthorsQuerySchema,
    answer: GitAuthorsPageSchema,
  },
  commit: { ...route('GET', '/commit'), query: GitCommitQuerySchema, answer: GitCommitSchema },
  commitFile: {
    ...route('GET', '/commit/file'),
    query: GitCommitFileQuerySchema,
    answer: GitFileDiffSchema,
  },
  preview: { ...route('POST', '/preview'), body: GitActionSchema, answer: GitPreviewSchema },
  action: {
    ...route('POST', '/action'),
    body: GitActionRequestSchema,
    answer: GitActionResultSchema,
  },
  undoList: { ...route('GET', '/undo'), answer: GitUndoListSchema },
  undo: { ...route('POST', '/undo'), body: GitUndoRequestSchema, answer: GitActionResultSchema },
  ask: { ...route('POST', '/ask'), body: GitAskSchema, answer: GitAskResultSchema },
  resolve: { ...route('POST', '/resolve'), body: GitResolveSchema, answer: GitResolvedSchema },
} as const;
