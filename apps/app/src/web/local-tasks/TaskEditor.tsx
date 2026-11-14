import { useForm, useSelector } from '@tanstack/react-form';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { LocalTask, LocalTaskInput } from '@visor/shared/tasks/local-tasks';
import { errorText } from '@visor/ui/api';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { draftForm, onDraftSubmit, submitDraft } from '@visor/ui/form';
import { KeyCaption } from '@visor/ui/keys/KeyHint';
import { matchesAction } from '@visor/ui/keys/keymap';
import { X } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  Dialog,
  FieldError,
  Form,
  Heading,
  Label,
  Modal,
  ModalOverlay,
  Radio,
  RadioGroup,
  TextField,
} from 'react-aria-components';

import { RepositoryPicker } from '@/web/repositories/RepositoryPicker';
import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';

import { useLocalTaskActions } from './hooks';
import { CODING_SCOPE, GENERAL_SCOPE } from './scopes';
import '@visor/ui/assets/form-modal.css';

type TaskEditorProps = { task?: LocalTask; onClose: () => void; onSaved?: () => void };

type TaskDraft = Pick<LocalTaskInput, 'title' | 'body' | 'repository' | 'planning'> & {
  images: ImageAttachment[];
};

const useTaskForm = (task: LocalTask | undefined, onClose: () => void, onSaved?: () => void) => {
  // Fixed as the editor opens, so a refetched task doesn't replace what's being typed.
  const [defaultValues] = useState<TaskDraft>(() => ({
    title: task?.title ?? '',
    body: task?.body ?? '',
    images: task?.images ?? [],
    repository: task?.repository,
    planning: task?.planning ?? 'backlog',
  }));

  const actions = useLocalTaskActions(task?.id);

  const form = useForm({
    ...draftForm(defaultValues, (draft) =>
      draft.title.trim() ? undefined : 'Give the task a title.',
    ),
    onSubmit: async ({ value }) => {
      const input = {
        title: value.title.trim(),
        body: value.body,
        ...(value.images.length ? { images: value.images } : {}),
        repository: value.repository,
        planning: value.planning,
      };

      const result = await actions.mutateAsync(
        task
          ? { action: 'edit', input: { ...input, revision: task.revision } }
          : { action: 'create', input },
      );

      if (result) {
        onSaved?.();
        onClose();
      }
    },
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSave = useSelector(form.store, (state) => state.canSubmit);

  return { form, error: actions.error, pending, canSave };
};

type TaskDraftProps = {
  draft: ReturnType<typeof useTaskForm>;
};

const TaskFields: FC<TaskDraftProps> = ({ draft: { form, pending } }) => (
  <div className="form-modal-main">
    <form.Field name="title">
      {(field) => (
        <TextField
          className="field task-editor-title"
          value={field.state.value}
          onChange={field.handleChange}
          isRequired
          isDisabled={pending}
          maxLength={300}
          autoFocus
        >
          <Label>Title</Label>
          <Input placeholder="Summarize the task" />
          <FieldError />
        </TextField>
      )}
    </form.Field>
    <TaskDescription form={form} pending={pending} />
  </div>
);

const TaskDescription: FC<Pick<TaskDraftProps['draft'], 'form' | 'pending'>> = ({
  form,
  pending,
}) => {
  const body = useSelector(form.store, (state) => state.values.body);
  const images = useSelector(form.store, (state) => state.values.images);

  return (
    <LazyMarkdownEditor
      label="Description"
      value={body}
      onChange={(next) => form.setFieldValue('body', next)}
      images={images}
      onImagesChange={(next) => form.setFieldValue('images', next)}
      isDisabled={pending}
      maxLength={30000}
    />
  );
};

const TaskDetails: FC<TaskDraftProps> = ({ draft: { form, pending } }) => (
  <aside className="form-modal-details" aria-label="Task details">
    <form.Field name="repository">
      {(field) => (
        <>
          <div className="field">
            <RepositoryPicker
              value={field.state.value}
              onChange={field.handleChange}
              allowNone
              isDisabled={pending}
            />
          </div>
          <p className="task-scope">{field.state.value ? CODING_SCOPE : GENERAL_SCOPE}</p>
        </>
      )}
    </form.Field>
    <form.Field name="planning">
      {(field) => (
        <RadioGroup
          className="field"
          value={field.state.value}
          onChange={(value) => {
            if (value === 'backlog' || value === 'ready') field.handleChange(value);
          }}
          isDisabled={pending}
        >
          <Label>Planning</Label>
          <div className="segmented">
            <Radio className="segment" value="backlog">
              Backlog
            </Radio>
            <Radio className="segment" value="ready">
              Ready
            </Radio>
          </div>
        </RadioGroup>
      )}
    </form.Field>
  </aside>
);

type TaskEditorFooterProps = {
  pending: boolean;
  canSave: boolean;
  onClose: () => void;
};

const TaskEditorFooter: FC<TaskEditorFooterProps> = ({ pending, canSave, onClose }) => (
  <footer className="task-editor-actions">
    <KeyCaption action="edit.save" text="to save" className="task-editor-hint" />
    <Button className="button button-quiet" onPress={onClose} isDisabled={pending}>
      Cancel
    </Button>
    <Button className="button button-approve" type="submit" isDisabled={!canSave}>
      {pending ? 'Saving...' : 'Save task'}
    </Button>
  </footer>
);

export const TaskEditor: FC<TaskEditorProps> = ({ task, onClose, onSaved }) => {
  const draft = useTaskForm(task, onClose, onSaved);
  const { form, pending, canSave, error } = draft;

  return (
    <ModalOverlay
      className="task-editor-overlay"
      isOpen
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
      isDismissable={!pending}
    >
      <Modal className="task-editor-modal" isKeyboardDismissDisabled={pending}>
        <Dialog className="task-editor">
          <Form onSubmit={onDraftSubmit(form)}>
            <header className="task-editor-header">
              <Heading slot="title">{task ? 'Edit local task' : 'New local task'}</Heading>
              <span>Saving doesn't start work.</span>
              <IconButton label="Close" slot="close" isDisabled={pending}>
                <X size={20} />
              </IconButton>
            </header>
            {/* oxlint-disable-next-line react-doctor/no-static-element-interactions -- A delegated save shortcut (⌘Enter by default) for the fields inside; the div takes no focus itself. */}
            <div
              className="task-editor-body"
              onKeyDown={(event) => {
                if (matchesAction(event, 'edit.save') && form.state.canSubmit) {
                  event.preventDefault();
                  submitDraft(form);
                }
              }}
            >
              <TaskFields draft={draft} />
              <TaskDetails draft={draft} />
            </div>
            {error && <ErrorNotice>{errorText(error)}</ErrorNotice>}
            <TaskEditorFooter pending={pending} canSave={canSave} onClose={onClose} />
          </Form>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
