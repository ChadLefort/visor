import { TextAttributes } from '@opentui/core';
import { usePaneFocused } from '@visor/cli-shared/app/focus';
import { usePane } from '@visor/cli-shared/app/pane';
import { formatDuration } from '@visor/cli-shared/cli/history';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { Spinner } from '@visor/cli-shared/components/Spinner';
import type { DevWorktree, Stage } from '@visor/cli-shared/features/dev-containers/dev-containers';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import type { Failure } from '@visor/cli-shared/managed/containers/failure';
import { isBackKey } from '@visor/cli-shared/navigation/keyboard';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ManagedEndpoint } from '@visor/shared/cli/managed-services';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

type Hint = { key: string; label: string };

export const Screen = ({ hints, children }: { hints: Hint[]; children: ReactNode }) => (
  <box flexDirection="column" flexGrow={1} justifyContent="space-between">
    <box flexDirection="column" gap={1}>
      {children}
    </box>
    <KeyHint hints={hints} />
  </box>
);

export const useRetryKeys = (onRetry: () => void, onBack: () => void) =>
  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (event.name === 'r') onRetry();

    if (isBackKey(event.name)) onBack();
  });

const statusOf = (hex: CliColors, worktree: DevWorktree): { label: string; color: string } => {
  if (worktree.mode === 'host') return { label: 'on the host', color: hex.warn };

  if (worktree.mode === 'vm') return { label: 'in a VM', color: hex.warn };

  if (worktree.mode === 'new') return { label: 'not set up', color: hex.muted };

  if (worktree.error) return { label: 'status unknown', color: hex.error };

  return worktree.status?.running
    ? { label: 'running', color: hex.primary }
    : { label: 'stopped', color: hex.muted };
};

// The longest status, so the ports line up after any of them.
const STATUS_WIDTH = 'status unknown'.length;

export const WorktreeOption = ({
  worktree,
  nameWidth,
  focused,
}: {
  worktree: DevWorktree;
  nameWidth: number;
  focused: boolean;
}) => {
  const hex = useHex();

  const active = usePaneFocused();
  const lit = focused && active;
  const status = statusOf(hex, worktree);

  return (
    <text wrapMode="none" truncate>
      <span fg={lit ? hex.primary : hex.text} attributes={TextAttributes.BOLD}>
        {worktree.name.padEnd(nameWidth)}
      </span>
      <span fg={status.color}>{`  ${status.label.padEnd(STATUS_WIDTH)}`}</span>
      {worktree.status?.services.map((endpoint) => (
        <span key={endpoint.service}>
          <span fg={hex.secondary}>{`  ${endpoint.service}`}</span>
          <span fg={hex.blue}>{` :${endpoint.port}`}</span>
        </span>
      ))}
    </text>
  );
};

export const Endpoints = ({ services }: { services: ManagedEndpoint[] }) => {
  const hex = useHex();

  const width = Math.max(...services.map(({ service }) => service.length));
  const originWidth = Math.max(...services.map(({ origin }) => origin.length));

  return (
    <box flexDirection="column">
      {services.map((endpoint) => (
        <text key={endpoint.service} wrapMode="none" truncate>
          <span fg={hex.secondary}>{endpoint.service.padEnd(width + 2)}</span>
          <span fg={hex.blue}>{endpoint.origin.padEnd(originWidth)}</span>
          <span fg={hex.muted}>{`  :${endpoint.port}`}</span>
        </text>
      ))}
    </box>
  );
};

const STAGE_LABELS: Record<Stage, string> = {
  branch: 'Create the branch',
  prepare: 'Set up the worktree for a container',
  start: 'Start the dev container',
  stop: 'Stop the dev container',
  remove: 'Remove the dev container',
};

const Elapsed = ({ since }: { since: number }) => {
  const hex = useHex();

  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, []);

  return <text fg={hex.muted}>{`${formatDuration(Math.max(0, now - since))} so far`}</text>;
};

export const Progress = ({
  stages,
  stage,
  startedAt,
}: {
  stages: Stage[];
  stage?: Stage;
  startedAt: number;
}) => {
  const hex = useHex();

  const current = stage ? stages.indexOf(stage) : 0;

  return (
    <box flexDirection="column" gap={1}>
      <box flexDirection="column">
        {stages.map((item, index) =>
          index === current ? (
            <Spinner key={item} label={`${STAGE_LABELS[item]}...`} />
          ) : (
            <text key={item} fg={index < current ? hex.success : hex.muted}>
              {`${index < current ? icons.checkmark : icons.circle} ${STAGE_LABELS[item]}`}
            </text>
          ),
        )}
      </box>
      <Elapsed since={startedAt} />
      {stages.includes('prepare') && (
        <text fg={hex.muted}>
          A first start builds the image and installs packages, so it can take a few minutes.
        </text>
      )}
    </box>
  );
};

// The message, a heading, a blank row and the full log's path, beside the title and keys.
const FAILURE_CHROME = 8;

export const FailureDetails = ({ failure }: { failure: Failure }) => {
  const hex = useHex();

  const rows = Math.max(3, usePane().height - FAILURE_CHROME);

  return (
    <box flexDirection="column" gap={1}>
      <text fg={hex.error} attributes={TextAttributes.BOLD}>
        {`${icons.error} ${failure.message}`}
      </text>
      {failure.tail.length > 0 && (
        <box flexDirection="column">
          <text fg={hex.secondary} attributes={TextAttributes.BOLD}>
            Last output
          </text>
          {failure.tail.slice(-rows).map((line, index) => (
            <text key={`${index}:${line}`} fg={hex.muted} wrapMode="none" truncate>
              {`  ${line}`}
            </text>
          ))}
        </box>
      )}
      {failure.log && <text fg={hex.muted}>{`Full output: ${failure.log}`}</text>}
    </box>
  );
};
