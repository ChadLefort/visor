import { Line } from '@visor/cli-shared/components/Line';
import { checkColor, checkIcon } from '@visor/cli-shared/features/github/status';
import { useHex } from '@visor/cli-shared/theme/colors';
import { CHECK_STATE } from '@visor/shared/ci/checks';
import type { GithubCheckState } from '@visor/shared/github/github';

export const StateMark = ({ state }: { state: GithubCheckState }) => {
  const hex = useHex();

  return <span fg={checkColor(hex, state)}>{checkIcon(state)}</span>;
};

type StateLineProps = { state: GithubCheckState; name: string; about?: string };

export const StateLine = ({ state, name, about }: StateLineProps) => {
  const hex = useHex();

  return (
    <Line fg={hex.text}>
      <StateMark state={state} />
      {`  ${name}`}
      {about && <span fg={hex.muted}>{`  ${about}`}</span>}
    </Line>
  );
};

export const StateWord = ({ state }: { state: GithubCheckState }) => {
  const hex = useHex();

  return state === 'passed' ? null : (
    <text fg={checkColor(hex, state)}>{CHECK_STATE[state].runLabel}</text>
  );
};
