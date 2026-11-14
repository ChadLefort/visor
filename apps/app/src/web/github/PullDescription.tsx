import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { GithubPullDetail } from '@visor/shared/github';
import { call } from '@visor/ui/api';
import { Button, IconButton } from '@visor/ui/controls';
import { draftForm, onDraftSubmit } from '@visor/ui/form';
import { toast } from '@visor/ui/toast';
import { Pencil } from 'lucide-react';
import { type ComponentProps, type FC, useState } from 'react';

import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';
import { Markdown } from '@/web/shared/markdown/Markdown';

import { Avatar } from './parts';
import { github, pullOptions, pullParam } from './queries';

type DescriptionEditorProps = {
  repository: string;
  number: number;
  body: string;
  mentions: ComponentProps<typeof LazyMarkdownEditor>['mentions'];
  onDone: () => void;
};

const useDescriptionForm = (
  repository: string,
  number: number,
  body: string,
  onDone: () => void,
) => {
  const client = useQueryClient();
  const options = pullOptions(repository, number);

  const save = useMutation({
    retry: false,
    mutationFn: (text: string) =>
      call(
        github.pulls[':owner'][':name'][':number'].description.$post({
          param: pullParam(repository, number),
          json: { body: text },
        }),
      ),
    onSuccess: (_, text) => {
      client.setQueryData(options.queryKey, (detail) =>
        detail ? { ...detail, body: text.trim() } : detail,
      );
      void client.invalidateQueries({ queryKey: options.queryKey });
      onDone();
    },
    // The draft stays in the editor, so Save is there for another go.
    onError: (error) => toast.error("Couldn't save the description", { error }),
  });

  const form = useForm({
    ...draftForm({ body }, (draft, saved) =>
      draft.body === saved.body ? 'Change the description.' : undefined,
    ),
    onSubmit: ({ value }) => save.mutateAsync(value.body),
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSave = useSelector(form.store, (state) => state.canSubmit);

  return { form, pending, canSave };
};

const DescriptionEditor: FC<DescriptionEditorProps> = ({
  repository,
  number,
  body,
  mentions,
  onDone,
}) => {
  const { form, pending, canSave } = useDescriptionForm(repository, number, body, onDone);

  return (
    <form className="feed-card-body pull-description-editor" onSubmit={onDraftSubmit(form)}>
      <form.Field name="body">
        {(field) => (
          <LazyMarkdownEditor
            label="Description"
            value={field.state.value}
            onChange={field.handleChange}
            maxLength={65_000}
            isDisabled={pending}
            placeholder="Describe this pull request, and type @ to mention someone"
            mentions={mentions}
            autoFocus
          />
        )}
      </form.Field>
      <div className="feed-composer-actions">
        <Button className="button button-quiet" isDisabled={pending} onPress={onDone}>
          Cancel
        </Button>
        <Button className="button button-primary" type="submit" isDisabled={!canSave}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </form>
  );
};

type PullDescriptionProps = {
  repository: string;
  number: number;
  data: GithubPullDetail;
  mentions: DescriptionEditorProps['mentions'];
};

/** The pull request's description, which the author or anyone with write access can edit. */
export const PullDescription: FC<PullDescriptionProps> = ({
  repository,
  number,
  data,
  mentions,
}) => {
  const [editing, setEditing] = useState(false);

  return (
    <article className="feed-card">
      <header className="feed-card-heading">
        <Avatar login={data.pull.author} avatar={data.authorAvatar} />
        <strong>{data.pull.author}</strong>
        <span>opened this pull request</span>
        {data.editable && !editing && (
          <IconButton
            className="feed-card-action"
            label="Edit description"
            onPress={() => setEditing(true)}
          >
            <Pencil size={15} />
          </IconButton>
        )}
      </header>
      {editing && (
        <DescriptionEditor
          repository={repository}
          number={number}
          body={data.body}
          mentions={mentions}
          onDone={() => setEditing(false)}
        />
      )}
      {!editing && data.body.trim() && (
        <Markdown
          html
          imagePolicy={{ repository, number }}
          className="feed-card-body"
          text={data.body}
        />
      )}
      {!editing && !data.body.trim() && (
        <p className="feed-card-body panel-muted">No description provided.</p>
      )}
    </article>
  );
};
