import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Message } from '@visor/shared/chats/transcript';
import { runTitle } from '@visor/shared/workflow/runs';

import { Badge } from '../window/Badge';
import { markWithin } from '../window/mark-within';
import { PressRow } from '../window/PressRow';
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
    <PressRow selected={selected} gap={2} onPress={() => openRun(run)}>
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
    </PressRow>
  );
};

type CarryOnRowProps = { selected: boolean; onPress: () => void };

export const CarryOnRow = ({ selected, onPress }: CarryOnRowProps) => {
  const hex = useHex();

  return (
    <PressRow selected={selected} onPress={onPress}>
      <text fg={hex.muted}>
        <span fg={hex.primary} attributes={TextAttributes.BOLD}>
          Carry on
        </span>
        {' to a later stage'}
      </text>
      <text fg={hex.muted}>▸</text>
    </PressRow>
  );
};
