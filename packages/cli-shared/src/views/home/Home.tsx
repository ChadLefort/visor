import { usePane } from '@visor/cli-shared/app/pane';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { SectionRule } from '@visor/cli-shared/components/SectionRule';
import { Spinner } from '@visor/cli-shared/components/Spinner';
import { providerColors, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { NavigationRestore } from '@visor/cli-shared/types/common';
import type { View } from '@visor/cli-shared/types/view';

import { HomeSection, Note, UsageRow, WorktreeRow } from './HomeParts';
import { NEEDS_YOU_ROW_LEAD, NeedsYouRow } from './NeedsYou';
import { useHome } from './useHome';

type HomeProps = {
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

type HomeState = ReturnType<typeof useHome>;

// Name Jira once, whether or not its message already does.
const jiraNote = (message: string) => (message.startsWith('Jira') ? message : `Jira: ${message}`);

const NeedsYouSources = ({ pulls, jira }: Pick<HomeState, 'pulls' | 'jira'>) => {
  const hex = useHex();

  return (
    <>
      {pulls.isPending && <Spinner label="Reading GitHub..." />}
      {pulls.error && <Note color={hex.error}>{`GitHub: ${pulls.error.message}`}</Note>}
      {pulls.data === null && (
        <Note>Run this from a GitHub checkout to see its pull requests.</Note>
      )}
      {jira?.isPending && <Spinner label="Reading Jira..." />}
      {jira?.error && <Note color={hex.error}>{jiraNote(jira.error.message)}</Note>}
    </>
  );
};

const NeedsYouList = ({ items, navigation, pulls, jira }: HomeState) => {
  const hex = useHex();

  const reasonWidth = usePane().width - NEEDS_YOU_ROW_LEAD;
  const reading = pulls.isPending || Boolean(jira?.isPending);
  const shown = items.slice(navigation.scrollStart, navigation.scrollStart + navigation.visible);

  return (
    <HomeSection icon={icons.bolt} color={hex.warn} title="Needs you">
      {navigation.showScrollUp && <Note>{`${icons.scrollUp} more`}</Note>}
      {shown.map((item, index) => (
        <NeedsYouRow
          key={item.id}
          item={item}
          focused={navigation.scrollStart + index === navigation.focusIndex}
          reasonWidth={reasonWidth}
        />
      ))}
      {navigation.showScrollDown && <Note>{`${icons.scrollDown} more`}</Note>}
      {!items.length && !reading && !pulls.error && pulls.data !== null && (
        <Note>Nothing needs you right now.</Note>
      )}
      <NeedsYouSources pulls={pulls} jira={jira} />
    </HomeSection>
  );
};

const Worktrees = ({ worktrees }: Pick<HomeState, 'worktrees'>) => {
  const hex = useHex();

  return (
    <HomeSection icon={icons.worktree} color={hex.purple} title="Worktrees">
      {worktrees.isPending && <Spinner label="Checking worktrees..." />}
      {worktrees.error && <Note color={hex.error}>{worktrees.error.message}</Note>}
      {worktrees.data?.length === 0 && <Note>No managed worktrees running.</Note>}
      {worktrees.data?.map((worktree) => (
        <WorktreeRow key={worktree.workspace} worktree={worktree} />
      ))}
    </HomeSection>
  );
};

// Providers without a login stay off Home; the AI usage section still lists them. With room a
// blank row between bars keeps each provider's apart.
const Usage = ({ usage, spacing }: Pick<HomeState, 'usage' | 'spacing'>) => (
  <HomeSection
    icon={icons.chart}
    color={providerColors.openai}
    title="AI usage"
    gap={spacing.roomy ? 1 : 0}
  >
    {usage.providers.map((provider) => {
      const result = usage.results.find((item) => item.id === provider.id);

      if (!result) return <Spinner key={provider.id} label={provider.name} />;

      return result.status === 'not-configured' ? null : (
        <UsageRow key={provider.id} result={result} />
      );
    })}
    {!usage.providers.length && <Note>Every provider is switched off in config.json.</Note>}
  </HomeSection>
);

/** What needs you, the worktrees running and how much AI usage is left, each loading on its own. */
export const Home = (props: HomeProps) => {
  const home = useHome(props);

  return (
    <box flexDirection="column" flexGrow={1} justifyContent="space-between">
      <box flexDirection="column" gap={home.spacing.roomy ? 1 : 0}>
        <NeedsYouList {...home} />
        <SectionRule />
        <Worktrees worktrees={home.worktrees} />
        <SectionRule />
        <Usage usage={home.usage} spacing={home.spacing} />
      </box>
      <KeyHint
        hints={[
          { key: 'j/k', label: 'Move' },
          { key: 'enter', label: 'Open' },
          { key: 'r', label: 'Refresh' },
          { key: 'h', label: 'Back' },
        ]}
      />
    </box>
  );
};
