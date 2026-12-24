import { agentLabel } from '@visor/shared/agents/agent-label';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { TicketStage } from '@visor/shared/chats/ticket';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight } from 'lucide-react';
import type * as React from 'react';
import { useState } from 'react';
import { Button } from 'react-aria-components';

import { ProgressSection } from '~/web/conversation/ProgressSection';

import { AgentGlyph, AgentStatusIcon, agentToneStyle } from './agent-identity';
import { AgentRuntime, AgentSheet } from './AgentSheet';

type StageAgentsProps = {
  ticketKey: string;
  stages?: readonly TicketStage[];
  agents: StageAgentProgress[];
};

export const StageAgents: React.FC<StageAgentsProps> = ({ ticketKey, stages = [], agents }) => {
  const [openId, setOpenId] = useState<string>();
  const open = openId ? agents.find((agent) => agent.id === openId) : undefined;

  if (!agents.length) return null;

  const active = agents.filter((agent) => agent.status === 'running').length;

  return (
    <ProgressSection
      id="agents"
      label="Agents"
      title={
        <>
          Agents{' '}
          <span>
            · {active}
            <span className="progress-wordy"> working</span>
          </span>
        </>
      }
    >
      <ul className="progress-tree">
        {agents.map((agent) => (
          <li key={agent.id} className={agent.status === 'running' ? 'progress-active' : undefined}>
            <Button
              className="progress-row"
              aria-label={`Open ${agentLabel(agent)}: ${agent.statusLabel}. ${agent.assignment}`}
              onPress={() => setOpenId(agent.id)}
              {...{ [VIM.item]: true }}
            >
              <AgentStatusIcon status={agent.status} />
              <strong
                className="progress-agent-name agent-identity"
                style={agentToneStyle(agent.color)}
              >
                <AgentGlyph agent={agent} />
                {agentLabel(agent)}
              </strong>
              <AgentRuntime ticketKey={ticketKey} agent={agent} />
              <span className="progress-truncate">{agent.assignment}</span>
              <span className="progress-activity-inline">
                {agent.background && agent.status === 'running'
                  ? 'Working in background'
                  : agent.statusLabel}
              </span>
              <ChevronRight size={13} className="progress-open" />
            </Button>
          </li>
        ))}
      </ul>
      {open && (
        <AgentSheet
          ticketKey={ticketKey}
          stages={stages}
          agent={open}
          onClose={() => setOpenId(undefined)}
        />
      )}
    </ProgressSection>
  );
};
