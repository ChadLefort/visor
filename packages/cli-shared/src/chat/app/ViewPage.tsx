import { useTerminalDimensions } from '@opentui/react';
import { useApp } from '@visor/cli-shared/app/context';
import { MARGIN } from '@visor/cli-shared/app/layout';
import { PaneProvider } from '@visor/cli-shared/app/pane';
import { renderView } from '@visor/cli-shared/app/render-view';
import type { View } from '@visor/cli-shared/app/view';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { useNavigation } from '@visor/cli-shared/hooks/useNavigation';
import { useHex } from '@visor/cli-shared/theme/colors';

import { usePaneKeys } from '../keys/keys';
import { useChat } from '../screen/store';

const TITLE = 2;

const leaveToView = () => false;

export const ViewPage = ({ view }: { view: View }) => {
  const hex = useHex();
  const exit = useExit();
  const { views } = useApp().definition;
  const { width, height } = useTerminalDimensions();
  const close = useChat((state) => state.closePage);
  const { currentView, viewStack, restoredSelection, push, pop } = useNavigation(view);

  usePaneKeys('overlay', leaveToView);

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
        {renderView(views, currentView, {
          push,
          pop,
          restoredSelection,
          back: viewStack.length > 1 ? pop : close,
          exit: () => void exit({ force: true }),
        })}
      </PaneProvider>
    </box>
  );
};
