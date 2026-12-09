import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { commentEndLine } from '@visor/shared/code/comments';
import { GITHUB_REVIEW_LABELS, MAX_GITHUB_BODY, reviewAccepts } from '@visor/shared/github/github';
import type { GithubReviewInput } from '@visor/shared/github/github';
import { call, errorText } from '@visor/ui/api';
import { Modal } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { submitDraft } from '@visor/ui/forms/form';
import { MessageSquareText } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
  Dialog,
  Heading,
  ModalOverlay,
  RadioButton,
  RadioField,
  RadioGroup,
  Text,
} from 'react-aria-components';

import { LazyMarkdownEditor } from '~/web/shared/markdown-editor/LazyMarkdownEditor';
import type { ReviewDraftState } from '~/web/shared/review/draft';

import { github, invalidatePull, pullParam } from './queries';

import '@visor/ui/dialogs/assets/confirm-dialog.css';

type ReviewDialogProps = {
  repository: string;
  number: number;
  head: string;
  /** GitHub doesn't let authors approve or request changes on their own pull request. */
  ownPull: boolean;
  review: ReviewDraftState;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

const VERDICTS = [
  { id: 'COMMENT', detail: 'Feedback without approving.' },
  { id: 'APPROVE', detail: 'These changes can merge.' },
  { id: 'REQUEST_CHANGES', detail: 'Feedback that must be addressed.' },
] as const;

type SubmitReviewOptions = Pick<
  ReviewDialogProps,
  'repository' | 'number' | 'head' | 'review' | 'onOpenChange'
>;

type ReviewDraft = Pick<GithubReviewInput, 'body' | 'event'>;

const useSubmitReview = ({
  repository,
  number,
  head,
  review,
  onOpenChange,
}: SubmitReviewOptions) => {
  const client = useQueryClient();
  const comments = review.draft.comments;

  const submit = useMutation({
    mutationFn: ({ event, body }: ReviewDraft) =>
      call(
        github.pulls[':owner'][':name'][':number'].reviews.$post({
          param: pullParam(repository, number),
          json: {
            event,
            head,
            body,
            comments: comments.map((comment) => ({
              path: comment.path,
              side: comment.oldSide ? 'old' : 'new',
              start: comment.line,
              end: commentEndLine(comment),
              body: comment.note ?? '',
            })),
          } satisfies GithubReviewInput,
        }),
      ),
    onSuccess: () => {
      review.clear();
      onOpenChange(false);
      // A review answers the request, so the list's Review requested section changes too.
      void invalidatePull(client, repository, number);
    },
  });

  const defaultValues: ReviewDraft = { body: '', event: 'COMMENT' };

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value, formApi }) => {
      await submit.mutateAsync(value);
      formApi.setFieldValue('body', '');
    },
  });

  const { body, event } = useSelector(form.store, (state) => state.values);
  const pending = useSelector(form.store, (state) => state.isSubmitting);
  // The comments live outside the form, so this is worked out as it renders.
  const empty = !reviewAccepts({ event, body, comments: comments.length });

  return { form, comments, error: submit.error, pending, empty };
};

export const ReviewDialog: FC<ReviewDialogProps> = ({
  repository,
  number,
  head,
  ownPull,
  review,
  isOpen,
  onOpenChange,
}) => {
  const { form, comments, error, pending, empty } = useSubmitReview({
    repository,
    number,
    head,
    review,
    onOpenChange,
  });

  return (
    <ModalOverlay
      className="confirm-overlay dialog-overlay"
      isOpen={isOpen}
      isDismissable={!pending}
      onOpenChange={onOpenChange}
    >
      <Modal className="confirm-modal dialog-modal review-modal">
        <Dialog className="review-dialog">
          <Heading slot="title">Finish your review</Heading>
          {comments.length > 0 && <PendingComments count={comments.length} />}
          <form.Field name="body">
            {(field) => (
              <LazyMarkdownEditor
                label="Summary"
                value={field.state.value}
                onChange={field.handleChange}
                isDisabled={pending}
                maxLength={MAX_GITHUB_BODY}
                placeholder="Leave a comment"
                autoFocus
              />
            )}
          </form.Field>
          <form.Field name="event">
            {(field) => (
              <VerdictChoice
                event={field.state.value}
                onEvent={field.handleChange}
                ownPull={ownPull}
                disabled={pending}
              />
            )}
          </form.Field>
          {error && <ErrorNotice>{errorText(error)}</ErrorNotice>}
          <ReviewActions
            pending={pending}
            empty={empty}
            onCancel={() => onOpenChange(false)}
            onSubmit={() => submitDraft(form)}
          />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

const PendingComments: FC<{ count: number }> = ({ count }) => (
  <p className="review-dialog-pending">
    <MessageSquareText size={16} aria-hidden="true" />
    {count} pending inline {count === 1 ? 'comment' : 'comments'} will be sent with it.
  </p>
);

type VerdictChoiceProps = {
  event: GithubReviewInput['event'];
  onEvent: (event: GithubReviewInput['event']) => void;
  ownPull: boolean;
  disabled: boolean;
};

const VerdictChoice: FC<VerdictChoiceProps> = ({ event, onEvent, ownPull, disabled }) => (
  <>
    <RadioGroup
      className="review-verdicts"
      aria-label="Verdict"
      value={event}
      onChange={(value) => {
        const verdict = VERDICTS.find(({ id }) => id === value);

        if (verdict) onEvent(verdict.id);
      }}
      isDisabled={disabled}
    >
      {VERDICTS.map((verdict) => (
        <RadioField
          key={verdict.id}
          value={verdict.id}
          isDisabled={ownPull && verdict.id !== 'COMMENT'}
        >
          <RadioButton className="review-verdict">
            <span className="review-verdict-dot" aria-hidden="true" />
            <span>
              <strong>{GITHUB_REVIEW_LABELS[verdict.id]}</strong>
              <Text slot="description">{verdict.detail}</Text>
            </span>
          </RadioButton>
        </RadioField>
      ))}
    </RadioGroup>
    {ownPull && (
      <p className="panel-muted">You opened this pull request, so you can only comment.</p>
    )}
  </>
);

type ReviewActionsProps = {
  pending: boolean;
  empty: boolean;
  onCancel: () => void;
  onSubmit: () => void;
};

const ReviewActions: FC<ReviewActionsProps> = ({ pending, empty, onCancel, onSubmit }) => (
  <div className="confirm-actions">
    <Button className="button button-quiet" onPress={() => onCancel()} isDisabled={pending}>
      Cancel
    </Button>
    <Button
      className="button button-primary"
      onPress={() => onSubmit()}
      isDisabled={empty || pending}
    >
      {pending ? 'Submitting…' : 'Submit review'}
    </Button>
  </div>
);
