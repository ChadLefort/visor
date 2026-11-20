import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePendingSnippets } from '@visor/editor/comments/snippets';
import { conversationFolder, type FileMention } from '@visor/shared/code/file-mentions';
import type { AgentStatus } from '@visor/shared/conversation';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { agentToken, type MessageIntent, messageIntent } from '@visor/shared/mentions';
import type { ShellCommand } from '@visor/shared/shell-command';
import { isChat, type Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { useVimToggle } from '@visor/ui/vim/preference';
import { Archive, ArchiveRestore } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';

import { PickChips } from '@/web/browser/PickChips';
import { pendingPicks, usePendingPicks } from '@/web/browser/picks';
import { ChatLinkSheet } from '@/web/ci/ChatLinks';
import { rememberConversation } from '@/web/code/ask-agent';
import { SnippetChips } from '@/web/code/SnippetChips';
import { conversation, keyed } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { ReviewChips } from '@/web/diff/ReviewChips';
import { useMessageAgent } from '@/web/runs/agents/agent-hooks';
import { useUnavailable } from '@/web/runs/model/availability';
import { ModelPickerOpener, useModelPickerOpener } from '@/web/runs/model/model-picker-opener';
import { useAgentPicks, useModelCatalog } from '@/web/runs/model/queries';
import { useTicketAction } from '@/web/runs/ticket-actions';
import { capabilitiesOptions } from '@/web/settings/data';
import { useReviewDraft } from '@/web/shared/review/draft';
import { useBtw } from '@/web/side-chats/btw';
import { useConversationVoice } from '@/web/speech/voice-preference';

import { useMentionSources } from '../mentions/useMentionSources';
import type { ScrollAction } from '../scroll-keys';
import { useStopShell } from '../shell-commands';
import { useCommandTargets } from './command-targets';
import { composerCommands } from './commands';
import { ComposerForm } from './ComposerForm';
import { useReplyPlaceholder } from './placeholders';
import type { Message, useComposerDraft } from './useComposerDraft';

type ComposerProps = {
  ticket: Ticket;
  agent: AgentStatus;
  runningShell?: ShellCommand;
  draft: ReturnType<typeof useComposerDraft>;
  onScroll?: (action: ScrollAction) => void;
  onNewChat?: () => void;
  children?: ReactNode;
};

const useAddTodo = (ticketKey: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (subject: string) =>
      call(conversation.todos.$post({ ...keyed(ticketKey), json: { subject } })),
    onSettled: () => {
      void refreshDashboard(client, { conversation: ticketKey, streamed: true });
    },
  });
};

// Palette only: its key works in the message box, so it never takes Alt+S from the terminal.
const useStashCommand = ({ stashed, stash }: ComposerProps['draft']) =>
  useCommands([
    {
      id: 'composer.stash',
      label: stashed ? 'Bring back the stashed draft' : 'Stash the draft',
      icon: stashed ? ArchiveRestore : Archive,
      run: stash,
    },
  ]);

type TicketAction = ReturnType<typeof useTicketAction>;

type ComposerCommandsOptions = {
  ticket: Ticket;
  agent: AgentStatus;
  authenticated: boolean;
  images: ImageAttachment[];
  fileMentions: FileMention[];
  send: { isPending: boolean; mutate: (message: Message) => void };
  action: TicketAction;
  onNewChat?: () => void;
};

const useComposerCommands = ({
  ticket,
  agent,
  authenticated,
  images,
  fileMentions,
  send,
  action,
  onNewChat,
}: ComposerCommandsOptions) => {
  const picks = useAgentPicks(ticket.key);
  const todo = useAddTodo(ticket.key);
  const btw = useBtw(ticket);
  const toggleVim = useVimToggle();
  const voice = useConversationVoice(ticket);
  const skills = useQuery(capabilitiesOptions).data?.skills;
  const targets = useCommandTargets(ticket, agent);

  const commands = composerCommands(
    ticket,
    agent,
    {
      ...targets,
      approve: () => action.mutate({ action: 'approve' }),
      setMode: (mode) => action.mutate({ action: 'mode', mode }),
      stop: () => action.mutate({ action: 'stop' }),
      compact: (instructions) => action.mutate({ action: 'compact', instructions }),
      addTodo: (subject) => todo.mutate(subject),
      btw: (question) => btw.mutate(question),
      // A command's message is sent once, so it needs no retry id.
      send: (text) => {
        if (text && authenticated && !send.isPending)
          send.mutate({ content: text, requestId: crypto.randomUUID(), images, fileMentions });
      },
      setThinking: (thinkingLevel) => picks.thinking(agent, thinkingLevel),
      newChat: onNewChat,
      ...(toggleVim ? { toggleVim } : {}),
      voice,
      runSkill: (name, request) => {
        if (authenticated && !send.isPending)
          send.mutate({
            content: `/skill:${name}${request ? ` ${request}` : ''}`,
            requestId: crypto.randomUUID(),
            images,
            fileMentions,
            picks: pendingPicks(ticket.key),
          });
      },
    },
    skills,
  );

  return { commands, error: todo.error ?? btw.error };
};

// What a message's mentions send with it: a model it leads with, unless the conversation is on it
// already, the instances it hands off to, and what else it names for the agent.
const sentWith = ({ switchTo, handOff, models, agents }: MessageIntent, agent: AgentStatus) => {
  const same =
    switchTo?.provider === agent.model.provider &&
    switchTo.modelId === agent.model.id &&
    switchTo.thinkingLevel === agent.thinkingLevel;

  return {
    ...(switchTo && !same ? { agent: switchTo } : {}),
    ...(handOff ? { handOff } : {}),
    ...(models.length || agents.length ? { mentions: { models, agents } } : {}),
  };
};

type ShellStopControl = {
  command?: ShellCommand;
  stop: ReturnType<typeof useStopShell>;
  active: boolean;
};

const stopControl = (
  action: TicketAction,
  busy: boolean,
  { command, stop, active }: ShellStopControl,
) => {
  if (command && (active || !busy))
    return {
      onStop: () => stop.mutate(command.requestId),
      stopLabel: 'Stop command',
      isStopping: stop.isPending,
    };

  if (!busy) return undefined;

  return {
    onStop: () => action.mutate({ action: 'stop' }),
    stopLabel: 'Stop response',
    isStopping: action.isPending,
  };
};

// The conversation's model can't run, so a message to it opens the picker instead; one that
// leads with another model switches to that first, and a subagent has its own.
const useModelBlock = ({ ticket, agent }: ComposerProps) => {
  const opener = useModelPickerOpener();
  const runnable = useModelCatalog(ticket.key).data?.runnable;
  const model = { provider: agent.model.provider, modelId: agent.model.id };
  const blocked = Boolean(useUnavailable(model, runnable).unavailable);

  return { opener, blocked, openPicker: () => opener.current?.() ?? false };
};

type ModelBlock = ReturnType<typeof useModelBlock>;

// A message that leads with a subagent goes to it, without the mention, as its sheet sends one;
// any other goes to the conversation with what its mentions ask for.
const useMentionSubmit = ({ ticket, agent, draft }: ComposerProps, block: ModelBlock) => {
  const mentionSources = useMentionSources();

  // Put back from the mutation's own options, which a later send can't replace like a call's.
  const steer = useMessageAgent(ticket.key, {
    onError: ({ draft: sent }) => {
      if (sent) draft.putBack({ content: sent, images: [], files: [], fileMentions: [] });
    },
  });

  const submit = (event: FormEvent) => {
    const text = draft.content.trim();
    const files = draft.fileMentions.map(({ path }) => path);
    const intent = messageIntent(text, { ...mentionSources, files }, agent.thinkingLevel);

    event.preventDefault();

    // A picker that can't open just now, like one waiting on its catalog, lets the send go, and
    // the server says why it won't run.
    if (block.blocked && !intent.steer && !intent.switchTo && block.openPicker()) return;

    if (!intent.steer) {
      draft.deliver(text, sentWith(intent, agent));

      return;
    }

    steer.mutate(
      {
        id: intent.steer.id,
        content: text.slice(agentToken(intent.steer).length).trim(),
        requestId: crypto.randomUUID(),
        draft: draft.content,
      },
      { onSuccess: draft.unstash },
    );
    draft.changeContent('');
  };

  return { mentionSources, steer, submit };
};

const useComposer = (props: ComposerProps) => {
  const { ticket, onNewChat, draft, runningShell } = props;
  // Picks still on their way show here too; a message's own switch still goes from what Pi has.
  const agent = useAgentPicks(ticket.key).show(props.agent);
  const action = useTicketAction(ticket.key);
  const stopShell = useStopShell(ticket.key);
  const { authenticated } = draft;
  const busy = ticket.status === 'running';
  const placeholder = useReplyPlaceholder();
  const folder = conversationFolder(ticket);
  const picks = usePendingPicks(ticket.key);
  const snippets = usePendingSnippets(folder);
  const { comments } = useReviewDraft(ticket.key).draft;
  const block = useModelBlock({ ...props, agent });
  const { mentionSources, steer, submit } = useMentionSubmit(props, block);

  useEffect(() => rememberConversation(folder, ticket.key), [folder, ticket.key]);
  useStashCommand(draft);

  const { commands, error: commandError } = useComposerCommands({
    ticket,
    agent,
    authenticated,
    images: draft.images,
    fileMentions: draft.fileMentions,
    send: draft.send,
    action,
    onNewChat,
  });

  const picked = picks.length + snippets.length + comments.length;

  return {
    agent,
    stopShell,
    authenticated,
    working: stopControl(action, busy, {
      command: runningShell,
      stop: stopShell,
      active: Boolean(draft.shellMode),
    }),
    placeholder,
    draft,
    picksHere: picks.length,
    commands,
    submit,
    mentionSources,
    block,
    sendDisabled: draft.shellMode
      ? !draft.content.trim() || draft.shell.isPending || !authenticated
      : (!draft.content.trim() && !draft.images.length && !draft.files.length && !picked) ||
        draft.send.isPending ||
        steer.isPending ||
        !authenticated,
    error:
      draft.shell.error ??
      stopShell.error ??
      draft.send.error ??
      steer.error ??
      commandError ??
      action.error,
  };
};

export const Composer = (props: ComposerProps) => {
  const { ticket, onScroll, children, runningShell } = props;
  // A phone's + menu links a chat as its details' "+ Link" does.
  const compact = useIsMobile();
  const [linking, setLinking] = useState(false);
  const linkable = compact && isChat(ticket);

  const {
    agent,
    stopShell,
    authenticated,
    working,
    placeholder,
    draft,
    picksHere,
    commands,
    submit,
    mentionSources,
    block,
    sendDisabled,
    error,
  } = useComposer(props);

  return (
    <ModelPickerOpener value={block.opener}>
      <ComposerForm
        shell={{ mode: draft.shellMode, onModeChange: draft.setShellMode, onRun: draft.runShell }}
        content={draft.content}
        onSubmit={submit}
        onChange={draft.changeContent}
        authenticated={authenticated}
        placeholder={placeholder}
        pending={draft.shellMode ? draft.shell.isPending : draft.send.isPending}
        sendDisabled={sendDisabled}
        sendLabel={block.blocked && !draft.shellMode ? 'Pick another model to send' : undefined}
        error={error}
        images={{ value: draft.images, onChange: draft.changeImages }}
        files={{ value: draft.files, onChange: draft.changeFiles }}
        picked={{
          chips: (
            <>
              <PickChips ticketKey={ticket.key} />
              <ReviewChips ticketKey={ticket.key} />
              <SnippetChips folder={conversationFolder(ticket)} />
            </>
          ),
          count: picksHere,
        }}
        fileMentions={{
          folder: conversationFolder(ticket),
          value: draft.fileMentions,
          onChange: draft.changeFileMentions,
        }}
        mentionSources={mentionSources}
        commands={commands}
        onScroll={onScroll}
        onVoice={(content) =>
          draft.send.mutate({ content, requestId: crypto.randomUUID(), images: [] })
        }
        working={working}
        onStash={draft.stash}
        onStopShell={runningShell ? () => stopShell.mutate(runningShell.requestId) : undefined}
        usage={{ usage: agent.providerUsage, unavailableReason: agent.quota.reason }}
        model={{ name: agent.model.name, detail: agent.thinkingLevel }}
        onLink={linkable ? () => setLinking(true) : undefined}
      >
        {children}
      </ComposerForm>
      {linkable && <ChatLinkSheet ticket={ticket} isOpen={linking} onOpenChange={setLinking} />}
    </ModelPickerOpener>
  );
};
