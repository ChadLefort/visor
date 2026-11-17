import type { CouncilMember, CouncilRun } from '@visor/shared/council';
import type { StageAgentProgress } from '@visor/shared/stage-agents';
import type { TicketStage } from '@visor/shared/types';
import { Button, IconButton } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import {
  Check,
  ChevronRight,
  CircleDashed,
  Ellipsis,
  LoaderCircle,
  type LucideIcon,
  Square,
  X,
} from 'lucide-react';
import { type FC, useState } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { ProgressSection } from '@/web/conversation/ProgressSection';
import { AgentRuntime, AgentSheet } from '@/web/runs/agents/AgentSheet';
import { useNow } from '@/web/shared/useNow';

import { useStopCouncil } from './council-api';
import {
  councilWorking,
  memberMeta,
  memberTitle,
  phaseWords,
  type Role,
  roleLine,
} from './council-run';
import { CouncilDiff } from './CouncilDiff';
import '@/web/orchestration/assets/runs-panel.css';
import './assets/council.css';

const STATE_ICONS: Record<CouncilMember['state'], { icon: LucideIcon; label: string }> = {
  running: { icon: LoaderCircle, label: 'Working' },
  done: { icon: Check, label: 'Done' },
  failed: { icon: X, label: 'Failed' },
  waiting: { icon: CircleDashed, label: 'Waiting' },
  stopped: { icon: Square, label: 'Stopped' },
};

const MemberIcon: FC<{ state: CouncilMember['state'] }> = ({ state }) => {
  const { icon: Icon, label } = STATE_ICONS[state];

  return (
    <span className="council-member-icon" data-state={state}>
      <Icon
        size={15}
        className={state === 'running' ? 'spin' : undefined}
        role="img"
        aria-label={label}
      />
    </span>
  );
};

type MemberRowProps = {
  ticketKey: string;
  member: CouncilMember;
  /** Its subagent record once it started, which opens its sheet. */
  agent?: StageAgentProgress;
  onOpen: (agent: StageAgentProgress) => void;
};

// Only a member at work keeps a clock, so a finished council stops ticking.
const LiveMeta: FC<{ member: CouncilMember }> = ({ member }) => {
  const now = useNow(1000);

  return memberMeta(member, now);
};

const MemberRow: FC<MemberRowProps> = ({ ticketKey, member, agent, onOpen }) => {
  const title = memberTitle(member);
  const running = member.state === 'running';
  const meta = running ? <LiveMeta member={member} /> : memberMeta(member);

  const body = (
    <>
      <MemberIcon state={member.state} />
      <span className="run-panel-text">
        <span className="council-member-title">
          <strong>{title}</strong>
          <AgentRuntime ticketKey={ticketKey} agent={member} />
          {member.diff && <CouncilDiff diff={member.diff} />}
        </span>
        {meta && (
          <span className="run-panel-detail" data-error={member.error ? true : undefined}>
            {meta}
          </span>
        )}
      </span>
    </>
  );

  return (
    <li className={running ? 'progress-active' : undefined}>
      {agent ? (
        <Button
          className="progress-row run-panel-row council-member"
          aria-label={`Open ${title}: ${STATE_ICONS[member.state].label}`}
          onPress={() => onOpen(agent)}
          {...{ [VIM.item]: true }}
        >
          {body}
          <ChevronRight size={13} className="progress-open" />
        </Button>
      ) : (
        <div
          role="group"
          className="run-panel-row council-member"
          aria-label={`${title}: ${STATE_ICONS[member.state].label}`}
          tabIndex={-1}
          {...{ [VIM.item]: true }}
        >
          {body}
        </div>
      )}
    </li>
  );
};

const ROLE_HEADINGS: Record<Role, string> = {
  worker: 'Workers',
  reviewer: 'Reviewers',
  apply: 'Apply',
};

type CouncilMenuProps = { ticketKey: string; run: CouncilRun };

const CouncilMenu: FC<CouncilMenuProps> = ({ ticketKey, run }) => {
  const stop = useStopCouncil(ticketKey);
  const title = `Council: ${run.council}`;

  const stopCouncil = () =>
    stop.mutate(run.id, {
      onError: (error) => toast.error(`Couldn't stop the ${run.council} council`, { error }),
    });

  return (
    <MenuTrigger>
      <IconButton label={`More for the ${run.council} council`} className="run-panel-more">
        <Ellipsis size={16} aria-hidden="true" />
      </IconButton>
      <ResponsivePopover title={title} className="popover" placement="bottom end">
        <Menu aria-label={title} className="run-actions-menu">
          <MenuItem id="stop" textValue="Stop council" onAction={stopCouncil} data-tone="danger">
            <Square size={16} aria-hidden="true" />
            <Text slot="label">Stop council</Text>
          </MenuItem>
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};

type CouncilPanelProps = {
  ticketKey: string;
  stages?: readonly TicketStage[];
  /** The newest run, which the panel follows. */
  run: CouncilRun;
  /** Every subagent record, members included, so a member opens its own. */
  agents: readonly StageAgentProgress[];
};

/**
 * A council's members as they work: its workers, then its reviewers, then Apply when it makes
 * changes, each with its state, model and how far it got, and a way into its own transcript.
 */
export const CouncilPanel: FC<CouncilPanelProps> = ({ ticketKey, stages = [], run, agents }) => {
  const [open, setOpen] = useState<StageAgentProgress>();
  const working = councilWorking(run);

  const roles: Role[] =
    run.mode === 'changes' ? ['worker', 'reviewer', 'apply'] : ['worker', 'reviewer'];

  const ended = phaseWords(run);

  return (
    <ProgressSection
      id="council"
      label="Council"
      openByDefault
      title={
        <>
          Council: {run.council}
          {ended && <span> · {ended}</span>}
        </>
      }
      action={working && <CouncilMenu ticketKey={ticketKey} run={run} />}
    >
      {run.error && <p className="council-error">{run.error}</p>}
      {roles.map((role) => (
        <section key={role} className="council-phase" aria-label={ROLE_HEADINGS[role]}>
          <h4 className="council-phase-heading">
            {ROLE_HEADINGS[role]} <span>· {roleLine(run, role)}</span>
          </h4>
          <ul className="progress-tree run-panel">
            {run.members
              .filter((member) => member.role === role)
              .map((member) => (
                <MemberRow
                  key={`${member.slot}-${member.number}`}
                  ticketKey={ticketKey}
                  member={member}
                  agent={agents.find((agent) => agent.id === member.agent)}
                  onOpen={setOpen}
                />
              ))}
          </ul>
        </section>
      ))}
      {open && (
        <AgentSheet
          ticketKey={ticketKey}
          stages={stages}
          agent={open}
          onClose={() => setOpen(undefined)}
        />
      )}
    </ProgressSection>
  );
};
