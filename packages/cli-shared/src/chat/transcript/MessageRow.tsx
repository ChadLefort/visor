import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { Spin } from '@visor/cli-shared/components/Spin';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { TicketStage } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import type { ShellCommand } from '@visor/shared/terminal/shell-command';
import { withoutTerminalColors } from '@visor/shared/terminal/terminal-colors';
import { stageContext } from '@visor/shared/transcript/conversation-messages';

import { Prose } from './Prose';
import { userText } from './user-text';

type FoldRowProps = {
  label: string;
  detail?: string;
  open: boolean;
  selected: boolean;
  onPress: () => void;
};

const FoldRow = ({ label, detail = '', open, selected, onPress }: FoldRowProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={press(onPress)}
    >
      <Line fg={selected ? hex.primary : hex.secondary}>
        {label}
        <span fg={hex.muted}>{detail && `  ${detail}`}</span>
      </Line>
      <text fg={hex.muted}>{open ? '▾' : '▸'}</text>
    </box>
  );
};

const SHELL_STATUS = {
  running: 'Running',
  done: '',
  stopped: 'Stopped',
  failed: 'Failed',
} as const;

const ShellEntry = ({ shell }: { shell: ShellCommand }) => {
  const hex = useHex();
  const failed = shell.status === 'failed' || Boolean(shell.exitCode);
  const status = shell.exitCode ? `Exit ${shell.exitCode}` : SHELL_STATUS[shell.status];

  return (
    <box flexDirection="column">
      <text fg={hex.text}>
        <span fg={hex.purple}>{`${icons.terminal}  `}</span>
        {shell.command}
        <span fg={failed ? hex.error : hex.muted}>{status && `  ${status}`}</span>
        {shell.status === 'running' && <Spin color={hex.info} />}
      </text>
      {shell.output.trim() !== '' && (
        <text fg={hex.secondary} wrapMode="char">
          {withoutTerminalColors(shell.output).trimEnd()}
        </text>
      )}
      {!shell.shared && <text fg={hex.muted}>Visor doesn't see this one.</text>}
    </box>
  );
};

const UserMessage = ({ message }: { message: Message }) => {
  const hex = useHex();
  const { text, notes } = userText(message.text);

  return (
    <box flexDirection="column" backgroundColor={hex.focusBg} paddingX={2} paddingY={1}>
      <text fg={hex.text} attributes={TextAttributes.BOLD}>
        You
      </text>
      {message.shell ? (
        <ShellEntry shell={message.shell} />
      ) : (
        text !== '' && (
          <text fg={hex.text} wrapMode="word">
            {text}
          </text>
        )
      )}
      {notes.map((note) => (
        <text key={note} fg={hex.muted}>
          {note}
        </text>
      ))}
      {message.images?.length ? (
        <text fg={hex.muted}>
          {message.images.length === 1 ? 'An image' : `${message.images.length} images`}
        </text>
      ) : null}
    </box>
  );
};

const SystemMessage = ({ message }: { message: Message }) => {
  const hex = useHex();

  return (
    <text fg={message.error ? hex.error : hex.muted} wrapMode="word">
      {`${message.error ? icons.warning : icons.terminal}  ${message.text}`}
    </text>
  );
};

type MessageRowProps = {
  message: Message;
  stages?: readonly TicketStage[];
  open: boolean;
  selected: boolean;
  onPress: () => void;
};

export const MessageRow = ({ message, stages, open, selected, onPress }: MessageRowProps) => {
  const context = stageContext(message, stages);

  if (context) {
    return (
      <box flexDirection="column">
        <FoldRow
          label={context.ticket}
          detail={`Workflow · ${context.stage}`}
          {...{ open, selected, onPress }}
        />
        {open && <Prose text={context.raw} quiet />}
      </box>
    );
  }

  if (message.thinking !== undefined) {
    return (
      <box flexDirection="column">
        <FoldRow label="Thinking" {...{ open, selected, onPress }} />
        {open && <Prose text={message.thinking} quiet />}
      </box>
    );
  }

  if (message.role === 'system') return <SystemMessage message={message} />;

  if (message.role === 'user' && message.source !== 'agent') {
    return <UserMessage message={message} />;
  }

  return <Prose text={message.text} />;
};

export const reportedBy = (message: Message, agents: readonly StageAgentProgress[] = []) =>
  agents.findLast((agent) => message.agent !== undefined && agent.agentName === message.agent);
