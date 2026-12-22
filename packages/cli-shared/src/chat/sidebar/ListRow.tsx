import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press, rightPress } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ReactNode } from 'react';

export const RowMenu = ({ onPress }: { onPress: () => void }) => {
  const hex = useHex();

  return (
    <text fg={hex.muted} flexShrink={0} onMouseUp={press(onPress)}>
      {` ${icons.more} `}
    </text>
  );
};

type ListRowProps = {
  id: string;
  mark: ReactNode;
  title: ReactNode;
  current?: boolean;
  selected: boolean;
  why?: string;
  folded?: number;
  onOpen: () => void;
  onMenu?: () => void;
};

export const ListRow = (props: ListRowProps) => {
  const { id, mark, title, current = false, selected, why, folded = 0, onOpen, onMenu } = props;
  const hex = useHex();

  return (
    <box
      id={id}
      flexDirection="column"
      flexShrink={0}
      paddingX={1}
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseDown={onMenu && rightPress(onMenu)}
      onMouseUp={press(onOpen)}
    >
      <box flexDirection="row" justifyContent="space-between" gap={1}>
        <Line
          fg={selected || current ? hex.primary : hex.text}
          attributes={current ? TextAttributes.BOLD : TextAttributes.NONE}
        >
          {mark}
          {'  '}
          {title}
        </Line>
        {folded > 0 && <text fg={hex.muted} flexShrink={0}>{`${icons.sitemap} ${folded}`}</text>}
        {onMenu && (selected || current) && <RowMenu onPress={onMenu} />}
      </box>
      {why && (
        <Line fg={hex.muted} paddingLeft={3}>
          {why}
        </Line>
      )}
    </box>
  );
};
