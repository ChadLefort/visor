import { jiraImages } from '@visor/shared/jira/jira-attachments';
import { JIRA_KEY, JiraStatusCategorySchema } from '@visor/shared/jira/jira-panel';
import type {
  JiraComment,
  JiraIssue,
  JiraIssueDetail,
  JiraPerson,
} from '@visor/shared/jira/jira-panel';
import { adfMarkdown } from '@visor/shared/jira/ticket-description';
import type { AdfMarkdownOptions } from '@visor/shared/jira/ticket-description';
import { lenient, looseList, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

const NamedSchema = lenient({ name: LooseTextSchema });

const PersonSchema = lenient({
  accountId: LooseTextSchema,
  displayName: LooseTextSchema,
  avatarUrls: lenient({ '48x48': LooseTextSchema }),
});

const StatusSchema = lenient({
  id: LooseTextSchema,
  statusCategory: lenient({ key: z.optional(z.unknown()) }),
});

const FieldsSchema = lenient({
  summary: LooseTextSchema,
  updated: LooseTextSchema,
  created: LooseTextSchema,
  status: z.optional(z.unknown()),
  issuetype: z.optional(z.unknown()),
  priority: z.optional(z.unknown()),
  assignee: z.optional(z.unknown()),
  reporter: z.optional(z.unknown()),
  description: z.optional(z.unknown()),
  attachment: z.optional(z.unknown()),
  parent: z.optional(z.unknown()),
  subtasks: looseList(z.unknown()),
  labels: looseList(z.unknown()),
  comment: lenient({ comments: looseList(z.unknown()) }),
});

type Fields = z.output<typeof FieldsSchema>;

const SubtaskTypeSchema = z.object({ subtask: z.literal(true) });

const IssueSchema = lenient({ key: LooseTextSchema, fields: FieldsSchema });

const CommentSchema = lenient({
  id: LooseTextSchema,
  created: LooseTextSchema,
  author: z.optional(z.unknown()),
  body: z.optional(z.unknown()),
});

export const jiraName = (value: unknown) => NamedSchema.parse(value).name;

const jiraText = (value: unknown, options?: AdfMarkdownOptions) =>
  adfMarkdown(value, options) ?? LooseTextSchema.parse(value).trim();

export const jiraPerson = (value: unknown): JiraPerson | undefined => {
  const { accountId, displayName, avatarUrls } = PersonSchema.parse(value);
  const avatar = avatarUrls['48x48'];

  if (!accountId) return undefined;

  return {
    accountId,
    name: displayName || 'Unknown',
    ...(avatar.startsWith('https://') ? { avatar } : {}),
  };
};

export const jiraStatusCategory = (status: unknown) => {
  const category = JiraStatusCategorySchema.safeParse(
    StatusSchema.parse(status).statusCategory.key,
  );

  return category.success ? { statusCategory: category.data } : {};
};

const statusId = (status: unknown) => {
  const { id } = StatusSchema.parse(status);

  return /^\d{1,20}$/.test(id) ? { statusId: id } : {};
};

// A sub-task's parent. Jira names an epic as its stories' parent too, so only a sub-task's counts.
const parentOf = (fields: Fields) => {
  const { key, fields: parent } = IssueSchema.parse(fields.parent);

  if (!SubtaskTypeSchema.safeParse(fields.issuetype).success || !JIRA_KEY.test(key)) return {};

  const status = jiraName(parent.status);
  const type = jiraName(parent.issuetype);

  return {
    parent: {
      key,
      summary: parent.summary,
      ...(status ? { status } : {}),
      ...(type ? { type } : {}),
    },
  };
};

const subtaskCount = (fields: Fields) => {
  const { subtasks } = fields;

  if (!subtasks.length) return {};

  const done = subtasks.filter(
    (subtask) =>
      jiraStatusCategory(IssueSchema.parse(subtask).fields.status).statusCategory === 'done',
  ).length;

  return { subtaskCount: { done, total: subtasks.length } };
};

export const parseJiraIssue = (value: unknown, site?: string): JiraIssue | undefined => {
  const { key, fields } = IssueSchema.parse(value);

  if (!JIRA_KEY.test(key)) return undefined;

  const assignee = jiraPerson(fields.assignee);

  return {
    key,
    summary: fields.summary,
    status: jiraName(fields.status),
    ...statusId(fields.status),
    ...jiraStatusCategory(fields.status),
    type: jiraName(fields.issuetype),
    priority: jiraName(fields.priority),
    ...(assignee ? { assignee } : {}),
    updated: fields.updated,
    ...(site ? { url: `${site}/browse/${key}` } : {}),
    ...parentOf(fields),
    ...subtaskCount(fields),
  };
};

const parseJiraComment = (value: unknown): JiraComment => {
  const raw = CommentSchema.parse(value);
  const author = jiraPerson(raw.author);

  return {
    id: raw.id,
    ...(author ? { author } : {}),
    body: jiraText(raw.body),
    created: raw.created,
  };
};

export const parseJiraIssueDetail = (
  value: unknown,
  site?: string,
): Omit<JiraIssueDetail, 'viewer' | 'descriptionEditable' | 'descriptionLocked'> | undefined => {
  const issue = parseJiraIssue(value, site);

  if (!issue) return undefined;

  const { fields } = IssueSchema.parse(value);
  const reporter = jiraPerson(fields.reporter);
  const { created } = fields;

  return {
    ...issue,
    description: jiraText(fields.description, {
      mentions: true,
      media: jiraImages(fields.attachment),
    }),
    ...(reporter ? { reporter } : {}),
    ...(created ? { created } : {}),
    labels: fields.labels.filter((label) => typeof label === 'string'),
    subtasks: fields.subtasks.flatMap((subtask) => {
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
    comments: fields.comment.comments.map(parseJiraComment),
  };
};
