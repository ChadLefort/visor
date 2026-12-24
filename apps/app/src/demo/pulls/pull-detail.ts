import { hoursAgo } from '../clock';
import { DEMO_REPO } from '../github';
import { largePullRemarks } from '../large-pulls/large-pulls';
import type { PullState } from './pull-state';
import { CHAMBER_PULL, STACK } from './pulls';
import type { Pull } from './pulls';

const writtenAt = ({ openedPulls }: PullState, number: number, hours: number) =>
  openedPulls.get(number) ?? hoursAgo(hours);

const stackDetail = (state: PullState, node: Pull) =>
  STACK.includes(node.number)
    ? {
        number: 7,
        baseRefName: 'main',
        entries: {
          nodes: STACK.map((number, index) => ({
            position: index + 1,
            pullRequest: state.stack.find((item) => item.number === number),
          })),
        },
      }
    : null;

const CART_REMARK = {
  path: 'src/cart/saved.ts',
  line: 4,
  body: 'Could this read from the cart cache instead? It saves a round trip on every page.',
};

const OTHER_REMARKS: Record<number, typeof CART_REMARK> = {
  135: {
    path: 'src/board.ts',
    line: 31,
    body: 'Good that the order still comes from here and not from the stylesheet: a screen reader hears the chamber in test first too.',
  },
};

const threadDetail = (
  state: PullState,
  number: number,
  id: string,
  { path, line, body }: typeof CART_REMARK,
) => ({
  id,
  path,
  line,
  diffSide: 'RIGHT',
  isResolved: state.resolvedThreads.has(id),
  isOutdated: false,
  viewerCanResolve: true,
  viewerCanUnresolve: true,
  viewerCanReply: true,
  comments: {
    nodes: [
      {
        author: { login: 'clindqvist' },
        body,
        createdAt: writtenAt(state, number, 4),
      },
      ...(state.threadReplies.get(id) ?? []),
    ],
  },
});

const reviewThreadsDetail = (state: PullState, number: number) => ({
  nodes: largePullRemarks(number)?.map((remark, index) =>
    threadDetail(state, number, `demo-thread-${number}-${index}`, remark),
  ) ?? [threadDetail(state, number, `demo-thread-${number}`, OTHER_REMARKS[number] ?? CART_REMARK)],
});

const reviewsDetail = (state: PullState, node: Pull) => ({
  nodes: [
    {
      author: { login: 'drattmann' },
      body: '',
      state: node.reviewDecision === 'APPROVED' ? 'APPROVED' : 'COMMENTED',
      submittedAt: writtenAt(state, node.number, 3),
    },
  ],
});

const verifyCheck = ({ checkedAgain }: PullState, node: Pull) => {
  if (checkedAgain.has(node.number)) return { status: 'IN_PROGRESS', conclusion: null };

  const failed = node.commits.nodes[0]?.commit.statusCheckRollup.state === 'FAILURE';

  return { status: 'COMPLETED', conclusion: failed ? 'FAILURE' : 'SUCCESS' };
};

const checksDetail = (state: PullState, node: Pull) => ({
  nodes: [
    {
      commit: {
        statusCheckRollup: {
          contexts: {
            nodes: [
              {
                name: 'verify',
                ...verifyCheck(state, node),
                detailsUrl: `https://github.com/${DEMO_REPO}/actions/runs/9001/job/71`,
                checkSuite: { workflowRun: { workflow: { name: 'CI' } } },
              },
              {
                name: 'e2e',
                status: 'COMPLETED',
                conclusion: 'SUCCESS',
                detailsUrl: `https://github.com/${DEMO_REPO}/actions/runs/9001/job/72`,
                checkSuite: { workflowRun: { workflow: { name: 'CI' } } },
              },
              {
                context: 'Preview deploy',
                state: 'SUCCESS',
                targetUrl: 'https://preview.test-chambers.aperture.example',
              },
            ],
          },
        },
      },
    },
  ],
});

const mergeState = (node: Pull) => {
  if (node.isDraft) return 'DRAFT';

  return node.reviewDecision === 'APPROVED' &&
    node.commits.nodes[0]?.commit.statusCheckRollup.state === 'SUCCESS'
    ? 'CLEAN'
    : 'BLOCKED';
};

export const pullDetail = (state: PullState, node: Pull) => ({
  ...node,
  headRefOid: node.number.toString(16).padStart(40, '7c4e1f09'),
  mergeStateStatus: mergeState(node),
  stack: stackDetail(state, node),
  body:
    state.descriptions.get(node.number) ??
    `## Summary\n\n${node.title}.\n\n- Adds tests for the new path\n- Keeps the old endpoint until the mobile app moves over`,
  comments: {
    nodes: [
      {
        author: { login: 'chayes' },
        body:
          node.number === CHAMBER_PULL.number
            ? 'Tried it on my phone between two chambers. No more swiping sideways.'
            : 'Looks good once CI is green. Greg can take it in QA tomorrow.',
        createdAt: writtenAt(state, node.number, 5),
      },
    ],
  },
  reviewThreads: reviewThreadsDetail(state, node.number),
  reviews: reviewsDetail(state, node),
  reviewRequests: {
    nodes: [
      { requestedReviewer: { login: 'gwheatley' } },
      { requestedReviewer: { name: 'frontend', slug: 'frontend' } },
    ],
  },
  latestReviews: { nodes: reviewsDetail(state, node).nodes },
  checks: checksDetail(state, node),
});
