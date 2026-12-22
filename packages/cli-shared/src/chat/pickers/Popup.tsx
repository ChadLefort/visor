import { RGBA, TextAttributes } from '@opentui/core';
import { createPortal, useRenderer, useTerminalDimensions } from '@opentui/react';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

import { useChat } from '../screen/store';

const DIMMED = 0.55;

const shade = (color: string) => {
  const { r, g, b } = RGBA.fromHex(color);

  return RGBA.fromValues(r, g, b, DIMMED);
};

type PopupProps = {
  title: string;
  about?: string;
  width: number;
  onLeave?: () => void;
  children: ReactNode;
};

export const Popup = ({ title, about, width, onLeave, children }: PopupProps) => {
  const hex = useHex();
  const { root } = useRenderer();
  const window = useTerminalDimensions();
  const open = useChat((state) => state.open);
  const close = press(onLeave ?? (() => open(undefined)));

  return (
    <>
      {createPortal(
        <box
          position="absolute"
          left={0}
          top={0}
          width={window.width}
          height={window.height}
          flexDirection="column"
          alignItems="center"
          backgroundColor={shade(hex.panel)}
          zIndex={30}
          onMouseUp={close}
        >
          <box flexGrow={1} />
          <box
            flexDirection="column"
            flexShrink={1}
            width={Math.min(width, window.width - 4)}
            borderStyle="rounded"
            borderColor={hex.border}
            backgroundColor={hex.panel}
            paddingX={1}
            onMouseUp={(event) => event.stopPropagation()}
          >
            <box flexDirection="row" justifyContent="space-between" gap={2} flexShrink={0}>
              <Line fg={hex.muted}>
                <span fg={hex.text} attributes={TextAttributes.BOLD}>
                  {title}
                </span>
                {about ? `  ${about}` : ''}
              </Line>
              <text fg={hex.blue} attributes={TextAttributes.BOLD} flexShrink={0} onMouseUp={close}>
                esc
              </text>
            </box>
            {children}
          </box>
          <box flexGrow={2} />
        </box>,
        root,
        null,
      )}
    </>
  );
};
