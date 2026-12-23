import { useApp } from '@visor/cli-shared/app/context';
import { usePulls } from '@visor/cli-shared/features/github/usePulls';
import { useJiraIssues } from '@visor/cli-shared/features/jira/queries';
import type { SaysProps } from '@visor/cli-shared/page/Says';

const NO_CHECKOUT: SaysProps = {
  text: 'Run this from a GitHub checkout to see its pull requests.',
};

const failed = (source: string, { message }: Error): SaysProps => ({
  text: message.startsWith(source) ? message : `${source}: ${message}`,
  failed: true,
});

export const useWork = () => {
  const { jira } = useApp().definition;
  const { lost, error, pulls } = usePulls();
  const issues = useJiraIssues();

  const github = (): SaysProps[] => {
    if (lost) return [NO_CHECKOUT];

    if (error) return [failed('GitHub', error)];

    return pulls ? [] : [{ text: 'Reading GitHub...' }];
  };

  const tickets = (): SaysProps[] => {
    if (issues.error) return [failed('Jira', issues.error)];

    return jira && !issues.data ? [{ text: 'Reading Jira...' }] : [];
  };

  return {
    pulls,
    issues: jira ? issues.data : [],
    says: [...github(), ...tickets()],
  };
};
