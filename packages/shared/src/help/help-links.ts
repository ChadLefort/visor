import { docsUrl, GITHUB, SITE_ORIGIN } from '../site';

export const HELP_LINKS = [
  { id: 'docs', label: 'Documentation', url: docsUrl('') },
  { id: 'releases', label: 'Release notes', url: `${GITHUB}/releases` },
  { id: 'problem', label: 'Report a problem', url: `${GITHUB}/issues/new/choose` },
  { id: 'privacy', label: 'Privacy policy', url: `${SITE_ORIGIN}/privacy/` },
] as const;

export type HelpLinkId = (typeof HELP_LINKS)[number]['id'];
