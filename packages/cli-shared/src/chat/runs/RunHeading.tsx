import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Message } from '@visor/shared/chats/transcript';
import { runTitle } from '@visor/shared/workflow/runs';

import { Badge } from '../transcript/Badge';
import { markWithin } from '../transcript/mark-within';
import { RUN_LOOKS } from './RunMark';
import { useOpenRun } from './useOpenRun';

type RunHeadingProps = {
  run: NonNullable<Message['run']>;
  indent: number;
  selected: boolean;
};

export const RunHeading = ({ run, indent, selected }: RunHeadingProps) => {
  const hex = useHex();
  const openRun = useOpenRun();

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      gap={2}
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={press(() => openRun(run))}
    >
      <Line>
        <span fg={hex[RUN_LOOKS[run.state].color]}>{markWithin(icons.sitemap, indent)}</span>
        <span fg={selected ? hex.primary : hex.text} attributes={TextAttributes.BOLD}>
          {`${runTitle(run)}  `}
        </span>
        <Badge>Run</Badge>
      </Line>
      <text fg={hex.muted} flexShrink={0}>
        Open this run →
      </text>
    </box>
  );
};

type CarryOnRowProps = { selected: boolean; onPress: () => void };

export const CarryOnRow = ({ selected, onPress }: CarryOnRowProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={press(onPress)}
    >
      <text fg={hex.muted}>
        <span fg={hex.primary} attributes={TextAttributes.BOLD}>
          Carry on
        </span>
        {' to a later stage'}
      </text>
      <text fg={hex.muted}>▸</text>
    </box>
  );
};
