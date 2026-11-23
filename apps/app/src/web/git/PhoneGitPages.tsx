import { useQuery } from '@tanstack/react-query';
import type { GitTarget } from '@visor/shared/git';
import { type FC, useEffect, useEffectEvent, useMemo, useState } from 'react';

import { useServedInPhone } from '@/web/commands/phone-host';
import type { DiffSurface } from '@/web/diff/DiffBrowser';
import { useThemeSync } from '@/web/themes/apply';

import { ChangeView } from './ChangeView';
import { CommitView } from './CommitView';
import { commitQuery, fileDiffQuery, type GitSide } from './git-api';
import { phoneFile, phoneGit } from './phone-git';
import '@/web/diff/assets/phone-changes.css';

type PhoneGitFileProps = {
  target: GitTarget;
  path: string;
  side: GitSide;
  onSide: (side: GitSide) => void;
};

/** One changed file, its hunks to stage, for the iPhone app's Git screens. */
export const PhoneGitFile: FC<PhoneGitFileProps> = ({ target, path, side, onSide }) => {
  const [hosted] = useState(() => phoneGit());
  const diff = useQuery(fileDiffQuery(target, path, side));
  const hunks = diff.data?.hunks.length;

  useServedInPhone(hosted);
  useThemeSync();

  const refresh = useEffectEvent(() => diff.refetch());
  const pickSide = useEffectEvent(onSide);

  useEffect(
    () => hosted.handle({ refresh: () => refresh(), side: (next) => pickSide(next) }),
    [hosted],
  );

  useEffect(() => {
    if (hunks !== undefined) hosted.report({ type: 'gitFile', path, side, hunks });
  }, [hosted, path, side, hunks]);

  return (
    <main className="phone-changes">
      <ChangeView target={target} path={path} side={side} onSide={onSide} hosted />
    </main>
  );
};

type PhoneGitCommitProps = { target: GitTarget; id: string };

/** A commit and its files, for the iPhone app, whose Files sheet picks the file to show. */
export const PhoneGitCommit: FC<PhoneGitCommitProps> = ({ target, id }) => {
  const [hosted] = useState(() => phoneGit());
  const [active, setActive] = useState<string>();
  const commit = useQuery(commitQuery(target, id));
  const files = commit.data?.files;

  useServedInPhone(hosted);
  useThemeSync();

  const { refetch } = commit;

  // The app's Files sheet is the only file list: it picks the file, and hears which one shows.
  const surface = useMemo<DiffSurface>(
    () => ({
      pick: setActive,
      handle: ({ showFile }) => hosted.handle({ refresh: () => refetch(), showFile }),
    }),
    [hosted, refetch],
  );

  useEffect(() => {
    if (files) hosted.report({ type: 'commit', id, files: files.map(phoneFile), active });
  }, [hosted, id, files, active]);

  return (
    <main className="phone-changes">
      <CommitView target={target} id={id} surface={surface} />
    </main>
  );
};
