import { icons } from '@visor/cli-shared/theme/icons';
import { agentTone } from '@visor/shared/agents/agent-tones';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';

import type { DockCell, DockList } from '../dock/dock-list';
import { useChat } from '../screen/store';
import { agentName, toneRole } from './agent-look';
import { AgentMark } from './AgentMark';
import { useModelNames } from './useAgentModel';

const WIDE = 90;

const STATUS_COLORS = { running: 'info', reported: 'success', blocked: 'error' } as const;

export const useAgentList = (
  agents: readonly StageAgentProgress[],
  width: number,
): DockList | undefined => {
  const openAgent = useChat((state) => state.openAgent);
  const modelName = useModelNames(agents.some(({ model }) => model));
  const working = agents.filter(({ status }) => status === 'running').length;

  if (!agents.length) return undefined;

  const settings = ({ model, thinking }: StageAgentProgress): DockCell => ({
    text: [modelName(model), thinking].filter(Boolean).join(' '),
    color: 'muted',
  });

  return {
    id: 'agents',
    title: 'Agents',
    detail: working ? `${working} working` : `${agents.length} done`,
    open: working > 0,
    tips: [{ key: 'enter', label: 'Open' }],
    rows: agents.map((agent) => ({
      id: `agent:${agent.id}`,
      mark: <AgentMark agent={agent} />,
      cells: [
        {
          text: `${agent.icon ?? icons.robot}  ${agentName(agent)}`,
          color: toneRole(agentTone(agent.color)),
          bold: true,
        },
        ...(width >= WIDE ? [settings(agent)] : []),
        { text: agent.assignment.replaceAll(/\s+/g, ' '), lit: true },
      ],
      end: [
        { text: agent.statusLabel, color: STATUS_COLORS[agent.status] },
        { text: ' →', color: 'muted' },
      ],
      open: () => openAgent(agent.id),
    })),
  };
};
