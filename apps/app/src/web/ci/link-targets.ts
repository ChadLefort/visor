import { JIRA_BROWSE_PATH } from '@visor/shared/jira/jira-panel';

export const jiraKeyOf = (url: string) => JIRA_BROWSE_PATH.exec(url)?.[1];
