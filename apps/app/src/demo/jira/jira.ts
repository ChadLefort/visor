import { jiraInProgressJql } from '@visor/shared/jira/jira-panel';
import { objectKeys, ownKey } from '@visor/shared/object-keys';
import * as z from 'zod';

import { AdfNodeSchema } from '~/server/jira/adf';
import { JIRA_READ_FAILED, parseJiraIssues } from '~/server/jira/jira';
import type { JiraReader } from '~/server/jira/jira';
import { JiraNotFound } from '~/server/jira/panel';
import type { JiraRest } from '~/server/jira/panel';

import {
  DEMO_JIRA_BOARD,
  demoBoardRequest,
  demoStatus,
  demoStatuses,
  demoStatusWithCategory,
  demoTransitions,
  demoTransitionStatus,
} from '../jira-boards';
import { DEMO_JIRA_SITE, issue, ISSUES, PARENTS, PEOPLE, user } from './issues';
import type { DemoCard, DemoIssue, DemoIssues, Person } from './issues';

const isSubtask = ({ key }: DemoIssue) => PARENTS.has(key);

const answer = (issues: DemoIssues) => (item: DemoIssue) => {
  const parent = issues.find(({ key }) => key === PARENTS.get(item.key));

  const subtasks = issues
    .filter(({ key }) => PARENTS.get(key) === item.key)
    .map(({ key, fields }) => ({
      key,
      fields: {
        summary: fields.summary,
        status: demoStatusWithCategory(fields.status.name),
        issuetype: fields.issuetype,
        priority: fields.priority,
      },
    }));

  return {
    ...item,
    fields: {
      ...item.fields,
      subtasks,
      ...(parent && {
        parent: {
          key: parent.key,
          fields: {
            summary: parent.fields.summary,
            status: parent.fields.status,
            issuetype: parent.fields.issuetype,
          },
        },
      }),
    },
  };
};

const typeFilter = (jql: string) => {
  if (jql.includes('issuetype NOT IN subTaskIssueTypes()')) {
    return (item: DemoIssue) => !isSubtask(item);
  }

  if (jql.includes('issuetype IN subTaskIssueTypes()')) return isSubtask;

  return () => true;
};

const boardIssues = (issues: DemoIssues, jql: string) => {
  const projects = /project (?:= (\w+)|IN \(([^)]+)\))/.exec(jql);
  const keys = (projects?.[1] ?? projects?.[2] ?? '').split(', ');

  // oxlint-disable-next-line visor/comments -- Jira filters by status id
  // A board from Jira names its statuses by id; the built-in one quotes their names.
  const terms = (/status (?:IN \(([^)]+)\)|= (\S+))/.exec(jql)?.slice(1).find(Boolean) ?? '')
    .split(', ')
    .filter(Boolean)
    .map((term) => term.replaceAll('"', ''));

  const wanted = new Set(terms);
  const status = ({ fields }: DemoIssue) => fields.status;
  const typed = typeFilter(jql);
  const assigned = jql.includes('assignee = currentUser()');

  return issues
    .filter(
      (item) =>
        keys.includes(item.key.split('-')[0] ?? '') &&
        typed(item) &&
        (!assigned || item.fields.assignee?.accountId === 'demo-chell') &&
        (!wanted.size || wanted.has(status(item).name) || wanted.has(status(item).id ?? '')),
    )
    .map(answer(issues));
};

const avatarSvg = (id: Person) => {
  const { name, color } = PEOPLE[id];

  const initials = name
    .split(' ')
    .map((part) => part[0])
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="24" fill="${color}"/><text x="24" y="30" font-family="system-ui" font-size="18" font-weight="600" text-anchor="middle" fill="#1b1f24">${initials}</text></svg>`;
};

const DemoSearchSchema = z.object({ issues: z.array(z.unknown()) });

const searchIssues = (issues: DemoIssues, body: unknown) => {
  const jql = z.object({ jql: z.string() }).safeParse(body).data?.jql ?? '';
  const key = /^key = (\S+)/.exec(jql)?.[1];
  const text = /text ~ "(.+)"/.exec(jql)?.[1]?.toLowerCase();

  if (key) return issues.filter((item) => item.key === key).map(answer(issues));

  if (text) {
    return issues
      .filter((item) => item.fields.summary.toLowerCase().includes(text))
      .map(answer(issues));
  }

  return boardIssues(issues, jql);
};

const issueTransitions = (
  moved: DemoIssue | undefined,
  { method, body }: NonNullable<Parameters<JiraRest['request']>[1]>,
) => {
  if (method !== 'POST') {
    return {
      transitions: demoTransitions(moved?.fields.status.name ?? '').map(({ id, status }) => ({
        id,
        name: `Move to ${status}`,
        to: { name: status },
      })),
    };
  }

  const status = demoTransitionStatus(
    z.object({ transition: z.object({ id: z.string() }) }).safeParse(body).data?.transition.id ??
      '',
  );

  if (status && moved) moved.fields.status = demoStatus(status);

  return {};
};

const demoJiraRequest =
  (issues: DemoIssues): JiraRest['request'] =>
  async (path, options = {}) => {
    if (options.api === 'agile') return demoBoardRequest(path) ?? {};

    if (path === '/status') return demoStatuses();

    if (path === '/myself') return user('chell');

    if (path.startsWith('/user/assignable/search')) {
      const query = new URL(path, DEMO_JIRA_SITE).searchParams.get('query')?.toLowerCase() ?? '';

      return objectKeys(PEOPLE)
        .filter((id) => PEOPLE[id].name.toLowerCase().includes(query))
        .map(user);
    }

    if (path === '/search/jql') {
      return { issues: searchIssues(issues, options.body) };
    }

    if (/^\/issue\/[A-Z]+-\d+\/(comment|assignee)$/.test(path)) return {};

    const moving = /^\/issue\/([A-Z]+-\d+)\/transitions$/.exec(path)?.[1];

    if (moving) {
      return issueTransitions(
        issues.find((item) => item.key === moving),
        options,
      );
    }

    const described = issues.find((item) => path === `/issue/${item.key}`);

    if (described && options.method === 'PUT') {
      described.fields.description = z
        .object({ fields: z.object({ description: AdfNodeSchema }) })
        .parse(options.body).fields.description;

      return {};
    }

    const found = issues.find((item) => path.startsWith(`/issue/${item.key}?`));

    if (!found && /^\/issue\/[A-Z]+-\d+\?/.test(path)) throw new JiraNotFound(JIRA_READ_FAILED);

    if (!found) throw new Error('Unknown demo Jira request.');

    // oxlint-disable-next-line visor/comments -- Jira answers this through editmeta
    // The demo's owner can edit every description, which Jira says through the edit metadata.
    return { ...answer(issues)(found), editmeta: { fields: { description: {} } } };
  };

export const createDemoJira = (rows = 0, more: readonly DemoCard[] = []) => {
  const changed = new Set(more.map(([key]) => key));

  const issues = structuredClone([
    ...ISSUES.filter(({ key }) => !changed.has(key)),
    ...more.map((card) => issue(...card)),
    ...Array.from({ length: rows }, (_, index) =>
      issue(
        `TEST-${1000 + index}`,
        `Recheck the turrets in test chamber ${index + 1}`,
        'In Progress',
        'chell',
      ),
    ),
  ]);

  const rest: JiraRest = {
    site: async () => DEMO_JIRA_SITE,
    avatar: async (url) => {
      const id = ownKey(PEOPLE, /\/avatars\/(\w+)\.png$/.exec(url)?.[1] ?? '');

      if (!id) throw new Error('Unknown demo avatar.');

      return {
        body: new TextEncoder().encode(avatarSvg(id)).buffer,
        type: 'image/svg+xml',
      };
    },
    attachment: async () => {
      throw new Error('The demo has no attachments.');
    },
    request: demoJiraRequest(issues),
  };

  const reader: JiraReader = async (signal) => {
    const jql = jiraInProgressJql(DEMO_JIRA_BOARD);

    if (!jql) return [];

    const found = DemoSearchSchema.parse(
      await rest.request('/search/jql', { method: 'POST', body: { jql }, signal }),
    );

    return parseJiraIssues(JSON.stringify(found.issues));
  };

  return { rest, reader };
};
