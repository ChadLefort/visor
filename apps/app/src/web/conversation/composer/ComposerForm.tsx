import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import type { MentionSources } from '@visor/shared/composer/mentions';
import {
  matchingCommands,
  parseCommand,
  typedCommand,
} from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';
import { IMAGE_TYPES } from '@visor/shared/images/attachments';
import { definition, held } from '@visor/shared/navigation/keybindings';
import { errorText } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import { IconButton, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import {
  PANEL_TIMING,
  prefersReducedMotion,
  settleHeight,
} from '@visor/ui/controls/disclosure-motion';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { matchesAction, matchingChord } from '@visor/ui/keys/keymap';
import { coarsePointer } from '@visor/ui/responsive/media-query';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { VIM_ATTRIBUTE as VIM, VIM_SELECTOR } from '@visor/ui/vim/dom';
import { useVimPreference } from '@visor/ui/vim/preference';
import { vimModeLabel } from '@visor/ui/vim/vim-modes';
import { ArrowUp, ImagePlus, Paperclip, Square, TextCursorInput, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type {
  EventHandler,
  FC,
  FocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  RefObject,
  SyntheticEvent,
} from 'react';
import { Button, FileTrigger, Form, Pressable, ToggleButton } from 'react-aria-components';

import { useMenuKeys } from '~/web/conversation/useMenuKeys';
import { useRoomAbove } from '~/web/conversation/useRoomAbove';
import { setVimPreference } from '~/web/keys/vim-preference';
import { PINNED_BAR } from '~/web/shared/layout/pinned-bar';
import { FOCUS_COMPOSER } from '~/web/vim/command-ids';
import { usePaneJump } from '~/web/vim/usePaneJump';

import { MentionMenu } from '../mentions/MentionMenu';
import { useMentionMenu } from '../mentions/useMentionMenu';
import type { ComposerMentions } from '../mentions/useMentionMenu';
import { useMessageQuote } from '../QuoteContext';
import type { ScrollAction } from '../scroll-keys';
import { ComposerChipsContext } from './composer-chips';
import type { ComposerPicker } from './composer-pickers';
import { ComposerAttachments } from './ComposerAttachments';
import { ComposerDictation } from './ComposerDictation';
import { ComposerEditor } from './ComposerEditor';
import type { ComposerField } from './ComposerEditor';
import { ComposerMore } from './ComposerMore';
import { DictateButton } from './DictateButton';
import { markScrollEdges } from './scroll-edges';
import { toolbarKey } from './toolbar-keys';
import { useComposerAttachments } from './useComposerAttachments';
import type { ComposerFiles, ComposerImages } from './useComposerAttachments';
import { useComposerDictation } from './useComposerDictation';
import type { ComposerDictation as Dictating, VoiceModeSwitch } from './useComposerDictation';
import { useComposerVim } from './useComposerVim';
import '../assets/composer.css';

type Working = { onStop: () => void; stopLabel: string; isStopping: boolean };

type ShellMode = {
  mode: 'shared' | 'private' | null;
  onModeChange: (mode: 'shared' | 'private' | null) => void;
  onRun: (command: string, shared: boolean) => void;
};

type ComposerFormProps = {
  shell?: ShellMode;
  voiceMode?: VoiceModeSwitch;
  onStopShell?: () => void;
  content: string;
  onChange: (content: string) => void;
  onSubmit: EventHandler<SyntheticEvent<HTMLFormElement>>;
  authenticated: boolean;
  pending: boolean;
  sendDisabled: boolean;
  sendLabel?: string;
  error?: unknown;
  placeholder?: string;
  label?: string;
  children?: ReactNode;
  chips?: ReactNode;
  images?: ComposerImages;
  files?: ComposerFiles;
  picked?: {
    chips: ReactNode;
    count: number;
  };
  fileMentions?: ComposerMentions;
  mentionSources?: MentionSources;
  commands?: SlashCommand[];
  onScroll?: (action: ScrollAction) => void;
  working?: Working;
  onVoice?: (content: string) => void;
  onStash?: () => void;
  field?: RefObject<ComposerField | null>;
  pickers?: ComposerPicker[];
  slim?: boolean;
};

type SlashMenuOptions = {
  commands: SlashCommand[];
  content: string;
  onChange: (content: string) => void;
  field: RefObject<ComposerField | null>;
};

const useSlashMenu = ({ commands, content, onChange, field }: SlashMenuOptions) => {
  const menuId = useId();
  const [dismissed, setDismissed] = useState<string>();
  const matches = dismissed === content ? [] : matchingCommands(commands, content);

  const runCommand = (command: SlashCommand, argument: string) => {
    if (command.isDisabled) return;

    command.run(argument);
    onChange('');
    setDismissed(undefined);
  };

  const choose = (command: SlashCommand) => {
    if (command.argument) {
      onChange(`${typedCommand(command)} `);
      field.current?.focus();

      return;
    }

    runCommand(command, '');
  };

  const keys = useMenuKeys({
    open: matches.length > 0,
    count: matches.length,
    choose: (index) => choose(matches[index]),
    dismiss: () => setDismissed(content),
  });

  return {
    menuId,
    matches,
    active: matches[keys.activeIndex],
    runCommand,
    choose,
    onKeyDown: keys.onKeyDown,
    setHighlighted: keys.setHighlighted,
  };
};

type SubmitContext = {
  shell: ShellMode | undefined;
  content: string;
  commands: SlashCommand[];
  uploading: boolean;
  mentionsOpen: boolean;
  runCommand: (command: SlashCommand, argument: string) => void;
  onSubmit: EventHandler<SyntheticEvent<HTMLFormElement>>;
  resetVim: () => void;
};

const submitComposer = (event: SyntheticEvent<HTMLFormElement>, context: SubmitContext) => {
  const { shell, content, commands, uploading, mentionsOpen, runCommand, onSubmit, resetVim } =
    context;

  if (shell?.mode) {
    event.preventDefault();
    shell.onRun(content, shell.mode === 'shared');
    resetVim();

    return;
  }

  if (uploading || mentionsOpen) {
    event.preventDefault();

    return;
  }

  const parsed = parseCommand(commands, content);

  if (parsed) {
    event.preventDefault();
    runCommand(parsed.command, parsed.argument);

    return;
  }

  onSubmit(event);
  resetVim();
};

// Palette only: Vim mode's i runs it, and a plain key bound here would fire while typing.
const useFocusComposerCommand = (run: () => void) =>
  useCommands([
    {
      id: FOCUS_COMPOSER,
      leader: 'leader.composer' as const,
      label: definition('leader.composer').label,
      icon: TextCursorInput,
      run,
    },
  ]);

const useComposerForm = (
  props: ComposerFormProps,
  form: RefObject<HTMLFormElement | null>,
  field: RefObject<ComposerField | null>,
  onLeave: () => void,
) => {
  const { content, onChange, onSubmit, images, files, fileMentions, mentionSources } = props;
  const { commands = [], onScroll, shell, onStopShell, onStash } = props;
  const vimEnabled = useVimPreference();
  const attachment = useComposerAttachments(images, files);
  const menu = useSlashMenu({ commands: shell?.mode ? [] : commands, content, onChange, field });
  const send = () => form.current?.requestSubmit();

  const vim = useComposerVim({
    enabled: vimEnabled,
    field,
    onSubmit: send,
    onScroll,
    onLeave: () => {
      leaveComposer(document.activeElement);
      onLeave();
    },
  });

  const mentions = useMentionMenu({
    files: shell?.mode ? undefined : fileMentions,
    sources: shell?.mode ? undefined : mentionSources,
    content: shell?.mode ? '' : content,
    onChange,
    field,
    typing: !vim.mode || vim.mode === 'insert',
  });

  useFocusComposerCommand(vim.insert);

  const submit = (event: SyntheticEvent<HTMLFormElement>) =>
    submitComposer(event, {
      shell,
      content,
      commands,
      uploading: attachment.uploading.length > 0,
      mentionsOpen: mentions.open,
      runCommand: menu.runCommand,
      onSubmit,
      resetVim: vim.reset,
    });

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

const hasDraft = (props: ComposerFormProps, quoted: boolean) =>
  Boolean(
    props.content ||
    props.images?.value.length ||
    props.files?.value.length ||
    props.picked?.count ||
    quoted,
  );

const isBusy = (props: ComposerFormProps, composer: ComposerState, dictating: Dictating) =>
  Boolean(
    composer.shell?.mode ||
    composer.attachment.uploading.length ||
    composer.attachment.error ||
    dictating.active ||
    dictating.error ||
    props.error ||
    props.pending ||
    props.sendLabel,
  );

const useComposerLayout = (props: ComposerFormProps, active: boolean) => {
  const quote = useMessageQuote();
  const compact = useIsMobile();
  const typing = active || hasDraft(props, Boolean(quote?.quote));

  if (compact) {
    return { compact, layout: { 'data-compact': true, 'data-typing': typing || undefined } };
  }

  return { compact, layout: props.slim && !typing ? { 'data-slim': true } : {} };
};

const GROWN =
  ':scope > .composer-pill > :not(.composer-row, .composer-toolbar), .composer-toolbar > *';

const useHeightMotion = (slim: boolean) => {
  const box = useRef<HTMLDivElement>(null);
  const height = useRef(0);

  useEffect(() => {
    const element = box.current;

    if (!element || typeof ResizeObserver !== 'function') return;

    const observer = new ResizeObserver(() => {
      height.current = element.offsetHeight;
    });

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = box.current;

    if (!element || !height.current || typeof element.animate !== 'function') return;

    settleHeight(element, height.current);

    if (slim || prefersReducedMotion()) return;

    for (const shown of element.querySelectorAll(GROWN)) {
      shown.animate({ opacity: [0, 1] }, PANEL_TIMING);
    }
  }, [slim]);

  return box;
};

// iOS doesn't focus a tapped button, so the editor's blur would fold the box away under the finger.
const useComposerOpen = () => {
  const [open, setOpen] = useState(false);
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

  // oxlint-disable-next-line visor/comments -- browsers focus a button on pointerdown, before its click
  // A button takes focus as the pointer goes down, and growing then would move it from under the
  // pointer before its press lands; the field grows the box as soon as it's focused.
  const focus = (event: FocusEvent<HTMLElement>) => {
    if (event.target.closest('.composer-editor')) enter(event);
    else stay(event);
  };

  return {
    open,
    close: () => setOpen(false),
    onPointerDownCapture: stay,
    onClickCapture: enter,
    onFocusCapture: focus,
  };
};

export const ComposerForm: FC<ComposerFormProps> = (props) => {
  const { error } = props;
  const quote = useMessageQuote();
  const form = useRef<HTMLFormElement>(null);
  const ownField = useRef<ComposerField>(null);
  const field = quote?.composer ?? props.field ?? ownField;
  const { open, close, ...opening } = useComposerOpen();
  const composer = useComposerForm(props, form, field, close);
  const { attachment } = composer;
  const { onVoice, voiceMode } = props;
  const dictating = useComposerDictation({ field, onVoice, voiceMode });
  const { compact, layout } = useComposerLayout(props, open || isBusy(props, composer, dictating));
  const box = useHeightMotion('data-slim' in layout);

  const jump = usePaneJump({ leader: 'leader.go-composer', icon: TextCursorInput });
  const parts = { props, composer, field, dictating };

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

        if (compact) close();
      }}
    >
      {Boolean(error) && <ErrorNotice>{errorText(error)}</ErrorNotice>}
      {attachment.error && <ErrorNotice>{attachment.error}</ErrorNotice>}
      {dictating.error && <ErrorNotice>{dictating.error}</ErrorNotice>}
      <ComposerBox {...parts} compact={compact} box={box} />
    </Form>
  );
};

type ComposerParts = {
  props: ComposerFormProps;
  composer: ComposerState;
  field: RefObject<ComposerField | null>;
  dictating: Dictating;
};

const boxProps = ({ composer, field }: ComposerParts) => ({
  [VIM.editor]: composer.vim.mode,
  [VIM.pending]: composer.vim.pending ? true : undefined,
  [VIM.composer]: true,
  onDragOver: composer.attachment.onDragOver,
  onDrop: composer.attachment.onDrop,
  onKeyDownCapture: (event: ReactKeyboardEvent<HTMLElement>) =>
    toolbarKey(event, { mode: composer.vim.mode, pending: composer.vim.pending, field }),
});

type ComposerBoxProps = ComposerParts & { compact: boolean; box: RefObject<HTMLDivElement | null> };

const ComposerBox = (parts: ComposerBoxProps) => {
  const { props, composer, field, dictating, compact, box } = parts;
  const { attachment, shell } = composer;

  return (
    <div
      ref={box}
      className="composer"
      {...boxProps(parts)}
      data-dictating={dictating.active || undefined}
    >
      <SlashMenu menu={composer.menu} />
      <MentionMenu menu={composer.mentions} />
      <div className="composer-pill">
        {!shell?.mode && (
          <>
            {!compact && props.chips}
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
          {compact && <CompactMore {...parts} />}
          {dictating.active && <ComposerDictation dictating={dictating} />}
          <ComposerInput {...props} composer={composer} field={field} />
          {compact && <ComposerChips {...parts} />}
          {compact && !shell?.mode && dictating.available && (
            <DictateButton dictating={dictating} />
          )}
          {compact && <SendOrStop {...props} composer={composer} />}
        </div>
        {!compact && <ComposerToolbar {...props} composer={composer} dictating={dictating} />}
      </div>
    </div>
  );
};

const ComposerChips = ({ props, composer }: ComposerParts) => (
  <div
    ref={markScrollEdges}
    className="composer-chips"
    role="group"
    aria-label="Message settings"
    {...{ [VIM.pane]: true, [VIM.controls]: true }}
  >
    {!composer.shell?.mode && props.chips}
    <ComposerChipsContext value>{props.children}</ComposerChipsContext>
    <ShellModeControls shell={composer.shell} />
  </div>
);

const CompactMore = ({ props, composer, field }: ComposerParts) => {
  const { attachment, shell } = composer;
  const message = !shell?.mode;

  return (
    <ComposerMore
      attach={
        message && (props.images || props.files)
          ? { files: Boolean(props.files), onAttach: (list) => void attachment.attach(list) }
          : undefined
      }
      pickers={message ? (props.pickers ?? []) : []}
      shell={
        shell && {
          on: !message,
          onToggle: () => {
            shell.onModeChange(message ? 'shared' : null);
            field.current?.focus();
          },
        }
      }
    />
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
        <Pressable
          key={typedCommand(command)}
          preventFocusOnPress
          onPress={() => menu.choose(command)}
        >
          <li
            id={`${menuId}-${typedCommand(command)}`}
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
              {typedCommand(command)}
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

const composerKeyDown = (composer: ComposerState, event: KeyboardEvent) => {
  const { menu, mentions, vim } = composer;

  if (composer.shellKey(event) || mentions.onKeyDown(event) || menu.onKeyDown(event)) return true;

  if (composer.onStash && matchesAction(event, 'edit.stash')) {
    event.preventDefault();
    composer.onStash();

    return true;
  }

  // A phone's keyboard has no Shift+Return, so there Return adds a line and the send button sends.
  const typing = !vim.mode || vim.mode === 'insert';
  const chord = event.isComposing ? undefined : matchingChord(event, 'edit.send');

  if (chord && (held(chord) || (typing && !coarsePointer()))) {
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
          ? { id: menuId, ...(active ? { active: `${menuId}-${typedCommand(active)}` } : {}) }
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
> & { composer: ComposerState; dictating: Dictating };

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
  dictating,
}: ComposerToolbarProps) => (
  <div className="composer-toolbar" {...{ [VIM.pane]: true, [VIM.controls]: true }}>
    {!composer.shell?.mode && (
      <AttachmentButton images={images} files={files} attachment={composer.attachment} />
    )}
    {children}
    <ShellModeControls shell={composer.shell} />
    {composer.vimEnabled && <VimToggle vim={composer.vim} />}
    {!composer.shell?.mode && dictating.available && <DictateButton dictating={dictating} />}
    <SendOrStop
      {...{ content, images, files, picked, pending, sendDisabled, sendLabel, working, composer }}
    />
  </div>
);

type SendOrStopProps = Pick<
  ComposerFormProps,
  'content' | 'images' | 'files' | 'picked' | 'pending' | 'sendDisabled' | 'sendLabel' | 'working'
> & { composer: ComposerState };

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

type VimToggleProps = { vim: ComposerState['vim'] };

const VimToggle = ({ vim }: VimToggleProps) => {
  const shown = vim.mode ? vimModeLabel(vim.mode) : 'VIM';

  return (
    <TooltipTrigger>
      <ToggleButton
        className="vim-toggle"
        isSelected
        onChange={setVimPreference}
        aria-label={`Vim mode: ${shown}`}
      >
        {shown}
        {vim.pending && <span className="vim-pending">{vim.pending}</span>}
      </ToggleButton>
      <Tooltip placement="top">Vim mode on. Esc for normal mode</Tooltip>
    </TooltipTrigger>
  );
};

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
