import { useTerminalDimensions } from '@opentui/react';
import { useApp } from '@visor/cli-shared/app/context';
import { MARGIN } from '@visor/cli-shared/app/layout';
import { PaneProvider } from '@visor/cli-shared/app/pane';
import { ShownView } from '@visor/cli-shared/app/render-view';
import type { View } from '@visor/cli-shared/app/view';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { useNavigation } from '@visor/cli-shared/hooks/useNavigation';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';
import { PagePopups } from '@visor/cli-shared/popup/page-popups';
import { useHex } from '@visor/cli-shared/theme/colors';

import { usePaneKeys } from '../keys/keys';
import { useChat, useChatStore } from '../screen/store';
import { startAbout } from '../start/start-about';

const TITLE = 2;

const leaveToView = () => false;

export const ViewPage = ({ view }: { view: View }) => {
  const hex = useHex();
  const store = useChatStore();
  const exit = useExit();
  const { views } = useApp().definition;
  const { width, height } = useTerminalDimensions();
  const close = useChat((state) => state.closePage);
  const { currentView, viewStack, restoredSelection, page, push, pop } = useNavigation(view);

  usePaneKeys('overlay', leaveToView);

  const open = (next: View, restore?: NavigationRestore) => {
    if (next.name === 'chat') startAbout(store, next.about ?? {});
    else push(next, restore);
  };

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
        <ShownView
          key={viewStack.length}
          views={views}
          view={currentView}
          page={page}
          context={{
            push: open,
            pop,
            restoredSelection,
            back: viewStack.length > 1 ? pop : close,
            exit: () => void exit({ force: true }),
          }}
        />
      </PaneProvider>
      <PagePopups />
    </box>
  );
};
