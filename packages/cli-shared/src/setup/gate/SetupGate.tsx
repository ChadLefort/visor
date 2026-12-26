import { useKeyboard } from '@opentui/react';
import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { focusPane } from '@visor/cli-shared/app/focus';
import { Frame } from '@visor/cli-shared/app/Frame';
import type { View } from '@visor/cli-shared/app/view';
import { durableError } from '@visor/cli-shared/chat/backend/session';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { errorMessage } from '@visor/cli-shared/error-message';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { RowName } from '@visor/cli-shared/page/RowName';
import { RowsPage } from '@visor/cli-shared/page/RowsPage';
import { createPageStore, PageStoreProvider } from '@visor/cli-shared/page/store';
import { isPopupOpen } from '@visor/cli-shared/popup/page-popups';
import { OpenKeysProvider } from '@visor/cli-shared/shortcuts/open-keys';
import { useShortcuts } from '@visor/cli-shared/shortcuts/useShortcuts';
import { refreshAppearance } from '@visor/cli-shared/theme/appearance';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { FIRST_START_KEY } from '../client/query-keys';
import { useSetupSettings } from '../flow/settings';
import { SetupShell } from '../frame/SetupShell';

type FirstStartProps = { error: Error | null; onRetry: () => void; onSkip: () => void };

const FirstStart = ({ error, onRetry, onSkip }: FirstStartProps) => {
  const hex = useHex();
  const leave = useExit();
  const [page] = useState(createPageStore);
  const exit = () => void leave({ force: true });
  const { openKeys, takeKey } = useShortcuts({ page, sections: [], navigate: () => {} });

  useEffect(() => focusPane(true), []);

  useKeyboard((event) => {
    if (event.eventType !== 'press' || isPopupOpen()) return;

    if (event.ctrl && event.name === 'c') exit();
    else takeKey(event);
  });

  if (!error) {
    return (
      <Frame>
        <PaneLoader label="Starting Visor for the first time" />
      </Frame>
    );
  }

  return (
    <Frame>
      <OpenKeysProvider value={openKeys}>
        <PageStoreProvider value={page}>
          <RowsPage
            name="first-start"
            groups={[
              {
                id: 'start',
                label: 'Visor did not start',
                icon: icons.warning,
                iconColor: 'warn',
                says: { text: errorMessage(error), failed: true },
                rows: [
                  {
                    id: 'again',
                    does: 'Try again',
                    start: <RowName icon={icons.refresh} color={hex.primary} label="Try again" />,
                    run: onRetry,
                  },
                  {
                    id: 'home',
                    start: (
                      <RowName
                        icon={icons.home}
                        color={hex.muted}
                        label="Open Home without it"
                        rest="Setup opens the next time Visor runs"
                      />
                    ),
                    run: onSkip,
                  },
                ],
              },
            ]}
            onBack={exit}
          />
        </PageStoreProvider>
      </OpenKeysProvider>
    </Frame>
  );
};

type SetupGateProps = { children: (arrival?: View) => ReactNode };

export const SetupGate = ({ children }: SetupGateProps) => {
  const { setup, appearance } = useApp();
  const [isFirst, setIsFirst] = useState(setup.neverStarted);
  const [arrival, setArrival] = useState<View>();

  const start = useQuery({
    queryKey: FIRST_START_KEY,
    queryFn: async () => {
      const started = await setup.start().catch((error: unknown) => {
        throw durableError(error);
      });

      if (started) await refreshAppearance(appearance);

      return started;
    },
    enabled: isFirst,
    retry: false,
    staleTime: Infinity,
  });

  const waits = isFirst && !start.isSuccess;
  const { data, isPending } = useSetupSettings(!waits);
  const settings = data?.settings;

  if (waits || (isFirst && isPending)) {
    return (
      <FirstStart
        error={start.isFetching ? null : start.error}
        onRetry={() => void start.refetch()}
        onSkip={() => setIsFirst(false)}
      />
    );
  }

  if (settings?.setupComplete === false) {
    return <SetupShell settings={settings} onDone={setArrival} />;
  }

  return children(arrival);
};
