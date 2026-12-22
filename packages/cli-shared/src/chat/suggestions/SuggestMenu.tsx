import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { Suggestion } from './suggestions';

const ROWS = 10;
const MAX_NAME = 44;

type MenuRow = { heading: string } | { item: Suggestion; index: number };

const menuRows = (items: readonly Suggestion[]) =>
  items.flatMap((item, index): MenuRow[] => {
    const heading = item.group !== items[index - 1]?.group ? item.group : undefined;

    return [...(heading ? [{ heading }] : []), { item, index }];
  });

const shownRows = (items: readonly Suggestion[], selected: number) => {
  const rows = menuRows(items);
  const at = rows.findIndex((row) => 'item' in row && row.index === selected);
  const from = Math.max(0, Math.min(at - ROWS + 2, rows.length - ROWS));

  return rows.slice(from, from + ROWS);
};

type SuggestMenuProps = {
  items: readonly Suggestion[];
  selected: number;
  onPick: (item: Suggestion) => void;
};

export const SuggestMenu = ({ items, selected, onPick }: SuggestMenuProps) => {
  const hex = useHex();
  const widths = items.map(({ label, hint = '' }) => `${label} ${hint}`.length);
  const nameWidth = Math.min(MAX_NAME, Math.max(...widths)) + 2;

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
      {shownRows(items, selected).map((row) => {
        if ('heading' in row) {
          return (
            <Line key={`heading ${row.heading}`} fg={hex.muted} paddingX={1}>
              {row.heading}
            </Line>
          );
        }

        const { item, index } = row;
        const lit = index === selected;

        return (
          <box
            key={item.key}
            backgroundColor={lit ? hex.focusBg : hex.panel}
            paddingX={1}
            onMouseUp={press(() => onPick(item))}
          >
            <Line>
              {item.icon && <span fg={item.color}>{`${item.icon}  `}</span>}
              <span fg={lit ? hex.primary : hex.text}>{item.label}</span>
              <span fg={hex.muted}>
                {` ${item.hint ?? ''}`.padEnd(Math.max(1, nameWidth - item.label.length))}
              </span>
              <span fg={hex.secondary}>{item.detail}</span>
            </Line>
          </box>
        );
      })}
    </box>
  );
};
