import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import {
  activeDismissals,
  DISMISSAL_WORDS,
  dismissedNeed,
  needDismissal,
} from '@visor/shared/needs-you/needs-you-dismissals';
import type { NeedDismissalMode } from '@visor/shared/needs-you/needs-you-dismissals';
import { localTimeZone } from '@visor/shared/time/time-zone';

import { writeDismissals } from '../backend/actions';
import { useDashboardPart } from '../backend/live';
import { leaderKeysTo } from '../keys/leader';

export const useDismissals = () => {
  const { chats } = useApp();
  const { toast } = useToast();
  const run = useRun();

  return {
    dismissed:
      useDashboardPart(({ needDismissals }) =>
        activeDismissals(needDismissals, Date.now()).map(dismissedNeed),
      ) ?? [],
    dismiss: (need: NeedsYouItem, mode: NeedDismissalMode) =>
      run(async () => {
        const options = { now: Date.now(), timeZone: localTimeZone() };

        await writeDismissals(chats, { add: [needDismissal(need, mode, options)] });
        toast(
          `${DISMISSAL_WORDS[mode].done}. ${leaderKeysTo('needs-you')}, can bring it back.`,
          'info',
        );
      }),
    restore: (key: string) =>
      run(async () => {
        await writeDismissals(chats, { remove: [key] });
        toast('Restored.');
      }),
  };
};
