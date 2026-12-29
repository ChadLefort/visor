import { useQuery } from '@tanstack/react-query';
import { pickedFiles } from '@visor/shared/projects/project-files';
import { vmsSharing } from '@visor/shared/vms/vm-holds';
import type { FC } from 'react';

import { FilePicker } from './FilePicker';
import { useKnownVms } from './hooks';
import { projectFilesOptions } from './project-files';

type ProjectFilesFieldProps = {
  path: string;
  vm: string;
  value: string[] | undefined;
  onChange: (files: string[]) => void;
  disabled: boolean;
};

export const ProjectFilesField: FC<ProjectFilesFieldProps> = ({
  path,
  vm,
  value,
  onChange,
  disabled,
}) => {
  const vms = useKnownVms();
  const shared = !vms || vmsSharing(vms, path).some(({ folder }) => folder === vm);
  const list = useQuery({ ...projectFilesOptions(path), enabled: !shared });

  if (shared) return null;

  return (
    <FilePicker
      list={list.data}
      error={list.error}
      onRetry={() => void list.refetch()}
      value={value ?? (list.data ? pickedFiles(list.data) : [])}
      onChange={onChange}
      isDisabled={disabled}
    />
  );
};
