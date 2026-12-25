import {
  GITHUB_MERGEABLE,
  GITHUB_PULL_STATES,
  GITHUB_REPOSITORY,
  GITHUB_REVIEW_DECISIONS,
  statusState,
} from '@visor/shared/github/github';
import type {
  GithubComment,
  GithubLabel,
  GithubMerge,
  GithubPull,
  GithubStack,
  GithubStackPlace,
} from '@visor/shared/github/github';
import { withStage, withStanding } from '@visor/shared/github/github-stage';
import { lenient, LooseCountSchema, looseList, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { AVATAR_HOST } from '~/server/git/avatar-keys';

const Filled = z.catch(z.optional(z.string().check(z.minLength(1))), undefined);

const MaybeNumber = z.catch(z.optional(z.number()), undefined);

const Flag = z.catch(z.optional(z.boolean()), undefined);

const nodesOf = <Item extends z.core.$ZodType>(item: Item) => lenient({ nodes: looseList(item) });

export const pagesOf = <Item extends z.core.$ZodType>(item: Item) =>
  lenient({
    nodes: looseList(item),
    pageInfo: lenient({ hasNextPage: Flag, endCursor: Filled }),
  });

const LoginSchema = lenient({ login: LooseTextSchema });

const PersonSchema = lenient({
  login: LooseTextSchema,
  name: LooseTextSchema,
  slug: LooseTextSchema,
  avatarUrl: LooseTextSchema,
});

export type Person = z.output<typeof PersonSchema>;

export const LabelSchema = lenient({
  name: LooseTextSchema,
  color: LooseTextSchema,
  description: LooseTextSchema,
});

const CommentSchema = lenient({
  author: PersonSchema,
  authorAssociation: LooseTextSchema,
  body: LooseTextSchema,
  bodyHTML: LooseTextSchema,
  state: LooseTextSchema,
  createdAt: z.optional(z.unknown()),
  submittedAt: z.optional(z.unknown()),
});

type Comment = z.output<typeof CommentSchema>;

const CommitsSchema = nodesOf(
  lenient({
    commit: lenient({
      statusCheckRollup: lenient({
        state: z.optional(z.unknown()),
        contexts: nodesOf(z.unknown()),
      }),
    }),
  }),
);

export const ThreadSchema = lenient({
  id: LooseTextSchema,
  path: LooseTextSchema,
  line: MaybeNumber,
  startLine: MaybeNumber,
  originalLine: MaybeNumber,
  originalStartLine: MaybeNumber,
  diffSide: LooseTextSchema,
  isResolved: Flag,
  isOutdated: Flag,
  viewerCanResolve: Flag,
  viewerCanUnresolve: Flag,
  viewerCanReply: Flag,
  comments: nodesOf(CommentSchema),
});

const StackSchema = lenient({
  number: MaybeNumber,
  baseRefName: LooseTextSchema,
  entries: nodesOf(
    lenient({
      position: MaybeNumber,
      pullRequest: lenient({
        number: MaybeNumber,
        title: LooseTextSchema,
        state: LooseTextSchema,
        isDraft: Flag,
        headRefName: LooseTextSchema,
        mergeStateStatus: LooseTextSchema,
      }),
    }),
  ),
});

export const PullNodeSchema = lenient({
  number: MaybeNumber,
  title: LooseTextSchema,
  url: LooseTextSchema,
  state: LooseTextSchema,
  isDraft: Flag,
  updatedAt: LooseTextSchema,
  headRefName: LooseTextSchema,
  headRefOid: LooseTextSchema,
  baseRefName: LooseTextSchema,
  additions: LooseCountSchema,
  deletions: LooseCountSchema,
  changedFiles: LooseCountSchema,
  reviewDecision: LooseTextSchema,
  mergeable: LooseTextSchema,
  author: PersonSchema,
  repository: lenient({ nameWithOwner: LooseTextSchema, isArchived: Flag }),
  commits: CommitsSchema,
  checks: CommitsSchema,
  labels: nodesOf(LabelSchema),
  stackEntry: lenient({
    position: MaybeNumber,
    stack: lenient({ number: MaybeNumber, size: MaybeNumber }),
  }),
  latestOpinionatedReviews: nodesOf(CommentSchema),
  latestReviews: nodesOf(CommentSchema),
  reviews: nodesOf(CommentSchema),
  comments: nodesOf(CommentSchema),
  reviewRequests: nodesOf(lenient({ requestedReviewer: PersonSchema })),
  reviewThreads: pagesOf(ThreadSchema),
  stack: StackSchema,
  body: LooseTextSchema,
  bodyHTML: LooseTextSchema,
  viewerCanUpdate: Flag,
  viewerCanMergeAsAdmin: Flag,
  mergeStateStatus: LooseTextSchema,
  mergedAt: Filled,
  mergedBy: lenient({ login: Filled }),
  mergeCommit: lenient({ oid: Filled }),
  closedAt: Filled,
  suggestedReviewers: looseList(lenient({ reviewer: PersonSchema })),
});

export type PullNode = z.output<typeof PullNodeSchema>;

const RepositorySchema = lenient({
  mergeCommitAllowed: Flag,
  squashMergeAllowed: Flag,
  rebaseMergeAllowed: Flag,
  viewerDefaultMergeMethod: LooseTextSchema,
  viewerPermission: LooseTextSchema,
  pullRequest: z.optional(z.unknown()),
  assignableUsers: nodesOf(PersonSchema),
});

export type Repository = z.output<typeof RepositorySchema>;

export const PULL_FIELDS = `number title url state isDraft updatedAt headRefName headRefOid baseRefName additions deletions
  reviewDecision mergeable author { login } repository { nameWithOwner }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
  labels(first: 20) { nodes { name color description } }
  stackEntry { position stack { number size } } viewerCanUpdate`;

export const parseLabel = ({
  name,
  color,
  description,
}: z.output<typeof LabelSchema>): GithubLabel[] => {
  if (!name) return [];

  return [
    {
      name,
      ...(/^[0-9a-f]{6}$/i.test(color) ? { color: color.toLowerCase() } : {}),
      ...(description ? { description } : {}),
    },
  ];
};

const stackPlace = ({ stackEntry: { position, stack } }: PullNode): GithubStackPlace | undefined =>
  position !== undefined && stack.number !== undefined && stack.size !== undefined
    ? { number: stack.number, position, size: stack.size }
    : undefined;

const authorLogin = (node: Comment | PullNode) => node.author.login || 'ghost';

export const rollupOf = (commits: z.output<typeof CommitsSchema>) =>
  commits.nodes[0]?.commit.statusCheckRollup;

export const parsePull = (node: PullNode): GithubPull | undefined => {
  const repository = node.repository.nameWithOwner;

  if (!GITHUB_REPOSITORY.test(repository) || node.number === undefined) return undefined;

  const stack = stackPlace(node);
  const head = node.headRefOid;

  return withStanding(
    withStage({
      repository,
      number: node.number,
      title: node.title,
      url: node.url,
      author: authorLogin(node),
      draft: node.isDraft === true,
      state: GITHUB_PULL_STATES[node.state] ?? 'open',
      branch: node.headRefName,
      base: node.baseRefName,
      additions: node.additions,
      deletions: node.deletions,
      review: GITHUB_REVIEW_DECISIONS[node.reviewDecision] ?? 'none',
      mergeable: GITHUB_MERGEABLE[node.mergeable] ?? 'unknown',
      checks: statusState(rollupOf(node.commits)?.state),
      labels: node.labels.nodes.flatMap(parseLabel),
      updatedAt: node.updatedAt,
      editable: node.viewerCanUpdate === true,
      ...(head ? { head } : {}),
      ...(stack ? { stack } : {}),
    }),
  );
};

export const parseStack = ({ stack }: PullNode): GithubStack | undefined => {
  if (stack.number === undefined) return undefined;

  const pulls = stack.entries.nodes.flatMap(({ position, pullRequest: pull }) =>
    position !== undefined && pull.number !== undefined
      ? [
          withStage({
            number: pull.number,
            title: pull.title,
            branch: pull.headRefName,
            state: GITHUB_PULL_STATES[pull.state] ?? ('open' as const),
            draft: pull.isDraft === true,
            position,
            status: MERGE_STATES[pull.mergeStateStatus] ?? ('unknown' as const),
          }),
        ]
      : [],
  );

  return {
    number: stack.number,
    base: stack.baseRefName,
    pulls: pulls.sort((a, b) => a.position - b.position),
  };
};

export const avatarOf = ({ avatarUrl: avatar }: Person) =>
  avatar.startsWith(`${AVATAR_HOST}/`) ? { avatar } : {};

// Whose words an unattended agent may act on: people with a place in the repository, not anyone
// who can comment on a public one.
const COLLABORATORS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

const WORKFLOW_AUTHORS = new Set(['github-actions', 'github-actions[bot]']);

export const parseComment = (node: Comment, review?: GithubComment['review']): GithubComment => {
  const author = authorLogin(node);
  const { body } = node;

  return {
    author,
    ...avatarOf(node.author),
    body,
    createdAt: LooseTextSchema.parse(node.createdAt ?? node.submittedAt),
    ...(review ? { review } : {}),
    ...(COLLABORATORS.has(node.authorAssociation) ? { collaborator: true } : {}),
    ...(WORKFLOW_AUTHORS.has(author) && body.trim() ? { collapsed: true } : {}),
  };
};

export const AuthoredSchema = lenient({
  viewer: lenient({ login: LooseTextSchema, pullRequests: nodesOf(PullNodeSchema) }),
});

export const ReviewRequestsSchema = lenient({
  viewer: LoginSchema,
  search: nodesOf(PullNodeSchema),
  reviewed: nodesOf(PullNodeSchema),
});

export const SearchSchema = lenient({ search: nodesOf(PullNodeSchema) });

export const PullDetailSchema = lenient({ viewer: LoginSchema, repository: RepositorySchema });

export const ReadySchema = lenient({ repository: lenient({ pullRequest: PullNodeSchema }) });

export const ThreadNodeSchema = lenient({
  node: lenient({
    isResolved: Flag,
    viewerCanResolve: Flag,
    viewerCanUnresolve: Flag,
    viewerCanReply: Flag,
    pullRequest: lenient({
      number: MaybeNumber,
      repository: lenient({ nameWithOwner: LooseTextSchema }),
    }),
  }),
});

export const MergeAnswerSchema = lenient({
  status: LooseTextSchema,
  details: lenient({ uuid: LooseTextSchema, message: LooseTextSchema }),
});

export const CandidatesSchema = lenient({
  repository: lenient({ pullRequest: PullNodeSchema, assignableUsers: nodesOf(PersonSchema) }),
});

export const ViewerSchema = lenient({ viewer: LoginSchema });

export const AccountsSchema = lenient({
  viewer: lenient({ login: LooseTextSchema, organizations: nodesOf(LoginSchema) }),
});

export const MERGE_STATES: Record<string, GithubMerge['status']> = {
  CLEAN: 'clean',
  HAS_HOOKS: 'clean',
  UNSTABLE: 'unstable',
  BLOCKED: 'blocked',
  BEHIND: 'behind',
  DIRTY: 'conflicting',
  DRAFT: 'draft',
};
