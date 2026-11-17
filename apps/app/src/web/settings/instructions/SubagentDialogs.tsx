import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  SUBAGENT_NAME,
  SUBAGENT_NAME_ERROR,
  type SubagentFile,
} from '@visor/shared/subagent-files';
import { call } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Input } from '@visor/ui/controls';
import { draftForm, draftProblem } from '@visor/ui/form';
import { FormModal } from '@visor/ui/FormModal';
import type { FC } from 'react';
import { Label, Text, TextField } from 'react-aria-components';

import { refreshSubagents, subagentFilesApi } from './data';

const useRefreshSubagents = () => {
  const client = useQueryClient();

  return () => refreshSubagents(client);
};

const nameProblem = (value: { name: string }, saved: { name: string }) => {
  const name = value.name.trim();

  if (!name || name === saved.name) return 'Enter a name.';

  return SUBAGENT_NAME.test(name) ? undefined : SUBAGENT_NAME_ERROR;
};

type NameModalProps = {
  title: string;
  saveLabel: string;
  initial: string;
  /** Where the file goes, under the field. */
  note: string;
  save: (name: string) => Promise<SubagentFile>;
  onSaved: (file: SubagentFile) => void;
  onClose: () => void;
};

const NameModal: FC<NameModalProps> = ({
  title,
  saveLabel,
  initial,
  note,
  save,
  onSaved,
  onClose,
}) => {
  const refresh = useRefreshSubagents();

  const action = useMutation({
    retry: false,
    mutationFn: save,
    onSuccess: async (file) => {
      await refresh();
      onSaved(file);
    },
  });

  const form = useForm({
    ...draftForm({ name: initial }, nameProblem),
    onSubmit: ({ value }) => action.mutateAsync(value.name.trim()),
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSave = useSelector(form.store, (state) => state.canSubmit);

  const problem = useSelector(form.store, (state) =>
    draftProblem(state, nameProblem(state.values, { name: initial })),
  );

  return (
    <FormModal
      title={title}
      form={form}
      pending={pending}
      canSave={canSave}
      saveLabel={saveLabel}
      error={action.error}
      problem={problem}
      onClose={onClose}
    >
      <form.Field name="name">
        {(field) => (
          <TextField
            className="field field-mono"
            value={field.state.value}
            onChange={field.handleChange}
            maxLength={80}
            isDisabled={pending}
            autoFocus
          >
            <Label>Name</Label>
            <Input vim={false} />
            <Text slot="description">{note}</Text>
          </TextField>
        )}
      </form.Field>
    </FormModal>
  );
};

const template = (name: string) =>
  `---\ndescription: What ${name} is for, so agents know when to start it.\n---\n\nHow ${name} should work.\n`;

type NewSubagentProps = {
  project?: string;
  /** Visor's folder for this scope, where a new definition goes. */
  folder: string;
  onClose: () => void;
  onCreated: (file: SubagentFile) => void;
};

/** Names a new definition, which starts from a short template in Visor's folder. */
export const NewSubagent: FC<NewSubagentProps> = ({ project, folder, onClose, onCreated }) => (
  <NameModal
    title="New subagent"
    saveLabel="Add subagent"
    initial=""
    note={`Its file goes in ${folder}.`}
    onClose={onClose}
    onSaved={onCreated}
    save={(name) =>
      call(
        subagentFilesApi['subagent-files'].create.$post({
          json: { project, folder: 'visor', name, text: template(name) },
        }),
      )
    }
  />
);

type RenameSubagentProps = {
  file: SubagentFile;
  project?: string;
  onClose: () => void;
  onRenamed: (file: SubagentFile) => void;
};

export const RenameSubagent: FC<RenameSubagentProps> = ({ file, project, onClose, onRenamed }) => (
  <NameModal
    title={`Rename ${file.name}`}
    saveLabel="Rename"
    initial={file.name}
    note="Conversations mention it by this name."
    onClose={onClose}
    onSaved={onRenamed}
    save={(to) =>
      call(
        subagentFilesApi['subagent-files'].rename.$post({
          json: { project, folder: file.folder, name: file.name, to },
        }),
      )
    }
  />
);

type DeleteSubagentProps = {
  file: SubagentFile;
  project?: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
};

export const DeleteSubagent: FC<DeleteSubagentProps> = ({
  file,
  project,
  isOpen,
  onOpenChange,
  onDeleted,
}) => {
  const refresh = useRefreshSubagents();

  const remove = useMutation({
    retry: false,
    mutationFn: () =>
      call(
        subagentFilesApi['subagent-files'].remove.$post({
          json: { project, folder: file.folder, name: file.name },
        }),
      ),
    onSuccess: async () => {
      await refresh();
      onDeleted();
    },
  });

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Delete ${file.name}?`}
      confirmLabel="Delete subagent"
      pendingLabel="Deleting…"
      pending={remove.isPending}
      error={remove.error}
      onConfirm={() => remove.mutate()}
    >
      {file.target ? (
        <p>
          The link at <code>{file.path}</code> is removed. The file it points to,{' '}
          <code>{file.target}</code>, stays.
        </p>
      ) : (
        <p>
          <code>{file.path}</code> is deleted, and can't be brought back from here.
        </p>
      )}
      {file.replaces && <p>The {file.name} from the folder below applies again once it's gone.</p>}
    </ConfirmDialog>
  );
};
