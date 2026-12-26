import { useReadQuery } from '@visor/cli-shared/chat/backend/useRead';
import { useCopy } from '@visor/cli-shared/hooks/useCopy';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { ToolCheckSchema } from '@visor/shared/setup/setup';
import type { ToolCheck } from '@visor/shared/setup/setup';
import { ONWARD_COPY } from '@visor/shared/setup/steps';
import { SETUP_TOOL_COPY } from '@visor/shared/setup/tool-copy';
import { neededText, neededTools, toolState } from '@visor/shared/setup/tool-state';
import type { ToolTone } from '@visor/shared/setup/tool-state';
import * as z from 'zod/mini';

import type { StepProps } from '../flow/useSetupFlow';
import { CHECK_AGAIN, checkingRow, failedRow } from '../frame/rows';
import { StepPage } from '../frame/StepPage';

const ToolsSchema = z.array(ToolCheckSchema);

const TONES: Record<ToolTone, { icon: string; color: CliColor }> = {
  ready: { icon: icons.checkmark, color: 'success' },
  'signed-out': { icon: icons.warning, color: 'warn' },
  missing: { icon: icons.error, color: 'error' },
  optional: { icon: icons.circle, color: 'muted' },
};

export const useToolChecks = () =>
  useReadQuery({ path: API_PATHS.setupTools, schema: ToolsSchema });

const ToolRow = ({ check }: { check: ToolCheck }) => {
  const hex = useHex();
  const { icon, color } = TONES[toolState(check).tone];
  const { name, purpose, optional } = SETUP_TOOL_COPY[check.tool];

  return (
    <box flexDirection="column" flexShrink={1}>
      <RowName icon={icon} color={hex[color]} label={name} rest={check.version} />
      <box flexDirection="column" paddingLeft={3}>
        <text fg={hex.muted} wrapMode="word">
          {optional && !check.installed ? optional : purpose}
        </text>
        {check.fix && (
          <text wrapMode="word" fg={hex.info}>
            {check.fix}
          </text>
        )}
        {check.note && <text wrapMode="word">{check.note}</text>}
      </box>
    </box>
  );
};

const ToolStatus = ({ check }: { check: ToolCheck }) => {
  const { tone, text } = toolState(check);

  return <text fg={useHex()[TONES[tone].color]}>{text}</text>;
};

export const ToolsStep = ({ flow }: StepProps) => {
  const copy = useCopy();
  const { data = [], isFetching, error, refetch } = useToolChecks();

  const rows: PageRow[] = data.map((check, index) => ({
    id: check.tool,
    gap: index === 0 ? 0 : 1,
    start: <ToolRow check={check} />,
    end: <ToolStatus check={check} />,
    ...(check.fix && { does: 'Copy the command', run: () => copy(check.fix ?? '') }),
  }));

  return (
    <StepPage
      flow={flow}
      rows={rows.length ? rows : [error ? failedRow(error) : checkingRow('Checking your tools')]}
      acts={[{ ...CHECK_AGAIN, run: () => void refetch() }]}
      onward={[
        {
          label: ONWARD_COPY.next,
          rest: isFetching
            ? 'Checking...'
            : data.length
              ? neededText(neededTools(data))
              : undefined,
          run: flow.next,
        },
      ]}
    />
  );
};
