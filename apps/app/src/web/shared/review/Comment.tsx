import { Button } from '@visor/ui/controls';
import { matchesAction } from '@visor/ui/keys/keymap';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { MessageSquare, Pencil, Send, Trash2 } from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';
import { Form } from 'react-aria-components';

import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';
import { Markdown } from '@/web/shared/markdown/Markdown';

import '@/web/shared/review/assets/review.css';

type ReviewCommentEditorProps = {
  label: string;
  initialText: string;
  saveLabel?: string;
  compact?: boolean;
  /** Each change, for keeping what's typed past this box closing. */
  onChange?: (text: string) => void;
  onSave: (text: string) => void;
  /** Sends it right away, for where comments can also wait for the next message. */
  send?: { label: string; onSend: (text: string) => void; target?: ReactNode };
  onCancel: () => void;
};

export const ReviewCommentEditor: FC<ReviewCommentEditorProps> = ({
  label,
  initialText,
  saveLabel = 'Save comment',
  compact,
  onChange,
  onSave,
  send,
  onCancel,
}) => {
  const [text, setText] = useState(initialText);

  return (
    <Form
      className="review-comment-editor"
      validationBehavior="aria"
      onSubmit={(event) => {
        event.preventDefault();

        if (text.trim()) onSave(text);
      }}
      render={(domProps) => (
        <form
          {...domProps}
          onKeyDown={(event) => {
            // Esc only closes a box with nothing to lose; Cancel does it for one that has.
            if (event.key === 'Escape') {
              event.stopPropagation();

              if (text === initialText) onCancel();
            } else if (matchesAction(event, 'edit.save') && text.trim()) {
              event.preventDefault();
              onSave(text);
            }
          }}
        />
      )}
    >
      {/* Pierre mounts annotation content before attaching it, so focus waits a frame. */}
      <LazyMarkdownEditor
        label={label}
        compact={compact}
        value={text}
        onChange={(next) => {
          setText(next);
          onChange?.(next);
        }}
        maxLength={4000}
        placeholder="What should change here?"
        autoFocus
        // Among a file's lines the box lives inside CodeMirror, which owns that part of the page, so it
        // stays put there rather than move out to fill the window.
        focusMode={!compact}
      />
      <div className="review-comment-actions">
        {send?.target && <div className="review-comment-target">{send.target}</div>}
        <Button className="button button-quiet" onPress={onCancel}>
          Cancel
        </Button>
        {send && (
          <Button className="button" isDisabled={!text.trim()} onPress={() => send.onSend(text)}>
            <Send size={15} aria-hidden="true" /> {send.label}
          </Button>
        )}
        <Button className="button button-primary" type="submit" isDisabled={!text.trim()}>
          {saveLabel}
        </Button>
      </div>
    </Form>
  );
};

type ReviewCommentCardProps = {
  label: string;
  text: string;
  /** Beside the label, for a comment that's past being a draft. */
  status?: string;
  agent?: boolean;
  /** Dealt with, so it fades back until it's dismissed. */
  resolved?: boolean;
  /** Buttons of its own, before Delete. */
  actions?: ReactNode;
  /** Its thread, under the text. */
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
          <SentinelMark className="review-comment-agent" />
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
