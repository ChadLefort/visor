import { TextAttributes } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { mix } from '@visor/cli-shared/theme/blend';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { fittingParts, STATUS_GAP } from './status-parts';
import type { StatusPart } from './status-parts';

type StatusLineProps = {
  parts: readonly StatusPart[];
  width: number;
  badge?: { label: string; color: string };
  sendable: boolean;
  onSend: () => void;
  onStop?: () => void;
};

const SEND_WIDTH = 3;

type SendButtonProps = Pick<StatusLineProps, 'sendable' | 'onSend' | 'onStop'>;

const SendButton = ({ sendable, onSend, onStop }: SendButtonProps) => {
  const hex = useHex();

  if (onStop) {
    return (
      <text fg={hex.panel} bg={hex.error} onMouseUp={press(onStop)}>
        {` ${icons.stop} `}
      </text>
    );
  }

  return (
    <text
      fg={sendable ? hex.panel : hex.muted}
      bg={sendable ? hex.primary : hex.focusBg}
      onMouseUp={press(onSend)}
    >
      {` ${icons.send} `}
    </text>
  );
};

export const StatusLine = ({ parts, width, badge, ...button }: StatusLineProps) => {
  const hex = useHex();
  const label = badge ? ` ${badge.label} ` : '';
  const room = width - label.length - SEND_WIDTH - 2;

  return (
    <box flexDirection="row" justifyContent="space-between" height={1} flexShrink={0}>
      <box flexDirection="row" gap={STATUS_GAP} flexShrink={1}>
        {fittingParts(parts, room).map(({ id, spans, onPress }) => (
          <text key={id} flexShrink={0} wrapMode="none" onMouseUp={onPress && press(onPress)}>
            {spans.map((span, index) => (
              <span key={index} fg={span.color}>
                {span.text}
              </span>
            ))}
          </text>
        ))}
      </box>
      <box flexDirection="row" gap={1} flexShrink={0}>
        {badge && (
          <text
            fg={badge.color}
            bg={mix(hex.panel, badge.color, 0.16)}
            attributes={TextAttributes.BOLD}
          >
            {label}
          </text>
        )}
        <SendButton {...button} />
      </box>
    </box>
  );
};
