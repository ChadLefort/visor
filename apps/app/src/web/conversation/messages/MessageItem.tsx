import { useQuery } from '@tanstack/react-query';
import { messagePicks, splitMessagePicks } from '@visor/shared/browser/browser-pick';
import { savedArtifact } from '@visor/shared/chats/artifacts';
import { startedChat } from '@visor/shared/chats/chats';
import type { TicketStage } from '@visor/shared/chats/ticket';
import type { LiveTool, Message } from '@visor/shared/chats/transcript';
import { hideCommentIds } from '@visor/shared/code/comment-ids';
import { isReviewMessage } from '@visor/shared/code/review';
import { mentionInstances } from '@visor/shared/composer/mentions';
import { sentMessage } from '@visor/shared/composer/sent-message';
import { messageFiles } from '@visor/shared/composer/uploads';
import { parseSkillBlock } from '@visor/shared/skills/skill-block';
import type { SkillBlock } from '@visor/shared/skills/skill-block';
import { parseVoiceMessage } from '@visor/shared/speech/speech';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { toolOutputText } from '@visor/shared/tools/tool-output';
import { stageContext } from '@visor/shared/transcript/conversation-messages';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { AlertTriangle, BookOpen, Bot, Terminal } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { ArtifactCard } from '~/web/artifacts/ArtifactsContext';
import { ClaudeArtifactCard } from '~/web/artifacts/ClaudeArtifactCard';
import { InlineArtifact } from '~/web/artifacts/InlineArtifact';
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
import { MessageComment } from './MessageComment';
import { HandOffCards, SwitchNote, WorkflowNote } from './SendNotes';
import { ShellCommandEntry } from './ShellCommandEntry';
import { StartedChatCard } from './StartedChatCard';
import { ThinkingTrace } from './ThinkingTrace';
import '../assets/messages.css';
import '../assets/skill.css';
import { TOOL_BATCH } from '../tools/tool-batch-attribute';
import { ToolCallRow } from '../tools/ToolActivity';

type SkillInvocationProps = { skill: SkillBlock };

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

  const picked = messagePicks(message.text);

  if (picked.picks.length) {
    return picked.text ? <MessageText message={{ ...message, text: picked.text }} /> : null;
  }

  const attached = messageFiles(message.text);

  if (attached.files.length) {
    return (
      <>
        {attached.text && <MessageText message={{ ...message, text: attached.text }} />}
        <FileAttachments files={attached.files.map((file) => ({ ...file, key: file.id }))} />
      </>
    );
  }

  const voice = parseVoiceMessage(message.text);

  if (voice) return <VoiceMessage clip={voice.clip} words={voice.words} />;

  const skill = parseSkillBlock(message.text);

  if (skill) return <SkillInvocation skill={skill} />;

  const text = hideCommentIds(message.text);

  if (isReviewMessage(text)) {
    return <Markdown text={text} highlightCode className="review-markdown" />;
  }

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

const Instructions = ({ title, text }: { title: string; text: string }) => (
  <details className="payload-details">
    <summary>{title}</summary>
    <pre>{text}</pre>
  </details>
);

type StageContextProps = { context: NonNullable<ReturnType<typeof stageContext>> };

const StageContext = ({ context }: StageContextProps) => (
  <article className="ticket-context">
    <h3>{context.ticket}</h3>
    <div className="ticket-context-label">Workflow · {context.stage}</div>
    {context.description && <Markdown text={context.description} />}
    <Instructions title="Stage instructions" text={context.raw} />
  </article>
);

type ReplyVoice = 'reply' | 'speak' | 'listen';

type AssistantIdentity = { name: string; avatar: ReactNode };

type ChatMessageProps = {
  message: Message;
  voice?: ReplyVoice;
  ticketKey?: string;
  assistant?: AssistantIdentity;
};

const splitImages = (message: Message) => {
  const images = message.images ?? [];

  return message.role === 'user' ? splitMessagePicks(message.text, images) : { images, picks: [] };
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
        {(voice === 'reply' || voice === 'speak' || listening) && (
          <SpokenReply text={message.text} autoPlay={voice === 'speak'} />
        )}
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

const InstanceAvatar = ({ url, name }: InstanceAvatarProps) => {
  const member = useQuery({
    ...linkOptions,
    select: mentionInstances,
  }).data?.find((item) => item.url === url);

  return (
    <span className="message-avatar instance-avatar">
      <InstanceBadge name={member?.name ?? name} color={member?.color} icon={member?.icon} />
    </span>
  );
};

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

const AgentMessage = ({ message, ticketKey }: { message: Message; ticketKey?: string }) => {
  if (message.council) {
    return <CouncilReport ticketKey={ticketKey} message={message} council={message.council} />;
  }

  return message.run ? (
    <RunReport message={message} run={message.run} ticketKey={ticketKey} />
  ) : (
    <AgentReport message={message} />
  );
};

type MessageItemProps = {
  ticketKey?: string;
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
      ? savedArtifact(message.text)
      : undefined;

  if (artifact) {
    const Saved = artifact.inline ? InlineArtifact : ArtifactCard;

    return (
      <div className="message-artifact">
        <Saved id={artifact.id} title={artifact.title} version={artifact.version} />
      </div>
    );
  }

  const started =
    message.toolName === TOOL_NAMES.hand_off && message.toolPhase === 'result'
      ? startedChat(toolOutputText(message.text))
      : undefined;

  if (started) {
    return (
      <div className="message-artifact">
        <StartedChatCard chat={started} />
      </div>
    );
  }

  const note =
    message.toolName === TOOL_NAMES.voice_note && message.toolPhase === 'result'
      ? parseVoiceMessage(toolOutputText(message.text))
      : undefined;

  if (note) {
    return (
      <div className="message-voice-note">
        <VoiceMessage clip={note.clip} words={note.words} />
      </div>
    );
  }

  const claudeArtifacts = !liveTool && message.artifacts?.length ? message.artifacts : undefined;

  return (
    <>
      <div className="tool-batch" {...{ [TOOL_BATCH]: '' }}>
        <ToolCallRow message={message} liveTool={liveTool} stages={stages} />
      </div>
      {claudeArtifacts && (
        <div className="message-artifact artifact-cards">
          {claudeArtifacts.map((item) => (
            <ClaudeArtifactCard key={item.id} artifact={item} />
          ))}
        </div>
      )}
    </>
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

  if (message.source === 'workflow') {
    return <Instructions title="Instructions" text={message.text} />;
  }

  if (message.role === 'tool') {
    return <ToolMessage message={message} liveTool={liveTool} stages={stages} />;
  }

  if (message.source === 'agent') return <AgentMessage message={message} ticketKey={ticketKey} />;

  if (message.thinking !== undefined) return <ThinkingTrace text={message.thinking} />;

  if (message.role === 'system') {
    return (
      <div className={`system-message ${message.error ? 'system-error' : ''}`}>
        {message.error ? <AlertTriangle size={15} /> : <Terminal size={15} />}
        <span>{message.text}</span>
      </div>
    );
  }

  return (
    <ChatMessage message={message} voice={voice} ticketKey={ticketKey} assistant={assistant} />
  );
};
