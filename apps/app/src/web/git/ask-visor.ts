import type { GitAsk, GitTarget } from '@visor/shared/git';
import { toast } from '@visor/ui/toast';

import { gitCalls } from './git-api';

const ASKED: Record<GitAsk['intent'], string> = {
  commit: 'Asked Visor to commit',
  resolve: 'Asked Visor to resolve the conflicts',
  explain: 'Asked Visor about the commit',
};

/**
 * Asks Visor in the target's own conversation, or for a Code folder in a chat it starts there, which
 * `onAsked` opens. A chat's own says so in a toast, since the answer comes in that chat.
 */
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
