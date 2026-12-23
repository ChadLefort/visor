import type { MouseEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useApp } from '@visor/cli-shared/app/context';
import type { View } from '@visor/cli-shared/app/view';
import { press } from '@visor/cli-shared/components/press';
import { parsePullPrefix } from '@visor/shared/github/github';
import { jiraKeyOf } from '@visor/shared/jira/jira-panel';
import { needHref } from '@visor/shared/needs-you/needs-you';
import type { NeedsYouTarget } from '@visor/shared/needs-you/needs-you';
import { createContext, use } from 'react';

import { useBrowse } from './useBrowse';

const OpenViewContext = createContext<((view: View) => void) | null>(null);

export const OpenViewProvider = OpenViewContext.Provider;

export const useOpenView = () => {
  const openView = use(OpenViewContext);

  if (!openView) throw new Error('useOpenView() needs an OpenViewProvider.');

  return openView;
};

export const pullOf = (url: string) => {
  const pull = parsePullPrefix(url);

  return pull && { repository: `${pull.owner}/${pull.repo}`, number: Number(pull.number) };
};

export const jiraTarget = (url: string) => {
  const key = jiraKeyOf(url);

  return key ? { kind: 'jira' as const, key } : undefined;
};

const targetOf = (url: string): NeedsYouTarget | undefined => {
  const pull = pullOf(url);

  return pull ? { kind: 'pull', ...pull } : jiraTarget(url);
};

export const useOpenLink = () => {
  const { jira } = useApp().definition;
  const openView = useOpenView();
  const browse = useBrowse();

  return (link: string | NeedsYouTarget) => {
    const target = typeof link === 'string' ? targetOf(link) : link;

    if (target?.kind === 'pull') {
      openView({ name: 'github-pr-detail', repo: target.repository, prNumber: target.number });
    } else if (target?.kind === 'jira' && jira) openView(jira.view(target.key));
    else browse(typeof link === 'string' ? link : needHref(link));
  };
};

export const useLinkPress = () => {
  const renderer = useRenderer();
  const openLink = useOpenLink();

  return (event: MouseEvent) => {
    const url = renderer.getLinkAt(event.x, event.y);

    if (url) press(() => openLink(url))(event);
  };
};
