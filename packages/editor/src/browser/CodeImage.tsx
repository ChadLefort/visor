import { useEffect, useRef, useState } from 'react';
import type { FC } from 'react';

import { useFileVisit } from '../file-editor/useFileVisit';
import { OpenInEditor } from '../open-in/OpenInEditor';
import { codeImageUrl } from '../queries';

type CodePictureProps = { directory: string; path: string };

/** A picture in the project, fit to the pane. Only ever an image tag, so an svg's script can't run. */
export const CodePicture: FC<CodePictureProps> = ({ directory, path }) => {
  const [failed, setFailed] = useState(false);

  if (failed) return <p className="code-unavailable">Visor can’t show this image.</p>;

  return <img src={codeImageUrl(directory, path)} alt={path} onError={() => setFailed(true)} />;
};

type CodeImageProps = CodePictureProps & {
  editor?: boolean;
  takeFocus?: boolean;
};

export const CodeImage: FC<CodeImageProps> = ({ directory, path, editor, takeFocus }) => {
  const view = useRef<HTMLDivElement>(null);

  useFileVisit(directory, path, Boolean(editor));

  useEffect(() => {
    if (takeFocus) view.current?.focus({ preventScroll: true });
  }, [takeFocus, path]);

  return (
    <div
      ref={view}
      className="code-image-view"
      role="region"
      aria-label={path}
      tabIndex={0}
      data-code-image-view
    >
      <div className="code-image">
        <CodePicture key={`${directory}\0${path}`} directory={directory} path={path} />
      </div>
      {editor && (
        <div className="code-status">
          <span className="code-status-path">{path}</span>
          <OpenInEditor external compact folder={directory} path={path} />
        </div>
      )}
    </div>
  );
};
