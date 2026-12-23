import type { TerminalChatAgent, TerminalChatWorkflow } from '@visor/shared/terminal/terminal-chat';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { Check, ChevronDown, Workflow } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  DialogTrigger,
  Header,
  Heading,
  ListBox,
  ListBoxItem,
  ListBoxSection,
} from 'react-aria-components';

const SESSION = ':session';

type AgentRow = Pick<TerminalChatAgent, 'id' | 'name' | 'description'> & {
  state?: TerminalChatAgent['state'];
};

const sessionRow: AgentRow = { id: SESSION, name: 'Main session' };

const STATES: Record<TerminalChatAgent['state'], string> = {
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

const AgentState: FC<{ state: AgentRow['state'] }> = ({ state }) =>
  state && (
    <span className={state === 'running' ? 'badge badge-accent' : 'badge'}>{STATES[state]}</span>
  );

type AgentOptionProps = { row: AgentRow; current: string };

const AgentOption: FC<AgentOptionProps> = ({ row, current }) => (
  <ListBoxItem
    id={row.id}
    textValue={row.name}
    className="terminal-session-row terminal-agent-row"
    data-current={row.id === current || undefined}
  >
    <span className="terminal-session-text">
      <span className="model-row-name">{row.name}</span>
      {row.description && <span className="model-row-id">{row.description}</span>}
    </span>
    <AgentState state={row.state} />
    <span className="model-current" aria-hidden="true">
      {row.id === current && <Check size={16} />}
    </span>
  </ListBoxItem>
);

type AgentSectionProps = {
  title: string;
  note?: string;
  agents: readonly TerminalChatAgent[];
  current: string;
};

const AgentSection: FC<AgentSectionProps> = ({ title, note, agents, current }) => (
  <ListBoxSection>
    <Header className="terminal-agent-heading">
      <span>{title}</span>
      {note && <span className="model-picker-hint">{note}</span>}
    </Header>
    {agents.map((agent) => (
      <AgentOption key={agent.id} row={agent} current={current} />
    ))}
  </ListBoxSection>
);

type TerminalAgentSwitcherProps = {
  agents: readonly TerminalChatAgent[];
  workflows: readonly TerminalChatWorkflow[];
  shownId: string | null;
  onSelect: (agentId: string | undefined) => void;
};

export const TerminalAgentSwitcher: FC<TerminalAgentSwitcherProps> = ({
  agents,
  workflows,
  shownId,
  onSelect,
}) => {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const current = shownId ?? SESSION;
  const everyAgent = [...agents, ...workflows.flatMap((run) => run.agents)];
  const label = everyAgent.find(({ id }) => id === shownId)?.name ?? sessionRow.name;
  const running = [...agents, ...workflows].filter(({ state }) => state === 'running').length;

  const runs = (active: boolean) =>
    workflows
      .filter(({ state }) => (state === 'running') === active)
      .map((run) => (
        <AgentSection
          key={run.id}
          title={run.name}
          note={run.progress}
          agents={run.agents}
          current={current}
        />
      ));

  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button className="button terminal-chat-agents" aria-label={`Agent: ${label}`}>
        <Workflow size={15} aria-hidden="true" />
        <span className="terminal-chat-agents-label">{label}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title="Agents"
        className="runtime-options model-picker-popover"
        dialogClassName="model-picker-dialog"
        placement="bottom end"
        offset={6}
      >
        {!isMobile && (
          <div className="model-picker-heading">
            <Heading slot="title">Agents</Heading>
            <span className="model-picker-hint">{running} running</span>
          </div>
        )}
        <ListBox
          className="model-list"
          aria-label="Agents"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[current]}
          onSelectionChange={(keys) => {
            const [picked] = keys === 'all' ? [] : keys;

            if (typeof picked !== 'string') return;

            onSelect(picked === SESSION ? undefined : picked);
            setOpen(false);
          }}
        >
          <AgentOption row={sessionRow} current={current} />
          {runs(true)}
          {agents.length > 0 && (
            <AgentSection title="Subagents" agents={agents} current={current} />
          )}
          {runs(false)}
        </ListBox>
      </ResponsivePopover>
    </DialogTrigger>
  );
};
