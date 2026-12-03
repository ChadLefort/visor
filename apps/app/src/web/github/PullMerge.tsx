import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  GithubMerge,
  GithubMergeMethod,
  GithubMergeResult,
  GithubPull,
  GithubStack,
} from '@visor/shared/github/github';
import { call } from '@visor/ui/api';
import { Button } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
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

type StackPart = GithubStack['pulls'][number];

const mergeParts = (number: number, stack?: GithubStack): StackPart[] => {
  const place = stack?.pulls.find((part) => part.number === number);

  return place && stack
    ? stack.pulls.filter((part) => part.state === 'open' && part.position <= place.position)
    : [];
};

// Why one below holds the stack back, lowest first. Only conflicts and drafts can't be skipped.
const heldBy = (parts: StackPart[], number: number) => {
  for (const part of parts) {
    if (part.number === number) continue;

    if (part.draft) {
      return {
        reason: `#${part.number} is a draft. Mark it ready for review first.`,
        skippable: false,
      };
    }

    if (part.status === 'conflicting') {
      return { reason: `#${part.number} has conflicts with its base branch.`, skippable: false };
    }

    if (part.status === 'blocked' || part.status === 'behind') {
      return {
        reason: `#${part.number} is waiting on required reviews or checks.`,
        skippable: true,
      };
    }
  }

  return undefined;
};

// Why it can't merge yet, this one's reason first, and whether an admin may merge anyway, as GitHub
// lets them, which never covers conflicts or a draft.
const readiness = (merge: GithubMerge, pull: GithubPull, parts: StackPart[]) => {
  const own = waiting(merge, pull);
  const held = heldBy(parts, pull.number);
  const reason = own ?? held?.reason;

  const skippable =
    merge.bypass &&
    Boolean(reason) &&
    (!own || merge.status === 'blocked' || merge.status === 'behind') &&
    (!held || held.skippable);

  return { reason, skippable };
};

type PullMergeProps = {
  repository: string;
  pull: GithubPull;
  merge: GithubMerge;
  stack?: GithubStack;
};

type Chosen = { method: GithubMergeMethod; head: string; bypass?: boolean };

const usePullMerge = ({ repository, pull, merge }: PullMergeProps, parts: StackPart[]) => {
  const client = useQueryClient();
  const [method, setMethod] = useState(merge.preferred);
  const [bypass, setBypass] = useState(false);
  const [confirming, setConfirming] = useState<Chosen>();
  const [result, setResult] = useState<GithubMergeResult['status']>();

  const send = useMutation({
    mutationFn: (chosen: Chosen) =>
      call(
        github.pulls[':owner'][':name'][':number'].merge.$post({
          param: pullParam(repository, pull.number),
          json: chosen,
        }),
      ),
    onSuccess: (merged) => {
      setConfirming(undefined);
      setResult(merged.status);

      for (const number of new Set([pull.number, ...parts.map((part) => part.number)])) {
        void invalidatePull(client, repository, number);
      }

      void client.invalidateQueries({ queryKey: pullHistoryOptions('merged').queryKey });
    },
  });

  return { method, setMethod, bypass, setBypass, confirming, setConfirming, result, send };
};

const RESULTS: Partial<Record<GithubMergeResult['status'], string>> = {
  pending: 'GitHub is still merging. This page catches up when it’s done.',
  enqueued: 'Added to the merge queue.',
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

type MergeConfirmationProps = Pick<PullMergeProps, 'pull' | 'merge' | 'stack'> & {
  chosen: Chosen;
  parts: StackPart[];
  ready: boolean;
  send: ReturnType<typeof usePullMerge>['send'];
  onClose: () => void;
};

const mergeWarning = (merge: MergeConfirmationProps['merge'], chosen: Chosen) =>
  [
    merge.head !== chosen.head &&
      'A new commit came in while this was open. Close this and look at it first.',
    merge.status === 'unstable' && 'Some checks are failing, though none are required.',
  ]
    .filter(Boolean)
    .join(' ');

const MergeConfirmation: FC<MergeConfirmationProps> = ({
  pull,
  merge,
  stack,
  chosen,
  parts,
  ready,
  send,
  onClose,
}) => {
  const warning = mergeWarning(merge, chosen);

  return (
    <ConfirmDialog
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        parts.length > 1 && stack
          ? `${LABELS[chosen.method]} ${parts.length} pull requests into ${stack.base}?`
          : `${LABELS[chosen.method]} #${pull.number} into ${pull.base}?`
      }
      confirmLabel="Merge"
      pendingLabel="Merging…"
      tone={chosen.bypass ? 'stop' : 'primary'}
      pending={send.isPending}
      error={send.error}
      // A push, or a new requirement, while it's open needs another look before merging.
      confirmDisabled={!ready || merge.head !== chosen.head}
      onConfirm={() => send.mutate(chosen)}
    >
      {parts.length > 1 && (
        <>
          <ol className="pull-merge-parts">
            {parts.map((part) => (
              <li key={part.number}>
                #{part.number} {part.title}
              </li>
            ))}
          </ol>
          <p className="panel-muted">
            GitHub merges them from the bottom up and stops at the first one a rule blocks.
          </p>
        </>
      )}
      {warning && (
        <div className="notice notice-warning" role="note">
          <TriangleAlert size={17} aria-hidden="true" />
          <div>{warning}</div>
        </div>
      )}
    </ConfirmDialog>
  );
};

export const PullMerge: FC<PullMergeProps> = (props) => {
  const { pull, merge, stack } = props;
  const parts = mergeParts(pull.number, stack);

  const { method, setMethod, bypass, setBypass, confirming, setConfirming, result, send } =
    usePullMerge(props, parts);

  if (pull.state !== 'open' || !merge.methods.length) {
    return result && RESULTS[result] ? <p className="panel-muted">{RESULTS[result]}</p> : null;
  }

  const { reason, skippable } = readiness(merge, pull, parts);
  const ready = !reason || (skippable && bypass);

  return (
    <div className="pull-merge">
      {result && RESULTS[result] && <p className="panel-muted">{RESULTS[result]}</p>}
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
          setConfirming({ method, head: merge.head, ...(skippable && bypass ? { bypass } : {}) });
        }}
      >
        {parts.length > 1 ? `Merge ${parts.length} pull requests` : LABELS[method]}
      </Button>
      {confirming && (
        <MergeConfirmation
          pull={pull}
          merge={merge}
          stack={stack}
          parts={parts}
          chosen={confirming}
          ready={ready}
          send={send}
          onClose={() => setConfirming(undefined)}
        />
      )}
    </div>
  );
};
