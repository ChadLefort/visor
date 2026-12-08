import type {
  GithubLabel,
  GithubLabelChange,
  GithubReviewer,
  GithubReviewerChange,
} from '@visor/shared/github/github';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { JiraIssueDetail } from '@visor/shared/jira/jira-panel';

export const issue: JiraIssueDetail = {
  key: 'PROJ-42',
  summary: 'Fixture issue',
  status: 'Open',
  type: 'Task',
  priority: 'Normal',
  updated: '2026-10-30T09:00:00Z',
  viewer: 'owner',
  description: '',
  descriptionEditable: false,
  labels: [],
  subtasks: [],
  comments: [],
};

const people = Array.from({ length: 40 }, (_, index) => ({
  accountId: `person-${index}`,
  name: `Person ${index}`,
}));

const reviewers = people.map((person, index) => ({
  login: `reviewer-${index}`,
  name: person.name,
  suggested: index === 0,
}));

const labels: GithubLabel[] = [
  { name: 'bug', color: 'd73a4a' },
  { name: 'docs', color: '0075ca', description: 'Words, not code' },
  { name: 'needs review' },
  ...people.map((_, index) => ({ name: `Label ${index}` })),
];

const transitions = people.map((_, index) => ({
  id: `status-${index}`,
  name: index === 0 ? 'Start work' : `Status ${index}`,
  status: `Status ${index}`,
}));

export const data = {
  ...dashboard,
  tickets: [
    {
      ...generalTicket,
      key: 'DEMO-1',
      source: 'jira' as const,
      kind: 'coding' as const,
      status: 'completed' as const,
    },
  ],
  chats: people.map((_, index) => ({
    ...generalTicket,
    kind: 'chat' as const,
    key: `chat-${index}`,
    summary: `Conversation ${index}`,
    linkedTicket: index === 0 ? { key: 'DEMO-1', summary: 'Issue' } : undefined,
  })),
  projects: [
    { path: '/first/repository', name: 'repository' },
    { path: '/second/repository', name: 'repository' },
  ],
};

const requestedReviewers = new Map<string, GithubReviewer>();
const pullLabels = new Map<string, GithubLabel>();
const jiraIssue: JiraIssueDetail = { ...issue };

const responseFor = (url: URL) => {
  if (url.pathname === `/api/jira/issues/${issue.key}`) return jiraIssue;

  if (url.pathname === '/api/github/pulls/owner/repository/1') {
    return {
      reviewers: [...requestedReviewers.values()],
      pull: { labels: [...pullLabels.values()] },
    };
  }

  if (url.pathname === '/api/dashboard') return data;

  if (url.pathname.endsWith('/users')) {
    return people.filter((person) => person.name.includes(url.searchParams.get('q') ?? ''));
  }

  if (url.pathname.endsWith('/reviewer-candidates')) {
    return reviewers.filter((person) => person.login.includes(url.searchParams.get('q') ?? ''));
  }

  if (url.pathname.endsWith('/labels')) return labels;

  if (url.pathname.endsWith('/transitions')) return transitions;

  return {};
};

const changeLabel = (change: GithubLabelChange) => {
  const label = labels.find(({ name }) => name === change.name);

  if (change.action === 'remove') pullLabels.delete(change.name);
  else if (label) pullLabels.set(label.name, label);
};

const changeIssue = (path: string, body: { id?: string; accountId?: string | null }) => {
  if (path.endsWith('/transitions')) {
    const to = transitions.find(({ id }) => id === body.id);

    if (to) jiraIssue.status = to.status;

    return;
  }

  const person = people.find(({ accountId }) => accountId === body.accountId);

  if (person) jiraIssue.assignee = person;
  else delete jiraIssue.assignee;
};

const changeLinks = (path: string, body: Record<string, unknown>) => {
  const chat = data.chats.find(({ key }) => path.endsWith(`/${key}/links`));

  if (!chat) return;

  const pulls = chat.pullRequests ?? [];

  if (typeof body.pullRequest === 'string') {
    chat.pullRequests = [...pulls, { number: 1, url: body.pullRequest }];
  }

  if (typeof body.unlinkPullRequest === 'string') {
    chat.pullRequests = pulls.filter(({ url }) => url !== body.unlinkPullRequest);
  }

  if (body.linkedTicket || Array.isArray(body.linkedTickets)) {
    chat.linkedTicket = { key: 'DEMO-1', summary: 'Issue' };
  }

  if (body.linkedTicket === null || body.unlinkTicket === 'DEMO-1') delete chat.linkedTicket;
};

export const installChoiceMenuFetch = () => {
  window.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);

      if (init?.method === 'POST') {
        const bodyText = typeof init.body === 'string' ? init.body : '';

        if (url.pathname.endsWith('/reviewers')) {
          const change: GithubReviewerChange = JSON.parse(bodyText);

          if (change.action === 'request') {
            requestedReviewers.set(change.login, { login: change.login, state: 'requested' });
          } else {
            requestedReviewers.delete(change.login);
          }
        }

        if (url.pathname.endsWith('/labels')) changeLabel(JSON.parse(bodyText));

        if (url.pathname.startsWith('/api/jira/')) changeIssue(url.pathname, JSON.parse(bodyText));
        else if (url.pathname.endsWith('/links')) changeLinks(url.pathname, JSON.parse(bodyText));

        document.body.dataset.mutation = JSON.stringify({
          path: url.pathname,
          body: JSON.parse(bodyText),
        });

        return Response.json(url.pathname.endsWith('/links') ? data.chats[0] : { ok: true });
      }

      return Response.json(responseFor(url));
    },
    { preconnect: () => {} },
  );
};
