import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { Spin } from '@visor/cli-shared/components/Spin';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { agentTone } from '@visor/shared/agents/agent-tones';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { useRef } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChat, useChatStore } from '../screen/store';
import { agentName, toneColor } from './agent-look';
import { useAgentModel } from './useAgentModel';

const SHOWN = 5;

export const AgentMark = ({ agent }: { agent: StageAgentProgress }) => {
  const hex = useHex();

  if (agent.status === 'running') return <Spin color={hex.info} />;

  return agent.status === 'blocked' ? (
    <span fg={hex.error}>{icons.warning}</span>
  ) : (
    <span fg={hex.success}>{icons.checkmark}</span>
  );
};

export const useAgentColor = (agent: StageAgentProgress) => {
  const hex = useHex();

  return toneColor(hex, agentTone(agent.color));
};

const STATUS_COLORS = { running: 'info', reported: 'success', blocked: 'error' } as const;

type AgentRowProps = {
  agent: StageAgentProgress;
  nameWidth: number;
  wide: boolean;
  selected: boolean;
  onOpen: () => void;
};

const AgentRow = ({ agent, nameWidth, wide, selected, onOpen }: AgentRowProps) => {
  const hex = useHex();
  const color = useAgentColor(agent);
  const settings = [useAgentModel(agent), agent.thinking].filter(Boolean).join(' · ');

  return (
    <box
      id={`agent-${agent.id}`}
      flexDirection="row"
      justifyContent="space-between"
      gap={2}
      paddingX={1}
      flexShrink={0}
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={press(onOpen)}
    >
      <Line>
        <AgentMark agent={agent} />
        <span fg={color}>{`  ${agent.icon ?? icons.robot}  `}</span>
        <span fg={color} attributes={TextAttributes.BOLD}>
          {agentName(agent).padEnd(nameWidth + 2)}
        </span>
        {wide && settings && <span fg={hex.muted}>{`${settings}  `}</span>}
        <span fg={selected ? hex.primary : hex.secondary}>
          {agent.assignment.replaceAll(/\s+/g, ' ')}
        </span>
      </Line>
      <text flexShrink={0} fg={hex[STATUS_COLORS[agent.status]]}>
        {agent.statusLabel}
        <span fg={hex.muted}> →</span>
      </text>
    </box>
  );
};

type AgentListProps = { agents: readonly StageAgentProgress[]; width: number };

const WIDE = 90;

export const AgentList = ({ agents, width }: AgentListProps) => {
  const store = useChatStore();
  const box = useRef<ScrollBoxRenderable>(null);
  const openAgent = useChat((state) => state.openAgent);
  const chosen = useChat((state) => state.selected.agents);
  const focused = useChat((state) => state.pane === 'agents' && !state.overlay);
  const selected = agents.some(({ id }) => id === chosen) ? chosen : agents[0]?.id;

  usePaneKeys('agents', (event) => {
    const key = keyName(event);
    const at = agents.findIndex(({ id }) => id === selected);
    const { select, focus, write } = store.getState();

    const move = (by: number) => {
      const next = agents[at + by];

      if (!next) return by > 0 ? write() : focus('transcript');

      select('agents', next.id);
      box.current?.scrollChildIntoView(`agent-${next.id}`);
    };

    if (key === 'j' || key === 'down') move(1);
    else if (key === 'k' || key === 'up') move(-1);
    else if ((key === 'return' || key === 'o' || key === 'l') && selected) openAgent(selected);
    else return false;

    return true;
  });

  return (
    <scrollbox
      ref={box}
      height={Math.min(SHOWN, agents.length)}
      flexShrink={0}
      focusable={false}
      verticalScrollbarOptions={{ visible: agents.length > SHOWN, showArrows: false }}
    >
      {agents.map((agent) => (
        <AgentRow
          key={agent.id}
          agent={agent}
          nameWidth={Math.max(...agents.map((each) => agentName(each).length))}
          wide={width >= WIDE}
          selected={focused && agent.id === selected}
          onOpen={() => openAgent(agent.id)}
        />
      ))}
    </scrollbox>
  );
};
