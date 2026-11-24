import { useForm, useSelector } from '@tanstack/react-form';
import type { GitAction, GitStatus } from '@visor/shared/git';
import { Button, IconButton, TextArea } from '@visor/ui/controls';
import { draftForm, onDraftSubmit } from '@visor/ui/form';
import {
  ArrowDown,
  ArrowUp,
  Ellipsis,
  GitCommitHorizontal,
  GitPullRequestArrow,
  Sparkles,
  Undo2,
} from 'lucide-react';
import type { FC } from 'react';
import {
  Label,
  Menu,
  MenuItem,
  MenuTrigger,
  Popover,
  Separator,
  Text,
  TextField,
} from 'react-aria-components';

type CommitFormProps = {
  count: number;
  run: (action: GitAction) => Promise<unknown>;
  onDone: () => void;
};

const CommitForm: FC<CommitFormProps> = ({ count, run, onDone }) => {
  const form = useForm({
    ...draftForm({ message: '' }, ({ message }) =>
      message.trim() ? undefined : 'Write a message.',
    ),
    onSubmit: async ({ value }) => {
      await run({ kind: 'commit', message: value.message.trim() });
      onDone();
    },
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const blank = useSelector(form.store, (state) => !state.canSubmit);

  return (
    <form className="git-commit-form" onSubmit={onDraftSubmit(form)}>
      <form.Field name="message">
        {(field) => (
          <TextField
            value={field.state.value}
            onChange={field.handleChange}
            isDisabled={pending}
            autoFocus
          >
            <Label>
              Commit {count} staged {count === 1 ? 'file' : 'files'}
            </Label>
            <TextArea rows={3} />
          </TextField>
        )}
      </form.Field>
      <div className="git-commit-actions">
        <Button className="button button-quiet" onPress={onDone} isDisabled={pending}>
          Cancel
        </Button>
        <Button className="button button-primary" type="submit" isDisabled={blank || pending}>
          {pending ? 'Committing…' : 'Commit'}
        </Button>
      </div>
    </form>
  );
};

type GitMenuProps = {
  status: GitStatus;
  run: (action: GitAction) => Promise<unknown>;
  onCommit: () => void;
};

/** Git's actions for the checkout, beside its branch: commit by hand, pull, push, rebase, discard. */
export const GitMenu: FC<GitMenuProps> = ({ status, run, onCommit }) => {
  const { branch, upstream, defaultBranch, remotes } = status;
  const remote = upstream?.name.split('/')[0] ?? remotes[0];

  return (
    <MenuTrigger>
      <IconButton label="More Git actions">
        <Ellipsis size={16} />
      </IconButton>
      <Popover className="popover" placement="bottom end">
        <Menu aria-label="Git actions" className="menu">
          <MenuItem
            id="commit"
            textValue="Commit staged files"
            isDisabled={!status.staged.length}
            onAction={onCommit}
          >
            <GitCommitHorizontal size={16} aria-hidden="true" />
            <Text slot="label">Commit staged files</Text>
          </MenuItem>
          <MenuItem
            id="pull"
            textValue="Pull"
            isDisabled={!upstream}
            onAction={() => void run({ kind: 'pull' })}
          >
            <ArrowDown size={16} aria-hidden="true" />
            <Text slot="label">Pull</Text>
          </MenuItem>
          <MenuItem
            id="push"
            textValue="Push"
            isDisabled={!branch || !remote}
            onAction={() =>
              branch && remote && void run({ kind: 'push', branch, remote, force: false })
            }
          >
            <ArrowUp size={16} aria-hidden="true" />
            <Text slot="label">Push</Text>
          </MenuItem>
          {defaultBranch && branch !== defaultBranch && (
            <MenuItem
              id="rebase"
              textValue={`Rebase onto ${defaultBranch}`}
              isDisabled={status.main?.behind === 0}
              onAction={() => void run({ kind: 'rebase', onto: defaultBranch })}
            >
              <GitPullRequestArrow size={16} aria-hidden="true" />
              <Text slot="label">Rebase onto {defaultBranch}</Text>
            </MenuItem>
          )}
          <Separator />
          <MenuItem
            id="discard"
            textValue="Discard all changes"
            isDisabled={!status.unstaged.length}
            data-tone="danger"
            onAction={() =>
              void run({
                kind: 'discard',
                selection: { paths: status.unstaged.map(({ path }) => path) },
              })
            }
          >
            <Undo2 size={16} aria-hidden="true" />
            <Text slot="label">Discard all changes</Text>
          </MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
};

type PanelFooterProps = {
  status: GitStatus;
  run: (action: GitAction) => Promise<unknown>;
  onAsk: () => void;
  /** Committing by hand, which the menu beside the branch starts. */
  committing: boolean;
  onCommitting: (committing: boolean) => void;
};

/**
 * What there is to commit, under the changes: asking Visor first, or the message being written. With
 * nothing to commit, or a stop to resolve first, there's no footer.
 */
export const PanelFooter: FC<PanelFooterProps> = ({
  status,
  run,
  onAsk,
  committing,
  onCommitting,
}) => {
  const changed = status.staged.length + status.unstaged.length;

  if (committing)
    return <CommitForm count={status.staged.length} run={run} onDone={() => onCommitting(false)} />;

  if (!changed || status.operation) return null;

  return (
    <footer className="git-panel-footer">
      <Button className="button button-primary" onPress={onAsk}>
        <Sparkles size={15} aria-hidden="true" />
        Ask Visor to commit
      </Button>
    </footer>
  );
};
