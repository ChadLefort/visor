import { useForm, useSelector } from '@tanstack/react-form';
import { OWNER_NAME_MAX } from '@visor/shared/auth/auth';
import { initialsOf } from '@visor/shared/avatars/initials';
import { Input } from '@visor/ui/controls/controls';
import { draftForm, onDraftSubmit, resetDraft, submitDraft } from '@visor/ui/forms/form';
import { toast } from '@visor/ui/toasts/toast';
import { Camera, Trash2 } from 'lucide-react';
import type { FC } from 'react';
import { Button, FileTrigger, Form, Label, Text, TextField } from 'react-aria-components';

import { useOwnerName, useOwnerPhoto, useRemovePhoto, useRenameOwner, useSavePhoto } from './api';
import './assets/profile.css';

const PhotoField: FC = () => {
  const photo = useOwnerPhoto();
  const initials = initialsOf(useOwnerName());
  const save = useSavePhoto();
  const remove = useRemovePhoto();
  const busy = save.isPending || remove.isPending;

  return (
    <div className="profile-photo">
      <span className="profile-photo-preview" aria-hidden="true">
        {photo ? <img src={photo} alt="" width={72} height={72} /> : initials}
      </span>
      <div className="profile-photo-actions">
        <FileTrigger
          acceptedFileTypes={['image/png', 'image/jpeg', 'image/webp']}
          onSelect={(files) => {
            const file = files?.[0];

            if (file) {
              save.mutate(file, {
                onError: (error) => toast.error("Couldn't save your photo", { error }),
              });
            }
          }}
        >
          <Button className="button button-quiet" isDisabled={busy}>
            <Camera size={16} aria-hidden="true" />
            {photo ? 'Change photo' : 'Add a photo'}
          </Button>
        </FileTrigger>
        {photo && (
          <Button
            className="button button-quiet"
            isDisabled={busy}
            onPress={() =>
              remove.mutate(undefined, {
                onError: (error) => toast.error("Couldn't remove your photo", { error }),
              })
            }
          >
            <Trash2 size={16} aria-hidden="true" />
            Remove
          </Button>
        )}
        <Text className="profile-hint">Cropped to a square. Shown beside your messages.</Text>
      </div>
    </div>
  );
};

const useNameForm = () => {
  const rename = useRenameOwner();

  const form = useForm({
    ...draftForm({ name: useOwnerName() ?? '' }, ({ name }, saved) =>
      name.trim() && name.trim() !== saved.name ? undefined : 'Change the name.',
    ),
    onSubmit: async ({ value, formApi }) => {
      const submitted = value.name.trim();

      // The name stays in the field, so leaving it or Save name tries again.
      await rename.mutateAsync(submitted, {
        onError: (error) => toast.error("Couldn't save your name", { error }),
      });
      resetDraft(formApi, { name: submitted });
    },
  });

  const changed = useSelector(form.store, (state) => state.canSubmit);
  const pending = useSelector(form.store, (state) => state.isSubmitting);

  return { form, changed, pending };
};

const NameField: FC<{ saveButton: boolean }> = ({ saveButton }) => {
  const { form, changed, pending } = useNameForm();

  return (
    <Form className="profile-name" onSubmit={onDraftSubmit(form)}>
      <form.Field name="name">
        {(field) => (
          <TextField
            className="field"
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={() => submitDraft(form)}
            // Read-only rather than disabled, so a field saved with Enter keeps its focus.
            isReadOnly={pending}
            maxLength={OWNER_NAME_MAX}
            isRequired
            data-setting-id="profile.name"
          >
            <Label>Name</Label>
            <Input autoComplete="name" />
          </TextField>
        )}
      </form.Field>
      {saveButton && (
        <Button className="button" type="submit" isDisabled={!changed}>
          {pending ? 'Saving...' : 'Save name'}
        </Button>
      )}
    </Form>
  );
};

export const ProfileFields: FC<{ saveButton?: boolean }> = ({ saveButton = true }) => (
  <div className="profile-fields">
    <PhotoField />
    <NameField saveButton={saveButton} />
  </div>
);
