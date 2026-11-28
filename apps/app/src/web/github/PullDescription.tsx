import { useQueryClient } from '@tanstack/react-query';
import type { GithubPullDetail } from '@visor/shared/github';
import { call } from '@visor/ui/api';
import { IconButton } from '@visor/ui/controls';
import { Pencil } from 'lucide-react';
import { type ComponentProps, type FC, useState } from 'react';

import { DescriptionEditor } from '~/web/panels/DescriptionEditor';
import { Markdown } from '~/web/shared/markdown/Markdown';

import { Avatar } from './parts';
import { github, pullOptions, pullParam } from './queries';

type PullDescriptionProps = {
  repository: string;
  number: number;
  data: GithubPullDetail;
  mentions: ComponentProps<typeof DescriptionEditor>['mentions'];
};

/** The pull request's description, which the author or anyone with write access can edit. */
export const PullDescription: FC<PullDescriptionProps> = ({
  repository,
  number,
  data,
  mentions,
}) => {
  const [editing, setEditing] = useState(false);
  const client = useQueryClient();
  const options = pullOptions(repository, number);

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
          body={data.body}
          placeholder="Describe this pull request, and type @ to mention someone"
          maxLength={65_000}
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
