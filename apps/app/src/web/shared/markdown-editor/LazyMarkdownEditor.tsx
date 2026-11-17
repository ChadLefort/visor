import { preloadable } from '@visor/ui/preloadable';
import { type ComponentProps, Suspense } from 'react';

import { ImageAttachments } from '@/web/shared/attachments/ImageAttachments';

import { editorHeightProps, useEditorHeight } from './editor-height';
import { FORMATS } from './formats';
import type { MarkdownEditor } from './MarkdownEditor';
import './assets/markdown-editor.css';

type MarkdownEditorProps = ComponentProps<typeof MarkdownEditor>;

// The editor brings CodeMirror and its Markdown preview, with the renderer, so it loads when a box
// first shows rather than with the page around it.
const Editor = preloadable(() =>
  import('./MarkdownEditor').then((module) => module.MarkdownEditor),
);

type StandInPanelProps = Pick<MarkdownEditorProps, 'value' | 'placeholder'> & {
  canAttach: boolean;
  previewing: boolean;
};

// The panel under the tabs: the preview's box, or the toolbar over the text.
const StandInPanel = ({ value, placeholder, canAttach, previewing }: StandInPanelProps) =>
  previewing ? (
    // The preview's own box, its text unformatted until the renderer arrives.
    <div className="markdown-editor-panel markdown-editor-preview" data-markdown-editor-panel>
      {value}
    </div>
  ) : (
    <div className="markdown-editor-panel" data-markdown-editor-panel>
      <div className="markdown-toolbar">
        {/* A blank square the size of each formatting button, and one for attaching images. */}
        {Array.from({ length: FORMATS.length + (canAttach ? 1 : 0) }, (_, index) => (
          <span key={index} className="icon-button" />
        ))}
      </div>
      {/* CodeMirror's own shape, so the editor's styles size it the same. */}
      <div className="markdown-editor-field">
        <div className="cm-editor">
          <div className="cm-scroller">
            <div className="cm-content markdown-editor-stand-in">
              {value || <span className="cm-placeholder">{placeholder}</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

// The editor's own shape while its code loads, so nothing around it moves when it arrives.
const EditorStandIn = ({
  label,
  value,
  placeholder,
  images = [],
  onImagesChange,
  isDisabled,
  resizeKey,
  defaultPreview,
  focusMode = true,
}: MarkdownEditorProps) => {
  // As tall as the owner dragged the editor here, so it doesn't jump when the editor loads.
  const [height] = useEditorHeight(resizeKey ?? label);

  return (
    <div className="markdown-editor" inert data-markdown-editor {...editorHeightProps(height)}>
      <div className="markdown-editor-bar">
        <span className="markdown-editor-label" data-setting-label>
          {label}
        </span>
        <div className="markdown-editor-controls">
          <div className="markdown-editor-tabs">
            <span className="markdown-editor-tab" data-selected={!defaultPreview || undefined}>
              Write
            </span>
            <span className="markdown-editor-tab" data-selected={defaultPreview || undefined}>
              Preview
            </span>
          </div>
          {focusMode && <span className="icon-button markdown-editor-focus" />}
        </div>
      </div>
      <StandInPanel
        value={value}
        placeholder={placeholder}
        canAttach={Boolean(onImagesChange)}
        previewing={Boolean(defaultPreview)}
      />
      {/* The editor's image chips, remove buttons and all, which inert keeps from doing anything. */}
      {onImagesChange && (
        <ImageAttachments
          images={images}
          label="Images in the description"
          onRemove={isDisabled ? undefined : () => undefined}
        />
      )}
    </div>
  );
};

export const LazyMarkdownEditor = (props: MarkdownEditorProps) => (
  <Suspense fallback={<EditorStandIn {...props} />}>
    <Editor {...props} />
  </Suspense>
);
