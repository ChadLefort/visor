import { useQueryClient } from '@tanstack/react-query';
import { CLAUDE_ARTIFACT_ORIGIN, CLAUDE_ARTIFACT_PATH_SOURCE } from '@visor/shared/chats/artifacts';
import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';

import { useDesktopBrowser } from '~/web/browser/hooks';
import { openInDesktopBrowser } from '~/web/browser/open-url';
import type { BrowserTarget } from '~/web/browser/open-url';
import { drawsHere } from '~/web/browser/views';

const CLAUDE_ARTIFACT_PATH = new RegExp(`^${CLAUDE_ARTIFACT_PATH_SOURCE}/?$`);

export const sameClaudeArtifactTab = (tabUrl: string, id: string) => {
  const parsed = URL.parse(tabUrl);

  return (
    parsed?.origin === CLAUDE_ARTIFACT_ORIGIN &&
    CLAUDE_ARTIFACT_PATH.exec(parsed.pathname)?.[1] === id
  );
};

export const useOpenClaudeArtifact = (target?: BrowserTarget, onReveal?: () => void) => {
  const client = useQueryClient();
  const { desktop, elsewhere } = useDesktopBrowser();

  const canOpenInPane = Boolean(
    target && desktop && (!target.browser || drawsHere(target.browser, elsewhere)),
  );

  if (!canOpenInPane || !target) return undefined;

  return (artifact: ClaudeArtifact) => {
    void openInDesktopBrowser({
      target,
      url: artifact.url,
      client,
      sameTab: (tabUrl) => sameClaudeArtifactTab(tabUrl, artifact.id),
      onReveal,
    });
  };
};
