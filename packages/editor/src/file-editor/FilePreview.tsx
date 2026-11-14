import { IconButton } from '@visor/ui/controls';
import { createMotionReader } from '@visor/ui/vim/motions';
import { scrollPage } from '@visor/ui/vim/regions';
import { Eye } from 'lucide-react';
import {
  type FC,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { CodePicture } from '../browser/CodeImage';
import { useEditorHost } from '../host';
import { linkedPath } from '../tree/paths';
import type { FileSession } from './session';
import { watchSession } from './session';
import type { FilePreviewState, PreviewKind } from './useFilePreview';

// A link to another file opens it in the Code view rather than going to that address in the app.
const followLink = (event: MouseEvent, session: FileSession) => {
  const { target } = event;
  const href = target instanceof Element ? target.closest('a')?.getAttribute('href') : undefined;

  if (!href || /^[\w+.-]+:/.test(href)) return;

  event.preventDefault();

  const path = linkedPath(session.path, href);

  if (path) session.navigation.openFile(path);
};

type PreviewToggleProps = { preview: FilePreviewState };

export const PreviewToggle: FC<PreviewToggleProps> = ({ preview }) =>
  preview.kind ? (
    <IconButton label="Preview" aria-pressed={preview.covered} onPress={preview.toggle}>
      <Eye size={15} aria-hidden="true" />
    </IconButton>
  ) : null;

type PreviewBodyProps = {
  session: FileSession;
  kind: PreviewKind;
  /** Whether it takes the keys as it opens, and hands them back to the editor as it closes. */
  takeFocus: boolean;
  onClose: () => void;
};

// Esc goes back to the text rather than leaving Code, and Vim's motions scroll.
const usePreviewKeys = (session: FileSession, onClose: () => void) => {
  const [readMotion] = useState(createMotionReader);

  return (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();

      return;
    }

    const motion = session.vim ? readMotion(event.nativeEvent) : undefined;

    if (motion && motion !== 'pending') scrollPage(event.currentTarget, motion);
  };
};

const useLiveText = (session: FileSession, kind: PreviewKind) =>
  useSyncExternalStore(
    (listener) => watchSession(session, listener),
    () => (kind === 'markdown' ? (session.view?.state.doc.toString() ?? '') : ''),
  );

const PreviewBody: FC<PreviewBodyProps> = ({ session, kind, takeFocus, onClose }) => {
  const { MarkdownPreview } = useEditorHost();
  const box = useRef<HTMLDivElement>(null);
  const onKeyDown = usePreviewKeys(session, onClose);
  // Live, so a save, a reload or an agent's change shows here too.
  const text = useLiveText(session, kind);

  useEffect(() => {
    if (takeFocus) box.current?.focus();

    return () => session.view?.focus();
  }, [session, takeFocus]);

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- A region that scrolls by key, with its links inside it.
    <div
      ref={box}
      className="file-editor-preview"
      role="region"
      aria-label={`Preview of ${session.path}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onClick={(event) => followLink(event, session)}
    >
      {kind === 'markdown' && <MarkdownPreview text={text} />}
      {kind === 'image' && <CodePicture folder={session.folder} path={session.path} />}
    </div>
  );
};

type FilePreviewProps = {
  session: FileSession;
  preview: FilePreviewState;
  /** Whether an svg, whose picture shows from the start, takes the keys. Markdown always does. */
  takeFocus?: boolean;
};

/** A rendered view over the editor, which stays underneath it with its cursor, scroll and undo. */
export const FilePreview: FC<FilePreviewProps> = ({ session, preview, takeFocus }) =>
  preview.covered && preview.kind ? (
    <PreviewBody
      session={session}
      kind={preview.kind}
      takeFocus={preview.kind === 'markdown' || Boolean(takeFocus)}
      onClose={preview.close}
    />
  ) : null;
