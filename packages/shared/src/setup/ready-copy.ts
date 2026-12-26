import type { JiraBoard } from '../jira/jira-panel';

export const READY_COPY = {
  noModel: 'Not signed in yet',
  noProjects: 'None yet; add one any time',
  start: 'Start using Visor',
  settings:
    'Settings also has workflow stages, models, calendars, linked instances, notifications and shortcuts.',
  modes:
    'New tasks start in Manual and pause after each stage. Each task has its own Auto switch, and Settings has the default and whether Visor starts when you log in.',
  first: "Once you're in, start a todo or a chat.",
  firstWithJira: "Once you're in, start a Jira ticket, a todo or a chat.",
} as const;

export const readyFirst = ({ jiraBoard }: { jiraBoard: JiraBoard }) =>
  jiraBoard.id === undefined ? READY_COPY.first : READY_COPY.firstWithJira;

export const jiraSummary = (jira: { jiraBoard: JiraBoard; jiraEnabled: boolean }) => {
  if (jira.jiraBoard.id === undefined) return 'Skipped';

  return `${jira.jiraBoard.name}${jira.jiraEnabled ? ', starts tickets automatically' : ''}`;
};
