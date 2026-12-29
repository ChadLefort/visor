import type { CreateTicket } from '@visor/shared/chats/ticket';
import { RASTER_IMAGE_TYPES } from '@visor/shared/images/local-images';
import { JIRA_ATTACHMENT_ID, jiraImages } from '@visor/shared/jira/jira-attachments';
import { jiraLinkSuggestionsJql } from '@visor/shared/jira/jira-boards';
import {
  jiraName,
  jiraPerson,
  jiraStatusCategory,
  parseJiraIssue,
  parseJiraIssueDetail,
} from '@visor/shared/jira/jira-issues';
import {
  isStartableJiraIssue,
  JIRA_KEY,
  jiraBoardJql,
  jiraBoardSubtasksJql,
  jiraInProgressJql,
  jiraProjectJql,
} from '@visor/shared/jira/jira-panel';
import type {
  JiraBoard,
  JiraDescriptionInput,
  JiraIssue,
  JiraIssueDetail,
  JiraTransition,
} from '@visor/shared/jira/jira-panel';
import { RequestError } from '@visor/shared/responses';
import { SUGGESTED } from '@visor/shared/search';
import { lenient, looseList, LooseTextSchema, ObjectOrEmptySchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { abortable, createPromiseCache } from '~/server/cache/promises';
import { readImageResponse } from '~/server/images/remote-image';

import { markdownToAdf } from './adf';
import { descriptionEdit, descriptionMedia } from './description';
import { JIRA_PAGE_LIMIT, JIRA_READ_FAILED, JiraReadFailure, parseJiraIssueRecord } from './jira';
import { createIssueReconciler } from './reconcile';

export type JiraRest = {
  request: (
    path: string,
    options?: {
      method?: 'GET' | 'POST' | 'PUT';
      body?: unknown;
      signal?: AbortSignal;
      api?: 'agile';
    },
  ) => Promise<unknown>;
  site: () => Promise<string | undefined>;
  avatar: (url: string, signal?: AbortSignal) => Promise<JiraImage>;
  attachment: (id: string, signal?: AbortSignal) => Promise<JiraImage>;
};

type JiraImage = { body: ArrayBuffer; type: string };

// Jira errors can carry request details, so callers only learn that the call failed.
export class JiraError extends Error {}

export class JiraNotFound extends JiraError {}

export class JiraRefusal extends JiraError {
  constructor(readonly reasons: string[]) {
    super(JIRA_READ_FAILED);
  }
}

const MAX_JSON = 8 * 1024 * 1024;
const MAX_AVATAR = 512 * 1024;
const MAX_ATTACHMENT = 10 * 1024 * 1024;
const MAX_REFUSAL = 64 * 1024;

// Avatars come from the Jira site itself or Atlassian's and Gravatar's public image hosts.
const avatarHost = (host: string, site: string) =>
  host === new URL(site).host || host.endsWith('.atl-paas.net') || host === 'secure.gravatar.com';

export type JiraLogin = { url: string; email: string; token: string };

type JiraRestOptions = { login: JiraLogin; fetch?: typeof fetch };

type RequestOptions = NonNullable<Parameters<JiraRest['request']>[1]>;

const connection = ({ login: { url, email, token } }: JiraRestOptions) => ({
  server: url,
  authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`,
});

const request = async (
  options: JiraRestOptions,
  run: typeof fetch,
  path: string,
  { method = 'GET', body, signal, api }: RequestOptions = {},
) => {
  const { server, authorization } = connection(options);
  let response: Response;

  try {
    response = await run(`${server}${api === 'agile' ? '/rest/agile/1.0' : '/rest/api/3'}${path}`, {
      method,
      redirect: 'error',
      signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]),
      headers: {
        Accept: 'application/json',
        Authorization: authorization,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new JiraError(JIRA_READ_FAILED, { cause: error });
  }

  const length = Number(response.headers.get('content-length') ?? 0);

  if (response.status === 404) throw new JiraNotFound(JIRA_READ_FAILED);

  if (response.status >= 400 && response.status < 500 && length <= MAX_REFUSAL) {
    throw new JiraRefusal(refusalReasons(await response.text()));
  }

  if (!response.ok || length > MAX_JSON) throw new JiraError(JIRA_READ_FAILED);

  const text = await response.text();

  if (text.length > MAX_JSON) throw new JiraError(JIRA_READ_FAILED);

  return text ? (JSON.parse(text) as unknown) : {};
};

const RefusalSchema = lenient({
  errorMessages: looseList(LooseTextSchema),
  errors: z.catch(z.record(z.string(), LooseTextSchema), {}),
});

const refusalReasons = (body: string) => {
  if (body.length > MAX_REFUSAL) return [];

  const { errorMessages, errors } = RefusalSchema.parse(tryJson(body));

  return [...errorMessages, ...Object.values(errors)]
    .flatMap((reason) => (reason.trim() ? [reason.trim()] : []))
    .slice(0, 3)
    .map((reason) => (reason.length > 300 ? `${reason.slice(0, 299)}…` : reason));
};

const tryJson = (body: string): unknown => {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
};

const changeFailure = (error: unknown, fallback: string) =>
  new JiraError(
    error instanceof JiraRefusal && error.reasons.length
      ? `Jira said no: ${error.reasons.join(' ')}`
      : fallback,
    { cause: error },
  );

const avatar = async (
  options: JiraRestOptions,
  run: typeof fetch,
  url: string,
  signal?: AbortSignal,
) => {
  const { server, authorization } = connection(options);
  const target = URL.canParse(url) ? new URL(url) : undefined;

  if (!target || target.protocol !== 'https:' || !avatarHost(target.host, server)) {
    throw new RequestError('invalid-request', 'That avatar address isn’t allowed.');
  }

  const response = await run(target, {
    redirect: 'error',
    signal: AbortSignal.any([AbortSignal.timeout(10_000), ...(signal ? [signal] : [])]),
    // Only the Jira site gets the owner's credentials.
    headers: target.host === new URL(server).host ? { Authorization: authorization } : {},
  }).catch(() => undefined);

  return rasterImage(response, MAX_AVATAR);
};

const rasterImage = async (response: Response | undefined, max: number): Promise<JiraImage> => {
  const image = await readImageResponse(response, max);

  if (!image || !RASTER_IMAGE_TYPES.some((allowed) => allowed === image.type)) {
    throw new JiraError(JIRA_READ_FAILED);
  }

  return { body: image.bytes, type: image.type };
};

// Without `redirect=false` Jira sends the file's media store address rather than the file.
const attachment = async (
  options: JiraRestOptions,
  run: typeof fetch,
  id: string,
  signal?: AbortSignal,
) => {
  if (!JIRA_ATTACHMENT_ID.test(id)) {
    throw new RequestError('invalid-request', 'That attachment isn’t one Jira names.');
  }

  const { server, authorization } = connection(options);

  const response = await run(`${server}/rest/api/3/attachment/content/${id}?redirect=false`, {
    redirect: 'error',
    signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]),
    headers: { Authorization: authorization },
  }).catch(() => undefined);

  return rasterImage(response, MAX_ATTACHMENT);
};

export const createJiraRest = (options: JiraRestOptions): JiraRest => {
  const run = options.fetch ?? fetch;

  return {
    site: async () => options.login.url,
    request: (path, requestOptions) => request(options, run, path, requestOptions),
    avatar: (url, signal) => avatar(options, run, url, signal),
    attachment: (id, signal) => attachment(options, run, id, signal),
  };
};

const FIELDS = [
  'summary',
  'status',
  'priority',
  'assignee',
  'updated',
  'issuetype',
  'parent',
  'subtasks',
];

const DESCRIPTION_FIELDS = ['description', 'attachment'];
const INTAKE_FIELDS = ['summary', 'description', 'issuetype'];
const ASSIGNED_ISSUE_FIELDS = [...INTAKE_FIELDS, 'status', 'assignee'].join(',');

const DETAIL_FIELDS = [...FIELDS, 'reporter', 'labels', ...DESCRIPTION_FIELDS, 'comment'].join(',');

const IssueSchema = lenient({
  fields: lenient({ description: z.optional(z.unknown()), attachment: z.optional(z.unknown()) }),
  editmeta: lenient({ fields: ObjectOrEmptySchema }),
});

const issueDescription = (issue: unknown) => {
  const { fields } = IssueSchema.parse(issue);

  return { description: fields.description, images: jiraImages(fields.attachment) };
};

const SearchSchema = lenient({ issues: looseList(z.unknown()), nextPageToken: LooseTextSchema });

const AccountSchema = lenient({ accountId: LooseTextSchema });

const TransitionsSchema = lenient({
  transitions: looseList(
    lenient({ id: LooseTextSchema, name: LooseTextSchema, to: z.optional(z.unknown()) }),
  ),
});

export type ReadJiraBoard = (id?: number) => Promise<JiraBoard>;

type PanelContext = {
  rest: JiraRest;
  board: ReadJiraBoard;
  me: ReturnType<typeof createPromiseCache<undefined, string>>;
  reconciler: ReturnType<typeof createIssueReconciler>;
};

const read = async <T>(load: () => Promise<T>) => {
  try {
    return await load();
  } catch (error) {
    if (error instanceof RequestError) throw error;

    throw new JiraError(JIRA_READ_FAILED);
  }
};

// Jira answers up to 100 issues a page, so more follows its token for the next one.
const searchPages = async (
  panel: PanelContext,
  jql: string,
  limit: number,
  fields: readonly string[],
  signal?: AbortSignal,
): Promise<unknown[]> => {
  const reconcileIssues = await panel.reconciler.ids(
    (key) => panel.rest.request(`/issue/${key}?fields=summary`, { signal }),
    signal,
  );

  const issues: unknown[] = [];
  let token = '';

  do {
    const value = SearchSchema.parse(
      await panel.rest.request('/search/jql', {
        method: 'POST',
        body: {
          jql,
          fields,
          maxResults: Math.min(100, limit - issues.length),
          ...(reconcileIssues.length ? { reconcileIssues } : {}),
          ...(token ? { nextPageToken: token } : {}),
        },
        signal,
      }),
    );

    for (const issue of value.issues) panel.reconciler.remember(issue);

    issues.push(...value.issues);
    token = value.nextPageToken;
  } while (token && issues.length < limit);

  return issues;
};

const search = async (panel: PanelContext, jql: string, limit: number, signal?: AbortSignal) => {
  const [site, issues] = await Promise.all([
    panel.rest.site(),
    searchPages(panel, jql, limit, FIELDS, signal),
  ]);

  return issues.flatMap((issue) => parseJiraIssue(issue, site) ?? []);
};

const myself = (panel: PanelContext, signal?: AbortSignal) =>
  panel.me.read(undefined, () =>
    panel.rest.request('/myself', { signal }).then((value) => AccountSchema.parse(value).accountId),
  );

const isTimeoutError = (error: unknown) =>
  error instanceof JiraError && error.cause instanceof Error && error.cause.name === 'TimeoutError';

const readIntake = async <T>(signal: AbortSignal | undefined, load: () => Promise<T>) => {
  signal?.throwIfAborted();

  try {
    const result = await load();

    signal?.throwIfAborted();

    return result;
  } catch (error) {
    signal?.throwIfAborted();

    if (error instanceof JiraReadFailure) throw error;

    throw new JiraReadFailure(isTimeoutError(error) ? 'slow' : 'rest', { cause: error });
  }
};

const readAssigned = (
  panel: PanelContext,
  board: JiraBoard,
  signal?: AbortSignal,
): Promise<CreateTicket[]> =>
  readIntake(signal, async () => {
    const jql = jiraInProgressJql(board);

    if (!jql) return [];

    const [site, issues] = await Promise.all([
      panel.rest.site(),
      searchPages(panel, `${jql} ORDER BY updated DESC`, JIRA_PAGE_LIMIT, INTAKE_FIELDS, signal),
    ]);

    return issues.map((issue) => parseJiraIssueRecord(issue, site));
  });

const readAssignedIssue = (
  panel: PanelContext,
  key: string,
  board: JiraBoard,
  signal?: AbortSignal,
): Promise<CreateTicket | undefined> =>
  readIntake(signal, async () => {
    let value: unknown;
    let site: string | undefined;
    let viewer: string;

    try {
      [site, value, viewer] = await Promise.all([
        panel.rest.site(),
        panel.rest.request(`/issue/${key}?fields=${ASSIGNED_ISSUE_FIELDS}`, { signal }),
        myself(panel, signal),
      ]);
    } catch (error) {
      if (error instanceof JiraNotFound) return undefined;

      throw error;
    }

    panel.reconciler.remember(value);

    const issue = parseJiraIssue(value, site);

    if (!issue || issue.key !== key) throw new JiraReadFailure('rest');

    const startable = isStartableJiraIssue(board, {
      key: issue.key,
      status: issue.status,
      ...(issue.statusId ? { statusId: issue.statusId } : {}),
      ...(issue.assignee ? { assigneeAccountId: issue.assignee.accountId } : {}),
      viewer,
    });

    return startable ? parseJiraIssueRecord(value, site) : undefined;
  });

type BoardSearch = (board: JiraBoard) => Promise<JiraIssue[]>;

const readBoardIssues = (
  panel: PanelContext,
  find: BoardSearch,
  id?: number,
  signal?: AbortSignal,
) =>
  read(async () => {
    const [issues, account] = await Promise.all([
      panel.board(id).then(find),
      myself(panel, signal),
    ]);

    return issues.map((issue) => ({ ...issue, mine: issue.assignee?.accountId === account }));
  });

const readBoard = (panel: PanelContext, id?: number, signal?: AbortSignal) =>
  readBoardIssues(panel, (board) => search(panel, jiraBoardJql(board), 1000, signal), id, signal);

const readSuggestions = (panel: PanelContext, id?: number, signal?: AbortSignal) =>
  readBoardIssues(
    panel,
    async (board) => {
      const tiers = await Promise.all(
        jiraLinkSuggestionsJql(board).map((jql) => search(panel, jql, SUGGESTED, signal)),
      );

      return tiers.flat().slice(0, SUGGESTED);
    },
    id,
    signal,
  );

// The board's sub-tasks, each with its parent, read apart so they never crowd its issues out of the
// limit. A Jira that refuses the query, like one without sub-task types, has none to show.
const readSubtasks = (panel: PanelContext, id?: number, signal?: AbortSignal) =>
  readBoardIssues(
    panel,
    async (board) => {
      try {
        const subtasks = await search(panel, jiraBoardSubtasksJql(board), 1000, signal);

        return subtasks.filter((issue) => issue.parent);
      } catch (error) {
        if (error instanceof JiraRefusal) return [];

        throw error;
      }
    },
    id,
    signal,
  );

const searchIssues = (panel: PanelContext, query: string, signal?: AbortSignal) => {
  const term = query.trim();

  if (!term || term.length > 200 || /\p{Cc}/u.test(term)) {
    throw new RequestError('invalid-request', 'Search for a key or up to 200 characters of text.');
  }

  return read(async () => {
    const jql = JIRA_KEY.test(term.toUpperCase())
      ? `key = ${term.toUpperCase()}`
      : `${jiraProjectJql(await panel.board())} AND text ~ "${term.replaceAll(/["\\]/g, String.raw`\$&`)}" ORDER BY updated DESC`;

    return search(panel, jql, 40, signal);
  });
};

// Jira lists a field under the issue's edit metadata only when the owner may change it.
const descriptionEditable = (value: unknown) =>
  'description' in IssueSchema.parse(value).editmeta.fields;

const readIssue = (panel: PanelContext, key: string, signal?: AbortSignal) =>
  read(async (): Promise<JiraIssueDetail> => {
    const [site, value, viewer] = await Promise.all([
      panel.rest.site(),
      panel.rest.request(`/issue/${key}?fields=${DETAIL_FIELDS}&expand=editmeta`, { signal }),
      myself(panel, signal),
    ]);

    panel.reconciler.remember(value);

    const detail = parseJiraIssueDetail(value, site);

    if (!detail || detail.key !== key) throw new JiraError(JIRA_READ_FAILED);

    const { description, images } = issueDescription(value);
    const edit = descriptionEdit(description, images);

    return {
      ...detail,
      viewer,
      descriptionEditable: descriptionEditable(value),
      ...('locked' in edit ? { descriptionLocked: edit.locked } : {}),
    };
  });

const readUsers = (rest: JiraRest, key: string, query: string, signal?: AbortSignal) =>
  read(async () =>
    looseList(z.unknown())
      .parse(
        await rest.request(
          `/user/assignable/search?${new URLSearchParams({ issueKey: key, query: query.slice(0, 100), maxResults: '8' })}`,
          { signal },
        ),
      )
      .flatMap((user) => jiraPerson(user) ?? []),
  );

const comment = async (rest: JiraRest, key: string, markdown: string) => {
  try {
    await rest.request(`/issue/${key}/comment`, {
      method: 'POST',
      body: { body: markdownToAdf(markdown) },
    });
  } catch (error) {
    throw new JiraError(
      "Jira didn't accept that comment. Check the issue, and your API token in Settings, Jira.",
      {
        cause: error,
      },
    );
  }
};

// The owner's own description; the agent never calls this. Jira is read again first, so a description
// changed there since the owner started, or one that now holds what Markdown can't keep, isn't
// overwritten. Its images go back as Jira has them now, never as the client describes them.
const describe = async (rest: JiraRest, key: string, { body, base }: JiraDescriptionInput) => {
  const current = await read(() =>
    rest.request(`/issue/${key}?fields=${DESCRIPTION_FIELDS.join(',')}&expand=editmeta`),
  );

  if (!descriptionEditable(current)) {
    throw new RequestError('stale', "Jira doesn't let you edit this description.");
  }

  const { description, images } = issueDescription(current);
  const edit = descriptionEdit(description, images);

  if ('locked' in edit) throw new RequestError('stale', edit.locked);

  if (edit.markdown !== base.trim()) {
    throw new RequestError(
      'stale',
      'The description changed in Jira since you started editing. Copy your text, then refresh to see theirs.',
    );
  }

  try {
    await rest.request(`/issue/${key}`, {
      method: 'PUT',
      body: {
        fields: {
          description: body ? markdownToAdf(body, descriptionMedia(description, images)) : null,
        },
      },
    });
  } catch (error) {
    throw changeFailure(
      error,
      "Jira didn't accept that description. Check the issue, and your API token in Settings, Jira.",
    );
  }
};

const readTransitions = (rest: JiraRest, key: string, signal?: AbortSignal) =>
  read(async () =>
    TransitionsSchema.parse(
      await rest.request(`/issue/${key}/transitions`, { signal }),
    ).transitions.flatMap(({ id, name, to }) => {
      const status = jiraName(to);

      const found: JiraTransition[] =
        id && status ? [{ id, name, status, ...jiraStatusCategory(to) }] : [];

      return found;
    }),
  );

const transition = async (panel: PanelContext, key: string, id: string) => {
  try {
    await panel.rest.request(`/issue/${key}/transitions`, {
      method: 'POST',
      body: { transition: { id } },
    });
  } catch (error) {
    throw changeFailure(
      error,
      "Jira didn't accept that status change. Check the issue's workflow.",
    );
  }

  panel.reconciler.markWritten(key);
};

const assign = async (panel: PanelContext, key: string, accountId: string | null) => {
  try {
    await panel.rest.request(`/issue/${key}/assignee`, { method: 'PUT', body: { accountId } });
  } catch (error) {
    throw changeFailure(
      error,
      "Jira didn't accept that assignee. Check they can work on the issue.",
    );
  }

  panel.reconciler.markWritten(key);
};

const rename = async (panel: PanelContext, key: string, summary: string) => {
  try {
    await panel.rest.request(`/issue/${key}`, { method: 'PUT', body: { fields: { summary } } });
  } catch (error) {
    throw changeFailure(error, "Jira didn't accept that summary. Check the issue.");
  }

  panel.reconciler.markWritten(key);
};

export type NewJiraIssue = {
  type: string;
  project: string;
  parent?: string;
  summary: string;
  body?: string;
};

const CreatedSchema = z.object({ key: z.string().check(z.regex(JIRA_KEY)) });

const create = async (panel: PanelContext, issue: NewJiraIssue) => {
  const { type, project, parent, summary, body } = issue;
  let created: unknown;

  try {
    created = await panel.rest.request('/issue', {
      method: 'POST',
      body: {
        fields: {
          project: { key: project },
          issuetype: { name: type },
          summary,
          ...(parent ? { parent: { key: parent } } : {}),
          ...(body ? { description: markdownToAdf(body) } : {}),
        },
      },
    });
  } catch (error) {
    throw changeFailure(error, "Jira didn't accept that ticket. Check its project and type.");
  }

  const { key } = CreatedSchema.parse(created);

  panel.reconciler.markWritten(key);

  return key;
};

const exists = async (rest: JiraRest, key: string, signal?: AbortSignal) => {
  try {
    await rest.request(`/issue/${key}?fields=summary`, { signal });

    return true;
  } catch (error) {
    if (error instanceof JiraNotFound) return false;

    throw error;
  }
};

const MOST_FOUND = 50;

const JIRA_READ_FRESH_MS = 15_000;

const freshReads = <T>() =>
  createPromiseCache<string, T>({ ttlMs: JIRA_READ_FRESH_MS, maxEntries: 16 });

export const createJiraPanel = (rest: JiraRest, board: ReadJiraBoard) => {
  const panel: PanelContext = {
    rest,
    board,
    me: createPromiseCache(),
    reconciler: createIssueReconciler(),
  };

  const boards = freshReads<Awaited<ReturnType<typeof readBoard>>>();
  const subtasks = freshReads<Awaited<ReturnType<typeof readSubtasks>>>();
  const issues = freshReads<Awaited<ReturnType<typeof readIssue>>>();
  const assigned = freshReads<Awaited<ReturnType<typeof readAssigned>>>();

  const boardKey = async (id?: number) => JSON.stringify(await board(id));

  const wrote = <T>(write: Promise<T>) =>
    write.finally(() => {
      for (const reads of [boards, subtasks, issues, assigned]) reads.clear();
    });

  return {
    board: async (id?: number, signal?: AbortSignal) =>
      abortable(
        boards.read(await boardKey(id), () => readBoard(panel, id)),
        signal,
      ),
    subtasks: async (id?: number, signal?: AbortSignal) =>
      abortable(
        subtasks.read(await boardKey(id), () => readSubtasks(panel, id)),
        signal,
      ),
    suggestions: (id?: number, signal?: AbortSignal) => readSuggestions(panel, id, signal),
    assigned: async (target: JiraBoard, signal?: AbortSignal) =>
      abortable(
        assigned.read(JSON.stringify(target), () => readAssigned(panel, target)),
        signal,
      ),
    assignedIssue: (key: string, target: JiraBoard, signal?: AbortSignal) =>
      readAssignedIssue(panel, key, target, signal),
    search: (query: string, signal?: AbortSignal) => searchIssues(panel, query, signal),
    issue: (key: string, signal?: AbortSignal) =>
      abortable(
        issues.read(key, () => readIssue(panel, key)),
        signal,
      ),
    users: (key: string, query: string, signal?: AbortSignal) =>
      readUsers(rest, key, query, signal),
    comment: (key: string, markdown: string) => wrote(comment(rest, key, markdown)),
    describe: (key: string, input: JiraDescriptionInput) => wrote(describe(rest, key, input)),
    transitions: (key: string, signal?: AbortSignal) => readTransitions(rest, key, signal),
    transition: (key: string, id: string) => wrote(transition(panel, key, id)),
    assign: (key: string, accountId: string | null) => wrote(assign(panel, key, accountId)),
    rename: (key: string, summary: string) => wrote(rename(panel, key, summary)),
    create: (issue: NewJiraIssue) => wrote(create(panel, issue)),
    query: (jql: string, signal?: AbortSignal) =>
      read(() => search(panel, jql, MOST_FOUND, signal)),
    avatar: (url: string, signal?: AbortSignal) => rest.avatar(url, signal),
    attachment: (id: string, signal?: AbortSignal) => rest.attachment(id, signal),
    exists: (key: string, signal?: AbortSignal) => exists(rest, key, signal),
  };
};
