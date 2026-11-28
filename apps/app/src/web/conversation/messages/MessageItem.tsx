import { useQuery } from '@tanstack/react-query';
import { isReviewMessage } from '@visor/editor/comments/review';
import { messagePicks } from '@visor/shared/browser-pick';
import { startedChat } from '@visor/shared/chats';
import { hideCommentIds } from '@visor/shared/code/comment-ids';
import { mentionInstances } from '@visor/shared/mentions';
import { parseVoiceMessage } from '@visor/shared/speech';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import { toolOutputText } from '@visor/shared/tool-output';
import type { LiveTool, Message, TicketStage } from '@visor/shared/types';
import { messageFiles } from '@visor/shared/uploads';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { MascotMark } from '@visor/ui/MascotMark';
import { AlertTriangle, BookOpen, Bot, Terminal } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { ArtifactCard, artifactFromCall } from '~/web/artifacts/ArtifactsContext';
import { PickCards } from '~/web/browser/PickCards';
import { CouncilReport } from '~/web/council/CouncilReport';
import { RunReport } from '~/web/orchestration/RunReport';
import { useOwnerName } from '~/web/profile/api';
import { Avatar } from '~/web/profile/Avatar';
import { linkOptions } from '~/web/settings/instances/link-hooks';
import { FileAttachments } from '~/web/shared/attachments/FileAttachments';
import { ImageGallery } from '~/web/shared/attachments/ImageAttachments';
import { Markdown } from '~/web/shared/markdown/Markdown';
import { ListenButton, SpokenReply, VoiceMessage } from '~/web/speech/VoiceMessage';

import { MentionText } from '../mentions/MentionText';
import { sentMessage } from '../mentions/sent-mentions';
import { stageContext } from '../presentation';
import { MessageComment } from './MessageComment';
import { HandOffCards, SwitchNote, WorkflowNote } from './SendNotes';
import { ShellCommandEntry } from './ShellCommandEntry';
import { skillInvocation } from './skill-presentation';
import { StartedChatCard } from './StartedChatCard';
import { ThinkingTrace } from './ThinkingTrace';
import '../assets/messages.css';
import '../assets/skill.css';
import { TOOL_BATCH } from '../tools/tool-batches';
import { ToolCallRow } from '../tools/ToolActivity';

type SkillInvocationProps = { skill: NonNullable<ReturnType<typeof skillInvocation>> };

const SkillInvocation = ({ skill }: SkillInvocationProps) => (
  <>
    <details className="skill-invocation">
      <summary>
        <BookOpen size={15} aria-hidden="true" />
        <span>
          Skill <strong className="mono">{skill.name}</strong>
        </span>
      </summary>
      <p className="mono skill-invocation-path">{skill.location}</p>
      <Markdown text={skill.body} />
    </details>
    {skill.request}
  </>
);

const MessageText = ({ message }: { message: Message }) => {
  if (message.role !== 'user') return <Markdown text={message.text} highlightCode />;

  // Picks from the browser show as cards of their own, under the text.
  const picked = messagePicks(message.text);

  if (picked.picks.length)
    return picked.text ? <MessageText message={{ ...message, text: picked.text }} /> : null;

  // Attached files show as chips under the text rather than as the lines Visor reads.
  const attached = messageFiles(message.text);

  if (attached.files.length)
    return (
      <>
        {attached.text && <MessageText message={{ ...message, text: attached.text }} />}
        <FileAttachments files={attached.files.map((file) => ({ ...file, key: file.id }))} />
      </>
    );

  const voice = parseVoiceMessage(message.text);

  if (voice) return <VoiceMessage clip={voice.clip} words={voice.words} />;

  const skill = skillInvocation(message.text);

  if (skill) return <SkillInvocation skill={skill} />;

  const text = hideCommentIds(message.text);

  if (isReviewMessage(text))
    return <Markdown text={text} highlightCode className="review-markdown" />;

  const sent = sentMessage(text, message.sendOutcome);

  return (
    <>
      {sent.switched && <SwitchNote model={sent.switched} />}
      {sent.workflow && <WorkflowNote workflow={sent.workflow} />}
      <Markdown
        text={sent.text}
        highlightCode
        breaks
        mentions={{ files: sent.files, Chip: MentionText }}
      />
      <HandOffCards ids={sent.handOffs} />
    </>
  );
};

type StageContextProps = { context: NonNullable<ReturnType<typeof stageContext>> };

const StageContext = ({ context }: StageContextProps) => (
  <article className="ticket-context">
    <h3>{context.ticket}</h3>
    <div className="ticket-context-label">Workflow · {context.stage}</div>
    {context.description && <Markdown text={context.description} />}
    <details className="payload-details">
      <summary>Stage instructions</summary>
      <pre>{context.raw}</pre>
    </details>
  </article>
);

/** How a reply offers Visor's voice in a bot chat: on its own after a voice message, or Listen. */
type ReplyVoice = 'reply' | 'listen';

/** Optional assistant identity for chats backed by an external agent harness. */
type AssistantIdentity = { name: string; avatar: ReactNode };

type ChatMessageProps = {
  message: Message;
  voice?: ReplyVoice;
  ticketKey?: string;
  assistant?: AssistantIdentity;
};

// A pick's screenshot is sent after the owner's own images, so the last ones are the picks'.
const splitImages = (message: Message) => {
  const images = message.images ?? [];
  const picks = message.role === 'user' ? messagePicks(message.text).picks : [];
  const own = images.length - picks.length;

  return {
    images: images.slice(0, Math.max(own, 0)),
    picks: picks.map((pick, index) => ({ ...pick, image: images[own + index] })),
  };
};

const ChatMessage = ({ message, voice, ticketKey, assistant }: ChatMessageProps) => {
  const user = message.role === 'user';
  const owner = useOwnerName();
  const [listening, setListening] = useState(false);
  const { images, picks } = splitImages(message);

  return (
    <div className={`message message-${message.role}`}>
      {user ? (
        <Avatar />
      ) : (
        <span className="message-avatar agent-avatar">{assistant?.avatar ?? <MascotMark />}</span>
      )}
      <div className="message-body">
        <div className="message-heading">
          <strong>{user ? (owner ?? 'You') : (assistant?.name ?? 'Visor')}</strong>
          {voice === 'listen' && !listening && <ListenButton onPress={() => setListening(true)} />}
        </div>
        {(voice === 'reply' || listening) && <SpokenReply text={message.text} />}
        <div className={`message-text ${message.error ? 'text-error' : ''}`}>
          {message.shell ? (
            <ShellCommandEntry command={message.shell} ticketKey={ticketKey} />
          ) : (
            <MessageComment>
              <MessageText message={message} />
            </MessageComment>
          )}
          <ImageGallery images={images} label="Images in this message" />
          {picks.length > 0 && <PickCards picks={picks} />}
        </div>
      </div>
    </div>
  );
};

type InstanceAvatarProps = { url: string; name: string };

// A linked instance's badge from Settings, as its mention chip and the switcher show it, or its
// letter on its own color once it's no longer linked.
const InstanceAvatar = ({ url, name }: InstanceAvatarProps) => {
  const member = useQuery({
    ...linkOptions,
    select: mentionInstances,
    staleTime: 60_000,
  }).data?.find((item) => item.url === url);

  return (
    <span className="message-avatar instance-avatar">
      <InstanceBadge name={member?.name ?? name} color={member?.color} icon={member?.icon} />
    </span>
  );
};

// A background subagent's report, or a linked instance's answer, which reaches the primary agent
// as a message of its own.
const AgentReport = ({ message }: { message: Message }) => (
  <div className="message message-agent-report">
    {message.instance ? (
      <InstanceAvatar url={message.instance} name={message.agent ?? message.instance} />
    ) : (
      <span className="message-avatar agent-avatar">
        <Bot size={18} />
      </span>
    )}
    <div className="message-body">
      <div className="message-heading">
        <strong>{message.agent}</strong>
        <span className="badge">Background report</span>
      </div>
      <div className="message-text">
        <Markdown text={message.text} highlightCode />
      </div>
    </div>
  </div>
);

// What a subagent, a run or a council sent back to the conversation.
const AgentMessage = ({ message, ticketKey }: { message: Message; ticketKey?: string }) => {
  if (message.council)
    return <CouncilReport ticketKey={ticketKey} message={message} council={message.council} />;

  return message.run ? (
    <RunReport message={message} run={message.run} ticketKey={ticketKey} />
  ) : (
    <AgentReport message={message} />
  );
};

type MessageItemProps = {
  ticketKey?: string;
  /** The ticket's stages, which name the stage a workflow card is for. */
  stages?: readonly TicketStage[];
  message: Message;
  liveTool?: LiveTool;
  voice?: ReplyVoice;
  assistant?: AssistantIdentity;
};

type ToolMessageProps = Pick<MessageItemProps, 'message' | 'liveTool' | 'stages'>;

const ToolMessage = ({ message, liveTool, stages }: ToolMessageProps) => {
  const artifact =
    message.toolName === TOOL_NAMES.create_artifact && !liveTool
      ? artifactFromCall(message.text)
      : undefined;

  if (artifact)
    return (
      <div className="message-artifact">
        <ArtifactCard {...artifact} />
      </div>
    );

  const started =
    message.toolName === TOOL_NAMES.start_chat && message.toolPhase === 'result'
      ? startedChat(toolOutputText(message.text))
      : undefined;

  if (started)
    return (
      <div className="message-artifact">
        <StartedChatCard chat={started} />
      </div>
    );

  const note =
    message.toolName === TOOL_NAMES.voice_note && message.toolPhase === 'result'
      ? parseVoiceMessage(toolOutputText(message.text))
      : undefined;

  if (note)
    return (
      <div className="message-voice-note">
        <VoiceMessage clip={note.clip} words={note.words} />
      </div>
    );

  return (
    <div className="tool-batch" {...{ [TOOL_BATCH]: '' }}>
      <ToolCallRow message={message} liveTool={liveTool} stages={stages} />
    </div>
  );
};

export const MessageItem = ({
  message,
  liveTool,
  voice,
  ticketKey,
  stages,
  assistant,
}: MessageItemProps) => {
  const context = stageContext(message, stages);

  if (context) return <StageContext context={context} />;

  if (message.role === 'tool')
    return <ToolMessage message={message} liveTool={liveTool} stages={stages} />;

  if (message.source === 'agent') return <AgentMessage message={message} ticketKey={ticketKey} />;

  if (message.thinking !== undefined) return <ThinkingTrace text={message.thinking} />;

  if (message.role === 'system')
    return (
      <div className={`system-message ${message.error ? 'system-error' : ''}`}>
        {message.error ? <AlertTriangle size={15} /> : <Terminal size={15} />}
        <span>{message.text}</span>
      </div>
    );

  return (
    <ChatMessage message={message} voice={voice} ticketKey={ticketKey} assistant={assistant} />
  );
};
