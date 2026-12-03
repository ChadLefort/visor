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
  JIRA_KEY,
  jiraBoardJql,
  jiraBoardSubtasksJql,
  jiraProjectJql,
} from '@visor/shared/jira/jira-panel';
import type {
  JiraBoard,
  JiraDescriptionInput,
  JiraIssue,
  JiraIssueDetail,
  JiraTransition,
} from '@visor/shared/jira/jira-panel';
import { WorkflowControlError } from '@visor/shared/responses';
import { SUGGESTED } from '@visor/shared/search';
import { lenient, looseList, LooseTextSchema, ObjectOrEmptySchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { createPromiseCache } from '~/server/cache/promises';
import { readImageResponse } from '~/server/images/remote-image';

import { markdownToAdf } from './adf';
import { descriptionEdit, descriptionMedia } from './description';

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

/**
 * Jira turned a request down and said why. Only the owner's own changes repeat `reasons`, which are
 * Jira's workflow and field messages; everything else still says only that the call failed.
 */
export class JiraRefusal extends JiraError {
  constructor(readonly reasons: string[]) {
    super(JIRA_READ_FAILED);
  }
}

export const JIRA_READ_FAILED = 'Jira read failed. Check JIRA_API_TOKEN and the jira CLI login.';
const MAX_JSON = 8 * 1024 * 1024;
const MAX_AVATAR = 512 * 1024;
const MAX_ATTACHMENT = 10 * 1024 * 1024;
const MAX_REFUSAL = 64 * 1024;

// Avatars come from the Jira site itself or Atlassian's and Gravatar's public image hosts.
const avatarHost = (host: string, site: string) =>
  host === new URL(site).host || host.endsWith('.atl-paas.net') || host === 'secure.gravatar.com';

type Account = { server?: string; login?: string };

type JiraRestOptions = {
  readAccount: (signal?: AbortSignal) => Promise<Account>;
  token: () => string | undefined;
  fetch?: typeof fetch;
};

type RequestOptions = NonNullable<Parameters<JiraRest['request']>[1]>;

const connection = async (options: JiraRestOptions, signal?: AbortSignal) => {
  const { server, login } = await options.readAccount(signal);
  const token = options.token();

  if (!server || !login || !token) throw new JiraError(JIRA_READ_FAILED);

  return { server, authorization: `Basic ${btoa(`${login}:${token}`)}` };
};

const request = async (
  options: JiraRestOptions,
  run: typeof fetch,
  path: string,
  { method = 'GET', body, signal, api }: RequestOptions = {},
) => {
  const { server, authorization } = await connection(options, signal);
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

// The owner's change, refused: Jira's reasons when it gave any, else the usual cause.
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
  const { server, authorization } = await connection(options, signal);
  const target = URL.canParse(url) ? new URL(url) : undefined;

  if (!target || target.protocol !== 'https:' || !avatarHost(target.host, server)) {
    throw new WorkflowControlError('invalid-request', 'That avatar address isn’t allowed.');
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
    throw new WorkflowControlError('invalid-request', 'That attachment isn’t one Jira names.');
  }

  const { server, authorization } = await connection(options, signal);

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
    site: async () => (await options.readAccount()).server,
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
};

const read = async <T>(load: () => Promise<T>) => {
  try {
    return await load();
  } catch (error) {
    if (error instanceof WorkflowControlError) throw error;

    throw new JiraError(JIRA_READ_FAILED);
  }
};

// Jira answers up to 100 issues a page, so more follows its token for the next one.
const searchPages = async (
  rest: JiraRest,
  jql: string,
  limit: number,
  signal?: AbortSignal,
): Promise<unknown[]> => {
  const issues: unknown[] = [];
  let token = '';

  do {
    const value = SearchSchema.parse(
      await rest.request('/search/jql', {
        method: 'POST',
        body: {
          jql,
          fields: FIELDS,
          maxResults: Math.min(100, limit - issues.length),
          ...(token ? { nextPageToken: token } : {}),
        },
        signal,
      }),
    );

    issues.push(...value.issues);
    token = value.nextPageToken;
  } while (token && issues.length < limit);

  return issues;
};

const search = async (rest: JiraRest, jql: string, limit: number, signal?: AbortSignal) => {
  const [site, issues] = await Promise.all([rest.site(), searchPages(rest, jql, limit, signal)]);

  return issues.flatMap((issue) => parseJiraIssue(issue, site) ?? []);
};

const myself = (panel: PanelContext, signal?: AbortSignal) =>
  panel.me.read(undefined, () =>
    panel.rest.request('/myself', { signal }).then((value) => AccountSchema.parse(value).accountId),
  );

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
  readBoardIssues(
    panel,
    (board) => search(panel.rest, jiraBoardJql(board), 1000, signal),
    id,
    signal,
  );

const readSuggestions = (panel: PanelContext, id?: number, signal?: AbortSignal) =>
  readBoardIssues(
    panel,
    async (board) => {
      const tiers = await Promise.all(
        jiraLinkSuggestionsJql(board).map((jql) => search(panel.rest, jql, SUGGESTED, signal)),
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
        const subtasks = await search(panel.rest, jiraBoardSubtasksJql(board), 1000, signal);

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
    throw new WorkflowControlError(
      'invalid-request',
      'Search for a key or up to 200 characters of text.',
    );
  }

  return read(async () => {
    const jql = JIRA_KEY.test(term.toUpperCase())
      ? `key = ${term.toUpperCase()}`
      : `${jiraProjectJql(await panel.board())} AND text ~ "${term.replaceAll(/["\\]/g, String.raw`\$&`)}" ORDER BY updated DESC`;

    return search(panel.rest, jql, 40, signal);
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

// The owner's own comment; the agent never calls this.
const comment = async (rest: JiraRest, key: string, markdown: string) => {
  try {
    await rest.request(`/issue/${key}/comment`, {
      method: 'POST',
      body: { body: markdownToAdf(markdown) },
    });
  } catch (error) {
    throw new JiraError("Jira didn't accept that comment. Check JIRA_API_TOKEN and the issue.", {
      cause: error,
    });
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
    throw new WorkflowControlError('stale', "Jira doesn't let you edit this description.");
  }

  const { description, images } = issueDescription(current);
  const edit = descriptionEdit(description, images);

  if ('locked' in edit) throw new WorkflowControlError('stale', edit.locked);

  if (edit.markdown !== base.trim()) {
    throw new WorkflowControlError(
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
      "Jira didn't accept that description. Check JIRA_API_TOKEN and the issue.",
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

// The owner moving their issue; the agent never calls this.
const transition = async (rest: JiraRest, key: string, id: string) => {
  try {
    await rest.request(`/issue/${key}/transitions`, {
      method: 'POST',
      body: { transition: { id } },
    });
  } catch (error) {
    throw changeFailure(
      error,
      "Jira didn't accept that status change. Check the issue's workflow.",
    );
  }
};

// The owner assigning the issue, or unassigning it with null; the agent never calls this.
const assign = async (rest: JiraRest, key: string, accountId: string | null) => {
  try {
    await rest.request(`/issue/${key}/assignee`, { method: 'PUT', body: { accountId } });
  } catch (error) {
    throw changeFailure(
      error,
      "Jira didn't accept that assignee. Check they can work on the issue.",
    );
  }
};

// Whether Jira has the issue; a key it doesn't know, like TEST-2026 in a release branch, isn't one.
const exists = async (rest: JiraRest, key: string, signal?: AbortSignal) => {
  try {
    await rest.request(`/issue/${key}?fields=summary`, { signal });

    return true;
  } catch (error) {
    if (error instanceof JiraNotFound) return false;

    throw error;
  }
};

export const createJiraPanel = (rest: JiraRest, board: ReadJiraBoard) => {
  const panel: PanelContext = { rest, board, me: createPromiseCache() };

  return {
    board: (id?: number, signal?: AbortSignal) => readBoard(panel, id, signal),
    subtasks: (id?: number, signal?: AbortSignal) => readSubtasks(panel, id, signal),
    suggestions: (id?: number, signal?: AbortSignal) => readSuggestions(panel, id, signal),
    search: (query: string, signal?: AbortSignal) => searchIssues(panel, query, signal),
    issue: (key: string, signal?: AbortSignal) => readIssue(panel, key, signal),
    users: (key: string, query: string, signal?: AbortSignal) =>
      readUsers(rest, key, query, signal),
    comment: (key: string, markdown: string) => comment(rest, key, markdown),
    describe: (key: string, input: JiraDescriptionInput) => describe(rest, key, input),
    transitions: (key: string, signal?: AbortSignal) => readTransitions(rest, key, signal),
    transition: (key: string, id: string) => transition(rest, key, id),
    assign: (key: string, accountId: string | null) => assign(rest, key, accountId),
    avatar: (url: string, signal?: AbortSignal) => rest.avatar(url, signal),
    attachment: (id: string, signal?: AbortSignal) => rest.attachment(id, signal),
    exists: (key: string, signal?: AbortSignal) => exists(rest, key, signal),
  };
};
