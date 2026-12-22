import * as z from 'zod/mini';

import type { PaletteKey } from '../appearance/themes';
import { identifier, MAX_MODEL_ID_LENGTH, MAX_PROVIDER_LENGTH } from '../models/model-preferences';
import { COMMIT_RESOLVE_PATH, GitResolvedSchema, GitResolveSchema, OBJECT_ID } from './commit-ids';

export const GIT_API_ROOT = '/api/git';
export const GIT_AVATAR_PATH = `${GIT_API_ROOT}/avatar`;

export const GitTargetSchema = z.union([
  z.object({ key: z.string().check(z.minLength(1), z.maxLength(200)) }),
  z.object({ folder: z.string().check(z.minLength(1), z.maxLength(4096)) }),
]);

export type GitTarget = z.infer<typeof GitTargetSchema>;

const path = z.string().check(z.minLength(1), z.maxLength(4096));
const ref = z.string().check(z.minLength(1), z.maxLength(255));
const commitId = z.string().check(z.regex(OBJECT_ID));
const email = z.string().check(z.minLength(1), z.maxLength(320));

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

export const CHANGE_LETTERS: Record<(typeof GIT_CHANGES)[number], string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  typechange: 'T',
  untracked: 'U',
  conflicted: '!',
};

export const GitFileChangeSchema = z.object({
  path: z.string(),
  oldPath: z.optional(z.string()),
  change: z.enum(GIT_CHANGES),
  added: z.optional(z.number()),
  removed: z.optional(z.number()),
});

export type GitFileChange = z.infer<typeof GitFileChangeSchema>;

export const GitDistanceSchema = z.object({
  name: z.string(),
  ahead: z.number(),
  behind: z.number(),
});

export type GitDistance = z.infer<typeof GitDistanceSchema>;

export const GIT_OPERATIONS = ['rebase', 'merge', 'cherry-pick', 'revert'] as const;

export const GitOperationSchema = z.object({
  kind: z.enum(GIT_OPERATIONS),
  onto: z.optional(z.string()),
  conflicts: z.array(z.string()),
  step: z.optional(z.number()),
  total: z.optional(z.number()),
});

export type GitOperation = z.infer<typeof GitOperationSchema>;

const GitStatusSchema = z.object({
  branch: z.nullable(z.string()),
  head: z.nullable(z.string()),
  defaultBranch: z.nullable(z.string()),
  upstream: z.nullable(GitDistanceSchema),
  main: z.nullable(GitDistanceSchema),
  forkPoint: z.nullable(z.string()),
  remotes: z.array(z.string()),
  operation: z.nullable(GitOperationSchema),
  staged: z.array(GitFileChangeSchema),
  unstaged: z.array(GitFileChangeSchema),
  agents: z.array(z.string()),
});

export type GitStatus = z.infer<typeof GitStatusSchema>;

export const GRAPH_MOVED_STATUS = 409;

export const GIT_SIDES = ['staged', 'unstaged'] as const;

export const GitFileQuerySchema = z.object({ path, side: z.enum(GIT_SIDES) });

export const GitHunkSchema = z.object({
  id: z.string(),
  header: z.string(),
  oldStart: z.number(),
  oldLines: z.number(),
  newStart: z.number(),
  newLines: z.number(),
  text: z.string(),
});

export type GitHunk = z.infer<typeof GitHunkSchema>;

const GitFileDiffSchema = z.object({
  path: z.string(),
  patch: z.string(),
  head: z.string(),
  hunks: z.array(GitHunkSchema),
  binary: z.boolean(),
});

export type GitFileDiff = z.infer<typeof GitFileDiffSchema>;

export const hunkAsPatch = (head: string, hunk: Pick<GitHunk, 'text'>) => `${head}\n${hunk.text}\n`;

export const GitPersonSchema = z.object({ name: z.string(), email: z.string() });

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

export const GitAuthorPersonSchema = z.object({
  ...GitPersonSchema.shape,
  avatar: z.nullable(z.string()),
  tone: z.enum(GIT_LANE_COLORS),
});

export type GitAuthorPerson = z.infer<typeof GitAuthorPersonSchema>;

export const GIT_PILLS = ['head', 'branch', 'remote', 'tag'] as const;

export const GitPillSchema = z.object({
  kind: z.enum(GIT_PILLS),
  name: z.string(),
  current: z.optional(z.boolean()),
});

export type GitPill = z.infer<typeof GitPillSchema>;

export const GitCommitSummarySchema = z.object({
  id: z.string(),
  short: z.string(),
  parents: z.array(z.string()),
  subject: z.string(),
  author: GitAuthorPersonSchema,
  date: z.string(),
  pills: z.array(GitPillSchema),
});

export const GIT_MAX_LANES = 50;
const GIT_DEFAULT_LANES = 12;

export const GitSegmentSchema = z.object({
  from: z.number(),
  to: z.number(),
  half: z.enum(['top', 'bottom']),
  color: z.enum(GIT_LANE_COLORS),
});

export type GitSegment = z.infer<typeof GitSegmentSchema>;

export const GitGraphRowSchema = z.object({
  ...GitCommitSummarySchema.shape,
  lane: z.number(),
  color: z.enum(GIT_LANE_COLORS),
  segments: z.array(GitSegmentSchema),
  hidden: z.number(),
  own: z.boolean(),
  dim: z.boolean(),
});

export type GitGraphRow = z.infer<typeof GitGraphRowSchema>;

export const GIT_GRAPH_SCOPES = ['branch', 'all'] as const;

export const GIT_GRAPH_OTHERS = ['dim', 'hide'] as const;

export const GitGraphQuerySchema = z.object({
  scope: z._default(z.enum(GIT_GRAPH_SCOPES), 'branch'),
  lanes: z._default(
    z.coerce.number().check(z.int(), z.minimum(2), z.maximum(GIT_MAX_LANES)),
    GIT_DEFAULT_LANES,
  ),
  focus: z.optional(z.union([ref, z.array(ref).check(z.maxLength(100))])),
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

export const GIT_SEARCH_MATCHES = 1000;

export const GitGraphSearchSchema = z.object({
  total: z.number(),
  matches: z.array(z.object({ id: z.string(), row: z.number() })),
});

export type GitGraphSearch = z.infer<typeof GitGraphSearchSchema>;

const GitGraphPageSchema = z.object({
  rows: z.array(GitGraphRowSchema),
  search: z.nullable(GitGraphSearchSchema),
  lanes: z.number(),
  overflow: z.nullable(z.number()),
  hidden: z.number(),
  cursor: z.nullable(z.string()),
});

export const GIT_REF_KINDS = ['branch', 'remote', 'tag'] as const;

export const GitAuthorsQuerySchema = z.object({
  query: z._default(z.string().check(z.maxLength(200)), ''),
  cursor: z.optional(z.string().check(z.maxLength(200))),
});

export const GitRefsQuerySchema = z.object({
  kind: z._default(z.enum(GIT_REF_KINDS), 'branch'),
  ...GitAuthorsQuerySchema.shape,
});

export const GitRefSchema = z.object({
  kind: z.enum(GIT_REF_KINDS),
  name: z.string(),
  target: z.string(),
  date: z.string(),
  current: z.optional(z.boolean()),
  upstream: z.optional(GitDistanceSchema),
  worktree: z.optional(z.string()),
});

export type GitRef = z.infer<typeof GitRefSchema>;

const GitRefsPageSchema = z.object({
  refs: z.array(GitRefSchema),
  cursor: z.nullable(z.string()),
});

export type GitRefsPage = z.infer<typeof GitRefsPageSchema>;

const GitAuthorsPageSchema = z.object({
  authors: z.array(GitAuthorPersonSchema),
  cursor: z.nullable(z.string()),
});

export type GitAuthorsPage = z.infer<typeof GitAuthorsPageSchema>;

export const GitCommitQuerySchema = z.object({ id: commitId });

export const GitCommitFileQuerySchema = z.object({ id: commitId, path });

const GitCommitSchema = z.object({
  ...GitCommitSummarySchema.shape,
  body: z.string(),
  committer: GitPersonSchema,
  files: z.array(GitFileChangeSchema),
});

export type GitCommit = z.infer<typeof GitCommitSchema>;

export const GitSelectionSchema = z.union([
  z.object({ paths: z.array(path).check(z.minLength(1), z.maxLength(1000)) }),
  z.object({ path, hunk: z.string().check(z.minLength(1), z.maxLength(100)) }),
]);

export type GitSelection = z.infer<typeof GitSelectionSchema>;

export const REWRITE_STEPS = ['pick', 'squash', 'fixup'] as const;

export const GIT_RESET_MODES = ['soft', 'mixed', 'hard'] as const;

export const MAX_COMMIT_MESSAGE_LENGTH = 20_000;

export const GitActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stage'), selection: GitSelectionSchema }),
  z.object({ kind: z.literal('unstage'), selection: GitSelectionSchema }),
  z.object({ kind: z.literal('discard'), selection: GitSelectionSchema }),
  z.object({
    kind: z.literal('commit'),
    message: z.string().check(z.minLength(1), z.maxLength(MAX_COMMIT_MESSAGE_LENGTH)),
  }),
  z.object({ kind: z.literal('pull') }),
  z.object({
    kind: z.literal('push'),
    branch: ref,
    remote: z._default(ref, 'origin'),
    force: z._default(z.boolean(), false),
  }),
  z.object({ kind: z.literal('rebase'), onto: ref, autostash: z.optional(z.boolean()) }),
  z.object({ kind: z.literal('merge'), branch: ref, into: ref }),
  z.object({ kind: z.literal('fast-forward'), branch: ref, to: ref }),
  z.object({
    kind: z.literal('cherry-pick'),
    commits: z.array(commitId).check(z.minLength(1), z.maxLength(100)),
    onto: ref,
  }),
  z.object({
    kind: z.literal('rewrite'),
    base: commitId,
    autostash: z.optional(z.boolean()),
    steps: z
      .array(z.object({ commit: commitId, step: z.enum(REWRITE_STEPS) }))
      .check(z.minLength(1), z.maxLength(1000)),
  }),
  z.object({ kind: z.literal('branch-create'), name: ref, at: ref }),
  z.object({ kind: z.literal('checkout'), ref }),
  z.object({ kind: z.literal('revert'), commit: commitId }),
  z.object({ kind: z.literal('reset'), to: commitId, mode: z.enum(GIT_RESET_MODES) }),
  z.object({ kind: z.literal('branch-delete'), name: ref }),
  z.object({ kind: z.literal('continue') }),
  z.object({ kind: z.literal('abort') }),
]);

export type GitAction = z.infer<typeof GitActionSchema>;

export const GIT_ACTION_VERBS: Record<GitAction['kind'], string> = {
  stage: 'Stage',
  unstage: 'Unstage',
  discard: 'Discard changes',
  commit: 'Commit',
  pull: 'Pull',
  push: 'Push',
  rebase: 'Rebase',
  merge: 'Merge',
  'fast-forward': 'Fast-forward',
  'cherry-pick': 'Cherry-pick',
  rewrite: 'Rewrite history',
  'branch-create': 'Create branch',
  checkout: 'Check out',
  revert: 'Revert',
  reset: 'Reset',
  'branch-delete': 'Delete branch',
  continue: 'Continue',
  abort: 'Abort',
};

const GitPreviewSchema = z.object({
  summary: z.string(),
  refused: z.optional(z.string()),
  lost: z.array(z.string()),
  details: z.array(z.string()),
  conflicts: z.optional(z.array(z.string())),
  undoable: z.boolean(),
  confirm: z.optional(z.string()),
  alternatives: z.array(z.object({ label: z.string(), action: GitActionSchema })),
});

export type GitPreview = z.infer<typeof GitPreviewSchema>;

export const GitActionRequestSchema = z.object({
  action: GitActionSchema,
  confirm: z.optional(z.string().check(z.maxLength(1000))),
  override: z._default(z.boolean(), false),
});

export type GitActionRequest = z.infer<typeof GitActionRequestSchema>;

export const GIT_REFUSALS = ['agent-running', 'confirm', 'changed', 'not-allowed'] as const;

const GitActionResultSchema = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('done'),
    message: z.string(),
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

export const GitRefMoveSchema = z.object({
  ref: z.string(),
  before: z.optional(z.string()),
  after: z.optional(z.string()),
});

export const GitUndoEntrySchema = z.object({
  id: z.string(),
  summary: z.string(),
  at: z.string(),
  moves: z.array(GitRefMoveSchema),
  blocked: z.optional(z.string()),
});

export type GitUndoEntry = z.infer<typeof GitUndoEntrySchema>;

export const GitUndoListSchema = z.object({ entries: z.array(GitUndoEntrySchema) });

export const GitUndoRequestSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(100)),
  override: z._default(z.boolean(), false),
});

export const GitAskSchema = z.discriminatedUnion('intent', [
  z.object({ intent: z.enum(['commit', 'resolve']) }),
  z.object({ intent: z.literal('explain'), commit: commitId }),
]);

export type GitAsk = z.infer<typeof GitAskSchema>;

const GitAskResultSchema = z.object({ key: z.string() });

export const GitCommitMessageRequestSchema = z
  .object({
    provider: z.optional(identifier(MAX_PROVIDER_LENGTH)),
    modelId: z.optional(identifier(MAX_MODEL_ID_LENGTH)),
  })
  .check(z.refine(({ provider, modelId }) => (provider === undefined) === (modelId === undefined)));

export type GitCommitMessageRequest = z.infer<typeof GitCommitMessageRequestSchema>;

export const GitCommitMessageSchema = z.object({
  message: z.string(),
  truncated: z.boolean(),
});

export type GitCommitMessage = z.infer<typeof GitCommitMessageSchema>;

const route = <Method extends 'GET' | 'POST'>(method: Method, path: string) =>
  ({ method, path: `${GIT_API_ROOT}${path}` }) as const;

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
  commitMessage: {
    ...route('POST', '/commit-message'),
    body: GitCommitMessageRequestSchema,
    answer: GitCommitMessageSchema,
  },
  resolve: {
    method: 'POST',
    path: COMMIT_RESOLVE_PATH,
    body: GitResolveSchema,
    answer: GitResolvedSchema,
  },
} as const;
