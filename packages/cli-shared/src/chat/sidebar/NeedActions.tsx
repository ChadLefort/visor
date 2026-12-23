import { Picker } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import {
  DISMISSAL_WORDS,
  NEED_DISMISSAL_MODES,
} from '@visor/shared/needs-you/needs-you-dismissals';

import { useDismissals } from '../needs/useDismissals';
import { useOpenNeed } from '../needs/useOpenNeed';
import { useChat } from '../screen/store';
import type { ChatGroup } from './chat-groups';

const KEYS = { dismiss: 'd', mute: 'x' } as const;

const ActionsOf = ({ need }: { need: NeedsYouItem }) => {
  const hex = useHex();
  const openNeed = useOpenNeed();
  const { dismiss } = useDismissals();

  return (
    <Picker
      title={need.action}
      about={need.title}
      searchable={false}
      empty=""
      items={[
        {
          id: 'open',
          key: 'o',
          label: 'Open',
          mark: <span fg={hex.primary}>{icons.arrow}</span>,
          run: () => openNeed({ kind: 'need', id: need.id, need }),
        },
        ...NEED_DISMISSAL_MODES.map((mode) => ({
          id: mode,
          key: KEYS[mode],
          label: DISMISSAL_WORDS[mode].menu,
          mark: <span fg={hex.muted}>{icons.snooze}</span>,
          run: () => dismiss(need, mode),
        })),
      ]}
    />
  );
};

export const NeedActions = ({ groups }: { groups: readonly ChatGroup[] }) => {
  const target = useChat((state) => state.target);

  const row = groups.flatMap(({ rows }) => rows).find(({ id }) => id === target);

  return row?.kind === 'need' ? <ActionsOf need={row.need} /> : null;
};
