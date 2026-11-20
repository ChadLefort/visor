import { IMAGE_TYPES } from '@visor/shared/images/attachments';
import { held } from '@visor/shared/keybindings';
import type { MentionSources } from '@visor/shared/mentions';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/messages';
import { errorText } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import { Button, IconButton, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { matchesAction, matchingChord } from '@visor/ui/keys/keymap';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { VIM_ATTRIBUTE as VIM, VIM_SELECTOR } from '@visor/ui/vim/dom';
import { useVimPreference } from '@visor/ui/vim/preference';
import { ArrowUp, ImagePlus, Paperclip, Square, TextCursorInput, X } from 'lucide-react';
import {
  type FC,
  type FormEvent,
  type FormEventHandler,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { FileTrigger, Form, Pressable, ToggleButton } from 'react-aria-components';

import { setVimPreference } from '@/web/keys/vim-preference';
import { useOpenModelPicker } from '@/web/runs/model/model-picker-opener';
import { PINNED_BAR } from '@/web/shared/layout/pinned-bar';
import { useRoomAbove } from '@/web/shared/layout/useRoomAbove';
import { useSpeechReady } from '@/web/speech/hooks';
import { RecordButton } from '@/web/speech/RecordButton';
import { useVoiceInput } from '@/web/speech/useVoiceInput';
import { FOCUS_COMPOSER } from '@/web/vim/command-ids';
import { usePaneJump } from '@/web/vim/usePaneJump';

import { MentionMenu } from '../mentions/MentionMenu';
import { type ComposerMentions, useMentionMenu } from '../mentions/useMentionMenu';
import { useMessageQuote } from '../QuoteContext';
import type { ScrollAction } from '../scroll-keys';
import { ComposerAttachments } from './ComposerAttachments';
import { ComposerEditor, type ComposerField } from './ComposerEditor';
import { ComposerMore, type ComposerUsage } from './ComposerMore';
import { matchingCommands, parseCommand, type SlashCommand } from './slash-commands';
import { toolbarKey } from './toolbar-keys';
import {
  type ComposerFiles,
  type ComposerImages,
  useComposerAttachments,
} from './useComposerAttachments';
import { useComposerVim } from './useComposerVim';
import '../assets/composer.css';

const VIM_LABELS = {
  insert: 'INSERT',
  normal: 'NORMAL',
  visual: 'VISUAL',
  'visual-line': 'V-LINE',
} as const;

type Working = { onStop: () => void; stopLabel: string; isStopping: boolean };

type ShellMode = {
  mode: 'shared' | 'private' | null;
  onModeChange: (mode: 'shared' | 'private' | null) => void;
  onRun: (command: string, shared: boolean) => void;
};

type ComposerFormProps = {
  shell?: ShellMode;
  onStopShell?: () => void;
  content: string;
  onChange: (content: string) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  authenticated: boolean;
  pending: boolean;
  sendDisabled: boolean;
  /** Says why Send won't send, like a model that can't run, in place of "Send message". */
  sendLabel?: string;
  error?: unknown;
  placeholder?: string;
  label?: string;
  children?: ReactNode;
  /** Chips above the text, like where a new chat works and what it's linked to. */
  chips?: ReactNode;
  /** Images to send with the message; attaching is off without it. */
  images?: ComposerImages;
  /** Files to send with the message, saved as they're attached; off without it. */
  files?: ComposerFiles;
  /** What was picked out of the browser pane, as chips; it counts as something to send. */
  picked?: {
    chips: ReactNode;
    /** Those picked for this message. What's waiting from Code can stay for days, so Stop still shows. */
    count: number;
  };
  fileMentions?: ComposerMentions;
  /** Linked instances and models that `@` can mention, beside the project's files. */
  mentionSources?: MentionSources;
  commands?: SlashCommand[];
  /** Vim's Ctrl+D and Ctrl+U scroll the conversation rather than the short composer. */
  onScroll?: (action: ScrollAction) => void;
  /** While Visor works, an empty composer offers Stop in place of Send. */
  working?: Working;
  /** Sends a voice message from any conversation; Visor only answers out loud in bot chats. */
  onVoice?: (content: string) => void;
  /** Swaps the draft with the one stashed for later, on the stash key. */
  onStash?: () => void;
  /** The editor's handle, for a page that moves focus to it itself. */
  field?: RefObject<ComposerField | null>;
  /** The account's usage, which a phone shows under its + menu. */
  usage?: ComposerUsage;
  /** The model a message goes to, which a phone's + menu names and opens the picker for. */
  model?: { name: string; detail?: string };
  /** Opens the page's link picker, from a phone's + menu. */
  onLink?: () => void;
  /** A phone shows the chips over its field even while idle, as a new chat needs its folder. */
  chipsAtRest?: boolean;
};

type SlashMenuOptions = {
  commands: SlashCommand[];
  content: string;
  onChange: (content: string) => void;
  field: RefObject<ComposerField | null>;
};

const useSlashMenu = ({ commands, content, onChange, field }: SlashMenuOptions) => {
  const menuId = useId();
  const [highlighted, setHighlighted] = useState(0);
  const [dismissed, setDismissed] = useState<string>();
  const matches = dismissed === content ? [] : matchingCommands(commands, content);
  const active = matches[Math.min(highlighted, matches.length - 1)];

  const runCommand = (command: SlashCommand, argument: string) => {
    if (command.isDisabled) return;

    command.run(argument);
    onChange('');
    setDismissed(undefined);
  };

  const choose = (command: SlashCommand) => {
    if (command.argument) {
      onChange(`/${command.name} `);
      field.current?.focus();

      return;
    }

    runCommand(command, '');
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!matches.length) return false;

    const next = event.key === 'ArrowDown' || matchesAction(event, 'picker.next');
    const previous = event.key === 'ArrowUp' || matchesAction(event, 'picker.previous');

    if (next || previous) {
      setHighlighted(
        (index) =>
          (Math.min(index, matches.length - 1) + (next ? 1 : -1) + matches.length) % matches.length,
      );
    } else if ((event.key === 'Enter' || event.key === 'Tab') && active) {
      choose(active);
    } else if (event.key === 'Escape') {
      setDismissed(content);
    } else return false;

    event.preventDefault();

    return true;
  };

  return { menuId, matches, active, runCommand, choose, onKeyDown, setHighlighted };
};

const useComposerForm = (
  {
    content,
    onChange,
    onSubmit,
    images,
    files,
    fileMentions,
    mentionSources,
    commands = [],
    onScroll,
    shell,
    onStopShell,
    onStash,
  }: ComposerFormProps,
  form: RefObject<HTMLFormElement | null>,
  field: RefObject<ComposerField | null>,
) => {
  const vimEnabled = useVimPreference();
  const attachment = useComposerAttachments(images, files);
  const menu = useSlashMenu({ commands: shell?.mode ? [] : commands, content, onChange, field });
  const send = () => form.current?.requestSubmit();

  const vim = useComposerVim({
    enabled: vimEnabled,
    field,
    onSubmit: send,
    onScroll,
    onLeave: () => leaveComposer(document.activeElement),
  });

  const mentions = useMentionMenu({
    files: shell?.mode ? undefined : fileMentions,
    sources: shell?.mode ? undefined : mentionSources,
    content: shell?.mode ? '' : content,
    onChange,
    field,
    typing: !vim.mode || vim.mode === 'insert',
  });

  // Palette only: Vim mode's i runs it, and a plain key bound here would fire while typing.
  useCommands([
    {
      id: FOCUS_COMPOSER,
      leader: 'leader.composer' as const,
      label: 'Focus the message box',
      icon: TextCursorInput,
      run: vim.insert,
    },
  ]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    if (shell?.mode) {
      event.preventDefault();
      shell.onRun(content, shell.mode === 'shared');
      vim.reset();

      return;
    }

    if (attachment.uploading.length || mentions.open) {
      event.preventDefault();

      return;
    }

    const parsed = parseCommand(commands, content);

    if (parsed) {
      event.preventDefault();
      menu.runCommand(parsed.command, parsed.argument);

      return;
    }

    onSubmit(event);
    vim.reset();
  };

  return {
    vimEnabled,
    attachment,
    menu,
    mentions,
    vim,
    submit,
    send,
    shell,
    onStash,
    shellKey: (event: KeyboardEvent) => shellKey(shell, content, onStopShell, event),
    shellInput: (text: string, empty: boolean) => shellInput(shell, text, empty),
  };
};

const shellInput = (shell: ShellMode | undefined, text: string, empty: boolean) => {
  if (shell && empty && text === '!' && shell.mode !== 'private') {
    shell.onModeChange(shell.mode === 'shared' ? 'private' : 'shared');

    return true;
  }

  return false;
};

const shellKey = (
  shell: ShellMode | undefined,
  content: string,
  onStopShell: (() => void) | undefined,
  event: KeyboardEvent,
) => {
  if (onStopShell && matchesAction(event, 'edit.stop-command')) {
    onStopShell();
    // Escape stays for Vim's normal mode; deleting past the start leaves shell mode.
  } else if (shell?.mode && event.key === 'Backspace' && !content) {
    shell.onModeChange(null);
  } else return false;

  event.preventDefault();

  return true;
};

type ComposerState = ReturnType<typeof useComposerForm>;

type Voice = ReturnType<typeof useVoiceInput>;

// Something typed, attached, quoted or picked, which folding the box away would hide.
const hasDraft = (props: ComposerFormProps, quoted: boolean) =>
  Boolean(
    props.content ||
    props.images?.value.length ||
    props.files?.value.length ||
    props.picked?.count ||
    quoted,
  );

// A mode, a recording, a send or a problem the owner should see.
const isBusy = (props: ComposerFormProps, composer: ComposerState, voice: Voice) =>
  Boolean(
    composer.shell?.mode ||
    composer.attachment.uploading.length ||
    composer.attachment.error ||
    voice.state !== 'idle' ||
    voice.error ||
    props.error ||
    props.pending ||
    props.sendLabel,
  );

/**
 * A phone's composer is always one row (`data-compact`); while it's in use its chips show above it
 * (`data-typing`), and a new chat shows them at rest (`data-chips`). See composer.css.
 */
const useCompactLayout = (props: ComposerFormProps, active: boolean) => {
  const quote = useMessageQuote();
  const compact = useIsMobile();
  const typing = active || hasDraft(props, Boolean(quote?.quote));

  return {
    compact,
    layout: compact
      ? {
          'data-compact': true,
          'data-typing': typing || undefined,
          'data-chips': props.chipsAtRest,
        }
      : {},
  };
};

/**
 * Whether a phone's composer is in use, which shows its chips over the field. A press or focus in it
 * opens it, and one that lands outside it folds the chips away. Focus alone can't say: iOS doesn't focus a tapped button, so the
 * editor's blur would fold the box away under the finger. What the composer opens in a portal, like
 * a menu or a sheet, counts as in it, since React passes their events up to it.
 */
const useComposerOpen = () => {
  const [open, setOpen] = useState(false);
  // The events the composer saw, since a press brings several, like a pointerdown and a focus.
  const [inside] = useState(() => new WeakSet<Event>());

  useEffect(() => {
    if (!open) return;

    let pending: Event[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Runs before React hands the same event to the composer, so it decides once they're done.
    const leave = (event: Event) => {
      pending.push(event);
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (pending.some((seen) => !inside.has(seen))) setOpen(false);

        pending = [];
      });
    };

    document.addEventListener('pointerdown', leave, true);
    document.addEventListener('focusin', leave, true);

    return () => {
      document.removeEventListener('pointerdown', leave, true);
      document.removeEventListener('focusin', leave, true);
      clearTimeout(timer);
    };
  }, [open, inside]);

  const stay = (event: SyntheticEvent) => {
    inside.add(event.nativeEvent);
  };

  // A press opens it once it lands, not as it starts: growing under the finger would move the field
  // out from under the tap that focuses it.
  const enter = (event: SyntheticEvent) => {
    stay(event);
    setOpen(true);
  };

  return {
    open,
    close: () => setOpen(false),
    onPointerDownCapture: stay,
    onClickCapture: enter,
    onFocusCapture: enter,
  };
};

export const ComposerForm: FC<ComposerFormProps> = (props) => {
  const { error, images, files } = props;
  const quote = useMessageQuote();
  const form = useRef<HTMLFormElement>(null);
  const ownField = useRef<ComposerField>(null);
  // The quote menu focuses the same editor, so share its ref when there is one.
  const field = quote?.composer ?? props.field ?? ownField;
  const composer = useComposerForm(props, form, field);
  const { attachment } = composer;
  const hearing = useSpeechReady()?.hearing;
  const voice = useVoiceInput((content) => props.onVoice?.(content));
  const { open, close, ...opening } = useComposerOpen();
  const { compact, layout } = useCompactLayout(props, open || isBusy(props, composer, voice));

  const jump = usePaneJump({ leader: 'leader.go-composer', icon: TextCursorInput });
  const parts = { props, composer, field, voice, onVoice: hearing ? props.onVoice : undefined };

  return (
    <Form
      ref={form}
      className="composer-wrap"
      {...{ [VIM.pane]: true }}
      {...jump}
      {...PINNED_BAR}
      {...layout}
      {...opening}
      onSubmit={(event) => {
        composer.submit(event);
        // Sent, its chips fold away once it's empty and idle.
        close();
      }}
    >
      {Boolean(error) && <ErrorNotice>{errorText(error)}</ErrorNotice>}
      {attachment.error && <ErrorNotice>{attachment.error}</ErrorNotice>}
      {voice.error && <ErrorNotice>{voice.error}</ErrorNotice>}
      {compact ? (
        <CompactComposer {...parts} />
      ) : (
        <div
          className="composer"
          {...{
            [VIM.editor]: composer.vim.mode,
            [VIM.pending]: composer.vim.pending ? true : undefined,
            [VIM.composer]: true,
          }}
          onDragOver={attachment.onDragOver}
          onDrop={attachment.onDrop}
          onKeyDownCapture={(event) =>
            toolbarKey(event, { mode: composer.vim.mode, pending: composer.vim.pending, field })
          }
        >
          <SlashMenu menu={composer.menu} />
          <MentionMenu menu={composer.mentions} />
          {!composer.shell?.mode && (
            <>
              {props.chips}
              <ComposerQuote />
              <ComposerAttachments images={images} files={files} uploading={attachment.uploading}>
                {props.picked?.chips}
              </ComposerAttachments>
            </>
          )}
          <ComposerInput {...props} composer={composer} field={field} />
          {/* Shown once Whisper is set up, so the mic never offers what can't be heard. */}
          <ComposerToolbar
            {...props}
            onVoice={hearing ? props.onVoice : undefined}
            composer={composer}
            voice={voice}
          />
        </div>
      )}
    </Form>
  );
};

type ComposerParts = {
  props: ComposerFormProps;
  composer: ComposerState;
  field: RefObject<ComposerField | null>;
  voice: Voice;
  onVoice?: (content: string) => void;
};

// The vim attributes and keys a composer box carries, wide or compact.
const boxProps = ({ composer, field }: ComposerParts) => ({
  [VIM.editor]: composer.vim.mode,
  [VIM.pending]: composer.vim.pending ? true : undefined,
  [VIM.composer]: true,
  onDragOver: composer.attachment.onDragOver,
  onDrop: composer.attachment.onDrop,
  onKeyDownCapture: (event: ReactKeyboardEvent<HTMLElement>) =>
    toolbarKey(event, { mode: composer.vim.mode, pending: composer.vim.pending, field }),
});

/**
 * A phone's composer: one row of +, the field, the mic and Send, with one thin row of chips above it,
 * like the model, its effort and the folder, that shows while it's in use. The + menu holds the rest.
 */
const CompactComposer = (parts: ComposerParts) => {
  const { props, composer, field, voice, onVoice } = parts;
  const { attachment, shell } = composer;
  const openModelPicker = useOpenModelPicker();

  return (
    <div className="composer" {...boxProps(parts)}>
      <SlashMenu menu={composer.menu} />
      <MentionMenu menu={composer.mentions} />
      <div
        className="composer-chips"
        role="group"
        aria-label="Message settings"
        {...{ [VIM.pane]: true, [VIM.controls]: true }}
      >
        {props.children}
        {!shell?.mode && props.chips}
        <ShellModeControls shell={shell} />
      </div>
      <div className="composer-pill">
        {!shell?.mode && (
          <>
            <ComposerQuote />
            <ComposerAttachments
              images={props.images}
              files={props.files}
              uploading={attachment.uploading}
            >
              {props.picked?.chips}
            </ComposerAttachments>
          </>
        )}
        <div className="composer-row">
          <ComposerMore
            attach={
              !shell?.mode && (props.images || props.files)
                ? { files: Boolean(props.files), onAttach: (list) => void attachment.attach(list) }
                : undefined
            }
            onLink={shell?.mode ? undefined : props.onLink}
            shell={
              shell && {
                on: Boolean(shell.mode),
                onToggle: () => {
                  shell.onModeChange(shell.mode ? null : 'shared');
                  field.current?.focus();
                },
              }
            }
            model={props.model && { ...props.model, onOpen: openModelPicker }}
            usage={props.usage}
          />
          <ComposerInput {...props} composer={composer} field={field} />
          {!shell?.mode && onVoice && <RecordButton voice={voice} />}
          <SendOrStop {...props} composer={composer} />
        </div>
      </div>
    </div>
  );
};

type SlashMenuProps = { menu: ComposerState['menu'] };

const SlashMenu = ({ menu }: SlashMenuProps) => {
  const { menuId, matches, active } = menu;
  const ref = useRoomAbove<HTMLUListElement>(matches.length > 0);

  if (!matches.length) return null;

  return (
    <ul
      ref={ref}
      id={menuId}
      className="slash-menu"
      role="listbox"
      aria-label="Commands"
      data-popup
    >
      {/* A press, not a pointerdown, so a finger scrolling the menu doesn't pick a command. */}
      {matches.map((command) => (
        <Pressable key={command.name} preventFocusOnPress onPress={() => menu.choose(command)}>
          <li
            id={`${menuId}-${command.name}`}
            role="option"
            tabIndex={-1}
            aria-selected={command === active}
            ref={
              command === active ? (item) => item?.scrollIntoView({ block: 'nearest' }) : undefined
            }
            aria-disabled={command.isDisabled || undefined}
            className="slash-option"
          >
            <span className="slash-name mono">
              /{command.name}
              {command.argument && <span> {command.argument}</span>}
            </span>
            <span className="slash-description">{command.description}</span>
          </li>
        </Pressable>
      ))}
    </ul>
  );
};

const leaveComposer = (from: EventTarget | null) => {
  const conversation =
    from instanceof Element
      ? from.closest('[data-conversation-panel]')?.querySelector<HTMLElement>(VIM_SELECTOR.scroll)
      : undefined;

  if (conversation) conversation.focus();
  else if (from instanceof HTMLElement) from.blur();
};

type ComposerInputProps = Pick<
  ComposerFormProps,
  | 'label'
  | 'content'
  | 'authenticated'
  | 'placeholder'
  | 'onChange'
  | 'fileMentions'
  | 'mentionSources'
> & { composer: ComposerState; field: RefObject<ComposerField | null> };

const NO_SOURCES: MentionSources = { instances: [], models: [] };

const chipSources = ({ fileMentions, mentionSources }: ComposerInputProps) =>
  fileMentions || mentionSources
    ? {
        ...(mentionSources ?? NO_SOURCES),
        files: fileMentions?.value.map((file) => file.path) ?? [],
      }
    : undefined;

// Vim's own keys come after these, in the editor.
const composerKeyDown = (composer: ComposerState, event: KeyboardEvent) => {
  const { menu, mentions, vim } = composer;

  if (composer.shellKey(event) || mentions.onKeyDown(event) || menu.onKeyDown(event)) return true;

  if (composer.onStash && matchesAction(event, 'edit.stash')) {
    event.preventDefault();
    composer.onStash();

    return true;
  }

  // Enter sends and Shift+Enter adds a line, like in Visor (the keymap can change it). Vim's normal
  // mode keeps a plain key like Enter. A phone's keyboard has no Shift+Return, so there Return
  // adds a line and the send button, or ⌘Return on an iPad's keyboard, sends.
  const typing = !vim.mode || vim.mode === 'insert';
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const chord = event.isComposing ? undefined : matchingChord(event, 'edit.send');

  if (chord && (held(chord) || (typing && !touch))) {
    event.preventDefault();
    composer.send();

    return true;
  }

  return false;
};

const ComposerInput = (props: ComposerInputProps) => {
  const { label = 'Message Visor', content, authenticated, placeholder, onChange } = props;
  const { composer, field } = props;
  const { menu, mentions, vim } = composer;
  const { menuId, matches, active } = menu;

  return (
    <ComposerEditor
      ref={field}
      value={content}
      bash={Boolean(composer.shell?.mode)}
      onTextInput={composer.shellInput}
      onChange={(value) => {
        menu.setHighlighted(0);
        onChange(value);
      }}
      onSelectionChange={mentions.onSelectionChange}
      label={label}
      placeholder={placeholder}
      isDisabled={!authenticated}
      maxLength={MAX_MESSAGE_LENGTH}
      menu={
        mentions.popup ??
        (matches.length
          ? { id: menuId, ...(active ? { active: `${menuId}-${active.name}` } : {}) }
          : undefined)
      }
      onKeyDown={(event) => composerKeyDown(composer, event)}
      onPaste={composer.shell?.mode ? () => {} : composer.attachment.onPaste}
      vim={vim.extension}
      mentions={composer.shell?.mode ? undefined : chipSources(props)}
    />
  );
};

type ComposerToolbarProps = Pick<
  ComposerFormProps,
  | 'content'
  | 'images'
  | 'files'
  | 'picked'
  | 'pending'
  | 'sendDisabled'
  | 'sendLabel'
  | 'working'
  | 'children'
  | 'onVoice'
> & { composer: ComposerState; voice: ReturnType<typeof useVoiceInput> };

const ComposerToolbar = ({
  content,
  images,
  files,
  picked,
  pending,
  sendDisabled,
  sendLabel,
  working,
  children,
  composer,
  onVoice,
  voice,
}: ComposerToolbarProps) => (
  // Its own row of controls under the text, which Ctrl+J and j on the last line move down to.
  <div className="composer-toolbar" {...{ [VIM.pane]: true, [VIM.controls]: true }}>
    {!composer.shell?.mode && (
      <AttachmentButton images={images} files={files} attachment={composer.attachment} />
    )}
    {children}
    <ShellModeControls shell={composer.shell} />
    <VimToggle enabled={composer.vimEnabled} vim={composer.vim} />
    {!composer.shell?.mode && onVoice && <RecordButton voice={voice} />}
    <SendOrStop
      {...{ content, images, files, picked, pending, sendDisabled, sendLabel, working, composer }}
    />
  </div>
);

type SendOrStopProps = Pick<
  ComposerFormProps,
  'content' | 'images' | 'files' | 'picked' | 'pending' | 'sendDisabled' | 'sendLabel' | 'working'
> & { composer: ComposerState };

// While Visor works, an empty box offers Stop in place of Send.
const SendOrStop = ({
  content,
  images,
  files,
  picked,
  pending,
  sendDisabled,
  sendLabel,
  working,
  composer,
}: SendOrStopProps) =>
  working &&
  !content.trim() &&
  (composer.shell?.mode || (!images?.value.length && !files?.value.length && !picked?.count)) ? (
    <StopButton working={working} />
  ) : (
    // A message waits for its files to finish saving.
    <SendButton
      pending={pending}
      label={sendLabel}
      sendDisabled={
        sendDisabled || composer.attachment.uploading.length > 0 || composer.mentions.open
      }
    />
  );

type AttachmentButtonProps = Pick<ComposerFormProps, 'images' | 'files'> & {
  attachment: ComposerState['attachment'];
};

const AttachmentButton: FC<AttachmentButtonProps> = ({ images, files, attachment }) => {
  if (!images && !files) return null;

  return (
    <FileTrigger
      acceptedFileTypes={files ? undefined : [...IMAGE_TYPES]}
      allowsMultiple
      onSelect={(list) => void attachment.attach(list ? Array.from(list) : [])}
    >
      <IconButton
        label={files ? 'Attach files' : 'Attach images'}
        className="composer-attach"
        placement="top"
      >
        {files ? <Paperclip size={18} /> : <ImagePlus size={18} />}
      </IconButton>
    </FileTrigger>
  );
};

const ShellModeControls: FC<{ shell?: ShellMode }> = ({ shell }) => {
  if (!shell?.mode) return null;

  return (
    <>
      <ToggleButton
        className="vim-toggle bash-toggle"
        aria-description="Share the command with the agent"
        isSelected={shell.mode === 'shared'}
        onChange={(shared) => shell.onModeChange(shared ? 'shared' : 'private')}
      >
        {shell.mode === 'shared' ? 'bash' : 'bash, not shared'}
      </ToggleButton>
      <IconButton label="Exit shell mode" onPress={() => shell.onModeChange(null)}>
        <X size={16} />
      </IconButton>
    </>
  );
};

type VimToggleProps = { enabled: boolean; vim: ComposerState['vim'] };

const VimToggle = ({ enabled, vim }: VimToggleProps) => (
  <TooltipTrigger>
    <ToggleButton
      className="vim-toggle"
      isSelected={enabled}
      onChange={setVimPreference}
      aria-label="Vim mode"
    >
      {vim.mode ? VIM_LABELS[vim.mode] : 'VIM'}
      {vim.pending && <span className="vim-pending">{vim.pending}</span>}
    </ToggleButton>
    <Tooltip placement="top">
      {enabled ? 'Vim mode on. Esc for normal mode' : 'Turn on Vim mode'}
    </Tooltip>
  </TooltipTrigger>
);

type StopButtonProps = { working: Working };

const StopButton = ({ working }: StopButtonProps) => (
  <TooltipTrigger>
    <Button
      className="send-button stop-button"
      aria-label={working.stopLabel}
      isDisabled={working.isStopping}
      onPress={working.onStop}
    >
      <Square size={14} fill="currentColor" />
    </Button>
    <Tooltip>{working.stopLabel}</Tooltip>
  </TooltipTrigger>
);

type SendButtonProps = { pending: boolean; sendDisabled: boolean; label?: string };

const SendButton = ({ pending, sendDisabled, label = 'Send message' }: SendButtonProps) => {
  const text = pending ? 'Sending message' : label;

  return (
    <TooltipTrigger>
      <Button className="send-button" type="submit" isDisabled={sendDisabled} aria-label={text}>
        <ArrowUp size={20} />
      </Button>
      <Tooltip>{text}</Tooltip>
    </TooltipTrigger>
  );
};

const ComposerQuote = () => {
  const quote = useMessageQuote();

  if (!quote?.quote) return null;

  return (
    <div className="composer-quote" role="group" aria-label="Quoted text">
      <div>
        <span>Quoting</span>
        <blockquote>{quote.quote}</blockquote>
      </div>
      <IconButton
        label="Remove quote"
        onPress={() => {
          quote.clear();
          quote.composer.current?.focus();
        }}
      >
        <X size={18} />
      </IconButton>
    </div>
  );
};
