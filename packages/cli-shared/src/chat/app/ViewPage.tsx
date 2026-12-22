import { useTerminalDimensions } from '@opentui/react';
import { useApp } from '@visor/cli-shared/app/context';
import { MARGIN } from '@visor/cli-shared/app/layout';
import { PaneProvider } from '@visor/cli-shared/app/pane';
import { ShownView } from '@visor/cli-shared/app/render-view';
import type { View } from '@visor/cli-shared/app/view';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { useNavigation } from '@visor/cli-shared/hooks/useNavigation';
import { isPopupOpen, PagePopups } from '@visor/cli-shared/popup/page-popups';
import { OpenKeysProvider } from '@visor/cli-shared/shortcuts/open-keys';
import { useShortcuts } from '@visor/cli-shared/shortcuts/useShortcuts';
import { useHex } from '@visor/cli-shared/theme/colors';

import { usePaneKeys } from '../keys/keys';
import { useChat, useChatStore } from '../screen/store';
import { startAbout } from '../start/start-about';

const TITLE = 2;

export const ViewPage = ({ view }: { view: View }) => {
  const hex = useHex();
  const store = useChatStore();
  const exit = useExit();
  const { views } = useApp().definition;
  const { width, height } = useTerminalDimensions();
  const close = useChat((state) => state.closePage);
  const { entry, depth, push, pop } = useNavigation(view);

  const open = (next: View) => {
    if (next.name === 'chat') startAbout(store, next.about ?? {});
    else push(next);
  };

  const { openKeys, takeKey } = useShortcuts({
    page: entry.page,
    sections: [],
    navigate: open,
    openGoTo: () => store.getState().open('palette'),
  });

  usePaneKeys('overlay', (event) => !isPopupOpen() && takeKey(event));

  return (
    <box
      position="absolute"
      top={TITLE}
      left={0}
      width="100%"
      height={height - TITLE}
      flexDirection="column"
      paddingX={MARGIN.x}
      paddingTop={1}
      backgroundColor={hex.panel}
      zIndex={30}
    >
      <PaneProvider value={{ width: width - MARGIN.x * 2, height: height - TITLE - 1 }}>
        <OpenKeysProvider value={openKeys}>
          <ShownView
            key={entry.id}
            views={views}
            entry={entry}
            context={{
              push: open,
              pop,
              back: depth > 1 ? pop : close,
              exit: () => void exit({ force: true }),
            }}
          />
        </OpenKeysProvider>
      </PaneProvider>
      <PagePopups />
    </box>
  );
};
