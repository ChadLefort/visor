import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { Suggestion } from './suggestions';

const SHOWN = 8;

type SuggestMenuProps = {
  items: readonly Suggestion[];
  selected: number;
  onPick: (item: Suggestion) => void;
};

export const SuggestMenu = ({ items, selected, onPick }: SuggestMenuProps) => {
  const hex = useHex();
  const from = Math.max(0, Math.min(selected - SHOWN + 1, items.length - SHOWN));
  const shown = items.slice(from, from + SHOWN);
  const nameWidth = Math.max(...items.map(({ label, hint = '' }) => `${label} ${hint}`.length)) + 2;

  return (
    <box
      position="absolute"
      bottom="100%"
      left={0}
      width="100%"
      flexDirection="column"
      borderStyle="rounded"
      borderColor={hex.border}
      backgroundColor={hex.panel}
      zIndex={10}
    >
      {shown.map((item, index) => {
        const lit = from + index === selected;

        return (
          <Line
            key={item.key}
            bg={lit ? hex.focusBg : hex.panel}
            width="100%"
            paddingX={1}
            onMouseUp={press(() => onPick(item))}
          >
            {item.icon && <span fg={item.color}>{`${item.icon}  `}</span>}
            <span fg={lit ? hex.primary : (item.color ?? hex.text)}>{item.label}</span>
            <span fg={hex.muted}>
              {` ${item.hint ?? ''}`.padEnd(Math.max(1, nameWidth - item.label.length))}
            </span>
            <span fg={hex.secondary}>{item.detail}</span>
          </Line>
        );
      })}
    </box>
  );
};
