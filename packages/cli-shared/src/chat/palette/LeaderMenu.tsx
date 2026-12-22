import { TextAttributes } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { LeaderItem } from '../keys/leader';
import { useChat } from '../screen/store';

export const LeaderMenu = ({ items }: { items: readonly LeaderItem[] }) => {
  const hex = useHex();
  const setLeader = useChat((state) => state.setLeader);

  return (
    <box
      position="absolute"
      right={2}
      bottom={1}
      width={30}
      flexDirection="column"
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
