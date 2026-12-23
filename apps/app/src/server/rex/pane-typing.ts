import { rexPaneKey } from '@visor/shared/rex/rex';
import type { TerminalChatKeyStep, TerminalChatSent } from '@visor/shared/terminal/terminal-chat';

import type { TerminalChatService } from '~/server/terminal-chat/service';

import type { RexBridge } from './bridge';

export const typeIntoRexPane = (
  rex: Pick<RexBridge, 'withPane'>,
  terminalChat: Pick<TerminalChatService, 'typeMessage'>,
  { session, block }: { session: string; block: string },
  steps: readonly TerminalChatKeyStep[],
  message?: TerminalChatSent,
) =>
  rex.withPane(session, block, (pane) =>
    terminalChat.typeMessage(
      {
        paneKey: rexPaneKey(session, block),
        write: pane.write,
        program: pane.program,
        readScreen: () =>
          pane
            .screen()
            .then((screen) => screen.vt)
            .catch(() => undefined),
      },
      steps,
      message,
    ),
  );
