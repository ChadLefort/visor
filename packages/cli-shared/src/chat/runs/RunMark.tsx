import { Spin } from '@visor/cli-shared/components/Spin';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { RunState } from '@visor/shared/chats/ticket';

export const RUN_LOOKS: Record<RunState, { icon: string; color: CliColor }> = {
  working: { icon: icons.circleFilled, color: 'info' },
  waiting: { icon: icons.question, color: 'blue' },
  'handed-back': { icon: icons.checkmark, color: 'success' },
  stopped: { icon: icons.circle, color: 'muted' },
  failed: { icon: icons.warning, color: 'error' },
  moved: { icon: icons.arrow, color: 'muted' },
};

export const RunMark = ({ state }: { state: RunState }) => {
  const hex = useHex();
  const { icon, color } = RUN_LOOKS[state];

  return state === 'working' ? <Spin color={hex.info} /> : <span fg={hex[color]}>{icon}</span>;
};
