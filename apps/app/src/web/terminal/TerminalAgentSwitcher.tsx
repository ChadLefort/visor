import type { TerminalChatAgent } from '@visor/shared/terminal-chat';
import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { Check, ChevronDown, Workflow } from 'lucide-react';
import { type FC, useState } from 'react';
import { DialogTrigger, Heading, ListBox, ListBoxItem } from 'react-aria-components';

// The session's own row, under a key no agent id can take.
const SESSION = ':session';

type AgentRow = Pick<TerminalChatAgent, 'id' | 'name' | 'description'> & {
  state?: TerminalChatAgent['state'];
};

const sessionRow: AgentRow = { id: SESSION, name: 'Main session' };

const AgentState: FC<{ state: AgentRow['state'] }> = ({ state }) =>
  state && (
    <span className={state === 'running' ? 'badge badge-accent' : 'badge'}>
      {state === 'running' ? 'Running' : 'Done'}
    </span>
  );

type TerminalAgentSwitcherProps = {
  agents: readonly TerminalChatAgent[];
  /** The subagent the chat shows, or null for the session's own transcript. */
  shownId: string | null;
  /** Picks a subagent by its id, or the session's own transcript with none. */
  onSelect: (agentId: string | undefined) => void;
};

/** Switches the chat between the agent's session and the subagents it started. */
export const TerminalAgentSwitcher: FC<TerminalAgentSwitcherProps> = ({
  agents,
  shownId,
  onSelect,
}) => {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const shown = agents.find(({ id }) => id === shownId);
  const label = shown?.name ?? sessionRow.name;
  const running = agents.filter(({ state }) => state === 'running').length;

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
          items={[sessionRow, ...agents]}
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[shownId ?? SESSION]}
          onSelectionChange={(keys) => {
            const [picked] = keys === 'all' ? [] : keys;

            if (typeof picked !== 'string') return;

            onSelect(picked === SESSION ? undefined : picked);
            setOpen(false);
          }}
        >
          {(row) => (
            <ListBoxItem
              id={row.id}
              textValue={row.name}
              className="terminal-session-row terminal-agent-row"
              data-current={row.id === (shownId ?? SESSION) || undefined}
            >
              <span className="terminal-session-text">
                <span className="model-row-name">{row.name}</span>
                {row.description && <span className="model-row-id">{row.description}</span>}
              </span>
              <AgentState state={row.state} />
              <span className="model-current" aria-hidden="true">
                {row.id === (shownId ?? SESSION) && <Check size={16} />}
              </span>
            </ListBoxItem>
          )}
        </ListBox>
      </ResponsivePopover>
    </DialogTrigger>
  );
};
