import { useRef } from 'react';

import { focusMarkdownEditor } from '~/web/shared/markdown-editor/focus-markdown-editor';
import { useUnsentText } from '~/web/shared/unsent-text/unsent-text';

export const useReplyBox = (about: string) => {
  const [body, setBody] = useUnsentText(`reply:${about}`);
  const form = useRef<HTMLFormElement>(null);

  const quote = (text: string) => {
    setBody((current) => (current.trim() ? `${current.trimEnd()}\n\n${text}` : text));
    form.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    focusMarkdownEditor(form.current);
  };

  return { body, setBody, form, quote };
};
