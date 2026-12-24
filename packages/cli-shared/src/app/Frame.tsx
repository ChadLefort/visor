import { useTerminalDimensions } from '@opentui/react';
import { ToastDisplay } from '@visor/cli-shared/components/Toast';
import { PagePopups } from '@visor/cli-shared/popup/page-popups';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

import { layoutFor, MARGIN, RAIL_ICON_WIDTH, RAIL_WIDTH } from './layout';
import { PaneProvider } from './pane';
import { TitleBar } from './TitleBar';

const CHROME_ROWS = 3;

export const useFrameSize = () => {
  const { width, height } = useTerminalDimensions();

  return {
    width,
    compact: layoutFor(width, height) === 'statusline',
    contentWidth: Math.max(1, width - MARGIN.x * 2),
    paneHeight: height - CHROME_ROWS,
  };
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

type FrameProps = {
  rail?: ReactNode;
  iconsOnly?: boolean;
  menu?: ReactNode;
  children: ReactNode;
};

export const Frame = ({ rail, iconsOnly = false, menu, children }: FrameProps) => {
  const { compact, contentWidth, paneHeight } = useFrameSize();
  const railWidth = rail ? (iconsOnly ? RAIL_ICON_WIDTH : RAIL_WIDTH) : 0;
  const paneGap = rail ? MARGIN.paneGap : 0;

  // oxlint-disable-next-line visor/comments -- the renderer fills the background, not a view
  // The theme's panel fills the background, so views draw no fills of their own.
  return (
    <box flexDirection="column" width="100%" height="100%" paddingX={MARGIN.x}>
      <TitleBar narrow={compact} />
      <TitleRule width={contentWidth} joinAt={rail ? railWidth - 1 : undefined} />
      <box flexDirection="row" flexGrow={1} flexShrink={1}>
        {rail}
        {menu}
        <box
          visible={!menu}
          flexGrow={1}
          flexShrink={1}
          paddingLeft={paneGap}
          paddingTop={1}
          flexDirection="column"
        >
          <PaneProvider
            value={{ width: Math.max(1, contentWidth - railWidth - paneGap), height: paneHeight }}
          >
            {children}
          </PaneProvider>
        </box>
      </box>
      <PagePopups />
      <ToastDisplay />
    </box>
  );
};
