import { useTerminalDimensions } from '@opentui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { ToastDisplay } from '@visor/cli-shared/components/Toast';
import { WhichKey } from '@visor/cli-shared/components/WhichKey';
import { type ExitFn, ExitProvider } from '@visor/cli-shared/hooks/useExit';
import { useSelectionClipboard } from '@visor/cli-shared/hooks/useSelectionClipboard';
import { queryClient } from '@visor/cli-shared/query-client';
import type { AppearanceClient } from '@visor/cli-shared/theme/appearance';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useThemeSync } from '@visor/cli-shared/theme/useThemeSync';
import type { CliConfig } from '@visor/cli-shared/types/config';
import type { View, ViewName, ViewOf } from '@visor/cli-shared/types/view';
import { useState } from 'react';

import type { ManagedClient } from '../managed/client';
import { AppProvider } from './context';
import type { AppDefinition, AppViewContext, ViewTable } from './definition';
import { layoutFor, MARGIN, RAIL_ICON_WIDTH, RAIL_WIDTH } from './layout';
import { PaneProvider } from './pane';
import { Rail, SectionEntries, SectionMenu } from './Rail';
import { sectionEntries } from './sections';
import { Splash } from './Splash';
import { TitleBar } from './TitleBar';
import { useShell } from './useShell';

export type AppShellProps = {
  definition: AppDefinition;
  config: CliConfig;
  initialView?: View;
  onExit: ExitFn;
  /** Plays the startup splash before the menu. */
  splash?: boolean;
  /** This visor's own managed commands, or a test's fixtures. */
  managed: ManagedClient;
  /** The owner's theme in Visor; without one the CLI wears One Dark. */
  appearance?: AppearanceClient;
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
  if (view.name === 'section-menu')
    return (
      <SectionEntries
        entries={sectionEntries(views, view.section)}
        onNavigate={context.push}
        onBack={context.back}
        initialRestore={context.restoredSelection}
      />
    );

  return renderWith(views, view, context) ?? <UnknownView />;
};

// The faint line under the title, joining the rail's divider where it starts.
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

type ShellProps = Omit<AppShellProps, 'config' | 'splash' | 'managed' | 'appearance'>;

const Shell = ({ definition, initialView, onExit }: ShellProps) => {
  const shell = useShell({ definition, initialView, exit: () => void onExit({ force: true }) });
  const { width, height } = useTerminalDimensions();
  const compact = layoutFor(width, height) === 'statusline';
  const showRail = !shell.railless && !compact;
  const menuOpen = !shell.railless && compact && !shell.paneFocused;
  // Labels while choosing a section; once a section has the keys, only its icons.
  const iconsOnly = shell.paneFocused;
  const railWidth = showRail ? (iconsOnly ? RAIL_ICON_WIDTH : RAIL_WIDTH) : 0;
  const paneGap = showRail ? MARGIN.paneGap : 0;
  const contentWidth = Math.max(1, width - MARGIN.x * 2);
  // Below the title, its rule and the pane's own top padding.
  const paneHeight = height - 3;

  useSelectionClipboard();

  // The theme's panel fills the background, so views draw no fills of their own.
  return (
    <box flexDirection="column" width="100%" height="100%" paddingX={MARGIN.x}>
      <TitleBar narrow={compact} />
      <TitleRule width={contentWidth} joinAt={showRail ? railWidth - 1 : undefined} />
      <box flexDirection="row" flexGrow={1} flexShrink={1}>
        {showRail ? (
          <Rail
            sections={shell.sections}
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
  splash,
  managed,
  appearance,
}: AppShellProps) => {
  const [splashing, setSplashing] = useState(Boolean(splash));

  useThemeSync(appearance);

  return (
    <QueryClientProvider client={queryClient}>
      <ExitProvider value={onExit}>
        <AppProvider value={{ definition, config, managed, appearance }}>
          {splashing ? (
            <Splash onDone={() => setSplashing(false)} />
          ) : (
            <Shell definition={definition} initialView={initialView} onExit={onExit} />
          )}
        </AppProvider>
      </ExitProvider>
    </QueryClientProvider>
  );
};
