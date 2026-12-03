import { JIRA_KEY } from '@visor/shared/jira/jira-panel';

const JIRA_ISSUE_PATH = new RegExp(
  String.raw`^/rest/api/(?:2|3|latest)/issue/(?:[1-9]\d*|` + JIRA_KEY.source.slice(1, -1) + ')$',
);

import { httpsUrl, unavailableLink } from '@visor/shared/ci/external-links';
import type { ExternalLink } from '@visor/shared/ci/external-links';

export const jiraSiteOrigin = (value: unknown): string | undefined => {
  const url = httpsUrl(value);

  return url?.pathname === '/' ? url.origin : undefined;
};

export const jiraBrowseLink = (
  key: string,
  issue: { key?: unknown; url?: unknown; self?: unknown },
  server?: unknown,
): ExternalLink => {
  if (!JIRA_KEY.test(key) || issue.key !== key) {
    return unavailableLink('A matching Jira issue was not observed.');
  }

  if (issue.url !== undefined) {
    const url = httpsUrl(issue.url);

    if (!url || url.pathname !== `/browse/${key}`) {
      return unavailableLink('The Jira issue URL is unsafe or mismatched.');
    }

    return { state: 'available', url: url.href };
  }

  if (issue.self !== undefined) {
    const self = httpsUrl(issue.self);

    // Jira normally uses an internal numeric ID in self; the response key binds that ID.
    if (!self || !JIRA_ISSUE_PATH.test(self.pathname)) {
      return unavailableLink('The Jira issue origin is unsafe or unavailable.');
    }

    const identity = self.pathname.split('/').at(-1);

    if (identity?.includes('-') && identity !== key) {
      return unavailableLink('The Jira issue URL identifies a different issue.');
    }

    return { state: 'available', url: `${self.origin}/browse/${key}` };
  }

  const origin = jiraSiteOrigin(server);

  if (!origin) return unavailableLink('No trusted Jira site metadata is available.');

  return { state: 'available', url: `${origin}/browse/${key}` };
};
