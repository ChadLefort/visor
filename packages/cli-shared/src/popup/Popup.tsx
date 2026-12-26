import { BorderChars, RGBA, TextAttributes } from '@opentui/core';
import { createPortal, useRenderer, useTerminalDimensions } from '@opentui/react';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { mix } from '@visor/cli-shared/theme/blend';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

import { usePopupHost } from './host';
import { useCoverPage } from './page-cover';

const DARKER = 0.4;
const DIMMED = 0.6;

const shade = (color: string) => {
  const { r, g, b } = mix(color, '#000000', DARKER);

  return RGBA.fromValues(r, g, b, DIMMED);
};

// oxlint-disable-next-line visor/comments -- a terminal cell has one background color
// Box lines run through the middle of a cell, so the panel's color would show outside them.
const LEFT_EDGE = { ...BorderChars.single, vertical: '▕' };
const RIGHT_EDGE = { ...BorderChars.single, vertical: '▏' };

type PanelProps = { width: number; children: ReactNode };

const Panel = ({ width, children }: PanelProps) => {
  const hex = useHex();
  const line = (edge: string) => <text fg={hex.border}>{` ${edge.repeat(width - 2)}`}</text>;

  return (
    <box
      flexDirection="column"
      flexShrink={1}
      width={width}
      onMouseUp={(event) => event.stopPropagation()}
    >
      {line('▁')}
      <box flexShrink={1} border={['left']} borderColor={hex.border} customBorderChars={LEFT_EDGE}>
        <box
          flexShrink={1}
          border={['right']}
          borderColor={hex.border}
          customBorderChars={RIGHT_EDGE}
        >
          <box flexDirection="column" flexShrink={1} padding={1} backgroundColor={hex.panel}>
            {children}
          </box>
        </box>
      </box>
      {line('▔')}
    </box>
  );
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
  const host = usePopupHost();
  const close = press(onLeave ?? host.close);

  useCoverPage();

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
          <Panel width={Math.min(width, window.width - 4)}>
            <box
              flexDirection="row"
              justifyContent="space-between"
              gap={2}
              flexShrink={0}
              marginBottom={1}
            >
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
          </Panel>
          <box flexGrow={2} />
        </box>,
        root,
        null,
      )}
    </>
  );
};
