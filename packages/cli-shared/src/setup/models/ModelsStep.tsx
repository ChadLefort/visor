import { ThinkingPicker } from '@visor/cli-shared/chat/pickers/ThinkingPicker';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { groupRows } from '@visor/cli-shared/page/groups';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { usePageStore } from '@visor/cli-shared/page/store';
import { closePopup, showPopup } from '@visor/cli-shared/popup/page-popups';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { favoriteKey } from '@visor/shared/models/model-picker';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { implicitModel } from '@visor/shared/setup/implicit-model';
import {
  CLAUDE_CODE,
  CLAUDE_PLAN,
  featuredProviders,
  PROVIDER_COPY,
  providerRow,
  providerTile,
} from '@visor/shared/setup/provider-copy';
import { IMAGE_LOGIN } from '@visor/shared/setup/setup';
import type { ModelLoginStatus, ModelProvider } from '@visor/shared/setup/setup';

import { useReadAgain, useSaveSettings } from '../flow/settings';
import type { StepProps } from '../flow/useSetupFlow';
import { CHECK_AGAIN, checkingRow, failedRow } from '../frame/rows';
import { StepPage } from '../frame/StepPage';
import { ClaudePlan } from './ClaudePlan';
import { DefaultModel } from './DefaultModel';
import { SignIn } from './SignIn';
import { useLogins, useStartLogin } from './useLogins';

const NONE: Pick<ModelLoginStatus, 'providers' | 'models' | 'piDefault'> = {
  providers: [],
  models: [],
};

const useProviderRows = (providers: readonly ModelProvider[], onCheck: () => Promise<unknown>) => {
  const hex = useHex();
  const { pick } = usePageStore().getState();
  const run = useRun();
  const start = useStartLogin();

  const signIn = (provider: ModelProvider) =>
    run(async () => {
      await start(provider);
      showPopup(
        <SignIn
          provider={provider}
          onLeave={(done) => {
            closePopup();

            if (done) pick('models', 'continue');
          }}
        />,
      );
    });

  const row = (provider: ModelProvider): PageRow => {
    const { id, name, configured } = provider;
    const kind = configured ? providerRow(provider) : providerTile(provider);

    return {
      id,
      does: configured ? 'Sign in again' : provider.signIn ? 'Sign in' : 'Add key',
      start: (
        <RowName
          icon={configured ? icons.checkmark : icons.plug}
          color={configured ? hex.success : hex.muted}
          label={name}
          rest={PROVIDER_COPY[id]?.note ?? kind}
        />
      ),
      run: () => signIn(provider),
    };
  };

  const connected = providers.filter(({ configured }) => configured);
  const others = providers.filter(({ configured }) => !configured);
  const { first, rest } = featuredProviders(others);

  const plan: PageRow = {
    id: 'claude-plan',
    start: (
      <RowName
        icon={icons.claude}
        color={hex.muted}
        label={CLAUDE_PLAN.title}
        rest="with Claude Code"
      />
    ),
    run: () => showPopup(<ClaudePlan onCheck={onCheck} onLeave={closePopup} />),
  };

  return {
    // oxlint-disable-next-line visor/comments -- how Claude Code signs in
    // Claude Code signs in by itself, so without that sign-in Visor may not list it at all.
    add: [...(providers.some(({ id }) => id === CLAUDE_CODE) ? [] : [plan]), ...first.map(row)],
    connected: connected.map(row),
    more: rest.map(row),
  };
};

const useDefaultRows = ({ settings }: StepProps['flow'], logins: typeof NONE): PageRow[] => {
  const hex = useHex();
  const run = useRun();
  const save = useSaveSettings();
  const { provider, model, thinkingLevel } = { ...settings, ...implicitModel(settings, logins) };
  const selected = logins.models.find((each) => each.provider === provider && each.id === model);

  if (!logins.models.length) return [];

  return [
    {
      id: 'model',
      does: 'Change',
      start: (
        <RowName
          icon={icons.robot}
          color={hex.info}
          label="Default model"
          rest={selected?.name ?? model ?? 'Choose one'}
        />
      ),
      run: () =>
        showPopup(
          <DefaultModel
            models={logins.models}
            chosen={selected && favoriteKey(selected)}
            onPick={(picked) =>
              run(() =>
                save({
                  provider: picked.provider,
                  model: picked.id,
                  thinkingLevel: chooseThinkingLevel(picked.thinkingLevels, thinkingLevel),
                }),
              )
            }
          />,
        ),
    },
    ...(selected?.thinkingLevels.length
      ? [
          {
            id: 'thinking',
            does: 'Change',
            start: (
              <RowName
                icon={icons.brain}
                color={hex.purple}
                label="Thinking"
                rest={chooseThinkingLevel(selected.thinkingLevels, thinkingLevel)}
              />
            ),
            run: () =>
              showPopup(
                <ThinkingPicker
                  model={selected}
                  level={thinkingLevel}
                  onPick={(level) =>
                    run(() =>
                      save({
                        provider: selected.provider,
                        model: selected.id,
                        thinkingLevel: level,
                      }),
                    )
                  }
                />,
              ),
          },
        ]
      : []),
  ];
};

export const ModelsStep = ({ flow }: StepProps) => {
  const hex = useHex();
  const save = useSaveSettings();
  const readAgain = useReadAgain();
  const { data = NONE, isPending, error } = useLogins();
  const providers = data.providers.filter(({ id }) => id !== IMAGE_LOGIN);
  const check = () => readAgain(API_PATHS.setupModels, API_PATHS.availableModels);
  const { connected, add, more } = useProviderRows(providers, check);
  const defaults = useDefaultRows(flow, data);

  const group = (id: string, label: string, icon: string, rows: readonly PageRow[]) =>
    rows.length ? [{ id, label, icon, iconColor: 'secondary' as const, rows }] : [];

  const moreRow: PageRow[] = more.length
    ? [
        {
          id: 'more',
          start: (
            <RowName
              icon={icons.more}
              color={hex.muted}
              label={`More providers (${more.length})`}
            />
          ),
          rows: more,
        },
      ]
    : [];

  const rows = groupRows([
    ...group('connected', 'Connected', icons.plug, connected),
    ...group('defaults', 'New tasks start on', icons.robot, defaults),
    ...group('add', 'Add a provider', icons.plus, [...add, ...moreRow]),
  ]);

  return (
    <StepPage
      flow={flow}
      start={isPending || connected.length ? undefined : add[0]?.id}
      rows={
        isPending ? [checkingRow('Checking model sign-ins')] : error ? [failedRow(error)] : rows
      }
      acts={[{ ...CHECK_AGAIN, run: () => void check() }]}
      onward={[
        {
          label: 'Continue',
          rest: isPending || connected.length ? undefined : 'without a model for now',
          run: async () => {
            const implied = implicitModel(flow.settings, data);

            if (Object.keys(implied).length) await save(implied);

            flow.next();
          },
        },
      ]}
    />
  );
};
