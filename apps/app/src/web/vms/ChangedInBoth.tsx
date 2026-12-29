import { useQuery } from '@tanstack/react-query';
import type { FileInVm, VmProject } from '@visor/shared/projects/project-files';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { bothVersionsOptions, useFilesInVm, useOneVersion } from './project-files';
import './assets/project-files.css';

const WORDS = VM_WORDS.files;

const nameOf = ({ path, worktree }: FileInVm) =>
  worktree
    ? WORDS.inWorktree.replace('{path}', () => path).replace('{worktree}', () => worktree)
    : path;

type OneFileProps = { place: VmProject; file: FileInVm };

const BothVersions: FC<OneFileProps> = ({ place, file }) => {
  const { data, error } = useQuery(bothVersionsOptions(place, file));

  if (error) return <ErrorNotice>{errorText(error)}</ErrorNotice>;

  if (!data) return <Bone width="60%" />;

  return (
    <div className="both-versions">
      <figure>
        <figcaption>{WORDS.here}</figcaption>
        <pre>{data.mine}</pre>
      </figure>
      <figure>
        <figcaption>{WORDS.inVm}</figcaption>
        <pre>{data.theirs}</pre>
      </figure>
    </div>
  );
};

const ChangedFile: FC<OneFileProps> = ({ place, file }) => {
  const keep = useOneVersion(place);
  const [shown, setShown] = useState(false);
  const title = WORDS.both.replace('{path}', () => nameOf(file));

  return (
    <li className="vm-card" aria-label={title}>
      <strong>{title}</strong>
      {shown && <BothVersions place={place} file={file} />}
      <div className="vm-card-actions">
        <Button className="text-button" aria-expanded={shown} onPress={() => setShown(!shown)}>
          {WORDS.see}
        </Button>
        <Button
          className="text-button"
          isDisabled={keep.isPending}
          onPress={() => keep.mutate({ file, whose: 'use-vms' })}
        >
          {WORDS.keepFromVm}
        </Button>
        <Button
          className="text-button"
          isDisabled={keep.isPending}
          onPress={() => keep.mutate({ file, whose: 'use-mine' })}
        >
          {WORDS.keepMine}
        </Button>
      </div>
    </li>
  );
};

export const ChangedInBoth: FC<VmProject> = (place) => {
  const kept = useFilesInVm(place).data?.kept ?? [];

  if (!kept.length) return null;

  return (
    <ul className="vm-cards">
      {kept.map((file) => (
        <ChangedFile key={nameOf(file)} place={place} file={file} />
      ))}
    </ul>
  );
};
