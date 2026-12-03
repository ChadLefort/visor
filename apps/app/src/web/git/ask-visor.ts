import type { GitAsk, GitTarget } from '@visor/shared/git/git';
import { toast } from '@visor/ui/toasts/toast';

import { gitCalls } from './git-api';

const ASKED: Record<GitAsk['intent'], string> = {
  commit: 'Asked Visor to commit',
  resolve: 'Asked Visor to resolve the conflicts',
  explain: 'Asked Visor about the commit',
};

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
