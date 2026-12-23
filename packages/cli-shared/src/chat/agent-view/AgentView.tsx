import { TextAttributes } from '@opentui/core';
import { Prose } from '@visor/cli-shared/code/Prose';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { agentTone } from '@visor/shared/agents/agent-tones';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { conversationMessages } from '@visor/shared/transcript/conversation-messages';

import { agentName, toneColor } from '../agents/agent-look';
import { AgentMark } from '../agents/AgentMark';
import { useAgentModel } from '../agents/useAgentModel';
import { useChat } from '../screen/store';
import { Transcript } from '../transcript/Transcript';
import { useAgentTranscript } from './useAgentTranscript';

type AgentViewProps = {
  chat: string;
  agent: StageAgentProgress;
  agents: readonly StageAgentProgress[];
  title?: string;
  narrow: boolean;
};

const AgentHeader = ({
  agent,
  agents,
  title = agentName(agent),
  narrow,
}: Omit<AgentViewProps, 'chat'>) => {
  const hex = useHex();
  const color = toneColor(hex, agentTone(agent.color));
  const closeAgent = useChat((state) => state.closeAgent);
  const settings = [useAgentModel(agent), agent.thinking].filter(Boolean).join(' · ');

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      flexShrink={0}
      paddingX={1}
      border={['bottom']}
      borderColor={hex.border}
    >
      <text onMouseUp={press(closeAgent)}>
        <span fg={hex.muted}>← </span>
        <span fg={color}>{`${agent.icon ?? icons.robot}  `}</span>
        <span fg={color} attributes={TextAttributes.BOLD}>
          {`${title}   `}
        </span>
        <AgentMark agent={agent} />
        <span fg={hex.secondary}>{` ${agent.statusLabel}`}</span>
      </text>
      <text fg={hex.muted}>
        {!narrow && settings && <span fg={hex.secondary}>{`${settings}   `}</span>}
        {`${agents.indexOf(agent) + 1} of ${agents.length}`}
      </text>
    </box>
  );
};

const Assignment = ({ agent }: { agent: StageAgentProgress }) => {
  const hex = useHex();
  const id = `assignment-${agent.id}`;
  const open = useChat((state) => state.folds[id] ?? false);
  const fold = useChat((state) => state.fold);

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      paddingX={1}
      onMouseUp={press(() => fold({ [id]: !open }))}
    >
      <Line>
        <span fg={hex.muted}>{open ? '▾ ' : '▸ '}</span>
        <span fg={hex.text} attributes={TextAttributes.BOLD}>
          Assignment
        </span>
        <span fg={hex.muted}>{open ? '' : `  ${agent.assignment.replaceAll(/\s+/g, ' ')}`}</span>
      </Line>
      {open && (
        <box paddingLeft={2}>
          <Prose text={agent.assignment} quiet />
        </box>
      )}
    </box>
  );
};

export const AgentView = ({ chat, agent, agents, title, narrow }: AgentViewProps) => {
  const { data, error } = useAgentTranscript(chat, agent);

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1}>
      <AgentHeader {...{ agent, agents, title, narrow }} />
      <Assignment agent={agent} />
      <Transcript
        key={agent.id}
        source={{
          messages: conversationMessages(data?.messages ?? []),
          tools: data?.tools ?? [],
          partial: data?.partial ?? '',
          running: agent.status === 'running',
        }}
        waiting={agent.status === 'running' ? { id: agent.id } : undefined}
        agents={[]}
        speaker={agent}
        below={agent.council ? 'transcript' : 'composer'}
        narrow={narrow}
        empty={error ? error.message : data ? 'It has not said anything yet.' : 'Opening...'}
      />
    </box>
  );
};
