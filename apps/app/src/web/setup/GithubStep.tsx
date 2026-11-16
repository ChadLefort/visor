import { Button } from '@visor/ui/controls';
import { Loading } from '@visor/ui/ui';
import { CircleAlert, RefreshCw } from 'lucide-react';
import type { FC } from 'react';
import { Label, Radio, RadioGroup, Text } from 'react-aria-components';

import { GITHUB_CHOICES, githubRepositories } from '@/web/settings/github-choices';
import '@/web/settings/assets/settings.css';

import { useToolChecks } from './api';
import type { StepProps } from './steps';
import { ghReady } from './tools';

const SignedOut: FC<{ checking: boolean; onCheck: () => void }> = ({ checking, onCheck }) => (
  <ul className="setup-rows">
    <li className="setup-row" data-tone="signed-out">
      <CircleAlert size={20} aria-hidden="true" />
      <div className="setup-row-text">
        <strong>GitHub CLI isn't signed in</strong>
        <span className="setup-muted">
          Sign in with gh auth login, then check again. Continue skips GitHub for now.
        </span>
      </div>
      <Button className="button button-quiet" isDisabled={checking} onPress={onCheck}>
        <RefreshCw size={16} aria-hidden="true" />
        Check again
      </Button>
    </li>
  </ul>
);

/** Setup's optional GitHub step: whose repositories show, once gh is signed in. */
export const GithubStep: FC<StepProps> = ({ value, onChange, disabled }) => {
  const tools = useToolChecks();

  if (tools.isPending) return <Loading label="Checking GitHub" rows={2} />;

  // A check that failed reads as signed out, which Continue skips past all the same.
  if (!ghReady(tools.data ?? []))
    return <SignedOut checking={tools.isFetching} onCheck={() => void tools.refetch()} />;

  return (
    <div className="settings-section">
      <RadioGroup
        className="field"
        name="githubRepositories"
        value={value.githubRepositories ?? 'all'}
        orientation="horizontal"
        isDisabled={disabled}
        onChange={(choice) => onChange({ githubRepositories: githubRepositories(choice) })}
      >
        <Label>Whose repositories show</Label>
        <div className="segmented">
          {GITHUB_CHOICES.map(([id, text]) => (
            <Radio className="segment" value={id} key={id}>
              {text}
            </Radio>
          ))}
        </div>
        <Text slot="description">
          Whose pull requests and runs appear on this instance. Change it any time in Settings,
          GitHub.
        </Text>
      </RadioGroup>
    </div>
  );
};
