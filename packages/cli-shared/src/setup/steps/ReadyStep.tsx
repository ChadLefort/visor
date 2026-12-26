import { useApp } from '@visor/cli-shared/app/context';
import { useProjects } from '@visor/cli-shared/chat/backend/live';
import { useRead } from '@visor/cli-shared/chat/backend/useRead';
import { Line } from '@visor/cli-shared/components/Line';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { useThemeStore } from '@visor/cli-shared/theme/appearance';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { DEFAULT_APPEARANCE, themeChoiceName } from '@visor/shared/appearance/themes';
import {
  AUTH_ENDPOINTS,
  AuthenticationMetadataSchema,
  SessionSchema,
} from '@visor/shared/auth/auth';
import { BackgroundStatusSchema } from '@visor/shared/background/background';
import { implicitModel } from '@visor/shared/setup/implicit-model';
import { jiraSummary, READY_COPY, readyFirst } from '@visor/shared/setup/ready-copy';
import { installedSkills } from '@visor/shared/setup/skill-choice';
import { SETUP_STEPS } from '@visor/shared/setup/steps';
import type { SetupStepId } from '@visor/shared/setup/steps';
import { neededText, neededTools } from '@visor/shared/setup/tool-state';
import * as z from 'zod/mini';

import { useReadAgain } from '../flow/settings';
import type { StepProps } from '../flow/useSetupFlow';
import { saysRow } from '../frame/rows';
import { StepPage } from '../frame/StepPage';
import { SwitchRow } from '../frame/SwitchRow';
import { useLogins } from '../models/useLogins';
import { useSkillChecks } from './SkillsStep';
import { useToolChecks } from './ToolsStep';

const LABEL_WIDTH = 12;

type Summary = { step: SetupStepId; ready: boolean; text: string };

const SummaryLine = ({ step, ready, text }: Summary) => {
  const hex = useHex();
  const title = SETUP_STEPS.find(({ id }) => id === step)?.title ?? '';

  return (
    <Line fg={hex.text}>
      <span fg={ready ? hex.success : hex.warn}>{ready ? icons.checkmark : icons.warning}</span>
      <span fg={hex.muted}>{`  ${title.padEnd(LABEL_WIDTH)}`}</span>
      {text}
    </Line>
  );
};

const useYou = (): Summary => {
  const { needsPassword } = useApp().setup;

  const name = useRead({ path: AUTH_ENDPOINTS.session, schema: SessionSchema })?.owner?.name ?? '';

  const missing =
    useRead({ path: AUTH_ENDPOINTS.metadata, schema: AuthenticationMetadataSchema })
      ?.passwordConfigured === false;

  return needsPassword && missing
    ? { step: 'you', ready: false, text: `${name}, without a password for your browser` }
    : { step: 'you', ready: Boolean(name), text: name };
};

const useSummaries = ({ settings }: StepProps['flow']): Summary[] => {
  const you = useYou();
  const appearance = useThemeStore((state) => state.appearance);
  const logins = useLogins().data;
  const tools = useToolChecks().data;
  const skills = useSkillChecks().data?.skills;
  const projects = useProjects();
  const { provider, model } = { ...settings, ...implicitModel(settings, logins) };
  const chosen = logins?.models.find((each) => each.provider === provider && each.id === model);
  const needed = tools && neededTools(tools);

  return [
    you,
    { step: 'appearance', ready: true, text: themeChoiceName(appearance ?? DEFAULT_APPEARANCE) },
    { step: 'models', ready: Boolean(model), text: chosen?.name ?? model ?? READY_COPY.noModel },
    ...(needed
      ? [
          {
            step: 'tools' as const,
            ready: needed.ready === needed.total,
            text: neededText(needed),
          },
        ]
      : []),
    {
      step: 'projects',
      ready: projects.length > 0,
      text: projects.map((project) => project.name).join(', ') || READY_COPY.noProjects,
    },
    { step: 'jira', ready: true, text: jiraSummary(settings) },
    ...(skills?.length
      ? [
          {
            step: 'skills' as const,
            ready: skills.every(({ installed }) => installed),
            text: installedSkills(skills),
          },
        ]
      : []),
  ];
};

const useLoginRow = (): PageRow[] => {
  const { chats } = useApp();
  const run = useRun();
  const readAgain = useReadAgain();
  const background = useRead({ path: API_PATHS.background, schema: BackgroundStatusSchema });

  if (!background?.available) return [];

  const { enabled } = background;

  return [
    {
      id: 'login',
      gap: 1,
      does: enabled ? 'Turn off' : 'Turn on',
      start: <SwitchRow label="Start Visor when you log in" on={enabled} />,
      run: () =>
        run(async () => {
          await chats.post(API_PATHS.background, { enabled: !enabled }, z.unknown());
          await readAgain(API_PATHS.background);
        }),
    },
  ];
};

export const ReadyStep = ({ flow }: StepProps) => {
  const summaries = useSummaries(flow);
  const login = useLoginRow();

  return (
    <StepPage
      flow={flow}
      rows={[
        ...summaries.map((summary) => ({
          id: summary.step,
          does: 'Edit',
          start: <SummaryLine {...summary} />,
          run: () => flow.open(summary.step),
        })),
        ...login,
        saysRow('first', readyFirst(flow.settings), 1),
      ]}
      onward={[
        {
          id: 'finish',
          label: READY_COPY.start,
          busy: 'Finishing...',
          icon: icons.rocket,
          run: () => flow.finish(),
        },
        {
          id: 'chat',
          label: 'Start your first chat',
          busy: 'Finishing...',
          icon: icons.chat,
          run: () => flow.finish({ name: 'chat', fromMenu: true }),
        },
      ]}
    />
  );
};
