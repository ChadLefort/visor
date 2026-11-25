import type { ConversationSnapshot } from '@visor/shared/conversation';
import { isChat, isIdleChat, stageNameOf } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import { FolderGit2, Gauge, GitBranch } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';

import { useInComposerChips } from '@/web/conversation/composer/composer-chips';
import {
  type Unavailable,
  type useModelMarks,
  useUnavailable,
} from '@/web/runs/model/availability';
import { useAgentPicks, useModelCatalog } from '@/web/runs/model/queries';

import { FastToggle } from '../model/FastToggle';
import { ModelPicker } from '../model/ModelPicker';
import { modelKey } from '../model/runtime-model';
import { ThinkingPicker } from '../model/ThinkingPicker';
import { AccountLimits } from './AccountLimits';
import { contextColor, contextPercent } from './color';
import { ContextBurdenList } from './ContextBurden';
import { contextText } from './format';
import { ContextRing, UsageRing } from './RingPills';
import { RuntimeError } from './RuntimeError';
import { BranchDetails, ContextDetails, StatusDetails } from './StatusDetails';
import '../assets/statusline.css';

const workspaceLabel = (workspace: string) =>
  workspace.split(/[\\/]/).filter(Boolean).at(-1) ?? workspace;

// Only a chat on an agent with permission modes of its own shows it.
const AccessPicker = lazy(() => import('../model/AccessPicker'));

type Catalog = ReturnType<typeof useModelCatalog>;

type Picks = ReturnType<typeof useAgentPicks>;

type Agent = ConversationSnapshot['agent'];

// The catalog doesn't poll, so a worktree or branch the snapshot reports reads it again.
const useCurrentCatalog = (ticket: ConversationSnapshot['ticket']) => {
  const catalog = useModelCatalog(ticket.key);
  const workspace = catalog.data?.workspace;
  const { refetch } = catalog;

  const outdated = Boolean(
    workspace &&
    ticket.workspace &&
    (workspace.path !== ticket.workspace || (ticket.branch && workspace.branch !== ticket.branch)),
  );

  useEffect(() => {
    if (outdated) void refetch();
  }, [outdated, refetch]);

  return catalog;
};

type RunStatuslineProps = { ticket: ConversationSnapshot['ticket']; agent: Agent };

export const RunStatusline = ({ ticket, agent: reported }: RunStatuslineProps) => {
  const catalog = useCurrentCatalog(ticket);
  const picks = useAgentPicks(ticket.key);
  const agent = picks.show(reported);
  const workspace = catalog.data?.workspace;
  const retryingCatalog = catalog.isFetching && !catalog.data && catalog.errorUpdatedAt > 0;
  const path = workspace?.path ?? (catalog.isPending ? ticket.workspace : undefined);

  const disabled = catalog.isPending || !!catalog.error;

  // Chats don't fall back: the chip says the model is unavailable, its picker says why, and the
  // composer opens the picker rather than send.
  const availability = useUnavailable(
    { provider: agent.model.provider, modelId: agent.model.id },
    catalog.data?.runnable,
  );

  return (
    <div className="runtime-statusline-container">
      <div className="runtime-statusline" aria-label="Workspace and runtime status">
        <WorkspaceGroup ticket={ticket} path={path} branch={workspace?.branch} />
        <ModelGroup
          ticketKey={ticket.key}
          agent={agent}
          catalog={catalog}
          picks={picks}
          disabled={disabled}
          {...availability}
        />
        {/* The status line is one row, so the disabled pickers show the wait and this says it. */}
        {catalog.isPending && !retryingCatalog && (
          <div className="sr-only" role="status">
            Loading registered models…
          </div>
        )}
      </div>
      {(catalog.error || retryingCatalog) && (
        <RuntimeError
          title={catalog.data ? "Couldn't refresh the model list" : 'Model list unavailable'}
          description="Your selected model is unchanged."
          message={catalog.error ? errorText(catalog.error) : 'Retrying the model catalog request.'}
          isRetrying={catalog.isFetching}
          onRetry={() => {
            void catalog.refetch({ cancelRefetch: false });
          }}
        />
      )}
    </div>
  );
};

type WorkspaceGroupProps = {
  ticket: ConversationSnapshot['ticket'];
  path?: string;
  branch?: string | null;
};

const WorkspaceGroup = ({ ticket, path, branch }: WorkspaceGroupProps) => {
  // A quiet chat is idle, not waiting on the owner like a ticket.
  const state = isIdleChat(ticket) ? 'idle' : ticket.status;

  return (
    <div
      className="runtime-group runtime-group-workspace"
      role="group"
      aria-label="Workspace information"
    >
      <span
        className="runtime-segment runtime-state"
        data-state={state}
        title={isChat(ticket) ? state : `${state} · Stage: ${stageNameOf(ticket, ticket.stage)}`}
      >
        <span className={`runtime-state-dot runtime-state-${state}`} />
        {/* The stepper and lists say it already; the dot's color carries it here. */}
        <span className="sr-only">{state}</span>
      </span>
      {path && (
        <StatusDetails
          className="runtime-branch"
          label={`Git: ${branch ?? workspaceLabel(path)}`}
          icon={branch ? <GitBranch size={17} /> : <FolderGit2 size={17} />}
          text={branch ?? workspaceLabel(path)}
        >
          <BranchDetails ticketKey={ticket.key} path={path} branch={branch} />
        </StatusDetails>
      )}
    </div>
  );
};

type ModelGroupProps = {
  ticketKey: string;
  agent: Agent;
  catalog: Catalog;
  picks: Picks;
  disabled: boolean;
  unavailable?: Unavailable;
  marks?: ReturnType<typeof useModelMarks>;
};

const ModelGroup = ({
  ticketKey,
  agent,
  catalog,
  picks,
  disabled,
  unavailable,
  marks,
}: ModelGroupProps) => (
  <div
    className="runtime-group runtime-group-model"
    role="group"
    aria-label="Model and usage information"
  >
    <ModelPicker
      key={ticketKey}
      ticketKey={ticketKey}
      models={catalog.data?.models ?? []}
      hidden={catalog.data?.hidden}
      selected={agent.model}
      preferences={catalog.data?.preferences}
      unavailable={unavailable}
      marks={marks}
      isDisabled={disabled}
      onChange={(model) => {
        if (modelKey(model) !== modelKey(agent.model)) picks.model(agent, model);
      }}
    />
    <ThinkingPicker
      levels={agent.model.thinkingLevels}
      value={agent.thinkingLevel}
      isDisabled={
        disabled || !agent.model.thinkingLevels.some((level) => level !== agent.thinkingLevel)
      }
      onChange={(level) => {
        if (level !== agent.thinkingLevel) picks.thinking(agent, level);
      }}
    />
    {agent.model.interactiveOnly && (
      <Suspense fallback={null}>
        <AccessPicker ticketKey={ticketKey} isDisabled={disabled} />
      </Suspense>
    )}
    {agent.model.fast && (
      <FastToggle
        isSelected={agent.fast}
        isDisabled={disabled}
        onChange={(fast) => picks.fast(agent, fast)}
      />
    )}
    <Meters ticketKey={ticketKey} agent={agent} />
  </div>
);

type MetersProps = { ticketKey: string; agent: Agent };

const Meters = ({ ticketKey, agent }: MetersProps) => {
  const context = contextText(agent.context);
  const percent = contextPercent(agent.context);
  const [contextOpen, setContextOpen] = useState(false);

  useCommands([
    { id: 'context', label: 'Show context', icon: Gauge, run: () => setContextOpen(true) },
  ]);

  if (useInComposerChips())
    return (
      <>
        <ContextRing
          ticketKey={ticketKey}
          context={agent.context}
          isOpen={contextOpen}
          onOpenChange={setContextOpen}
        />
        <UsageRing usage={agent.providerUsage} />
      </>
    );

  return (
    <>
      <StatusDetails
        className="runtime-context"
        label={`Context: ${context} used`}
        icon={<Gauge size={17} />}
        text={context}
        color={contextColor(percent)}
        isOpen={contextOpen}
        onOpenChange={setContextOpen}
      >
        <ContextDetails context={agent.context} />
        <ContextBurdenList ticketKey={ticketKey} />
      </StatusDetails>
      <AccountLimits usage={agent.providerUsage} />
    </>
  );
};
