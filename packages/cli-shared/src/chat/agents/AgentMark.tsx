import { Spin } from '@visor/cli-shared/components/Spin';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';

export const AgentMark = ({ agent }: { agent: Pick<StageAgentProgress, 'status'> }) => {
  const hex = useHex();

  if (agent.status === 'running') return <Spin color={hex.info} />;

  return agent.status === 'blocked' ? (
    <span fg={hex.error}>{icons.warning}</span>
  ) : (
    <span fg={hex.success}>{icons.checkmark}</span>
  );
};
