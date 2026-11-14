import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type GithubLabel, GithubLabelSchema, type GithubPullDetail } from '@visor/shared/github';
import { call, errorText } from '@visor/ui/api';
import { IconButton } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Check, Settings } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  Autocomplete,
  DialogTrigger,
  Input,
  ListBox,
  ListBoxItem,
  SearchField,
  Text,
  useFilter,
} from 'react-aria-components';
import * as z from 'zod/mini';

import { confirmInto, useOptimisticChanges } from '@/web/shared/useOptimisticChanges';

import { LabelPill } from './parts';
import { github, invalidatePull, labelsOptions, pullOptions, pullParam } from './queries';

type PullLabelsProps = {
  repository: string;
  number: number;
  labels: GithubLabel[];
  /** Whether the viewer can change them, with write access to the repository. */
  editable: boolean;
};

/** A label put on or taken off, whole, so it shows in its color before GitHub answers. */
const LabelPickSchema = z.object({
  action: z.enum(['add', 'remove']),
  label: GithubLabelSchema,
});

type LabelPick = z.infer<typeof LabelPickSchema>;

const applyPick = (labels: GithubLabel[], { action, label }: LabelPick) => {
  if (action === 'remove') return labels.filter(({ name }) => name !== label.name);

  return labels.some(({ name }) => name === label.name) ? labels : [...labels, label];
};

const applyLabelPicks = (labels: GithubLabel[], picks: LabelPick[]) =>
  picks.reduce(applyPick, labels);

const failed = ({ action, label }: LabelPick) => `${action} the ${label.name} label`;

// The pull request, its lists and its tickets are read again once the last change has landed.
const useLabelChanges = (
  { repository, number }: Pick<PullLabelsProps, 'repository' | 'number'>,
  reported: GithubLabel[],
) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: ['github', 'labels', repository, number],
    schema: LabelPickSchema,
    send: ({ action, label }: LabelPick) =>
      call(
        github.pulls[':owner'][':name'][':number'].labels.$post({
          param: pullParam(repository, number),
          json: { action, name: label.name },
        }),
      ),
    confirm: (client, pick) =>
      confirmInto<GithubPullDetail>(client, pullOptions(repository, number).queryKey, (detail) => ({
        ...detail,
        pull: { ...detail.pull, labels: applyLabelPicks(detail.pull.labels, [pick]) },
      })),
    failed,
    retry: true,
    refresh: (client) => invalidatePull(client, repository, number),
  });

  return { labels: applyLabelPicks(reported, pending), push };
};

const LabelOption: FC<{ label: GithubLabel }> = ({ label }) => (
  <ListBoxItem id={label.name} textValue={label.name} className="label-option">
    {({ isSelected }) => (
      <>
        <span className="label-option-check menu-option-check" aria-hidden="true">
          {isSelected && <Check size={14} />}
        </span>
        <LabelPill label={label} />
        {label.description && <Text slot="description">{label.description}</Text>}
      </>
    )}
  </ListBoxItem>
);

type LabelSearchProps = Pick<PullLabelsProps, 'repository' | 'labels'> & {
  onPick: (pick: LabelPick) => void;
};

// Each pick puts the label on or takes it off at once, as GitHub's own picker does.
const LabelSearch: FC<LabelSearchProps> = ({ repository, labels, onPick }) => {
  const all = useQuery(labelsOptions(repository));
  const { contains } = useFilter({ sensitivity: 'base' });
  const chosen = new Set(labels.map((label) => label.name));

  // A failed refresh keeps the labels already read.
  if (all.error && !all.data)
    return (
      <ErrorNotice
        retry={() => {
          void all.refetch();
        }}
      >
        {errorText(all.error)}
      </ErrorNotice>
    );

  return (
    <Autocomplete filter={contains}>
      <SearchField className="picker-search field-ring" aria-label="Filter labels" autoFocus>
        <Input placeholder="Filter labels" />
      </SearchField>
      <ListBox
        className="run-actions-menu label-picker"
        aria-label="Labels"
        selectionMode="multiple"
        selectedKeys={chosen}
        items={(all.data ?? []).map((label) => ({ ...label, id: label.name }))}
        onSelectionChange={(keys) => {
          if (keys === 'all') return;

          const added = all.data?.find(({ name }) => keys.has(name) && !chosen.has(name));
          const removed = labels.find(({ name }) => !keys.has(name));

          if (added) onPick({ action: 'add', label: added });
          else if (removed) onPick({ action: 'remove', label: removed });
        }}
        renderEmptyState={() => (
          <p className="picker-note">{all.isPending ? 'Reading labels…' : 'No label matches.'}</p>
        )}
      >
        {(label) => <LabelOption label={label} />}
      </ListBox>
    </Autocomplete>
  );
};

type LabelPickerProps = LabelSearchProps & {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

const LabelPicker: FC<LabelPickerProps> = ({ isOpen, onOpenChange, ...search }) => {
  const client = useQueryClient();

  // The repository's labels take a gh call, so they start reading as the pointer or focus arrives.
  const prefetch = () => {
    void client.prefetchQuery(labelsOptions(search.repository));
  };

  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <IconButton
        label="Edit labels"
        className="aside-heading-action"
        onHoverStart={prefetch}
        onFocus={prefetch}
      >
        <Settings size={15} />
      </IconButton>
      <ResponsivePopover
        title="Edit labels"
        className="run-actions-popover"
        placement="bottom end"
        dialogClassName="picker-dialog"
      >
        <LabelSearch {...search} />
      </ResponsivePopover>
    </DialogTrigger>
  );
};

/** The pull request's labels, and the repository's to put on or take off. */
export const PullLabels: FC<PullLabelsProps> = ({
  repository,
  number,
  labels: reported,
  editable,
}) => {
  const [picking, setPicking] = useState(false);
  const { labels, push } = useLabelChanges({ repository, number }, reported);

  return (
    <section className="page-aside-section">
      <div className="aside-heading">
        <h2>Labels</h2>
        {editable && (
          <LabelPicker
            repository={repository}
            labels={labels}
            isOpen={picking}
            onOpenChange={setPicking}
            onPick={push}
          />
        )}
      </div>
      {labels.length ? (
        <span className="label-list">
          {labels.map((label) => (
            <LabelPill key={label.name} label={label} />
          ))}
        </span>
      ) : (
        <p className="panel-muted">None yet.</p>
      )}
    </section>
  );
};
