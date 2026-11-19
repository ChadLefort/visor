import type {
  GithubLabel,
  GithubLabelChange,
  GithubReviewer,
  GithubReviewerChange,
} from '@visor/shared/github';
import type { JiraIssueDetail } from '@visor/shared/jira-panel';

import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';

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
// The issue as Jira has it, which a move or an assignee the page sends changes.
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

  if (url.pathname.endsWith('/users'))
    return people.filter((person) => person.name.includes(url.searchParams.get('q') ?? ''));

  if (url.pathname.endsWith('/reviewer-candidates'))
    return reviewers.filter((person) => person.login.includes(url.searchParams.get('q') ?? ''));

  if (url.pathname.endsWith('/labels')) return labels;

  if (url.pathname.endsWith('/transitions')) return transitions;

  return {};
};

// With `data-hold-reviewer`, `data-hold-label`, `data-hold-status`, `data-hold-assignee` or
// `data-hold-link` on the body, that kind of change waits, as gh, Jira or the backend do, until the
// page gets an `answer-<kind>` event, whose detail `fail` refuses it. `data-<kind>-held` names the
// one waiting.
type HeldKind = 'reviewer' | 'label' | 'status' | 'assignee' | 'link';

const held = async (kind: HeldKind, name: string) =>
  document.body.dataset[`hold${kind[0]?.toUpperCase()}${kind.slice(1)}`] === 'true'
    ? heldAnswer(kind, name)
    : undefined;

const heldAnswer = (kind: HeldKind, name: string) =>
  new Promise<unknown>((resolve) => {
    const held = `${kind}Held`;

    document.body.dataset[held] = name;
    document.addEventListener(
      `answer-${kind}`,
      (event) => {
        delete document.body.dataset[held];
        resolve(event instanceof CustomEvent ? event.detail : undefined);
      },
      { once: true },
    );
  });

const changeLabel = async (change: GithubLabelChange) => {
  const outcome =
    document.body.dataset.holdLabel === 'true' ? await heldAnswer('label', change.name) : undefined;

  if (outcome === 'fail') return false;

  const label = labels.find(({ name }) => name === change.name);

  if (change.action === 'remove') pullLabels.delete(change.name);
  else if (label) pullLabels.set(label.name, label);

  return true;
};

// Jira's side of a move or an assignee, or its refusal in its own words.
const changeIssue = async (path: string, body: { id?: string; accountId?: string | null }) => {
  if (path.endsWith('/transitions')) {
    const to = transitions.find(({ id }) => id === body.id);

    if ((await held('status', to?.status ?? '')) === 'fail')
      return 'Jira said no: You must fill in Resolution.';

    if (to) jiraIssue.status = to.status;

    return undefined;
  }

  const person = people.find(({ accountId }) => accountId === body.accountId);

  if ((await held('assignee', person?.name ?? 'nobody')) === 'fail')
    return 'Jira said no: User cannot be assigned issues.';

  if (person) jiraIssue.assignee = person;
  else delete jiraIssue.assignee;

  return undefined;
};

// The backend's side of linking a chat, or unlinking it, as the dashboard reads it after.
const changeLinks = async (path: string, body: Record<string, unknown>) => {
  const chat = data.chats.find(({ key }) => path.endsWith(`/${key}/links`));
  const linking = 'pullRequest' in body || 'linkedTickets' in body || Boolean(body.linkedTicket);

  if ((await held('link', `${linking ? 'link' : 'unlink'} ${chat?.summary}`)) === 'fail')
    return 'The backend could not save that link.';

  if (!chat) return undefined;

  const pulls = chat.pullRequests ?? [];

  if (typeof body.pullRequest === 'string')
    chat.pullRequests = [...pulls, { number: 1, url: body.pullRequest }];

  if (typeof body.unlinkPullRequest === 'string')
    chat.pullRequests = pulls.filter(({ url }) => url !== body.unlinkPullRequest);

  // A ticket joins the chat's, or comes off by its key, as Visor keeps several.
  if (body.linkedTicket || Array.isArray(body.linkedTickets))
    chat.linkedTicket = { key: 'DEMO-1', summary: 'Issue' };

  if (body.linkedTicket === null || body.unlinkTicket === 'DEMO-1') delete chat.linkedTicket;

  return undefined;
};

export const installChoiceMenuFetch = () => {
  window.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);

      if (init?.method === 'POST') {
        if (url.pathname.endsWith('/reviewers')) {
          const change: GithubReviewerChange = JSON.parse(String(init.body));

          const outcome =
            document.body.dataset.holdReviewer === 'true'
              ? await heldAnswer('reviewer', change.login)
              : undefined;

          if (document.body.dataset.failReviewer === 'true' || outcome === 'fail') {
            return Response.json({ error: 'Reviewer update failed.' }, { status: 502 });
          }

          if (change.action === 'request') {
            requestedReviewers.set(change.login, { login: change.login, state: 'requested' });
          } else {
            requestedReviewers.delete(change.login);
          }
        }

        if (
          url.pathname.endsWith('/labels') &&
          !(await changeLabel(JSON.parse(String(init.body))))
        ) {
          return Response.json({ error: 'Label update failed.' }, { status: 502 });
        }

        const refusal = url.pathname.startsWith('/api/jira/')
          ? await changeIssue(url.pathname, JSON.parse(String(init.body)))
          : url.pathname.endsWith('/links')
            ? await changeLinks(url.pathname, JSON.parse(String(init.body)))
            : undefined;

        if (refusal) return Response.json({ error: refusal }, { status: 502 });

        document.body.dataset.mutation = JSON.stringify({
          path: url.pathname,
          body: JSON.parse(String(init.body)),
        });

        return Response.json(url.pathname.endsWith('/links') ? data.chats[0] : { ok: true });
      }

      return Response.json(responseFor(url));
    },
    { preconnect: () => {} },
  );
};
