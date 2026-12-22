import { useQuery } from '@tanstack/react-query';
import type { GitTarget } from '@visor/shared/git/git';
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import type { FC } from 'react';

import type { GitLayout } from '~/web/code/phone-protocol';
import type { DiffSurface } from '~/web/diff/DiffBrowser';
import { useServedInPhone } from '~/web/phone-host/phone-host';
import { useThemeSync } from '~/web/themes/apply';

import { ChangeView } from './ChangeView';
import { CommitView } from './CommitView';
import { commitQuery, fileDiffQuery } from './git-api';
import type { GitSide } from './git-api';
import { phoneFile, phoneGit } from './phone-git';
import '~/web/diff/assets/phone-changes.css';

type PhoneGitFileProps = {
  target: GitTarget;
  path: string;
  side: GitSide;
  onSide: (side: GitSide) => void;
};

export const PhoneGitFile: FC<PhoneGitFileProps> = ({ target, path, side, onSide }) => {
  const [hosted] = useState(() => phoneGit());
  const [layout, setLayout] = useState<GitLayout>('unified');
  const diff = useQuery(fileDiffQuery(target, path, side));
  const hunks = diff.data?.hunks.length;

  useServedInPhone(hosted);
  useThemeSync();

  const refresh = useEffectEvent(() => diff.refetch());
  const pickSide = useEffectEvent(onSide);

  useEffect(
    () =>
      hosted.handle({
        refresh: () => refresh(),
        side: (next) => pickSide(next),
        layout: setLayout,
      }),
    [hosted],
  );

  useEffect(() => {
    if (hunks !== undefined) hosted.report({ type: 'gitFile', path, side, hunks });
  }, [hosted, path, side, hunks]);

  return (
    <main className="phone-changes">
      <ChangeView target={target} path={path} side={side} onSide={onSide} hosted={{ layout }} />
    </main>
  );
};

type PhoneGitCommitProps = { target: GitTarget; id: string };

export const PhoneGitCommit: FC<PhoneGitCommitProps> = ({ target, id }) => {
  const [hosted] = useState(() => phoneGit());
  const [active, setActive] = useState<string>();
  const commit = useQuery(commitQuery(target, id));
  const files = commit.data?.files;

  useServedInPhone(hosted);
  useThemeSync();

  const { refetch } = commit;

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
