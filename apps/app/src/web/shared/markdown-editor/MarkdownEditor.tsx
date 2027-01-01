import type { EditorView } from '@codemirror/view';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useFieldVim } from '@visor/editor/vim/useFieldVim';
import { IMAGE_PROBLEMS, IMAGE_TYPES, MAX_IMAGES } from '@visor/shared/images/attachments';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { IconButton, SegmentTab } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { keyLabel, matchesAction, useKeybindings } from '@visor/ui/keys/keymap';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useVimPreference } from '@visor/ui/vim/preference';
import type { VimModeName } from '@visor/ui/vim/vim-modes';
import { VimMode } from '@visor/ui/vim/VimMode';
import { ImagePlus } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type {
  ComponentProps,
  FC,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  RefObject,
} from 'react';
import {
  FileTrigger,
  Label,
  TabList,
  TabPanel,
  Tabs,
  ToggleButton,
  ToggleButtonGroup,
  Toolbar,
} from 'react-aria-components';

import { ImageAttachments } from '~/web/shared/attachments/ImageAttachments';
import { imageFiles, readImage } from '~/web/shared/attachments/images';
import { Markdown } from '~/web/shared/markdown/Markdown';

import { editorHeightProps, useEditorHeight } from './editor-height';
import type { EditorSave } from './editor-save';
import { EditorShell, FocusToggle } from './EditorFocus';
import type { EditorFocus } from './EditorFocus';
import { EditorResize } from './EditorResize';
import { FocusSave, FocusSaveError } from './EditorSave';
import { focusWhenMounted } from './focus-markdown-editor';
import { FORMATS } from './formats';
import type { Format } from './formats';
import { applyEdit, editOf, insertText } from './markdown-editing';
import type { Edit } from './markdown-editing';
import { MarkdownField } from './MarkdownField';
import './assets/markdown-editor.css';

type MentionSuggestion = { id: string; label: string; icon?: ReactNode; markdown: string };

type MarkdownEditorProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  images?: ImageAttachment[];
  onImagesChange?: (images: ImageAttachment[]) => void;
  mentions?: {
    key: readonly unknown[];
    load: (query: string) => Promise<MentionSuggestion[]>;
    label?: string;
  };
  isDisabled?: boolean;
  maxLength: number;
  placeholder?: string;
  autoFocus?: boolean | 'end';
  defaultPreview?: boolean;
  /**
   * Uses toggle buttons instead of React Aria `Tabs`, for inside a CodeMirror editor. `Tabs` renders
   * its children into a hidden template whose patched `firstChild` breaks React's walk through a
   * focused contenteditable on commit, stopping page updates.
   */
  compact?: boolean;
  resizeKey?: string;
  save?: EditorSave;
  focusMode?: boolean;
  imagePolicy?: ComponentProps<typeof Markdown>['imagePolicy'];
};

const MENTION_QUERY = /(^|\s)@([\p{L}\p{N}._-]{0,30})$/u;

// The composer's Vim, starting in insert mode so typing works as usual. Enter in normal mode moves
// down a line: forms post on their buttons or their own keys, so a reflex can't send a half-written
// comment. A parent emptying the box after sending starts it over.
const useMarkdownVim = (value: string, onChange: (value: string) => void) => {
  const own = useRef(value);
  const vim = useFieldVim(useVimPreference(), {});

  const change = (next: string) => {
    own.current = next;
    onChange(next);
  };

  useEffect(() => {
    if (!value && own.current) {
      own.current = '';
      vim.insert();
    }
  });

  return { ...vim, change };
};

type MarkdownVim = ReturnType<typeof useMarkdownVim>;

type EditorText = {
  view: RefObject<EditorView | null>;
  apply: (edit: (current: Edit) => Edit) => void;
};

const useEditorText = (maxLength: number): EditorText => {
  const view = useRef<EditorView>(null);

  const apply = (edit: (current: Edit) => Edit) => {
    const editor = view.current;
    const next = editor && edit(editOf(editor));

    if (editor && next && next.text.length <= maxLength) applyEdit(editor, next);
  };

  return { view, apply };
};

type Mention = { query: string; start: number; top: number; left: number };

const MENTION_WIDTH = 240;

// oxlint-disable-next-line visor/comments -- CodeMirror replaces a waiting measure that has the same key, so closing can drop one about to open
const MENTION_MEASURE = 'mention';

const findMention = (view: EditorView, show: (mention: Mention | undefined) => void) => {
  const edit = editOf(view);
  const match = edit.start === edit.end ? MENTION_QUERY.exec(edit.text.slice(0, edit.start)) : null;

  if (!match || !view.hasFocus) {
    show(undefined);

    return;
  }

  const query = match[2] ?? '';
  const start = edit.start - query.length - 1;

  view.requestMeasure({
    key: MENTION_MEASURE,
    read: () => ({
      caret: view.coordsAtPos(start),
      panel: view.dom.closest('[data-markdown-editor-panel]')?.getBoundingClientRect(),
    }),
    write: ({ caret, panel }) => {
      if (!caret || !panel) return;

      show({
        query,
        start,
        top: caret.bottom - panel.top + 4,
        left: Math.min(caret.left - panel.left, panel.width - MENTION_WIDTH),
      });
    },
  });
};

const useMentions = (mentions: MarkdownEditorProps['mentions'], editor: EditorText) => {
  const [mention, setMention] = useState<Mention>();
  const [moved, setActive] = useState(0);
  const listId = useId();

  const suggestions = useQuery({
    queryKey: [...(mentions?.key ?? []), 'mentions', mention?.query],
    queryFn: () => mentions?.load(mention?.query ?? '') ?? Promise.resolve([]),
    enabled: Boolean(mentions && mention),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  const choices = mention ? (suggestions.data ?? []) : [];
  const active = Math.min(moved, Math.max(0, choices.length - 1));

  const trackMention = (view: EditorView, typing: boolean) => {
    if (!mentions) return;

    if (!typing) {
      setMention(undefined);

      return;
    }

    findMention(view, (next) => {
      if (next?.query !== mention?.query) setActive(0);

      setMention(next);
    });
  };

  const choose = (choice: MentionSuggestion) => {
    const view = editor.view.current;

    if (!view || !mention || suggestions.isPlaceholderData) return;

    const { text, end } = editOf(view);

    // oxlint-disable-next-line visor/comments -- the list is measured a frame after the typing, so a quick Enter can come before it
    if (text.slice(mention.start + 1, end) !== mention.query) return;

    const inserted = `${choice.markdown} `;
    const caret = mention.start + inserted.length;

    setMention(undefined);
    editor.apply((edit) => ({
      text: `${edit.text.slice(0, mention.start)}${inserted}${edit.text.slice(edit.end)}`,
      start: caret,
      end: caret,
    }));
  };

  const close = () => {
    editor.view.current?.requestMeasure({ key: MENTION_MEASURE, read: () => undefined });
    setMention(undefined);
  };

  const label = mentions?.label ?? 'People';

  return { mention, active, setActive, listId, label, choices, trackMention, choose, close };
};

type Mentions = ReturnType<typeof useMentions>;

const useImageAttach = (
  images: ImageAttachment[],
  onImagesChange: MarkdownEditorProps['onImagesChange'],
  editor: EditorText,
) => {
  const [error, setError] = useState<string>();

  const attach = async (files: File[]) => {
    if (!onImagesChange) return;

    setError(undefined);

    const room = MAX_IMAGES - images.length;

    if (!files.length) return;

    if (room <= 0) {
      setError(IMAGE_PROBLEMS.count);

      return;
    }

    try {
      const read = await Promise.all(files.slice(0, room).map(readImage));

      const references = read
        .map((_image, index) => `[Image #${images.length + index + 1}]`)
        .join(' ');

      onImagesChange([...images, ...read]);
      editor.apply((edit) => {
        const spacer = /\S$/.test(edit.text.slice(0, edit.start)) ? ' ' : '';

        return insertText(edit, `${spacer}${references}`);
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The image could not be attached.');
    }
  };

  const attachFiles = (transfer: DataTransfer | null, event: Event) => {
    const files = transfer && onImagesChange ? imageFiles(transfer.items) : [];

    if (!files.length) return false;

    event.preventDefault();
    void attach(files);

    return true;
  };

  return { error, attach, attachFiles };
};

const mentionKeyDown = (event: KeyboardEvent, list: Mentions) => {
  if (!list.choices.length) return false;

  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];

  if (step) {
    list.setActive((list.active + step + list.choices.length) % list.choices.length);

    return true;
  }

  const choice = list.choices[list.active];

  if ((event.key === 'Enter' || event.key === 'Tab') && choice) {
    list.choose(choice);

    return true;
  }

  if (event.key === 'Escape') {
    event.preventDefault();
    list.close();

    return true;
  }

  return false;
};

const formatKeyDown = (event: KeyboardEvent, editor: EditorText) => {
  const format = FORMATS.find((item) => item.keys && matchesAction(event, item.keys));

  if (!format) return false;

  editor.apply(format.apply);

  return true;
};

const formatLabel = (format: Format) => {
  const key = format.keys && keyLabel(format.keys);

  return key ? `${format.label} (${key})` : format.label;
};

type FormattingToolbarProps = {
  isDisabled?: boolean;
  canAttach: boolean;
  onFormat: (format: Format) => void;
  onAttach: (files: File[]) => void;
};

const FormattingToolbar: FC<FormattingToolbarProps> = ({
  isDisabled,
  canAttach,
  onFormat,
  onAttach,
}) => {
  useKeybindings();

  return (
    <Toolbar aria-label="Formatting" className="markdown-toolbar">
      {FORMATS.map((format) => (
        <IconButton
          key={format.label}
          label={formatLabel(format)}
          isDisabled={isDisabled}
          onPress={() => onFormat(format)}
        >
          <format.icon size={17} />
        </IconButton>
      ))}
      {canAttach && (
        <FileTrigger
          acceptedFileTypes={[...IMAGE_TYPES]}
          allowsMultiple
          onSelect={(files) => onAttach(files ? Array.from(files) : [])}
        >
          <IconButton label="Attach images" isDisabled={isDisabled}>
            <ImagePlus size={17} />
          </IconButton>
        </FileTrigger>
      )}
    </Toolbar>
  );
};

type EditorTextFieldProps = Pick<
  MarkdownEditorProps,
  'value' | 'isDisabled' | 'maxLength' | 'placeholder'
> & {
  labelId: string;
  focusOnMount: boolean | 'end';
  vim: MarkdownVim;
  editor: EditorText;
  list: Mentions;
  onFiles: (transfer: DataTransfer | null, event: Event) => boolean;
};

const EditorTextField: FC<EditorTextFieldProps> = ({ vim, editor, list, onFiles, ...field }) => {
  const typing = !vim.mode || vim.mode === 'insert';
  const active = list.choices[list.active] ? `${list.listId}-${list.active}` : undefined;

  return (
    <MarkdownField
      {...field}
      onChange={vim.change}
      viewRef={editor.view}
      menu={list.choices.length ? { id: list.listId, active } : undefined}
      vim={vim.extension}
      onFiles={onFiles}
      onUpdate={(view) => list.trackMention(view, typing)}
      onKeyDown={(event) => mentionKeyDown(event, list) || (typing && formatKeyDown(event, editor))}
    />
  );
};

type EditorBarProps = {
  label: string;
  labelId: string;
  mode: VimModeName | undefined;
  focus: EditorFocus | undefined;
  save: EditorSave | undefined;
  children?: ReactNode;
};

const EditorBar: FC<EditorBarProps> = ({ label, labelId, mode, focus, save, children }) => (
  <>
    <div className="markdown-editor-bar">
      <Label className="markdown-editor-label" id={labelId}>
        {label}
      </Label>
      <VimMode mode={mode} />
      <div className="markdown-editor-controls">
        {focus?.open && save && <FocusSave save={save} />}
        {children}
        {focus && <FocusToggle focus={focus} />}
      </div>
    </div>
    {focus?.open && <FocusSaveError save={save} />}
  </>
);

const landing = (previewing: boolean) => (previewing ? { [VIM.paneFocus]: true } : {});

const EditorTabs: FC<{ label: string; previewing: boolean }> = ({ label, previewing }) => (
  <TabList aria-label={`${label} view`} className="segmented markdown-editor-tabs">
    <SegmentTab id="write" className="segment">
      Write
    </SegmentTab>
    <SegmentTab id="preview" className="segment" {...landing(previewing)}>
      Preview
    </SegmentTab>
  </TabList>
);

type MarkdownPreviewProps = Pick<MarkdownEditorProps, 'value' | 'imagePolicy'>;

const MarkdownPreview: FC<MarkdownPreviewProps> = ({ value, imagePolicy }) => (
  <TabPanel id="preview" className="markdown-editor-panel markdown-editor-preview">
    {value.trim() ? (
      <Markdown text={value} imagePolicy={imagePolicy} />
    ) : (
      <p className="markdown-editor-empty">Nothing to preview.</p>
    )}
  </TabPanel>
);

const PlainTabs: FC<{
  label: string;
  previewing: boolean;
  onPreview: (previewing: boolean) => void;
}> = ({ label, previewing, onPreview }) => (
  <ToggleButtonGroup
    className="segmented markdown-editor-tabs"
    aria-label={`${label} view`}
    selectionMode="single"
    disallowEmptySelection
    selectedKeys={[previewing ? 'preview' : 'write']}
    onSelectionChange={(keys) => {
      const [key] = keys;

      if (key !== undefined) onPreview(key === 'preview');
    }}
  >
    <ToggleButton id="write" className="segment">
      Write
    </ToggleButton>
    <ToggleButton id="preview" className="segment" {...landing(previewing)}>
      Preview
    </ToggleButton>
  </ToggleButtonGroup>
);

const PlainPreview: FC<MarkdownPreviewProps> = ({ value, imagePolicy }) => (
  <div className="markdown-editor-panel markdown-editor-preview" data-markdown-editor-panel>
    {value.trim() ? (
      <Markdown text={value} imagePolicy={imagePolicy} />
    ) : (
      <p className="markdown-editor-empty">Nothing to preview.</p>
    )}
  </div>
);

const editorKeepsEscape = (event: ReactKeyboardEvent, vim: MarkdownVim, list: Mentions) =>
  event.key === 'Escape' &&
  (Boolean(vim.pending) ||
    (vim.mode !== undefined && vim.mode !== 'normal') ||
    list.choices.length > 0 ||
    (event.target instanceof Element && Boolean(event.target.closest('.cm-panels'))));

type MentionListProps = {
  list: Mentions;
};

const MentionList: FC<MentionListProps> = ({ list }) => (
  <ul
    className="mention-list"
    data-popup
    id={list.listId}
    role="listbox"
    aria-label={list.label}
    style={{ top: list.mention?.top, left: list.mention?.left }}
  >
    {list.choices.map((choice, index) => (
      <li
        key={choice.id}
        id={`${list.listId}-${index}`}
        role="option"
        aria-selected={index === list.active}
        className="mention-option"
        // Choosing must not blur the text first.
        onMouseDown={(event) => {
          event.preventDefault();
          list.choose(choice);
        }}
      >
        {choice.icon}
        {choice.label}
      </li>
    ))}
  </ul>
);

type EditorLayoutProps = Omit<EditorBarProps, 'children'> & {
  compact: boolean;
  pending: boolean;
  value: string;
  imagePolicy: MarkdownEditorProps['imagePolicy'];
  write: ReactNode;
  attachments: ReactNode;
  onWrite: () => void;
  onStartWriting: () => void;
  height: number | undefined;
  defaultPreview: boolean;
};

const startsWriting = (event: KeyboardEvent, vim: boolean) =>
  !event.defaultPrevented &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.altKey &&
  !event.shiftKey &&
  (event.key === 'Enter' || (vim && event.key === 'i')) &&
  event.target instanceof Element &&
  event.target.matches('.markdown-editor-tabs > *, .markdown-editor-preview');

type PreviewingOptions = Pick<
  EditorLayoutProps,
  'defaultPreview' | 'onWrite' | 'onStartWriting'
> & {
  vim: boolean;
};

const usePreviewing = ({ defaultPreview, vim, onWrite, onStartWriting }: PreviewingOptions) => {
  const [previewing, setPreviewing] = useState(defaultPreview);

  const preview = (next: boolean) => {
    setPreviewing(next);

    if (!next) onWrite();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!previewing || !startsWriting(event, vim)) return;

    // Kept from React Aria too, whose Enter on the Preview tab would pick it again.
    event.preventDefault();
    event.stopPropagation();
    setPreviewing(false);
    onStartWriting();
  };

  // A listener of its own, since React Aria's Tabs doesn't pass a key handler to its element.
  const keys = (root: HTMLElement | null) => {
    root?.addEventListener('keydown', onKeyDown);

    return () => root?.removeEventListener('keydown', onKeyDown);
  };

  return { previewing, preview, keys };
};

// The text stays mounted, hidden, while previewing, so Vim keeps its mode and undo history.
const CompactEditorLayout: FC<
  Pick<EditorLayoutProps, 'value' | 'imagePolicy' | 'write' | 'attachments'> & {
    bar: EditorBarProps;
    previewing: boolean;
    onPreview: (previewing: boolean) => void;
    keys: (root: HTMLElement | null) => (() => void) | undefined;
    vimAttributes: { [VIM.editor]?: string; [VIM.pending]?: boolean; [VIM.pane]: string };
    sized: ReturnType<typeof editorHeightProps>;
  }
> = ({
  bar,
  previewing,
  onPreview,
  keys,
  value,
  imagePolicy,
  vimAttributes,
  sized,
  write,
  attachments,
}) => {
  return (
    <div
      ref={keys}
      className="markdown-editor"
      {...vimAttributes}
      {...sized}
      {...{ [VIM.markdownEditor]: true }}
    >
      <EditorBar {...bar}>
        <PlainTabs label={bar.label} previewing={previewing} onPreview={onPreview} />
      </EditorBar>
      <div
        className="markdown-editor-panel"
        hidden={previewing}
        inert={previewing}
        data-markdown-editor-panel
      >
        {write}
      </div>
      {previewing && <PlainPreview value={value} imagePolicy={imagePolicy} />}
      {attachments}
    </div>
  );
};

const EditorLayout: FC<EditorLayoutProps> = ({
  compact,
  pending,
  value,
  imagePolicy,
  write,
  attachments,
  onWrite,
  onStartWriting,
  height,
  defaultPreview,
  ...bar
}) => {
  const vimAttributes = {
    [VIM.editor]: bar.mode,
    [VIM.pending]: pending || undefined,
    [VIM.pane]: 'off',
  };

  const sized = editorHeightProps(bar.focus?.open ? undefined : height);

  const { previewing, preview, keys } = usePreviewing({
    defaultPreview,
    vim: Boolean(bar.mode),
    onWrite,
    onStartWriting,
  });

  if (compact) {
    return (
      <CompactEditorLayout
        {...{ bar, previewing, value, imagePolicy, vimAttributes, sized, write, attachments, keys }}
        onPreview={preview}
      />
    );
  }

  return (
    <Tabs
      className="markdown-editor"
      selectedKey={previewing ? 'preview' : 'write'}
      {...vimAttributes}
      {...sized}
      onSelectionChange={(key) => preview(key === 'preview')}
      ref={keys}
      {...{ [VIM.markdownEditor]: true }}
    >
      <EditorBar {...bar}>
        <EditorTabs label={bar.label} previewing={previewing} />
      </EditorBar>
      <TabPanel
        id="write"
        className="markdown-editor-panel"
        shouldForceMount
        data-markdown-editor-panel
      >
        {write}
      </TabPanel>
      <MarkdownPreview value={value} imagePolicy={imagePolicy} />
      {attachments}
    </Tabs>
  );
};

type EditorWriteProps = EditorTextFieldProps & {
  place: string;
  canAttach: boolean;
  onAttach: (files: File[]) => void;
};

const EditorWrite: FC<EditorWriteProps> = ({ canAttach, onAttach, place, ...field }) => (
  <>
    <FormattingToolbar
      isDisabled={field.isDisabled}
      canAttach={canAttach}
      onFormat={(format) => field.editor.apply(format.apply)}
      onAttach={onAttach}
    />
    <EditorTextField {...field} />
    {field.list.choices.length > 0 && <MentionList list={field.list} />}
    <EditorResize place={place} />
  </>
);

type EditorAttachmentsProps = {
  error?: string;
  images: ImageAttachment[];
  onImagesChange?: (images: ImageAttachment[]) => void;
  isDisabled?: boolean;
};

const EditorAttachments: FC<EditorAttachmentsProps> = ({
  error,
  images,
  onImagesChange,
  isDisabled,
}) => (
  <>
    {error && <ErrorNotice>{error}</ErrorNotice>}
    {onImagesChange && (
      <ImageAttachments
        images={images}
        label="Images in the description"
        onRemove={
          isDisabled
            ? undefined
            : (index) => onImagesChange(images.filter((_image, position) => position !== index))
        }
      />
    )}
  </>
);

const writing = (editor: EditorText, vim: MarkdownVim, autoFocus: boolean | 'end') => ({
  onWrite: () => {
    if (autoFocus && editor.view.current) focusWhenMounted(editor.view.current);
  },
  onStartWriting: () => {
    vim.insert();

    if (editor.view.current) focusWhenMounted(editor.view.current);
  },
});

export const MarkdownEditor: FC<MarkdownEditorProps> = ({
  label,
  value,
  onChange,
  images = [],
  onImagesChange,
  mentions,
  isDisabled,
  maxLength,
  placeholder,
  autoFocus = false,
  defaultPreview = false,
  compact = false,
  resizeKey,
  save,
  focusMode = true,
  imagePolicy,
}) => {
  const place = resizeKey ?? label;
  const [height] = useEditorHeight(place);
  const vim = useMarkdownVim(value, onChange);
  const editor = useEditorText(maxLength);
  const list = useMentions(mentions, editor);
  const { error, attach, attachFiles } = useImageAttach(images, onImagesChange, editor);
  const labelId = useId();

  const write = (
    <EditorWrite
      labelId={labelId}
      value={value}
      isDisabled={isDisabled}
      maxLength={maxLength}
      placeholder={placeholder}
      focusOnMount={autoFocus}
      place={place}
      canAttach={Boolean(onImagesChange)}
      vim={vim}
      editor={editor}
      list={list}
      onAttach={(files) => void attach(files)}
      onFiles={attachFiles}
    />
  );

  const attachments = (
    <EditorAttachments
      error={error}
      images={images}
      onImagesChange={onImagesChange}
      isDisabled={isDisabled}
    />
  );

  return (
    <EditorShell
      label={label}
      save={save}
      focusMode={focusMode}
      keepsEscape={(event) => editorKeepsEscape(event, vim, list)}
    >
      {(focus) => (
        <EditorLayout
          compact={compact}
          label={label}
          labelId={labelId}
          focus={focus}
          save={save}
          mode={vim.mode}
          pending={Boolean(vim.pending)}
          value={value}
          imagePolicy={imagePolicy}
          write={write}
          attachments={attachments}
          height={height}
          defaultPreview={defaultPreview}
          {...writing(editor, vim, autoFocus)}
        />
      )}
    </EditorShell>
  );
};
