import { useQuery } from '@tanstack/react-query';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { greeting } from '@visor/shared/greeting';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { messageIntent } from '@visor/shared/mentions';
import type { AgentSettings, Project } from '@visor/shared/types';
import { type UploadedFile, withFiles } from '@visor/shared/uploads';
import { useVimToggle } from '@visor/ui/vim/preference';
import { type FC, type FormEvent, useEffect, useRef, useState } from 'react';

import { useAuthenticated, useSession } from '@/web/auth/queries';
import { newChatCommands } from '@/web/conversation/composer/commands';
import { folderPicker, linkPicker } from '@/web/conversation/composer/composer-pickers';
import type { ComposerField } from '@/web/conversation/composer/ComposerEditor';
import { ComposerForm } from '@/web/conversation/composer/ComposerForm';
import { useNewChatPlaceholder } from '@/web/conversation/composer/placeholders';
import { useScopedFileMentions } from '@/web/conversation/file-mentions/useScopedFileMentions';
import { mentionedFiles } from '@/web/conversation/mentions/useMentionMenu';
import { useMentionSources } from '@/web/conversation/mentions/useMentionSources';
import { CustomizeHomeLink } from '@/web/home/CustomizeHomeLink';
import { useWorkspaceSearch } from '@/web/router/workspace-state';
import { unavailableModel, useModelMarks } from '@/web/runs/model/availability';
import { ModelPickerOpener, useModelPickerOpener } from '@/web/runs/model/model-picker-opener';
import { capabilitiesOptions } from '@/web/settings/data';
import { useThinkingShown } from '@/web/settings/show-thinking';
import { useWindowLayout } from '@/web/shared/layout/useWindowLayout';

import { useGreetingPlays } from './greeting';
import { useCreateChat } from './hooks';
import { NewChatLinks, NewChatLinkSheet } from './links/NewChatLinks';
import { useFolderChoice } from './links/useFolderChoice';
import { placeLabel, useNewChatLinks } from './links/useNewChatLinks';
import { WhereSheet } from './links/WhereChip';
import { NewChatSplash } from './NewChatSplash';
import { NewChatStarting } from './NewChatStarting';
import { NewChatStatusline, useNewChatAgent } from './NewChatStatusline';
import { watchTyping } from './watch-typing';
import './assets/chat.css';

type NewChatProps = { project?: Project; onCreated: (key: string) => void };

const pickGreeting = (name?: string) => {
  const now = new Date();

  return greeting({ hour: now.getHours(), weekday: now.getDay(), name });
};

// Where Visor works, the model and the links the chat starts with. A model the first message
// mentions on its own is the one it starts on.
const useStartChat = (project: Project | undefined, onCreated: (key: string) => void) => {
  const [agent, setAgent] = useState<AgentSettings>();
  const create = useCreateChat(onCreated);
  const { link } = useWorkspaceSearch();
  const links = useNewChatLinks(project, link);
  const mentionSources = useMentionSources(project?.path);
  const { settings, catalog } = useNewChatAgent(agent);
  const thinking = settings?.thinkingLevel;
  const unavailable = unavailableModel(settings, useModelMarks(), catalog.data?.runnable);
  const opener = useModelPickerOpener();

  const start = (
    content: string,
    images: ImageAttachment[],
    fileMentions: FileMention[] = [],
    onError?: () => void,
  ) => {
    const files = fileMentions.map(({ path }) => path);

    const { switchTo, handOff, models } = messageIntent(
      content,
      { ...mentionSources, files },
      thinking,
    );

    // A chat can't start on a model that can't run, unless the message picks another. A picker
    // that can't open just now lets it go, and the server says why it won't.
    if (unavailable && !switchTo && opener.current?.()) return false;

    create.mutate(
      {
        content,
        images,
        fileMentions: mentionedFiles(content, fileMentions),
        agent: switchTo ?? agent,
        ...(handOff ? { handOff } : {}),
        ...(models.length ? { mentions: { models, agents: [] } } : {}),
        ...links.request(),
      },
      { onError, onSuccess: links.remember },
    );

    return true;
  };

  return {
    links,
    agent,
    setAgent,
    create,
    start,
    mentionSources,
    opener,
    blocked: Boolean(unavailable),
  };
};

type CommandOptions = {
  project?: Project;
  agent?: AgentSettings;
  setAgent: (agent: AgentSettings) => void;
  setMode: (mode: 'folder' | 'worktree') => void;
  run: (content: string) => void;
};

// Slash commands before the chat exists: a skill starts it, and the rest set up how it starts.
const useNewChatCommands = ({ project, agent, setAgent, setMode, run }: CommandOptions) => {
  const { settings, model } = useNewChatAgent(agent);
  const toggleVim = useVimToggle();
  const skills = useQuery(capabilitiesOptions).data?.skills;
  const thinkingShown = useThinkingShown();

  return newChatCommands(
    model,
    settings?.thinkingLevel,
    {
      setThinking: (thinkingLevel) => {
        if (settings) setAgent({ ...settings, thinkingLevel });
      },
      thinkingShown,
      ...(toggleVim ? { toggleVim } : {}),
      runSkill: (name, request) => run(`/skill:${name}${request ? ` ${request}` : ''}`),
      ...(project ? { setMode } : {}),
    },
    skills,
  );
};

const useNewChatDraft = ({ project, onCreated }: NewChatProps) => {
  const { prompt } = useWorkspaceSearch();
  const [content, setContent] = useState(prompt ?? '');
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const fileMentions = useScopedFileMentions(project?.path);
  const session = useSession();
  const chat = useStartChat(project, onCreated);
  const authenticated = useAuthenticated();
  const [hello] = useState(() => pickGreeting(session.data?.owner?.name));
  const field = useRef<ComposerField>(null);
  const [failures, setFailures] = useState(0);

  // The box is read-only while the chat starts, which takes its focus; a failed start gives it back.
  useEffect(() => {
    if (failures) field.current?.focus();
  }, [failures]);

  const ready =
    Boolean(content.trim() || images.length || files.length) &&
    authenticated &&
    !chat.create.isPending;

  const submit = (event: FormEvent) => {
    event.preventDefault();

    if (!ready) return;

    const draft = { content, images, files };

    const started = chat.start(withFiles(content.trim(), files), images, fileMentions.value, () => {
      setContent(draft.content);
      setImages(draft.images);
      setFiles(draft.files);
      setFailures((count) => count + 1);
    });

    if (!started) return;

    setContent('');
    setImages([]);
    setFiles([]);
  };

  return {
    field,
    content,
    setContent,
    images,
    setImages,
    files,
    setFiles,
    fileMentions,
    chat,
    authenticated,
    hello,
    ready,
    submit,
  };
};

// The first message of a chat. In a project, Visor works in its repository; otherwise it just talks.
export const NewChat: FC<NewChatProps> = (props) => {
  const { project } = props;
  const draft = useNewChatDraft(props);
  const { chat } = draft;
  const placeholder = useNewChatPlaceholder(project?.name);
  const folder = useFolderChoice(chat.links.choosePlace);
  const where = { project, place: chat.links.place, onChange: chat.links.choosePlace, folder };
  const greets = useGreetingPlays();

  // It stays after the chat is made, until the chat it opens takes its place.
  const started =
    chat.create.isPending || chat.create.isSuccess ? chat.create.variables : undefined;

  useWindowLayout('new-chat');

  const commands = useNewChatCommands({
    project,
    agent: chat.agent,
    setAgent: chat.setAgent,
    setMode: (mode) => chat.links.choosePlace({ kind: mode }),
    run: (first) => {
      if (draft.authenticated && !chat.create.isPending)
        chat.start(withFiles(first, draft.files), draft.images, draft.fileMentions.value);
    },
  });

  return (
    <section ref={watchTyping(greets)} className="new-chat" aria-labelledby="new-chat-title">
      {!project && !started && <CustomizeHomeLink />}
      {started ? (
        <NewChatStarting
          content={started.content}
          images={started.images}
          since={chat.create.submittedAt}
        />
      ) : (
        <NewChatSplash project={project} hello={draft.hello} still={!greets} />
      )}
      <ModelPickerOpener value={chat.opener}>
        <ComposerForm
          content={draft.content}
          onChange={draft.setContent}
          onSubmit={draft.submit}
          field={draft.field}
          authenticated={draft.authenticated && !started}
          pending={chat.create.isPending}
          sendDisabled={!draft.ready}
          sendLabel={chat.blocked ? 'Pick another model to send' : undefined}
          error={chat.create.error}
          placeholder={placeholder}
          label="First message"
          pickers={[
            linkPicker((sheet) => <NewChatLinkSheet links={chat.links} {...sheet} />),
            folderPicker(placeLabel(chat.links.place, project), (sheet) => (
              <WhereSheet {...where} {...sheet} />
            )),
          ]}
          chips={
            <NewChatLinks
              project={project}
              links={chat.links}
              folder={folder}
              isDisabled={!draft.authenticated || Boolean(started)}
            />
          }
          images={{ value: draft.images, onChange: draft.setImages }}
          files={{ value: draft.files, onChange: draft.setFiles }}
          fileMentions={project ? draft.fileMentions : undefined}
          mentionSources={chat.mentionSources}
          commands={commands}
          onVoice={(voice) => {
            if (draft.authenticated && !chat.create.isPending) chat.start(voice, []);
          }}
        >
          <NewChatStatusline value={chat.agent} onChange={chat.setAgent} />
        </ComposerForm>
      </ModelPickerOpener>
    </section>
  );
};
