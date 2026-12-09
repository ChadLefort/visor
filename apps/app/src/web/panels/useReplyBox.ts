import { useRef, useState } from 'react';

import { focusMarkdownEditor } from '~/web/shared/markdown-editor/focus-markdown-editor';

export const useReplyBox = () => {
  const [body, setBody] = useState('');
  const form = useRef<HTMLFormElement>(null);

  const quote = (text: string) => {
    setBody((current) => (current.trim() ? `${current.trimEnd()}\n\n${text}` : text));
    form.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    focusMarkdownEditor(form.current);
  };

  return { body, setBody, form, quote };
};
