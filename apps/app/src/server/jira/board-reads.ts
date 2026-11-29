import type { JiraBoardRead, JiraBoardSummary, JiraConnection } from '@visor/shared/jira-boards';
import { jiraPerson, jiraStatusCategory } from '@visor/shared/jira-issues';
import { JiraBoardIdSchema, JiraBoardSchema, JiraStatusIdSchema } from '@visor/shared/jira-panel';
import { list, record, text } from '@visor/shared/json-shape';

import { createJiraPanel, JIRA_READ_FAILED, JiraError, JiraNotFound } from './panel';
import type { JiraRest, ReadJiraBoard } from './panel';

// Jira pages boards 50 at a time; past this many, the list is long enough to search.
const MAX_BOARDS = 500;
const PROJECT_KEY = /^[A-Z][A-Z0-9]{0,9}$/;

const summary = (value: unknown): JiraBoardSummary[] => {
  const board = record(value);
  const id = JiraBoardIdSchema.safeParse(board.id);
  const name = text(board.name).trim();

  if (!id.success || !name) return [];

  const location = record(board.location);
  const key = text(location.projectKey);
  const project = text(location.projectName) || text(location.displayName) || key;

  return [
    {
      id: id.data,
      name,
      type: text(board.type) || 'simple',
      ...(PROJECT_KEY.test(key) ? { project: { key, name: project } } : {}),
    },
  ];
};

const readBoards = async (rest: JiraRest, signal?: AbortSignal) => {
  const boards: JiraBoardSummary[] = [];
  let last = false;

  for (let startAt = 0; startAt < MAX_BOARDS && !last;) {
    const page = record(
      await rest.request(`/board?startAt=${startAt}&maxResults=50`, { signal, api: 'agile' }),
    );

    const values = list(page.values);

    boards.push(...values.flatMap(summary));
    startAt += values.length;
    last = page.isLast !== false || !values.length;
  }

  return { boards, complete: last };
};

const searchBoards = async (rest: JiraRest, query: string, signal?: AbortSignal) => {
  const term = query.trim();
  const key = term.toUpperCase();

  const pages = await Promise.all([
    rest.request(`/board?name=${encodeURIComponent(term)}&maxResults=50`, { signal, api: 'agile' }),
    ...(PROJECT_KEY.test(key)
      ? [rest.request(`/board?projectKeyOrId=${key}&maxResults=50`, { signal, api: 'agile' })]
      : []),
  ]);

  const found = pages.flatMap((page) => list(record(page).values).flatMap(summary));

  return [...new Map(found.map((board) => [board.id, board])).values()];
};

const readStatuses = async (rest: JiraRest, signal?: AbortSignal) =>
  new Map(
    list(await rest.request('/status', { signal })).flatMap((status) => {
      const id = JiraStatusIdSchema.safeParse(text(status.id));
      const name = text(status.name).trim();

      return id.success && name
        ? [[id.data, { name, category: jiraStatusCategory(status).statusCategory }] as const]
        : [];
    }),
  );

const readProjects = async (rest: JiraRest, id: number, signal?: AbortSignal) =>
  list(
    record(await rest.request(`/board/${id}/project?maxResults=50`, { signal, api: 'agile' }))
      .values,
  ).flatMap((project) => {
    const key = text(project.key);

    return PROJECT_KEY.test(key) ? [key] : [];
  });

// The board's features are optional to it, so their read gives up long before Jira's own timeout.
const FEATURES_TIMEOUT = 3000;

// Whether the board's backlog is on. Jira's configuration doesn't say, but its features do. A Jira
// without them says no; one that fails to answer leaves it unknown, so a saved backlog stays.
const readBacklogOn = async (rest: JiraRest, id: number, signal?: AbortSignal) => {
  const timeout = AbortSignal.any([
    AbortSignal.timeout(FEATURES_TIMEOUT),
    ...(signal ? [signal] : []),
  ]);

  try {
    const features = record(
      await rest.request(`/board/${id}/features`, { signal: timeout, api: 'agile' }),
    ).features;

    return list(features).some(
      (feature) => text(feature.boardFeature) === 'BACKLOG' && text(feature.state) === 'ENABLED',
    );
  } catch (error) {
    if (signal?.aborted) throw error;

    return error instanceof JiraNotFound ? false : undefined;
  }
};

type Statuses = Awaited<ReturnType<typeof readStatuses>>;

const readBoard = async (rest: JiraRest, id: number, signal?: AbortSignal, known?: Statuses) => {
  const [configuration, projects, statuses, backlogOn] = await Promise.all([
    rest.request(`/board/${id}/configuration`, { signal, api: 'agile' }),
    readProjects(rest, id, signal),
    known ?? readStatuses(rest, signal),
    readBacklogOn(rest, id, signal),
  ]);

  const config = record(configuration);

  const columns = list(record(config.columnConfig).columns).map((column) => ({
    name: text(column.name).trim(),
    statuses: list(column.statuses).flatMap((status) => {
      const found = statuses.get(text(status.id));

      return found ? [{ id: text(status.id), ...found }] : [];
    }),
  }));

  // A Kanban board with its backlog on keeps it in the first column. A Scrum board's backlog is
  // what's outside its sprints, so it has no column of its own.
  const kanban = text(config.type) === 'kanban';
  const backlog = kanban && backlogOn ? columns[0]?.name : undefined;

  const board: JiraBoardRead = {
    id,
    name: text(config.name).trim(),
    projectKeys: [...new Set(projects)].slice(0, 20),
    columns,
    ...(backlog ? { backlog } : {}),
    ...(kanban && backlogOn === undefined ? { backlogUnread: true } : {}),
  };

  // What Visor can't key or quote into JQL, like a status name with a quote, can't be mapped.
  const valid = JiraBoardSchema.safeParse({ ...board, stages: {} });

  if (!valid.success) {
    throw new JiraError("Visor can't map that board's columns. Check its projects and statuses.");
  }

  return board;
};

const readConnection = async (rest: JiraRest, signal?: AbortSignal): Promise<JiraConnection> => {
  const site = await rest.site();

  try {
    const me = record(await rest.request('/myself', { signal }));
    const person = jiraPerson(me);
    const email = text(me.emailAddress);

    return {
      connected: true,
      ...(site ? { site } : {}),
      ...(person
        ? {
            account: {
              name: person.name,
              ...(email ? { email } : {}),
              ...(person.avatar ? { avatar: person.avatar } : {}),
            },
          }
        : {}),
    };
  } catch {
    // Why it failed can carry request details, so the page says what to check.
    return { connected: false, ...(site ? { site } : {}), error: JIRA_READ_FAILED };
  }
};

const failed = <T>(load: Promise<T>) =>
  load.catch((error: unknown) => {
    throw error instanceof JiraError ? error : new JiraError(JIRA_READ_FAILED, { cause: error });
  });

export const createJiraView = (rest: JiraRest, board: ReadJiraBoard) => ({
  ...createJiraPanel(rest, board),
  boards: (signal?: AbortSignal) => failed(readBoards(rest, signal)),
  searchBoards: (query: string, signal?: AbortSignal) => failed(searchBoards(rest, query, signal)),
  /** Reads a board; `statuses`, read once for several boards, saves reading them for each. */
  readBoard: (id: number, signal?: AbortSignal, statuses?: Statuses) =>
    failed(readBoard(rest, id, signal, statuses)),
  statuses: (signal?: AbortSignal) => failed(readStatuses(rest, signal)),
  connection: (signal?: AbortSignal) => readConnection(rest, signal),
});

export type JiraView = ReturnType<typeof createJiraView>;
