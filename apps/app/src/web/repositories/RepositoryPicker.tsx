/* oxlint-disable react-doctor/only-export-components -- The repository name helper sits beside the picker. */
import { Button } from '@visor/ui/controls';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';

import { useDashboardPart } from '~/web/data/dashboard';

import './assets/repositories.css';

const NONE = 'none';

export const repositoryName = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path;

type RepositoryPickerProps = {
  value?: string;
  onChange: (path: string | undefined) => void;
  allowNone?: boolean;
  isDisabled?: boolean;
};

/** The project a task works in, from the owner's projects. */
export const RepositoryPicker: FC<RepositoryPickerProps> = ({
  value,
  onChange,
  allowNone = false,
  isDisabled = false,
}) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects ?? []);

  return (
    <Select
      className="repository-picker"
      value={value ?? NONE}
      onChange={(key) => onChange(key === NONE || key === null ? undefined : String(key))}
      isDisabled={isDisabled || projects.isPending}
    >
      <Label>Project</Label>
      <Button className="repository-picker-trigger">
        <SelectValue />
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="repository-picker-options">
        <ListBox>
          {allowNone && (
            <ListBoxItem id={NONE} textValue="No project" className="repository-option">
              No project
            </ListBoxItem>
          )}
          {(projects.data ?? []).map((project) => (
            <ListBoxItem
              key={project.path}
              id={project.path}
              textValue={project.name}
              className="repository-option"
            >
              {project.name}
            </ListBoxItem>
          ))}
          {value && !projects.data?.some((project) => project.path === value) && (
            <ListBoxItem id={value} textValue={repositoryName(value)} className="repository-option">
              {repositoryName(value)}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </Select>
  );
};
