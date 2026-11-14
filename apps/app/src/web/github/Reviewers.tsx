import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  GithubPull,
  GithubPullDetail,
  GithubReviewer,
  GithubReviewerCandidate,
} from '@visor/shared/github';
import { call, errorText } from '@visor/ui/api';
import { IconButton } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Check, FileDiff, MessageSquare, RotateCw, UserPlus, X } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  Autocomplete,
  DialogTrigger,
  Input,
  ListBox,
  ListBoxItem,
  SearchField,
  Text,
} from 'react-aria-components';

import { confirmInto, useOptimisticChanges } from '@/web/shared/useOptimisticChanges';

import { Avatar, ReviewBadge } from './parts';
import { github, pullOptions, pullParam, reviewerCandidatesOptions } from './queries';
import {
  applyReviewerPicks,
  type ReviewerPick,
  ReviewerPickSchema,
  reviewerSelection,
} from './reviewer-selection';

const STATES = {
  requested: { label: 'Awaiting review', icon: undefined },
  approved: { label: 'Approved', icon: Check },
  changes: { label: 'Requested changes', icon: FileDiff },
  commented: { label: 'Commented', icon: MessageSquare },
} as const;

// Where a reviewer stands, as GitHub marks it: a dot while their review is owed, else its verdict.
const ReviewerState: FC<{ state: GithubReviewer['state'] }> = ({ state }) => {
  const { label, icon: Icon } = STATES[state];

  return (
    <span className="reviewer-state" data-state={state} role="img" aria-label={label} title={label}>
      {Icon ? <Icon size={15} aria-hidden="true" /> : <span className="reviewer-dot" />}
    </span>
  );
};

type PullRef = { repository: string; number: number };

type Person = Pick<GithubReviewer, 'login' | 'avatar' | 'team'>;

const failed = ({ change: { action, login } }: ReviewerPick) =>
  action === 'request' ? `ask ${login} to review` : `take back the review request for ${login}`;

const useReviewerChanges = ({ repository, number }: PullRef, reported: GithubReviewer[]) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: ['github', 'reviewers', repository, number],
    schema: ReviewerPickSchema,
    send: ({ change }: ReviewerPick) =>
      call(
        github.pulls[':owner'][':name'][':number'].reviewers.$post({
          param: pullParam(repository, number),
          json: change,
        }),
      ),
    confirm: (client, pick) =>
      confirmInto<GithubPullDetail>(client, pullOptions(repository, number).queryKey, (pull) => ({
        ...pull,
        reviewers: applyReviewerPicks(pull.reviewers, [pick]),
      })),
    failed,
    retry: true,
    refresh: (client) =>
      client.invalidateQueries({ queryKey: pullOptions(repository, number).queryKey }),
  });

  const ask = ({ login, avatar, team }: Person, action: 'request' | 'remove') => {
    push({
      change: { action, login, ...(team ? { team } : {}) },
      ...(avatar ? { avatar } : {}),
    });
  };

  return { reviewers: applyReviewerPicks(reported, pending), ask };
};

type ReviewerOptionProps = { person: GithubReviewerCandidate };

const ReviewerOption: FC<ReviewerOptionProps> = ({ person }) => (
  <ListBoxItem id={person.login} textValue={person.login} className="reviewer-option">
    {({ isSelected }) => (
      <>
        <Avatar login={person.login} avatar={person.avatar} />
        <Text slot="label">{person.login}</Text>
        {person.suggested && <Text slot="description">Suggested</Text>}
        <span className="reviewer-option-check" aria-hidden="true">
          {isSelected && <Check size={16} />}
        </span>
      </>
    )}
  </ListBoxItem>
);

type ReviewerSearchProps = PullRef & {
  taken: Set<string>;
  chosen: Set<string>;
  onPick: (person: Person, action: 'request' | 'remove') => void;
};

// GitHub's suggestions from the changed files' history, then anyone in the repository by name.
const ReviewerSearch: FC<ReviewerSearchProps> = ({ repository, number, taken, chosen, onPick }) => {
  const [query, setQuery] = useState('');
  const people = useQuery(reviewerCandidatesOptions(repository, number, query.trim()));
  const found = (people.data ?? []).filter((person) => !taken.has(person.login));
  const note = people.isPending ? 'Reading people…' : 'Nobody matches.';

  return (
    <Autocomplete inputValue={query} onInputChange={setQuery}>
      <SearchField className="picker-search field-ring" aria-label="Search people" autoFocus>
        <Input placeholder="Search people" />
      </SearchField>
      {people.error && (
        <ErrorNotice
          retry={() => {
            void people.refetch();
          }}
        >
          {errorText(people.error)}
        </ErrorNotice>
      )}
      <ListBox
        className="run-actions-menu reviewer-picker"
        aria-label="Reviewers"
        selectionMode="multiple"
        selectionBehavior="toggle"
        selectedKeys={chosen}
        items={found.map((person) => ({ ...person, id: person.login }))}
        onSelectionChange={(keys) => {
          if (keys === 'all') return;

          const added = found.find(({ login }) => keys.has(login) && !chosen.has(login));
          const removed = [...chosen].find((login) => !keys.has(login));

          if (added) onPick(added, 'request');
          else if (removed !== undefined) onPick({ login: removed }, 'remove');
        }}
        renderEmptyState={() => !people.error && <p className="picker-note">{note}</p>}
      >
        {(person) => <ReviewerOption person={person} />}
      </ListBox>
    </Autocomplete>
  );
};

type ReviewersProps = PullRef & {
  reviewers: GithubReviewer[];
  /** GitHub's overall decision, beside the heading. */
  review: GithubPull['review'];
  author: string;
  /** Only an open pull request takes new requests. */
  open: boolean;
};

// Each row: who, asking again or taking the request back, then where they stand, so the states
// line up at the edge as GitHub's do.
const ReviewerRow: FC<{
  reviewer: GithubReviewer;
  open: boolean;
  onAsk: (action: 'request' | 'remove') => void;
}> = ({ reviewer, open, onAsk }) => {
  const requested = reviewer.state === 'requested';

  return (
    <li>
      <Avatar login={reviewer.login} avatar={reviewer.avatar} />
      <span className="reviewer-name">{reviewer.login}</span>
      {open && (
        <IconButton
          label={
            requested ? `Remove ${reviewer.login}` : `Request review again from ${reviewer.login}`
          }
          className="reviewer-action"
          onPress={() => onAsk(requested ? 'remove' : 'request')}
        >
          {requested ? <X size={14} /> : <RotateCw size={14} />}
        </IconButton>
      )}
      <ReviewerState state={reviewer.state} />
    </li>
  );
};

type ReviewerPickerProps = ReviewerSearchProps & {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

const ReviewerPicker: FC<ReviewerPickerProps> = ({ isOpen, onOpenChange, ...search }) => {
  const client = useQueryClient();

  // GitHub's suggestions take a gh call, so they start reading as the pointer or focus arrives.
  const prefetch = () => {
    void client.prefetchQuery(reviewerCandidatesOptions(search.repository, search.number, ''));
  };

  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <IconButton
        label="Request a reviewer"
        className="aside-heading-action"
        onHoverStart={prefetch}
        onFocus={prefetch}
      >
        <UserPlus size={15} />
      </IconButton>
      <ResponsivePopover
        title="Request a reviewer"
        className="run-actions-popover"
        placement="bottom end"
        dialogClassName="picker-dialog"
      >
        <ReviewerSearch {...search} />
      </ResponsivePopover>
    </DialogTrigger>
  );
};

/** The people and teams asked to review a pull request, who has, and asking again or someone new. */
export const Reviewers: FC<ReviewersProps> = ({
  reviewers: reported,
  review,
  author,
  open,
  ...pull
}) => {
  const [picking, setPicking] = useState(false);
  const { reviewers, ask } = useReviewerChanges(pull, reported);
  const { chosen, taken } = reviewerSelection(reviewers, author);

  return (
    <section className="page-aside-section">
      <div className="aside-heading">
        <h2>Reviewers</h2>
        <ReviewBadge review={review} />
        {open && (
          <ReviewerPicker
            {...pull}
            isOpen={picking}
            onOpenChange={setPicking}
            taken={taken}
            chosen={chosen}
            onPick={ask}
          />
        )}
      </div>
      {reviewers.length ? (
        <ul className="reviewer-list">
          {reviewers.map((reviewer) => (
            <ReviewerRow
              key={reviewer.login}
              reviewer={reviewer}
              open={open}
              onAsk={(action) => ask(reviewer, action)}
            />
          ))}
        </ul>
      ) : (
        <p className="panel-muted">No reviewers yet.</p>
      )}
    </section>
  );
};
