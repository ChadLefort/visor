import { useQuery } from '@tanstack/react-query';
import { formatDuration } from '@visor/cli-shared/cli/history';
import { Spinner } from '@visor/cli-shared/components/Spinner';
import type { BranchPull } from '@visor/cli-shared/features/github/api';
import { mergeableColor } from '@visor/cli-shared/features/github/status';
import type { RoutedWorktree, ServiceRoute } from '@visor/cli-shared/features/worktrees/overview';
import { useWorktreeQueries } from '@visor/cli-shared/features/worktrees/queries';
import { useNow } from '@visor/cli-shared/hooks/useNow';
import { OutputText } from '@visor/cli-shared/page/Output';
import { Says } from '@visor/cli-shared/page/Says';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { runtimeLabel } from '@visor/shared/chats/ticket';

import type { Run } from './useRuns';
import { counted } from './words';

const OPEN_WORDS: Record<BranchPull['mergeable'], string> = {
  mergeable: 'Can merge',
  conflicting: 'Conflicts',
  unknown: 'Open',
};

const pullLook = (hex: CliColors, { state, mergeable }: BranchPull) => {
  if (state === 'merged') return { word: 'Merged', color: hex.purple };

  if (state === 'closed') return { word: 'Closed', color: hex.error };

  return { word: OPEN_WORDS[mergeable], color: mergeableColor(hex, mergeable) };
};

export const PullWord = ({ pull }: { pull: BranchPull }) => {
  const hex = useHex();
  const { word, color } = pullLook(hex, pull);

  return <text fg={color}>{word}</text>;
};

export const ServicesUp = ({ count }: { count: number }) => {
  const hex = useHex();

  return count > 0 && <text fg={hex.success}>{`${counted(count, 'service')} up`}</text>;
};

export const RunProgress = ({ doing, since }: { doing: string; since: number }) => {
  const now = useNow(true);

  return <Spinner label={`${doing}  ${formatDuration(now - since)}`} />;
};

const placeLabel = ({ mode, unfinished }: RoutedWorktree) => {
  if (unfinished) return 'VM not ready';

  return mode === 'new' ? 'Not set up yet' : runtimeLabel(mode);
};

type WorktreeStateProps = { worktree: RoutedWorktree; run?: Run; pull?: BranchPull };

export const WorktreeState = ({ worktree, run, pull }: WorktreeStateProps) => {
  const hex = useHex();
  const up = worktree.services.filter(({ server }) => server).length;

  if (run?.doing) return <RunProgress doing={run.doing} since={run.since} />;

  return (
    <>
      {worktree.mode === 'vm' && (
        <text fg={worktree.unfinished ? hex.warn : hex.secondary}>{placeLabel(worktree)}</text>
      )}
      {pull && <PullWord pull={pull} />}
      {run?.failure && <text fg={hex.error}>Didn't work</text>}
      {worktree.error && <text fg={hex.error}>Status unknown</text>}
      <ServicesUp count={up} />
    </>
  );
};

const changesText = (count: number) =>
  count ? `${counted(count, 'file')} not committed` : 'Everything committed';

export const WorktreeFacts = ({ worktree }: { worktree: RoutedWorktree }) => {
  const { path, error, ownCopy } = worktree;
  const uncommitted = useQuery({ ...useWorktreeQueries().uncommitted(path), enabled: !ownCopy });

  const changes =
    uncommitted.data === undefined ? uncommitted.error?.message : changesText(uncommitted.data);

  const facts = [placeLabel(worktree), ownCopy ? 'Works on its own copy' : changes];

  return (
    <box flexDirection="column">
      <Says text={facts.filter(Boolean).join(' · ')} />
      <Says text={path} />
      {error && <Says text={error} failed />}
    </box>
  );
};

type ServiceStateProps = { service: ServiceRoute; port?: number };

export const ServiceState = ({ service: { server }, port }: ServiceStateProps) => {
  const hex = useHex();

  if (!server) return <text fg={hex.muted}>Stopped</text>;

  return <text fg={hex.success}>{server === 'terminal' ? 'In a terminal' : `Port ${port}`}</text>;
};

type ServiceLogProps = { path: string; service: string };

export const ServiceLog = ({ path, service }: ServiceLogProps) => {
  const { data, error } = useQuery(useWorktreeQueries().log(path, service));

  if (error) return <Says text={error.message} failed />;

  if (data === undefined) return <Says text="Reading its output..." />;

  return data.trim() ? <OutputText text={data} /> : <Says text="It hasn't printed anything." />;
};
