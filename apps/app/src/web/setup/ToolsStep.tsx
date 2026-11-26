import type { LinkedTool, ToolCheck } from '@visor/shared/setup';
import { Button, IconButton } from '@visor/ui/controls';
import { Loading } from '@visor/ui/ui';
import { copyText } from '@visor/ui/useCopy';
import {
  CircleAlert,
  CircleCheck,
  CircleMinus,
  CircleX,
  Copy,
  RefreshCw,
  TerminalSquare,
} from 'lucide-react';
import type { FC } from 'react';
import { Meter } from 'react-aria-components';

import { useCopilotServer } from '@/web/settings/editor/copilot-server';
import { CopilotDownload } from '@/web/settings/editor/CopilotDownload';
import { mutateWithRetry } from '@/web/shared/mutate-with-retry';
import { QueryErrorNotice } from '@/web/shared/QueryErrorNotice';

import { useLinkTool, useToolChecks } from './api';
import { neededTools, OPTIONAL_TOOLS } from './tools';

const LABELS: Record<ToolCheck['tool'], { name: string; purpose: string }> = {
  git: { name: 'Git', purpose: 'Branches and worktrees.' },
  gh: { name: 'GitHub CLI', purpose: 'Pull requests, checks and reviews.' },
  jira: { name: 'Jira CLI', purpose: 'Reading tickets and moving them at Publish.' },
  visor: { name: 'visor', purpose: 'Worktrees, dependencies and dev servers.' },
};

const statusOf = (check: ToolCheck) => {
  // Nothing is wrong without an optional tool, so it never shows as a problem.
  if (!check.installed && OPTIONAL_TOOLS[check.tool])
    return { icon: CircleMinus, tone: 'optional', badge: '', text: 'Not installed' };

  if (!check.installed)
    return { icon: CircleX, tone: 'missing', badge: 'badge-danger', text: 'Not installed' };

  if (check.signedIn === false)
    return { icon: CircleAlert, tone: 'signed-out', badge: 'badge-warning', text: 'Signed out' };

  return {
    icon: CircleCheck,
    tone: 'ready',
    badge: 'badge-accent',
    text: check.bundled ? 'From the app' : 'Ready',
  };
};

type LinkProps = {
  tool: ToolCheck['tool'];
  busy: boolean;
  onLink: (tool: ToolCheck['tool']) => void;
};

// Visor runs the app's copy on its own; a link puts it in the owner's terminal too.
const LinkTool: FC<LinkProps> = ({ tool, busy, onLink }) => (
  <div className="setup-command">
    <Button className="button button-quiet" isDisabled={busy} onPress={() => onLink(tool)}>
      <TerminalSquare size={16} aria-hidden="true" />
      Use in Terminal too
    </Button>
    <span className="setup-muted">Links it into ~/.local/bin.</span>
  </div>
);

// The row loses its button once linked, so what happened shows above the list.
const Linked: FC<{ linked: LinkedTool }> = ({ linked }) => (
  <div className="setup-login" role="status">
    <p className="setup-success">
      <CircleCheck size={16} aria-hidden="true" /> Linked {linked.path}.
    </p>
    {linked.addToPath ? (
      <>
        <p>
          Terminal doesn't look in ~/.local/bin yet. Add this line to {linked.addToPath.profile},
          then open a new Terminal window:
        </p>
        <div className="setup-command">
          <code>{linked.addToPath.line}</code>
          <IconButton label="Copy line" onPress={() => void copyText(linked.addToPath?.line ?? '')}>
            <Copy size={14} />
          </IconButton>
        </div>
      </>
    ) : (
      <p className="setup-muted">Open a new Terminal window to use it.</p>
    )}
  </div>
);

type ToolRowProps = { check: ToolCheck; linking: boolean; onLink: LinkProps['onLink'] };

const ToolRow: FC<ToolRowProps> = ({ check, linking, onLink }) => {
  const status = statusOf(check);
  const Icon = status.icon;
  const label = LABELS[check.tool];

  return (
    <li className="setup-row" data-tone={status.tone}>
      <Icon size={20} aria-hidden="true" />
      <div className="setup-row-text">
        <span className="setup-row-title">
          <strong>{label.name}</strong>
          {check.version && <span className="setup-row-version">{check.version}</span>}
        </span>
        <span className="setup-muted">{label.purpose}</span>
        {OPTIONAL_TOOLS[check.tool] && (
          <span className="setup-muted">{OPTIONAL_TOOLS[check.tool]}</span>
        )}
        {check.linkable && <LinkTool tool={check.tool} busy={linking} onLink={onLink} />}
        {check.fix && (
          <div className="setup-command">
            <code>{check.fix}</code>
            <IconButton label="Copy command" onPress={() => void copyText(check.fix ?? '')}>
              <Copy size={14} />
            </IconButton>
          </div>
        )}
      </div>
      <span className={status.badge ? `badge ${status.badge}` : 'badge'}>{status.text}</span>
    </li>
  );
};

const CopilotRow: FC = () => {
  const state = useCopilotServer().data?.state;

  if (!state || state === 'unsupported') return null;

  const ready = state === 'ready';
  const downloading = state === 'downloading';
  const Icon = ready ? CircleCheck : CircleMinus;

  return (
    <li className="setup-row" data-tone={ready ? 'ready' : 'optional'}>
      <Icon size={20} aria-hidden="true" />
      <div className="setup-row-text">
        <span className="setup-row-title">
          <strong>GitHub Copilot</strong>
        </span>
        <span className="setup-muted">Suggestions as you type in the editor.</span>
        <span className="setup-muted">
          Optional. Uses the Copilot sign-in this machine already has, and sends what you type to
          GitHub.
        </span>
        {!ready && <CopilotDownload />}
      </div>
      <span className={ready ? 'badge badge-accent' : 'badge'}>
        {ready ? 'Ready' : downloading ? 'Downloading' : 'Not downloaded'}
      </span>
    </li>
  );
};

/** Whether the command-line tools Visor works through are installed and signed in. */
export const ToolsStep: FC = () => {
  const tools = useToolChecks();
  const link = useLinkTool();

  // Linking again only replaces the link, so a failed one offers Try again.
  const linkTool = (tool: ToolCheck['tool']) =>
    mutateWithRetry(link.mutate, tool, `Couldn't link ${LABELS[tool].name} into ~/.local/bin`);

  const { ready: done, total } = neededTools(tools.data ?? []);

  return (
    <>
      <div className="setup-summary-bar">
        <Meter
          className="setup-meter"
          aria-label="Ready tools"
          value={done}
          minValue={0}
          maxValue={total || 1}
          valueLabel={tools.data ? `${done} of ${total} needed ready` : 'Checking'}
        >
          {({ percentage }) => <span style={{ width: total ? `${percentage}%` : 0 }} />}
        </Meter>
        <span role="status">
          {tools.data ? `${done} of ${total} needed ready` : 'Checking…'}
          {tools.data && done < total && (
            <span className="setup-muted"> · run a command below, then check again</span>
          )}
        </span>
        <Button
          className="button button-quiet"
          onPress={() => void tools.refetch()}
          isDisabled={tools.isFetching}
        >
          <RefreshCw
            size={16}
            aria-hidden="true"
            className={tools.isFetching ? 'spin' : undefined}
          />
          Check again
        </Button>
      </div>
      {tools.isPending && <Loading label="Checking tools" rows={4} />}
      {tools.error && <QueryErrorNotice query={tools} />}
      {link.data && <Linked linked={link.data} />}
      {tools.data && (
        <ul className="setup-rows">
          {tools.data.map((check) => (
            <ToolRow key={check.tool} check={check} linking={link.isPending} onLink={linkTool} />
          ))}
          <CopilotRow />
        </ul>
      )}
    </>
  );
};
