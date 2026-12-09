import { useQueryClient } from '@tanstack/react-query';
import { MAX_GITHUB_BODY } from '@visor/shared/github/github';
import type { GithubPullDetail } from '@visor/shared/github/github';
import { call } from '@visor/ui/api';
import { IconButton } from '@visor/ui/controls/controls';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import type { ComponentProps, FC } from 'react';

import { DescriptionEditor } from '~/web/panels/DescriptionEditor';
import { Markdown } from '~/web/shared/markdown/Markdown';

import { Avatar } from './parts';
import { github, pullOptions, pullParam } from './queries';

type PullDescriptionEditorProps = {
  repository: string;
  number: number;
  body: string;
  mentions: ComponentProps<typeof DescriptionEditor>['mentions'];
  onDone: () => void;
};

const PullDescriptionEditor: FC<PullDescriptionEditorProps> = ({
  repository,
  number,
  body,
  mentions,
  onDone,
}) => {
  const client = useQueryClient();
  const options = pullOptions(repository, number);

  return (
    <DescriptionEditor
      body={body}
      placeholder="Describe this pull request, and type @ to mention someone"
      maxLength={MAX_GITHUB_BODY}
      mentions={mentions}
      save={(text) =>
        call(
          github.pulls[':owner'][':name'][':number'].description.$post({
            param: pullParam(repository, number),
            json: { body: text },
          }),
        )
      }
      onSaved={(text) => {
        client.setQueryData(options.queryKey, (detail) =>
          detail ? { ...detail, body: text } : detail,
        );
        void client.invalidateQueries({ queryKey: options.queryKey });
      }}
      onDone={onDone}
    />
  );
};

type PullDescriptionProps = {
  repository: string;
  number: number;
  data: GithubPullDetail;
  mentions: ComponentProps<typeof DescriptionEditor>['mentions'];
};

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
        {data.pull.editable && !editing && (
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
        <PullDescriptionEditor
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
