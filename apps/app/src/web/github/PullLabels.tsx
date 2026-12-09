import { useQuery } from '@tanstack/react-query';
import { GithubLabelSchema } from '@visor/shared/github/github';
import type { GithubLabel, GithubPullDetail } from '@visor/shared/github/github';
import { call } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { Check, Settings } from 'lucide-react';
import type { FC } from 'react';
import {
  Autocomplete,
  ListBox,
  ListBoxItem,
  SearchField,
  Text,
  useFilter,
} from 'react-aria-components';
import * as z from 'zod/mini';

import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import { toggledKey } from '~/web/shared/toggled-key';
import { confirmInto, useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

import { LabelPill } from './parts';
import { PickerPopover } from './PickerPopover';
import { github, invalidatePull, labelsOptions, pullOptions, pullParam } from './queries';

type PullLabelsProps = {
  repository: string;
  number: number;
  labels: GithubLabel[];
  editable: boolean;
};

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

const LabelSearch: FC<LabelSearchProps> = ({ repository, labels, onPick }) => {
  const all = useQuery(labelsOptions(repository));
  const { contains } = useFilter({ sensitivity: 'base' });
  const chosen = new Set(labels.map((label) => label.name));

  if (all.error && !all.data) return <QueryErrorNotice query={all} />;

  return (
    <Autocomplete filter={contains}>
      <SearchField className="picker-search field-ring" aria-label="Filter labels" autoFocus>
        <Input noPasswordManager placeholder="Filter labels" />
      </SearchField>
      <ListBox
        className="run-actions-menu label-picker"
        aria-label="Labels"
        selectionMode="multiple"
        selectedKeys={chosen}
        items={(all.data ?? []).map((label) => ({ ...label, id: label.name }))}
        onSelectionChange={(keys) => {
          const toggled = toggledKey(keys, chosen);

          const label = (toggled?.on ? all.data : labels)?.find(
            ({ name }) => name === toggled?.key,
          );

          if (toggled && label) onPick({ action: toggled.on ? 'add' : 'remove', label });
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

export const PullLabels: FC<PullLabelsProps> = ({
  repository,
  number,
  labels: reported,
  editable,
}) => {
  const { labels, push } = useLabelChanges({ repository, number }, reported);

  return (
    <section className="page-aside-section">
      <div className="aside-heading">
        <h2>Labels</h2>
        {editable && (
          <PickerPopover
            label="Edit labels"
            icon={<Settings size={15} />}
            prefetch={(client) => client.query(labelsOptions(repository))}
          >
            <LabelSearch repository={repository} labels={labels} onPick={push} />
          </PickerPopover>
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
