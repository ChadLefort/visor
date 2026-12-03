import { TextAttributes } from '@opentui/core';
import { paint, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { getCompletions, getGroupTitle } from '@visor/cli-shared/which-key/keybind-sequences';
import type { LeaderTree } from '@visor/cli-shared/which-key/keybind-sequences';

type WhichKeyProps = {
  tree: LeaderTree;
  prefix: string | null;
};

export const WhichKey = ({ tree, prefix }: WhichKeyProps) => {
  const hex = useHex();

  if (prefix === null) return null;

  const completions = getCompletions(tree, prefix);

  if (completions.length === 0) return null;

  const title = getGroupTitle(tree, prefix);

  return (
    <box position="absolute" bottom={0} right={0} flexDirection="row" justifyContent="flex-end">
      <box
        flexDirection="column"
        borderStyle="rounded"
        borderColor={hex.primary}
        backgroundColor={hex.focusBg}
        paddingX={2}
      >
        <text fg={hex.primary} marginBottom={1} attributes={TextAttributes.BOLD}>
          {title}
        </text>
        {completions.map((item) => (
          <text key={item.key}>
            <span fg={hex.warn} attributes={TextAttributes.BOLD}>
              {item.key}
            </span>
            <span fg={hex.muted}> {icons.arrow} </span>
            <span fg={paint(hex, item.iconColor)}>{item.icon} </span>
            <span fg={hex.text}>{item.label}</span>
          </text>
        ))}
      </box>
    </box>
  );
};
