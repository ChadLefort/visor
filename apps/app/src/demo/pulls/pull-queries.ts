import { pullDetail } from './pull-detail';
import { findPull, sinceOpened } from './pull-state';
import type { PullState } from './pull-state';

const ASKS_PULL_ID = /pullRequest\(number: \$number\) \{\s*id\s*\}/;

const demoViewed = ({ viewedFiles }: PullState, query: string, args: string[]) => {
  if (query.includes('viewerViewedState') || ASKS_PULL_ID.test(query)) {
    const pull = Number(args.find((arg) => arg.startsWith('number='))?.slice(7));

    return JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            id: `demo-pull-${pull}`,
            files: {
              nodes: [...viewedFiles]
                .filter((key) => key.startsWith(`${pull}:`))
                .map((key) => ({
                  path: key.slice(key.indexOf(':') + 1),
                  viewerViewedState: 'VIEWED',
                })),
              pageInfo: { hasNextPage: false },
            },
          },
        },
      },
    });
  }

  const marking = query.includes('FileAsViewed');
  const pull = /^id=demo-pull-(\d+)$/.exec(args.find((arg) => arg.startsWith('id=')) ?? '')?.[1];
  const path = args.find((arg) => arg.startsWith('path='))?.slice(5);

  if (!marking || !pull || !path) return undefined;

  if (query.includes('unmarkFileAsViewed')) viewedFiles.delete(`${pull}:${path}`);
  else viewedFiles.add(`${pull}:${path}`);

  return JSON.stringify({ data: {} });
};

const demoThread = (state: PullState, query: string, args: string[]) => {
  const [, id, number] =
    /^id=(demo-thread-(\d+)(?:-\d+)?)$/.exec(args.find((arg) => arg.startsWith('id=')) ?? '') ?? [];

  if (!id) return undefined;

  if (query.includes('unresolveReviewThread')) {
    state.resolvedThreads.delete(id);

    return JSON.stringify({ data: { unresolveReviewThread: { thread: { isResolved: false } } } });
  }

  if (query.includes('resolveReviewThread')) {
    state.resolvedThreads.add(id);

    return JSON.stringify({ data: { resolveReviewThread: { thread: { isResolved: true } } } });
  }

  if (query.includes('addPullRequestReviewThreadReply')) {
    const body = args.find((arg) => arg.startsWith('body='))?.slice(5) ?? '';
    const reply = { author: { login: 'cjohnson' }, body, createdAt: new Date().toISOString() };

    state.threadReplies.set(id, [...(state.threadReplies.get(id) ?? []), reply]);

    return JSON.stringify({ data: { addPullRequestReviewThreadReply: { comment: { id } } } });
  }

  return JSON.stringify({
    data: {
      node: {
        isResolved: state.resolvedThreads.has(id),
        viewerCanResolve: true,
        viewerCanUnresolve: true,
        viewerCanReply: true,
        pullRequest: {
          number: Number(number),
          repository: findPull(state, Number(number))?.repository,
        },
      },
    },
  });
};

const searchedPulls = (searched: string, listed: PullState['listed']) => {
  const every = /^q=is:(open|closed|merged)/.exec(searched)?.[1]?.toUpperCase();

  if (every) return listed.filter((node) => node.state === every);

  const ticket = /^q="([^"]+)"/.exec(searched)?.[1];

  if (ticket) return listed.filter((node) => node.headRefName.startsWith(`${ticket}-`));

  const words = /^q=(.+?) is:pr /.exec(searched)?.[1]?.toLowerCase();

  return words
    ? listed.filter(
        (node) => String(node.number) === words || node.title.toLowerCase().includes(words),
      )
    : undefined;
};

const pullAnswer = (state: PullState, number: number) => {
  const node = findPull(state, number);

  return JSON.stringify({
    data: {
      viewer: { login: 'cjohnson' },
      repository: {
        viewerPermission: 'ADMIN',
        squashMergeAllowed: true,
        mergeCommitAllowed: true,
        viewerDefaultMergeMethod: 'SQUASH',
        pullRequest: node ? pullDetail(state, sinceOpened(state, node)) : null,
      },
    },
  });
};

export const demoGraphql = (state: PullState, args: string[]) => {
  const query = args.find((arg) => arg.startsWith('query=')) ?? '';
  const number = args.find((arg) => arg.startsWith('number='));
  const viewed = demoViewed(state, query, args);

  if (viewed) return viewed;

  if (query.includes('assignableUsers')) {
    return JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            suggestedReviewers: [{ reviewer: { login: 'clindqvist', name: 'Cave Lindqvist' } }],
          },
          assignableUsers: {
            nodes: ['clindqvist', 'drattmann', 'gwheatley', 'chayes'].map((login) => ({ login })),
          },
        },
      },
    });
  }

  const thread = demoThread(state, query, args);

  if (thread) return thread;

  if (number) {
    return pullAnswer(state, Number(number.slice(7)));
  }

  if (query.includes('review-requested')) {
    return JSON.stringify({ data: { search: { nodes: state.requested } } });
  }

  const opened = state.openedByAgents
    .filter((node) => state.openedPulls.has(node.number))
    .map((node) => sinceOpened(state, node));

  const searched = args.find((arg) => arg.startsWith('q=')) ?? '';
  const found = searchedPulls(searched, [...opened, ...state.listed]);

  if (found) return JSON.stringify({ data: { search: { nodes: found } } });

  return JSON.stringify({
    data: {
      viewer: {
        login: 'cjohnson',
        pullRequests: {
          nodes: [...opened, ...state.mine].filter((node) => node.state === 'OPEN'),
        },
      },
    },
  });
};
