import { Hints } from '@visor/cli-shared/components/Hints';
import type { Hint } from '@visor/cli-shared/components/Hints';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { parseCommand } from '@visor/shared/composer/slash-commands';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import { NO_MODEL_ACCOUNT } from '@visor/shared/models/model-availability';
import { runsInLabel } from '@visor/shared/vms/runs-in';

import { Composer } from '../composer/Composer';
import { useBoxCommands } from '../composer/useBoxCommands';
import { usePaneHints } from '../keys/keys';
import { leaderMove } from '../keys/moves';
import { choiceName } from '../link-picker/choice-name';
import { NEW_CHAT_DRAFT, useChat, useChatStore } from '../screen/store';
import type { ChatState } from '../screen/store';
import type { ChatPlace } from '../sidebar/place';
import { modelParts } from '../status-line/conversation-parts';
import type { StatusPart } from '../status-line/status-parts';
import { useMentionSources } from '../suggestions/useMentionSources';
import { useSkills } from '../suggestions/useSkills';
import { useShowThinking } from '../thinking/useShowThinking';
import { clip } from '../window/clip';
import { stashHint } from '../window/stash-hint';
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
      text: [whereLabel(where, launch), runsIn.vm && (runsIn.label ?? runsInLabel(runsIn.vm))]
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

const startHints = (state: ChatState, box: readonly Hint[]): Hint[] => {
  const { mode, open } = state;

  return [
    { key: 'enter', label: 'Start' },
    ...box,
    { key: 'ctrl+p', label: 'Go to', run: () => open('palette') },
    ...stashHint(state),
    { key: '/', label: 'Commands' },
    mode === 'insert' ? { key: 'shift+enter', label: 'New line' } : leaderMove(state),
  ];
};

const StartHints = ({ width }: { width: number }) => {
  const state = useChat((current) => current);

  const pane = usePaneHints(state.pane, state);
  const hints = state.pane === 'composer' ? startHints(state, pane) : pane;

  return <Hints hints={hints} width={width} />;
};

const useStartCommands = (chat: NewChat, leave: () => void) => {
  const store = useChatStore();
  const { toast } = useToast();
  const run = useRun();
  const showThinking = useShowThinking();
  const { settings, choose } = chat;
  const slashing = useChat((state) => (state.drafts[NEW_CHAT_DRAFT] ?? '').startsWith('/'));
  const skills = useSkills(slashing);

  const box = useBoxCommands(NEW_CHAT_DRAFT, leave);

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
  });
};

const TroubleLine = ({ trouble }: { trouble: string }) => {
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
  width: number;
  tall: boolean;
  leave: () => void;
};

export const StartComposer = ({ place, chat, width, tall, leave }: StartComposerProps) => {
  const hex = useHex();
  const store = useChatStore();
  const { agent, start, where, runsIn, links, trouble, signedOut } = chat;
  const project = whereProject(where, place);
  const name = whereName(where, place);
  const { focus, open } = store.getState();

  const wanted = useChat((state) => (state.drafts[NEW_CHAT_DRAFT] ?? '').includes('@'));

  const mentions = useMentionSources({
    place: { project, vm: runsIn.vm ?? undefined },
    models: API_PATHS.availableModels,
    wanted,
  });

  const models = agent
    ? modelParts(hex, agent, {
        onModel: () => open('model'),
        onThinking: () => open('thinking'),
      })
    : [];

  const commands = useStartCommands(chat, leave);

  return (
    <box flexDirection="column" flexShrink={0} width={width}>
      {trouble && <TroubleLine trouble={trouble} />}
      {signedOut && <TroubleLine trouble={`${NO_MODEL_ACCOUNT} Type /login to sign in.`} />}
      <Composer
        draftKey={NEW_CHAT_DRAFT}
        placeholder={name ? `What should change in ${name}?` : 'What are you working on today?'}
        parts={[
          placePart(place, chat, { hex, onPress: () => open('where') }),
          linksPart(links.linked, { hex, onPress: () => open('link') }),
          ...models,
        ]}
        sources={{ commands, mentions, folder: project }}
        takesFiles
        width={width}
        tall={tall}
        onSend={(text) => {
          const typed = parseCommand(commands, text);

          if (typed) return typed.command.run(typed.argument);

          return start(text);
        }}
        onLeave={() => focus('composer')}
        onUp={() => focus('composer')}
      />
      <StartHints width={width} />
    </box>
  );
};
