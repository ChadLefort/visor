import { Spin } from '@visor/cli-shared/components/Spin';
import { useNow } from '@visor/cli-shared/hooks/useNow';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { agentTone } from '@visor/shared/agents/agent-tones';
import type { CouncilMember, CouncilRun } from '@visor/shared/agents/council';
import {
  councilWorking,
  memberMeta,
  phaseWords,
  ROLE_HEADINGS,
  roleLine,
  STATE_WORDS,
} from '@visor/shared/agents/council-progress';
import type { CouncilRole } from '@visor/shared/agents/council-progress';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';

import { toneRole } from '../agents/agent-look';
import { useModelNames } from '../agents/useAgentModel';
import type { ConversationActions } from '../backend/actions';
import type { DockHeading, DockList, DockRow } from '../dock/dock-list';
import { useChat } from '../screen/store';
import { memberName } from './seats';
import type { CouncilDraft } from './useCouncil';

const STATE_LOOKS: Record<CouncilMember['state'], { icon: string; color: CliColor }> = {
  waiting: { icon: icons.circle, color: 'muted' },
  running: { icon: icons.circleFilled, color: 'info' },
  done: { icon: icons.checkmark, color: 'success' },
  failed: { icon: icons.warning, color: 'error' },
  stopped: { icon: icons.circle, color: 'muted' },
};

const MemberMark = ({ state }: Pick<CouncilMember, 'state'>) => {
  const hex = useHex();
  const { icon, color } = STATE_LOOKS[state];

  return state === 'running' ? <Spin color={hex.info} /> : <span fg={hex[color]}>{icon}</span>;
};

const ROLES: Record<CouncilRun['mode'], readonly CouncilRole[]> = {
  review: ['worker', 'reviewer'],
  changes: ['worker', 'reviewer', 'apply'],
};

const NOBODY: readonly CouncilMember[] = [];

type MemberRowOptions = {
  members: readonly CouncilMember[];
  agents: readonly StageAgentProgress[];
  colorOf: CouncilDraft['colorOf'];
  stop?: () => void;
};

const useMemberRow = ({ members, agents, colorOf, stop }: MemberRowOptions) => {
  const openAgent = useChat((state) => state.openAgent);
  const modelName = useModelNames(members.some(({ model }) => model));
  const now = useNow(members.some(({ state }) => state === 'running'));

  return (member: CouncilMember): DockRow => {
    const { role, number, agentName, model, thinking, state, diff } = member;
    const agent = agents.find(({ id }) => id === member.agent);
    const meta = memberMeta(member, state === 'running' ? now : undefined);
    const changes = diff ? `+${diff.added} -${diff.removed}` : '';

    return {
      id: `member:${role}-${number}`,
      mark: <MemberMark state={state} />,
      cells: [
        { text: memberName(member, members), color: 'text', lit: true },
        {
          text: agentName ?? 'General helper',
          color: agent?.color ? toneRole(agentTone(agent.color)) : colorOf(agentName),
          bold: true,
        },
        { text: [modelName(model), thinking].filter(Boolean).join(' '), color: 'purple' },
        {
          text: [changes, meta].filter(Boolean).join(' · '),
          color: member.error ? 'error' : 'muted',
        },
      ],
      end: [
        { text: STATE_WORDS[state], color: STATE_LOOKS[state].color },
        { text: agent ? ' →' : '  ', color: 'muted' },
      ],
      moves: [
        ...(agent ? [{ key: 'enter', label: 'Open', run: () => openAgent(agent.id) }] : []),
        ...(stop ? [{ key: 'x', label: 'Stop the council', run: stop }] : []),
      ],
    };
  };
};

type CouncilPanelOptions = Pick<MemberRowOptions, 'agents' | 'colorOf'> & {
  run?: CouncilRun;
  actions: ConversationActions;
};

export const useCouncilPanel = ({
  run,
  agents,
  colorOf,
  actions,
}: CouncilPanelOptions): DockList | undefined => {
  const attempt = useRun();
  const members = run?.members ?? NOBODY;

  const stop =
    run && councilWorking(run) ? () => attempt(() => actions.stopCouncil(run.id)) : undefined;

  const rowOf = useMemberRow({ members, agents, colorOf, stop });

  if (!run) return undefined;

  const phase = (role: CouncilRole): (DockHeading | DockRow)[] => [
    { heading: ROLE_HEADINGS[role], detail: roleLine(run, role) },
    ...members.filter((member) => member.role === role).map(rowOf),
  ];

  return {
    id: 'council',
    title: `Council: ${run.council}`,
    detail: phaseWords(run) ?? 'working',
    problem: run.error,
    long: true,
    open: run.phase !== 'decide',
    rows: ROLES[run.mode].flatMap(phase),
  };
};
