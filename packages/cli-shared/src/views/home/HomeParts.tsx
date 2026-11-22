import { basename } from 'node:path';

import { TextAttributes } from '@opentui/core';
import type { ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { windowLabel } from '@visor/shared/models/usage-labels';
import type { ReactNode } from 'react';

import { ProgressBar } from '../ai-usage/ProgressBar';
import { getProviderStatusMessage } from '../ai-usage/provider-status';
import { providerStyle } from '../ai-usage/provider-style';
import { getVisibleUsageLimits } from '../ai-usage/usage-limits';
import type { RunningWorktree } from './home-data';

type HomeSectionProps = {
  icon: string;
  color: string;
  title: string;
  /** Blank rows between the section's rows. */
  gap?: number;
  children: ReactNode;
};

// Every section title gets a blank row under it, as `Header` does in a view's gap.
export const HomeSection = ({ icon, color, title, gap, children }: HomeSectionProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column" flexShrink={0} gap={1}>
      <text>
        <span fg={color}>{icon}</span>
        <span fg={hex.text} attributes={TextAttributes.BOLD}>{`  ${title}`}</span>
      </text>
      <box flexDirection="column" paddingLeft={2} gap={gap}>
        {children}
      </box>
    </box>
  );
};

export const Note = ({ children, color }: { children: string; color?: string }) => {
  const hex = useHex();

  return (
    <text fg={color ?? hex.muted} wrapMode="none" truncate>
      {children}
    </text>
  );
};

// A dev container's stack shows Docker's whale where a host worktree has a dot.
export const WorktreeRow = ({ worktree }: { worktree: RunningWorktree }) => {
  const hex = useHex();

  return (
    <box flexDirection="row" gap={1}>
      <text flexShrink={0} width={2} fg={worktree.container ? hex.info : hex.primary}>
        {worktree.container ? icons.docker : '●'}
      </text>
      <text
        flexShrink={0}
        width={24}
        wrapMode="none"
        truncate
        fg={hex.text}
        attributes={TextAttributes.BOLD}
      >
        {basename(worktree.workspace)}
      </text>
      <text flexGrow={1} wrapMode="none">
        {[...worktree.services, ...(worktree.phone ?? [])].map((endpoint) => (
          <span key={`${endpoint.service}:${endpoint.port}`}>
            <span fg={hex.secondary}>{endpoint.service}</span>
            <span fg={hex.blue}>{` :${endpoint.port}  `}</span>
          </span>
        ))}
      </text>
    </box>
  );
};

// The fullest window, which runs out first.
const fullestLimit = (result: ProviderResult) =>
  getVisibleUsageLimits(result, false)
    .flatMap((limit) => (limit.percentage === null ? [] : [{ ...limit, used: limit.percentage }]))
    .sort((a, b) => b.used - a.used)[0];

export const UsageRow = ({ result }: { result: ProviderResult }) => {
  const hex = useHex();

  const style = providerStyle(result.family);
  const limit = fullestLimit(result);
  const message = getProviderStatusMessage(hex, result);

  return (
    <box flexDirection="row" gap={1}>
      <text flexShrink={0} width={2} fg={style.color}>
        {style.icon}
      </text>
      <text flexShrink={0} width={15} wrapMode="none" truncate fg={hex.text}>
        {result.name}
      </text>
      {limit ? <ProgressBar percentage={limit.used} width={16} /> : null}
      <text flexGrow={1} wrapMode="none" fg={message?.color ?? hex.muted}>
        {limit ? windowLabel(limit.label) : (message?.text ?? '')}
      </text>
    </box>
  );
};
