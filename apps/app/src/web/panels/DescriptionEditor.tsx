import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@visor/ui/controls';
import { draftForm, onDraftSubmit } from '@visor/ui/form';
import { toast } from '@visor/ui/toast';
import type { ComponentProps, FC } from 'react';
import { Form } from 'react-aria-components';

import { draftSave } from '~/web/shared/markdown-editor/editor-save';
import { LazyMarkdownEditor } from '~/web/shared/markdown-editor/LazyMarkdownEditor';

type DescriptionEditorProps = {
  /** The description as it is, which the editor starts from. */
  body: string;
  placeholder: string;
  maxLength: number;
  mentions: ComponentProps<typeof LazyMarkdownEditor>['mentions'];
  imagePolicy?: ComponentProps<typeof LazyMarkdownEditor>['imagePolicy'];
  /** Sends the new description. A refusal keeps the draft open for another go. */
  save: (text: string) => Promise<unknown>;
  /** Shows the saved description before the read that follows it. */
  onSaved: (text: string) => void;
  onDone: () => void;
};

const useDescriptionForm = ({
  body,
  save,
  onSaved,
  onDone,
}: Pick<DescriptionEditorProps, 'body' | 'save' | 'onSaved' | 'onDone'>) => {
  const send = useMutation({
    retry: false,
    mutationFn: save,
    onSuccess: (_, text) => {
      onSaved(text.trim());
      onDone();
    },
    // The draft stays in the editor, so Save is there for another go.
    onError: (error) => toast.error("Couldn't save the description", { error }),
  });

  const form = useForm({
    ...draftForm({ body }, (draft, saved) =>
      draft.body === saved.body ? 'Change the description.' : undefined,
    ),
    onSubmit: ({ value }) => send.mutateAsync(value.body),
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSave = useSelector(form.store, (state) => state.canSubmit);

  return { form, saving: draftSave({ form, pending, canSave }) };
};

/** A description edited in place as Markdown, with @mentions, saved or cancelled. */
export const DescriptionEditor: FC<DescriptionEditorProps> = ({
  placeholder,
  maxLength,
  mentions,
  imagePolicy,
  ...props
}) => {
  const { form, saving } = useDescriptionForm(props);
  const saveLabel = saving.pending ? 'Saving…' : 'Save';

  return (
    <Form
      className="feed-card-body description-editor"
      validationBehavior="aria"
      onSubmit={onDraftSubmit(form)}
    >
      <form.Field name="body">
        {(field) => (
          <LazyMarkdownEditor
            label="Description"
            value={field.state.value}
            onChange={field.handleChange}
            maxLength={maxLength}
            isDisabled={saving.pending}
            placeholder={placeholder}
            mentions={mentions}
            imagePolicy={imagePolicy}
            autoFocus
            save={saving}
          />
        )}
      </form.Field>
      <div className="feed-composer-actions">
        <Button className="button button-quiet" isDisabled={saving.pending} onPress={props.onDone}>
          Cancel
        </Button>
        <Button className="button button-primary" type="submit" isDisabled={!saving.canSave}>
          {saveLabel}
        </Button>
      </div>
    </Form>
  );
};
