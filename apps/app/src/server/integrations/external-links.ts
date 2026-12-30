import { httpsUrl, unavailableLink } from '@visor/shared/ci/external-links';
import type { ExternalLink } from '@visor/shared/ci/external-links';
import { JIRA_KEY } from '@visor/shared/jira/jira-panel';

export const jiraSiteOrigin = (value: unknown): string | undefined => {
  const url = httpsUrl(value);

  return url?.pathname === '/' ? url.origin : undefined;
};

export const jiraBrowseLink = (key: string, site: unknown): ExternalLink => {
  if (!JIRA_KEY.test(key)) return unavailableLink('This is not a Jira issue key.');

  const origin = jiraSiteOrigin(site);

  return origin
    ? { state: 'available', url: `${origin}/browse/${key}` }
    : unavailableLink('No trusted Jira site metadata is available.');
};
