import { MAX_REVIEW_TEXT } from '@visor/shared/code/comments';
import { errorText } from '@visor/ui/api';
import { matchesAction } from '@visor/ui/keys/keymap';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { MessageSquare, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button, Form } from 'react-aria-components';

import { LazyMarkdownEditor } from '~/web/shared/markdown-editor/LazyMarkdownEditor';
import { Markdown } from '~/web/shared/markdown/Markdown';

import '~/web/shared/review/assets/review.css';

type ReviewCommentEditorProps = {
  label: string;
  initialText: string;
  saveLabel?: string;
  onChange?: (text: string) => void;
  onSave: SubmitComment;
  target?: ReactNode;
  // oxlint-disable-next-line visor/comments -- Pierre unmounts annotations of files scrolled out of view
  /** For an owner that can take the box away and bring it back while its comment is still being sent. */
  isSending?: boolean;
  sendFailure?: string;
  second?: { label: string; icon?: ReactNode; onPress: SubmitComment } | undefined;
  onCancel: () => void;
};

export type SubmitComment = (text: string) => void | Promise<void>;

const useSubmitting = (text: string, isSending: boolean) => {
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState('');
  const sending = submitting || isSending;
  const ready = Boolean(text.trim()) && !sending;

  const submit = async (action: SubmitComment) => {
    if (!ready) return;

    setFailure('');

    try {
      const answer = action(text);

      if (!answer) return;

      setSubmitting(true);
      await answer;
    } catch (error) {
      setFailure(errorText(error));
    }

    setSubmitting(false);
  };

  return { sending, failure, ready, submit };
};

type BoxActionsProps = Pick<ReviewCommentEditorProps, 'target' | 'second' | 'onCancel'> & {
  saveLabel: string;
  sending: boolean;
  ready: boolean;
  onSecond: (action: SubmitComment) => void;
};

const BoxActions: FC<BoxActionsProps> = ({
  target,
  second,
  saveLabel,
  sending,
  ready,
  onSecond,
  onCancel,
}) => (
  <div className="review-comment-actions">
    {target && <div className="review-comment-target">{target}</div>}
    <Button className="button button-quiet" isDisabled={sending} onPress={onCancel}>
      Cancel
    </Button>
    {second && (
      <Button className="button" isDisabled={!ready} onPress={() => onSecond(second.onPress)}>
        {second.icon}
        {second.label}
      </Button>
    )}
    <Button className="button button-primary" type="submit" isDisabled={!ready}>
      {saveLabel}
    </Button>
  </div>
);

export const ReviewCommentEditor: FC<ReviewCommentEditorProps> = ({
  label,
  initialText,
  saveLabel = 'Save comment',
  onChange,
  onSave,
  target,
  isSending = false,
  sendFailure,
  second,
  onCancel,
}) => {
  const [opened] = useState(initialText);
  const [text, setText] = useState(opened);
  const { sending, failure, ready, submit } = useSubmitting(text, isSending);

  return (
    <Form
      className="review-comment-editor"
      validationBehavior="aria"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(onSave);
      }}
      render={(domProps) => (
        <form
          {...domProps}
          // oxlint-disable-next-line visor/comments -- a React Aria button keeps Enter, whatever is held with it
          onKeyDownCapture={(event) => {
            if (!matchesAction(event, 'edit.save') || !text.trim()) return;

            event.preventDefault();
            event.stopPropagation();
            void submit(onSave);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;

            event.stopPropagation();

            if (text === opened && !sending) onCancel();
          }}
        />
      )}
    >
      {/* Pierre mounts annotation content before attaching it, so focus waits a frame. */}
      <LazyMarkdownEditor
        label={label}
        compact
        value={text}
        onChange={(next) => {
          setText(next);
          onChange?.(next);
        }}
        isDisabled={sending}
        maxLength={MAX_REVIEW_TEXT}
        placeholder="What should change here?"
        autoFocus="end"
        // Among a file's lines the box lives inside CodeMirror, which owns that part of the page, so it
        // stays put there rather than move out to fill the window.
        focusMode={false}
      />
      {(failure || sendFailure) && (
        <p className="review-comment-failure" role="alert">
          {failure || sendFailure}
        </p>
      )}
      <BoxActions
        {...{ target, second, saveLabel, onCancel, sending, ready }}
        onSecond={(action) => void submit(action)}
      />
    </Form>
  );
};

type ReviewCommentCardProps = {
  label: string;
  text: string;
  status?: string;
  agent?: boolean;
  resolved?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
  onEdit?: () => void;
  onDelete: () => void;
  deleteLabel?: string;
};

export const ReviewCommentCard: FC<ReviewCommentCardProps> = ({
  label,
  text,
  status,
  agent,
  resolved,
  actions,
  children,
  onEdit,
  onDelete,
  deleteLabel = 'Delete',
}) => (
  <article
    className={resolved ? 'review-comment review-comment-resolved' : 'review-comment'}
    aria-label={`${agent ? 'Visor’s comment' : 'Comment'} on ${label}`}
  >
    <header className="review-comment-header">
      <span>
        {agent ? (
          <MascotMark className="review-comment-agent" />
        ) : (
          <MessageSquare size={16} aria-hidden="true" />
        )}{' '}
        {label}
        {status && <small className="review-comment-status">{status}</small>}
      </span>
      <div className="review-comment-actions">
        {actions}
        {onEdit && (
          <Button className="button button-quiet" onPress={onEdit}>
            <Pencil size={15} aria-hidden="true" /> Edit
          </Button>
        )}
        <Button className="button button-quiet" onPress={onDelete}>
          <Trash2 size={15} aria-hidden="true" /> {deleteLabel}
        </Button>
      </div>
    </header>
    <Markdown className="review-comment-text" text={text} />
    {children}
  </article>
);
