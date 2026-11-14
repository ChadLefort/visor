import { type FC, useEffect, useRef, useState } from 'react';

import { OpenInEditor } from '../open-in/OpenInEditor';
import { codeImageUrl } from '../queries';

type CodePictureProps = { folder: string; path: string };

/** A picture in the project, fit to the pane. Only ever an image tag, so an svg's script can't run. */
export const CodePicture: FC<CodePictureProps> = ({ folder, path }) => {
  const [failed, setFailed] = useState(false);

  if (failed) return <p className="code-unavailable">Visor can’t show this image.</p>;

  return <img src={codeImageUrl(folder, path)} alt={path} onError={() => setFailed(true)} />;
};

type CodeImageProps = CodePictureProps & {
  /** The Code view's, with a status line, rather than the finder's preview. */
  editor?: boolean;
  /** It takes the keys when it opens, as an editor would, so the panes' and Space's keys work. */
  takeFocus?: boolean;
};

export const CodeImage: FC<CodeImageProps> = ({ folder, path, editor, takeFocus }) => {
  const view = useRef<HTMLDivElement>(null);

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
        <CodePicture key={`${folder}\0${path}`} folder={folder} path={path} />
      </div>
      {editor && (
        <div className="code-status">
          <span className="code-status-path">{path}</span>
          <OpenInEditor external compact folder={folder} path={path} />
        </div>
      )}
    </div>
  );
};
