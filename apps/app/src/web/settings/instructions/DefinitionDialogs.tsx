import { useForm, useSelector } from '@tanstack/react-form';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import type { CouncilFile } from '@visor/shared/council-files';
import { DEFINITION_NAME } from '@visor/shared/definition-name';
import { SUBAGENT_NAME_ERROR, type SubagentFile } from '@visor/shared/subagent-files';
import { call } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Input } from '@visor/ui/controls';
import { draftForm, draftProblem } from '@visor/ui/form';
import { FormModal } from '@visor/ui/FormModal';
import type { FC } from 'react';
import { Label, Text, TextField } from 'react-aria-components';

import { councilFilesApi, refreshCouncils, refreshSubagents, subagentFilesApi } from './data';
import type { DefinitionFile, DefinitionKind } from './kinds';

const nameProblem = (value: { name: string }, saved: { name: string }) => {
  const name = value.name.trim();

  if (!name || name === saved.name) return 'Enter a name.';

  return DEFINITION_NAME.test(name) ? undefined : SUBAGENT_NAME_ERROR;
};

type NameModalProps<F> = {
  title: string;
  saveLabel: string;
  initial: string;
  /** Where the file goes, under the field. */
  note: string;
  save: (name: string) => Promise<F>;
  /** The lists that change once it's saved. */
  refresh: (client: QueryClient) => Promise<unknown>;
  onSaved: (file: F) => void;
  onClose: () => void;
};

const NameModal = <F,>({
  title,
  saveLabel,
  initial,
  note,
  save,
  refresh,
  onSaved,
  onClose,
}: NameModalProps<F>) => {
  const client = useQueryClient();

  const action = useMutation({
    mutationFn: save,
    onSuccess: async (file) => {
      await refresh(client);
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

type NewDefinitionProps<F> = {
  project?: string;
  /** Visor's folder for this scope, where a new file goes. */
  folder: string;
  onClose: () => void;
  onCreated: (file: F) => void;
};

/** Names a new definition, which starts from a short template in Visor's folder. */
export const NewSubagent: FC<NewDefinitionProps<SubagentFile>> = ({
  project,
  folder,
  onClose,
  onCreated,
}) => (
  <NameModal
    title="New subagent"
    saveLabel="Add subagent"
    initial=""
    note={`Its file goes in ${folder}.`}
    refresh={refreshSubagents}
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

/** Names a new council, which starts from a template that runs as it is, in Visor's folder. */
export const NewCouncil: FC<NewDefinitionProps<CouncilFile>> = ({
  project,
  folder,
  onClose,
  onCreated,
}) => (
  <NameModal
    title="New council"
    saveLabel="Add council"
    initial=""
    note={`Its file goes in ${folder}.`}
    refresh={refreshCouncils}
    onClose={onClose}
    onSaved={onCreated}
    save={(name) =>
      call(councilFilesApi['council-files'].create.$post({ json: { project, name } }))
    }
  />
);

type Looked<L> = DefinitionFile & { look?: L };

type RenameDefinitionProps<F extends Looked<L>, L> = {
  kind: DefinitionKind<F, L>;
  file: F;
  project?: string;
  onClose: () => void;
  onRenamed: (file: F) => void;
};

export const RenameDefinition = <F extends Looked<L>, L>({
  kind,
  file,
  project,
  onClose,
  onRenamed,
}: RenameDefinitionProps<F, L>) => (
  <NameModal
    title={`Rename ${file.name}`}
    saveLabel="Rename"
    initial={file.name}
    note={kind.renameNote}
    refresh={kind.refresh}
    onClose={onClose}
    onSaved={onRenamed}
    save={(to) => kind.rename(file, project, to)}
  />
);

type DeleteDefinitionProps<F extends Looked<L>, L> = {
  kind: DefinitionKind<F, L>;
  file: F;
  project?: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
};

export const DeleteDefinition = <F extends Looked<L>, L>({
  kind,
  file,
  project,
  isOpen,
  onOpenChange,
  onDeleted,
}: DeleteDefinitionProps<F, L>) => {
  const client = useQueryClient();

  const remove = useMutation({
    mutationFn: () => kind.remove(file, project),
    onSuccess: async () => {
      await kind.refresh(client);
      onDeleted();
    },
  });

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Delete ${file.name}?`}
      confirmLabel={`Delete ${kind.noun}`}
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
