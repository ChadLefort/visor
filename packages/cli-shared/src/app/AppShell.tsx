import { QueryClientProvider } from '@tanstack/react-query';
import type { View } from '@visor/cli-shared/app/view';
import { toast, ToastDisplay } from '@visor/cli-shared/components/Toast';
import { ExitProvider, holdableExit, useExit } from '@visor/cli-shared/hooks/useExit';
import type { ExitFn } from '@visor/cli-shared/hooks/useExit';
import { useSelectionClipboard } from '@visor/cli-shared/hooks/useSelectionClipboard';
import { queryClient } from '@visor/cli-shared/query-client';
import { OpenKeysProvider } from '@visor/cli-shared/shortcuts/open-keys';
import { useThemeSync } from '@visor/cli-shared/theme/useThemeSync';
import { useState } from 'react';

import { SetupGate } from '../setup/gate/SetupGate';
import { AppProvider } from './context';
import type { App } from './context';
import { Frame, useFrameSize } from './Frame';
import { Rail, SectionMenu } from './Rail';
import { renderView, ShownView } from './render-view';
import { useShell } from './useShell';

export type AppShellProps = App & { onExit: ExitFn };

type ShellProps = Pick<App, 'definition' | 'initialView'> & { arrival?: View };

const Shell = ({ definition, initialView, arrival }: ShellProps) => {
  const exit = useExit();

  const shell = useShell({
    definition,
    initialView,
    arrival,
    exit: () => void exit({ force: true }),
  });

  const { compact, contentWidth } = useFrameSize();
  const { groups, sections, section, paneFocused, openSection } = shell;

  useSelectionClipboard();

  if (shell.fullScreen) {
    return (
      <box width="100%" height="100%">
        {renderView(definition.views, shell.entry.view, shell.context)}
        <ToastDisplay />
      </box>
    );
  }

  return (
    <Frame
      iconsOnly={paneFocused}
      rail={
        !shell.railless &&
        !compact && (
          <Rail
            groups={groups}
            selected={section.id}
            focused={!paneFocused}
            iconsOnly={paneFocused}
            onOpen={openSection}
          />
        )
      }
      menu={
        !shell.railless &&
        compact &&
        !paneFocused && (
          <SectionMenu
            sections={sections}
            selected={section.id}
            width={contentWidth}
            onOpen={openSection}
            openKeys={shell.openKeys}
            exit={shell.context.exit}
          />
        )
      }
    >
      <OpenKeysProvider value={shell.openKeys}>
        <ShownView
          key={shell.entry.id}
          views={definition.views}
          entry={shell.entry}
          context={shell.context}
        />
      </OpenKeysProvider>
    </Frame>
  );
};

export const AppShell = ({ onExit, ...app }: AppShellProps) => {
  const { definition, initialView } = app;
  const [exit] = useState(() => holdableExit(onExit, (text) => toast(text, 'info')));

  useThemeSync(app.appearance);

  return (
    <QueryClientProvider client={queryClient}>
      <ExitProvider value={exit}>
        <AppProvider value={app}>
          {initialView ? (
            <Shell definition={definition} initialView={initialView} />
          ) : (
            <SetupGate>
              {(arrival) => <Shell definition={definition} arrival={arrival} />}
            </SetupGate>
          )}
        </AppProvider>
      </ExitProvider>
    </QueryClientProvider>
  );
};
