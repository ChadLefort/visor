// Jira's REST issues in the shapes the Jira view reads, for the server and visor alike.
import { jiraImages } from './jira-attachments';
import {
  JIRA_KEY,
  type JiraComment,
  type JiraIssue,
  type JiraIssueDetail,
  type JiraPerson,
  JiraStatusCategorySchema,
} from './jira-panel';
import { list, type Raw, record, text } from './json-shape';
import { adfMarkdown, type AdfMarkdownOptions } from './ticket-description';

export const jiraName = (value: unknown) => text(record(value).name);

/** Markdown from an Atlassian document, or the text Jira sent as is. */
export const jiraText = (value: unknown, options?: AdfMarkdownOptions) =>
  adfMarkdown(value, options) ?? text(value).trim();

export const jiraPerson = (value: unknown): JiraPerson | undefined => {
  const raw = record(value);
  const accountId = text(raw.accountId);
  const avatar = text(record(raw.avatarUrls)['48x48']);

  if (!accountId) return undefined;

  return {
    accountId,
    name: text(raw.displayName) || 'Unknown',
    ...(avatar.startsWith('https://') ? { avatar } : {}),
  };
};

/** Jira's category for the status, which colors statuses that aren't on the board. */
export const jiraStatusCategory = (status: unknown) => {
  const category = JiraStatusCategorySchema.safeParse(record(record(status).statusCategory).key);

  return category.success ? { statusCategory: category.data } : {};
};

const statusId = (status: unknown) => {
  const id = text(record(status).id);

  return /^\d{1,20}$/.test(id) ? { statusId: id } : {};
};

// A sub-task's parent. Jira names an epic as its stories' parent too, so only a sub-task's counts.
const parentOf = (fields: Raw) => {
  const raw = record(fields.parent);
  const key = text(raw.key);

  if (record(fields.issuetype).subtask !== true || !JIRA_KEY.test(key)) return {};

  const parent = record(raw.fields);
  const status = jiraName(parent.status);
  const type = jiraName(parent.issuetype);

  return {
    parent: {
      key,
      summary: text(parent.summary),
      ...(status ? { status } : {}),
      ...(type ? { type } : {}),
    },
  };
};

// How many sub-tasks an issue has and how many are done, when Jira was asked for them.
const subtaskCount = (fields: Raw) => {
  const subtasks = list(fields.subtasks);

  if (!subtasks.length) return {};

  const done = subtasks.filter(
    (subtask) => jiraStatusCategory(record(subtask.fields).status).statusCategory === 'done',
  ).length;

  return { subtaskCount: { done, total: subtasks.length } };
};

/** One issue from Jira's REST JSON, or nothing without a valid key; `site` adds its page. */
export const parseJiraIssue = (value: unknown, site?: string): JiraIssue | undefined => {
  const raw = record(value);
  const key = text(raw.key);
  const fields = record(raw.fields);

  if (!JIRA_KEY.test(key)) return undefined;

  const assignee = jiraPerson(fields.assignee);

  return {
    key,
    summary: text(fields.summary),
    status: jiraName(fields.status),
    ...statusId(fields.status),
    ...jiraStatusCategory(fields.status),
    type: jiraName(fields.issuetype),
    priority: jiraName(fields.priority),
    ...(assignee ? { assignee } : {}),
    updated: text(fields.updated),
    ...(site ? { url: `${site}/browse/${key}` } : {}),
    ...parentOf(fields),
    ...subtaskCount(fields),
  };
};

export const parseJiraComment = (value: unknown): JiraComment => {
  const raw = record(value);
  const author = jiraPerson(raw.author);

  return {
    id: text(raw.id),
    ...(author ? { author } : {}),
    body: jiraText(raw.body),
    created: text(raw.created),
  };
};

/**
 * An issue's page from Jira's REST JSON, or nothing without a valid key; `site` adds its page. The
 * viewer is whoever asks, and whether they can edit the description takes the server, so the
 * caller adds those.
 */
export const parseJiraIssueDetail = (
  value: unknown,
  site?: string,
): Omit<JiraIssueDetail, 'viewer' | 'descriptionEditable' | 'descriptionLocked'> | undefined => {
  const issue = parseJiraIssue(value, site);

  if (!issue) return undefined;

  const fields = record(record(value).fields);
  const reporter = jiraPerson(fields.reporter);
  const created = text(fields.created);

  return {
    ...issue,
    // Mentions keep who they name and images their attachment, so it can be edited and saved back.
    description: jiraText(fields.description, {
      mentions: true,
      media: jiraImages(fields.attachment),
    }),
    ...(reporter ? { reporter } : {}),
    ...(created ? { created } : {}),
    labels: Array.isArray(fields.labels)
      ? fields.labels.filter((label) => typeof label === 'string')
      : [],
    subtasks: list(fields.subtasks).flatMap((subtask) => {
      const child = parseJiraIssue(subtask);

      if (!child) return [];

      const { key, summary, status, statusCategory, type } = child;

      return [
        {
          key,
          summary,
          status,
          ...(statusCategory ? { statusCategory } : {}),
          ...(type ? { type } : {}),
        },
      ];
    }),
    comments: list(record(fields.comment).comments).map(parseJiraComment),
  };
};
