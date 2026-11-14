import {
  boardStatusNames,
  type JiraBoard,
  type JiraStatusCategory,
} from '@visor/shared/jira-panel';

// Aperture's Jira boards and their columns, for the board picker and the workflow mapping.

const STATUSES = {
  '10000': ['To Do', 'new'],
  '3': ['In Progress', 'indeterminate'],
  '10002': ['Code Review', 'indeterminate'],
  '10003': ['In QA', 'indeterminate'],
  '10004': ['QA Passed', 'indeterminate'],
  '10005': ['Ready to Release', 'indeterminate'],
  '10006': ['Done', 'done'],
  '10007': ["Won't Do", 'done'],
  '10008': ['Ready for QA', 'indeterminate'],
  '10010': ['Triage', 'new'],
  '10020': ['Backlog', 'new'],
  '10021': ['Selected for Development', 'new'],
  '10022': ['In Review', 'indeterminate'],
  '10030': ['Blocked', 'indeterminate'],
  '10040': ['Solutioning', 'new'],
} as const satisfies Record<string, readonly [string, JiraStatusCategory]>;

type StatusId = keyof typeof STATUSES;

const PROJECTS = {
  TEST: 'Test Chambers',
  GEL: 'Repulsion Gel',
  CORE: 'Core Systems',
} as const;

type DemoBoard = {
  id: number;
  name: string;
  type: 'scrum' | 'kanban';
  project: keyof typeof PROJECTS;
  projects: (keyof typeof PROJECTS)[];
  columns: [string, StatusId[]][];
  /** A Kanban board whose backlog Jira has on, which it keeps in the first column. */
  backlog?: boolean;
};

const SPRINT: DemoBoard = {
  id: 1,
  name: 'TEST Sprint board',
  type: 'scrum',
  project: 'TEST',
  projects: ['TEST', 'GEL', 'CORE'],
  columns: [
    ['Backlog', ['10040']],
    ['To Do', ['10000']],
    ['In Progress', ['3']],
    ['Code Review', ['10002', '10008']],
    ['QA', ['10003', '10004']],
    ['Ready to Release', ['10005']],
    ['Done', ['10006', '10007']],
  ],
};

const BOARDS: DemoBoard[] = [
  SPRINT,
  {
    id: 2,
    name: 'TEST Bug triage',
    type: 'kanban',
    project: 'TEST',
    projects: ['TEST'],
    columns: [
      ['Triage', ['10010']],
      ['Fixing', ['3']],
      ['Verifying', ['10003']],
      ['Closed', ['10006']],
    ],
  },
  {
    id: 3,
    name: 'Gel Kanban',
    type: 'kanban',
    project: 'GEL',
    projects: ['GEL'],
    backlog: true,
    columns: [
      ['Backlog', ['10020']],
      ['Selected', ['10021']],
      ['In Progress', ['3']],
      ['Review', ['10022']],
      ['Done', ['10006']],
    ],
  },
  {
    id: 4,
    name: 'Gel release train',
    type: 'scrum',
    project: 'GEL',
    projects: ['GEL'],
    columns: [
      ['To Do', ['10000']],
      ['In Progress', ['3']],
      ['Release QA', ['10003']],
      ['Shipped', ['10006']],
    ],
  },
  {
    id: 5,
    name: 'Core Ops',
    type: 'kanban',
    project: 'CORE',
    projects: ['CORE'],
    columns: [
      ['To Do', ['10000']],
      ['Doing', ['3']],
      ['Blocked', ['10030']],
      ['Done', ['10006']],
    ],
  },
];

const columns = (board: DemoBoard) =>
  board.columns.map(([name, ids]) => ({
    name,
    statuses: ids.map((id) => ({ id, name: STATUSES[id][0] })),
  }));

/**
 * The TEST Sprint board, whose Code Review column also holds Ready for QA and whose QA column holds
 * In QA and QA Passed, as Aperture mapped it. Its first column is a Backlog of tickets still being
 * worked out, which the Jira page hides until shown.
 */
export const DEMO_JIRA_BOARD: JiraBoard = {
  id: SPRINT.id,
  name: SPRINT.name,
  projectKeys: SPRINT.projects,
  columns: columns(SPRINT),
  stages: {
    '10040': 'new',
    '10000': 'new',
    '3': 'building',
    '10002': 'review',
    '10008': 'review',
    '10003': 'testing',
    '10004': 'approved',
    '10005': 'merged',
    '10006': 'ignore',
    '10007': 'ignore',
  },
};

// Jira's board list, a page at a time, or those matching a name or project key.
const boardPage = (path: string) => {
  const params = new URL(path, 'https://demo').searchParams;
  const startAt = Number(params.get('startAt') ?? 0);
  const name = params.get('name')?.toLowerCase();
  const project = params.get('projectKeyOrId');

  const found = BOARDS.filter(
    (board) =>
      (!name || board.name.toLowerCase().includes(name)) &&
      (!project || board.projects.some((key) => key === project)),
  );

  return {
    isLast: true,
    values: found.slice(startAt).map(({ id, name: title, type, project: key }) => ({
      id,
      name: title,
      type,
      location: { projectKey: key, projectName: PROJECTS[key] },
    })),
  };
};

/** Jira's agile API for Aperture's boards, or undefined for a path it doesn't serve. */
export const demoBoardRequest = (path: string) => {
  if (path.startsWith('/board?')) return boardPage(path);

  const [, id, part] = /^\/board\/(\d+)\/(configuration|project|features)/.exec(path) ?? [];
  const board = BOARDS.find((item) => item.id === Number(id));

  if (!board) return undefined;

  if (part === 'project')
    return { values: board.projects.map((key) => ({ key, name: PROJECTS[key] })) };

  if (part === 'features')
    return {
      features: [{ boardFeature: 'BACKLOG', state: board.backlog ? 'ENABLED' : 'DISABLED' }],
    };

  return {
    id: board.id,
    name: board.name,
    type: board.type,
    columnConfig: {
      columns: board.columns.map(([name, ids]) => ({
        name,
        statuses: ids.map((status) => ({ id: status })),
      })),
    },
  };
};

/** Jira's `/status`: every status with its category. */
export const demoStatuses = () =>
  Object.entries(STATUSES).map(([id, [name, key]]) => ({ id, name, statusCategory: { key } }));

/** A demo status by its name, as Jira's issues carry it. */
export const demoStatus = (name: string) => {
  const id = Object.entries(STATUSES).find(([, [status]]) => status === name)?.[0];

  return id ? { id, name } : { name };
};

/** A demo status with Jira's category for it, as an issue's sub-tasks carry it. */
export const demoStatusWithCategory = (name: string) => {
  const found = Object.entries(STATUSES).find(([, [status]]) => status === name);

  return found ? { id: found[0], name, statusCategory: { key: found[1][1] } } : demoStatus(name);
};

/**
 * The Sprint board's statuses the demo's workflow has transitions to, by transition id from 11.
 * Ready for QA has none, like a status only Jira's automation sets, so no move reaches it.
 */
export const demoTransitions = (from: string) =>
  boardStatusNames(DEMO_JIRA_BOARD).flatMap((status, index) =>
    status === from || status === 'Ready for QA' ? [] : [{ id: String(11 + index), status }],
  );

/** The status a demo transition moves an issue to, by its id. */
export const demoTransitionStatus = (id: string) =>
  demoTransitions('').find((transition) => transition.id === id)?.status;
