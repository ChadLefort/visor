import { useMutation } from '@tanstack/react-query';
import { rexPaneOf } from '@visor/shared/rex/rex';
import type { TerminalChatSnapshot } from '@visor/shared/terminal/terminal-chat';
import { toolInfo } from '@visor/shared/tools/tool-catalog';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ShieldQuestion } from 'lucide-react';
import { useId } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { QuestionCommand } from '~/web/conversation/QuestionForm';
import { rexRoutes } from '~/web/rex/api';

const titleOf = ({ approval, tools }: TerminalChatSnapshot) => {
  const tool = tools.at(-1)?.name;

  if (approval) return approval.title;

  return tool ? `${toolInfo(tool)?.label ?? tool} needs approval` : 'Waiting for approval';
};

type TerminalChatApprovalProps = {
  pane: NonNullable<ReturnType<typeof rexPaneOf>>;
  promptId: string;
  snapshot: TerminalChatSnapshot;
};

const Approval: FC<TerminalChatApprovalProps> = ({ pane, promptId, snapshot }) => {
  const heading = useId();

  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- The chat stream says when the agent moves on.
  const answer = useMutation({
    retry: false,
    mutationFn: (kind: 'allow' | 'deny') => call(rexRoutes(pane).respond({ kind, promptId })),
    onSuccess: ({ ok }) => {
      if (!ok) toast.error('The terminal is asking something else now. Check it there.');
    },
    onError: (error) => toast.error("Couldn't answer the terminal", { error }),
  });

  const { detail } = snapshot.approval ?? {};
  // oxlint-disable-next-line visor/comments -- held once sent until another prompt takes its place, so a second press can't answer that one
  const held = answer.isPending || answer.data?.ok === true;

  return (
    <div
      className="composer question-prompt terminal-chat-question"
      role="group"
      aria-labelledby={heading}
      {...{ [VIM.pane]: true }}
    >
      <div className="question-heading">
        <ShieldQuestion size={18} aria-hidden="true" />
        <h3 id={heading}>{titleOf(snapshot)}</h3>
      </div>
      {detail && <QuestionCommand command={detail} />}
      <div className="question-actions terminal-chat-approval">
        <Button
          className="button button-quiet"
          isDisabled={held}
          onPress={() => answer.mutate('deny')}
        >
          Deny
        </Button>
        <Button
          className="button button-primary"
          isDisabled={held}
          onPress={() => answer.mutate('allow')}
        >
          Allow
        </Button>
      </div>
    </div>
  );
};

type Props = { terminalId: string; snapshot: TerminalChatSnapshot | undefined };

// oxlint-disable-next-line visor/comments -- only Rex says when an agent waits for approval, and a subagent's transcript is only read
export const TerminalChatApproval: FC<Props> = ({ terminalId, snapshot }) => {
  const pane = rexPaneOf(terminalId);
  const waits = snapshot?.status === 'blocked' && !snapshot.question && !snapshot.agentId;

  if (!pane || !waits || !snapshot.promptId) return null;

  return (
    <Approval
      key={snapshot.promptId}
      pane={pane}
      promptId={snapshot.promptId}
      snapshot={snapshot}
    />
  );
};
