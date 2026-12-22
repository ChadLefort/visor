import { TextAttributes } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';

export type Hint = { key: string; label: string; run?: () => void };

type HintsProps = { hints: readonly Hint[]; always?: Hint; width: number };

const GAP = 2;

const widthOf = ({ key, label }: Hint) => key.length + label.length + 1 + GAP;

const fitting = (hints: readonly Hint[], width: number) => {
  let used = 0;

  return hints.filter((hint) => {
    used += widthOf(hint);

    return used - GAP <= width;
  });
};

export const Hints = ({ hints, always, width }: HintsProps) => {
  const hex = useHex();

  const shown = always
    ? [...fitting(hints, width - widthOf(always)), always]
    : fitting(hints, width);

  return (
    <box flexDirection="row" gap={GAP} height={1} flexShrink={0} paddingX={1}>
      {shown.map(({ key, label, run }) => (
        <text key={key} flexShrink={0} onMouseUp={run && press(run)}>
          <span fg={hex.blue} attributes={TextAttributes.BOLD}>
            {key}
          </span>
          <span fg={hex.muted}>{` ${label}`}</span>
        </text>
      ))}
    </box>
  );
};
