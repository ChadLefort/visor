import { useTerminalDimensions } from '@opentui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { View } from '@visor/cli-shared/app/view';
import type { CliConfig } from '@visor/cli-shared/cli/config';
import { ToastDisplay, useToast } from '@visor/cli-shared/components/Toast';
import { ExitProvider, holdableExit, useExit } from '@visor/cli-shared/hooks/useExit';
import type { ExitFn } from '@visor/cli-shared/hooks/useExit';
import { useSelectionClipboard } from '@visor/cli-shared/hooks/useSelectionClipboard';
import { PagePopups } from '@visor/cli-shared/popup/page-popups';
import { queryClient } from '@visor/cli-shared/query-client';
import { OpenKeysProvider } from '@visor/cli-shared/shortcuts/open-keys';
import type { AppearanceClient } from '@visor/cli-shared/theme/appearance';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useThemeSync } from '@visor/cli-shared/theme/useThemeSync';
import { useState } from 'react';

import type { Ring } from '../chat/alerts/ring';
import type { ChatBackend } from '../chat/backend/client';
import type { UsageClient } from '../features/ai-usage/client';
import type { GithubClient } from '../features/github/client';
import type { ToolsClient } from '../features/tools/client';
import type { ManagedClient } from '../managed/client';
import { AppProvider } from './context';
import type { AppDefinition } from './definition';
import { layoutFor, MARGIN, RAIL_ICON_WIDTH, RAIL_WIDTH } from './layout';
import { PaneProvider } from './pane';
import { Rail, SectionMenu } from './Rail';
import { renderView, ShownView } from './render-view';
import { TitleBar } from './TitleBar';
import { useShell } from './useShell';

export type AppShellProps = {
  definition: AppDefinition;
  config: CliConfig;
  initialView?: View;
  onExit: ExitFn;
  managed: ManagedClient;
  appearance: AppearanceClient;
  chats: ChatBackend;
  ring: Ring;
  github: GithubClient;
  tools: ToolsClient;
  usage: UsageClient;
};

const TitleRule = ({ width, joinAt }: { width: number; joinAt?: number }) => {
  const hex = useHex();

  return (
    <text flexShrink={0} fg={hex.border} wrapMode="none">
      {joinAt === undefined
        ? '─'.repeat(width)
        : `${'─'.repeat(joinAt)}┬${'─'.repeat(Math.max(0, width - joinAt - 1))}`}
    </text>
  );
};

type ShellProps = Pick<AppShellProps, 'definition' | 'initialView'>;

const Shell = ({ definition, initialView }: ShellProps) => {
  const exit = useExit();
  const shell = useShell({ definition, initialView, exit: () => void exit({ force: true }) });
  const { width, height } = useTerminalDimensions();
  const compact = layoutFor(width, height) === 'statusline';
  const showRail = !shell.railless && !compact;
  const menuOpen = !shell.railless && compact && !shell.paneFocused;
  const iconsOnly = shell.paneFocused;
  const railWidth = showRail ? (iconsOnly ? RAIL_ICON_WIDTH : RAIL_WIDTH) : 0;
  const paneGap = showRail ? MARGIN.paneGap : 0;
  const contentWidth = Math.max(1, width - MARGIN.x * 2);
  const paneHeight = height - 3;

  useSelectionClipboard();

  if (shell.fullScreen) {
    return (
      <box width="100%" height="100%">
        {renderView(definition.views, shell.entry.view, shell.context)}
        <ToastDisplay />
      </box>
    );
  }

  // The theme's panel fills the background, so views draw no fills of their own.
  return (
    <box flexDirection="column" width="100%" height="100%" paddingX={MARGIN.x}>
      <TitleBar narrow={compact} />
      <TitleRule width={contentWidth} joinAt={showRail ? railWidth - 1 : undefined} />
      <box flexDirection="row" flexGrow={1} flexShrink={1}>
        {showRail ? (
          <Rail
            groups={shell.groups}
            selected={shell.section.id}
            focused={!shell.paneFocused}
            iconsOnly={iconsOnly}
            onOpen={shell.openSection}
          />
        ) : (
          menuOpen && (
            <SectionMenu
              sections={shell.sections}
              selected={shell.section.id}
              width={contentWidth}
              onOpen={shell.openSection}
              openKeys={shell.openKeys}
              exit={shell.context.exit}
            />
          )
        )}
        <box
          visible={!menuOpen}
          flexGrow={1}
          flexShrink={1}
          paddingLeft={paneGap}
          paddingTop={1}
          flexDirection="column"
        >
          <PaneProvider
            value={{ width: Math.max(1, contentWidth - railWidth - paneGap), height: paneHeight }}
          >
            <OpenKeysProvider value={shell.openKeys}>
              <ShownView
                key={shell.entry.id}
                views={definition.views}
                entry={shell.entry}
                context={shell.context}
              />
            </OpenKeysProvider>
          </PaneProvider>
        </box>
      </box>
      <PagePopups />
      <ToastDisplay />
    </box>
  );
};

export const AppShell = ({
  definition,
  config,
  initialView,
  onExit,
  managed,
  appearance,
  chats,
  ring,
  github,
  tools,
  usage,
}: AppShellProps) => {
  const { toast } = useToast();
  const [exit] = useState(() => holdableExit(onExit, (text) => toast(text, 'info')));

  useThemeSync(appearance);

  return (
    <QueryClientProvider client={queryClient}>
      <ExitProvider value={exit}>
        <AppProvider
          value={{
            definition,
            initialView,
            config,
            managed,
            appearance,
            chats,
            ring,
            github,
            tools,
            usage,
          }}
        >
          <Shell definition={definition} initialView={initialView} />
        </AppProvider>
      </ExitProvider>
    </QueryClientProvider>
  );
};
