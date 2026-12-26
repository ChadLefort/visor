import { TextAttributes } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { Page } from '@visor/cli-shared/page/Page';
import { RowList } from '@visor/cli-shared/page/RowList';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { TextColumn } from '@visor/cli-shared/page/TextColumn';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { ONWARD_COPY, SETUP_STEPS } from '@visor/shared/setup/steps';
import { useState } from 'react';
import type { ReactNode } from 'react';

import type { StepProps } from '../flow/useSetupFlow';

const ROOMY_ROWS = 24;

type Onward = {
  id?: string;
  label: string;
  rest?: string;
  busy?: string;
  icon?: string;
  run: () => Promise<unknown> | void;
};

const useOnwardRows = (onward: readonly Onward[]): PageRow[] => {
  const hex = useHex();
  const run = useRun();
  const [busy, setBusy] = useState<string>();

  return onward.map(({ id = 'continue', label, rest, busy: doing, icon, run: go }) => ({
    id,
    does: label,
    start: (
      <RowName
        icon={icon ?? icons.arrow}
        color={hex.primary}
        label={busy === id && doing ? doing : label}
        rest={rest}
      />
    ),
    run: () => {
      if (busy) return;

      setBusy(id);
      run(() => Promise.try(go).finally(() => setBusy(undefined)));
    },
  }));
};

const Heading = ({ flow: { step, current } }: StepProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column" flexShrink={0} paddingX={1} marginBottom={1}>
      <box flexDirection="row" justifyContent="space-between" gap={2}>
        <text fg={hex.primary} attributes={TextAttributes.BOLD} wrapMode="none">
          {step?.heading}
        </text>
        <text fg={hex.muted} flexShrink={0}>
          {`Step ${current + 1} of ${SETUP_STEPS.length}`}
        </text>
      </box>
      <text fg={hex.secondary} wrapMode="word">
        {step?.lead}
      </text>
    </box>
  );
};

type StepPageProps = StepProps & {
  above?: ReactNode;
  rows: readonly PageRow[];
  start?: string;
  acts?: readonly PaneMove[];
  onward?: readonly Onward[];
};

export const StepPage = ({ flow, above, rows, start, acts, onward }: StepPageProps) => {
  const { height } = useTerminalDimensions();
  const pinned = useOnwardRows(onward ?? [{ label: ONWARD_COPY.next, run: flow.next }]);

  return (
    <Page onBack={flow.back}>
      <TextColumn>
        {height >= ROOMY_ROWS && above && (
          <box flexShrink={0} marginBottom={1}>
            {above}
          </box>
        )}
        <Heading flow={flow} />
        <RowList
          name={flow.step?.id ?? ''}
          start={start ?? pinned[0]?.id}
          rows={rows}
          pinned={pinned}
          acts={[
            ...(acts ?? []),
            ...(flow.current > 0 ? [{ key: 'esc', label: 'Back', run: flow.back }] : []),
          ]}
        />
      </TextColumn>
    </Page>
  );
};
