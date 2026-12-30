import type { ProjectFileList } from '@visor/shared/projects/project-files';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { errorText } from '@visor/ui/api';
import { Checkbox } from '@visor/ui/controls/Checkbox';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Bone } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';
import { CheckboxGroup, Label, Text } from 'react-aria-components';

import './assets/project-files.css';

const WORDS = VM_WORDS.files;

type FilePickerProps = {
  list: ProjectFileList | undefined;
  error?: unknown;
  onRetry: () => void;
  value: readonly string[];
  onChange: (paths: string[]) => void;
  isDisabled?: boolean;
};

export const FilePicker: FC<FilePickerProps> = ({
  list,
  error,
  onRetry,
  value,
  onChange,
  isDisabled,
}) => {
  if (!list) {
    return error ? (
      <ErrorNotice retry={onRetry}>{errorText(error)}</ErrorNotice>
    ) : (
      <Bone width="60%" />
    );
  }

  if (!list.files.length) return <p className="project-files-note">{WORDS.none}</p>;

  return (
    <CheckboxGroup
      className="field project-files"
      value={[...value]}
      onChange={onChange}
      isDisabled={isDisabled}
    >
      <Label>{WORDS.title}</Label>
      <Text slot="description">
        {WORDS.note}
        {list.more && ` ${WORDS.more}`}
      </Text>
      <div className="project-files-list">
        {list.files.map(({ path, production }) => (
          <Checkbox key={path} value={path}>
            <span className="vm-choice">
              <span className="mono">{path}</span>
              {production && <small>{WORDS.production}</small>}
            </span>
          </Checkbox>
        ))}
      </div>
    </CheckboxGroup>
  );
};
