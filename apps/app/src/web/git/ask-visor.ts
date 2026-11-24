import type { GitAsk, GitTarget } from '@visor/shared/git';
import { toast } from '@visor/ui/toast';

import { gitCalls } from './git-api';

const ASKED: Record<GitAsk['intent'], string> = {
  commit: 'Asked Visor to commit',
  resolve: 'Asked Visor to resolve the conflicts',
  explain: 'Asked Visor about the commit',
};

/** Asks in the target's own conversation, or in a chat started for a Code folder, which `onAsked` opens. */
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
