import { useQueryClient } from '@tanstack/react-query';
import { showsClaudeArtifact } from '@visor/shared/chats/artifacts';
import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';

import { openInDesktopBrowser } from '~/web/browser/open-url';
import type { BrowserTarget } from '~/web/browser/open-url';
import { desktopBrowserSupport } from '~/web/browser/views';

export const useOpenClaudeArtifact = (target?: BrowserTarget, onReveal?: () => void) => {
  const client = useQueryClient();

  if (!target || !desktopBrowserSupport()) return undefined;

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
