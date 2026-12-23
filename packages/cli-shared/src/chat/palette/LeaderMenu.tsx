import { TextAttributes } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { press } from '@visor/cli-shared/components/press';
import type { Command } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';

import { useChat } from '../screen/store';

const WIDTH = 30;
const EDGES = 4;

export const LeaderMenu = ({ items }: { items: readonly Command[] }) => {
  const hex = useHex();
  const { height } = useTerminalDimensions();
  const rows = Math.max(1, Math.min(items.length, height - EDGES));
  const columns = Math.ceil(items.length / rows);
  const setLeader = useChat((state) => state.setLeader);

  return (
    <box
      position="absolute"
      right={2}
      bottom={1}
      width={WIDTH * columns}
      height={rows + 2}
      flexDirection="column"
      flexWrap="wrap"
      borderStyle="rounded"
      borderColor={hex.primary}
      backgroundColor={hex.focusBg}
      title=" Space "
      paddingX={1}
      zIndex={30}
    >
      {items.map(({ key, label, icon, color, run }) => (
        <text
          key={key}
          width={WIDTH - EDGES}
          onMouseUp={press(() => {
            setLeader(false);
            run();
          })}
        >
          <span fg={hex.warn} attributes={TextAttributes.BOLD}>
            {key}
          </span>
          <span fg={hex.muted}> → </span>
          <span fg={hex[color]}>{`${icon}  `}</span>
          <span fg={hex.text}>{label}</span>
        </text>
      ))}
    </box>
  );
};
