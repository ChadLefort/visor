import * as z from 'zod/mini';

import type { Cdp } from './cdp';

const DialogSchema = z.object({ type: z.string(), message: z.string() });

type Asked = z.output<typeof DialogSchema> & { agreed: boolean };

// oxlint-disable-next-line visor/comments -- Chrome stops the page while its dialog is up
// Chrome holds a page still while it asks something, and only answers the press once it is told.
export const answerDialogs = async (cdp: Cdp, agrees: (type: string) => boolean) => {
  const asked: Asked[] = [];

  cdp.on('Page.javascriptDialogOpening', (event) => {
    const dialog = DialogSchema.safeParse(event).data;
    const agreed = dialog !== undefined && agrees(dialog.type);

    if (dialog) asked.push({ ...dialog, agreed });

    cdp.send('Page.handleJavaScriptDialog', { accept: agreed }).catch(() => undefined);
  });
  cdp.on('Page.fileChooserOpened', () => {
    asked.push({ type: 'file', message: '', agreed: false });
  });
  await cdp.send('Page.enable');

  return asked;
};

export const agreesToLeave = (type: string) => type === 'alert' || type === 'beforeunload';

const WANTS_FILE =
  'The page wants a file from the owner’s computer, which the screen tool can’t pick yet, so ask the owner to do it';

export const answered = ({ type, message, agreed }: Asked, quoted: (message: string) => string) => {
  if (type === 'file') return WANTS_FILE;

  if (type === 'alert') return `The page said ${quoted(message)}`;

  const question =
    type === 'beforeunload'
      ? 'The page has changes it hasn’t saved and asked whether to leave'
      : `The page asked ${quoted(message)}`;

  return agreed
    ? `${question}, and it was accepted`
    : `${question}, and it was cancelled: do this again with accept true to agree`;
};
