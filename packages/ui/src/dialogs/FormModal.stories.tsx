import type { Meta, StoryObj } from '@storybook/react-vite';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, Label, TextArea, TextField } from 'react-aria-components';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { Input } from '../controls/controls';
import { FormModal } from './FormModal';

type DemoArgs = {
  title: string;
  pending: boolean;
  error?: unknown;
  problem?: string;
  withDelete?: boolean;
  initialName?: string;
};

type TaskFieldsProps = {
  name: string;
  notes: string;
  onNameChange: (value: string) => void;
  onNotesChange: (value: string) => void;
};

const TaskFields = ({ name, notes, onNameChange, onNotesChange }: TaskFieldsProps) => (
  <div className="form-modal-main">
    <TextField className="field" value={name} onChange={onNameChange} isRequired>
      <Label>Name</Label>
      <Input placeholder="Task name" />
    </TextField>
    <TextField className="field" value={notes} onChange={onNotesChange}>
      <Label>Notes</Label>
      <TextArea rows={3} />
    </TextField>
  </div>
);

const FormModalDemo = ({
  title,
  pending,
  error,
  problem,
  withDelete = false,
  initialName = 'Nightly lint check',
}: DemoArgs) => {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initialName);
  const [notes, setNotes] = useState('Run typecheck and tests on the main checkout.');
  const [saved, setSaved] = useState('');

  const canSave = !pending && name.trim().length > 0;

  return (
    <>
      <Button className="button" onPress={() => setOpen(true)}>
        Edit task
      </Button>
      {saved && <p role="status">Saved {saved}</p>}
      {open && (
        <FormModal
          title={title}
          form={{
            state: { canSubmit: canSave },
            handleSubmit: async () => {
              setSaved(name.trim());
              setOpen(false);
            },
          }}
          pending={pending}
          canSave={canSave}
          saveLabel="Save"
          error={error}
          problem={problem}
          onClose={() => setOpen(false)}
          footer={
            withDelete ? (
              <Button className="button button-danger" onPress={() => setOpen(false)}>
                <Trash2 size={16} aria-hidden="true" />
                Delete
              </Button>
            ) : undefined
          }
        >
          <TaskFields name={name} notes={notes} onNameChange={setName} onNotesChange={setNotes} />
        </FormModal>
      )}
    </>
  );
};

const meta = {
  title: 'Overlays/FormModal',
  component: FormModalDemo,
  args: {
    title: 'Edit task',
    pending: false,
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Edit task' }));
    await expect(within(document.body).getByRole('dialog', { name: 'Edit task' })).toBeVisible();
  },
} satisfies Meta<typeof FormModalDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Pending: Story = {
  args: { pending: true },
};

export const WithError: Story = {
  args: { error: new Error('Could not save the task. Check the local backend and try again.') },
};

export const WithDelete: Story = {
  args: { withDelete: true },
};

export const OpenAndSubmit: Story = {
  args: { initialName: '' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: 'Edit task' }));

    const dialog = within(document.body).getByRole('dialog', { name: 'Edit task' });

    await expect(dialog).toBeVisible();

    const save = within(dialog).getByRole('button', { name: 'Save' });

    await expect(save).toBeDisabled();

    await userEvent.type(within(dialog).getByLabelText('Name'), 'Weekly cleanup');
    await expect(save).toBeEnabled();
    await userEvent.click(save);

    await waitFor(() =>
      expect(canvas.getByRole('status')).toHaveTextContent('Saved Weekly cleanup'),
    );
  },
};
