import { useToast } from '@visor/cli-shared/components/Toast';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { parseCommand } from '@visor/shared/composer/slash-commands';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import { runsInLabel } from '@visor/shared/vms/runs-in';

import { Composer } from '../composer/Composer';
import { modelParts } from '../composer/conversation-parts';
import type { StatusPart } from '../composer/status-parts';
import { useBoxCommands } from '../composer/useBoxCommands';
import { useRun } from '../conversation/useRun';
import { imageHint } from '../images/image-hint';
import { choiceName } from '../link-picker/choice-name';
import { AVAILABLE_MODELS } from '../palette/useModelCatalog';
import { NEW_CHAT_DRAFT, useChat, useChatStore } from '../screen/store';
import type { ChatState } from '../screen/store';
import { rowMenuHint } from '../sidebar/row-menu-hint';
import { useMentionSources } from '../suggestions/useMentionSources';
import { useSkills } from '../suggestions/useSkills';
import { useShowThinking } from '../thinking/useShowThinking';
import { clip } from '../window/clip';
import { Hints } from '../window/Hints';
import type { Hint } from '../window/Hints';
import { stashHint } from '../window/stash-hint';
import type { ChatPlace } from './place';
import { startCommands } from './start-commands';
import type { NewChat } from './useNewChat';
import { isHere, whereLabel, whereName, whereProject } from './where';

type PartOptions = { hex: CliColors; onPress: () => void };

const PLACE_ICONS = {
  chosen: icons.folder,
  folder: icons.folder,
  existing: icons.gitBranch,
  worktree: icons.worktree,
} as const;

const placePart = (
  launch: ChatPlace,
  { where, runsIn }: NewChat,
  { hex, onPress }: PartOptions,
): StatusPart => ({
  id: 'place',
  rank: 0,
  spans: [
    {
      text: `${isHere(where, launch) ? icons.gitBranch : PLACE_ICONS[where.place.kind]}  `,
      color: hex.blue,
    },
    {
      text: [whereLabel(where, launch), runsIn.vm && runsInLabel(runsIn.vm)]
        .filter(Boolean)
        .join(', '),
      color: hex.blue,
    },
    { text: ' ▾', color: hex.muted },
  ],
  onPress,
});

const LINK_SHOWN = 24;

const linksPart = (links: readonly LinkChoice[], { hex, onPress }: PartOptions): StatusPart => {
  const [first, ...more] = links;

  return {
    id: 'links',
    rank: 1,
    spans: [
      {
        text: first
          ? `${clip(choiceName(first, links), LINK_SHOWN)}${more.length ? ` +${more.length}` : ''}`
          : 'Link',
        color: first ? hex.info : hex.muted,
      },
    ],
    onPress,
  };
};

const startHints = (state: ChatState, hasRecent: boolean): Hint[] => {
  const { pane, mode, focus, open, write } = state;

  if (pane !== 'composer') {
    return [
      ...(hasRecent
        ? [
            { key: 'j/k', label: 'Move' },
            { key: 'enter', label: 'Open' },
          ]
        : []),
      ...rowMenuHint(state),
      { key: 'space', label: 'Keys' },
      { key: 'i', label: 'Write', run: write },
    ];
  }

  return [
    { key: 'enter', label: 'Start' },
    ...imageHint(state),
    ...(hasRecent
      ? [{ key: 'ctrl+k', label: 'Recent chats', run: () => focus('transcript') }]
      : []),
    { key: 'ctrl+p', label: 'Go to', run: () => open('palette') },
    ...stashHint(state),
    { key: '/', label: 'Commands' },
    mode === 'insert' ? { key: 'shift+enter', label: 'New line' } : { key: 'space', label: 'Keys' },
  ];
};

const StartHints = ({ hasRecent, width }: { hasRecent: boolean; width: number }) => {
  const state = useChat((current) => current);

  return <Hints hints={startHints(state, hasRecent)} width={width} />;
};

const useStartCommands = (chat: NewChat, leave: () => void) => {
  const store = useChatStore();
  const { toast } = useToast();
  const run = useRun();
  const showThinking = useShowThinking();
  const { settings, choose } = chat;
  const slashing = useChat((state) => (state.drafts[NEW_CHAT_DRAFT] ?? '').startsWith('/'));
  const skills = useSkills(slashing);

  const box = useBoxCommands(NEW_CHAT_DRAFT);

  return startCommands({
    store,
    chat,
    box,
    skills,
    onThinking: (thinkingLevel) => {
      if (settings) choose({ ...settings, thinkingLevel });
    },
    onShowThinking: (on) => run(() => showThinking(on)),
    say: (message) => toast(message, 'info'),
    quit: leave,
  });
};

const PlaceTrouble = ({ trouble }: { trouble: string }) => {
  const hex = useHex();

  return (
    <text fg={hex.warn} paddingX={1} wrapMode="word">
      {`${icons.warning}  ${trouble}`}
    </text>
  );
};

type StartComposerProps = {
  place: ChatPlace;
  chat: NewChat;
  hasRecent: boolean;
  width: number;
  tall: boolean;
  leave: () => void;
};

export const StartComposer = ({
  place,
  chat,
  hasRecent,
  width,
  tall,
  leave,
}: StartComposerProps) => {
  const hex = useHex();
  const store = useChatStore();
  const { agent, start, where, links, trouble } = chat;
  const project = whereProject(where, place);
  const name = whereName(where, place);
  const { focus, open } = store.getState();

  const wanted = useChat((state) => (state.drafts[NEW_CHAT_DRAFT] ?? '').includes('@'));

  const mentions = useMentionSources({ place: { project }, models: AVAILABLE_MODELS, wanted });

  const models = agent
    ? modelParts(hex, agent, {
        onModel: () => open('model'),
        onThinking: () => open('thinking'),
      })
    : [];

  const commands = useStartCommands(chat, leave);

  return (
    <box flexDirection="column" flexShrink={0} width={width}>
      {trouble && <PlaceTrouble trouble={trouble} />}
      <Composer
        draftKey={NEW_CHAT_DRAFT}
        placeholder={name ? `What should change in ${name}?` : 'What are you working on today?'}
        parts={[
          placePart(place, chat, { hex, onPress: () => open('where') }),
          linksPart(links.linked, { hex, onPress: () => open('link') }),
          ...models,
        ]}
        sources={{ commands, mentions, folder: project }}
        takesImages
        width={width}
        tall={tall}
        onSend={(text, files) => {
          const typed = parseCommand(commands, text);

          if (typed) return typed.command.run(typed.argument);

          return start(text, files);
        }}
        onLeave={() => focus('transcript')}
        onUp={() => {
          if (hasRecent) focus('transcript');
        }}
      />
      <StartHints hasRecent={hasRecent} width={width} />
    </box>
  );
};
