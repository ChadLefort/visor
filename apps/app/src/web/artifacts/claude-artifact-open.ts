import { useQueryClient } from '@tanstack/react-query';
import { showsClaudeArtifact } from '@visor/shared/chats/artifacts';
import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';

import { useDesktopBrowser } from '~/web/browser/hooks';
import { openInDesktopBrowser } from '~/web/browser/open-url';
import type { BrowserTarget } from '~/web/browser/open-url';
import { drawsHere } from '~/web/browser/views';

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
      sameTab: (tabUrl) => showsClaudeArtifact(tabUrl, artifact.id),
      onReveal,
    });
  };
};
