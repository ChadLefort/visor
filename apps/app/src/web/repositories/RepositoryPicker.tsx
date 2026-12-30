import { repositoryName } from '@visor/shared/projects/project-groups';
import { SelectField } from '@visor/ui/controls/SelectField';
import type { FC } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';

const NONE = 'none';

type RepositoryPickerProps = {
  value?: string;
  onChange: (path: string | undefined) => void;
  allowNone?: boolean;
  isDisabled?: boolean;
};

export const RepositoryPicker: FC<RepositoryPickerProps> = ({
  value,
  onChange,
  allowNone = false,
  isDisabled = false,
}) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects ?? []);
  const listed = projects.data ?? [];
  const unlisted = value && !listed.some((project) => project.path === value);

  return (
    <SelectField
      label="Project"
      items={[
        ...(allowNone ? [{ id: NONE, name: 'No project' }] : []),
        ...listed.map((project) => ({ id: project.path, name: project.name })),
        ...(unlisted ? [{ id: value, name: repositoryName(value) }] : []),
      ]}
      value={value ?? NONE}
      onChange={(path) => onChange(path === NONE ? undefined : path)}
      isDisabled={isDisabled || projects.isPending}
    />
  );
};
