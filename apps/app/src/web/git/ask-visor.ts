import { ASKED } from '@visor/shared/git/action-words';
import type { GitAsk, GitTarget } from '@visor/shared/git/git';
import { toast } from '@visor/ui/toasts/toast';

import { gitCalls } from './git-api';

export const askVisor =
  (target: GitTarget, onAsked?: (key: string) => void) => async (asked: GitAsk) => {
    try {
      const { key } = await gitCalls(target).ask(asked);

      if (onAsked) return onAsked(key);

      toast.success(ASKED[asked.intent]);
    } catch (error) {
      toast.error("Couldn't ask Visor", { error });
    }
  };
