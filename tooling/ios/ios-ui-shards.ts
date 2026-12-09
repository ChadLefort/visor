// oxlint-disable-next-line visor/comments -- timings measured on the simulator
// Seconds each class took on its last measured full run, so the shards take about as long as each
// other. A class missing here still runs, in the shard that takes whatever the others don't name.
const CLASS_SECONDS: Record<string, number> = {
  TerminalTests: 266,
  GitTests: 191,
  ConversationTests: 184,
  EditorTests: 134,
  ChatsTests: 127,
  TranscriptLayoutTests: 112,
  NavigationTests: 104,
  GitHubTests: 85,
  LinkedInstanceTests: 80,
  OpenFromOutsideTests: 51,
  ShareTests: 50,
  CalendarTests: 44,
  PinnedBarsTests: 40,
  TerminalOrderTests: 30,
  HomeTests: 18,
  SettingsTests: 16,
  SiriTour: 16,
};

const UNKNOWN_SECONDS = 60;

export type Shard = { only: string[]; skip: string[] };

type Bin = { names: string[]; seconds: number };

const lightest = (bins: readonly Bin[]) =>
  bins.reduce((least, bin) => (bin.seconds < least.seconds ? bin : least));

const balance = (groups: readonly (readonly string[])[], count: number) => {
  const weigh = (group: readonly string[]) =>
    CLASS_SECONDS[group[0]?.split('/')[0] ?? ''] ?? UNKNOWN_SECONDS;

  const bins = Array.from({ length: Math.min(count, groups.length) }, (): Bin => ({
    names: [],
    seconds: 0,
  }));

  for (const group of groups.toSorted((a, b) => weigh(b) - weigh(a))) {
    const bin = lightest(bins);

    bin.names.push(...group);
    bin.seconds += weigh(group);
  }

  return bins;
};

export const planShards = (only: readonly string[], count: number): Shard[] => {
  if (only.length) {
    const byClass = new Map<string, string[]>();

    for (const name of only) {
      const owner = name.split('/')[0] ?? name;

      byClass.set(owner, [...(byClass.get(owner) ?? []), name]);
    }

    return balance([...byClass.values()], count).map(({ names }) => ({ only: names, skip: [] }));
  }

  const bins = balance(
    Object.keys(CLASS_SECONDS).map((name) => [name]),
    count,
  );

  const rest = bins.indexOf(lightest(bins));

  return bins.map(({ names }, index) =>
    index === rest
      ? { only: [], skip: bins.filter((_, other) => other !== rest).flatMap((bin) => bin.names) }
      : { only: names, skip: [] },
  );
};
