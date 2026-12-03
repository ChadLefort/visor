import { useQueryClient } from '@tanstack/react-query';
import { MAX_JIRA_TEXT } from '@visor/shared/jira/jira-panel';
import type { JiraIssueDetail } from '@visor/shared/jira/jira-panel';
import { call } from '@visor/ui/api';
import { IconButton } from '@visor/ui/controls/controls';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import type { ComponentProps, FC } from 'react';

import { DescriptionEditor } from '~/web/panels/DescriptionEditor';
import { Markdown } from '~/web/shared/markdown/Markdown';

import { issueOptions, issues } from './queries';

type IssueDescriptionProps = {
  issue: JiraIssueDetail;
  mentions: ComponentProps<typeof DescriptionEditor>['mentions'];
};

// Why Visor can't edit it, with Jira's own page to edit it on.
const Locked: FC<{ reason: string; url?: string }> = ({ reason, url }) => (
  <p className="feed-card-body panel-muted" role="status">
    {reason}{' '}
    {url && (
      <a href={url} target="_blank" rel="noreferrer">
        Edit it in Jira
      </a>
    )}
  </p>
);

/**
 * The issue's description, which the owner edits as Markdown when Jira lets them and Markdown can
 * keep everything in it. Saving sends the description the editor started from, so a change made in
 * Jira meanwhile is refused rather than overwritten.
 */
export const IssueDescription: FC<IssueDescriptionProps> = ({ issue, mentions }) => {
  const client = useQueryClient();
  const options = issueOptions(issue.key);
  const [base, setBase] = useState<string>();
  const [explaining, setExplaining] = useState(false);
  const locked = issue.descriptionLocked;

  return (
    <article className="feed-card">
      <header className="feed-card-heading">
        <strong>Description</strong>
        {issue.descriptionEditable && base === undefined && (
          <IconButton
            className="feed-card-action"
            label="Edit description"
            onPress={() => (locked ? setExplaining(!explaining) : setBase(issue.description))}
          >
            <Pencil size={15} />
          </IconButton>
        )}
      </header>
      {explaining && locked && <Locked reason={locked} url={issue.url} />}
      {base !== undefined && (
        <DescriptionEditor
          body={base}
          placeholder="Describe this issue, and type @ to mention someone"
          maxLength={MAX_JIRA_TEXT}
          mentions={mentions}
          imagePolicy="jira"
          save={(text) =>
            call(
              issues[':key'].description.$post({
                param: { key: issue.key },
                json: { body: text, base },
              }),
            )
          }
          onSaved={(text) => {
            client.setQueryData(options.queryKey, (detail) =>
              detail ? { ...detail, description: text } : detail,
            );
            void client.invalidateQueries({ queryKey: options.queryKey });
          }}
          onDone={() => setBase(undefined)}
        />
      )}
      {base === undefined &&
        (issue.description.trim() ? (
          <Markdown className="feed-card-body" text={issue.description} imagePolicy="jira" />
        ) : (
          <p className="feed-card-body panel-muted">No description.</p>
        ))}
    </article>
  );
};
