import { TextAttributes } from '@opentui/core';
import { Prose } from '@visor/cli-shared/code/Prose';
import { press } from '@visor/cli-shared/components/press';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { foldsThinking } from '@visor/shared/chats/thinking';
import type { TicketStage } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import { stageContext } from '@visor/shared/transcript/conversation-messages';

import { FoldRow } from './FoldRow';
import type { FoldProps } from './FoldRow';
import { UserMessage } from './UserMessage';

const SystemMessage = ({ message }: { message: Message }) => {
  const hex = useHex();

  return (
    <text fg={message.error ? hex.error : hex.muted} wrapMode="word">
      {`${message.error ? icons.warning : icons.terminal}  ${message.text}`}
    </text>
  );
};

type StageContextProps = FoldProps & {
  context: NonNullable<ReturnType<typeof stageContext>>;
};

const StageContext = ({ context, ...fold }: StageContextProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column">
      <text fg={hex.text} attributes={TextAttributes.BOLD} wrapMode="word">
        {context.ticket}
      </text>
      <text fg={hex.muted}>{`Workflow · ${context.stage}`}</text>
      {context.description !== '' && <Prose text={context.description} />}
      <FoldRow label="Stage instructions" {...fold} />
      {fold.open && (
        <text fg={hex.secondary} wrapMode="word">
          {context.raw}
        </text>
      )}
    </box>
  );
};

const Thinking = ({ text, ...fold }: FoldProps & { text: string }) =>
  foldsThinking(text) ? (
    <box flexDirection="column">
      <FoldRow label="Thinking" {...fold} />
      {fold.open && <Prose text={text} quiet />}
    </box>
  ) : (
    <Prose text={text} quiet />
  );

type MessageRowProps = FoldProps & {
  message: Message;
  stages?: readonly TicketStage[];
  stop?: Move;
};

export const MessageRow = ({ message, stages, stop, ...fold }: MessageRowProps) => {
  const { role, source, thinking, text } = message;
  const context = stageContext(message, stages);

  if (context) return <StageContext context={context} {...fold} />;

  if (thinking !== undefined) return <Thinking text={thinking} {...fold} />;

  if (role === 'system') return <SystemMessage message={message} />;

  const user = role === 'user' && source !== 'agent';

  return (
    <box flexDirection="column" onMouseUp={source ? undefined : press(fold.onPress)}>
      {user ? <UserMessage message={message} stop={stop} {...fold} /> : <Prose text={text} />}
    </box>
  );
};

export const reportedBy = (message: Message, agents: readonly StageAgentProgress[] = []) =>
  agents.findLast((agent) => message.agent !== undefined && agent.agentName === message.agent);
