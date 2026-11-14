import { useRef, useState } from 'react';

import { focusMarkdownEditor } from '@/web/shared/markdown-editor/focus-markdown-editor';

export const withQuote = (body: string, quote: string) =>
  body.trim() ? `${body.trimEnd()}\n\n${quote}` : quote;

// A quote goes to the end of the reply, which then takes the focus with the cursor after it.
export const useReplyBox = () => {
  const [body, setBody] = useState('');
  const form = useRef<HTMLFormElement>(null);

  const quote = (text: string) => {
    setBody((current) => withQuote(current, text));
    form.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    focusMarkdownEditor(form.current);
  };

  return { body, setBody, form, quote };
};
