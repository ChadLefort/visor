import { type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { ComponentProps, FC } from 'react';
import { Form } from 'react-aria-components';

import { LazyMarkdownEditor } from '~/web/shared/markdown-editor/LazyMarkdownEditor';

import type { useReplyBox } from './useReplyBox';

type FeedComposerProps = {
  reply: ReturnType<typeof useReplyBox>;
  post: (body: string) => Promise<unknown>;
  /** What to read again once the comment is posted. */
  queryKey: QueryKey;
  maxLength: number;
  placeholder: string;
  mentions: ComponentProps<typeof LazyMarkdownEditor>['mentions'];
};

/** The comment box at the end of a pull request's or issue's conversation. */
export const FeedComposer: FC<FeedComposerProps> = ({
  reply: { body, setBody, form },
  post,
  queryKey,
  maxLength,
  placeholder,
  mentions,
}) => {
  const client = useQueryClient();

  const send = useMutation({
    retry: false,
    mutationFn: () => post(body),
    onSuccess: () => {
      setBody('');
      void client.invalidateQueries({ queryKey });
    },
    // The comment stays in the box. No Try again: one that did post would post twice.
    onError: (error) => toast.error("Couldn't post your comment", { error }),
  });

  return (
    <Form
      ref={form}
      className="feed-card feed-composer"
      validationBehavior="aria"
      {...{ [VIM.pane]: true }}
      onSubmit={(event) => {
        event.preventDefault();

        if (body.trim()) send.mutate();
      }}
    >
      <LazyMarkdownEditor
        label="Add a comment"
        value={body}
        onChange={setBody}
        maxLength={maxLength}
        isDisabled={send.isPending}
        placeholder={placeholder}
        mentions={mentions}
      />
      <div className="feed-composer-actions">
        <Button
          className="button button-primary"
          type="submit"
          isDisabled={!body.trim() || send.isPending}
        >
          {send.isPending ? 'Commenting…' : 'Comment'}
        </Button>
      </div>
    </Form>
  );
};
