import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@visor/shared/auth/auth';
import { placeLabel } from '@visor/shared/chats/chat-place';
import type { StartVm } from '@visor/shared/chats/chats';
import { mentionedFiles } from '@visor/shared/composer/mention-options';
import { messageIntent, sentWith } from '@visor/shared/composer/mentions';
import { newChatPlaceholder } from '@visor/shared/composer/placeholders';
import { withFiles } from '@visor/shared/composer/uploads';
import { greeting } from '@visor/shared/home/greeting';
import type { AgentSettings } from '@visor/shared/models/model-options';
import type { Project } from '@visor/shared/projects/projects';
import { skillCommand } from '@visor/shared/skills/skill-block';
import { pickedRunsIn } from '@visor/shared/vms/runs-in';
import type { RunsIn } from '@visor/shared/vms/runs-in';
import { eyeLook } from '@visor/ui/dither/eye-look';
import { useVimToggle } from '@visor/ui/vim/preference';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FC, SyntheticEvent } from 'react';

import { useAuthenticated, useSession } from '~/web/auth/queries';
import { newChatCommands } from '~/web/conversation/composer/commands';
import { directoryPicker, linkPicker } from '~/web/conversation/composer/composer-pickers';
import type { ComposerField } from '~/web/conversation/composer/ComposerEditor';
import { ComposerForm } from '~/web/conversation/composer/ComposerForm';
import { useScopedFileMentions } from '~/web/conversation/file-mentions/useScopedFileMentions';
import { useMentionSources } from '~/web/conversation/mentions/useMentionSources';
import { SESSION_KEY } from '~/web/data/query-keys';
import { useHomeUsageCorner } from '~/web/home/home-layout';
import { HomeCorners } from '~/web/home/HomeCorners';
import { useWorkspaceSearch } from '~/web/router/workspace-state';
import { ModelPickerOpener, useModelPickerOpener } from '~/web/runs/model/model-picker-opener';
import { capabilitiesOptions } from '~/web/settings/data';
import { useThinkingShown } from '~/web/settings/show-thinking';
import { useWindowLayout } from '~/web/shared/layout/useWindowLayout';
import { useStartQuestion } from '~/web/vms/useStartQuestion';

import { useGreetingPlays } from './greeting';
import { useCreateChat } from './hooks';
import { NewChatLinks, NewChatLinkSheet } from './links/NewChatLinks';
import { useDirectoryChoice } from './links/useDirectoryChoice';
import { useNewChatLinks } from './links/useNewChatLinks';
import { WhereSheet } from './links/WhereChip';
import { NewChatSplash } from './NewChatSplash';
import { NewChatStarting } from './NewChatStarting';
import { NewChatStatusline, useNewChatAgent } from './NewChatStatusline';
import { keepUnsent, takeUnsent } from './unsent-chat';
import type { FirstMessage, UnsentChat } from './unsent-chat';
import { watchTyping } from './watch-typing';
import './assets/chat.css';

type NewChatProps = { project?: Project; onCreated: (key: string) => void };

const pickGreeting = (name?: string) => {
  const now = new Date();

  return greeting({ hour: now.getHours(), weekday: now.getDay(), name });
};

const useStartChat = (project: Project | undefined, onCreated: (key: string) => void) => {
  const [agent, setAgent] = useState<AgentSettings>();
  const create = useCreateChat(onCreated);
  const { link, prompt } = useWorkspaceSearch();
  const links = useNewChatLinks(project, link);
  const inVm = Boolean(links.runsIn.vm);
  const { asksFirst, isChecking, question } = useStartQuestion();
  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- It only reads, and the query it runs fills the cache itself.
  const reading = useMutation({ mutationFn: links.runsIn.read });

  const mentionSources = useMentionSources({
    project: project?.path,
    vm: links.runsIn.vm ?? undefined,
  });

  const { settings, unavailable } = useNewChatAgent(agent, inVm);
  const thinking = settings?.thinkingLevel;
  const opener = useModelPickerOpener();
  const about = [link, prompt].filter(Boolean).join('\n');

  const keep = (message: FirstMessage, left = false) =>
    keepUnsent(project?.path, { ...message, agent, setup: links.setup, about, left });

  const start = (message: FirstMessage, sent: () => void) => {
    const { images, fileMentions } = message;
    const content = withFiles(message.content.trim(), message.files);
    const files = fileMentions.map(({ path }) => path);

    const intent = messageIntent(content, { ...mentionSources, files }, thinking);

    if (unavailable && !intent.switchTo && opener.current?.()) return;

    const go = (vm: StartVm) => {
      create.mutate(
        {
          input: {
            content,
            images,
            fileMentions: mentionedFiles(content, fileMentions),
            agent,
            ...sentWith(intent),
            ...links.request(),
            vm,
          },
          giveBack: () => keep(message),
        },
        { onSuccess: links.remember },
      );
      sent();
    };

    const askOrGo = (runsIn: RunsIn | undefined) => {
      const { picked, request } = links.runsIn;

      if (!runsIn) return go(request);

      if (!asksFirst({ runsIn, picked, start: go })) go(picked && pickedRunsIn(runsIn, picked));
    };

    if (links.runsIn.isUnknown) reading.mutate(undefined, { onSuccess: askOrGo });
    else askOrGo(links.runsIn.known);
  };

  return {
    links,
    agent,
    setAgent,
    inVm,
    create,
    pending: create.isPending || isChecking || reading.isPending,
    start,
    about,
    keep,
    mentionSources,
    opener,
    question,
    blocked: Boolean(unavailable),
  };
};

type CommandOptions = {
  project?: Project;
  agent?: AgentSettings;
  inVm: boolean;
  setAgent: (agent: AgentSettings) => void;
  setMode: (mode: 'folder' | 'worktree') => void;
  run: (content: string) => void;
};

const useNewChatCommands = ({ project, agent, inVm, setAgent, setMode, run }: CommandOptions) => {
  const { settings, model } = useNewChatAgent(agent, inVm);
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
      runSkill: (name, request) => run(skillCommand(name, request)),
      ...(project ? { setMode } : {}),
    },
    skills,
  );
};

const useNewChatDraft = ({ project, onCreated }: NewChatProps) => {
  const { prompt = '' } = useWorkspaceSearch();
  const [given] = useState(prompt);
  const [content, setContent] = useState(given);
  const [images, setImages] = useState<FirstMessage['images']>([]);
  const [files, setFiles] = useState<FirstMessage['files']>([]);
  const fileMentions = useScopedFileMentions(project?.path);
  const session = useSession();
  const chat = useStartChat(project, onCreated);
  const authenticated = useAuthenticated();
  const [hello] = useState(() => pickGreeting(session.data?.owner?.name));
  const field = useRef<ComposerField>(null);
  const client = useQueryClient();

  const failed = chat.create.isError;

  useEffect(() => {
    if (failed) field.current?.focus();
  }, [failed]);

  const putBack = useEffectEvent((unsent: UnsentChat) => {
    setContent((current) =>
      current === given ? unsent.content : [unsent.content, current].filter(Boolean).join('\n\n'),
    );
    setImages((current) => [...unsent.images, ...current]);
    setFiles((current) => [...unsent.files, ...current]);
    fileMentions.onChange((current) => [...unsent.fileMentions, ...current]);
    chat.setAgent(unsent.agent);
    chat.links.putBack(unsent.setup);
  });

  const leave = useEffectEvent(() => {
    const typed = content !== given && Boolean(content.trim());

    if (!typed && !images.length && !files.length) return;

    if (client.getQueryData<Session>(SESSION_KEY)?.authenticated === false) return;

    chat.keep({ content, images, files, fileMentions: fileMentions.value }, true);
  });

  const path = project?.path;
  const { about } = chat;

  useEffect(() => takeUnsent(path, about, (unsent) => putBack(unsent)), [path, about]);
  // oxlint-disable-next-line visor/comments -- after the one above, which would take back what a closing page keeps
  useEffect(() => () => leave(), []);

  const ready =
    Boolean(content.trim() || images.length || files.length) && authenticated && !chat.pending;

  const send = (first: string) => {
    if (!authenticated || chat.pending) return;

    chat.start({ content: first, images, files, fileMentions: fileMentions.value }, () => {
      setContent('');
      setImages([]);
      setFiles([]);
      fileMentions.onChange([]);
    });
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();

    if (ready) send(content);
  };

  const sendVoice = (voice: string) => {
    if (!authenticated || chat.pending) return;

    chat.start({ content: voice, images: [], files: [], fileMentions: [] }, () => {});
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
    send,
    submit,
    sendVoice,
  };
};

export const NewChat: FC<NewChatProps> = (props) => {
  const { project } = props;
  const draft = useNewChatDraft(props);
  const { chat } = draft;

  const [placeholder] = useState(() =>
    newChatPlaceholder({ hour: new Date().getHours(), project: project?.name }),
  );

  const directory = useDirectoryChoice(chat.links.choosePlace);
  const where = { project, place: chat.links.place, onChange: chat.links.choosePlace, directory };
  const greets = useGreetingPlays();
  const usageCorner = useHomeUsageCorner();
  const [look] = useState(eyeLook);

  const started =
    chat.create.isPending || chat.create.isSuccess ? chat.create.variables.input : undefined;

  useWindowLayout('new-chat');

  const commands = useNewChatCommands({
    project,
    agent: chat.agent,
    inVm: chat.inVm,
    setAgent: chat.setAgent,
    setMode: (mode) => chat.links.choosePlace({ kind: mode }),
    run: draft.send,
  });

  return (
    <section ref={watchTyping(look, greets)} className="new-chat" aria-labelledby="new-chat-title">
      {!project && !started && <HomeCorners usageCorner={usageCorner} />}
      {started ? (
        <NewChatStarting
          content={started.content}
          images={started.images}
          since={chat.create.submittedAt}
        />
      ) : (
        <NewChatSplash project={project} hello={draft.hello} still={!greets} look={look} />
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
            directoryPicker(placeLabel(chat.links.place, project), (sheet) => (
              <WhereSheet {...where} {...sheet} />
            )),
          ]}
          chips={
            <NewChatLinks
              project={project}
              links={chat.links}
              directory={directory}
              isDisabled={!draft.authenticated || Boolean(started)}
            />
          }
          images={{ value: draft.images, onChange: draft.setImages }}
          files={{ value: draft.files, onChange: draft.setFiles }}
          fileMentions={project ? draft.fileMentions : undefined}
          mentionSources={chat.mentionSources}
          commands={commands}
          onVoice={draft.sendVoice}
        >
          <NewChatStatusline value={chat.agent} inVm={chat.inVm} onChange={chat.setAgent} />
        </ComposerForm>
      </ModelPickerOpener>
      {chat.question}
    </section>
  );
};
