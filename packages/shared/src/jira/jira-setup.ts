import { repositoryName } from '../projects/project-groups';
import type { Project } from '../projects/projects';
import type { SettingsValues } from '../settings/settings';
import { boardStatuses, orList } from './jira-panel';
import type { JiraBoard } from './jira-panel';

type Links = NonNullable<SettingsValues['jiraProjects']>;

export const relinkedKey = (links: Links, key: string, paths: string[]): Links => {
  const { [key]: _replaced, ...rest } = links;

  return paths.length ? { ...rest, [key]: paths } : rest;
};

export const keyProjectsNote = (linked: readonly string[], projects: Project[] | undefined) => {
  if (!projects) return undefined;

  const gone = linked.filter((path) => !projects.some((project) => project.path === path));
  const kept = linked.length - gone.length;

  if (!linked.length) {
    return projects.length
      ? "Its tickets don't start until you link a project."
      : 'Add a project first. Jira tickets start only in a project.';
  }

  if (!gone.length) return undefined;

  const named = `${gone.map(repositoryName).join(', ')} ${gone.length === 1 ? "isn't a project" : "aren't projects"} anymore`;

  return kept
    ? `${named}, so tickets skip ${gone.length === 1 ? 'it' : 'them'}.`
    : `${named}, so its tickets don't start until you link another.`;
};

export const JIRA_SETUP_COPY = {
  board: "Visor follows one board's columns. Switch any time from the Jira view.",
  noBoards:
    'Jira has no boards you can see. Make one in Jira, or skip and add it later in Settings.',
  mapping: 'Visor put each Jira status in the stage its name and category suggest.',
  projects:
    "Choose the projects each key's tickets work in. A ticket starts in the first project, and its agent can move it to another.",
  intake: 'Start assigned Jira tickets automatically',
} as const;

export const jiraReady = (board: JiraBoard) => {
  const building = boardStatuses(board, 'building');
  const [testing] = boardStatuses(board, 'testing');

  return {
    waiting: building.length
      ? `Your assigned tickets in ${orList(building)} wait in the sidebar, ready to start`
      : 'No column is Building yet, so Jira intake has nowhere to start tickets',
    move: testing && `Needs you asks you to move approved work to ${testing}`,
    intake: building.length
      ? `New tickets assigned to you in ${orList(building)} start on their own, except sub-tasks and epics. Agents start work on them without asking.`
      : undefined,
  };
};
