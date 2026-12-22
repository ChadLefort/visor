import { useTerminalDimensions } from '@opentui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { View, ViewName, ViewOf } from '@visor/cli-shared/app/view';
import type { CliConfig } from '@visor/cli-shared/cli/config';
import { ToastDisplay } from '@visor/cli-shared/components/Toast';
import { WhichKey } from '@visor/cli-shared/components/WhichKey';
import { ExitProvider } from '@visor/cli-shared/hooks/useExit';
import type { ExitFn } from '@visor/cli-shared/hooks/useExit';
import { useSelectionClipboard } from '@visor/cli-shared/hooks/useSelectionClipboard';
import { queryClient } from '@visor/cli-shared/query-client';
import type { AppearanceClient } from '@visor/cli-shared/theme/appearance';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useThemeSync } from '@visor/cli-shared/theme/useThemeSync';

import type { Ring } from '../chat/alerts/ring';
import type { ChatBackend } from '../chat/backend/client';
import type { ManagedClient } from '../managed/client';
import { AppProvider } from './context';
import type { AppDefinition, AppViewContext, ViewTable } from './definition';
import { layoutFor, MARGIN, RAIL_ICON_WIDTH, RAIL_WIDTH } from './layout';
import { PaneProvider } from './pane';
import { Rail, SectionEntries, SectionMenu } from './Rail';
import { sectionEntries } from './sections';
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
};

const renderWith = <Name extends ViewName>(
  views: ViewTable,
  view: ViewOf<Name>,
  context: AppViewContext,
) => views[view.name]?.render(view, context);

const UnknownView = () => {
  const hex = useHex();

  return <text fg={hex.error}>Unknown view</text>;
};

const renderView = (views: ViewTable, view: View, context: AppViewContext) => {
  if (view.name === 'section-menu') {
    // oxlint-disable-next-line visor/comments -- React reuses a same-type component's state without a key
    // Every section renders this same component, so without a key React would carry one
    // section's focused entry into the next.
    return (
      <SectionEntries
        key={view.section}
        entries={sectionEntries(views, view.section)}
        onNavigate={context.push}
        onBack={context.back}
        initialRestore={context.restoredSelection}
      />
    );
  }

  return renderWith(views, view, context) ?? <UnknownView />;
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

type ShellProps = Omit<AppShellProps, 'config' | 'managed' | 'appearance' | 'chats' | 'ring'>;

const Shell = ({ definition, initialView, onExit }: ShellProps) => {
  const shell = useShell({ definition, initialView, exit: () => void onExit({ force: true }) });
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
        {renderView(definition.views, shell.currentView, shell.context)}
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
          />
        ) : (
          menuOpen && <SectionMenu sections={shell.sections} selected={shell.section.id} />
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
            {renderView(definition.views, shell.currentView, shell.context)}
          </PaneProvider>
          <WhichKey tree={shell.leaderTree} prefix={shell.whichKeyPrefix ?? null} />
        </box>
      </box>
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
}: AppShellProps) => {
  useThemeSync(appearance);

  return (
    <QueryClientProvider client={queryClient}>
      <ExitProvider value={onExit}>
        <AppProvider value={{ definition, config, managed, appearance, chats, ring }}>
          <Shell definition={definition} initialView={initialView} onExit={onExit} />
        </AppProvider>
      </ExitProvider>
    </QueryClientProvider>
  );
};
