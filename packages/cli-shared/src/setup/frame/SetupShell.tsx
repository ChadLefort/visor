import type { KeyEvent } from '@opentui/core';
import { useKeyboard } from '@opentui/react';
import {
  focusPane,
  isPaneFocused,
  isPaneKey,
  leavesPane,
  usePaneFocused,
} from '@visor/cli-shared/app/focus';
import { Frame, useFrameSize } from '@visor/cli-shared/app/Frame';
import { Rail } from '@visor/cli-shared/app/Rail';
import type { View } from '@visor/cli-shared/app/view';
import { useLiveDashboard } from '@visor/cli-shared/chat/backend/live';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { useSelectionClipboard } from '@visor/cli-shared/hooks/useSelectionClipboard';
import { endKey } from '@visor/cli-shared/navigation/end-key';
import { createPageStore, PageStoreProvider } from '@visor/cli-shared/page/store';
import { isPopupOpen } from '@visor/cli-shared/popup/page-popups';
import { OpenKeysProvider } from '@visor/cli-shared/shortcuts/open-keys';
import { useShortcuts } from '@visor/cli-shared/shortcuts/useShortcuts';
import { icons } from '@visor/cli-shared/theme/icons';
import { SETUP_STEPS } from '@visor/shared/setup/steps';
import type { SetupStepId } from '@visor/shared/setup/steps';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import type { SetupSettings } from '../flow/settings';
import { useSetupFlow } from '../flow/useSetupFlow';
import type { SetupFlow, StepProps } from '../flow/useSetupFlow';
import { JiraStep } from '../jira/JiraStep';
import { ModelsStep } from '../models/ModelsStep';
import { AppearanceStep } from '../steps/AppearanceStep';
import { ProjectsStep } from '../steps/ProjectsStep';
import { ReadyStep } from '../steps/ReadyStep';
import { SkillsStep } from '../steps/SkillsStep';
import { ToolsStep } from '../steps/ToolsStep';
import { YouStep } from '../you/YouStep';

const BODIES: Record<SetupStepId, (props: StepProps) => ReactNode> = {
  you: YouStep,
  appearance: AppearanceStep,
  models: ModelsStep,
  tools: ToolsStep,
  projects: ProjectsStep,
  jira: JiraStep,
  skills: SkillsStep,
  done: ReadyStep,
};

const NAMES_FROM = 100;

const CURRENT = { icon: icons.circleFilled, iconColor: 'primary', labelColor: 'text' } as const;

const markOf = (index: number, { current, reached }: SetupFlow) => {
  if (index === current) return CURRENT;

  if (index <= reached) return { icon: icons.checkmark, iconColor: 'success' as const };

  return { icon: icons.circle, iconColor: 'muted' as const };
};

const sectionsOf = (flow: SetupFlow) =>
  SETUP_STEPS.map(({ id, title, hint }, index) => ({
    id,
    label: title,
    hint,
    key: String(index + 1),
    ...markOf(index, flow),
  }));

type StepKeysOptions = {
  flow: SetupFlow;
  hasRail: boolean;
  exit: () => void;
  takeShortcut: (event: KeyEvent) => boolean;
};

const useStepKeys = ({ flow, hasRail, exit, takeShortcut }: StepKeysOptions) => {
  const railKeys: Record<string, () => void> = {
    j: () => flow.look(1),
    down: () => flow.look(1),
    k: () => flow.look(-1),
    up: () => flow.look(-1),
    return: () => focusPane(true),
    l: () => focusPane(true),
    right: () => focusPane(true),
    tab: () => focusPane(true),
    q: exit,
  };

  const take = (event: KeyEvent) => {
    const step = SETUP_STEPS[Number(event.name) - 1];

    if (step) flow.open(step.id);
    else if (isPaneFocused() && leavesPane(event)) focusPane(!hasRail);
    else if (isPaneFocused()) return false;
    else if (isPaneKey(event)) focusPane(true);
    else railKeys[event.name]?.();

    return true;
  };

  useKeyboard((event) => {
    if (event.eventType !== 'press' || isPopupOpen()) return;

    if (event.ctrl && event.name === 'c') return exit();

    if (!takeShortcut(event)) endKey(event, () => take(event));
  });
};

const NO_PAGE = createPageStore();

type SetupShellProps = { settings: SetupSettings; onDone: (arrival?: View) => void };

export const SetupShell = ({ settings, onDone }: SetupShellProps) => {
  const leave = useExit();
  const flow = useSetupFlow({ settings, onDone });
  const { width, compact } = useFrameSize();
  const paneFocused = usePaneFocused();
  const [exit] = useState(() => () => void leave({ force: true }));
  const sections = sectionsOf(flow);
  const iconsOnly = paneFocused && width < NAMES_FROM;
  const page = flow.page ?? NO_PAGE;
  const Body = BODIES[flow.step?.id ?? 'you'];

  const { openKeys, takeKey } = useShortcuts({
    page,
    sections: sections.slice(0, flow.reached + 1),
    navigate: (view) => view.name === 'section-menu' && flow.open(view.section),
  });

  useSelectionClipboard();
  useLiveDashboard();
  useStepKeys({ flow, hasRail: !compact, exit, takeShortcut: takeKey });

  useEffect(() => focusPane(true), []);

  return (
    <Frame
      iconsOnly={iconsOnly}
      rail={
        !compact && (
          <Rail
            groups={[sections]}
            selected={flow.step?.id ?? ''}
            focused={!paneFocused}
            iconsOnly={iconsOnly}
            onOpen={({ id }) => flow.open(id)}
          />
        )
      }
    >
      <OpenKeysProvider value={openKeys}>
        <PageStoreProvider value={page}>
          <Body key={flow.step?.id} flow={flow} />
        </PageStoreProvider>
      </OpenKeysProvider>
    </Frame>
  );
};
