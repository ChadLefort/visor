import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { GithubMerge, GithubMergeMethod, GithubPull } from '@visor/shared/github';
import { call } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button } from '@visor/ui/controls';
import { ChevronDown } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  CheckboxButton,
  CheckboxField,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
} from 'react-aria-components';

import { github, invalidatePull, pullHistoryOptions, pullParam } from './queries';

// GitHub's own names for each method.
const LABELS: Record<GithubMergeMethod, string> = {
  MERGE: 'Create a merge commit',
  SQUASH: 'Squash and merge',
  REBASE: 'Rebase and merge',
};

// Why GitHub won't merge yet; the rest can merge now. One just marked ready waits for GitHub to say
// whether it can merge.
const waiting = (merge: GithubMerge, pull: GithubPull) => {
  switch (merge.status) {
    case 'draft':
      return pull.draft
        ? 'Drafts can’t be merged. Mark it ready for review first.'
        : 'Checking whether it can merge…';
    case 'conflicting':
      return 'Resolve the conflicts with the base branch first.';
    case 'blocked':
      return 'Waiting on required reviews or checks.';
    case 'behind':
      return `The branch is behind ${pull.base}. Update it on GitHub first.`;
    default:
      return undefined;
  }
};

type PullMergeProps = {
  repository: string;
  pull: GithubPull;
  merge: GithubMerge;
};

const usePullMerge = ({ repository, pull, merge }: PullMergeProps) => {
  const client = useQueryClient();
  const [method, setMethod] = useState(merge.preferred);
  const [bypass, setBypass] = useState(false);
  // What the owner confirms: the method and the head commit as the dialog opened.
  const [confirming, setConfirming] = useState<{ method: GithubMergeMethod; head: string }>();

  const send = useMutation({
    retry: false,
    mutationFn: (chosen: { method: GithubMergeMethod; head: string }) =>
      call(
        github.pulls[':owner'][':name'][':number'].merge.$post({
          param: pullParam(repository, pull.number),
          json: chosen,
        }),
      ),
    onSuccess: () => {
      setConfirming(undefined);
      void invalidatePull(client, repository, pull.number);
      void client.invalidateQueries({ queryKey: pullHistoryOptions('merged').queryKey });
    },
  });

  return { method, setMethod, bypass, setBypass, confirming, setConfirming, send };
};

type MergeMethodProps = {
  methods: GithubMergeMethod[];
  value: GithubMergeMethod;
  onChange: (value: GithubMergeMethod) => void;
};

const MergeMethod: FC<MergeMethodProps> = ({ methods, value, onChange }) => {
  if (methods.length < 2) return null;

  return (
    <Select
      className="field pull-merge-method"
      value={value}
      onChange={(key) => {
        const next = methods.find((item) => item === key);

        if (next) onChange(next);
      }}
    >
      <Label>Merge method</Label>
      <Button className="select-trigger">
        <SelectValue />
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover">
        <ListBox>
          {methods.map((item) => (
            <ListBoxItem key={item} id={item}>
              {LABELS[item]}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
};

type MergeConfirmationProps = Pick<PullMergeProps, 'pull' | 'merge'> & {
  chosen: { method: GithubMergeMethod; head: string };
  ready: boolean;
  send: ReturnType<typeof usePullMerge>['send'];
  onClose: () => void;
};

const MergeConfirmation: FC<MergeConfirmationProps> = ({
  pull,
  merge,
  chosen,
  ready,
  send,
  onClose,
}) => (
  <ConfirmDialog
    isOpen
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
    title={`${LABELS[chosen.method]} #${pull.number} into ${pull.base}?`}
    confirmLabel="Merge"
    pendingLabel="Merging…"
    pending={send.isPending}
    error={send.error}
    // A push, or a new requirement, while it's open needs another look before merging.
    confirmDisabled={!ready || merge.head !== chosen.head}
    onConfirm={() => send.mutate(chosen)}
  >
    <p>
      {merge.head === chosen.head
        ? 'This merges it on GitHub for everyone.'
        : 'A new commit came in while this was open. Close this and look at it first.'}
      {merge.status === 'unstable' ? ' Some checks are failing, though none are required.' : ''}
    </p>
  </ConfirmDialog>
);

/** Merges the pull request on GitHub, as its own merge button does, after the owner confirms. */
export const PullMerge: FC<PullMergeProps> = (props) => {
  const { pull, merge } = props;

  const { method, setMethod, bypass, setBypass, confirming, setConfirming, send } =
    usePullMerge(props);

  if (pull.state !== 'open' || !merge.methods.length) return null;

  const reason = waiting(merge, pull);
  // An admin may skip what's still required, as GitHub lets them, but never conflicts or a draft.
  const skippable = merge.bypass && (merge.status === 'blocked' || merge.status === 'behind');
  const ready = !reason || (skippable && bypass);

  return (
    <div className="pull-merge">
      {reason && <p className="panel-muted">{reason}</p>}
      {skippable && (
        <CheckboxField isSelected={bypass} onChange={setBypass}>
          <CheckboxButton className="pull-merge-bypass">
            <span className="pull-merge-check" aria-hidden="true">
              ✓
            </span>
            Merge without waiting for requirements
          </CheckboxButton>
        </CheckboxField>
      )}
      <MergeMethod methods={merge.methods} value={method} onChange={setMethod} />
      <Button
        className="button button-primary"
        isDisabled={!ready}
        onPress={() => {
          send.reset();
          setConfirming({ method, head: merge.head });
        }}
      >
        {LABELS[method]}
      </Button>
      {confirming && (
        <MergeConfirmation
          pull={pull}
          merge={merge}
          chosen={confirming}
          ready={ready}
          send={send}
          onClose={() => setConfirming(undefined)}
        />
      )}
    </div>
  );
};
