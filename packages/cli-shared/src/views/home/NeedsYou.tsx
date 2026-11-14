import { TextAttributes } from '@opentui/core';
import { selectionColor, usePaneFocused } from '@visor/cli-shared/app/focus';
import {
  type CliColor,
  type Paint,
  paint,
  providerColors,
  useHex,
} from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { NeedsYouItem, NeedsYouState } from '@visor/shared/needs-you';

// Next actions use the accent, upcoming work and reviews blue, blockers and feedback yellow, failures red.
const STATE_COLORS: Record<NeedsYouState, CliColor> = {
  upcoming: 'blue',
  due: 'warn',
  model: 'warn',
  server: 'error',
  'ready-to-merge': 'primary',
  'merge-blocked': 'warn',
  failing: 'error',
  'qa-passed': 'primary',
  feedback: 'warn',
  'ready-for-qa': 'primary',
  review: 'blue',
};

const KIND_ICONS: Record<NeedsYouItem['kind'], { icon: string; color: Paint }> = {
  jira: { icon: icons.jira, color: providerColors.jira },
  pull: { icon: icons.github, color: 'secondary' },
  review: { icon: icons.github, color: 'blue' },
  event: { icon: icons.calendar, color: 'blue' },
  todo: { icon: icons.checkmark, color: 'warn' },
  model: { icon: icons.warning, color: 'warn' },
  server: { icon: icons.database, color: 'error' },
};

// Home's indent, then the arrow, icon, label and action before the reason, with their gaps.
export const NEEDS_YOU_ROW_LEAD = 47;

const clip = (text: string, width: number) =>
  text.length <= width ? text : `${text.slice(0, Math.max(0, width - 1))}…`;

type NeedsYouRowProps = {
  item: NeedsYouItem;
  focused: boolean;
  reasonWidth: number;
};

export const NeedsYouRow = ({ item, focused, reasonWidth }: NeedsYouRowProps) => {
  const hex = useHex();

  const active = usePaneFocused();

  return (
    <box flexDirection="row" gap={1}>
      <text flexShrink={0} fg={selectionColor(hex, active)} attributes={TextAttributes.BOLD}>
        {focused ? icons.arrow : ' '}
      </text>
      <text flexShrink={0} width={2} fg={paint(hex, KIND_ICONS[item.kind].color)}>
        {KIND_ICONS[item.kind].icon}
      </text>
      <text
        flexShrink={0}
        width={14}
        wrapMode="none"
        truncate
        fg={focused && active ? hex.primary : hex.text}
        attributes={TextAttributes.BOLD}
      >
        {item.label}
      </text>
      <text flexShrink={0} width={24} wrapMode="none" truncate fg={hex[STATE_COLORS[item.state]]}>
        {item.action}
      </text>
      <text flexGrow={1} wrapMode="none" fg={hex.muted}>
        {clip(item.reason, reasonWidth)}
      </text>
    </box>
  );
};
